FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app
RUN sed -i 's|http://deb.debian.org|https://deb.debian.org|g' /etc/apt/sources.list.d/debian.sources \
    && apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
COPY backend/requirements.txt ./
RUN --mount=type=cache,target=/root/.cache/pip pip install --timeout 90 -r requirements.txt gunicorn==27.0.1
COPY backend/ ./
COPY deploy/scripts/scheduler.py ./
RUN useradd --create-home --uid 10001 portal && install -d -o portal -g portal media staticfiles faq_model_cache
USER portal
CMD ["gunicorn", "config.wsgi:application", "--bind=0.0.0.0:8000", "--workers=2", "--timeout=60"]
