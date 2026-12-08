// The local backend, for `npm run dev` and the tests. It reads and writes a
// data folder directly, so I can run the app with no token and a test can
// never commit to the real repo. The sha is a hash of the LF text, which is
// all the conflict check needs.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assertDataFile, Conflict, type DataFile, type FileStore } from './types';

const sha = (text: string) => createHash('sha1').update(text).digest('hex');

export function diskStore(dir: string): FileStore {
  const path = (name: DataFile) => { assertDataFile(name); return join(dir, name); };
  const raw = (name: DataFile) => (existsSync(path(name)) ? readFileSync(path(name), 'utf8') : null);

  return {
    async read(name) {
      const r = raw(name);
      if (r === null) return null;
      const text = r.replace(/\r\n/g, '\n');
      return { text, sha: sha(text) };
    },
    async write(name, text, expected, _message) {
      const r = raw(name);
      const current = r === null ? null : sha(r.replace(/\r\n/g, '\n'));
      if (current !== expected) throw new Conflict(`${name} changed`);
      // Windows checkouts have CRLF. I keep whatever the file already had so a
      // save doesn't show up as every line changed.
      const out = r !== null && r.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
      writeFileSync(path(name), out);
    },
  };
}
