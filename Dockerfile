FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json product.js server.js ./
COPY --chown=node:node backend ./backend
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node frontend ./frontend
COPY --chown=node:node tools/health.js ./tools/health.js
RUN mkdir -p /app/var /app/private && chown node:node /app/var
USER node
ENV HOST=0.0.0.0 PORT=3000 DEMO_MODE=false
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=6s --start-period=5s --retries=3 CMD ["node","tools/health.js"]
CMD ["node","server.js","--production"]
