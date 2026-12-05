import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createClient } from '@libsql/client';

import { createDatabase } from '../../src/db/database.js';
import { migrateDatabase } from '../../src/db/migrate.js';

const snapshotMigratedDatabase = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'parks-api-schema-'));
  const file = join(directory, 'schema.db');
  try {
    const client = createClient({ url: `file:${file}` });
    try {
      await migrateDatabase(client);
    } finally {
      client.close();
    }

    return await readFile(file);
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
};

// Keep the migrated fixture within the test module's Vitest isolation boundary.
let migratedDatabase: Promise<Buffer> | undefined;

export const createTestDatabase = async () => {
  migratedDatabase ??= snapshotMigratedDatabase();
  const snapshot = await migratedDatabase;
  const directory = await mkdtemp(join(tmpdir(), 'parks-api-'));
  const file = join(directory, 'test.db');
  try {
    await writeFile(file, snapshot);
    const client = createClient({ url: `file:${file}` });

    return {
      client,
      database: createDatabase(client),
      file,
      async dispose() {
        client.close();
        await rm(directory, { force: true, recursive: true });
      }
    };
  } catch (error) {
    await rm(directory, { force: true, recursive: true });
    throw error;
  }
};
