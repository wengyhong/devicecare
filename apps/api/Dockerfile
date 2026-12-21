FROM node:24.21.0-bookworm-slim AS dependencies

WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci

FROM dependencies AS build

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY apps/api/ ./apps/api/

WORKDIR /app/apps/api

RUN DATABASE_URL=postgresql://127.0.0.1:5432/devicecare_build \
    npm exec -- prisma generate

RUN npm run build

FROM build AS migrations

USER node

CMD ["npm", "exec", "--", "prisma", "migrate", "deploy"]

FROM node:24.21.0-bookworm-slim AS runtime

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json

RUN npm ci --omit=dev --workspace @devicecare/api --ignore-scripts \
    && npm cache clean --force

COPY --from=build --chown=node:node /app/apps/api/dist/src ./apps/api/dist/src
COPY --chown=node:node apps/api/certs/supabase-ca.crt ./apps/api/certs/supabase-ca.crt
WORKDIR /app/apps/api

USER node

EXPOSE 3001

CMD ["node", "dist/src/main.js"]