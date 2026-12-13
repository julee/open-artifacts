# open-artifacts：本地别名补丁（tailnet 访问）

这个分支（`tailnet`，本仓库的默认分支）不含上游源码，只放补丁和自动化：

| 路径 | 作用 |
|---|---|
| `patches/*.patch` | 对上游 [openartifactsai/open-artifacts](https://github.com/openartifactsai/open-artifacts) 的补丁，`git am` 格式 |
| `.github/workflows/build.yml` | 每 6 小时检查上游最新的 `vX.Y.Z` 标签；没构建过就打补丁、构建、测试、打包 DSH 插件，发布为 Release `tailnet-vX.Y.Z` |
| `scripts/install-local.sh` | 在 Mac 上下载 Release 并装进 DSH 的 web profile |

## 补丁做什么

把用户声明的域名（`OPEN_ARTIFACTS_LOCAL_ALIASES`，或 `~/.agents/open-artifacts/local-aliases` 每行一个）当成
`localhost`：`<别名>:<端口>` 是 daemon 自己的页面，`<类型>.type.<别名>`、`<作品 id>.frame.<别名>` 是编辑器和作品页面。
配合 Tailscale userspace-networking 模式（tailnet 来的连接以 127.0.0.1 进入），手机可以直接打开 Mac 上的作品库。
不声明别名时，行为与上游完全一致。能连到这个端口的设备就是作品库的主人，只在自己的网络里用。

## 日常

- **自动**：上游发布新版本后最多 6 小时出现新的 Release。补丁打不上或构建失败时，会开一个标题为
  “补丁无法用于上游 vX.Y.Z” 的 issue（GitHub 会发邮件通知）；该 issue 打开期间不再重试这个版本。
- **手动构建**：Actions → Build patched release → Run workflow。`ref` 填 `main` 构建上游开发版（预发布，
  标签形如 `tailnet-main-abc1234`）；勾选 `force` 可重建已有版本。
- **安装到 Mac**：`scripts/install-local.sh [标签]`，然后重启 dsh web。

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
- 打包的插件版本号与上游相同，DSH profile 里用 `file:` 路径固定，官方更新不会覆盖；
  不要对 dsh 运行 `open-artifacts agents update`，否则会换回官方版。
