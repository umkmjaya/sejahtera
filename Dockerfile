FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# Wajib 1 worker: antrean render disimpan di memori proses ini.
CMD gunicorn --workers 1 --threads 8 --timeout 900 --bind 0.0.0.0:${PORT:-8080} "app:create_app()"
