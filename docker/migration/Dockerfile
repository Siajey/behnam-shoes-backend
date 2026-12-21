FROM public.ecr.aws/docker/library/node:26.15.0-bookworm-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y netcat-openbsd \
    && rm -rf /var/lib/apt/lists/*

COPY ./docker/migration/package*.json ./

RUN npm ci --omit=dev

COPY env/production/.env ./env/production/.env
COPY src ./src
COPY drizzle.config.ts .
COPY drizzle ./drizzle

COPY ./docker/migration/entrypoint.sh .

RUN chmod +x entrypoint.sh

ENTRYPOINT ["./entrypoint.sh"]