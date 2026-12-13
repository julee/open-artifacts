#!/usr/bin/env bash
# 在 Mac 上安装本仓库 Release 里的补丁版 dsh-open-artifacts 到 DSH 的 web profile。
#   scripts/install-local.sh                # 最新正式 Release
#   scripts/install-local.sh tailnet-v0.27.0
# 环境变量：OA_TAILNET_REPO（默认取本仓库的 origin）、DSH_PROFILE_DIR（默认 ~/.dsh/profiles/web）、
#           OA_TAILNET_DIST（下载目录，默认 ~/.cache/oa-tailnet）。需要已登录的 gh。
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
REPO="${OA_TAILNET_REPO:-$(cd "$here" && gh repo view --json nameWithOwner -q .nameWithOwner)}"
PROFILE="${DSH_PROFILE_DIR:-$HOME/.dsh/profiles/web}"
DIST="${OA_TAILNET_DIST:-$HOME/.cache/oa-tailnet}"
TAG="${1:-$(gh release view -R "${REPO}" --json tagName -q .tagName)}"

echo "仓库 ${REPO}，Release ${TAG}，profile ${PROFILE}"
dir="$DIST/${TAG}"
mkdir -p "$dir"
gh release download "${TAG}" -R "${REPO}" -p '*.tgz' -p '*.sha256' -D "$dir" --clobber
(cd "$dir" && shasum -a 256 -c ./*.sha256)
tgz="$(ls "$dir"/*.tgz | head -1)"

[ -f "${PROFILE}/package.json.bak-oa" ] || cp "${PROFILE}/package.json" "${PROFILE}/package.json.bak-oa"
node -e '
  const fs = require("fs"); const [profile, tgz] = process.argv.slice(1);
  const p = profile + "/package.json"; const d = JSON.parse(fs.readFileSync(p, "utf8"));
  d.dependencies["dsh-open-artifacts"] = "file:" + tgz;
  fs.writeFileSync(p, JSON.stringify(d, null, 2) + "\n");
' "${PROFILE}" "$tgz"
(cd "${PROFILE}" && pnpm install)

vendor="${PROFILE}/node_modules/dsh-open-artifacts/vendor/open-artifacts.mjs"
grep -q OPEN_ARTIFACTS_LOCAL_ALIASES "$vendor" || { echo "安装后的插件里没有补丁，停止" >&2; exit 1; }
node "$vendor" daemon stop >/dev/null 2>&1 || true
echo "已安装 ${TAG}。daemon 已停止，下次使用时自动启动新版本；请重启 dsh web。"
