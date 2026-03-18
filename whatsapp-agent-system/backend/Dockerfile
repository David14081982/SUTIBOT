# backend/Dockerfile
FROM node:20-alpine

WORKDIR /app

# Dependencias del sistema para better-sqlite3 y Baileys
RUN apk add --no-cache python3 make g++ chromium

COPY package*.json ./
RUN npm install --production

COPY . .

RUN mkdir -p data/whatsapp-auth

EXPOSE 3001

CMD ["node", "index.js"]
