#!/usr/bin/env bash
# Deploy of team.gullylabs.xyz on the gully box: compose project gullylabs-team in /srv/gullylabs-team, container
# gullylabs-team on the `edge` network (no host port), volume gullylabs-team-data. Runs ON the box.
#
#   deploy-team.sh --src <git archive dir> --sha <sha>   start a detached run; prints the run folder
#   deploy-team.sh --attach <run folder>                 follow a run (safe to drop and re-attach)
#   deploy-team.sh --rollback                            put the previous image back
#   deploy-team.sh --dry-run --src <dir> --sha <sha>     everything up to the swap
#
# Detached (setsid + nohup; log and rc in the run folder): a dropped SSH session never kills it.
# Order: preflight (disk <= 89 %, no release waiting, .env complete) -> build (CPU and memory capped) -> tests in the
# image, the website's own rules on the whole source -> candidate on an empty data folder (health, sign-in, noindex, signed-out API refused, no test sign-in, no
# internal data on the public sign-in and apply pages, every other page sends a signed-out visitor to sign-in) -> sign-in icon gate (the
# kit's own gate, from gully-ops sites/_shared/signin-icons, in /srv/gullylabs-team/signin-kit) -> UI gate on a seeded
# candidate (ui-gate.mjs: 6 widths x 2 themes, layout rules) -> shell-uniform gate (the one Gully Labs app shell: copy
# check and the shell as drawn, dark and light) -> journey gate on a seeded candidate whose chain reads are
# answered from recorded real mainnet transactions (ops/journeys.mjs: sign in, take an on-chain task, send the hash, see
# Verified, lead approves, points; 390 and 1440, dark and light) -> apply journey gate (ops/apply-journey.mjs: a
# non-member applies with X mocked, the owner approves or rejects; 390, 768, 1440) -> swap -> live checks in the container and through the edge Caddy
# (--resolve, once the site block exists) -> on any red, the previous image returns.
# Touches only gullylabs-team* containers, images, volumes and files under /srv/gullylabs-team.
set -euo pipefail
HOME_DIR=/srv/gullylabs-team
NAME=gullylabs-team; REPO=gullylabs-team; CAND=gullylabs-team-candidate; UICAND=gullylabs-team-uicand; JCAND=gullylabs-team-jcand
HOST=team.gullylabs.xyz
SRC=""; SHA=""; MODE=run; DRY=0; RUN=""; RB=0
while [ $# -gt 0 ]; do case "$1" in
  --src) SRC=$2; shift ;; --sha) SHA=$2; shift ;; --dry-run) DRY=1 ;; --rollback) RB=1 ;; --attach) MODE=attach; RUN=$2; shift ;;
  --driver) MODE=driver; RUN=$2; shift ;; *) echo "unknown option $1" >&2; exit 2 ;; esac; shift; done
say() { printf '%s %s\n' "$(date -u +%H:%M:%SZ)" "$*"; }
guard() { for n in "$@"; do case "$n" in gullylabs-team|gullylabs-team-?*) ;; *) echo "refusing to touch '$n'" >&2; exit 2 ;; esac; done; }

if [ "$MODE" = attach ]; then
  while [ ! -s "$RUN/rc" ]; do tail -n 3 "$RUN/driver.log" 2>/dev/null || true; sleep 15; done
  tail -n 40 "$RUN/driver.log"; exit "$(cat "$RUN/rc")"
fi
if [ "$MODE" = run ]; then
  mkdir -p "$HOME_DIR/runs"; RUN=$HOME_DIR/runs/$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$RUN"
  cp "$0" "$RUN/deploy-team.sh"
  setsid nohup bash "$RUN/deploy-team.sh" --driver "$RUN" $([ "$RB" = 1 ] && echo --rollback) ${SRC:+--src "$SRC"} ${SHA:+--sha "$SHA"} $([ "$DRY" = 1 ] && echo --dry-run) > "$RUN/driver.log" 2>&1 < /dev/null &
  echo "$RUN"; exit 0
fi

# ---- the detached driver ----
finish() { docker rm -f "$CAND" "$UICAND" "$JCAND" >/dev/null 2>&1 || true; echo "$1" > "$RUN/rc.tmp" && mv -f "$RUN/rc.tmp" "$RUN/rc"; say "EXIT $1"; exit "$1"; }
trap 'finish 1' ERR
cd "$HOME_DIR"
exec 9>"$HOME_DIR/.deploy.lock"; flock -n 9 || { say "another team deploy is running"; finish 75; }
guard "$NAME" "$CAND" "$UICAND" "$JCAND" "$REPO" gullylabs-team-gate
prev_tag() { docker container inspect -f '{{.Config.Image}}' "$NAME" 2>/dev/null | sed 's/.*://' || true; }
up() { TEAM_TAG=$1 docker compose -f "$HOME_DIR/compose.yaml" up -d --no-build; }
healthy() { for _ in $(seq 1 30); do docker exec "$1" wget -qO- -T 3 http://127.0.0.1:8080/healthz >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
status_of() { docker exec "$1" node -e 'fetch("http://127.0.0.1:8080"+process.argv[1],{redirect:"manual"}).then(r=>console.log(r.status),()=>console.log(0))' "$2" 2>/dev/null; }
edge_block() { docker exec caddy grep -q "^team.gullylabs.xyz" /etc/caddy/Caddyfile 2>/dev/null; }
# The public apply page and its counts, read signed out: they answer, and hold no email but the contact and no wallet address.
public_clean() {
  docker exec "$1" wget -qO- -T 8 http://127.0.0.1:8080/apply > "$2.html" && docker exec "$1" wget -qO- -T 8 http://127.0.0.1:8080/api/public/join > "$2.json" || { say "public: /apply or its counts do not answer"; return 1; }
  grep -q 'href="/auth/start?as=team"' "$2.html" && grep -q '"jobs":{' "$2.json" || { say "public: /apply is not the jobs page"; return 1; }
  if cat "$2.html" "$2.json" | grep -oE '0x[0-9a-fA-F]{40}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' | grep -vx 'team@gullylabs.xyz' | grep -q .; then say "public: internal data on /apply"; return 1; fi
}
# holds <grep options and pattern> -- <command>: the command must succeed and its whole answer must match. The answer is read to
# the end first: "command | grep -q" stops reading at the first match, the command then fails on the closed pipe, and pipefail
# turned a good page into a red release (2026-12-28, 23:01 UTC: curl (23), the release rolled itself back).
holds() { local g=() t; while [ "$1" != -- ]; do g+=("$1"); shift; done; shift; t=$("$@") || return 1; grep -q "${g[@]}" <<< "$t"; }
live_checks() {
  holds 'data-signin-option="gullyid"' -- docker exec "$NAME" wget -qO- -T 5 http://127.0.0.1:8080/signin || { say "live: sign-in page"; return 1; }
  [ "$(status_of "$NAME" /api/people)" = 401 ] || { say "live: signed-out API is not refused"; return 1; }
  [ "$(status_of "$NAME" /api/cc/summary)" = 401 ] || { say "live: the Command Center summary answers without its token"; return 1; }
  [ "$(status_of "$NAME" /internal/team)" = 200 ] || { say "live: the team counts for the business feed do not answer"; return 1; }
  [ "$(status_of "$NAME" '/auth/dev?as=owner@gullylabs.xyz')" = 404 ] || { say "live: the test sign-in answers in production"; return 1; }
  # /apply is public since 2026-12-26 (team/server/join.mjs); the release before it sent /apply to sign-in, so a rollback skips this
  [ "$RB" = 1 ] || public_clean "$NAME" "$RUN/live-apply" || { say "live: the public apply page"; return 1; }
  [ "$(status_of "$NAME" /api/apply)" = 401 ] || { say "live: the apply API answers signed out"; return 1; }
  [ "$(status_of "$NAME" '/auth/dev/apply?sub=abc')" = 404 ] || { say "live: the test applicant sign-in answers in production"; return 1; }
  if edge_block; then
    local r=(--resolve "$HOST:443:127.0.0.1" -k -sS -m 10)
    holds 'data-signin-option="gullyid"' -- curl "${r[@]}" "https://$HOST/signin" || { say "live: sign-in through the edge"; return 1; }
    holds -i '^x-robots-tag:.*noindex' -- curl "${r[@]}" -D - -o /dev/null "https://$HOST/signin" || { say "live: noindex through the edge"; return 1; }
    [ "$(curl "${r[@]}" -o /dev/null -w '%{http_code}' "https://$HOST/api/me")" = 401 ] || { say "live: signed-out API through the edge"; return 1; }
    say "live: edge checks green"
  else say "live: no edge block for $HOST yet (container checks only)"; fi
}

# The shared fit check on the public page of the portal (cut text, anything off the edge or overlapping, two scroll bars, empty boxes, small targets, low contrast, 360 to 1920 px, dark + light).
# The signed-in screens are measured by ui-gate.mjs and shell-uniform on the seeded candidate above. A finding (seen twice) = rollback.
FITKIT=$HOME_DIR/fit-kit
fits() {
  edge_block || { say "fit check: no edge block for $HOST yet, nothing to open"; return 0; }
  local rc=0
  SLOT_PRIORITY=deploy FIT_TRIES=60 FIT_OUT="$RUN/fit-check" bash "$FITKIT/sites/_shared/fit-check/box.sh" gully-labs --only "$HOST" > "$RUN/fit-check.log" 2>&1 || rc=$?
  grep -E '^(NEW|once|fixed|FIT CHECK)' "$RUN/fit-check.log" | tail -30 || true
  [ "$rc" = 0 ] || { say "fit check red (rc $rc; $RUN/fit-check.log, pictures $RUN/fit-check/shots)"; return 1; }
}

PREV=$(prev_tag)
if [ "$RB" = 1 ]; then
  OLD=$(cat "$HOME_DIR/.prev-tag" 2>/dev/null || true)
  [ -n "$OLD" ] || { say "no previous image recorded"; finish 1; }
  say "rollback to $REPO:$OLD"; up "$OLD"
  if healthy "$NAME" && live_checks; then finish 0; fi
  finish 1
fi

[ -n "$SHA" ] && [ -d "$SRC/team" ] || { say "--src (git archive with team/) and --sha are required"; finish 2; }
USED=$(df --output=pcent / | tail -1 | tr -dc 0-9)
[ "$USED" -le 89 ] || { say "PREFLIGHT FAIL: disk ${USED}% used (guard 89%)"; finish 1; }
for w in /srv/tmp/*-wants-lock; do [ -e "$w" ] && { say "PREFLIGHT FAIL: $w is set, another release goes first"; finish 75; }; done
for k in TEAM_OWNER_SUB TEAM_HASH_SALT TEAM_BASE_URL; do grep -q "^$k=." .env || { say "PREFLIGHT FAIL: $k missing in $HOME_DIR/.env"; finish 1; }; done
grep -q '^TEAM_DEV_LOGIN=' .env && { say "PREFLIGHT FAIL: TEAM_DEV_LOGIN must not be in .env"; finish 1; }
grep -Eq '^TEAM_BASE_RPC=.*(gullyrpc|gullychain)\.xyz' .env && { say "PREFLIGHT FAIL: TEAM_BASE_RPC uses a retired domain (use rpc.railhaus.xyz)"; finish 1; }
docker network inspect edge >/dev/null 2>&1 || { say "PREFLIGHT FAIL: no edge network"; finish 1; }
GATEKIT=$HOME_DIR/signin-kit
[ -f "$GATEKIT/tools/box-signin-gate.sh" ] || { say "PREFLIGHT FAIL: sign-in gate kit missing in $GATEKIT"; finish 1; }
# the fit check comes from gully-ops main, shipped for each release (its list of known findings only shrinks), from the laptop:
#   OPS=<gully-ops checkout>; git -C "$OPS" fetch origin main; git -C "$OPS" show origin/main:sites/_shared/fit-check/pack.sh | bash -s -- "$OPS" origin/main \
#     | ssh <gully box> "mkdir -p /srv/gullylabs-team/fit-kit && tar -xf - -C /srv/gullylabs-team/fit-kit && touch /srv/gullylabs-team/fit-kit/.shipped"
[ -f "$FITKIT/sites/_shared/fit-check/box.sh" ] && [ -n "$(find "$FITKIT/.shipped" -mmin -1440 2>/dev/null)" ] || { say "PREFLIGHT FAIL: ship today's fit check to $FITKIT first (command: comment above this line in deploy-team.sh)"; finish 1; }

say "build $REPO:$SHA"
SLOT=""; [ -x /srv/tmp/agent-slot.sh ] && SLOT="env SLOT_PRIORITY=deploy /srv/tmp/agent-slot.sh"
$SLOT timeout -k 30 900 docker build --cpu-quota 100000 --memory 1g -f "$SRC/team/Dockerfile" -t "$REPO:$SHA" "$SRC" > "$RUN/build.log" 2>&1 || { tail -20 "$RUN/build.log"; finish 1; }

say "tests inside the image"
docker run --rm --init --memory 512m --cpus 1 --network none -e NODE_ENV=test -v "$SRC/team/scripts:/app/team/scripts:ro" "$REPO:$SHA" \
  sh -c 'node --test --test-force-exit --test-reporter=tap team/scripts/test-*.mjs' > "$RUN/test.log" 2>&1 || { grep -E '^not ok|^# ' "$RUN/test.log" | tail -20; finish 1; }
say "$(grep -E '^# (pass|fail)' "$RUN/test.log" | tr '\n' ' ')"

say "the website's own rules on the whole source"
docker run --rm --init --memory 512m --cpus 1 --network none -e REPO_SOURCE=1 -v "$SRC:/src:ro" -w /src "$REPO:$SHA" \
  node --test --test-force-exit --test-reporter=tap team/scripts/test-source-rules.mjs > "$RUN/source-rules.log" 2>&1 || { tail -40 "$RUN/source-rules.log"; finish 1; }

# The gate containers reach the candidates on the project's own bridge network (no host port at all).
GNET=gullylabs-team-gate
docker network inspect "$GNET" >/dev/null 2>&1 || docker network create "$GNET" >/dev/null
IMG=gully/ci-pw163:latest; docker image inspect "$IMG" >/dev/null 2>&1 || IMG=mcr.microsoft.com/playwright:v1.63.0-noble
say "candidate checks"
docker rm -f "$CAND" >/dev/null 2>&1 || true
docker run -d --name "$CAND" --init --memory 256m --cpus 0.5 --read-only --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000 --network "$GNET" \
  -e TEAM_OWNER_SUB=candidate -e TEAM_HASH_SALT=candidate -e TEAM_BASE_URL=https://$HOST "$REPO:$SHA" >/dev/null
c_ok=1; healthy "$CAND" || c_ok=0
if [ "$c_ok" = 1 ]; then
  docker exec "$CAND" wget -qO- -T 5 http://127.0.0.1:8080/signin > "$RUN/signin.html" || c_ok=0
  grep -q 'data-signin-option="gullyid"' "$RUN/signin.html" || { say "cand: sign-in page"; c_ok=0; }
  holds 'Disallow: /' -- docker exec "$CAND" wget -qO- -T 5 http://127.0.0.1:8080/robots.txt || { say "cand: robots"; c_ok=0; }
  [ "$(status_of "$CAND" /api/people)" = 401 ] || { say "cand: signed-out API answers"; c_ok=0; }
  [ "$(status_of "$CAND" /api/cc/summary)" = 401 ] || { say "cand: the Command Center summary answers without its token"; c_ok=0; }
  [ "$(status_of "$CAND" '/auth/dev?as=x')" = 404 ] || { say "cand: test sign-in answers"; c_ok=0; }
  # no internal data on the sign-in page: no wallet addresses, no emails but the public contact
  if grep -oE '0x[0-9a-fA-F]{40}|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}' "$RUN/signin.html" | grep -vx 'team@gullylabs.xyz' | grep -q .; then say "cand: internal data on the sign-in page"; c_ok=0; fi
  public_clean "$CAND" "$RUN/apply-public" || c_ok=0
  [ "$(status_of "$CAND" /api/apply)" = 401 ] || { say "cand: the apply API answers signed out"; c_ok=0; }
  [ "$(status_of "$CAND" '/auth/dev/apply?sub=abc')" = 404 ] || { say "cand: the test applicant sign-in answers"; c_ok=0; }
  [ "$(status_of "$CAND" /auth/dev/x-authorize)" = 404 ] || { say "cand: the X stand-in answers in a production-like candidate"; c_ok=0; }
  grep -q 'not on the team' "$RUN/signin.html" && { say "cand: the old invite-only wording is on the sign-in page"; c_ok=0; }
  for pth in / /messages /messages/1 /announcements /group /tasks /people /payouts /accounting /me /settings /applications /routines /learn; do [ "$(status_of "$CAND" "$pth")" = 302 ] || { say "cand: $pth signed out is not sent to sign-in"; c_ok=0; }; done
fi
if [ "$c_ok" = 1 ]; then
  say "sign-in icon gate"
  # the kit's own gate (tools/signin-gate.mjs), run like tools/box-signin-gate.sh (same image and caps) on $GNET
  mkdir -p "$RUN/signin-gate"; chmod 777 "$RUN/signin-gate"
  timeout -k 30 1200 docker run --rm --init --memory 3g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
    -v "$GATEKIT":/kit:ro -v "$RUN/signin-gate":/out -w /kit "$IMG" node /kit/tools/signin-gate.mjs --out /out --url "http://$CAND:8080/signin" --expect gullyid --theme storage:team-theme > "$RUN/signin-gate.log" 2>&1 \
    || { tail -20 "$RUN/signin-gate.log"; say "sign-in gate red"; c_ok=0; }
fi
[ "$c_ok" = 1 ] || docker logs --tail 30 "$CAND" 2>&1 | sed 's/^/  cand| /'
docker rm -f "$CAND" >/dev/null 2>&1 || true
[ "$c_ok" = 1 ] || { say "candidate checks failed"; finish 1; }

say "UI gate on a seeded candidate"
docker rm -f "$UICAND" >/dev/null 2>&1 || true
# the brand library, read only, when it has been uploaded (the gate's Brand screens use it)
mkdir -p /srv/gullylabs-team/library
LIBMOUNT=""; [ -f /srv/gullylabs-team/library/current/manifest.json ] && LIBMOUNT="-v /srv/gullylabs-team/library:/library:ro -e TEAM_LIBRARY_DIR=/library/current"
docker run -d --name "$UICAND" --init --memory 768m --cpus 1 --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000 --network "$GNET" \
  -v "$SRC/team/scripts:/app/team/scripts:ro" $LIBMOUNT -e NODE_ENV=test -e TEAM_DEV_LOGIN=1 -e TEAM_OWNER_SUB=design-owner -e TEAM_HASH_SALT=ui -e TEAM_BASE_URL=http://$UICAND:8080 \
  "$REPO:$SHA" sh -c 'node team/scripts/seed-design.mjs /data && exec node team/server/app.mjs' >/dev/null
healthy "$UICAND" || { docker logs --tail 30 "$UICAND"; say "UI candidate did not start"; finish 1; }
mkdir -p "$RUN/ui"; chmod 777 "$RUN/ui"
# the owner's screens and everyone else's side by side: every screen is still checked, in about two thirds of the time
uigate() { # $1 who, $2 log
  timeout -k 30 1500 docker run --rm --init --memory 3g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
    -v "$SRC/team/ops:/gate:ro" -v "$SRC/server/data:/reg:ro" -v "$RUN/ui:/out" "$IMG" node /gate/ui-gate.mjs --base "http://$UICAND:8080" --out /out --who "$1" > "$2" 2>&1
}
uigate owner "$RUN/ui-gate.log" & UI1=$!
uigate amb,staff "$RUN/ui-gate-team.log" & UI2=$!
UIOK=0; wait "$UI1" || UIOK=1; wait "$UI2" || UIOK=1
[ "$UIOK" = 0 ] \
  || { tail -40 "$RUN/ui-gate.log"; tail -40 "$RUN/ui-gate-team.log"; say "UI candidate: $(docker inspect -f 'running={{.State.Running}} oom={{.State.OOMKilled}} exit={{.State.ExitCode}}' "$UICAND" 2>&1)"; docker logs --tail 40 "$UICAND" > "$RUN/uicand.log" 2>&1; tail -15 "$RUN/uicand.log"; say "UI gate red"; finish 1; }
say "owner: $(tail -1 "$RUN/ui-gate.log")"
say "team: $(tail -1 "$RUN/ui-gate-team.log")"

# Messages (ops/chat-journey.mjs): two people in two browsers on the same seeded candidate. Live, unread, answers,
# recovery words refused, a dropped connection, polling, announcements, comments, one Telegram alert, removal.
say "messages journey gate"
mkdir -p "$RUN/chat"; chmod 777 "$RUN/chat"
timeout -k 30 900 docker run --rm --init --memory 3g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
  -v "$SRC/team/ops:/gate:ro" -v "$RUN/chat:/out" "$IMG" node /gate/chat-journey.mjs --base "http://$UICAND:8080" --out /out > "$RUN/chat-journey.log" 2>&1 \
  || { tail -40 "$RUN/chat-journey.log"; docker logs --tail 15 "$UICAND" 2>&1 | sed 's/^/  uicand| /'; say "messages journey gate red"; finish 1; }
say "$(tail -1 "$RUN/chat-journey.log")"

# shell-uniform (blocking): the portal wears the ONE Gully Labs app shell. The copy in team/web/gully-shell is the
# package byte for byte, and a real browser reads the shell as drawn on the seeded candidate (dark and light) against
# shell.json: ground, type, side menu, brand file, nav rows, top bar, page title, buttons, cards, tabs, figures.
say "shell-uniform gate"
mkdir -p "$RUN/shell"; chmod 777 "$RUN/shell"
docker run --rm --network none --memory 256m --cpus 1 "$REPO:$SHA" node team/web/gully-shell/tools/shell-uniform.mjs copy team/web/gully-shell > "$RUN/shell-copy.log" 2>&1 \
  || { tail -20 "$RUN/shell-copy.log"; say "shell-uniform: the copy of the shell is not the package"; finish 1; }
# The browser joins the candidate's network and opens 127.0.0.1: a page may hash the logo bytes it is served only on a
# secure origin (https or loopback), so by container name the brand file would read as "not read".
SHCK=$(docker exec "$UICAND" node -e 'fetch("http://127.0.0.1:8080/auth/dev?as=owner@gullylabs.xyz",{redirect:"manual"}).then(r=>console.log((r.headers.get("set-cookie")||"").split(";")[0]),()=>console.log(""))')
[ -n "$SHCK" ] || { say "shell-uniform: no test sign-in on the UI candidate"; finish 1; }
printf '%s' '{"button":".btn","primary":".btn.pri","card":".card","figures":".mono"}' > "$RUN/shell/selectors.json"
timeout -k 30 600 docker run --rm --init --memory 2g --cpus 2 --network "container:$UICAND" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT=/usr/lib/node_modules/playwright/index.mjs \
  -v "$SRC/team/web/gully-shell:/shell:ro" -v "$RUN/shell:/out" "$IMG" node /shell/tools/shell-uniform.mjs measure --spec /shell/shell.json \
  --url "http://127.0.0.1:8080/" --url "http://127.0.0.1:8080/tasks" --selectors /out/selectors.json --theme-key team-theme --cookie "$SHCK" --wait ".gls-page-h h1" --report /out/shell-uniform.json > "$RUN/shell-uniform.log" 2>&1 \
  || { tail -40 "$RUN/shell-uniform.log"; say "shell-uniform gate red"; finish 1; }
say "$(tail -1 "$RUN/shell-uniform.log")"
docker rm -f "$UICAND" >/dev/null 2>&1 || true

say "journey gate on a seeded candidate (recorded mainnet transactions)"
docker rm -f "$JCAND" >/dev/null 2>&1 || true
# chain reads go to fixture-rpc.mjs on the candidate's own loopback: the journeys never touch a live chain
docker run -d --name "$JCAND" --init --memory 768m --cpus 1 --tmpfs /tmp --tmpfs /data:uid=1000,gid=1000 --network "$GNET" \
  -v "$SRC/team/scripts:/app/team/scripts:ro" -e NODE_ENV=test -e TEAM_DEV_LOGIN=1 -e TEAM_OWNER_SUB=design-owner -e TEAM_HASH_SALT=journeys -e TEAM_BASE_URL=http://$JCAND:8080 \
  -e 'TEAM_RPC_TEMPLATE=http://127.0.0.1:8545/evm/{chainId}' -e TEAM_BASE_RPC=http://127.0.0.1:8796/evm/8453 \
  "$REPO:$SHA" sh -c 'node team/scripts/seed-journeys.mjs /data && (node team/scripts/fixture-rpc.mjs --port 8545 &) && (node team/scripts/fake-base.mjs --port 8796 --host 0.0.0.0 &) && exec node team/server/app.mjs' >/dev/null
healthy "$JCAND" || { docker logs --tail 30 "$JCAND"; say "journey candidate did not start"; finish 1; }
mkdir -p "$RUN/journeys"; chmod 777 "$RUN/journeys"
timeout -k 30 900 docker run --rm --init --memory 2g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
  -v "$SRC/team/ops:/gate:ro" -v "$SRC:/src:ro" -v "$RUN/journeys:/out" "$IMG" node /gate/journeys.mjs --base "http://$JCAND:8080" --src /src --out /out > "$RUN/journeys.log" 2>&1 \
  || { tail -40 "$RUN/journeys.log"; docker logs --tail 30 "$JCAND" > "$RUN/jcand.log" 2>&1; tail -15 "$RUN/jcand.log"; say "journey gate red"; finish 1; }
say "$(tail -1 "$RUN/journeys.log")"
# Open sign-up: the whole apply journey on the same candidate (it starts without X keys;
# X is the stand-in from scripts/fixture-x.mjs). 390, 768, 1440, dark and light.
say "apply journey gate (X stand-in, no real X call)"
mkdir -p "$RUN/apply"; chmod 777 "$RUN/apply"
timeout -k 30 1200 docker run --rm --init --memory 2g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
  -v "$SRC/team/ops:/gate:ro" -v "$SRC:/src:ro" -v "$RUN/apply:/out" "$IMG" node /gate/apply-journey.mjs --base "http://$JCAND:8080" --src /src --out /out > "$RUN/apply-journey.log" 2>&1 \
  || { tail -40 "$RUN/apply-journey.log"; docker logs --tail 30 "$JCAND" > "$RUN/jcand-apply.log" 2>&1; tail -15 "$RUN/jcand-apply.log"; say "apply journey gate red"; finish 1; }
say "$(tail -1 "$RUN/apply-journey.log")"
# Weekly pay (owner 2026-12-28): the owner registers a paying wallet, pays a Monday run and a person sees it paid, with a
# stand-in wallet and a simulated Base (scripts/fake-base.mjs on the test network). No real chain, no real money.
say "pay journey gate (stand-in wallet, simulated Base)"
mkdir -p "$RUN/pay"; chmod 777 "$RUN/pay"
timeout -k 30 600 docker run --rm --init --memory 2g --cpus 2 --network "$GNET" --user "$(id -u):$(id -g)" -e HOME=/tmp -e PLAYWRIGHT_MODULE=/usr/lib/node_modules/playwright/index.mjs \
  -v "$SRC/team/ops:/gate:ro" -v "$SRC:/src:ro" -v "$RUN/pay:/out" "$IMG" node /gate/pay-journey.mjs --base "http://$JCAND:8080" --rpc "http://$JCAND:8796" --src /src --out /out > "$RUN/pay-journey.log" 2>&1 \
  || { tail -40 "$RUN/pay-journey.log"; docker logs --tail 15 "$JCAND" 2>&1 | sed 's/^/  jcand| /'; say "pay journey gate red"; finish 1; }
say "$(tail -1 "$RUN/pay-journey.log")"
docker rm -f "$JCAND" >/dev/null 2>&1 || true
[ "$DRY" = 1 ] && { say "dry run: stopping before the swap"; finish 0; }

say "swap (previous image: ${PREV:-none})"
# the database first: a full copy taken by SQLite itself while the portal runs. No copy, no swap. The last three stay.
if [ -n "$PREV" ] && [ "$(docker inspect -f '{{.State.Running}}' "$NAME" 2>/dev/null)" = true ]; then
  docker exec -e BK="before-$SHA" "$NAME" node -e '
    const fs = require("node:fs"), { DatabaseSync } = require("node:sqlite"), dir = (process.env.DATA_DIR || "/data") + "/backup", f = dir + "/" + process.env.BK + ".sqlite"
    fs.mkdirSync(dir, { recursive: true }); fs.rmSync(f, { force: true })
    const db = new DatabaseSync(dir + "/../team.sqlite"); db.exec("pragma busy_timeout = 10000"); db.exec("vacuum into \x27" + f + "\x27"); db.close()
    const c = new DatabaseSync(f, { readOnly: true }), ok = c.prepare("pragma integrity_check").get().integrity_check, n = c.prepare("select count(*) n from members").get().n; c.close()
    if (ok !== "ok" || !n) { console.error("backup check: " + ok + ", members " + n); process.exit(1) }
    for (const o of fs.readdirSync(dir).filter((x) => x.startsWith("before-")).map((x) => [fs.statSync(dir + "/" + x).mtimeMs, x]).sort((p, q) => q[0] - p[0]).slice(3)) fs.rmSync(dir + "/" + o[1])
    console.log("backup " + f + ", " + fs.statSync(f).size + " bytes")' || { say "database backup failed: nothing was swapped"; finish 1; }
fi
[ -n "$PREV" ] && echo "$PREV" > "$HOME_DIR/.prev-tag"
cp "$SRC/team/ops/compose.yaml" "$HOME_DIR/compose.yaml"
up "$SHA"
if healthy "$NAME" && live_checks && fits; then
  echo "$SHA" > "$HOME_DIR/DEPLOYED_SHA"
  docker image ls "$REPO" --format '{{.Tag}}' | grep -vx -e "$SHA" -e "${PREV:-none}" | tail -n +2 | while read -r t; do docker image rm "$REPO:$t" >/dev/null 2>&1 || true; done
  say "live: $REPO:$SHA"; finish 0
fi
say "live checks failed: rolling back"
if [ -n "$PREV" ]; then up "$PREV"; healthy "$NAME" && say "rolled back to $REPO:$PREV" || say "ROLLBACK FAILED: check $NAME by hand"; else docker compose -f "$HOME_DIR/compose.yaml" stop; say "first deploy: portal stopped"; fi
finish 1
