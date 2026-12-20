#!/usr/bin/env bash
# Deploy of the team portal (container gully-team), run ON the box from the uploaded website checkout (the folder that
# holds compose.yaml and .env), from a clean `git archive` of origin/main.
#
#   team/ops/deploy-team.sh --sha <sha>            start a detached run; prints the run folder
#   team/ops/deploy-team.sh --attach <run folder>  follow a run (safe to drop and re-attach)
#   team/ops/deploy-team.sh --rollback             put the previous image back
#   team/ops/deploy-team.sh --dry-run --sha <sha>  preflight and candidate checks only
#
# The run is detached (setsid + nohup, log and exit code in the run folder), so a dropped SSH session never kills it.
# Order: preflight (disk under 89 %, no other release waiting) -> build with CPU and memory limits -> tests inside the
# image -> candidate container on an empty data folder (health, sign-in page, noindex, signed-out API refused) ->
# swap -> live checks through gully-web -> on any red, the previous image goes back.
# Only gully-* containers, images and volumes are touched.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$ROOT"
NAME=gully-team; REPO=gully-team; CAND=gully-team-candidate; NETWORK=gully_default
WEB_LOCAL=${GULLY_WEB_PORT:-8099}; HOSTNAME_PUBLIC=team.gullylabs.xyz
SHA=""; MODE=run; DRY=0; RUN=""; RB=0
while [ $# -gt 0 ]; do case "$1" in
  --sha) SHA=$2; shift ;; --dry-run) DRY=1 ;; --rollback) RB=1 ;; --attach) MODE=attach; RUN=$2; shift ;;
  --driver) MODE=driver; RUN=$2; shift ;; *) echo "unknown option $1" >&2; exit 2 ;; esac; shift; done
say() { printf '%s %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
guard() { for n in "$@"; do case "$n" in gully-?*|gully_?*) ;; *) echo "refusing to touch '$n'" >&2; exit 2 ;; esac; done; }

if [ "$MODE" = attach ]; then
  while [ ! -s "$RUN/rc" ]; do tail -n 5 "$RUN/driver.log" 2>/dev/null || true; sleep 10; done
  tail -n 40 "$RUN/driver.log"; exit "$(cat "$RUN/rc")"
fi
if [ "$MODE" = run ]; then
  RUN=${TEAM_RUN_DIR:-/srv/tmp}/team-$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$RUN"
  setsid nohup bash "$0" --driver "$RUN" $([ "$RB" = 1 ] && echo --rollback) $([ -n "$SHA" ] && echo --sha "$SHA") $([ "$DRY" = 1 ] && echo --dry-run) > "$RUN/driver.log" 2>&1 < /dev/null &
  echo "$RUN"; exit 0
fi

# ---- the detached driver ----
finish() { echo "$1" > "$RUN/rc.tmp" && mv -f "$RUN/rc.tmp" "$RUN/rc"; say "EXIT $1"; exit "$1"; }
trap 'finish 1' ERR
LOCK=$ROOT/.team-deploy.lock
exec 9>"$LOCK"; flock -n 9 || { say "another team deploy is running"; finish 75; }
guard "$NAME" "$CAND" "$NETWORK" "$REPO"
prev_tag() { docker container inspect -f '{{.Config.Image}}' "$NAME" 2>/dev/null | sed 's/.*://' || true; }
up() { GULLY_TEAM_TAG=$1 docker compose up -d --no-deps --no-build team; }
healthy() { for _ in $(seq 1 30); do docker exec "$1" wget -qO- -T 3 http://127.0.0.1:8080/healthz >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
live_checks() {
  local h=(-H "Host: $HOSTNAME_PUBLIC") u="http://127.0.0.1:$WEB_LOCAL"
  curl -fsS -m 5 "${h[@]}" "$u/healthz" >/dev/null || { say "live: /healthz through gully-web failed"; return 1; }
  curl -fsS -m 5 "${h[@]}" "$u/signin" | grep -q 'Sign in with Oriden' || { say "live: sign-in page"; return 1; }
  curl -sS -m 5 -D - -o /dev/null "${h[@]}" "$u/signin" | grep -qi '^x-robots-tag:.*noindex' || { say "live: noindex header missing"; return 1; }
  [ "$(curl -sS -m 5 -o /dev/null -w '%{http_code}' "${h[@]}" "$u/api/people")" = 401 ] || { say "live: signed-out API is not refused"; return 1; }
  [ "$(curl -sS -m 5 -o /dev/null -w '%{http_code}' "${h[@]}" "$u/auth/dev?as=owner@gullylabs.xyz")" = 404 ] || { say "live: the test sign-in answers in production"; return 1; }
}

PREV=$(prev_tag)
if [ "$RB" = 1 ]; then
  OLD=$(cat "$ROOT/.team-prev-tag" 2>/dev/null || true)
  [ -n "$OLD" ] || { say "no previous image recorded"; finish 1; }
  say "rollback to $REPO:$OLD"; up "$OLD"
  if healthy "$NAME" && live_checks; then finish 0; fi
  finish 1
fi

[ -n "$SHA" ] || { say "--sha is required"; finish 2; }
USED=$(df --output=pcent / | tail -1 | tr -dc 0-9)
[ "$USED" -le 89 ] || { say "PREFLIGHT FAIL: disk ${USED}% used (guard 89%)"; finish 1; }
for w in /srv/tmp/*-wants-lock; do [ -e "$w" ] && { say "PREFLIGHT FAIL: $w is set, another release goes first"; finish 75; }; done
grep -q '^TEAM_OWNER_SUB=' .env && grep -q '^TEAM_HASH_SALT=' .env || { say "PREFLIGHT FAIL: TEAM_OWNER_SUB and TEAM_HASH_SALT must be in .env"; finish 1; }
grep -q '^TEAM_DEV_LOGIN=' .env && { say "PREFLIGHT FAIL: TEAM_DEV_LOGIN must not be in .env"; finish 1; }

say "build $REPO:$SHA"
SLOT=""; [ -x /srv/tmp/agent-slot.sh ] && SLOT="env SLOT_PRIORITY=deploy /srv/tmp/agent-slot.sh"
$SLOT timeout -k 30 900 docker build --cpu-quota 100000 --memory 1g -f team/Dockerfile -t "$REPO:$SHA" . > "$RUN/build.log" 2>&1 || { tail -20 "$RUN/build.log"; finish 1; }

say "tests inside the image"
docker run --rm --init --memory 512m --cpus 1 --network none -e NODE_ENV=test -v "$ROOT/team/scripts:/app/team/scripts:ro" "$REPO:$SHA" node --test team/scripts/test-team.mjs > "$RUN/test.log" 2>&1 || { tail -40 "$RUN/test.log"; finish 1; }

say "candidate checks"
docker rm -f "$CAND" >/dev/null 2>&1 || true
docker run -d --name "$CAND" --init --memory 256m --cpus 0.5 --network "$NETWORK" --read-only --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000 \
  -e TEAM_OWNER_SUB=candidate -e TEAM_HASH_SALT=candidate -e TEAM_BASE_URL=https://$HOSTNAME_PUBLIC "$REPO:$SHA" >/dev/null
c_ok=1
healthy "$CAND" || c_ok=0
if [ "$c_ok" = 1 ]; then
  docker exec "$CAND" wget -qO- http://127.0.0.1:8080/signin | grep -q 'Sign in with Oriden' || c_ok=0
  docker exec "$CAND" wget -qO- http://127.0.0.1:8080/robots.txt | grep -q 'Disallow: /' || c_ok=0
  docker exec "$CAND" wget -qO- http://127.0.0.1:8080/api/people >/dev/null 2>&1 && c_ok=0
  docker exec "$CAND" wget -qO- 'http://127.0.0.1:8080/auth/dev?as=x' >/dev/null 2>&1 && c_ok=0
fi
[ "$c_ok" = 1 ] || docker logs --tail 30 "$CAND" 2>&1 | sed 's/^/  cand| /'
docker rm -f "$CAND" >/dev/null 2>&1 || true
[ "$c_ok" = 1 ] || { say "candidate checks failed"; finish 1; }
[ "$DRY" = 1 ] && { say "dry run: stopping before the swap"; finish 0; }

say "swap (previous image: ${PREV:-none})"
[ -n "$PREV" ] && echo "$PREV" > "$ROOT/.team-prev-tag"
up "$SHA"
if healthy "$NAME" && live_checks; then
  echo "$SHA" > "$ROOT/TEAM_DEPLOYED_SHA"
  # keep the live image and the two before it
  docker image ls "$REPO" --format '{{.Tag}} {{.CreatedAt}}' | sort -k2 -r | awk 'NR>3 {print $1}' | while read -r t; do [ "$t" = "$SHA" ] || [ "$t" = "$PREV" ] || docker image rm "$REPO:$t" >/dev/null 2>&1 || true; done
  say "live: $REPO:$SHA"; finish 0
fi
say "live checks failed: rolling back"
if [ -n "$PREV" ]; then up "$PREV"; healthy "$NAME" && say "rolled back to $REPO:$PREV" || say "ROLLBACK FAILED: check gully-team by hand"; else docker compose stop team; say "first deploy: portal stopped"; fi
finish 1
