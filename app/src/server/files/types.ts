// Where the plan lives. The app only ever touches these six files, and every
// backend checks the name against this list, so nothing the phone sends can
// become a path.
export const DATA_FILES = [
  'foods.json', 'products.json', 'recipes.json', 'rotation.json', 'scaffold.json', 'swaps.json',
] as const;
export type DataFile = (typeof DATA_FILES)[number];

export function assertDataFile(name: string): asserts name is DataFile {
  if (!(DATA_FILES as readonly string[]).includes(name)) throw new Error(`Not a data file: ${name}`);
}

export interface FileRead { text: string; sha: string }

export interface FileStore {
  // fresh skips any cache. Saves always read fresh.
  read(name: DataFile, opts?: { fresh?: boolean }): Promise<FileRead | null>;
  // sha is what was read, or null to create the file. Throws Conflict if the
  // file has moved on since.
  write(name: DataFile, text: string, sha: string | null, message: string): Promise<void>;
}

// The file changed between my read and my write.
export class Conflict extends Error {}

// I retried and it kept changing under me. The message is shown as is.
export class SaveConflict extends Error {
  constructor() { super('Someone else just changed this, try again.'); }
}

// GitHub is down, the token has expired, or it is not set up.
export class StorageUnavailable extends Error {}
