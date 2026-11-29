# immich-video container: the editor at /immich-video/, and a pass-through to Immich (or to
# another front container such as immich-raw) that adds the "Edit video" button.
# Build from the repository root:
#   docker build -f deploy/Dockerfile -t immich-video .

FROM --platform=$BUILDPLATFORM node:22-alpine AS build
WORKDIR /src
COPY . .
RUN npm ci --no-audit --no-fund && npm run build

FROM nginx:1.29-alpine
# Where requests that aren't for the editor go: Immich itself, or immich-raw's container when
# both run (http://immich-raw:80), so each adds its own buttons.
ENV IMMICH_URL=http://immich-server:2283 \
    NGINX_ENVSUBST_FILTER=IMMICH_URL
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/apps/editor/dist /usr/share/nginx/html/immich-video
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1/immich-video/plugin.json || exit 1
