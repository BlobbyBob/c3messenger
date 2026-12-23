FROM docker.io/oven/bun:1.4.5-alpine AS build

USER root
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
COPY index.html manifest.webmanifest icon.svg 40c3-logo.svg ./
RUN bun run build

FROM docker.io/oven/bun:1.4.5-alpine AS runtime

USER root
WORKDIR /app
ENV NODE_ENV=production

COPY --from=build --chown=bun:bun /app/dist ./dist
COPY --from=build --chown=bun:bun /app/manifest.webmanifest /app/icon.svg /app/40c3-logo.svg ./
RUN mkdir -p /app/data && chown bun:bun /app/data

VOLUME ["/app/data"]
EXPOSE 3000
USER bun
WORKDIR /app/dist

CMD ["bun", "server.js"]
