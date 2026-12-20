FROM node:24-bookworm-slim

ENV NODE_ENV=production
ENV DB_PATH=/data/bot_data_clean.db
WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

COPY package*.json ./
RUN npm ci --omit=dev

COPY index.js ./
COPY src ./src
RUN mkdir -p /data && chown -R node:node /app /data

USER node
CMD ["node", "index.js"]
