# One image for every environment: the address of the API is read from API_URL
# when the container runs, nothing about the deployment is baked in at build time.

FROM node:22-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app

# --- dependencies -----------------------------------------------------------
FROM base AS deps
RUN npm install -g pnpm@10.12.1
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

# --- build ------------------------------------------------------------------
FROM deps AS build
COPY . .
RUN pnpm run build

# --- runtime ----------------------------------------------------------------
# The standalone output carries only the server and the modules it needs.
FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# an unprivileged user, numeric so Kubernetes can verify it
RUN addgroup -S -g 10001 app && adduser -S -u 10001 -G app app
COPY --from=build --chown=app:app /app/public ./public
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
USER 10001:10001
EXPOSE 3000
CMD ["node", "server.js"]
