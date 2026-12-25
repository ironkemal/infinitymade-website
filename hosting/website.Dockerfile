# Webserver für praxura.de, app/admin und das Cockpit. Kein Geheimnis im Image.
# Bau: node hosting/erzeuge.mjs hosting/dist && docker build -f hosting/website.Dockerfile hosting/dist
FROM caddy:2.11.6-alpine
RUN setcap -r /usr/bin/caddy
COPY Caddyfile /etc/caddy/Caddyfile
COPY www /srv/www
COPY ops /srv/ops
RUN XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
USER 65532:65532
ENV XDG_DATA_HOME=/tmp XDG_CONFIG_HOME=/tmp
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s CMD wget -qO- http://127.0.0.1:8080/-/gesund || exit 1
