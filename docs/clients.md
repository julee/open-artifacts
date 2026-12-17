# 客户端配置

下文用 `<MAC_TS_IP>` 表示 Mac 的 Tailscale IP（如 `100.64.0.2`），`<ALIAS>` 表示由它得来的别名（如 `100-64-0-2.sslip.io`）。

## Mac：声明别名

```bash
echo '<ALIAS>' > ~/.agents/open-artifacts/local-aliases
```

一行一个，`#` 后是注释，5 秒内生效，不用重启 daemon。也可以用环境变量 `OPEN_ARTIFACTS_LOCAL_ALIASES=a.example,b.example`
（优先于文件）。

验证（在 Mac 上模拟 tailnet 访问，userspace 模式的 socket 路径按实际情况改）：

```bash
S="$HOME/Library/Application Support/TailscaleCLI/tailscaled.sock"
(printf 'GET / HTTP/1.0\r\nHost: <ALIAS>:4800\r\n\r\n'; sleep 3) | tailscale --socket="$S" nc <MAC_TS_IP> 4800 | head -1
# 应为 HTTP/1.1 200 OK；换成别的 Host 应为 421
```

## 手机：三件事

不管用哪个客户端，都要做到：

1. **解析**：`<ALIAS>` 和 `*.<ALIAS>` 解析到 `<MAC_TS_IP>`。用客户端的 hosts 写死，不查公网 DNS；不要分配 fake-ip。
2. **路由**：这些域名和 `100.64.0.0/10` 交给 Tailscale 出站，规则放在订阅规则前面。否则会被交给远端代理，得到 502。
3. **不绕过**：`100.64.0.0/10` 不能在客户端的 bypass / skip 列表里，否则流量根本不经过客户端。

然后打开 `http://<ALIAS>:4800/`。

## FlClash（Clash Meta 内核）

覆写脚本见 [`examples/flclash-override.js`](../examples/flclash-override.js)，改掉开头的三个变量。它做了：

- `fake-ip-filter` 加 `+.<ALIAS>`；
- `hosts` 加 `+.<ALIAS>` → `<MAC_TS_IP>`，并开启 `use-hosts`；
- 规则最前面加 `DOMAIN-SUFFIX,<ALIAS>,<TS 出站>` 和 tailnet 网段。

只匹配自己的别名，不匹配整个 `sslip.io`，避免别人的 sslip.io 地址被送进 tailnet。

## Shadowrocket

配置片段见 [`examples/shadowrocket.conf`](../examples/shadowrocket.conf)。「全局路由」要选「配置」。改完保存，在首页把开关关掉
再打开。重点检查 `[General]` 的 `bypass-tun`：很多默认配置带着 `100.64.0.0/10`，要删掉。

**必须设置「总是真实 IP」**：在「配置 → 通用配置 → 总是真实 IP」（即 `[General]` 的 `always-real-ip`）里添加
`*.<ALIAS>` 和 `<ALIAS>` 两项。不加的话，utun 仍会对这些域名返回 `198.18.x.x` 假 IP，`[Host]` 的映射不起作用，访问失败。

日志里看到 `tcp tunnel dummy ip 198.18.x.x => <ALIAS>` 加 `tailscale route unavailable`，说明规则命中了，但域名没有被解析成
tailnet 地址。先检查上面的「总是真实 IP」有没有加这两个域名；再用 `http://<MAC_TS_IP>:4800/` 确认 Tailscale 本身通
（应显示 Misdirected request），再检查 `[Host]`，或者改用片段里不带 `no-resolve` 的 `IP-CIDR,<MAC_TS_IP>/32` 规则。

## 从 dsh web 打开作品

在手机上的 dsh web 里点开作品，会在新窗口打开 `http://<ALIAS>:4800/a/<id>`（补丁改了 DSH 插件的“打开作品”）。仍然跳到
`127.0.0.1` 时，说明 dsh web 里跑的还是旧插件：在「插件」页把它禁用再启用，再刷新页面。

## 常见问题

| 现象 | 原因 / 处理 |
|---|---|
| 502 | 请求被交给了远端代理。看客户端日志命中的是哪条规则 |
| `tailscale route unavailable`（Shadowrocket） | 域名拿到的是假 IP：「总是真实 IP」里加 `*.<ALIAS>` 和 `<ALIAS>`，见上文 |
| 421 Misdirected request（用别名访问时） | Host 不在别名列表里，或 daemon 不是补丁版（`daemon status` 看版本和路径） |
| 404 Not found（用别名访问时） | 来源不是回环。虚拟网卡模式只做 DNAT、或什么都没做时就是这样；补上 `nat/INPUT` 的 SNAT，见 [tun.md](tun.md) |
| 页面只有顶栏，编辑器空白 | 子域名 `*.<ALIAS>` 没走对：检查通配的 hosts 映射和 fake-ip 过滤 |
| Ask 栏显示“会话离线” | 拥有作品的 DSH 会话没在运行。消息照样能发，DSH 会恢复那个会话再投递 |
| 复制按钮无效 | http 页面不是安全上下文，剪贴板 API 不可用 |
| Mac 的 Tailscale IP 变了 | 同时改 `local-aliases` 和手机上的配置 |
