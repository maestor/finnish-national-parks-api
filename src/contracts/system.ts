import { z } from '@hono/zod-openapi';
export const id = z.string().regex(/^[1-9]\d{0,18}$/);
const revision = z
  .string()
  .regex(/^[a-f0-9]{7,40}$/)
  .nullable();
const scenario = z.enum([
  'home',
  'map',
  'visits',
  'park',
  'parkVisits',
  'archive',
  'trip',
  'planner',
  'cache',
  'build'
]);
const profile = z.enum(['desktop', 'mobile', 'http', 'fixture']);
const phase = z.enum(['first', 'repeat', 'probe', 'isolated']);
export const units = {
  ready: 'ms',
  ttfb: 'ms',
  lcp: 'ms',
  cls: 'ratio',
  longTasks: 'count',
  action: 'ms',
  requests: 'count',
  thirdParty: 'count',
  bytes: 'B',
  scripts: 'B',
  images: 'B',
  unknown: 'count',
  status: 'class',
  items: 'count',
  queries: 'count',
  db: 'ms',
  handler: 'ms',
  reads: 'count',
  passed: 'count',
  gallery: 'ms',
  styles: 'B',
  documents: 'B',
  other: 'B',
  upstream: 'ms'
} as const;
const metric = z.enum(Object.keys(units) as [keyof typeof units, ...(keyof typeof units)[]]);
const count = z.number().int().min(0).max(1e9);
const value = z.number().min(0).max(1e9);
const point = z.strictObject({ scenario, profile, phase });
const sample = point.extend({
  repetition: z.number().int().min(1).max(3),
  failure: z
    .enum(['timeout', 'signal', 'transport', 'withdrawn', 'limit', 'throttled', 'http', 'aborted'])
    .nullable(),
  values: z.partialRecord(metric, value)
});
export const header = z.strictObject({
  version: z.literal(1),
  id,
  at: z.iso.datetime({ precision: 3 }),
  source: z.enum(['scheduled', 'manual', 'fixture']),
  environment: z.enum(['production', 'isolated']),
  runner: z.enum(['ubuntu', 'local']),
  browser: z
    .string()
    .regex(/^[1-9]\d{2,3}\.\d{1,2}\.[1-9]\d{3,5}\.\d{1,6}$/)
    .nullable(),
  bucket: z.enum(['small', 'medium', 'large', 'unknown']),
  uiRevision: revision,
  apiRevision: revision,
  durationMs: count.max(900000),
  status: z.enum(['completed', 'partial', 'failed']),
  budget: z.literal(1)
});
export const report = header.extend({ samples: z.array(sample).max(128) });
const row = point.extend({
  metric,
  unit: z.enum(['ms', 'B', 'count', 'class', 'ratio']),
  median: value.nullable(),
  count,
  failures: count,
  target: value.nullable(),
  limit: value.nullable()
});
export const daily = header.extend({ rows: z.array(row), score: value.max(100).nullable() });
export const filters = z.strictObject({
  days: z.enum(['7', '30', '90', '365']).optional(),
  profile: profile.optional(),
  scenario: scenario.optional(),
  phase: phase.optional(),
  source: header.shape.source.optional()
});
export const dispatchState = z.enum(['queued', 'running', 'completed', 'expired', 'failed']);
export const overview = z.object({
  history: z.array(daily),
  distribution: z.array(
    z.object({
      metric,
      unit: z.enum(['ms', 'B', 'count', 'class', 'ratio']),
      count,
      p95: value,
      median: value
    })
  ),
  cohortChanged: z.boolean(),
  lastSuccess: header.nullable(),
  lastScheduled: header.nullable(),
  stale: z.boolean(),
  dispatch: dispatchState.nullable(),
  enabled: z.boolean(),
  observations: z.array(
    row.extend({
      previous: value.nullable(),
      level: z.enum(['failure', 'watch', 'regression', 'budget'])
    })
  )
});
const key = z.string().regex(/^[a-z][A-Za-z0-9.-]{0,48}$/);
export const snapshot = z.strictObject({
  version: z.literal(1),
  owner: z.literal('api'),
  revision,
  generated: z.iso.datetime(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  nodes: z.array(
    z.strictObject({
      id: key,
      kind: key,
      technology: z.string().regex(/^[a-zA-Z][A-Za-z0-9.-]{0,48}$/),
      version: z
        .string()
        .regex(/^\d+\.\d+\.\d+$/)
        .nullable()
    })
  ),
  edges: z.array(z.strictObject({ id: key, from: key, to: key, mode: key })),
  decisions: z.array(
    z.strictObject({
      id: key,
      status: z.enum(['active', 'retired', 'superseded']),
      revision: count,
      reviewed: z.iso.date().nullable(),
      date: z.iso.date().nullable(),
      successor: key.nullable(),
      nodes: z.array(key),
      evidence: z.array(key)
    })
  ),
  operations: z.array(z.string().regex(/^(GET|POST|DELETE|PUT|PATCH) \/[a-zA-Z0-9/{}_-]+$/)),
  tables: z.array(z.string().regex(/^[a-z_0-9]+$/)),
  workflows: z.array(key)
});
export type Report = z.infer<typeof report>;
export type Daily = z.infer<typeof daily>;
