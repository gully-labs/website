#!/usr/bin/env bash
# Adds the checked product banners to the brand library on the gully box. Runs ON the box.
#   add-banners.sh <website checkout> <banners dir (library.json + files)>    add and switch
#   add-banners.sh <website checkout> --articles <packs dir>                  add the texts and banners of articles (add-articles.mjs)
#   add-banners.sh --rollback                                                 point current at the version before
# The new version is made of hard links to the live one (only the banners take new space). The live version stays for
# rollback. Refuses above 89 % disk. No restart: the portal reads the manifest again when it changes. Deletes nothing:
# a run that fails leaves its unused v- folder behind and says so.
set -euo pipefail
cd "${TEAM_LIBRARY:-/srv/gullylabs-team/library}"; LIB=$PWD
if [ "${1:-}" = --rollback ]; then
  prev=$(cat before.txt 2>/dev/null || true); [ -n "$prev" ] && [ -f "$prev/manifest.json" ] || { echo "nothing to roll back to"; exit 1; }
  ln -sfn "$prev" current.tmp && mv -T current.tmp current; echo "library back on $prev"; exit 0
fi
SRC=$(realpath "${1:?website checkout}"); WHAT=add-banners
if [ "${2:-}" = --articles ]; then WHAT=add-articles; shift; fi
BAN=$(realpath "${2:?banners dir}")
pct=$(df -P "$LIB" | awk 'NR==2{print $5+0}'); [ "$pct" -le 89 ] || { echo "REFUSED: disk at $pct %"; exit 1; }
CH=$(mktemp); trap 'rm -f -- "$CH"' EXIT
curl -fsS -m 30 https://api.routerhouse.xyz/v1/chains -o "$CH" || { echo "REFUSED: the live chain list was not read, so nobody knows which chains are open"; exit 1; }
chmod 644 "$CH"
cur=$(readlink current); V=v-$(date -u +%Y%m%dT%H%M%SZ)
trap 'rm -f -- "$CH"; [ "$(readlink current)" = "$V" ] || echo "NOT switched; the unused folder $LIB/$V can be deleted by hand" >&2' EXIT
cp -al "$cur" "$V"
docker run --rm --name gullylabs-team-banners --network none --memory 1g --cpus 1 --user "$(id -u):$(id -g)" -v "$SRC:/src:ro" -v "$BAN:/banners:ro" -v "$CH:/chains.json:ro" -v "$LIB/$V:/library" node:24-alpine node "/src/team/scripts/$WHAT.mjs" --library /library --banners /banners --chains /chains.json
chmod -R a+rX "$V"; echo "$cur" > before.txt
ln -sfn "$V" current.tmp && mv -T current.tmp current
echo "library $V in place (before: $cur); roll back: $0 --rollback"
