import { createDatabaseClient } from '../db/client.js';
import { createDatabase } from '../db/database.js';
import { migrateDatabase } from '../db/migrate.js';
import {
  importSpecialParks,
  SpecialParkLinkReconciliationError
} from '../importer/import-special-parks.js';
import { reportParkAreaLinks } from './report-park-area-links.js';

const args = process.argv.slice(2);
const deferTrailLinks = args.includes('--defer-trail-links');
const includeSlugs = args.filter((arg) => arg !== '--defer-trail-links');
if (deferTrailLinks && includeSlugs.length === 0) {
  throw new Error('--defer-trail-links requires explicit area slugs.');
}
const client = createDatabaseClient();

type ImportResult = Awaited<ReturnType<typeof importSpecialParks>>;

const reportImports = ({ results }: Pick<ImportResult, 'results'>) => {
  for (const park of results) {
    console.log(
      `Imported ${park.name} from ${park.featureCount} source features in run ${park.importRunId}.`
    );
  }
};

const reportCacheExpiry = (slugs: string[]) => {
  if (slugs.length) console.log(`Expire these public park URLs immediately: ${slugs.join(', ')}`);
};

try {
  await migrateDatabase(client);
  const result = await importSpecialParks({
    database: createDatabase(client),
    deferTrailLinks,
    ...(includeSlugs.length > 0 ? { includeSlugs } : {})
  });

  reportImports(result);
  if (deferTrailLinks) console.log('Trail link reconciliation deferred for this import.');
  reportCacheExpiry([...result.publicTrailSlugs, ...result.retiredParkSlugs]);

  for (const { areaSlug, report } of result.trailAreaReports) {
    console.log(
      `${areaSlug}: ${report.automaticLinks} automatic trail links; ${report.manualExclusions} manual exclusions.`
    );
  }

  reportParkAreaLinks(result.newParkAreaLinks);
} catch (error) {
  if (error instanceof SpecialParkLinkReconciliationError) {
    reportImports(error.catalogResult);
    reportCacheExpiry(error.catalogResult.retiredParkSlugs);
    reportParkAreaLinks(error.catalogResult.newParkAreaLinks);
  }
  throw error;
} finally {
  client.close();
}
