import { afterEach, beforeEach, expect, it } from 'vitest';
import { overview, type Report } from '../../src/contracts/system.js';
import {
  readHistory,
  readRun,
  storeReport,
  uiScore,
  validateReport
} from '../../src/system/performance.js';
import { createTestDatabase } from '../helpers/test-db.js';

let fixture: Awaited<ReturnType<typeof createTestDatabase>>;
beforeEach(async () => {
  fixture = await createTestDatabase();
});
afterEach(async () => {
  await fixture.dispose();
});
const now = Date.parse('2027-01-01T00:01:00Z');
const run = (days: number, ready = 500): Report => ({
  id: String(days + 1),
  version: 1,
  at: new Date(now - days * 86400000).toISOString(),
  durationMs: 9000,
  budget: 1,
  runner: 'ubuntu',
  browser: '131.0.6600.0',
  bucket: 'small',
  environment: 'production',
  uiRevision: null,
  apiRevision: null,
  status: 'completed',
  source: 'scheduled',
  samples: [1, 2, 3].map((repetition) => ({
    scenario: 'home',
    profile: 'desktop',
    phase: 'first',
    repetition,
    failure: null,
    values: { ready, bytes: 1900000, cls: 0, lcp: 2200, action: 200, ttfb: 600 }
  }))
});
it('rolls up before pruning and rejects conflicting or private data', async () => {
  const db = fixture.database;
  const save = (r: unknown) => storeReport(db, JSON.stringify(r), now);
  const r = run(0);
  for (const bad of [
    { ...r, slug: 'private' },
    { ...r, browser: '127.0.0.1' },
    { ...r, samples: [{ ...r.samples[0], phase: 'isolated', profile: 'fixture' }] },
    run(-1),
    run(366),
    { ...r, source: 'fixture' },
    { ...r, samples: [] },
    { ...r, samples: [...r.samples, ...r.samples] },
    ...[
      {},
      { ready: 1, status: 7 },
      { ready: 1, cls: 999 },
      { ready: 1, bytes: 1.5 },
      { ready: 999999 },
      { ready: 1, email: 1 }
    ].map((values) => ({ ...r, samples: [{ ...r.samples[0], values }] }))
  ])
    await expect(save(bad)).rejects.toThrow();
  expect(() => validateReport(' '.repeat(256001))).toThrow();
  await save(run(91));
  expect(await readRun(db, '92')).toBeNull();
  await save(run(1));
  await save(run(1));
  await expect(save(run(1, 900))).rejects.toThrow('Conflicting');
  expect(await readRun(db, '2')).toEqual(run(1));
  const failed = run(0);
  failed.status = 'partial';
  failed.samples[0]!.failure = 'signal';
  await save(failed);
  const result = overview.parse(
    await readHistory(
      db,
      { days: '365', scenario: 'home', phase: 'first', profile: 'desktop', source: 'scheduled' },
      false,
      now
    )
  );
  expect(result.history).toHaveLength(3);
  expect(result.lastSuccess?.id).toBe('2');
  expect(result.observations[0]).toMatchObject({ level: 'failure', count: 2, failures: 1 });
  expect((await readHistory(db, {}, false, now + 3 * 86400000)).stale).toBe(true);
});
it('separates changed cohorts and requires two days of slowdown and complete scoring data', async () => {
  const db = fixture.database;
  for (let days = 17; days >= 0; days--) {
    const r = run(days, days < 2 ? 1200 : 500);
    if (days === 5) r.bucket = 'large';
    if (days === 4) r.samples[0]!.values = { ready: 500 };
    await storeReport(db, JSON.stringify(r), now);
  }
  const result = await readHistory(db, { days: '30', profile: 'desktop' }, true, now);
  expect(result.observations).toContainEqual(
    expect.objectContaining({ level: 'regression', previous: 500, median: 1200 })
  );
  expect(result.history[0]?.score).toBeNull();
  const detailed = await readHistory(
    db,
    { days: '30', scenario: 'home', profile: 'desktop', phase: 'first' },
    true,
    now
  );
  expect(detailed.distribution).toContainEqual(
    expect.objectContaining({ metric: 'ready', p95: 1200, count: 51 })
  );
  expect(detailed.cohortChanged).toBe(true);
  expect(
    (await readHistory(db, { scenario: 'home', profile: 'desktop', phase: 'first' }, true, now))
      .distribution
  ).toEqual([]);
  const rows = result.history[0]!.rows;
  const complete = rows.flatMap((row) =>
    (['home', 'map', 'visits'] as const).map((scenario) => ({
      ...row,
      scenario,
      median: row.target
    }))
  );
  expect(uiScore(complete, 'desktop')).toBe(100);
  expect(
    uiScore(
      complete.map((r) => ({ ...r, median: r.limit })),
      'desktop'
    )
  ).toBe(0);
  expect(uiScore(complete, 'mobile')).toBeNull();
});

it('shows missing daily samples, isolated failures and single day changes without a false trend', async () => {
  const db = fixture.database;
  const save = async (r: Report) => storeReport(db, JSON.stringify(r), now);
  const first = run(4);
  first.samples[0]!.values.queries = 7;
  await save(first);
  expect((await readHistory(db, {}, false, now)).observations[0]?.previous).toBeNull();
  for (const day of [3, 2, 1]) {
    const r = run(day);
    r.samples = r.samples.map((s) => ({ ...s, values: { ready: 500 } }));
    await save(r);
  }
  const latest = run(0, 1000);
  latest.samples.push(
    ...latest.samples.map((s) => ({
      ...s,
      scenario: 'map' as const,
      failure: 'timeout' as const,
      values: {}
    })),
    ...latest.samples.map((s) => ({
      ...s,
      scenario: 'visits' as const,
      failure: 'signal' as const,
      values: {}
    }))
  );
  latest.status = 'partial';
  await save(latest);
  expect(
    (await readHistory(db, { profile: 'desktop', scenario: 'home', phase: 'first' }, true, now))
      .distribution
  ).toEqual([]);
  const history = await readHistory(db, { profile: 'mobile' }, false, now);
  expect(history.history[0]?.rows).toEqual([]);
  const result = await readHistory(db, {}, false, now);
  expect(result.observations.filter((o) => o.level === 'failure')).toHaveLength(2);
  expect(result.observations.some((o) => o.level === 'watch')).toBe(true);
});
it('flags an intermittent query increase and ties in absolute limits', async () => {
  const db = fixture.database;
  for (const days of [2, 1, 0]) {
    const r = run(days);
    if (days !== 1) r.samples[0]!.values.images = days ? 1 : 900000;
    r.samples[0]!.values.queries = days ? 7 : 10;
    r.samples[0]!.values.ttfb = 4000;
    r.samples[1]!.values.ttfb = 4000;
    await storeReport(db, JSON.stringify(r), now);
  }
  expect((await readHistory(db, {}, false, now)).observations).toContainEqual(
    expect.objectContaining({ level: 'watch', metric: 'images' })
  );
});

it('freezes calibrated device scores when the selected range becomes shorter', async () => {
  const db = fixture.database;
  for (let d = 14; d >= 0; d--) {
    const r = run(d);
    r.samples = r.samples.flatMap((s) =>
      (['home', 'visits', 'map'] as const).map((scenario) => ({ ...s, scenario }))
    );
    await storeReport(db, JSON.stringify(r), now);
  }
  const result = await readHistory(db, { profile: 'desktop' }, false, now, true);
  expect(result.history[0]?.score).toBe(98);
  expect(result.history[1]?.score).toBeNull();
  expect(
    (await readHistory(db, { profile: 'mobile' }, false, now, true)).history[0]?.score
  ).toBeNull();
});
