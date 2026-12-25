#!/usr/bin/env bash
# Chạy thử image: phải phục vụ trong MAX_START giây với uid khác uid lúc build, và
# CLI bake sẵn phải chạy được dưới uid đó.
#
# Dùng: docker-smoke.sh <image>
set -euo pipefail

IMAGE="${1:?image required}"
MAX_START="${MAX_START:-20}"
NAME="dashboard-smoke-$$"
TOKEN="$(printf 'a%.0s' {1..40})"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT

fail() {
  echo "✗ $1" >&2
  docker logs --tail 40 "$NAME" >&2 || true
  exit 1
}

in_box() { docker exec -u 1000:1000 -e HOME=/home/dashboard "$NAME" "$@"; }
code() { in_box curl -s -m 3 -o /dev/null -w '%{http_code}' "$@" || true; }

docker run -d --name "$NAME" -e PUID=1000 -e PGID=1000 -e DEVTEAM_MCP_HTTP_TOKEN="$TOKEN" "$IMAGE" >/dev/null

start=$SECONDS
until [[ "$(code localhost:5174/api/projects)" == 200 ]]; do
  ((SECONDS - start < MAX_START)) || fail "chưa phục vụ sau ${MAX_START}s"
  sleep 0.5
done
echo "✓ phục vụ sau $((SECONDS - start))s"

[[ "$(code localhost:5174/)" == 200 ]] || fail "giao diện không trả 200"
[[ "$(code -X POST localhost:5174/mcp)" == 401 ]] || fail "/mcp không token phải trả 401"
echo "✓ giao diện · /mcp"

for cli in claude cursor-agent rtk gh; do
  in_box "$cli" --version >/dev/null || fail "$cli không chạy được dưới uid 1000"
done
echo "✓ claude · cursor-agent · rtk · gh"

for d in /home/dashboard /home/dashboard/.local/share/claude/versions /data/dashboard-home; do
  in_box test -w "$d" || fail "uid 1000 không ghi được $d"
done
echo "✓ thư mục cần ghi"
