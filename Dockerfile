FROM node:24-slim

WORKDIR /app

# copy the dependency files first so Docker caches this layer
# until package.json or the lockfile actually changes
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
EXPOSE 3000

# don't run as root inside the container
USER node

# apply migrations (safe to repeat), then start the server
CMD ["sh", "-c", "node src/migrate.js && node src/server.js"]
