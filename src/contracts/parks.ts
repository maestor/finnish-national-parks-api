import { z } from '@hono/zod-openapi';

import { supportedParkCategorySlugs, supportedParkTypeSlugs } from '../parks/park-types.js';
import { areaReferenceSchema, visitAreaReferenceSchema } from './park-areas.js';
import { trailLinkedAreaSchema } from './trail-areas.js';

export const parkTypeSchema = z.object({
  code: z.number().int(),
  id: z.number().int(),
  name: z.string(),
  slug: z.enum(supportedParkTypeSlugs)
});

export const parkCategorySchema = z.object({
  name: z.string(),
  slug: z.enum(supportedParkCategorySlugs)
});

export const pointSchema = z.object({
  lat: z.number(),
  lon: z.number()
});

export const labeledPointSchema = z.object({
  coordinate: pointSchema,
  displayName: z.string(),
  label: z.string()
});

export const labeledPointInputSchema = z.object({
  coordinate: pointSchema,
  label: z.string().trim().min(1).max(255)
});

export const visitDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const geoJsonCoordinateSchema = z.tuple([z.number(), z.number()]).rest(z.number());

export const boundingBoxSchema = z.object({
  maxLat: z.number(),
  maxLon: z.number(),
  minLat: z.number(),
  minLon: z.number()
});

export const parkLogoSchema = z.object({
  key: z.string(),
  updatedAt: z.string().datetime(),
  url: z.string().url()
});

export const parkMapSchema = z.object({
  key: z.string(),
  updatedAt: z.string().datetime(),
  url: z.string().url()
});

export const geoJsonPolygonSchema = z.object({
  coordinates: z.array(z.array(geoJsonCoordinateSchema)),
  type: z.literal('Polygon')
});

export const geoJsonLineStringSchema = z.object({
  coordinates: z.array(geoJsonCoordinateSchema),
  type: z.literal('LineString')
});

export const geoJsonFeatureCollectionSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.union([geoJsonPolygonSchema, geoJsonLineStringSchema]),
      type: z.literal('Feature')
    })
  ),
  type: z.literal('FeatureCollection')
});

export const parkListItemSchema = z.object({
  address: z.string(),
  areaKm2: z.number().nullable(),
  lengthKm: z.number().nullable(),
  boundingBox: boundingBoxSchema,
  category: parkCategorySchema,
  displayTypeName: z.string().nullable().optional(),
  establishmentYear: z.number().int().nullable(),
  hasMagnet: z.boolean(),
  locationLabel: z.string(),
  logo: parkLogoSchema.nullable(),
  parkUrl: z.string().nullable(),
  map: parkMapSchema.nullable(),
  markerPoint: pointSchema,
  name: z.string(),
  postalCode: z.string().nullable(),
  postalOffice: z.string().nullable(),
  slug: z.string(),
  type: parkTypeSchema
});

export const parkSearchItemSchema = z.object({
  address: z.string(),
  displayTypeName: z.string().nullable().optional(),
  locationLabel: z.string(),
  name: z.string(),
  postalCode: z.string().nullable(),
  postalOffice: z.string().nullable(),
  slug: z.string(),
  type: parkTypeSchema
});

export const adminParkVisibilityItemSchema = parkSearchItemSchema.extend({
  boundingBox: boundingBoxSchema,
  markerPoint: pointSchema
});

export const visitImageSchema = z.object({
  id: z.number().int(),
  fullUrl: z.string().url(),
  thumbUrl: z.string().url(),
  fullWidth: z.number().int().nullable(),
  fullHeight: z.number().int().nullable(),
  thumbWidth: z.number().int().nullable(),
  thumbHeight: z.number().int().nullable(),
  originalName: z.string().nullable(),
  displayOrder: z.number().int(),
  createdAt: z.string()
});

export const tripImageReferenceSchema = z.object({
  imageId: z.number().int().positive(),
  source: z.enum(['visit-image', 'trip-stop-image'])
});

export const tripImageCandidateSchema = z.object({
  image: visitImageSchema,
  isPubliclyVisible: z.boolean(),
  reference: tripImageReferenceSchema,
  sourceId: z.number().int().positive(),
  sourceLabel: z.string(),
  visitedOn: visitDateSchema
});

export const tripFeaturedImageResponseSchema = z.object({
  featuredImage: tripImageCandidateSchema.nullable()
});

export const tripImageCandidatesResponseSchema = z.object({
  images: z.array(tripImageCandidateSchema),
  nextOffset: z.number().int().nonnegative().nullable(),
  total: z.number().int().nonnegative()
});

export const updateTripFeaturedImageRequestSchema = z.object({
  featuredImage: tripImageReferenceSchema.nullable()
});

export const parkDetailSchema = parkListItemSchema.extend({
  mainPark: areaReferenceSchema.optional().describe('Parent of a linked area in an admin response'),
  description: z.string().nullable(),
  featuredImage: visitImageSchema.nullable(),
  boundaryGeoJson: geoJsonFeatureCollectionSchema.optional(),
  linkedAreas: z
    .array(
      areaReferenceSchema.extend({
        isRestStop: z.boolean().optional(),
        address: parkListItemSchema.shape.address.optional(),
        areaKm2: parkListItemSchema.shape.areaKm2.optional(),
        parkUrl: parkListItemSchema.shape.parkUrl.optional(),
        boundaryGeoJson: geoJsonFeatureCollectionSchema
      })
    )
    .optional(),
  linkedTrails: z
    .array(
      z.object({
        name: z.string(),
        slug: z.string(),
        address: z.string().nullable(),
        lengthKm: z.number().nullable(),
        parkUrl: parkListItemSchema.shape.parkUrl.optional(),
        source: z
          .union([
            z.object({
              type: z.literal('openstreetmap'),
              relationId: z.number().int().positive(),
              attribution: z.string(),
              licenseUrl: z.string().url(),
              sourceUrl: z.string().url(),
              relations: z
                .array(
                  z.object({
                    relationId: z.number().int().positive(),
                    sourceUrl: z.string().url()
                  })
                )
                .optional()
            }),
            z.object({
              type: z.literal('openstreetmap-curated'),
              attribution: z.string(),
              licenseUrl: z.string().url(),
              sourceUrls: z.array(z.string().url()).min(1)
            })
          ])
          .optional(),
        boundaryGeoJson: geoJsonFeatureCollectionSchema
      })
    )
    .optional(),
  catalogStatus: z.enum(['active', 'inactive']),
  lipasId: z.number().int(),
  municipalityCode: z.number().int().nullable(),
  sourceEventDate: z.string().datetime().nullable(),
  updatedAt: z.string()
});

export const parkImageReferenceSchema = tripImageReferenceSchema.extend({
  source: z.literal('visit-image')
});
export const parkImageCandidateSchema = tripImageCandidateSchema.extend({
  reference: parkImageReferenceSchema
});
export const parkFeaturedImageResponseSchema = z.object({
  featuredImage: parkImageCandidateSchema.nullable()
});
export const parkFeaturedImageSettingsSchema = parkFeaturedImageResponseSchema.extend({
  hasImages: z.boolean()
});
export const parkImageCandidatesResponseSchema = z.object({
  images: z.array(parkImageCandidateSchema),
  nextOffset: z.number().int().nonnegative().nullable()
});
export const updateParkFeaturedImageRequestSchema = z.object({
  featuredImage: parkImageReferenceSchema.nullable()
});

export const visitTripSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  slug: z.string()
});

export const tripDateRangeSchema = z.object({
  end: visitDateSchema,
  start: visitDateSchema
});

export const tripSchema = z.object({
  createdAt: z.string().datetime(),
  dateRange: tripDateRangeSchema.nullable(),
  description: z.string().nullable(),
  id: z.number().int(),
  name: z.string(),
  slug: z.string(),
  status: z.enum(['draft', 'published']).optional(),
  startingPoint: labeledPointSchema.nullable(),
  updatedAt: z.string().datetime(),
  visitCount: z.number().int()
});

export const publicationStatusSchema = z.enum(['draft', 'published']);
export const adminTripSchema = tripSchema.extend({ status: publicationStatusSchema });

export const tripStopSchema = z.object({
  createdAt: z.string().datetime(),
  displayName: z.string().nullable(),
  id: z.number().int(),
  images: z.array(visitImageSchema),
  location: labeledPointSchema,
  note: z.string().nullable(),
  tripStopOrder: z.number().int().positive(),
  updatedAt: z.string().datetime(),
  visitedOn: visitDateSchema
});

export const tripRouteWaypointSchema = z.object({
  createdAt: z.string().datetime(),
  id: z.number().int(),
  location: labeledPointSchema,
  tripId: z.number().int(),
  tripStopOrder: z.number().int().positive(),
  updatedAt: z.string().datetime()
});

export const publicTripStopSchema = tripStopSchema.omit({ images: true }).extend({
  imageCount: z.number().int().nonnegative()
});

export const directVisitImageUploadRequestSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  fileSizeBytes: z.number().int().positive(),
  originalName: z.string().trim().min(1).max(255)
});

export const directVisitImageUploadPlanSchema = z.object({
  expiresAt: z.string().datetime(),
  headers: z.object({
    'content-type': z.string()
  }),
  key: z.string(),
  method: z.literal('PUT'),
  uploadUrl: z.string().url()
});

export const completeDirectVisitImageUploadRequestSchema = z.object({
  fullHeight: z.number().int().positive().nullable().optional(),
  fullWidth: z.number().int().positive().nullable().optional(),
  key: z.string().min(1),
  originalName: z.string().trim().min(1).max(255).nullable().optional()
});

export const completeDirectVisitImageUploadResponseSchema = z.object({
  image: visitImageSchema
});

export const visitTrailSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  slug: z.string()
});

export const additionalVisitLocationsSchema = z.object({
  additionalAreas: z.array(z.string()).optional(),
  additionalTrails: z.array(z.string()).optional()
});

const additionalVisitLocationInputSchema = z.array(z.string().trim().min(1).max(80)).max(50);

export const visitSchema = z.object({
  ...additionalVisitLocationsSchema.shape,
  areas: z.array(visitAreaReferenceSchema).optional(),
  author: z.string().nullable(),
  createdAt: z.string(),
  excludeFromRoute: z.boolean(),
  id: z.number().int(),
  images: z.array(visitImageSchema),
  location: pointSchema.nullable(),
  note: z.string().nullable(),
  route: z.string().nullable().openapi({ deprecated: true }),
  trails: z.array(visitTrailSchema).optional(),
  status: z.enum(['draft', 'published']).optional(),
  trip: visitTripSchema.nullable(),
  tripStopOrder: z.number().int().positive().nullable(),
  updatedAt: z.string(),
  visitedOn: visitDateSchema
});

export const adminVisitTripSchema = visitTripSchema.extend({ status: publicationStatusSchema });
export const adminVisitSchema = visitSchema.extend({
  status: publicationStatusSchema,
  trip: adminVisitTripSchema.nullable()
});

export const visitedSummarySchema = z.object({
  lastVisitedOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  visitCount: z.number().int(),
  visited: z.boolean()
});

export const parkVisitsResponseSchema = z.object({
  visitedSummary: visitedSummarySchema,
  visits: z.array(visitSchema)
});

export const visitParkSchema = z.object({
  name: z.string(),
  slug: z.string()
});

export const tripItineraryVisitSchema = z.object({
  ...additionalVisitLocationsSchema.shape,
  areas: z.array(visitAreaReferenceSchema).optional(),
  author: z.string().nullable(),
  createdAt: z.string().datetime(),
  excludeFromRoute: z.boolean(),
  id: z.number().int(),
  location: pointSchema.nullable(),
  note: z.string().nullable(),
  park: visitParkSchema,
  trails: z.array(visitTrailSchema).optional(),
  route: z.string().nullable().openapi({ deprecated: true }),
  updatedAt: z.string().datetime(),
  visitedOn: visitDateSchema
});

export const tripItineraryVisitEntrySchema = z.object({
  kind: z.literal('visit'),
  tripStopOrder: z.number().int().positive(),
  visit: tripItineraryVisitSchema
});

export const tripItineraryStopEntrySchema = z.object({
  kind: z.literal('stop'),
  tripStopOrder: z.number().int().positive(),
  stop: tripStopSchema
});

export const tripItineraryRouteWaypointEntrySchema = z.object({
  kind: z.literal('route-waypoint'),
  routeWaypoint: tripRouteWaypointSchema,
  tripStopOrder: z.number().int().positive()
});

export const tripItineraryEntrySchema = z.union([
  tripItineraryVisitEntrySchema,
  tripItineraryStopEntrySchema,
  tripItineraryRouteWaypointEntrySchema
]);

export const tripDetailSchema = tripSchema.extend({
  itinerary: z.array(tripItineraryEntrySchema)
});

export const adminTripDetailSchema = adminTripSchema.extend({
  itinerary: z.array(tripItineraryEntrySchema)
});

export const publicTripVisitParkSchema = visitParkSchema.extend({
  markerPoint: pointSchema,
  typeLabel: z.string()
});

export const publicTripItineraryVisitSchema = tripItineraryVisitSchema.extend({
  imageCount: z.number().int(),
  park: publicTripVisitParkSchema
});

export const publicTripItineraryVisitEntrySchema = z.object({
  kind: z.literal('visit'),
  tripStopOrder: z.number().int().positive(),
  visit: publicTripItineraryVisitSchema
});

export const publicTripRouteSchema = z.object({
  distanceMeters: z.number().nonnegative(),
  durationSeconds: z.number().nonnegative(),
  geometry: geoJsonLineStringSchema,
  returnsToStart: z.boolean(),
  waypointCount: z.number().int().positive()
});

export const publicTripRouteErrorCodeSchema = z.enum([
  'provider_unavailable',
  'route_not_found',
  'trip_planner_budget_exceeded',
  'trip_planner_budget_unavailable',
  'trip_planner_not_configured'
]);

export const publicTripRouteFailureSchema = z.object({
  destination: labeledPointSchema,
  origin: labeledPointSchema,
  waypointIndex: z.number().int().positive()
});

export const publicTripRouteErrorSchema = z.object({
  error: z.string(),
  errorCode: publicTripRouteErrorCodeSchema,
  routeFailure: publicTripRouteFailureSchema.optional()
});

export const publicTripRouteStateSchema = z.object({
  available: z.boolean(),
  data: publicTripRouteSchema.nullable(),
  error: publicTripRouteErrorSchema.nullable(),
  success: z.boolean()
});

export const publicTripItineraryEntrySchema = z.union([
  publicTripItineraryVisitEntrySchema,
  z.object({
    kind: z.literal('stop'),
    tripStopOrder: z.number().int().positive(),
    stop: publicTripStopSchema
  })
]);

export const publicTripDetailSchema = tripSchema.extend({
  featuredImage: visitImageSchema.nullable(),
  imageCount: z.number().int(),
  itinerary: z.array(publicTripItineraryEntrySchema),
  route: publicTripRouteStateSchema,
  stopCount: z.number().int()
});

export const publicTripVisitImagesResponseSchema = z.object({
  images: z.array(visitImageSchema),
  nextOffset: z.number().int().nonnegative().nullable()
});

export const publicTripRouteResponseSchema = publicTripRouteStateSchema;

export const visitWithParkSchema = visitSchema.extend({
  park: visitParkSchema
});

export const publicVisitVersionSchema = z.object({
  updatedAt: z.string().datetime().nullable(),
  version: z.number().int().nonnegative()
});

export const tripArchiveFeaturedImageSchema = z.object({
  height: z.number().int().positive().nullable(),
  url: z.string().url(),
  width: z.number().int().positive().nullable()
});

export const tripPreviewSchema = z.object({
  dateRange: tripDateRangeSchema.nullable(),
  descriptionExcerpt: z.string().nullable(),
  featuredImage: tripArchiveFeaturedImageSchema.nullable(),
  id: z.number().int(),
  name: z.string(),
  slug: z.string(),
  stopCount: z.number().int().nonnegative(),
  visitCount: z.number().int().nonnegative()
});

export const tripArchiveItemSchema = tripPreviewSchema.extend({
  createdAt: z.string().datetime()
});

export const publicTypeProgressSchema = z.object({
  totalParks: z.number().int(),
  type: z.object({ name: z.string(), slug: parkTypeSchema.shape.slug }),
  visible: z.boolean(),
  visitedParks: z.number().int()
});

export const publicCategoryProgressSchema = z.object({
  category: parkCategorySchema,
  totalParks: z.number().int(),
  visitedParks: z.number().int()
});

export const standaloneVisitPreviewSchema = z.object({
  ...additionalVisitLocationsSchema.shape,
  areas: z.array(visitAreaReferenceSchema).optional(),
  id: z.number().int(),
  park: visitParkSchema,
  visitedOn: visitDateSchema,
  route: z.string().nullable().openapi({ deprecated: true }),
  imageCount: z.number().int().nonnegative(),
  trails: z.array(visitTrailSchema).optional(),
  descriptionExcerpt: z.string().nullable(),
  featuredImage: tripArchiveFeaturedImageSchema.nullable()
});

export const homeFeaturedVisitSelectionSchema = z.object({
  visitId: z.number().int().positive().nullable()
});

export const adminHomeFeaturedVisitResponseSchema = homeFeaturedVisitSelectionSchema.extend({
  candidates: z.array(standaloneVisitPreviewSchema.pick({ id: true, park: true, visitedOn: true }))
});

export const homeFeaturedParkSelectionSchema = z.object({
  parkSlug: z.string().min(1).nullable()
});

export const adminHomeFeaturedParkResponseSchema = homeFeaturedParkSelectionSchema.extend({
  candidates: z.array(
    z.object({ name: z.string(), slug: z.string(), visitCount: z.number().int().min(2) })
  )
});

export const homeParkPreviewSchema = parkListItemSchema
  .pick({
    areaKm2: true,
    lengthKm: true,
    establishmentYear: true,
    displayTypeName: true,
    name: true,
    slug: true,
    type: true
  })
  .extend({
    visitCount: z.number().int().min(2),
    descriptionExcerpt: z.string().nullable(),
    featuredImage: tripArchiveFeaturedImageSchema.nullable()
  });

export const seasonalVisitCountsSchema = z.object({
  autumn: z.number().int(),
  spring: z.number().int(),
  summer: z.number().int(),
  winter: z.number().int()
});

export const publicHomeSummaryResponseSchema = publicVisitVersionSchema.extend({
  latestTrip: tripPreviewSchema.nullable(),
  latestStandaloneVisit: standaloneVisitPreviewSchema.nullable(),
  featuredVisit: standaloneVisitPreviewSchema.nullable(),
  featuredPark: homeParkPreviewSchema.nullable(),
  magnetProgress: z.object({
    visitedParks: z.number().int().nonnegative(),
    totalParks: z.number().int().nonnegative()
  }),
  progressByCategory: z.array(publicCategoryProgressSchema),
  progressByType: z.array(publicTypeProgressSchema),
  seasonalVisitCounts: seasonalVisitCountsSchema,
  totalVisits: z.number().int(),
  uniqueVisitedParks: z.number().int()
});

export const publicMapParkSchema = parkListItemSchema.extend({
  lastVisitId: z.number().int().positive().nullable().optional(),
  visitedSummary: visitedSummarySchema
});

export const publicMapSummaryResponseSchema = publicVisitVersionSchema.extend({
  parks: z.array(publicMapParkSchema)
});

export const visitTimelineParkSchema = visitParkSchema.extend({
  typeLabel: z.string()
});

export const visitTimelineEntrySchema = z.object({
  ...additionalVisitLocationsSchema.shape,
  areas: z.array(visitAreaReferenceSchema).optional(),
  featuredImage: z
    .object({ url: z.string().url(), fullUrl: z.string().url().optional() })
    .nullable(),
  createdAt: z.string().datetime(),
  id: z.number().int(),
  imageCount: z.number().int(),
  park: visitTimelineParkSchema,
  route: z.string().nullable().openapi({ deprecated: true }),
  trails: z.array(visitTrailSchema).optional(),
  trip: visitTripSchema.nullable(),
  tripStopOrder: z.number().int().positive().nullable(),
  visitedOn: visitDateSchema
});

export const visitTimelineResponseSchema = z.object({
  visits: z.array(visitTimelineEntrySchema)
});

export const tripListResponseSchema = z.object({
  trips: z.array(tripSchema)
});

export const adminTripListResponseSchema = z.object({
  trips: z.array(adminTripSchema)
});

export const tripArchiveResponseSchema = z.object({
  nextCursor: z.string().nullable(),
  total: z.number().int().nonnegative(),
  trips: z.array(tripArchiveItemSchema)
});

export const parkListResponseSchema = z.object({
  parks: z.array(parkListItemSchema)
});

export const parkSearchResponseSchema = z.object({
  parks: z.array(parkSearchItemSchema)
});

export const combinedSearchResponseSchema = z.object({
  parks: z.array(
    parkSearchItemSchema.extend({
      areaNames: z.array(z.string()).optional(),
      trailNames: z.array(z.string()),
      visited: z.boolean()
    })
  ),
  trips: z.array(
    z.object({
      name: z.string(),
      slug: z.string(),
      stopNames: z.array(z.string()),
      visitedParkSlugs: z.array(z.string())
    })
  )
});

export const adminSingleParkVisibilityResponseSchema = z.object({
  visibility: z.enum(['visible', 'hidden']).nullable()
});

export const adminParkVisibilityResponseSchema = z.object({
  linkedAreas: z
    .array(adminParkVisibilityItemSchema.extend({ mainPark: areaReferenceSchema }))
    .optional(),
  linkedTrails: z
    .array(adminParkVisibilityItemSchema.extend({ linkedAreas: z.array(trailLinkedAreaSchema) }))
    .optional(),
  removedParks: z.array(adminParkVisibilityItemSchema),
  visibleParks: z.array(adminParkVisibilityItemSchema)
});

export const visitListResponseSchema = z.object({
  visits: z.array(visitWithParkSchema)
});

export const adminVisitWithParkSchema = adminVisitSchema.extend({
  park: visitParkSchema
});

export const adminVisitListResponseSchema = z.object({
  visits: z.array(adminVisitWithParkSchema)
});

export const adminParkVisitsResponseSchema = adminVisitListResponseSchema;

export const createVisitRequestSchema = z.object({
  additionalAreas: additionalVisitLocationInputSchema.optional(),
  additionalTrails: additionalVisitLocationInputSchema.optional(),
  areaIds: z.array(z.number().int().positive()).max(500).optional(),
  trailIds: z.array(z.number().int().positive()).max(500).optional(),
  author: z.string().max(50).nullable().optional(),
  excludeFromRoute: z.boolean().optional(),
  location: pointSchema.nullable().optional(),
  note: z.string().max(5000).nullable().optional(),
  route: z.string().max(80).nullable().optional().openapi({ deprecated: true }),
  status: publicationStatusSchema.optional(),
  tripId: z.number().int().nullable().optional(),
  tripStopOrder: z.number().int().positive().optional(),
  visitedOn: visitDateSchema
});

export const createTripRequestSchema = z.object({
  description: z.string().max(5000).nullable().optional(),
  name: z.string().trim().min(1).max(120),
  status: publicationStatusSchema.optional(),
  slug: z.string().trim().min(1).max(255).optional(),
  startingPoint: labeledPointInputSchema.nullable().optional()
});

export const createTripStopRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(120).nullable().optional(),
  location: labeledPointInputSchema,
  note: z.string().max(5000).nullable().optional(),
  tripStopOrder: z.number().int().positive().optional(),
  visitedOn: visitDateSchema
});

export const createTripRouteWaypointRequestSchema = z.object({
  location: labeledPointInputSchema,
  tripStopOrder: z.number().int().positive().optional()
});

export const updateParkRemovedRequestSchema = z.object({
  removed: z.boolean()
});

export const updateParkRequestSchema = z
  .object({
    description: z.string().max(5000).nullable().optional(),
    areaKm2: z.number().nonnegative().nullable().optional(),
    lengthKm: z.number().nonnegative().nullable().optional(),
    displayTypeName: z.string().max(120).nullable().optional(),
    establishmentYear: z.number().int().nullable().optional(),
    hasMagnet: z.boolean().optional(),
    locationLabel: z.string().trim().min(1).max(255).optional(),
    markerPoint: pointSchema.nullable().optional(),
    parkUrl: z.string().trim().min(1).max(500).nullable().optional(),
    name: z.string().trim().min(1).max(255).optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    postalOffice: z.string().trim().max(120).nullable().optional(),
    slug: z.string().trim().min(1).max(255).optional()
  })
  .refine(
    (input) =>
      input.description !== undefined ||
      input.areaKm2 !== undefined ||
      input.lengthKm !== undefined ||
      input.displayTypeName !== undefined ||
      input.establishmentYear !== undefined ||
      input.hasMagnet !== undefined ||
      input.locationLabel !== undefined ||
      input.markerPoint !== undefined ||
      input.parkUrl !== undefined ||
      input.name !== undefined ||
      input.postalCode !== undefined ||
      input.postalOffice !== undefined ||
      input.slug !== undefined,
    {
      message: 'Provide at least one field to update.'
    }
  );

export const updateVisitRequestSchema = createVisitRequestSchema
  .partial()
  .refine(
    (input) =>
      input.additionalAreas !== undefined ||
      input.additionalTrails !== undefined ||
      input.areaIds !== undefined ||
      input.trailIds !== undefined ||
      input.author !== undefined ||
      input.excludeFromRoute !== undefined ||
      input.location !== undefined ||
      input.note !== undefined ||
      input.route !== undefined ||
      input.status !== undefined ||
      input.tripId !== undefined ||
      input.tripStopOrder !== undefined ||
      input.visitedOn !== undefined,
    {
      message: 'Provide at least one field to update.'
    }
  );

export const updateTripRequestSchema = createTripRequestSchema
  .partial()
  .refine(
    (input) =>
      input.description !== undefined ||
      input.name !== undefined ||
      input.slug !== undefined ||
      input.status !== undefined ||
      input.startingPoint !== undefined,
    {
      message: 'Provide at least one field to update.'
    }
  );

export const updateTripStopRequestSchema = createTripStopRequestSchema
  .partial()
  .refine(
    (input) =>
      input.displayName !== undefined ||
      input.location !== undefined ||
      input.note !== undefined ||
      input.tripStopOrder !== undefined ||
      input.visitedOn !== undefined,
    {
      message: 'Provide at least one field to update.'
    }
  );

export const updateTripRouteWaypointRequestSchema = createTripRouteWaypointRequestSchema
  .partial()
  .refine((input) => input.location !== undefined || input.tripStopOrder !== undefined, {
    message: 'Provide at least one field to update.'
  });

export const reorderVisitImagesRequestSchema = z.object({
  imageIds: z.array(z.number().int()).min(1)
});
