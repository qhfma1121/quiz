# 첫눈 서버 이미지: docker build -t cheotnun . && docker run -p 8080:8080 --env-file server/.env -v cheotnun-data:/data cheotnun
FROM node:22-alpine
WORKDIR /app
COPY server/package.json server/
RUN cd server && npm install --omit=dev --no-audit --no-fund
COPY server server
COPY site site
ENV NODE_ENV=production DATA_DIR=/data PORT=8080
VOLUME /data
EXPOSE 8080
USER node
CMD ["node", "--disable-warning=ExperimentalWarning", "server/server.js"]
