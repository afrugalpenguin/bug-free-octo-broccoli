import { toNextJsHandler } from 'better-auth/next-js';
import { dbReady } from '@/db';
import { getAuth } from '@/server/auth';


// The local database migrates on first use, so wait for it before Better
// Auth touches any table.
export async function GET(req: Request) { await dbReady(); return toNextJsHandler(getAuth()).GET(req); }
export async function POST(req: Request) { await dbReady(); return toNextJsHandler(getAuth()).POST(req); }
