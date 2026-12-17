#!/bin/bash
# 虚拟网卡模式：把 tailscale0 上到达本机 tailnet 地址的 TCP，镜像到正在听 127.0.0.1 的同端口。
# DNAT 改目的地址；nat/INPUT 的 SNAT 把来源改成 127.0.0.1（本地投递不走 POSTROUTING）；
# conntrack 在回程还原。补丁版 open-artifacts 因此把 tailnet 连接当成本机连接。
# 没有 127.0.0.1 监听的端口保持原样，0.0.0.0 和只绑 tailnet 地址的套接字不受影响。
# tailscale0 还没起来时循环等待。起来后每 15 秒按当前监听重刷。
# 用法：nohup ./loop-forward.sh >/var/log/loop-forward.log 2>&1 &
# 需要 root，以及 iptables-nft（或把命令换成系统里的 iptables）。
LOG=${LOOP_FORWARD_LOG:-/var/log/loop-forward.log}
mkdir -p "$(dirname "$LOG")" 2>/dev/null || LOG=/tmp/loop-forward.log
exec >>"$LOG" 2>&1
echo "[loop-forward] start $(date -Is)"
sysctl -w net.ipv4.conf.all.route_localnet=1
while true; do
  if ! ip link show tailscale0 >/dev/null 2>&1; then
    sleep 2
    continue
  fi
  sysctl -w net.ipv4.conf.tailscale0.route_localnet=1
  tsip=$(ip -4 -o addr show tailscale0 | awk '{print $4}' | cut -d/ -f1)
  if [ -z "$tsip" ]; then
    sleep 2
    continue
  fi
  want=$(ss -H -ltn src 127.0.0.1 | awk '{n=split($4,a,":"); print a[n]}' | sort -un)
  have=$(iptables-nft -t nat -S TSLOOP 2>/dev/null | awk -F'--dport ' '/DNAT/ {split($2,a," "); print a[1]}' | sort -un)
  snat=$(iptables-nft -t nat -S INPUT 2>/dev/null | grep -c -- "--ctorigdst $tsip" || true)
  if [ "$want" = "$have" ] && [ "${snat:-0}" -ge 1 ]; then
    sleep 15
    continue
  fi
  iptables-nft -t nat -D PREROUTING -i tailscale0 -p tcp -j TSLOOP 2>/dev/null || true
  iptables-nft -t nat -F TSLOOP 2>/dev/null || true
  iptables-nft -t nat -X TSLOOP 2>/dev/null || true
  iptables-nft -t nat -S INPUT 2>/dev/null | grep 'TSLOOP-SNAT' | while read -r _cflag _chain rest; do
    # shellcheck disable=SC2086
    iptables-nft -t nat -D INPUT $rest 2>/dev/null || true
  done
  iptables-nft -t nat -N TSLOOP
  iptables-nft -t nat -A TSLOOP -d 127.0.0.1/32 -j RETURN
  printf '%s\n' "$want" | while read -r port; do
    [ -n "$port" ] || continue
    iptables-nft -t nat -A TSLOOP -p tcp --dport "$port" -j DNAT --to-destination 127.0.0.1:"$port"
  done
  iptables-nft -t nat -A PREROUTING -i tailscale0 -p tcp -j TSLOOP
  iptables-nft -t nat -A INPUT -d 127.0.0.1/32 -i tailscale0 -p tcp \
    -m conntrack --ctstate DNAT --ctorigdst "$tsip" \
    -m comment --comment TSLOOP-SNAT \
    -j SNAT --to-source 127.0.0.1
  echo "[loop-forward] $(date -Is) tsip=$tsip ports=$(printf '%s' "$want" | tr '\n' ' ')"
  sleep 15
done
