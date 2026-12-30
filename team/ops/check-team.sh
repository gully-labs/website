#!/usr/bin/env bash
# Check a branch of the team portal on the gully box WITHOUT releasing it: build the image, the tests inside it, the UI
# gate on a seeded candidate (every screen, 6 widths x 2 themes: its pictures are the pixel references), the
# shell-uniform gate and the four journeys of a release. Nothing that serves people is touched: own image repository (gullylabs-team-chk), own containers
# (gullylabs-team-chk*), the project's own gate network, no host port. Everything it made is removed at the end; the
# run folder (logs and pictures) stays until the caller deletes it.
#
# From the laptop (a dropped connection does not stop it; the driver runs detached on the box):
#   git -C <website> archive <commit> | ssh <gully box> 'D=/srv/gullylabs-team/checks/<commit>; mkdir -p $D/src && tar -xf - -C $D/src'
#   ssh <gully box> "bash /srv/gullylabs-team/checks/<commit>/src/team/ops/check-team.sh --src /srv/gullylabs-team/checks/<commit>/src --sha <commit>"
#   ssh <gully box> "bash <run>/check-team.sh --attach <run>"        # prints the end of the log and exits with its code
# Codes: 75 = still running (ask again), 76 = another team check held the lock (start again later), 143 = stopped by a signal.
set -euo pipefail
HOME_DIR=/srv/gullylabs-team
REPO=gullylabs-team-chk; UICAND=gullylabs-team-chkui; JCAND=gullylabs-team-chkj; GNET=gullylabs-team-gate
SRC=""; SHA=""; MODE=run; RUN=""
while [ $# -gt 0 ]; do case "$1" in
  --src) SRC=$2; shift ;; --sha) SHA=$2; shift ;; --attach) MODE=attach; RUN=$2; shift ;; --driver) MODE=driver; RUN=$2; shift ;;
  *) echo "unknown option $1" >&2; exit 2 ;; esac; shift; done
say() { printf '%s %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }

if [ "$MODE" = attach ]; then
  [ -s "$RUN/rc" ] || { tail -n 5 "$RUN/driver.log" 2>/dev/null || true; echo "still running"; exit 75; }
  tail -n 60 "$RUN/driver.log"; exit "$(cat "$RUN/rc")"
fi
[ -n "$SRC" ] && [ -n "$SHA" ] && [ -f "$SRC/team/Dockerfile" ] || { echo "need --src <clean source folder> --sha <commit>" >&2; exit 2; }
case "$SHA" in *[!0-9a-f]*|"") echo "bad --sha" >&2; exit 2 ;; esac
if [ "$MODE" = run ]; then
  RUN=$HOME_DIR/checks/run-$(date -u +%Y%m%dT%H%M%SZ)-$SHA; mkdir -p "$RUN"
  cp "$0" "$RUN/check-team.sh"
  setsid nohup bash "$RUN/check-team.sh" --driver "$RUN" --src "$SRC" --sha "$SHA" > "$RUN/driver.log" 2>&1 < /dev/null &
  echo "$RUN"; exit 0
fi

# ---- the detached driver ----
# The whole check takes ONE place in the box's job queue (a place per step would send it to the back eight times).
# Exit 75 from the queue = a release holds the box: wait and ask again.
if [ -x /srv/tmp/agent-slot.sh ] && [ -z "${CHECK_IN_SLOT:-}" ]; then
  export CHECK_IN_SLOT=1
  while :; do
    rc=0; /srv/tmp/agent-slot.sh bash "$RUN/check-team.sh" --driver "$RUN" --src "$SRC" --sha "$SHA" || rc=$?
    [ -s "$RUN/rc" ] && exit "$(cat "$RUN/rc")"
    [ "$rc" = 75 ] || { echo "$rc" > "$RUN/rc"; exit "$rc"; }
    sleep 60
  done
fi
TAG=$SHA; LOCKED=0
finish() { trap - ERR TERM INT HUP; if [ "$LOCKED" = 1 ]; then docker rm -f "$UICAND" "$JCAND" $(docker ps -aq --filter "name=^${REPO}-step-") >/dev/null 2>&1 || true; docker image rm "$REPO:$TAG" >/dev/null 2>&1 || true; fi; echo "$1" > "$RUN/rc.tmp" && mv -f "$RUN/rc.tmp" "$RUN/rc"; say "EXIT $1"; exit "$1"; }
trap 'finish 1' ERR
# a kill or a dropped session cleans up too and leaves its code, so --attach never says "still running" for ever
trap 'say "stopped by a signal"; finish 143' TERM INT HUP
USED=$(df --output=pcent / | tail -1 | tr -dc 0-9)
[ "$USED" -le 89 ] || { say "disk is ${USED} % used (guard 89 %)"; finish 1; }
# one check at a time; a release always wins (its lock is .deploy.lock, never taken here)
exec 9>"$HOME_DIR/.check.lock"; flock -n 9 || { say "another team check is running: start this one again when it has ended"; finish 76; }
LOCKED=1
healthy() { for _ in $(seq 1 30); do docker exec "$1" wget -qO- -T 3 http://127.0.0.1:8080/healthz >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }

say "build $REPO:$TAG"
SLOT=""
$SLOT timeout -k 30 900 docker build --cpu-quota 100000 --memory 1g -f "$SRC/team/Dockerfile" -t "$REPO:$TAG" "$SRC" > "$RUN/build.log" 2>&1 || { tail -20 "$RUN/build.log"; finish 1; }

say "tests inside the image"
docker run --rm --name "$REPO-step-tests" --init --memory 512m --cpus 1 --network none -e NODE_ENV=test -v "$SRC/team/scripts:/app/team/scripts:ro" "$REPO:$TAG" \
  sh -c 'node --test --test-force-exit --test-reporter=tap team/scripts/test-*.mjs' > "$RUN/test.log" 2>&1 || { grep -E '^not ok|^# ' "$RUN/test.log" | tail -30; finish 1; }
say "$(grep -E '^# (pass|fail)' "$RUN/test.log" | tr '\n' ' ')"

say "the website's own rules on the whole source"
docker run --rm --name "$REPO-step-rules" --init --memory 512m --cpus 1 --network none -e REPO_SOURCE=1 -v "$SRC:/src:ro" -w /src "$REPO:$TAG" \
  node --test --test-force-exit --test-reporter=tap team/scripts/test-source-rules.mjs > "$RUN/source-rules.log" 2>&1 || { tail -40 "$RUN/source-rules.log"; finish 1; }

docker network inspect "$GNET" >/dev/null 2>&1 || docker network create "$GNET" >/dev/null
IMG=gully/ci-pw163:latest; docker image inspect "$IMG" >/dev/null 2>&1 || IMG=mcr.microsoft.com/playwright:v1.63.0-noble

say "UI gate on a seeded candidate"
docker rm -f "$UICAND" >/dev/null 2>&1 || true
LIBMOUNT=""; [ -f "$HOME_DIR/library/current/manifest.json" ] && LIBMOUNT="-v $HOME_DIR/library:/library:ro -e TEAM_LIBRARY_DIR=/library/current"
docker run -d --name "$UICAND" --init --memory 768m --cpus 1 --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000 --network "$GNET" \
  -v "$SRC/team/scripts:/app/team/scripts:ro" $LIBMOUNT -e NODE_ENV=test -e TEAM_DEV_LOGIN=1 -e TEAM_OWNER_SUB=design-owner -e TEAM_HASH_SALT=ui -e TEAM_BASE_URL=http://$UICAND:8080 \
  "$REPO:$TAG" sh -c 'node team/scripts/seed-design.mjs /data && exec node team/server/app.mjs' >/dev/null
healthy "$UICAND" || { docker logs --tail 30 "$UICAND"; say "UI candidate did not start"; finish 1; }
mkdir -p "$RUN/ui"; chmod 777 "$RUN/ui"
uigate() { # $1 who, $2 log
  $SLOT timeout -k 30 1800 docker run --rm --name "$REPO-step-ui" --init --memory 3g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
    -v "$SRC/team/ops:/gate:ro" -v "$SRC/server/data:/reg:ro" -v "$RUN/ui:/out" "$IMG" node /gate/ui-gate.mjs --base "http://$UICAND:8080" --out /out --who "$1" > "$2" 2>&1
}
UIOK=0
uigate owner "$RUN/ui-gate.log" || UIOK=1
uigate amb,staff "$RUN/ui-gate-team.log" || UIOK=1
say "owner: $(tail -1 "$RUN/ui-gate.log")"
say "team: $(tail -1 "$RUN/ui-gate-team.log")"

say "shell-uniform gate"
mkdir -p "$RUN/shell"; chmod 777 "$RUN/shell"
SHOK=0
docker run --rm --name "$REPO-step-shellcopy" --network none --memory 256m --cpus 1 "$REPO:$TAG" node team/web/gully-shell/tools/shell-uniform.mjs copy team/web/gully-shell > "$RUN/shell-copy.log" 2>&1 \
  || { tail -20 "$RUN/shell-copy.log"; say "shell-uniform: the copy of the shell is not the package"; SHOK=1; }
SHCK=$(docker exec "$UICAND" node -e 'fetch("http://127.0.0.1:8080/auth/dev?as=owner@gullylabs.xyz",{redirect:"manual"}).then(r=>console.log((r.headers.get("set-cookie")||"").split(";")[0]),()=>console.log(""))')
[ -n "$SHCK" ] || { say "shell-uniform: no test sign-in on the UI candidate"; finish 1; }
printf '%s' '{"button":".btn","primary":".btn.pri","card":".card","figures":".mono"}' > "$RUN/shell/selectors.json"
timeout -k 30 600 docker run --rm --name "$REPO-step-shell" --init --memory 2g --cpus 2 --network "container:$UICAND" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT=/usr/lib/node_modules/playwright/index.mjs \
  -v "$SRC/team/web/gully-shell:/shell:ro" -v "$RUN/shell:/out" "$IMG" node /shell/tools/shell-uniform.mjs measure --spec /shell/shell.json \
  --url "http://127.0.0.1:8080/" --url "http://127.0.0.1:8080/tasks" --selectors /out/selectors.json --theme-key team-theme --cookie "$SHCK" --wait ".gls-page-h h1" --report /out/shell-uniform.json > "$RUN/shell-uniform.log" 2>&1 \
  || { tail -40 "$RUN/shell-uniform.log"; say "shell-uniform gate red"; SHOK=1; }
say "$(tail -1 "$RUN/shell-uniform.log")"

# The journeys of a release, on the same candidates a release uses (recorded transactions, stand-in X, simulated Base).
# Each one runs even when another is red, so one run lists everything.
JOK=0
pw() { # $1 name, $2 seconds, rest: the script and its options
  local n=$1 t=$2; shift 2; mkdir -p "$RUN/$n"; chmod 777 "$RUN/$n"
  $SLOT timeout -k 30 "$t" docker run --rm --name "$REPO-step-$n" --init --memory 3g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
    -v "$SRC/team/ops:/gate:ro" -v "$SRC:/src:ro" -v "$RUN/$n:/out" "$IMG" node "$@" --out /out > "$RUN/$n.log" 2>&1 || { JOK=1; say "$n red"; tail -25 "$RUN/$n.log" | cut -c1-400; }
  say "$n: $(tail -1 "$RUN/$n.log" | cut -c1-200)"
}
say "journeys"
pw chat-journey 900 /gate/chat-journey.mjs --base "http://$UICAND:8080"
docker rm -f "$JCAND" >/dev/null 2>&1 || true
docker run -d --name "$JCAND" --init --memory 768m --cpus 1 --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000 --network "$GNET" \
  -v "$SRC/team/scripts:/app/team/scripts:ro" -e NODE_ENV=test -e TEAM_DEV_LOGIN=1 -e TEAM_OWNER_SUB=design-owner -e TEAM_HASH_SALT=journeys -e TEAM_BASE_URL=http://$JCAND:8080 \
  -e 'TEAM_RPC_TEMPLATE=http://127.0.0.1:8545/evm/{chainId}' -e TEAM_BASE_RPC=http://127.0.0.1:8796/evm/8453 \
  "$REPO:$TAG" sh -c 'node team/scripts/seed-journeys.mjs /data && (node team/scripts/fixture-rpc.mjs --port 8545 &) && (node team/scripts/fake-base.mjs --port 8796 --host 0.0.0.0 &) && exec node team/server/app.mjs' >/dev/null
if healthy "$JCAND"; then
  pw journeys 900 /gate/journeys.mjs --base "http://$JCAND:8080" --src /src
  pw apply-journey 1200 /gate/apply-journey.mjs --base "http://$JCAND:8080" --src /src
  pw pay-journey 600 /gate/pay-journey.mjs --base "http://$JCAND:8080" --rpc "http://$JCAND:8796" --src /src
else docker logs --tail 30 "$JCAND"; say "journey candidate did not start"; JOK=1; fi

if [ "$UIOK" != 0 ]; then say "UI gate red: findings"; grep -hE '^(FAIL|  - | {2}[a-z])' "$RUN/ui-gate.log" "$RUN/ui-gate-team.log" | sort | uniq -c | sort -rn | head -80 || true; fi
[ "$UIOK" = 0 ] && [ "$SHOK" = 0 ] && [ "$JOK" = 0 ] || finish 1
say "all green: $(ls "$RUN/ui" | wc -l) pictures in $RUN/ui"
finish 0
