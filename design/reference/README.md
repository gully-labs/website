# Gully Labs pixel references

First screens of every gated page (scripts/design/gl-gate.mjs SCREENS) at 390/768/1440/1920, dark and light, live data
masked. Made on the gully box in the Playwright image (gully/ci-pw163) against the live site, the same way the deploy
gate takes its candidate shots, so fonts and antialiasing match. The deploy (gully-ops deploy-gully-web-v2.sh) fails
and rolls back when a screen differs by more than 8 %.

Refresh after an approved visual change: run the gate with `--update-ref --ref ref --out out` on the box (see the deploy
script's design-gate block for the container command), copy `ref/*.png` here and commit. A screen with no file here is
measured and printed as "no reference" (never a failure) until its file is added.

Repeatability of these references (two runs back to back, 2026-11-26): every screen 0.00-0.69 %, the highest is
/tracker (live table rows that the mask does not cover).

Reference update 2026-11-27 (design round 5, deliberate): made from live 2d3e2ef on the gully box. Changed screens:
services, about, status, gully-id, pricing, ecosystem, terms, tracker, ask, holders (React pages on the Gully Labs tokens
with Light/Dark/System and the round 4-5 layouts), projects (Downloads button in the hero); added downloads, explain,
ai-tools. Home unchanged. Repeatability (second run right after): every screen 0.00-0.55 %, /tracker up to 2.07 %.
From this update every screen in SCREENS blocks in the deploy (`--blocking a,b` narrows it).

Reference update 2026-11-28 (landing redesign, deliberate, PR "Landing sells the app"): home only, all 8 files
(390/768/1440/1920 x dark/light). Changed: hero second button "Try it free", the live-numbers row moved down the page,
the service tabs replaced by benefit cards. Made on the gully box from the candidate image of the PR head with the same
gate (--update-ref); repeat run against them: 0 % on all 8. Other screens unchanged.
Same day, after d08cc9b went live: the 8 home files re-recorded from the live site (the deploy gate had measured 3.4-6.8 %
against the candidate-made files: http vs https and live data); repeat against them 0 %.

Reference update 2026-12-02 (no testnet on production sites, deliberate, PR #180): explain only, all 8 files. Changed: the
page is "Coming soon" (owner, 2026-12-02): two buttons in the hero and a Coming soon box replace the form. Made on the
gully box from the candidate of the PR head with the same gate (--update-ref); repeat against them: 0 blocking findings.
Measured against the old files on that candidate: explain 4.7-12.2 %, home 0 %, projects 0-0.04 %, ai-tools 0.07-0.7 %,
downloads 0.14-0.36 % (those four keep their files).

Reference update 2026-12-20 (HolderMaps folded into Zayden, deliberate, PRs #232 + #235, standing pixel OK 2026-12-08):
home and holders, all 16 files. Changed: home drops the HolderMaps card and promo; /holders now 301s to
askzayden.xyz/x/holders (Zayden's Holder Map, which opens dark on both themes). Deploy run 20261220T143422Z measured
home 2.3-7.9 % and holders 4.7-75.4 % (report-only for these two only; every other screen blocking and under 8 %).
Made on the gully box from the live site with the same gate (--update-ref), run glref-20261220T150219Z.

Reference update 2026-12-20 (later the same day): the 8 holders files removed. /holders is a 301 to Zayden's page, so the
gate no longer draws it (Zayden's page belongs to Zayden's own gate); gl-gate.mjs checks the redirect itself (`moved`),
blocking: anything but a 301 to https://askzayden.xyz/x/holders fails the holders screen.

Reference update 2026-12-25 (one shell on every page, deliberate, PR #310; pixel report-only run 20261225T004159Z, live
d5fa8852): all 120 files are that run's pictures. Over 8 % in it: pricing, status, ask, terms, services, downloads, ai-tools at 390,
services at 768, 1440 and 1920. The old light services pictures showed a dark header by mistake. On phones the status ring
now stands above its words, so its first screen ends in an empty panel (the ring is masked).

Reference update 2026-12-30 (Gully V3 "Blocks", deliberate, PRs #363, #364, #366): home, docs-home and docs-ui-kit, all 24
files. Changed: home opens with the blue block (products live now) beside the live Railhaus line; the docs wear the V3 rail and
blocks. The 8 home files are the pictures of the live release run 20261230T114639Z; the 16 docs files are from the box gate on
the PR head. Each was looked at before it was committed. The gate now rests the mouse on the right margin: at 0,0 it lay on the
V3 rail and opened it over the page, so the older docs pictures from that day are not used. Every other screen keeps its files.

Reference update 2026-12-30 (Gully V3 "Blocks" on the inner pages, deliberate, PR #370): projects, downloads and ai-tools, all 24
files, from the box gate on commit b7585e0d. Changed: each opens with the blue block (one figure and its main button) beside a
live card. Figures that move between two runs (answer times, questions answered) are masked. Each was looked at before the
commit. Every other screen keeps its files.
