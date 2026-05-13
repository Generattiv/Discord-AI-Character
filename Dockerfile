# Minimal production image. The bot is stateless (sessions are in-memory)
# so the container is happy to be killed and restarted at any time.
#
# Build:
#   docker build -t discord-ai-character .
#
# Run:
#   docker run --rm \
#     -e DISCORD_TOKEN=...         \
#     -e GENERATTIV_API_KEY=...    \
#     -e CHARACTER_ID=1            \
#     -e CHARACTER_NAME=Ari        \
#     discord-ai-character

FROM node:20-alpine

WORKDIR /app

# Install deps first (better layer caching).
COPY package.json package-lock.json* ./
RUN npm ci --only=production && npm cache clean --force

COPY . .

# Drop root.
USER node

CMD ["node", "index.js"]
