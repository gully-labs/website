#!/usr/bin/env bash
# Sends the brand library to the gully box (run from the laptop, after team/scripts/build-library.mjs --stage <dir>).
#   team/ops/upload-library.sh <stage dir>
# Unpacks into /srv/gullylabs-team/library/v-<time>, then points the relative link library/current at it in one
# rename (the container bind-mounts the fixed library folder, so it sees the switch at once). The copy before stays
# for rollback (add-banners.sh --rollback on the box); older ones are removed. Refuses when the box disk is above 89 % or would be after the upload.
# The portal reads it read-only at /library (compose.yaml); no restart is needed, the manifest is re-read on change.
set -euo pipefail
STAGE=${1:?stage dir}
BOX=${TEAM_BOX:-deploy@57.128.190.109}
DEST=/srv/gullylabs-team
V=v-$(date -u +%Y%m%dT%H%M%SZ)
[ -f "$STAGE/manifest.json" ] || { echo "no manifest in $STAGE"; exit 1; }
# checked today, whole, and no product that lost many files without a reason in the source list (check-upload.mjs)
LIVE=$(mktemp); trap 'rm -f -- "$LIVE"' EXIT
ssh -o ConnectTimeout=20 "$BOX" "cd '$DEST/library' && if [ -e current ]; then cat current/manifest.json; else echo '{\"products\":[]}'; fi" > "$LIVE"
node "$(dirname "$0")/../scripts/check-upload.mjs" --stage "$STAGE" --live - < "$LIVE"
KB=$(du -skL "$STAGE" | cut -f1)
ssh -o ConnectTimeout=20 "$BOX" "set -e
  read -r size used <<<\"\$(df -Pk / | awk 'NR==2{print \$2, \$3}')\"
  pct=\$(( (used + $KB) * 100 / size ))
  [ \"\$pct\" -le 89 ] || { echo \"REFUSED: disk would be at \$pct %\"; exit 1; }
  mkdir -p '$DEST/library/$V'"
tar -C "$STAGE" -chf - . | ssh -o ConnectTimeout=20 -o ServerAliveInterval=20 "$BOX" "tar -C '$DEST/library/$V' -xf - && chmod -R a+rX '$DEST/library/$V'"
ssh -o ConnectTimeout=20 "$BOX" "set -e; cd '$DEST/library'
  test -f '$V/manifest.json'
  prev=\$(readlink current 2>/dev/null || true)
  [ -z \"\$prev\" ] || echo \"\$prev\" > before.txt
  ln -sfn '$V' current.tmp && mv -T current.tmp current
  for d in v-*; do [ \"\$d\" = '$V' ] || [ \"\$d\" = \"\$prev\" ] || rm -rf -- \"\${d:?}\"; done
  echo \"library $V in place (before: \${prev:-none}): \$(du -sh '$V' | cut -f1); disk \$(df -P / | awk 'NR==2{print \$5}')\""
