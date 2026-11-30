// Avec REDIS_URL défini, le rate limiting partage son compteur entre plusieurs instances du backend ;
// sans REDIS_URL (déploiement mono-instance actuel), express-rate-limit garde son store mémoire par défaut.
import Redis from "ioredis";
import { RedisStore } from "rate-limit-redis";

let sharedStore;

export function rateLimitStore() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return undefined;
  if (!sharedStore) {
    const client = new Redis(redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
    client.connect().catch((error) => {
      console.error(JSON.stringify({ level: "error", scope: "rate-limit-redis", message: error.message }));
    });
    sharedStore = new RedisStore({ sendCommand: (...args) => client.call(...args) });
  }
  return sharedStore;
}
