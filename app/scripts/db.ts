// npm run db:migrate   apply migrations (Neon if DATABASE_URL is set, else local PGlite)
// npm run db:seed      migrate, then import data/*.json as the household, once
//
// I made seeding refuse to run twice: after the first import the database
// is the source of truth, and re-importing would quietly undo our edits.

import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { makePgliteDb, migrateDb, pgliteDir, type DB } from '../src/db';
import * as schema from '../src/db/schema';
import { loadPlanFromFiles } from '../src/lib/plan/load-files';
import { createHouseholdFromPlan } from '../src/server/store';

async function open(): Promise<{ db: DB; kind: 'neon' | 'pglite'; close: () => Promise<void> }> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const pool = new Pool({ connectionString: url });
    return { db: drizzle(pool, { schema }), kind: 'neon', close: () => pool.end() };
  }
  const db = makePgliteDb(pgliteDir());
  return { db, kind: 'pglite', close: async () => {} };
}

async function main() {
  const cmd = process.argv[2];
  const { db, kind, close } = await open();
  await migrateDb(db, kind);
  console.log(`migrated (${kind})`);
  if (cmd === 'seed') {
    const existing = await db.select().from(schema.households);
    if (existing.length) {
      console.log(`a household already exists (${existing[0].name}) - not importing again`);
    } else {
      const plan = loadPlanFromFiles();
      const h = await createHouseholdFromPlan(db, process.env.HOUSEHOLD_NAME ?? 'Home', plan);
      console.log(`imported ${Object.keys(plan.recipes).length} recipes and ${Object.keys(plan.foods).length} foods into ${h.name}`);
    }
  }
  await close();
}

main().catch(e => { console.error(e); process.exit(1); });
