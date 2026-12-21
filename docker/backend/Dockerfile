# Stage 1: Build
FROM public.ecr.aws/docker/library/node:26.15.0-bookworm-slim AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM public.ecr.aws/docker/library/node:26.15.0-bookworm-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends netcat-openbsd \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/dist ./dist
COPY package*.json ./
COPY env/production/.env /app/env/production/.env
COPY scripts /app/scripts
COPY docker/backend/entrypoint.sh /app/entrypoint.sh
RUN chmod +x /app/entrypoint.sh
RUN npm ci --omit=dev

ENV NODE_ENV=production
ENTRYPOINT ["/app/entrypoint.sh"]