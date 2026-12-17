# 原理

目标：在手机、iPad 等 tailnet 里的设备上，直接打开 Mac 上的 Open Artifacts 作品库和作品页面，编辑、评论、发给 agent，
不在手机上做端口映射。

背景：上游 issue [openartifactsai/open-artifacts#146](https://github.com/openartifactsai/open-artifacts/issues/146)。
上游从 0.27.0 起，daemon 只用一个端口就能提供所有页面，但明确不打算支持“在 tailnet 地址上把请求当作本人”，推荐的办法是
`ssh -L` 转发，而手机上做不到。

下文的 `100.64.0.2` 代表 Mac 的 Tailscale IP，别名 `100-64-0-2.sslip.io` 由它得来。

## 请求链路

```
手机浏览器（FlClash / Shadowrocket，带 Tailscale 出站）
   │  http://100-64-0-2.sslip.io:4800/…                 首页、Shell
   │  http://sheets.type.100-64-0-2.sslip.io:4800/…     编辑器
   │  http://art_xxx.frame.100-64-0-2.sslip.io:4800/…   作品自己的页面
   │
   │  客户端：hosts 把 *.100-64-0-2.sslip.io 解析到 100.64.0.2，规则交给 Tailscale 出站
   ▼
tailnet（WireGuard 加密）
   ▼
Mac 上的 tailscaled（userspace-networking 模式）
   │  以 127.0.0.1 的身份连到本机端口
   ▼
Open Artifacts daemon  127.0.0.1:4800（补丁版）
   │  Host 是声明过的别名 → 当作 localhost
   ├─ 首页 / Shell（/a/<id>）
   ├─ <类型>.type.<别名>  → 转给该类型的服务器
   └─ <id>.frame.<别名>   → 作品自己的页面源
```

dsh web 本身用 `tailscale serve` 挂在 `https://<机器名>.<tailnet>.ts.net:<端口>`，和这条链路无关。

## 上游为什么在手机上打不开

daemon 用两道检查判断“请求来自本人”：

1. **来源地址**：连接必须来自回环地址（127.0.0.1 / ::1）。
2. **Host 头**：只认 `127.0.0.1`、`localhost`、`[::1]`、`*.type.localhost`、`*.frame.localhost`，其他一律 `421 Misdirected
   request`，用来防 DNS rebinding。

页面里的地址也全按 `localhost` 生成：编辑器 `http://<类型>.type.localhost:4800`，作品 `http://<id>.frame.localhost:4800`，
CSP `frame-src http://*.frame.localhost:4800`，frame-host 的前端脚本也只和 `127.0.0.1` / `localhost` 的外层页面通信。
`*.localhost` 在手机上指向手机自己，所以即使网络通了，iframe 也加载不出来。

## Tailscale userspace 模式解决“来源地址”

Homebrew 版的 `tailscaled --tun=userspace-networking` 没有虚拟网卡。tailnet 进来的连接由 tailscaled 在用户态接收，再
**从本机发起一条到 127.0.0.1:<端口> 的连接**转交过去。所以 daemon 不用改监听地址（仍是 127.0.0.1:4800），看到的来源也是
127.0.0.1，第一道检查天然通过。

虚拟网卡不是这样。官方 App、`tailscaled --tun=tailscale0`、容器里的内核 TUN，都把解密后的包写入 `tailscale0`，由内核协议栈
交给监听套接字。daemon 只听 `127.0.0.1`，连接以对方的 tailnet 地址为来源进来，第一道检查失败，回 **404**。只把目的地址
DNAT 到 `127.0.0.1` 也不够：来源地址没变，还是 404。要在 `nat/INPUT` 再 SNAT 到来源 `127.0.0.1`，conntrack 负责回程还原。
做法、固定端口的规则和端口不固定时的 `examples/loop-forward.sh` 见 [docs/tun.md](tun.md)。

## 补丁解决“Host 头”和“页面地址”

补丁引入“本地别名”：你声明的域名被当作 `localhost` 的同义词。

| 上游（localhost） | 别名 |
|---|---|
| `127.0.0.1:4800` | `100-64-0-2.sslip.io:4800` |
| `sheets.type.localhost:4800` | `sheets.type.100-64-0-2.sslip.io:4800` |
| `art_xxx.frame.localhost:4800` | `art_xxx.frame.100-64-0-2.sslip.io:4800` |

关键是：**浏览器从哪个名字进来，后续地址就用同一个名字生成。** 上游本来就按浏览器用的端口改写地址（为了支持
`ssh -L 4801:…`），补丁把“端口”扩成“位置”：`4800` 表示 localhost:4800，`<别名>:4800` 表示别名:4800。boot 接口、CSP、
编辑器地址都跟着位置走。每种类型、每个作品仍是各自独立的源，上游的隔离不变，只是父域从 `localhost` 换成了别名。

不声明别名时，行为和上游完全一致。

## 为什么用 sslip.io

隔离子域需要通配 DNS：`任意前缀.100-64-0-2.sslip.io` 都指向 `100.64.0.2`。sslip.io 是公共的通配 DNS 服务，从名字里读出
IP 再返回，不用注册。MagicDNS 只给每台机器一个名字，没有子域；`tailscale serve` 也只有一个主机名、没有通配证书。

手机上建议用客户端的 hosts 把整组域名固定到 Mac 的 IP，不去查 sslip.io：不依赖公网 DNS，作品 id 也不会出现在 DNS 查询里。

## 为什么是 http

- 这些名字拿不到可信证书：通配证书只覆盖一层（`*.type.<别名>`、`*.frame.<别名>` 要两张），Let's Encrypt 的通配证书需要
  能改该域名的 DNS，sslip.io 不是你的。
- 上游的地址、CSP、外层源检查都写死了 `http://`，外层改成 https 会让内层 http iframe 被当成混合内容拦掉，补丁会大很多。
- 链路已经由 WireGuard 加密，明文只出现在 Mac 本机 tailscaled 到 127.0.0.1 这一段。

代价：浏览器不把 http 页面当成安全上下文，`crypto.randomUUID` 没有（补丁加了替代实现），剪贴板等 API 可能不可用。

想用 https：用自己的域名建 `*.type.oa.<域名>`、`*.frame.oa.<域名>` 两条通配记录指向 Mac 的 Tailscale IP，Caddy 用 DNS-01
申请证书并反代到 127.0.0.1:4800，补丁再让别名带上协议。

## 安全边界

- **能连到 Mac 4800 端口的 tailnet 设备，就是作品库的主人**：能装类型、装 agent 插件、改设置、读写作品。userspace 模式下
  补丁之前就是这样（伪造 `Host: 127.0.0.1` 即可），补丁只是让浏览器能正常用起来。
- tailnet 里有别人的设备或共享进来的节点时，用 Tailscale ACL 把 `<Mac IP>:4800` 限制给自己的设备。
- 未声明的 Host 仍然回 421，DNS rebinding 防护保留。
- 别名只匹配你声明的那一个，不要把整个 `sslip.io` 交给 tailnet。
