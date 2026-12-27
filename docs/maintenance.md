# 发布与维护

## 仓库结构

| 位置 | 内容 |
|---|---|
| `tailnet` 分支（默认） | 只放补丁和自动化，不含上游源码 |
| `grok-plugin` 分支 | CI 生成的 Grok Build 插件，`grok plugin install <owner>/open-artifacts@grok-plugin` 从这里装 |
| `tailnet-alias` 分支 | 上游某个提交 + 补丁提交，补丁失效时在这里 rebase |
| Release `tailnet-v<版本>` | DSH 插件 tgz 和 sha256 |
| npm `@<用户名>/dsh-open-artifacts` | 同一个 DSH 插件，DSH「插件」页从这里检查和更新 |

## 补丁改了什么

改动分两部分，目的是避开上游对调用点的持续改写：

- **`patches/0001-*.patch`**：只放上游基本不动的代码（新文件，或上游很久没改过的文件）。三方合并几乎不会冲突。
- **`scripts/fork-codemod.mjs`**：把补丁接进上游频繁改动的调用点。按“代码在做什么”定位（例如把
  `` `frame-src http://*.frame.localhost${port ? `:${port}` : ''}` `` 换成 `` `frame-src ${localFrameSource(port)}` ``），
  不依赖周围的行，上游改写附近的代码也不影响；需要的 import 各自单独插一行。锚点找不到就报错退出，这时才需要人看。
  已经替换过的规则会跳过，可以重复运行。

补丁：

| 文件 | 改动 |
|---|---|
| `packages/protocol/src/local-names.ts` | 核心。读取别名（`OPEN_ARTIFACTS_LOCAL_ALIASES`，或 `<OPEN_ARTIFACTS_HOME>/local-aliases`，5 秒缓存）；`typeHostOf` / `artifactHostOf` / `loopbackHostPort` 认别名；地址生成按“位置”；新增 `localFrameSource`、`localDaemonOrigin`、`isLocalAliasName` |
| `packages/runtime/src/legacy-storage.ts` | `crypto.randomUUID` 的替代实现（http 页面没有它） |
| `plugins/dsh/src/server/local-aliases.ts`（新文件） | `forDevice`：请求来自非本机地址时，把返回的 `127.0.0.1` 地址换成第一个别名 |
| `packages/protocol/test/local-aliases.test.ts` | 别名的单元测试 |

codemod（每条规则一个调用点）：

| 文件 | 改动 |
|---|---|
| `packages/daemon/src/daemon.ts` | Shell 页的 CSP `frame-src` 按位置生成（`localFrameSource(port)`） |
| `packages/server-sdk/src/frame/local.ts` | frame-host 外壳页的 `frame-src` 跟随请求的位置（由 `named.content` 推出） |
| `packages/server-sdk/src/frame/client/shell.ts` | 外层 Shell 源的检查也接受“与当前页同一别名、同一端口”的源 |
| `packages/type-server/src/http.ts` | `isLocalHost` 认别名（`isLocalAliasName`） |
| `plugins/dsh/src/server/routes.ts` | dsh web 的“打开作品”经过 `forDevice` |

`scripts/fork-prepare.mjs` 在构建前改上游的源码树（不在补丁里，因为每次的值不同）：

- 所有包、插件清单和 daemon 的版本号改成补丁版号；
- 设置了 `NPM_PACKAGE` 时，给 DSH 插件改名、去掉 `private`、写上本仓库的 `repository`（npm Trusted Publishing 要求）。

## 版本号

上游 `X.Y.Z` 的第 k 次构建（k 从 0 开始）是 `X.Y.(Z*100+k)`：上游 0.27.0 → `0.27.0`、`0.27.1`…，上游 0.27.1 →
`0.27.100`。上游提交或补丁变了才会出新版本，修订号由 CI 从已有的 Release 推算。

daemon 报告的也是这个版本号。插件加载时，正在运行的 daemon 比插件带的版本旧就会被自动替换，所以正常升级不用手动重启
daemon。版本号相同却换了包（例如手动重装同一版本）时，要执行一次：

```bash
node <profile>/node_modules/<包名>/vendor/open-artifacts.mjs daemon stop   # 下次使用时自动用新代码启动
```

## workflow（`.github/workflows/build.yml`）

触发：每 6 小时（检查上游最新的 `vX.Y.Z`）；`patches/`、`fork-prepare.mjs` 或 `fork-codemod.mjs` 推送到 `tailnet`；手动运行。

步骤：决定构建什么（同一上游提交加同一补丁已构建过、或有未关闭的失败 issue 时跳过）→ 拉上游 → 打补丁 → codemod → 推算版本号
→ `npm ci`、`fork-prepare.mjs`、`npm run build`、构建 Grok 插件 → typecheck、补丁相关测试、检查产物里有补丁且版本号正确 →
打包 → 发 Release → 发布 npm（设置了 `NPM_PACKAGE` 时）→ 更新 `grok-plugin` 分支。任何一步失败都会开 issue
「补丁无法用于上游 vX.Y.Z」，GitHub 会发邮件；这个 issue 打开期间不再重试同一版本。

手动运行：打开 Actions → Build patched release（`/actions/workflows/build.yml`）→ Run workflow。`ref` 留空用最新正式版，
填 `main` 用上游开发版；勾选 `force` 可重建已构建过的组合。不要用某次运行页面上的 Re-run，它沿用原来的参数。

打补丁：补丁末尾的 `base-commit:` 是生成它时的上游提交。CI 先在这个提交上 `git am`（一定打得上），再把结果
`cherry-pick` 到要构建的版本，做完整的三方合并。所以上游改动只要不和补丁改的行重叠，旧补丁就能一直用，不需要人工
rebase；只有真正的内容冲突才会失败、开 issue。补丁没有 `base-commit` 时退回 `git am -3`（浅 clone 里经常失败）。

构建键里的补丁哈希只算补丁的增删行和 `fork-prepare.mjs`、`fork-codemod.mjs`：重新生成补丁只换了上下文或 `base-commit`
时，不会重新构建。

## npm 发布

- 仓库 Settings → Secrets and variables → Actions → **Variables**：`NPM_PACKAGE` = `@<npm 用户名>/dsh-open-artifacts`。
- 推荐用 Trusted Publishing（OIDC），不需要 token：npm 包页面 Settings → Trusted Publisher → GitHub Actions，填仓库所有者、
  仓库名 `open-artifacts`、Workflow filename `build.yml`、Environment 留空。workflow 已带 `id-token: write` 和
  `--provenance`。配好后要在期限内成功发布一次才算验证通过。
- 没配 Trusted Publishing 时退回 token：**Secrets**（不是 Variables）里的 `NPM_TOKEN`，granular token，Read and write，
  勾 Bypass 2FA，Organizations 选 No access。token 写进 Variables 会以明文暴露，要立刻作废。
- 新包的第一个版本会先经过 npm 自动审核（状态 Validating，期间只能看到占位版本 `0.0.0-stage`），审完才可见。

## 补丁打不上时

先看失败 issue 里的 `apply.log`：

- `FAIL <规则名>: anchor not found`：上游改写了某个调用点。在上游新代码里找到对应位置，改 `scripts/fork-codemod.mjs`
  里那条规则的 `find`（和 `done`），推送到 `tailnet` 即可，补丁不用动。
- `CONFLICT`：补丁本身冲突（上游动了 `local-names.ts` 或 `legacy-storage.ts`），按下面的步骤 rebase。

在本地开发 clone 的 `tailnet-alias` 分支上（远程：`upstream` 是官方仓库，`fork` 是本仓库）：

```bash
git fetch upstream --tags
git rebase vX.Y.Z            # 或 upstream/main；冲突多半在 packages/protocol/src/local-names.ts
node <本仓库>/scripts/fork-codemod.mjs .   # 只改工作区，不提交
npm ci && npm run build && npm run typecheck
node --import ./scripts/test-env.mjs --test packages/protocol/test/local-aliases.test.ts
git stash                    # 生成补丁前先收起 codemod 的改动
git format-patch -1 HEAD --base=HEAD~1 --no-signature --zero-commit -o <本仓库>/patches   # 替换旧补丁；--base 必须带
git push fork tailnet-alias --force-with-lease
```

把新补丁提交到 `tailnet` 分支（推送会自动触发构建），然后关闭那个 issue。

## 不用 npm 时

`scripts/install-local.sh [标签]` 从 Release 下载 tgz、校验、装进 DSH 的 web profile 并停止 daemon。装完在 DSH「插件」页把
插件禁用再启用一次，正在运行的 dsh web 就会换上新代码，不用重启。

## 注意

- 公开仓库 60 天没有提交，GitHub 会停用定时 workflow，到时在 Actions 页面重新启用。
- Release 标签是 `tailnet-*`，不会触发上游自带的 workflow（那些也不在默认分支上，不会注册）。
- 不要运行 `open-artifacts agents update dsh` / `grok`，那会换回官方版。
- 机器上的其他 Open Artifacts（例如全局 `open-artifacts` 命令）如果版本比补丁版新，会把 daemon 换成官方版。
