FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev

COPY . .

# 数据落在容器内 /app/data，平台如需持久化请挂载卷到该目录
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]
