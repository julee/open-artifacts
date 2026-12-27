# open-artifacts：本地别名补丁（tailnet 访问）

[Open Artifacts](https://github.com/openartifactsai/open-artifacts) 的补丁版：把你声明的域名当作 `localhost`，手机、iPad 等
tailnet 里的设备可以直接打开本机的作品库和作品页面，编辑、评论、发给 agent。不声明别名时，行为和上游完全一致。

来源地址这道检查补丁没有改，仍然只认回环。userspace 模式（`tailscaled --tun=userspace-networking`）由 tailscaled 自己连到
`127.0.0.1`，声明别名即可。虚拟网卡（官方 App、`--tun=tailscale0`、容器里的内核 TUN）把包交给内核，daemon 看到的是对方的
tailnet 地址，会回 404；要用 iptables 把来源改成 `127.0.0.1`，见 [docs/tun.md](docs/tun.md)。

**能连到 Mac 上这个端口的设备，就是作品库的主人。** 只在自己的 tailnet 里用。

这个分支（`tailnet`，默认分支）不含上游源码，只放补丁和自动化。上游发布新版本后，CI 会自动打补丁、构建，并发布到 Release、
npm 和 `grok-plugin` 分支。

## 安装

**DeepSeek Harness**：在「插件」页移除 `dsh-open-artifacts`（官方版），再 **Add plugin** 添加
`@leafko/dsh-open-artifacts`。

**Grok Build**：

```bash
grok plugin uninstall open-artifacts              # 去掉官方版
grok plugin install julee/open-artifacts@grok-plugin --trust
```

**Mac 上声明别名**（用 Mac 的 Tailscale IP，把点换成横线）：

```bash
echo '100-64-0-2.sslip.io' > ~/.agents/open-artifacts/local-aliases
```

然后按 [docs/clients.md](docs/clients.md) 配置手机，打开 `http://100-64-0-2.sslip.io:4800/`。

## 更新

- DSH：「插件」页会提示新版本，点更新即可，不用重启 dsh web；更新后刷新页面。
- Grok：`grok plugin update open-artifacts`。
- daemon 会被新版插件自动替换。

不要运行 `open-artifacts agents update dsh` / `grok`，那会换回官方版。

## 文档

| 文档 | 内容 |
|---|---|
| [docs/principle.md](docs/principle.md) | 为什么上游在手机上打不开、补丁怎么做、为什么用 sslip.io 和 http、安全边界 |
| [docs/tun.md](docs/tun.md) | 虚拟网卡模式为什么会 404，以及用 DNAT + SNAT 把来源改成回环 |
| [docs/clients.md](docs/clients.md) | Mac 上声明别名，FlClash / Shadowrocket 配置，常见问题 |
| [docs/maintenance.md](docs/maintenance.md) | 补丁内容、版本号规则、workflow、npm 发布、补丁打不上时怎么修 |

## 目录

| 路径 | 作用 |
|---|---|
| `patches/*.patch` | 对上游的补丁，`git am` 格式 |
| `scripts/fork-codemod.mjs` | 把补丁接进上游常改的调用点（按锚点替换，避免合并冲突） |
| `scripts/fork-prepare.mjs` | 构建前改版本号、给 DSH 插件改名 |
| `scripts/install-local.sh` | 不用 npm 时，从 Release 安装到 DSH |
| `.github/workflows/build.yml` | 自动构建和发布 |
| `examples/` | FlClash 覆写脚本、Shadowrocket 配置片段、虚拟网卡的 `loop-forward.sh` |
| `local/` | 本机的实际配置，不提交（`.gitignore`） |
