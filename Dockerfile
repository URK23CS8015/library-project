# Use official Node.js Alpine base image for smaller footprint and security
FROM node:20-alpine

# Set environment to production
ENV NODE_ENV=production

# Create app directory and set ownership to node user
WORKDIR /usr/src/app
RUN chown -R node:node /usr/src/app

# Switch to non-root user for security
USER node

# Copy package files and install production dependencies
COPY --chown=node:node package*.json ./
RUN npm ci --only=production

# Copy application source code
COPY --chown=node:node . .

# Expose the application port
EXPOSE 3000

# Start the application
CMD ["node", "server.js"]