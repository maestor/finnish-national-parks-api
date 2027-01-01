import { createApp } from '../src/app.ts';
import type { Report } from '../src/contracts/system.ts';
import { admins } from '../src/db/schema.ts';
import { storeReport } from '../src/system/performance.ts';
import { createLipasPark } from '../tests/fixtures/lipas.ts';
import { importPublishedParkFixtures } from '../tests/helpers/import-published-park-fixtures.ts';
import { createTestDatabase } from '../tests/helpers/test-db.ts';

export const createPaired = async (jwtSecret: string) => {
  const { database, client, dispose } = await createTestDatabase();
  try {
    const at = new Date().toISOString();
    await importPublishedParkFixtures({
      database,
      expectedActiveCount: 1,
      now: () => at,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({ items: [createLipasPark()] })
    });
    await database.insert(admins).values({
      googleSub: 'fixture',
      email: 'fixture@example.com',
      superAdmin: true,
      createdAt: at,
      updatedAt: at
    });
    const app = createApp({
      database,
      auth: { cookieName: '__session', frontendUrl: 'http://localhost:4399', jwtSecret }
    });
    const values = { queries: 0, db: 0, handler: 0, reads: 0, ready: 0 };
    const execute = client.execute.bind(client);
    let recording = false;
    client.execute = async (...args: Parameters<typeof execute>) => {
      if (!recording) return execute(...args);
      values.queries++;
      const start = performance.now();
      try {
        return await execute(...args);
      } finally {
        values.db += performance.now() - start;
      }
    };
    return {
      dispose,
      values,
      request: async (path: string, cookie = '') => {
        if (path !== '/api/home-summary') return app.request(path, { headers: { cookie } });
        recording = true;
        values.reads++;
        const start = performance.now();
        try {
          const response = await app.request(path);
          values.handler += performance.now() - start;
          await response.clone().arrayBuffer();
          values.ready += performance.now() - start;
          return response;
        } finally {
          recording = false;
        }
      },
      save: async (report: Report) => {
        await storeReport(database, JSON.stringify(report));
        const aborted = {
          ...report,
          id: String(Number(report.id) + 1),
          at: new Date().toISOString(),
          status: 'partial',
          samples: [
            { ...report.samples[0], failure: 'signal', values: {} },
            ...report.samples.slice(1)
          ]
        };
        await storeReport(database, JSON.stringify(aborted));
      }
    };
  } catch (error) {
    await dispose();
    throw error;
  }
};
