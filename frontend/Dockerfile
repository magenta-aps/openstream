# SPDX-FileCopyrightText: 2025 Magenta ApS <https://magenta.dk>
# SPDX-License-Identifier: AGPL-3.0-only

# Frontend Dockerfile with development and production targets
FROM node:24-alpine AS base

# Set working directory
WORKDIR /app

# Copy package files
COPY package.json package-lock.json* ./

# Install dependencies
RUN npm ci

# Copy source code
COPY . .

# Production dependencies stage (separate from base to avoid reinstalling in production target)
FROM node:24-alpine AS prod-deps

WORKDIR /app

COPY package.json package-lock.json* ./

RUN npm ci --omit=dev

# Development target
FROM base AS development

# Expose Express server port
EXPOSE 4174

# Set environment to development
ENV NODE_ENV=development
ENV PORT=4174

# Start Express server with nodemon (which will start Vite in middleware mode)
CMD ["npm", "run", "dev:server"]

# Production build stage
FROM base AS build

# Build the application
RUN npm run build

# Production target
FROM node:24-alpine AS production

# Set working directory
WORKDIR /app

# Reuse production dependencies from prod-deps stage (avoids a second npm ci)
COPY --from=prod-deps /app/node_modules ./node_modules

# Copy built assets from build stage. dist/.vite/manifest.json comes with them
# and is how the {{assets}} helper resolves an entry to its hashed files.
COPY --from=build /app/dist ./dist

# Copy server code
COPY server ./server

# Runtime template inputs: the server compiles these per request, so the pages,
# the partials they pull in, and the translation catalogue all ship.
COPY src/pages ./src/pages
COPY src/components ./src/components
COPY src/assets/utils/translations.json ./src/assets/utils/translations.json

# Set environment to production
ENV NODE_ENV=production
ENV PORT=4173

# Expose port 4173
EXPOSE 4173

# Start Express server
CMD ["node", "server/main.js"]
