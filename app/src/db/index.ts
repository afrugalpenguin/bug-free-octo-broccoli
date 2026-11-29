// One database handle for the app. With DATABASE_URL set it is Neon (over
// websockets, so transactions work); without it, a PGlite database in
// app/.data, which is real Postgres running in-process. That way local dev
// and the tests need no server at all.

import { Pool } from '@neondatabase/serverless';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migrateNeon } from 'drizzle-orm/neon-serverless/migrator';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { PGlite } from '@electric-sql/pglite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as schema from './schema';

export type DB = ReturnType<typeof drizzleNeon<typeof schema>>;

const MIGRATIONS = join(process.cwd(), 'drizzle');

// PGLITE_DIR lets the end-to-end tests run on a database of their own.
export const pgliteDir = () => process.env.PGLITE_DIR ?? join(process.cwd(), '.data', 'pglite');

const g = globalThis as unknown as { __db?: DB; __dbReady?: Promise<void> };

export function makePgliteDb(dir?: string): DB {
  if (dir) mkdirSync(dir, { recursive: true });
  const client = new PGlite(dir);
  return drizzlePglite(client, { schema }) as unknown as DB;
}

export async function migrateDb(db: DB, kind: 'neon' | 'pglite') {
  if (kind === 'neon') await migrateNeon(db, { migrationsFolder: MIGRATIONS });
  else await migratePglite(db as never, { migrationsFolder: MIGRATIONS });
}

export function getDb(): DB {
  if (!g.__db) {
    const url = process.env.DATABASE_URL;
    if (url) {
      g.__db = drizzleNeon(new Pool({ connectionString: url }), { schema });
    } else {
      // Local only: migrate on first use so a fresh checkout just works.
      g.__db = makePgliteDb(pgliteDir());
      g.__dbReady = migrateDb(g.__db, 'pglite');
    }
  }
  return g.__db;
}

// Resolves once the local database is migrated. A no-op on Neon, where
// migrations run from `npm run db:migrate` at deploy time instead.
export async function dbReady() {
  getDb();
  await g.__dbReady;
}

export { schema };
