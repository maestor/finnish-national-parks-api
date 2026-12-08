import { createRoute, z } from '@hono/zod-openapi';
import { errorSchema } from '../contracts/common.js';
import {
  linkedParkAreaSchema,
  parkAreaCandidateSchema,
  parkAreaConflictSchema
} from '../contracts/park-areas.js';
import { trailAreaValidationFailureSchema } from '../contracts/trail-areas.js';

const params = z.object({ slug: z.string() });
const linkParams = params.extend({ areaId: z.coerce.number().int().positive() });
const common = { tags: ['Parks'], security: [{ bearerAuth: [], sessionAuth: [] }] };
const errors = {
  400: {
    description: 'Invalid request parameters',
    content: { 'application/json': { schema: trailAreaValidationFailureSchema } }
  },
  401: {
    description: 'Admin session required',
    content: { 'application/json': { schema: errorSchema } }
  },
  404: {
    description: 'Park or area not found',
    content: { 'application/json': { schema: errorSchema } }
  },
  422: {
    description: 'Invalid park or area',
    content: { 'application/json': { schema: errorSchema } }
  },
  503: {
    description: 'Authentication unavailable',
    content: { 'application/json': { schema: errorSchema } }
  }
};

export const listParkAreasRoute = createRoute({
  ...common,
  method: 'get',
  path: '/api/admin/parks/{slug}/subareas',
  request: { params },
  responses: {
    200: {
      description: 'Areas linked to a main park',
      content: {
        'application/json': { schema: z.object({ areas: z.array(linkedParkAreaSchema) }) }
      }
    },
    ...errors
  }
});

export const listParkAreaCandidatesRoute = createRoute({
  ...common,
  method: 'get',
  path: '/api/admin/parks/{slug}/subarea-candidates',
  request: {
    params,
    query: z.object({
      q: z.string().trim().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(25),
      offset: z.coerce.number().int().nonnegative().default(0)
    })
  },
  responses: {
    200: {
      description: 'Active catalog areas and eligibility for linkage',
      content: {
        'application/json': {
          schema: z.object({
            areas: z.array(parkAreaCandidateSchema),
            nextOffset: z.number().int().nullable()
          })
        }
      }
    },
    ...errors
  }
});

const mutation = {
  ...common,
  path: '/api/admin/parks/{slug}/subareas/{areaId}' as const,
  request: { params: linkParams },
  responses: {
    200: {
      description: 'Linked or unlinked area',
      content: { 'application/json': { schema: linkedParkAreaSchema } }
    },
    409: {
      description: 'Draft or published visits block the membership change',
      content: { 'application/json': { schema: parkAreaConflictSchema } }
    },
    ...errors
  }
};

export const addParkAreaRoute = createRoute({ ...mutation, method: 'put' });
export const removeParkAreaRoute = createRoute({ ...mutation, method: 'delete' });
export const updateParkAreaRestStopRoute = createRoute({
  ...common,
  method: 'patch',
  path: '/api/admin/parks/{slug}/subareas/{areaId}',
  request: {
    params: linkParams,
    body: { content: { 'application/json': { schema: z.object({ isRestStop: z.boolean() }) } } }
  },
  responses: {
    200: {
      description: 'Updated linked-area designation',
      content: { 'application/json': { schema: linkedParkAreaSchema } }
    },
    ...errors
  }
});
