# ─────────────────────────────────────────────────────────────
# Stage 1: Builder — install deps, build Next.js standalone
# ─────────────────────────────────────────────────────────────
FROM node:20-alpine AS builder

# Install pnpm
RUN corepack enable && corepack prepare pnpm@latest --activate

WORKDIR /app

# Copy package manifests first for better layer caching
COPY package.json pnpm-lock.yaml ./

# Install all dependencies (including dev for build)
RUN pnpm install --frozen-lockfile

# Copy source code
COPY . .

# Build Next.js (includes standalone output)
RUN pnpm build

# ─────────────────────────────────────────────────────────────
# Stage 2: Runner — minimal production image
# ─────────────────────────────────────────────────────────────
FROM node:20-alpine AS runner

# Install pnpm for production server (tsx dependency)
RUN corepack enable && corepack prepare pnpm@latest --activate

WORKDIR /app

# Set production environment
ENV NODE_ENV=production

# Copy package.json and install only production dependencies
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

# Copy standalone output from builder
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Copy public directory (static assets)
COPY --from=builder /app/public ./public

# Copy server source files (needed for custom server.ts with tsx)
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src ./src
COPY --from=builder /app/lib ./lib
COPY --from=builder /app/tsconfig.json ./tsconfig.json

# Create data directory for SQLite
RUN mkdir -p data

# Install tsx globally for running TypeScript server
RUN npm install -g tsx

# Expose ports
EXPOSE 3000
EXPOSE 3001

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

# Start the application
CMD ["tsx", "server.ts"]
