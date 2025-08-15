
# --- Client build ---
FROM node:18-alpine AS clientbuild
WORKDIR /app
COPY client ./client
RUN cd client && npm ci || npm i
RUN cd client && npm run build

# --- Server ---
FROM node:18-alpine AS server
WORKDIR /app
ENV NODE_ENV=production
COPY server ./server
COPY --from=clientbuild /app/client/dist ./client/dist
WORKDIR /app/server
RUN npm ci || npm i
EXPOSE 3001
CMD ["node", "index.js"]
