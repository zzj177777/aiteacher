FROM node:22-bookworm-slim AS web
WORKDIR /opt/teacher
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.ts tsconfig.json index.html ./
COPY public public
COPY src src
COPY backend/resources backend/resources
RUN npm run build && npm prune --omit=dev

FROM python:3.12-slim-bookworm
WORKDIR /opt/teacher
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && useradd --create-home teacher && mkdir data && chown teacher data
COPY --from=web /usr/local/bin/node /usr/local/bin/node
COPY --from=web /opt/teacher/dist dist
COPY --from=web /opt/teacher/node_modules node_modules
COPY backend backend
COPY scripts/backup_classroom.py scripts/backup_classroom.py
ENV AITEACHER_DISABLE_ADMIN=1 PYTHONDONTWRITEBYTECODE=1
USER teacher
VOLUME /opt/teacher/data
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=4s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/api/health',timeout=2)"
CMD ["python","-m","uvicorn","backend.app:app","--host","0.0.0.0","--port","8000","--workers","1","--no-proxy-headers"]
