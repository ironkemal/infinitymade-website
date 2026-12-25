# Die Funktionen aus api/ als eigener kleiner Dienst (Hetzner-VPS, api.praxura.de/web/*).
FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund --ignore-scripts && npm cache clean --force
COPY api ./api
COPY hosting/web-api.mjs ./hosting/
ENV NODE_ENV=production WEB_API=1 PORT=3000
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:3000/gesund || exit 1
CMD ["node", "hosting/web-api.mjs"]
