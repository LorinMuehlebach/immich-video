# immich-video container: the editor at /immich-video/ (behind immich-plugin-loader), and, for the
# standalone setup, a pass-through to Immich that adds the "Edit video" button.
# Build from the repository root:
#   docker build -f deploy/Dockerfile -t immich-video .

FROM --platform=$BUILDPLATFORM node:22-alpine AS build
# plugin.json's version (the image workflow passes the release's; else the editor's package.json).
ARG IMMICH_VIDEO_VERSION=
ENV IMMICH_VIDEO_VERSION=$IMMICH_VIDEO_VERSION
WORKDIR /src
COPY . .
RUN npm ci --no-audit --no-fund && npm run build

FROM nginx:1.29-alpine
# Standalone setup only: where requests that aren't for the editor go (Immich).
ENV IMMICH_URL=http://immich-server:2283 \
    NGINX_ENVSUBST_FILTER=IMMICH_URL
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/apps/editor/dist /usr/share/nginx/html/immich-video
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD wget -q -O /dev/null http://127.0.0.1/immich-video/plugin.json || exit 1
