FROM node:24-bookworm-slim AS build
WORKDIR /repo
COPY --from=oven/bun:1.4.5 /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock turbo.json ./
COPY apps/web/package.json apps/web/
COPY apps/landing/package.json apps/landing/
COPY packages/engine/package.json packages/engine/
COPY packages/math/package.json packages/math/
COPY packages/tracking/package.json packages/tracking/
RUN bun install --frozen-lockfile --ignore-scripts --filter web
COPY . .
ARG CHAINOS_VERSION=dev
RUN cd apps/web && bun run build
RUN mkdir /out \
  && mv apps/web/.output/server/node_modules /out/node_modules \
  && cp -R /out/node_modules /out/musl_modules \
  && rm -rf /out/musl_modules/@libsql/*-gnu

FROM scratch AS bundle
COPY --from=build /repo/apps/web/.output/server /server
COPY --from=build /out/node_modules /server/node_modules
COPY --from=build /repo/apps/web/.output/public /public
COPY --from=build /repo/apps/web/drizzle /drizzle
COPY --chmod=755 self-host/start.sh /start.sh
COPY .env.example /.env.example
COPY LICENSE /LICENSE

FROM node:24-alpine AS node

# Layers are ordered from rarely changing to changing every release, so an
# upgrade only downloads the last ones.
FROM alpine:3.22
RUN apk add --no-cache libstdc++ \
  && addgroup -g 1000 node \
  && adduser -u 1000 -G node -D node \
  && mkdir /data \
  && chown node:node /data
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV DATA_DIR=/data PORT=5690
WORKDIR /app
COPY --from=build /out/musl_modules /app/server/node_modules
COPY --from=build /repo/apps/web/.output/public /app/public
COPY --from=build /repo/apps/web/.output/server /app/server
COPY --from=build /repo/apps/web/drizzle /app/drizzle
COPY --chmod=755 self-host/start.sh /app/start.sh
COPY LICENSE /app/LICENSE
USER node
VOLUME /data
EXPOSE 5690
ENTRYPOINT ["/app/start.sh"]
