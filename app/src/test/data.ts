// The tests' way in to the repo's data/ folder. The app reads it through the
// file store, so I load it the same way here rather than keep a second
// loader in the engine just for the tests.
import { join } from 'node:path';
import { diskStore } from '@/server/files/disk';
import { loadBasePlan } from '@/server/plan-store';

// Tests run from app/, so the repo's data/ is one level up.
export const DATA_DIR = join(process.cwd(), '..', 'data');

export const loadRealPlan = () => loadBasePlan(diskStore(DATA_DIR));
