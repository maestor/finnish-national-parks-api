import { createDatabaseClient } from '../db/client.js';
import { createDatabase } from '../db/database.js';
import { getPendingMigrationNames, migrateDatabase } from '../db/migrate.js';
import {
  importSpecialParks,
  reconcileSpecialParkLinks,
  SpecialParkLinkReconciliationError
} from '../importer/import-special-parks.js';
import { reportImportMetrics } from './report-import-metrics.js';
import { reportParkAreaLinks } from './report-park-area-links.js';

const args = process.argv.slice(2);
const reconcileOnly = args.includes('--reconcile-only');
const deferTrailLinks = args.includes('--defer-trail-links');
const includeSlugs = args.filter((arg) => arg !== '--defer-trail-links');
if (reconcileOnly && args.length !== 1) {
  throw new Error('--reconcile-only must be used without other arguments.');
}
if (deferTrailLinks && includeSlugs.length === 0) {
  throw new Error('--defer-trail-links requires explicit area slugs.');
}

// Geometry calculations can outlast the upstream HTTP connection's idle timeout.
const reconciliationClient = createDatabaseClient({ reuseHttpConnections: false });
const client =
  !reconcileOnly && reconciliationClient.protocol === 'http'
    ? createDatabaseClient()
    : reconciliationClient;
const reconciliationDatabase = createDatabase(reconciliationClient);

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

const reportTrailLinks = (
  scope: string,
  report: ImportResult['trailAreaReports'][number]['report']
) => {
  console.log(
    `${scope}: ${report.automaticLinks} automatic trail links; ${report.manualExclusions} manual exclusions.`
  );
  reportImportMetrics('Trail reconciliation workload', report.workload);
};

try {
  if (reconcileOnly) {
    const pending = await getPendingMigrationNames(client);
    if (pending.length) {
      throw new Error(
        `Apply pending database migrations before reconciliation: ${pending.join(', ')}`
      );
    }
    const { parkLinks, trailReport, timings } = await reconcileSpecialParkLinks(
      reconciliationDatabase,
      new Date().toISOString(),
      false
    );
    reportImportMetrics('Import phase timings (ms)', timings);
    reportTrailLinks('Existing catalog', trailReport!);
    reportCacheExpiry(trailReport!.newlyHiddenPublicSlugs);
    reportParkAreaLinks(parkLinks);
  } else {
    await migrateDatabase(client);
    const result = await importSpecialParks({
      database: createDatabase(client),
      reconciliationDatabase,
      deferTrailLinks,
      ...(includeSlugs.length > 0 ? { includeSlugs } : {})
    });

    reportImports(result);
    reportImportMetrics('Import phase timings (ms)', result.timings);
    if (deferTrailLinks) console.log('Trail link reconciliation deferred for this import.');
    reportCacheExpiry([...result.publicTrailSlugs, ...result.retiredParkSlugs]);

    for (const { areaSlug, report } of result.trailAreaReports) reportTrailLinks(areaSlug, report);

    reportParkAreaLinks(result.newParkAreaLinks);
  }
} catch (error) {
  if (!(error instanceof SpecialParkLinkReconciliationError)) throw error;
  reportImports(error.catalogResult);
  reportImportMetrics('Completed import phase timings (ms)', error.catalogResult.timings);
  reportCacheExpiry(error.catalogResult.retiredParkSlugs);
  reportParkAreaLinks(error.catalogResult.newParkAreaLinks);
  console.error(error.message);
  console.error(error.cause);
  process.exitCode = 1;
} finally {
  if (reconciliationClient !== client) reconciliationClient.close();
  client.close();
}
