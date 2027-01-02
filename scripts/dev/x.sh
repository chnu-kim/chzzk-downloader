#!/bin/sh
# node와 pnpm을 PATH에 넣고 뒤의 명령을 돌린다. Git Bash와 git 훅은 둘을 못 찾거나 다른 pnpm을 집어 설치에 실패하곤 한다.
#   sh scripts/dev/x.sh <명령> [인자...]
# pnpm은 원래 저장소의 work/tools/pnpm-*/package(로컬 전용)가 있으면 그것을 앞에 둔다. 없으면 PATH에 있는 것을 쓴다.
[ $# -gt 0 ] || { echo "쓰기: sh scripts/dev/x.sh <명령> [인자...]" >&2; exit 2; }
if ! command -v node >/dev/null 2>&1; then
  for d in "/c/Program Files/nodejs" "$HOME/.volta/bin" /opt/homebrew/bin /usr/local/bin; do
    if [ -x "$d/node" ] || [ -x "$d/node.exe" ]; then PATH="$d:$PATH"; break; fi
  done
fi
# 이미 찾은 node도 앞에 둔다: Windows PATH에 짝 안 맞는 따옴표가 있으면 cmd로 도는 pnpm은 그 뒤의 칸을 읽지 못한다
n=$(command -v node 2>/dev/null) && PATH="$(dirname "$n"):$PATH"
common=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || common=
if [ -n "$common" ]; then
  root=$(dirname "$common")
  command -v cygpath >/dev/null 2>&1 && root=$(cygpath -u "$root")
  for d in "$root"/work/tools/pnpm-*/package; do [ -d "$d" ] && PATH="$d:$PATH"; done
fi
export PATH
command -v node >/dev/null 2>&1 || { echo "node를 찾지 못했다" >&2; exit 127; }
exec "$@"
