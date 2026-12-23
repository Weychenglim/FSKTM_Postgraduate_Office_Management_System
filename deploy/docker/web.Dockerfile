FROM node:22-bookworm-slim AS frontend
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
ENV VITE_API_BASE_URL=/api VITE_USE_MOCKS=false VITE_ENABLE_DEMO_LOGIN=false VITE_USE_REGISTRY_BACKEND=true
RUN npm run build

FROM nginx:stable-alpine
COPY deploy/nginx/*.conf /etc/nginx/fsktm/
COPY deploy/nginx/fsktm-postgraduate.conf.example /etc/nginx/templates/default.conf.template
RUN sed -i 's/portal\.example\.test/${PORTAL_HOST}/g; s/csp-report-only.conf/csp-${CSP_MODE}.conf/g' /etc/nginx/templates/default.conf.template
ENV NGINX_ENVSUBST_FILTER="^(PORTAL_HOST|CSP_MODE)$" CSP_MODE=report-only
COPY --from=frontend /build/dist/ /srv/fsktm/frontend/dist/
