FROM node:26-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
RUN mkdir -p /app/data /app/data/uploads /app/data/tmp && chown -R node:node /app
USER node
EXPOSE 3000
CMD ["npm", "start"]
