import { z } from '@hono/zod-openapi';

import { reviewAreaReferenceSchema } from './park-areas.js';
import { additionalVisitLocationsSchema, visitDateSchema, visitTrailSchema } from './parks.js';

const yearReviewSeasonSchema = z.enum(['autumn', 'spring', 'summer', 'winter']);

const yearReviewVisitsBySeasonSchema = z.object({
  autumn: z.number().int().nonnegative(),
  spring: z.number().int().nonnegative(),
  summer: z.number().int().nonnegative(),
  winter: z.number().int().nonnegative()
});

const yearReviewTripReferenceSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  slug: z.string()
});

const yearReviewVisitReferenceSchema = z.object({
  id: z.number().int(),
  imageCount: z.number().int().nonnegative(),
  park: z.object({
    name: z.string(),
    slug: z.string()
  }),
  route: z.string().nullable(),
  trip: yearReviewTripReferenceSchema.nullable(),
  ...additionalVisitLocationsSchema.shape,
  areas: z.array(reviewAreaReferenceSchema).optional(),
  trails: z.array(visitTrailSchema).optional(),
  visitedOn: visitDateSchema
});

const yearReviewStoryImageSchema = z.object({
  alt: z.string().nullable(),
  fullHeight: z.number().int().positive().nullable(),
  fullUrl: z.string().url(),
  fullWidth: z.number().int().positive().nullable(),
  thumbHeight: z.number().int().positive().nullable(),
  thumbUrl: z.string().url(),
  thumbWidth: z.number().int().positive().nullable()
});

const yearReviewMostVisitedParkSchema = z.object({
  name: z.string(),
  slug: z.string(),
  visitCount: z.number().int().positive()
});

const yearReviewSummarySchema = z.object({
  activeMonthCount: z.number().int().nonnegative(),
  distinctParkCount: z.number().int().nonnegative(),
  imageCount: z.number().int().nonnegative(),
  newParkCount: z.number().int().nonnegative(),
  revisitedParkCount: z.number().int().nonnegative(),
  tripCount: z.number().int().nonnegative().optional(),
  visitCount: z.number().int().nonnegative(),
  visitsBySeason: yearReviewVisitsBySeasonSchema
});

const yearReviewIntroCardSchema = z.object({
  kind: z.literal('intro'),
  primaryStat: z.object({
    key: z.literal('visitCount'),
    value: z.number().int().nonnegative()
  }),
  year: z.number().int()
});

const yearReviewMilestoneCardSchema = z.object({
  featuredImage: yearReviewStoryImageSchema.nullable(),
  kind: z.literal('milestone'),
  milestone: z.enum(['first-visit', 'last-visit']),
  visit: yearReviewVisitReferenceSchema
});

const yearReviewPhotoHighlightCardSchema = z.object({
  featuredImage: yearReviewStoryImageSchema.nullable(),
  kind: z.literal('photo-highlight'),
  totalImageCount: z.number().int().nonnegative(),
  visit: yearReviewVisitReferenceSchema.nullable()
});

const yearReviewProfileCardSchema = z.object({
  busiestMonth: z.number().int().min(1).max(12).nullable(),
  busiestWeekday: z.number().int().min(0).max(6).nullable(),
  kind: z.literal('profile'),
  mostVisitedPark: yearReviewMostVisitedParkSchema.nullable(),
  topRoute: z.string().nullable(),
  topTypeLabel: z.string().nullable()
});

const yearReviewTripHighlightCardSchema = z.object({
  featuredImage: yearReviewStoryImageSchema.nullable(),
  kind: z.literal('trip-highlight'),
  trip: z.object({
    dateRange: z
      .object({
        end: visitDateSchema,
        start: visitDateSchema
      })
      .nullable(),
    id: z.number().int(),
    imageCount: z.number().int().nonnegative(),
    name: z.string(),
    slug: z.string(),
    visitCount: z.number().int().nonnegative()
  })
});

const yearReviewNewParkMomentSchema = z.object({
  featuredImage: yearReviewStoryImageSchema.nullable(),
  park: z.object({
    name: z.string(),
    slug: z.string()
  }),
  ...additionalVisitLocationsSchema.shape,
  areas: z.array(reviewAreaReferenceSchema).optional(),
  trails: z.array(visitTrailSchema).optional(),
  visitedOn: visitDateSchema
});

const yearReviewNewParksCardSchema = z.object({
  kind: z.literal('new-parks'),
  parks: z.array(yearReviewNewParkMomentSchema)
});

const yearReviewSeasonalCardSchema = z.object({
  kind: z.literal('seasonal'),
  strongestSeason: yearReviewSeasonSchema.nullable(),
  visitsBySeason: yearReviewVisitsBySeasonSchema
});

const yearReviewSummaryCardSchema = z.object({
  highlights: z.array(z.string()),
  kind: z.literal('summary')
});

export const yearReviewCardSchema = z.discriminatedUnion('kind', [
  yearReviewIntroCardSchema,
  yearReviewMilestoneCardSchema,
  yearReviewPhotoHighlightCardSchema,
  yearReviewProfileCardSchema,
  yearReviewTripHighlightCardSchema,
  yearReviewNewParksCardSchema,
  yearReviewSeasonalCardSchema,
  yearReviewSummaryCardSchema
]);

export const yearReviewStorySchema = z.object({
  visitMap: z.object({
    destinations: z.array(
      z.object({
        name: z.string(),
        point: z.object({ lat: z.number(), lon: z.number() }).nullable()
      })
    ),
    events: z.array(
      z.object({
        destination: z.number().int().nonnegative(),
        month: z.number().int().min(1).max(12),
        day: z.number().int().min(1).max(31)
      })
    )
  }),
  cards: z.array(yearReviewCardSchema),
  summary: yearReviewSummarySchema,
  year: z.number().int()
});

export const yearReviewPreviewSchema = z.object({
  generatedAt: z.string().datetime(),
  publishInfo: z.object({
    publicUrl: z.string().url().nullable(),
    publishedAt: z.string().datetime().nullable(),
    publishedShareId: z.string().uuid().nullable(),
    sharePath: z.string().nullable()
  }),
  status: z.enum(['draft', 'published']),
  story: yearReviewStorySchema,
  year: z.number().int()
});

export const yearReviewPublishResponseSchema = z.object({
  publicUrl: z.string().url(),
  publishedAt: z.string().datetime(),
  shareId: z.string().uuid(),
  sharePath: z.string()
});

export const yearReviewShareResponseSchema = z.object({
  publishedAt: z.string().datetime(),
  shareId: z.string().uuid(),
  story: yearReviewStorySchema,
  year: z.number().int()
});
