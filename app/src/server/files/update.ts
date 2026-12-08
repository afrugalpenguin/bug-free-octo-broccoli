// Every save: read the file fresh, apply one change, and write it back with
// the sha I read. If one of us saved in between, the write is refused, so I
// read again and re-apply just this change. Three goes is plenty for two
// people.

import { Conflict, SaveConflict, type DataFile, type FileStore } from './types';
import { commitSubject } from './json';

const TRIES = 3;

// Before a retry I wait a random 200-500ms, so two saves that clashed don't
// just clash again on the next go. The tests pass their own sleep.
const realSleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const pause = () => 200 + Math.random() * 300;

export async function updateFile(
  store: FileStore, name: DataFile, change: (text: string | null) => string | null, message: string,
  { sleep = realSleep }: { sleep?: (ms: number) => Promise<void> } = {},
) {
  for (let i = 0; i < TRIES; i++) {
    if (i > 0) await sleep(pause());
    const current = await store.read(name, { fresh: true });
    const before = current?.text ?? null;
    const next = change(before);
    // A change that gives back what it was given has nothing to save, so I
    // don't make an empty commit (or create a file just to hold nothing).
    if (next === before) return;
    if (next === null) throw new Error(`I never delete data/${name}`);
    try {
      await store.write(name, next, current?.sha ?? null, commitSubject(message));
      return;
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
    }
  }
  throw new SaveConflict();
}
