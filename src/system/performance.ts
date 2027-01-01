import { createHash } from 'node:crypto';
import type { z } from '@hono/zod-openapi';
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import {
  type Daily,
  daily,
  dispatchState,
  type filters,
  header,
  type overview,
  type Report,
  report,
  units
} from '../contracts/system.js';
import type { Database } from '../db/database.js';
import { performanceDispatch as jobs, performanceRuns as runs } from '../db/schema.js';

type Row = Daily['rows'][number];
const day = 86400000;
const budgets = {
  lcp: [2500, 5000, 30],
  action: [300, 1200, 25],
  cls: [0.1, 0.3, 15],
  ttfb: [800, 2400, 15],
  bytes: [1500000, 5000000, 15]
} as const;
const targets: Partial<Record<Row['metric'], readonly number[]>> = {
  ...budgets,
  ready: [3000, 8000],
  images: [750000, 3000000]
};
const median = (values: number[]) => {
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length ? (values[mid]! + values[Math.floor((values.length - 1) / 2)]!) / 2 : null;
};
const cohort = (a: Daily, b: Daily) =>
  a.source === b.source &&
  a.environment === b.environment &&
  a.runner === b.runner &&
  a.bucket === b.bucket &&
  a.browser === b.browser &&
  a.version === b.version &&
  a.budget === b.budget;
const key = (r: Pick<Row, 'scenario' | 'profile' | 'phase'>) =>
  [r.scenario, r.profile, r.phase].join(':');
const summarize = ({ samples, ...meta }: Report): Daily => {
  const groups = new Map<string, Report['samples']>();
  for (const sample of samples)
    groups.set(key(sample), [...(groups.get(key(sample)) ?? []), sample]);
  const rows: Row[] = [];
  for (const group of groups.values()) {
    const { scenario, profile, phase } = group[0]!;
    const successful = group.filter((s) => !s.failure);
    const metrics = new Set(group.flatMap((s) => Object.keys(s.values) as Row['metric'][]));
    metrics.add('ready');
    for (const metric of metrics) {
      const values = successful.flatMap((s) => s.values[metric] ?? []);
      rows.push({
        scenario,
        profile,
        phase,
        metric,
        unit: units[metric],
        median: median(values),
        count: values.length,
        failures: group.length - successful.length,
        target: targets[metric]?.[0] ?? null,
        limit: targets[metric]?.[1] ?? null
      });
    }
  }
  return { ...meta, rows, score: null };
};
export const uiScore = (rows: Row[], profile: 'desktop' | 'mobile') => {
  let total = 0;
  for (const scenario of ['home', 'visits', 'map']) {
    for (const [metric, [target, limit, weight]] of Object.entries(budgets)) {
      const row = rows.find(
        (r) =>
          r.phase === 'first' &&
          r.profile === profile &&
          r.scenario === scenario &&
          r.metric === metric
      );
      if (row?.median == null || row.failures || row.count < 3) return null;
      total += weight * Math.max(0, Math.min(1, (limit - row.median) / (limit - target)));
    }
  }
  return Math.round(total / 3);
};
export const validateReport = (raw: string, now = Date.now()) => {
  if (Buffer.byteLength(raw) > 256000) throw Error('Oversized report');
  const run = report.parse(JSON.parse(raw));
  const age = now - Date.parse(run.at);
  if (
    age < -60000 ||
    age > 365 * day ||
    (run.environment === 'isolated') !== (run.source === 'fixture')
  )
    throw Error('Invalid run');
  const seen = new Set<string>();
  for (const sample of run.samples) {
    const { profile, phase, repetition, values, failure } = sample;
    const sampleKey = key(sample) + repetition;
    if (
      seen.has(sampleKey) ||
      (!failure && values.ready === undefined) ||
      (profile === 'http') !== (phase === 'probe') ||
      (profile === 'fixture') !== (phase === 'isolated') ||
      (profile === 'fixture' && run.source !== 'fixture') ||
      (values.status !== undefined && ![1, 2, 3, 4, 5].includes(values.status)) ||
      Object.entries(values).some(([name, n]) =>
        units[name as Row['metric']] === 'ms'
          ? n > 900000
          : name === 'cls'
            ? n > 100
            : !Number.isInteger(n)
      )
    )
      throw Error('Invalid sample');
    seen.add(sampleKey);
  }
  const good = run.samples.filter((s) => !s.failure).length;
  if (run.status !== (!good ? 'failed' : good === run.samples.length ? 'completed' : 'partial'))
    throw Error('Invalid outcome');
  return run;
};
export const storeReport = async (db: Database, raw: string, now = Date.now()) => {
  const run = validateReport(raw, now);
  const digest = createHash('sha256').update(JSON.stringify(run)).digest('hex');
  await db.transaction(async (tx) => {
    const [old] = await tx.select({ digest: runs.digest }).from(runs).where(eq(runs.id, run.id));
    if (old) {
      if (old.digest !== digest) throw Error('Conflicting replay');
      return;
    }
    const summary = summarize(run);
    // Freeze profile scores with the budget in effect at ingestion. The current UTC day cannot calibrate itself.
    const scores: { desktop?: number | null; mobile?: number | null } = {};
    if (run.source === 'scheduled' && run.status === 'completed') {
      const prior = await tx
        .select({ summary: runs.summary })
        .from(runs)
        .where(
          and(
            eq(runs.source, 'scheduled'),
            eq(runs.status, 'completed'),
            lt(runs.at, run.at.slice(0, 10))
          )
        )
        .orderBy(desc(runs.at))
        .limit(90);
      const days = new Set(
        prior
          .map((row) => daily.parse(JSON.parse(row.summary)))
          .filter((d) => cohort(summary, d))
          .map((d) => d.at.slice(0, 10))
      );
      if (days.size >= 14) {
        scores.desktop = uiScore(summary.rows, 'desktop');
        scores.mobile = uiScore(summary.rows, 'mobile');
      }
    }
    await tx.insert(runs).values({
      id: run.id,
      at: run.at,
      source: run.source,
      status: run.status,
      ...scores,
      digest,
      summary: JSON.stringify(summary),
      samples: JSON.stringify(run.samples)
    });
    await tx.run(
      sql`UPDATE performance_runs SET samples=NULL WHERE id IN (SELECT id FROM performance_runs WHERE at < ${new Date(now - 90 * day).toISOString()} AND samples IS NOT NULL LIMIT 100)`
    );
    await tx.run(
      sql`DELETE FROM performance_runs WHERE id IN (SELECT id FROM performance_runs WHERE at < ${new Date(now - 365 * day).toISOString()} LIMIT 100)`
    );
  });
};
export const readRun = async (db: Database, id: string) => {
  const [row] = await db.select().from(runs).where(eq(runs.id, id));
  return row?.samples
    ? report.parse({ ...header.parse(stripSummary(row.summary)), samples: JSON.parse(row.samples) })
    : null;
};
const stripSummary = (json: string) => {
  const { rows, score, ...meta } = daily.parse(JSON.parse(json));
  return meta;
};
const observations = (history: Daily[]): z.infer<typeof overview>['observations'] => {
  const [latest, ...older] = history;
  if (!latest) return [];
  const days = new Map<string, Daily>();
  for (const run of older)
    if (cohort(latest, run) && run.at.slice(0, 10) !== latest.at.slice(0, 10))
      days.set(run.at.slice(0, 10), run);
  const result: z.infer<typeof overview>['observations'] = [];
  for (const row of latest.rows) {
    const prior = Array.from(days.values()).map((run) =>
      run.rows.find((r) => key(r) === key(row) && r.metric === row.metric)
    );
    const previous =
      median(prior.slice(1).flatMap((r) => r?.median ?? [])) ?? prior[0]?.median ?? null;
    const floor =
      row.unit === 'ms' ? 200 : row.unit === 'B' ? 50000 : row.unit === 'ratio' ? 0.05 : 1;
    const slow = (n: number | null) =>
      n !== null && previous !== null && n - previous >= floor && n >= previous * 1.2;
    const level =
      row.failures && row.metric === 'ready'
        ? 'failure'
        : slow(row.median) && row.target !== null
          ? latest.source === 'scheduled' && slow(prior[0]?.median ?? null)
            ? 'regression'
            : 'watch'
          : row.target !== null && row.median !== null && row.median > row.target
            ? 'budget'
            : null;
    if (level) result.push({ ...row, level, previous });
  }
  const rank = { failure: 0, regression: 1, budget: 2, watch: 3 };
  return result
    .sort((a, b) => rank[a.level] - rank[b.level] || (b.median ?? 0) - (a.median ?? 0))
    .slice(0, 12);
};
export const readHistory = async (
  db: Database,
  filter: z.infer<typeof filters>,
  enabled: boolean,
  now = Date.now(),
  scoring = false
) => {
  const latest = async (condition: ReturnType<typeof eq>) => {
    const [row] = await db
      .select({ summary: runs.summary })
      .from(runs)
      .where(condition)
      .orderBy(desc(runs.at))
      .limit(1);
    return row ? stripSummary(row.summary) : null;
  };
  const lastScheduled = await latest(eq(runs.source, 'scheduled'));
  const lastSuccess = await latest(eq(runs.status, 'completed'));
  const stale = !lastScheduled || now - Date.parse(lastScheduled.at) > 2 * day;
  const [job] = await db.select().from(jobs);
  const dispatch = job
    ? dispatchState.parse(
        now - job.started > 1200000 && ['queued', 'running'].includes(job.state)
          ? 'expired'
          : job.state
      )
    : null;
  const includeSamples = Boolean(
    filter.profile && filter.scenario && filter.phase && filter.days !== '365'
  );
  const data = await db
    .select({
      desktop: runs.desktop,
      mobile: runs.mobile,
      summary: runs.summary,
      samples: includeSamples ? runs.samples : sql<null>`NULL`
    })
    .from(runs)
    .where(
      and(
        gte(runs.at, new Date(now - Number(filter.days ?? 7) * day).toISOString()),
        filter.source && eq(runs.source, filter.source)
      )
    )
    .orderBy(desc(runs.at))
    .limit(filter.days === '365' ? 365 : 100);
  const history = data.map((r) => daily.parse(JSON.parse(r.summary)));
  const values = new Map<Row['metric'], number[]>();
  const current = history[0];
  for (const [index, run] of history.entries()) {
    const raw = data[index]!.samples;
    if (raw && cohort(current!, run)) {
      const samples = report.shape.samples.parse(JSON.parse(raw));
      for (const sample of samples) {
        if (
          sample.failure ||
          sample.scenario !== filter.scenario ||
          sample.phase !== filter.phase ||
          sample.profile !== filter.profile
        )
          continue;
        for (const [name, value] of Object.entries(sample.values)) {
          const metric = name as Row['metric'];
          values.set(metric, [...(values.get(metric) ?? []), value]);
        }
      }
    }
    if (scoring && !stale && (filter.profile === 'desktop' || filter.profile === 'mobile'))
      run.score = data[index]![filter.profile];
    run.rows = run.rows.filter(
      (r) =>
        (!filter.scenario || filter.scenario === r.scenario) &&
        (!filter.profile || filter.profile === r.profile) &&
        (!filter.phase || filter.phase === r.phase)
    );
  }
  const findings = observations(history);
  if (!includeSamples)
    for (const run of history.slice(1)) run.rows = run.rows.filter((r) => r.metric === 'ready');
  return {
    history,
    cohortChanged: history.some((d) => !cohort(current!, d)),
    distribution: [...values].flatMap(([metric, list]) =>
      list.length < 40
        ? []
        : [
            {
              metric,
              unit: units[metric],
              median: median(list)!,
              p95: list[Math.ceil(0.95 * list.length) - 1]!,
              count: list.length
            }
          ]
    ),
    lastSuccess,
    lastScheduled,
    stale,
    enabled,
    dispatch,
    observations: findings
  };
};
export const dispatchSuite = async (db: Database, token: string, now = Date.now()) => {
  const started = await db
    .insert(jobs)
    .values({ id: 1, state: 'queued', started: now })
    .onConflictDoUpdate({
      target: jobs.id,
      set: { state: 'queued', started: now },
      setWhere: lt(jobs.started, now - 1800000)
    })
    .returning();
  if (!started.length) return false;
  const response = await fetch(
    'https://api.github.com/repos/maestor/finnish-national-parks-api/actions/workflows/performance.yml/dispatches',
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs: { ticket: String(now) } }),
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    }
  ).catch(() => null);
  if (!response?.ok) {
    await db.update(jobs).set({ state: 'failed' });
    throw Error('Dispatch failed');
  }
  return true;
};
