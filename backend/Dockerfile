# Image simple (mono-étage) privilégiant la lisibilité : le CLI Prisma (devDependency)
# reste nécessaire au démarrage pour générer le client et appliquer les migrations.
FROM node:22-alpine

WORKDIR /app

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci

COPY --chown=node:node . .
RUN npx prisma generate

ENV NODE_ENV=production
EXPOSE 3001

# Utilisateur non privilégié fourni par l'image officielle : en cas de RCE applicative, le processus
# compromis n'a pas les pleins droits dans le conteneur.
USER node

# Réutilise la route de santé déjà exposée côté application (voir backend/src/app.js, GET /api/health),
# qui vérifie en plus la connectivité réelle à la base de données.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://localhost:3001/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.js"]
