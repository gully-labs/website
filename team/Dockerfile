# team.gullylabs.xyz: the Gully Labs team portal. A dependency-free Node server (node:http + node:sqlite), no build step.
# Build context is the repo root, so the image keeps the repo layout and the server finds the hub's own files:
#   docker build -f team/Dockerfile -t gully-team:<sha> .
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 DATA_DIR=/data
COPY team/server ./team/server
COPY team/web ./team/web
COPY team/data ./team/data
# One source for product names and marks, the hub fonts and the official Oriden sign-in button.
COPY server/data/labs-products.json ./server/data/labs-products.json
COPY server/data/registry-products.json ./server/data/registry-products.json
# The gate of the brand library (team/scripts/library-truth.mjs): the marks no product uses any more.
COPY server/data/retired-marks.json ./server/data/retired-marks.json
COPY server/data/telegram-bot.json ./server/data/telegram-bot.json
COPY public/corp/marks ./public/corp/marks
COPY public/corp/fonts ./public/corp/fonts
COPY public/brand/oriden ./public/brand/oriden
# The kit owl, small official file, for empty states (the celebration uses the shell's own copy).
COPY public/brand/kit/owl/owl-thumbs-up-800.webp ./public/brand/kit/owl/owl-thumbs-up-800.webp
# The kit's Telegram picture (kit/social/telegram-pfp.png, byte-identical), for the team group.
COPY public/brand/telegram/avatar-640.png ./public/brand/telegram/avatar-640.png
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
CMD ["node", "team/server/app.mjs"]
