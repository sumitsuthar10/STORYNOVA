FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
WORKDIR /app
RUN mkdir -p /data && chown node:node /data
COPY site/ ./site/
COPY server.mjs ./
USER node
EXPOSE 8080
CMD ["node", "server.mjs"]
