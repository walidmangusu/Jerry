FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN addgroup -S jerry && adduser -S jerry -G jerry && mkdir -p data backups && chown -R jerry:jerry /app
USER jerry
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO- http://localhost:8080/health || exit 1
CMD ["node", "index.js"]
