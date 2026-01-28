# ---------- Frontend build ----------
FROM node:22-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend ./
RUN npm run build

# ---------- Backend build (node deps + python deps) ----------
FROM node:22-bookworm-slim AS backend-build

# System deps:
# - node-canvas build deps
# - python/pip
# - tesseract + english pack
# - poppler-utils (optional; useful if you later do pdf->images outside pymupdf)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip \
    build-essential pkg-config \
    libcairo2-dev libpango1.0-dev libjpeg-dev libgif-dev librsvg2-dev \
    tesseract-ocr tesseract-ocr-eng \
    poppler-utils \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend

# Node deps
COPY backend/package*.json ./
RUN npm ci --omit=dev

# Copy backend
COPY backend ./

# Python deps for deterministic extractor/OCR
# (we keep them inside the container system site-packages)
RUN pip3 install --no-cache-dir -r hsc/python/requirements.txt

# ---------- Final runtime ----------
FROM node:22-bookworm-slim

# Runtime deps for node-canvas + python + tesseract
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    libcairo2 libpango-1.0-0 libjpeg62-turbo libgif7 librsvg2-2 \
    tesseract-ocr tesseract-ocr-eng \
    poppler-utils \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY --from=backend-build /app/backend ./backend
COPY --from=frontend-build /app/frontend/dist ./frontend/dist

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["node", "backend/server.js"]
