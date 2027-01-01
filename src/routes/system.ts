import { createRoute, z } from '@hono/zod-openapi';
import { errorSchema } from '../contracts/common.js';
import { filters, id, overview, report, snapshot } from '../contracts/system.js';

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  content: { 'application/json': { schema } },
  description
});
const base = { security: [{ bearerAuth: [], sessionAuth: [] }], tags: ['System'] };
const errors = {
  400: json(errorSchema, 'Invalid request'),
  401: json(errorSchema, 'Unauthorized'),
  403: json(errorSchema, 'Forbidden'),
  503: json(errorSchema, 'Unavailable')
};
export const performanceRoute = createRoute({
  ...base,
  method: 'get',
  path: '/api/admin/performance',
  request: { query: filters },
  responses: { 200: json(overview, 'Bounded synthetic history'), ...errors }
});
export const runRoute = createRoute({
  ...base,
  method: 'get',
  path: '/api/admin/performance/runs/{id}',
  request: { params: z.object({ id }) },
  responses: {
    200: json(report, 'Synthetic run'),
    404: json(errorSchema, 'Run unavailable'),
    ...errors
  }
});
export const dispatchRoute = createRoute({
  ...base,
  method: 'post',
  path: '/api/admin/performance',
  responses: {
    202: json(z.object({ queued: z.literal(true) }), 'Accepted'),
    409: json(errorSchema, 'Busy'),
    ...errors
  }
});
export const architectureRoute = createRoute({
  ...base,
  method: 'get',
  path: '/api/admin/architecture',
  responses: { 200: json(snapshot, 'API inventory'), ...errors }
});
