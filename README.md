# open-artifacts：本地别名补丁（tailnet 访问）

这个分支（`tailnet`，本仓库的默认分支）不含上游源码，只放补丁和自动化：

| 路径 | 作用 |
|---|---|
| `patches/*.patch` | 对上游 [openartifactsai/open-artifacts](https://github.com/openartifactsai/open-artifacts) 的补丁，`git am` 格式 |
| `.github/workflows/build.yml` | 每 6 小时检查上游最新的 `vX.Y.Z`（补丁或 `fork-prepare.mjs` 改动时也会触发）；打补丁、构建、测试，发布 Release `tailnet-v<版本>`，提交 Grok 插件到 `grok-plugin` 分支，配置了 npm 时发布到 npm |
| `scripts/fork-prepare.mjs` | 构建前把版本号改成补丁版号，并按 `NPM_PACKAGE` 给 DSH 插件改名 |
| `scripts/install-local.sh` | 在 Mac 上下载 Release 并装进 DSH 的 web profile（没用 npm 时的手动方式） |

## 版本号

上游 `X.Y.Z` 的第 k 次构建（k 从 0 开始）是 `X.Y.(Z*100+k)`：上游 0.26.3 → `0.26.300`、`0.26.301`…，上游 0.27.0 → `0.27.0`。
上游提交或补丁变了才会出新版本。daemon 自己报告的也是这个版本号，所以新版插件会自动替换旧的 daemon。

## 发布到 npm（DSH 插件页里检查和更新）

在仓库 Settings → Secrets and variables → Actions：

- Variables：`NPM_PACKAGE`，例如 `@<你的 npm 用户名>/dsh-open-artifacts`
- Secrets：`NPM_TOKEN`，npm 的 Automation token

两个都设置后，之后的每次构建都会发布到 npm。在 DSH「插件」页移除 `dsh-open-artifacts`，添加 `NPM_PACKAGE` 的包名，以后就在插件页更新。

## Grok Build

```bash
grok plugin uninstall open-artifacts              # 先去掉官方版
grok plugin install <owner>/open-artifacts@grok-plugin --trust
grok plugin update open-artifacts                 # 以后更新
```

## 补丁做什么

把用户声明的域名（`OPEN_ARTIFACTS_LOCAL_ALIASES`，或 `~/.agents/open-artifacts/local-aliases` 每行一个）当成
`localhost`：`<别名>:<端口>` 是 daemon 自己的页面，`<类型>.type.<别名>`、`<作品 id>.frame.<别名>` 是编辑器和作品页面。
配合 Tailscale userspace-networking 模式（tailnet 来的连接以 127.0.0.1 进入），手机可以直接打开 Mac 上的作品库。
不声明别名时，行为与上游完全一致。能连到这个端口的设备就是作品库的主人，只在自己的网络里用。

## 日常

- **自动**：上游发布新版本后最多 6 小时出现新的 Release。补丁打不上或构建失败时，会开一个标题为
  “补丁无法用于上游 vX.Y.Z” 的 issue（GitHub 会发邮件通知）；该 issue 打开期间不再重试这个版本。
- **手动构建**：Actions → Build patched release → Run workflow。`ref` 填 `main` 构建上游开发版（预发布，
  版本号同样按上面的规则）；勾选 `force` 可重建已构建过的提交。
- **安装到 Mac**：用 npm 包时在 DSH「插件」页更新；否则 `scripts/install-local.sh [标签]`，再在插件页禁用并启用一次插件。

## 补丁打不上时

在本地的开发分支（`tailnet-alias`，= 上游某个提交 + 补丁提交）上：

```bash
git fetch upstream --tags
git rebase vX.Y.Z            # 或 upstream/main，解决冲突（多半在 packages/protocol/src/local-names.ts）
npm ci && npm run build && npm run typecheck
node --import ./scripts/test-env.mjs --test packages/protocol/test/local-aliases.test.ts
git format-patch -1 HEAD --no-signature --zero-commit -o <本分支>/patches   # 替换旧补丁
```

提交到 `tailnet` 分支，关闭那个 issue，再手动运行一次 workflow（或等下一次定时运行）。

## 注意

- GitHub 会在公开仓库 60 天没有提交后停用定时 workflow，届时在 Actions 页面重新启用即可。
- Release 的标签是 `tailnet-*`，不会触发上游自带的 `publish-npm.yml`（它匹配 `v*`），而且由 `GITHUB_TOKEN`
  创建的标签本来也不会触发 workflow。
- 不要运行 `open-artifacts agents update dsh/grok`，否则会换回官方版。
