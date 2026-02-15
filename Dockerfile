# ---------- Frontend build ----------
FROM node:22-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
RUN npm audit --audit-level=critical || true
COPY frontend ./
RUN npm run build

# ---------- Backend build (Node deps + Python venv) ----------
FROM node:22-bookworm-slim AS backend-build

# System deps:
# - build tools for node-canvas
# - poppler-utils (pdfinfo etc)
# - python3 + venv for deterministic pipeline
# - tesseract-ocr for OCR fallback
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    python3 \
    python3-venv \
    python3-pip \
    libcairo2-dev \
    libpango1.0-dev \
    libjpeg-dev \
    libgif-dev \
    librsvg2-dev \
    poppler-utils \
    tesseract-ocr \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/backend

# Install node deps first (better layer caching)
COPY backend/package*.json ./
RUN npm ci --omit=dev
RUN npm audit --omit=dev --audit-level=critical || true

# Copy backend code (includes backend/hsc/...)
COPY backend ./

# Create venv and install python requirements into it
RUN python3 -m venv /opt/venv \
  && /opt/venv/bin/pip install --no-cache-dir --upgrade pip \
  && /opt/venv/bin/pip install --no-cache-dir -r hsc/python/requirements.txt

# ---------- Final runtime ----------
FROM node:22-bookworm-slim

# Runtime deps for node-canvas + python + tesseract + poppler
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    libcairo2 \
    libpango-1.0-0 \
    libjpeg62-turbo \
    libgif7 \
    librsvg2-2 \
    poppler-utils \
    tesseract-ocr \
    ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy backend and venv
COPY --from=backend-build /app/backend ./backend
COPY --from=backend-build /opt/venv /opt/venv

# Copy frontend build
COPY --from=frontend-build /app/frontend/dist ./frontend/dist

ENV NODE_ENV=production
ENV PORT=8080

# Make the venv python the default used by your server.js (pickPythonCmd reads PYTHON_BIN)
ENV PYTHON_BIN=/opt/venv/bin/python

EXPOSE 8080
CMD ["node", "backend/server.js"]
