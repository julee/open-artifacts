// FlClash（Clash Meta 内核）覆写脚本：让 Open Artifacts 的别名经 Tailscale 出站到 Mac。
// 改掉下面三个变量。已有 Tailscale 出站时，TS 填它的名字（存在同名出站就不会再加一个）。
function main(config) {
  var TS = "Tailscale";                    // Tailscale 出站的名字
  var MAC_TS_IP = "100.64.0.2";            // Mac 的 Tailscale IP
  var OA_ALIAS = "100-64-0-2.sslip.io";    // Mac 上 local-aliases 里声明的别名

  function pushUnique(list, value) {
    for (var i = 0; i < list.length; i++) if (list[i] === value) return;
    list.push(value);
  }

  config.proxies = config.proxies || [];
  var exists = false;
  for (var i = 0; i < config.proxies.length; i++) {
    if (config.proxies[i] && config.proxies[i].name === TS) {
      exists = true;
      break;
    }
  }
  if (!exists) {
    config.proxies.push({
      name: TS,
      type: "tailscale",
      "auth-key": "__tailscale_auth_key__",
      hostname: "__hostname__",
      "accept-routes": true,
      udp: true
    });
  }

  // *.ts.net 不在公网 DNS：交给 Tailscale 解析，并且不分配 fake-ip
  config.dns = config.dns || {};
  config.dns["nameserver-policy"] = config.dns["nameserver-policy"] || {};
  config.dns["nameserver-policy"]["+.ts.net"] = "ts://" + TS;

  var filters = Array.isArray(config.dns["fake-ip-filter"]) ? config.dns["fake-ip-filter"] : [];
  if (filters.indexOf("*.ts.net") < 0) pushUnique(filters, "+.ts.net");
  // 别名及其子域名（sheets.type.<别名>、art_xxx.frame.<别名>）要拿到真实 IP
  pushUnique(filters, "+." + OA_ALIAS);
  config.dns["fake-ip-filter"] = filters;

  // 别名写进 hosts：不依赖公网 DNS，作品 id 也不会出现在 DNS 查询里
  config.dns["use-hosts"] = true;
  config.hosts = config.hosts || {};
  config.hosts["+." + OA_ALIAS] = MAC_TS_IP;

  config.rules = config.rules || [];
  config.rules.unshift(
    "DOMAIN-SUFFIX," + OA_ALIAS + "," + TS,
    "DOMAIN-SUFFIX,ts.net," + TS,
    "IP-CIDR,100.64.0.0/10," + TS + ",no-resolve",
    "IP-CIDR6,fd7a:115c:a1e0::/48," + TS + ",no-resolve"
  );

  return config;
}
