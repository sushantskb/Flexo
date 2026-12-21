# Build from the shared Flexo directory, not from inside this checkout:
# docker buildx build --platform linux/amd64 -f Flexo-app/Dockerfile --load -t flixo:app-latest .
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
# Native bcrypt can fall back to compilation if its prebuilt binary is unavailable.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY Flexo-app/package.json Flexo-app/package-lock.json ./
COPY Flexo-admin/prisma/schema.prisma ./prisma/schema.prisma
RUN npm ci --no-audit --no-fund

FROM base AS builder
COPY --from=dependencies /app/node_modules ./node_modules
COPY Flexo-app/ ./
# The admin schema is canonical for BOTH applications. No Git fetch or credentials.
COPY Flexo-admin/prisma/schema.prisma ./prisma/schema.prisma
ARG NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
ARG NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET
ENV FLEXO_CONTAINER_BUILD=1 \
    FLEXO_SCHEMA_FILE=/app/prisma/schema.prisma \
    FLEXO_SKIP_ENV_SYNC=1 \
    NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME=$NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME \
    NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET=$NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=10000
RUN groupadd --system --gid 1001 flixo && useradd --system --uid 1001 --gid flixo flixo
COPY --from=builder --chown=flixo:flixo /app/node_modules ./node_modules
COPY --from=builder --chown=flixo:flixo /app/.next ./.next
COPY --from=builder --chown=flixo:flixo /app/package.json /app/next.config.ts /app/server.cjs ./
COPY --from=builder --chown=flixo:flixo /app/.next/static ./.next/static
COPY --from=builder --chown=flixo:flixo /app/public ./public
COPY --from=builder --chown=flixo:flixo /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=flixo:flixo /app/lib/partyVoice.cjs ./lib/partyVoice.cjs
USER flixo
EXPOSE 10000
CMD ["node", "server.cjs"]
