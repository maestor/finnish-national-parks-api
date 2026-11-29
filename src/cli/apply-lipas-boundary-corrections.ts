import { createDatabaseClient } from '../db/client.js';
import { createDatabase } from '../db/database.js';
import { migrateDatabase } from '../db/migrate.js';
import { applyLipasBoundaryCorrections } from '../importer/apply-lipas-boundary-corrections.js';
import { reportImportMetrics } from './report-import-metrics.js';

const args = process.argv.slice(2);
if (!args.length || args.some((arg) => !/^[1-9]\d*$/.test(arg))) {
  throw new Error('Pass the LIPAS IDs of the reviewed boundaries to apply.');
}

const client = createDatabaseClient();
try {
  await migrateDatabase(client);
  const { changedSlugs, publicTrailSlugs, timings, trailWorkload } =
    await applyLipasBoundaryCorrections(createDatabase(client), args.map(Number));
  reportImportMetrics('Import phase timings (ms)', timings);
  if (trailWorkload) reportImportMetrics('Trail reconciliation workload', trailWorkload);
  if (changedSlugs.length) {
    console.log(`Corrected stored boundaries: ${changedSlugs.join(', ')}`);
    console.log(
      `Expire these public park URLs immediately: ${[...changedSlugs, ...publicTrailSlugs].join(', ')}`
    );
  } else {
    console.log('No stored boundaries needed correction.');
  }
} finally {
  await client.close();
}
