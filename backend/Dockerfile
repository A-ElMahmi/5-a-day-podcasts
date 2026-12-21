FROM node:22-alpine
RUN apk add --no-cache ffmpeg
WORKDIR /app
COPY backend/package*.json ./backend/
RUN npm ci --omit=dev --prefix backend
COPY backend/src ./backend/src
COPY backend/tools ./backend/tools
COPY web/package*.json ./web/
RUN npm ci --prefix web
COPY web ./web
RUN npm --prefix web run build
ENV NODE_ENV=production
EXPOSE 10000
CMD ["node", "backend/src/server.js"]
