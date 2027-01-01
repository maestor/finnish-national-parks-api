import { readFile, stat } from 'node:fs/promises';
import { eq } from 'drizzle-orm';

import { createDatabase } from '../db/database.js';
import { performanceDispatch } from '../db/schema.js';
import { storeReport, validateReport } from '../system/performance.js';

const [command, file] = process.argv.slice(2);
const main = async () => {
  if (!file) throw Error();
  if (command === 'running') {
    if (!/^\d{13}$/.test(file)) throw Error();
    const { createDatabaseClient } = await import('../db/client.js');
    const client = createDatabaseClient();
    try {
      await createDatabase(client)
        .update(performanceDispatch)
        .set({ state: 'running' })
        .where(eq(performanceDispatch.started, Number(file)));
    } finally {
      client.close();
    }
    return;
  }
  if (command === 'probe') {
    const samples = [];
    probes: for (const [scenario, path] of [
      ['home', 'home-summary'],
      ['map', 'map-summary'],
      ['visits', 'visits-timeline'],
      ['archive', 'trips/archive']
    ] as const) {
      for (const repetition of [1, 2]) {
        const start = performance.now();
        if (!process.env.API_KEY) throw Error();
        try {
          const response = await fetch(`https://reissuvihko-api.vercel.app/api/${path}`, {
            headers: { Authorization: `Bearer ${process.env.API_KEY}` },
            redirect: 'error',
            signal: AbortSignal.timeout(12000)
          });
          const body = await response.arrayBuffer();
          const ready = performance.now() - start;
          const payload = response.ok ? JSON.parse(new TextDecoder().decode(body)) : null;
          const items = payload?.parks ?? payload?.visits ?? payload?.trips;
          const values = {
            ...(Array.isArray(items) ? { items: items.length } : {}),
            ready,
            bytes: body.byteLength,
            status: Math.floor(response.status / 100)
          };
          samples.push({
            scenario,
            profile: 'http',
            phase: 'probe',
            repetition,
            values,
            failure: response.ok ? null : response.status === 429 ? 'throttled' : 'http'
          });
          if (response.status === 429) break probes;
          break;
        } catch {
          samples.push({
            scenario,
            profile: 'http',
            phase: 'probe',
            repetition,
            values: {},
            failure: 'transport'
          });
        }
      }
    }
    process.stdout.write(JSON.stringify(samples));
    return;
  }
  if (command === 'combine') {
    const browser = process.env.BROWSER_RESULT
      ? JSON.parse(process.env.BROWSER_RESULT)
      : {
          at: new Date().toISOString(),
          durationMs: 0,
          browser: null,
          samples: [
            {
              scenario: 'home',
              profile: 'desktop',
              phase: 'first',
              repetition: 1,
              values: {},
              failure: 'aborted'
            }
          ]
        };
    const http = process.env.HTTP_RESULT
      ? JSON.parse(process.env.HTTP_RESULT)
      : [
          {
            scenario: 'home',
            profile: 'http',
            phase: 'probe',
            repetition: 1,
            values: {},
            failure: 'aborted'
          }
        ];
    const samples = [...browser.samples, ...http];
    const good = samples.filter((s) => !s.failure).length;
    const items = samples.find((s) => s.scenario === 'map' && s.profile === 'http')?.values.items;
    const data = validateReport(
      JSON.stringify({
        ...browser,
        id: process.env.GITHUB_RUN_ID,
        samples,
        version: 1,
        source: process.env.GITHUB_EVENT_NAME === 'schedule' ? 'scheduled' : 'manual',
        environment: 'production',
        runner: 'ubuntu',
        bucket:
          items === undefined
            ? 'unknown'
            : items < 100
              ? 'small'
              : items < 1000
                ? 'medium'
                : 'large',
        uiRevision: null,
        apiRevision: null,
        budget: 1,
        status: !good ? 'failed' : good === samples.length ? 'completed' : 'partial'
      })
    );
    const { writeFile } = await import('node:fs/promises');
    await writeFile(file, JSON.stringify(data));
    process.stdout.write(
      JSON.stringify({
        durationMs: data.durationMs,
        samples: data.samples.length,
        bytes: data.samples.reduce((sum, s) => sum + (s.values.bytes ?? 0), 0),
        status: data.status
      })
    );
    return;
  }
  if ((await stat(file)).size > 256000) throw Error();
  const raw = await readFile(file, 'utf8');
  const run = validateReport(raw);
  if (command === 'check') return;
  if (command !== 'write') throw Error();
  const { createDatabaseClient } = await import('../db/client.js');
  const client = createDatabaseClient();
  try {
    const db = createDatabase(client);
    await storeReport(db, raw);
    if (process.env.TICKET)
      await db
        .update(performanceDispatch)
        .set({ state: run.status === 'completed' ? 'completed' : 'failed' })
        .where(eq(performanceDispatch.started, Number(process.env.TICKET)));
  } finally {
    client.close();
  }
};
main().catch(() => {
  process.stderr.write('Performance operation failed\n');
  process.exitCode = 1;
});
