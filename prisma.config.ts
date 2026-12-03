import 'dotenv/config';
import { defineConfig } from 'prisma/config';

function buildDatabaseUrl() {
  if (process.env.DATABASE_URL) {
    return process.env.DATABASE_URL;
  }

  const user = encodeURIComponent(process.env.DB_USER || '');
  const password = encodeURIComponent(process.env.DB_PASSWORD || '');
  const host = process.env.DB_HOST || '127.0.0.1';
  const port = process.env.DB_PORT || '3306';
  const database = process.env.DB_NAME || '';

  // "prisma generate" runs at build time, often before database settings exist.
  if (!user || !database) {
    return undefined;
  }

  return `mysql://${user}:${password}@${host}:${port}/${database}`;
}

const databaseUrl = buildDatabaseUrl();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'node prisma/seed.js',
  },
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});
