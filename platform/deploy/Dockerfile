# عندك — Andek · static frontend image (nginx, hardened)
FROM nginx:1.27-alpine
RUN rm /etc/nginx/conf.d/default.conf
COPY deploy/nginx.conf /etc/nginx/conf.d/andek.conf
COPY public/ /usr/share/nginx/html/
COPY src/ /usr/share/nginx/html/src/
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
