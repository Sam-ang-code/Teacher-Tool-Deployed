# ---------- Frontend build ----------
FROM node:22-alpine AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

# ---------- Backend install ----------
FROM node:22-alpine AS backend-build
# Install build dependencies for node-canvas
RUN apk add --no-cache \
    build-base \
    g++ \
    cairo-dev \
    pango-dev \
    jpeg-dev \
    giflib-dev \
    librsvg-dev \
    poppler-utils

WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev
COPY backend ./

# ---------- Final runtime ----------
FROM node:22-alpine
# Install runtime dependencies for node-canvas + bcrypt build deps
RUN apk add --no-cache \
    cairo \
    pango \
    jpeg \
    giflib \
    librsvg \
    poppler-utils \
    python3 \
    make \
    g++

WORKDIR /app

COPY --from=backend-build /app/backend ./backend
COPY --from=frontend-build /app/frontend/dist ./frontend/dist

# Rebuild bcrypt for this architecture
WORKDIR /app/backend
RUN npm rebuild bcrypt

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["node", "backend/server.js"]
