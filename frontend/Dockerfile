FROM node:24-alpine
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci --no-fund --no-audit && chown -R node:node /app/frontend
COPY frontend/ ./
COPY shared /app/shared
USER node
EXPOSE 5173
CMD ["npm", "run", "dev"]
