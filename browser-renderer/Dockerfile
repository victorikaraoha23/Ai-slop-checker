FROM mcr.microsoft.com/playwright:v1.65.2-noble

WORKDIR /app
COPY lib/safe-fetch.ts ./lib/safe-fetch.ts
COPY lib/safe-fetch-ip.ts ./lib/safe-fetch-ip.ts
COPY lib/site/robots.ts ./lib/site/robots.ts
COPY lib/site/robots-policy.ts ./lib/site/robots-policy.ts

WORKDIR /app/browser-renderer
COPY browser-renderer/package.json browser-renderer/package-lock.json ./
COPY browser-renderer/tsconfig.json ./tsconfig.json
RUN npm ci --omit=dev
COPY browser-renderer/src ./src

ENV NODE_ENV=production
ENV PORT=8080
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

USER pwuser
EXPOSE 8080
CMD ["node", "--import", "tsx", "src/server.ts"]
