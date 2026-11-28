import { createDatabaseClient } from '../db/client.js';
import { createDatabase } from '../db/database.js';
import { migrateDatabase } from '../db/migrate.js';
import { reconcileParkAreas } from '../importer/reconcile-park-areas.js';
import { reportParkAreaLinks } from './report-park-area-links.js';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--dry-run'))
  throw new Error('Usage: import:park-areas [--dry-run]');
const dryRun = args.includes('--dry-run');
const rollback = new Error('Preview complete');
const client = createDatabaseClient();

try {
  await migrateDatabase(client);
  const database = createDatabase(client);
  let links: Awaited<ReturnType<typeof reconcileParkAreas>> = [];
  try {
    await database.transaction(async (tx) => {
      links = await reconcileParkAreas(tx);
      if (dryRun) throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
  console.log(`${links.length} ${dryRun ? 'proposed' : 'new'} park-area links.`);
  reportParkAreaLinks(links, dryRun);
} finally {
  await client.close();
}
