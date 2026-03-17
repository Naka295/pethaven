# ── PetHaven Backend — Production Dockerfile ──────────────────────────────
FROM node:20-alpine AS base
WORKDIR /app

# Install dependencies first (layer cache)
COPY package*.json ./
RUN npm ci --omit=dev

# Copy source
COPY . .

# Non-root user for security
RUN addgroup -S pethaven && adduser -S pethaven -G pethaven
USER pethaven

EXPOSE 4000
ENV NODE_ENV=production

CMD ["node", "server.js"]
