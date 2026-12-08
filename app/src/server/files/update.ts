// Every save: read the file fresh, apply one change, and write it back with
// the sha I read. If one of us saved in between, the write is refused, so I
// read again and re-apply just this change. Three goes is plenty for two
// people.

import { Conflict, SaveConflict, type DataFile, type FileStore } from './types';
import { commitSubject } from './json';

const TRIES = 3;

export async function updateFile(
  store: FileStore, name: DataFile, change: (text: string | null) => string, message: string,
) {
  for (let i = 0; i < TRIES; i++) {
    const current = await store.read(name, { fresh: true });
    const next = change(current?.text ?? null);
    try {
      await store.write(name, next, current?.sha ?? null, commitSubject(message));
      return;
    } catch (e) {
      if (!(e instanceof Conflict)) throw e;
    }
  }
  throw new SaveConflict();
}
