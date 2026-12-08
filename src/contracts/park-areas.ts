import { z } from '@hono/zod-openapi';

export const areaReferenceSchema = z.object({
  id: z.number().int().positive(),
  name: z.string(),
  slug: z.string()
});

export const visitAreaReferenceSchema = areaReferenceSchema.extend({
  isRestStop: z.boolean().optional()
});
export const reviewAreaReferenceSchema = visitAreaReferenceSchema;

export const linkedParkAreaSchema = areaReferenceSchema.extend({
  isRestStop: z.boolean(),
  active: z.boolean(),
  removed: z.boolean()
});

export const parkAreaBlockReasonSchema = z.enum([
  'same_park',
  'main_park_is_subarea',
  'already_linked',
  'has_subareas',
  'has_visits'
]);

export const parkAreaCandidateSchema = linkedParkAreaSchema.extend({
  blockedBy: parkAreaBlockReasonSchema.nullable()
});

export const parkAreaConflictSchema = z.object({
  error: z.string(),
  code: z.enum(['AREA_HAS_VISITS', 'AREA_ASSIGNED_TO_VISITS']),
  visits: z.array(z.object({ id: z.number().int(), parkSlug: z.string(), visitedOn: z.string() }))
});
