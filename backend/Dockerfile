# syntax=docker/dockerfile:1

FROM oven/bun:1-slim AS deps
WORKDIR /app
COPY backend/package.json backend/bun.lock ./
RUN bun install --frozen-lockfile --production

FROM oven/bun:1-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8000 \
    FRONTEND_DIR=/app/public

COPY --from=deps --chown=bun:bun /app/node_modules ./node_modules
COPY --chown=bun:bun backend/package.json ./package.json
COPY --chown=bun:bun backend/src ./src
COPY --chown=bun:bun frontend ./public

USER bun
EXPOSE 8000
CMD ["bun", "src/index.js"]
