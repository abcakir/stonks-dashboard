FROM node:24-alpine
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --no-fund --no-audit && mkdir /data && chown node:node /data
COPY backend/ ./
COPY shared /app/shared
USER node
EXPOSE 3000
CMD ["npm", "run", "dev"]
