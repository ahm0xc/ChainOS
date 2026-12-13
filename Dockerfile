FROM node:24-bookworm-slim AS build
WORKDIR /repo
COPY --from=oven/bun:1.4.5 /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock turbo.json ./
COPY apps/web/package.json apps/web/
COPY apps/landing/package.json apps/landing/
COPY packages/engine/package.json packages/engine/
COPY packages/math/package.json packages/math/
RUN bun install --frozen-lockfile --ignore-scripts --filter web
COPY . .
RUN cd apps/web && bun run build

FROM scratch AS bundle
COPY --from=build /repo/apps/web/.output/server /server
COPY --from=build /repo/apps/web/.output/public /public
COPY --from=build /repo/apps/web/drizzle /drizzle
COPY --chmod=755 self-host/start.sh /start.sh
COPY .env.example /.env.example

FROM node:24-bookworm-slim
ENV DATA_DIR=/data PORT=5690
WORKDIR /app
COPY --from=bundle / /app
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 5690
ENTRYPOINT ["/app/start.sh"]
