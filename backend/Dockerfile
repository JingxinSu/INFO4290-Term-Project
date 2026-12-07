# backend/Dockerfile
# Google Cloud Run image for the Orby API
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
ENV NODE_ENV=production STORE=firestore AUTH_MODE=firebase
EXPOSE 8080
CMD ["node", "src/index.js"]
