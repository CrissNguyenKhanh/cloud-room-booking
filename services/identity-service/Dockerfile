FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY db ./db
COPY scripts ./scripts
RUN mkdir -p /app/storage/avatars && chown -R node:node /app/storage
USER node
EXPOSE 3000
CMD ["sh", "-c", "npm run migrate && npm run seed && exec node src/server.js"]
