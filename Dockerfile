# Production image: Node 20 + GnuCOBOL 3.x. One process serves the API and the built web app.
#   docker build -t necromancer . && docker run -p 3001:3001 necromancer

# ---- build -----------------------------------------------------------------
FROM node:20-bookworm-slim AS build
WORKDIR /app

# Install dependencies first so source edits don't bust the npm cache layer.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/decimal/package.json packages/decimal/
COPY packages/llm/package.json packages/llm/
COPY packages/oracle/package.json packages/oracle/
COPY packages/resurrected/package.json packages/resurrected/
COPY packages/ritual/package.json packages/ritual/
RUN npm ci --no-audit --no-fund

COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---- runtime ---------------------------------------------------------------
FROM node:20-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends gnucobol3 \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3001
WORKDIR /app

# Sources stay in the image on purpose: demo TypeScript and COBOL are shown in
# the UI, and generated modules are type-checked against packages/decimal/src.
COPY --from=build /app /app

# Uploaded COBOL runs as this unprivileged user (Requirement: non-root).
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/index.js"]
