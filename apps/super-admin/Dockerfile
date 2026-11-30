# Mergio organizer console (apps/super-admin, Next.js). Build from the repo root:
#   docker build -f apps/super-admin/Dockerfile -t mergio-super-admin .
# deploy/compose.yaml builds it for the server; see deploy/README.md.

FROM node:24-alpine AS base
RUN npm install -g pnpm@12.6.0
WORKDIR /app

# Keep only the console and the workspace packages it uses (@repo/db, @repo/ui, ...).
FROM base AS prune
COPY . .
RUN npx --yes turbo@2.11.9 prune super-admin --docker

# Build: full install, then the turbo build, which also generates the Prisma client (no
# database needed) and @repo/ui's stylesheet before `next build`. That writes a self-contained
# server to .next/standalone (output: "standalone").
FROM base AS build
COPY --from=prune /app/out/json/ .
RUN pnpm install --frozen-lockfile
COPY --from=prune /app/out/full/ .
# NEXT_PUBLIC_* values are fixed at build time, so the web app's URL is a build argument.
ARG NEXT_PUBLIC_WEB_URL=https://mergio.in
ENV NEXT_PUBLIC_WEB_URL=$NEXT_PUBLIC_WEB_URL \
    NEXT_TELEMETRY_DISABLED=1 \
    TURBO_TELEMETRY_DISABLED=1
RUN pnpm exec turbo run build --filter=super-admin

FROM node:24-alpine AS run
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3002 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/super-admin/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/super-admin/.next/static ./apps/super-admin/.next/static
USER node
EXPOSE 3002
# /login is public, so it answers without a session.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:3002/login >/dev/null || exit 1
CMD ["node", "apps/super-admin/server.js"]
