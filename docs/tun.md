# 虚拟网卡模式

补丁只放宽 Host。来源地址仍必须是回环，这道检查没有改。userspace 模式天然满足：tailscaled 自己再连一次
`127.0.0.1:<端口>`，daemon 看到的对端就是 `127.0.0.1`。

虚拟网卡不是这样。官方 App、`tailscaled --tun=tailscale0`、容器里的内核 TUN，解密后都把 IP 包写入 `tailscale0`，之后是内核
协议栈的事。目的地址是本机的 tailnet 地址，daemon 只听 `127.0.0.1`，内核直接回 RST。就算用 DNAT 把目的地址改到
`127.0.0.1`，对端仍是对方的 tailnet 地址，daemon 回 **404**（`Not found`），不是 421。421 只表示 Host 不在允许的名字里。

所以虚拟网卡机器上要多做一层，让 daemon 看到的来源变成 `127.0.0.1`。两种做法：

| | userspace | 虚拟网卡 |
|---|---|---|
| tailnet 流量到哪 | tailscaled 进程内的 gVisor netstack | 内核的 `tailscale0` |
| daemon 看到的对端 | `127.0.0.1`（tailscaled 另开的连接） | 对方的 tailnet 地址 |
| 补丁够不够 | 够，声明别名即可 | 不够，还要把来源改成回环 |

## 用 iptables 改写来源

只 DNAT 不够。NAT 可以同时改目的地址和来源地址，conntrack 在回程把两者都还原，浏览器仍以为自己连的是 tailnet 地址。

目的地是本机的包走本地投递，SNAT 要写在 `nat/INPUT`，写在 `POSTROUTING` 不会执行。还要打开 `route_localnet`，否则内核拒绝
把从 `tailscale0` 进来的包送到 `127.0.0.1`。

daemon 端口固定时，两条规则就够（把地址和端口换成自己的）：

```bash
sysctl -w net.ipv4.conf.all.route_localnet=1
sysctl -w net.ipv4.conf.tailscale0.route_localnet=1

iptables -t nat -A PREROUTING -i tailscale0 -p tcp --dport 4800 \
  -j DNAT --to-destination 127.0.0.1:4800
iptables -t nat -A INPUT -i tailscale0 -p tcp -d 127.0.0.1 --dport 4800 \
  -m conntrack --ctstate DNAT --ctorigdst 100.64.0.2 \
  -j SNAT --to-source 127.0.0.1
```

`--ctorigdst` 限定「原本发给本机 tailnet 地址」的连接，本机自己访问 `127.0.0.1:4800` 不会被改写。

验证：

```bash
curl --noproxy '*' -D - -o /dev/null --max-time 8 http://100-64-0-2.sslip.io:4800/
# HTTP/1.1 200 OK
```

用别名得到 200，说明两道检查都过了。同一条连接如果只做了 DNAT、没做 SNAT，会是 404。

## 端口不固定

daemon 的端口可以不是 4800，类型服务器也会占别的回环端口。不要把所有端口都 DNAT：机器上同时有听 `0.0.0.0` 或只绑 tailnet
地址的服务，整段改写会把它们的本地地址改掉，只绑 tailnet 地址的套接字直接收不到连接。

只镜像「当前确实在 `127.0.0.1` 上监听」的端口。`examples/loop-forward.sh` 每 15 秒看一次 `ss`，有变化就重刷：

- `PREROUTING` 里，这些端口 DNAT 到 `127.0.0.1` 同端口；
- `nat/INPUT` 里，这些连接的来源 SNAT 成 `127.0.0.1`；
- 没有回环监听的端口保持原样。

在 `tailscale0` 起来之后跑它（aibox 上由 `run.sh` 在拉起 tailscaled 之前后台启动，网卡还没有时脚本空转）：

```bash
nohup /path/to/loop-forward.sh >/dev/null 2>&1 &
```

规则在机器重启后消失，所以要放进启动脚本，不能只手工加一次。

## 和 socat 的差别

按端口起 `socat TCP-LISTEN:<端口>,bind=<tailnet IP> TCP:127.0.0.1:<端口>` 也能把来源变成 `127.0.0.1`，因为 socat 自己再连
一次回环。它要占住 tailnet 地址上的那个端口，端口不固定时得事先知道端口。iptables 不占端口，可以跟着 `ss` 的结果变。

## 安全边界不变

改写之后，能连到这个端口的 tailnet 设备就是作品库的主人，和 userspace 模式相同。tailnet 里有别人的设备时，用 ACL 把
`<本机 tailnet IP>:4800` 限制给自己的设备。未声明的 Host 仍然回 421。
