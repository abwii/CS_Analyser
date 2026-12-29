# Build context is the repository root: the npm lockfile lives there.
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
RUN npm ci
COPY apps/web apps/web
# The API is served under /api on the same origin (see docker/Caddyfile).
ARG VITE_API_BASE_URL=/api
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
# Shown on the legal page.
ARG VITE_LEGAL_PUBLISHER VITE_LEGAL_CONTACT_EMAIL VITE_LEGAL_HOST VITE_LEGAL_DATA_COUNTRY VITE_DEMO_RETENTION_DAYS
RUN npm run build --workspace web

FROM caddy:2-alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/apps/web/dist /srv
