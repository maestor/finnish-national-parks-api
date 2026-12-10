import { createHash, randomBytes } from 'node:crypto';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  notExists,
  notInArray,
  or,
  sql
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { publicTripRouteSchema } from '../contracts/parks.js';
import type { DateRangeReviewStory } from '../date-range-review/story.js';
import type { GeoJsonFeatureCollection } from '../importer/geometry.js';
import { deriveDisplayNameFromLabel } from '../location-display.js';
import { createParkSlug, createSlug, normalizeParkUrl } from '../parks/park-normalization.js';
import type { SupportedParkCategorySlug, SupportedParkTypeSlug } from '../parks/park-types.js';
import {
  getParkCategoryByTypeSlug,
  getSupportedParkTypeSlugsByCategorySlug,
  isHikingAndWildernessAreaTypeSlug,
  isTrailTypeSlug,
  supportedParkTypes,
  trailTypeCodes
} from '../parks/park-types.js';
import type { TripPlannerParkCandidate } from '../trip-planner/types.js';
import type { YearReviewStory, YearReviewStoryImageAsset } from '../year-review/story.js';
import { toAddress } from './address.js';
import type { Database, DbClient } from './database.js';
import {
  type AreaReference,
  assertVisitMoveToMainPark,
  findVisitMainPark,
  getVisitAreas,
  ParkAreaValidationError,
  replaceVisitAreas
} from './park-areas.js';
import {
  adminInvitations,
  admins,
  dateRangeReviewShares,
  homeFeaturedPark,
  homeFeaturedVisit,
  importRuns,
  mediaUploads,
  parkAreaLinks,
  parkFeaturedImages,
  parks,
  parkTypes,
  parkVisits,
  publicDataVersions,
  trailAreaLinks,
  tripFeaturedImages,
  tripRoutes,
  tripRouteWaypoints,
  tripStopImages,
  tripStops,
  trips,
  visitImages,
  visitTrails,
  yearReviewShares
} from './schema.js';
import { listAreaTrails } from './trail-areas.js';
import { unabsorbedTrailWhere } from './trail-merges.js';

const standaloneParkAreaWhere = () =>
  sql`${parks.id} NOT IN (SELECT ${sql.identifier(parkAreaLinks.areaId.name)} FROM ${parkAreaLinks})`;

const publishedCatalogParkWhere = () =>
  and(
    eq(parks.removed, false),
    eq(parks.trailPublicationRole, 'independent'),
    eq(parks.areaLinkOnly, false)
  );
const standalonePublicParkWhere = () => and(publishedCatalogParkWhere(), standaloneParkAreaWhere());
const effectiveTrailAreaLinkWhere = () =>
  or(
    eq(trailAreaLinks.override, 'include'),
    and(eq(trailAreaLinks.automaticMatch, true), isNull(trailAreaLinks.override))
  );
const administrativeHistoryParkWhere = () =>
  or(eq(parks.removed, false), eq(parks.trailPublicationRole, 'area_member'));
const isStandaloneParkHidden = () =>
  sql<boolean>`NOT (${standalonePublicParkWhere()})`.mapWith(Boolean);

export const MEDIA_CLEANUP_GRACE_PERIOD_MS = 8 * 24 * 60 * 60 * 1000;
export const MEDIA_UPLOAD_PROCESSING_LEASE_MS = 2 * 60 * 1000;

export type MediaUploadParentType = 'trip-stop' | 'visit';

type MediaUploadKeys = {
  fullKey: string;
  thumbKey: string;
  uploadKey: string | null;
};

const getMediaCleanupEligibleAt = (timestamp: string) => {
  return new Date(new Date(timestamp).getTime() + MEDIA_CLEANUP_GRACE_PERIOD_MS).toISOString();
};

const enqueueMediaCleanup = async (
  database: DbClient,
  keys: Iterable<string | null | undefined>,
  timestamp: string
) => {
  const eligibleAt = getMediaCleanupEligibleAt(timestamp);

  for (const key of new Set(Array.from(keys).filter((key): key is string => Boolean(key)))) {
    await database.run(sql`
      INSERT INTO media_cleanup_tasks (key, eligible_at, created_at, updated_at)
      VALUES (${key}, ${eligibleAt}, ${timestamp}, ${timestamp})
      ON CONFLICT(key) DO UPDATE SET
        eligible_at = MIN(media_cleanup_tasks.eligible_at, excluded.eligible_at),
        updated_at = excluded.updated_at
    `);
  }
};

export const createPendingMediaUpload = async (
  database: Database,
  input: {
    expiresAt: string;
    fullKey: string;
    parentId: number;
    parentType: MediaUploadParentType;
    thumbKey: string;
    timestamp: string;
    uploadKey: string;
  }
) => {
  await database.run(sql`
    INSERT INTO media_uploads (
      parent_type, parent_id, upload_key, full_key, thumb_key,
      expires_at, created_at, updated_at
    ) VALUES (
      ${input.parentType}, ${input.parentId}, ${input.uploadKey}, ${input.fullKey}, ${input.thumbKey},
      ${input.expiresAt}, ${input.timestamp}, ${input.timestamp}
    )
    ON CONFLICT(upload_key) DO NOTHING
  `);
};

export const findMediaUploadByUploadKey = async (database: DbClient, uploadKey: string) => {
  const rows = await database
    .select()
    .from(mediaUploads)
    .where(eq(mediaUploads.uploadKey, uploadKey))
    .limit(1);

  return rows[0] ?? null;
};

export const claimPendingMediaUpload = async (
  database: Database,
  input: {
    expectedFullKey: string;
    expectedThumbKey: string;
    fullKey: string;
    parentId: number;
    parentType: MediaUploadParentType;
    processingStartedAt: string;
    processingToken: string;
    staleBefore: string;
    thumbKey: string;
    timestamp: string;
    uploadKey: string;
  }
) => {
  return database.transaction(async (transaction) => {
    const result = await transaction.run(sql`
      UPDATE media_uploads
      SET
        full_key = ${input.fullKey},
        thumb_key = ${input.thumbKey},
        processing_token = ${input.processingToken},
        processing_started_at = ${input.processingStartedAt},
        updated_at = ${input.timestamp}
      WHERE upload_key = ${input.uploadKey}
        AND parent_type = ${input.parentType}
        AND parent_id = ${input.parentId}
        AND settled_at IS NULL
        AND full_key = ${input.expectedFullKey}
        AND thumb_key = ${input.expectedThumbKey}
        AND (
          processing_token IS NULL
          OR processing_started_at IS NULL
          OR processing_started_at <= ${input.staleBefore}
        )
    `);

    if (Number(result.rowsAffected) === 0) {
      return null;
    }

    await enqueueMediaCleanup(
      transaction,
      [input.expectedFullKey, input.expectedThumbKey],
      input.timestamp
    );

    return findMediaUploadByUploadKey(transaction, input.uploadKey);
  });
};

export const releasePendingMediaUploadClaim = async (
  database: DbClient,
  input: { processingToken: string; timestamp: string; uploadKey: string }
) => {
  await database
    .update(mediaUploads)
    .set({
      processingStartedAt: null,
      processingToken: null,
      updatedAt: input.timestamp
    })
    .where(
      and(
        eq(mediaUploads.processingToken, input.processingToken),
        eq(mediaUploads.uploadKey, input.uploadKey)
      )
    );
};

const settleMediaUpload = async (
  database: DbClient,
  uploadKey: string,
  timestamp: string,
  processingToken?: string | undefined
) => {
  const result = await database
    .update(mediaUploads)
    .set({
      processingStartedAt: null,
      processingToken: null,
      settledAt: timestamp,
      updatedAt: timestamp
    })
    .where(
      processingToken
        ? and(
            eq(mediaUploads.processingToken, processingToken),
            eq(mediaUploads.uploadKey, uploadKey)
          )
        : eq(mediaUploads.uploadKey, uploadKey)
    );

  return Number(result.rowsAffected) > 0;
};

const getMediaUploadKeys = (row: MediaUploadKeys) => {
  return [row.uploadKey, row.fullKey, row.thumbKey];
};

const listMediaUploadKeysForParent = async (
  database: DbClient,
  parentType: MediaUploadParentType,
  parentId: number
) => {
  return database
    .select({
      fullKey: mediaUploads.fullKey,
      thumbKey: mediaUploads.thumbKey,
      uploadKey: mediaUploads.uploadKey
    })
    .from(mediaUploads)
    .where(and(eq(mediaUploads.parentType, parentType), eq(mediaUploads.parentId, parentId)));
};

type PutVisitInput = {
  additionalAreas?: string[] | undefined;
  additionalTrails?: string[] | undefined;
  areaIds?: number[] | undefined;
  trailIds?: number[] | undefined;
  author?: string | null | undefined;
  excludeFromRoute?: boolean | undefined;
  location?:
    | {
        lat: number;
        lon: number;
      }
    | null
    | undefined;
  note?: string | null | undefined;
  route?: string | null | undefined;
  status?: 'draft' | 'published' | undefined;
  tripId?: number | null | undefined;
  tripStopOrder?: number | undefined;
  visitedOn: string;
};

type UpdateVisitInput = {
  additionalAreas?: string[] | undefined;
  additionalTrails?: string[] | undefined;
  areaIds?: number[] | undefined;
  trailIds?: number[] | undefined;
  author?: string | null | undefined;
  excludeFromRoute?: boolean | undefined;
  location?:
    | {
        lat: number;
        lon: number;
      }
    | null
    | undefined;
  note?: string | null | undefined;
  route?: string | null | undefined;
  status?: 'draft' | 'published' | undefined;
  tripId?: number | null | undefined;
  tripStopOrder?: number | undefined;
  visitedOn?: string | undefined;
};

type PutTripInput = {
  description?: string | null | undefined;
  name: string;
  status?: 'draft' | 'published' | undefined;
  slug?: string | undefined;
  startingPoint?:
    | {
        coordinate: {
          lat: number;
          lon: number;
        };
        label: string;
      }
    | null
    | undefined;
};

type UpdateTripInput = {
  description?: string | null | undefined;
  name?: string | undefined;
  status?: 'draft' | 'published' | undefined;
  slug?: string | undefined;
  startingPoint?:
    | {
        coordinate: {
          lat: number;
          lon: number;
        };
        label: string;
      }
    | null
    | undefined;
};

type PutTripStopInput = {
  displayName?: string | null | undefined;
  location: {
    coordinate: {
      lat: number;
      lon: number;
    };
    label: string;
  };
  note?: string | null | undefined;
  tripStopOrder?: number | undefined;
  visitedOn: string;
};

type PutTripRouteWaypointInput = {
  location: {
    coordinate: {
      lat: number;
      lon: number;
    };
    label: string;
  };
  tripStopOrder?: number | undefined;
};

type UpdateTripRouteWaypointInput = {
  location?: PutTripRouteWaypointInput['location'] | undefined;
  tripStopOrder?: number | undefined;
};

type UpdateTripStopInput = {
  displayName?: string | null | undefined;
  location?:
    | {
        coordinate: {
          lat: number;
          lon: number;
        };
        label: string;
      }
    | undefined;
  note?: string | null | undefined;
  tripStopOrder?: number | undefined;
  visitedOn?: string | undefined;
};

export type PublishedYearReviewShare = {
  generatedAt: string;
  publishedAt: string;
  shareId: string;
  story: YearReviewStory;
  updatedAt: string;
  year: number;
};

export type PublishedDateRangeReviewShare = {
  endDate: string;
  generatedAt: string;
  name: string;
  overviewSlug: string;
  publishedAt: string;
  shareId: string;
  startDate: string;
  story: DateRangeReviewStory;
  updatedAt: string;
};

type UpdateParkDetailsInput = {
  description?: string | null | undefined;
  areaKm2?: number | null | undefined;
  lengthKm?: number | null | undefined;
  displayTypeName?: string | null | undefined;
  establishmentYear?: number | null | undefined;
  hasMagnet?: boolean | undefined;
  locationLabel?: string | undefined;
  markerPoint?:
    | {
        lat: number;
        lon: number;
      }
    | null
    | undefined;
  parkUrl?: string | null | undefined;
  name?: string | undefined;
  postalCode?: string | null | undefined;
  postalOffice?: string | null | undefined;
  slug?: string | undefined;
};

type ReassignParkVisitsInput = {
  dryRun?: boolean | undefined;
  fromSlug?: string | undefined;
  toSlug: string;
  visitId?: number | undefined;
};

type ReassignParkVisitsResult = {
  dryRun: boolean;
  fromPark: {
    id: number;
    name: string;
    slug: string;
  };
  movedImageCount: number;
  movedVisitCount: number;
  movedVisitIds: number[];
  toPark: {
    id: number;
    name: string;
    slug: string;
  };
};

type BoundingBox = {
  maxLat: number;
  maxLon: number;
  minLat: number;
  minLon: number;
};

type MarkerPoint = {
  lat: number;
  lon: number;
};

type TripStartingPoint = {
  coordinate: MarkerPoint;
  displayName: string;
  label: string;
};

type TripStopLocation = {
  coordinate: MarkerPoint;
  displayName: string;
  label: string;
};

type OptionalMarkerPointRow = {
  locationLat: number | null;
  locationLon: number | null;
};

type GetLogoPublicUrl = (key: string, updatedAt: string) => string | Promise<string>;
type GetMapPublicUrl = (key: string, updatedAt: string) => string | Promise<string>;

type TypedParkRow = {
  park: typeof parks.$inferSelect;
  parkType: typeof parkTypes.$inferSelect;
};

type TripReference = {
  id: number;
  name: string;
  slug: string;
};

type VisitRowWithPark = {
  park: typeof parks.$inferSelect;
  visit: typeof parkVisits.$inferSelect;
};

type TripRow = {
  createdAt: string;
  description: string | null;
  endVisitedOn: string | null;
  id: number;
  name: string;
  slug: string;
  status: 'draft' | 'published';
  startingPointLabel: string | null;
  startingPointLat: number | null;
  startingPointLon: number | null;
  startVisitedOn: string | null;
  updatedAt: string;
  visitCount: number;
};

type TripArchiveRow = TripRow & {
  stopCount: number;
};

export type TripArchiveCursor = {
  createdAt: string;
  id: number;
  startVisitedOn: string | null;
};

type TripStopRow = typeof tripStops.$inferSelect;
type TripRouteWaypointRow = typeof tripRouteWaypoints.$inferSelect;

type VisitLocationRow = Pick<
  typeof parkVisits.$inferSelect,
  'additionalAreas' | 'additionalTrails' | 'route'
>;

type TripDetailVisitRow = VisitLocationRow & {
  author: string | null;
  createdAt: string;
  excludeFromRoute: boolean;
  id: number;
  locationLat: number | null;
  locationLon: number | null;
  note: string | null;
  parkName: string;
  parkSlug: string;
  tripStopOrder: number;
  updatedAt: string;
  visitedOn: string;
};

type PublicTripDetailVisitRow = TripDetailVisitRow & {
  displayTypeName: string | null;
  imageCount: number;
  markerLat: number;
  markerLon: number;
  typeName: string;
};

type PublicParkRow = {
  areaKm2: number | null;
  lengthKm: number | null;
  bboxMaxLat: number;
  bboxMaxLon: number;
  bboxMinLat: number;
  bboxMinLon: number;
  displayTypeName: string | null;
  establishmentYear: number | null;
  hasMagnet: boolean;
  locationLabel: string;
  logoKey: string | null;
  logoUpdatedAt: string | null;
  parkUrl: string | null;
  mapKey: string | null;
  mapUpdatedAt: string | null;
  markerLat: number;
  markerLon: number;
  name: string;
  parkId: number;
  postalCode: string | null;
  postalOffice: string | null;
  slug: string;
  typeCode: number;
  typeId: number;
  typeName: string;
  typeSlug: string;
};

type TripPlannerParkRow = {
  bboxMaxLat: number;
  bboxMaxLon: number;
  bboxMinLat: number;
  bboxMinLon: number;
  boundaryGeojson: string;
  displayTypeName: string | null;
  locationLabel: string;
  markerLat: number;
  markerLon: number;
  name: string;
  parkId: number;
  postalCode: string | null;
  postalOffice: string | null;
  slug: string;
  typeCode: number;
  typeId: number;
  typeName: string;
  typeSlug: string;
};

type LightweightParkRow = {
  bboxMaxLat: number;
  bboxMaxLon: number;
  bboxMinLat: number;
  bboxMinLon: number;
  displayTypeName: string | null;
  locationLabel: string;
  markerLat: number;
  markerLon: number;
  name: string;
  postalCode: string | null;
  postalOffice: string | null;
  slug: string;
  typeCode: number;
  typeId: number;
  typeName: string;
  typeSlug: string;
};

type PublicVisitRow = {
  createdAt: string;
  id: number;
  parkId: number;
  parkName: string;
  parkSlug: string;
  tripId: number | null;
  tripStopOrder: number | null;
  updatedAt: string;
  visitedOn: string;
};

type VisitTimelineRow = VisitLocationRow & {
  createdAt: string;
  displayTypeName: string | null;
  id: number;
  imageCount: number;
  parkHasMagnet: boolean;
  parkName: string;
  parkSlug: string;
  tripId: number | null;
  tripName: string | null;
  tripSlug: string | null;
  tripStopOrder: number | null;
  typeName: string;
  typeSlug: string;
  visitedOn: string;
};

type PublicVisitVersion = {
  updatedAt: string | null;
  version: number;
};

type PublicVisitSummaryEtagSeed = {
  activeCount: number;
  latestCatalogImportRunId: number | null;
  latestCatalogUpdatedAt: string | null;
  publicUpdatedAt: string | null;
  publicVersion: number;
};

export type UpsertCatalogParkInput = Omit<
  typeof parks.$inferInsert,
  | 'id'
  | 'importedAreaKm2'
  | 'importedLengthKm'
  | 'importedDisplayTypeName'
  | 'importedEstablishmentYear'
  | 'importedMarkerLat'
  | 'importedMarkerLon'
  | 'importedLocationLabel'
  | 'importedParkUrl'
  | 'importedName'
  | 'importedPostalCode'
  | 'importedPostalOffice'
  | 'importedSlug'
>;

const PUBLIC_VISIT_DATA_VERSION_KEY = 'public-visits';

export class RepositoryNotFoundError extends Error {}
export class RepositoryValidationError extends Error {}

const normalizeOptionalText = (value?: string | null) => value?.trim() || null;

const normalizeRequiredText = (value: string, fieldName: string) => {
  const normalized = value.trim();

  if (!normalized) {
    throw new Error(`${fieldName} is required.`);
  }

  return normalized;
};

const normalizeDateRangeReviewName = (value: string) =>
  normalizeRequiredText(value, 'Overview name');

const toTripStartingPoint = (row: {
  startingPointLabel: string | null;
  startingPointLat: number | null;
  startingPointLon: number | null;
}): TripStartingPoint | null => {
  if (
    row.startingPointLabel === null ||
    row.startingPointLat === null ||
    row.startingPointLon === null
  ) {
    return null;
  }

  return {
    coordinate: {
      lat: row.startingPointLat,
      lon: row.startingPointLon
    },
    displayName: deriveDisplayNameFromLabel(row.startingPointLabel),
    label: row.startingPointLabel
  };
};

const normalizeTripStartingPoint = (
  startingPoint?:
    | {
        coordinate: {
          lat: number;
          lon: number;
        };
        label: string;
      }
    | null
    | undefined
) => {
  if (startingPoint === undefined) {
    return undefined;
  }

  if (startingPoint === null) {
    return null;
  }

  return {
    label: startingPoint.label.trim(),
    lat: startingPoint.coordinate.lat,
    lon: startingPoint.coordinate.lon
  };
};

const toTripStopLocation = (row: { label: string; lat: number; lon: number }): TripStopLocation => {
  return {
    coordinate: {
      lat: row.lat,
      lon: row.lon
    },
    displayName: deriveDisplayNameFromLabel(row.label),
    label: row.label
  };
};

const toOptionalMarkerPoint = (row: OptionalMarkerPointRow): MarkerPoint | null => {
  if (row.locationLat === null || row.locationLon === null) {
    return null;
  }

  return {
    lat: row.locationLat,
    lon: row.locationLon
  };
};

const normalizeTripStopLocation = (location: {
  coordinate: {
    lat: number;
    lon: number;
  };
  label: string;
}) => {
  return {
    label: location.label.trim(),
    lat: location.coordinate.lat,
    lon: location.coordinate.lon
  };
};

const shiftVisitDate = (visitedOn: string, dayOffset: number) => {
  const [year, month, day] = visitedOn.split('-').map(Number);
  const shiftedDate = new Date(Date.UTC(year!, month! - 1, day!));

  shiftedDate.setUTCDate(shiftedDate.getUTCDate() + dayOffset);

  return shiftedDate.toISOString().slice(0, 10);
};

const pickVisitedOnBoundary = (
  dates: Array<string | null>,
  direction: 'earliest' | 'latest'
): string | null => {
  let boundary: string | null = null;

  for (const date of dates) {
    if (date === null) {
      continue;
    }

    if (boundary === null || (direction === 'earliest' ? date < boundary : date > boundary)) {
      boundary = date;
    }
  }

  return boundary;
};

const getTripStopVisitDateRange = async (database: DbClient, tripId: number) => {
  const [visitRow, stopRow] = await Promise.all([
    database
      .select({
        endVisitedOn: sql<
          string | null
        >`MAX(CASE WHEN ${administrativeHistoryParkWhere()} THEN ${parkVisits.visitedOn} END)`,
        startVisitedOn: sql<
          string | null
        >`MIN(CASE WHEN ${administrativeHistoryParkWhere()} THEN ${parkVisits.visitedOn} END)`,
        visitCount: sql<number>`COUNT(CASE WHEN ${administrativeHistoryParkWhere()} THEN ${parkVisits.id} END)`
      })
      .from(parkVisits)
      .innerJoin(parks, eq(parkVisits.parkId, parks.id))
      .where(eq(parkVisits.tripId, tripId)),
    database
      .select({
        endVisitedOn: sql<string | null>`MAX(${tripStops.visitedOn})`,
        startVisitedOn: sql<string | null>`MIN(${tripStops.visitedOn})`
      })
      .from(tripStops)
      .where(eq(tripStops.tripId, tripId))
  ]);

  return {
    endVisitedOn: pickVisitedOnBoundary(
      [visitRow[0]!.endVisitedOn, stopRow[0]!.endVisitedOn],
      'latest'
    ),
    startVisitedOn: pickVisitedOnBoundary(
      [visitRow[0]!.startVisitedOn, stopRow[0]!.startVisitedOn],
      'earliest'
    ),
    visitCount: visitRow[0]!.visitCount
  };
};

const assertTripStopVisitedOn = async (database: DbClient, tripId: number, visitedOn: string) => {
  const tripDateRange = await getTripStopVisitDateRange(database, tripId);

  if (
    tripDateRange.visitCount === 0 ||
    tripDateRange.startVisitedOn === null ||
    tripDateRange.endVisitedOn === null
  ) {
    throw new RepositoryValidationError('Trip stop requires at least one visit in the trip.');
  }

  const allowedStartVisitedOn = shiftVisitDate(tripDateRange.startVisitedOn, -1);
  const allowedEndVisitedOn = shiftVisitDate(tripDateRange.endVisitedOn, 1);

  if (visitedOn < allowedStartVisitedOn || visitedOn > allowedEndVisitedOn) {
    throw new RepositoryValidationError('Trip stop date must be within the trip date range.');
  }
};

type TripAwareVisitOrder = {
  createdAt: string;
  id: number;
  tripId: number | null;
  tripStopOrder: number | null;
  visitedOn: string;
};

const compareTripAwareVisitOrder = (a: TripAwareVisitOrder, b: TripAwareVisitOrder) => {
  if (b.visitedOn !== a.visitedOn) {
    return b.visitedOn.localeCompare(a.visitedOn);
  }

  const sameTrip = a.tripId !== null && a.tripId === b.tripId;

  if (sameTrip && a.tripStopOrder !== null && b.tripStopOrder !== null) {
    if (a.tripStopOrder !== b.tripStopOrder) {
      return a.tripStopOrder - b.tripStopOrder;
    }
  }

  if (b.createdAt !== a.createdAt) {
    return b.createdAt.localeCompare(a.createdAt);
  }

  return b.id - a.id;
};

const sortTripAwareVisitRows = <T extends TripAwareVisitOrder>(visitRows: T[]) => {
  return [...visitRows].sort(compareTripAwareVisitOrder);
};

const TRIP_ARCHIVE_CURSOR_VERSION = 1;

export class TripArchiveCursorError extends Error {}

export const createTripDescriptionExcerpt = (description: string | null) => {
  const normalized =
    description
      ?.replace(/^ {0,3}#{1,6}(?:[ \t]+[^\r\n]*)?\r?$/gmu, '')
      .replace(/^(?: {0,3}(?![ \t\r]*$)\S[^\r\n]*\r?\n)+ {0,3}(?:=+|-+)[ \t]*\r?$/gmu, '')
      .replace(/\s+/gu, ' ')
      .trim() ?? '';

  if (!normalized) {
    return null;
  }

  const codePoints = Array.from(normalized);
  if (codePoints.length <= 240) {
    return normalized;
  }

  const prefix = codePoints.slice(0, 239);
  const boundary = prefix.lastIndexOf(' ');
  const excerpt = (boundary > 0 ? prefix.slice(0, boundary) : prefix).join('').trimEnd();

  return `${excerpt}…`;
};

export const encodeTripArchiveCursor = (cursor: TripArchiveCursor) => {
  return Buffer.from(
    JSON.stringify({
      createdAt: cursor.createdAt,
      id: cursor.id,
      startVisitedOn: cursor.startVisitedOn,
      version: TRIP_ARCHIVE_CURSOR_VERSION
    })
  ).toString('base64url');
};

export const decodeTripArchiveCursor = (encodedCursor: string | undefined) => {
  if (!encodedCursor) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encodedCursor, 'base64url').toString('utf8')) as unknown;

    if (typeof decoded !== 'object' || decoded === null) {
      throw new Error('Cursor must be an object.');
    }

    const cursor = decoded as Record<string, unknown>;
    const startVisitedOn = cursor.startVisitedOn;
    const createdAt = cursor.createdAt;
    const id = cursor.id;
    const version = cursor.version;
    const validStartDate =
      startVisitedOn === null ||
      (typeof startVisitedOn === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(startVisitedOn));

    if (
      version !== TRIP_ARCHIVE_CURSOR_VERSION ||
      typeof createdAt !== 'string' ||
      Number.isNaN(Date.parse(createdAt)) ||
      !Number.isInteger(id) ||
      typeof id !== 'number' ||
      id < 1 ||
      !validStartDate
    ) {
      throw new Error('Cursor fields are invalid.');
    }

    return {
      createdAt,
      id,
      startVisitedOn: startVisitedOn as string | null
    } satisfies TripArchiveCursor;
  } catch {
    throw new TripArchiveCursorError('Invalid archive cursor.');
  }
};

const toBoundingBox = (row: typeof parks.$inferSelect): BoundingBox => {
  return {
    maxLat: row.bboxMaxLat,
    maxLon: row.bboxMaxLon,
    minLat: row.bboxMinLat,
    minLon: row.bboxMinLon
  };
};

const toMarkerPoint = (
  row: Pick<typeof parks.$inferSelect, 'markerLat' | 'markerLon'>
): MarkerPoint => {
  return {
    lat: row.markerLat,
    lon: row.markerLon
  };
};

const toParkType = (row: typeof parkTypes.$inferSelect) => {
  return {
    code: row.code,
    id: row.id,
    name: row.name,
    slug: row.slug as SupportedParkTypeSlug
  };
};

const toParkCategory = (typeSlug: SupportedParkTypeSlug) => getParkCategoryByTypeSlug(typeSlug);

const resolveTypeLabel = (park: { displayTypeName: string | null; typeName: string }) => {
  return park.displayTypeName ?? park.typeName;
};

const toLogo = async (
  logoKey: string | null,
  logoUpdatedAt: string | null,
  getLogoPublicUrl?: GetLogoPublicUrl
) => {
  if (!(logoKey && logoUpdatedAt && getLogoPublicUrl)) {
    return null;
  }

  return {
    key: logoKey,
    updatedAt: logoUpdatedAt,
    url: await getLogoPublicUrl(logoKey, logoUpdatedAt)
  };
};

const toMap = async (
  mapKey: string | null,
  mapUpdatedAt: string | null,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  if (!(mapKey && mapUpdatedAt && getMapPublicUrl)) {
    return null;
  }

  return {
    key: mapKey,
    updatedAt: mapUpdatedAt,
    url: await getMapPublicUrl(mapKey, mapUpdatedAt)
  };
};

const visibleParkBySlugWhere = (slug: string) =>
  and(eq(parks.slug, slug), standalonePublicParkWhere());

const categoryWhere = (categorySlug: SupportedParkCategorySlug) => {
  const typeSlugs = getSupportedParkTypeSlugsByCategorySlug(categorySlug);

  if (typeSlugs.length !== 1) {
    return inArray(parkTypes.slug, typeSlugs);
  }

  return eq(parkTypes.slug, typeSlugs[0]!);
};

const visibleCatalogWhere = (
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {}
) => {
  const conditions = [eq(parks.catalogStatus, 'active'), standalonePublicParkWhere()];

  if (options.typeSlug) {
    conditions.push(eq(parkTypes.slug, options.typeSlug));
  }

  if (options.categorySlug) {
    conditions.push(categoryWhere(options.categorySlug));
  }

  return and(...conditions);
};

const removedCatalogWhere = () =>
  and(
    eq(parks.removed, true),
    eq(parks.areaLinkOnly, false),
    unabsorbedTrailWhere(),
    standaloneParkAreaWhere()
  );

const withOptionalDisplayTypeName = <T extends object>(
  park: { displayTypeName: string | null },
  value: T
) => {
  if (!park.displayTypeName) {
    return value;
  }

  return {
    ...value,
    displayTypeName: park.displayTypeName
  };
};

const toRawLocationFields = (
  locationLabel: string,
  postalCode: string | null,
  postalOffice: string | null
) => ({
  locationLabel,
  postalCode,
  postalOffice
});

const toPark = async (
  row: TypedParkRow,
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  return withOptionalDisplayTypeName(row.park, {
    address: toAddress(row.park.locationLabel, row.park.postalCode, row.park.postalOffice),
    areaKm2: row.park.areaKm2,
    lengthKm: row.park.lengthKm,
    boundingBox: toBoundingBox(row.park),
    boundaryGeoJson: JSON.parse(row.park.boundaryGeojson) as GeoJsonFeatureCollection,
    category: toParkCategory(row.parkType.slug as SupportedParkTypeSlug),
    catalogStatus: row.park.catalogStatus as 'active' | 'inactive',
    establishmentYear: row.park.establishmentYear,
    hasMagnet: row.park.hasMagnet,
    lipasId: row.park.lipasId,
    logo: await toLogo(row.park.logoKey, row.park.logoUpdatedAt, getLogoPublicUrl),
    parkUrl: row.park.parkUrl,
    map: await toMap(row.park.mapKey, row.park.mapUpdatedAt, getMapPublicUrl),
    markerPoint: toMarkerPoint(row.park),
    municipalityCode: row.park.municipalityCode,
    name: row.park.name,
    ...toRawLocationFields(row.park.locationLabel, row.park.postalCode, row.park.postalOffice),
    slug: row.park.slug,
    sourceEventDate: row.park.sourceEventDate,
    type: toParkType(row.parkType),
    updatedAt: row.park.updatedAt
  });
};

const toPublicPark = async (
  row: PublicParkRow,
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  return withOptionalDisplayTypeName(row, {
    address: toAddress(row.locationLabel, row.postalCode, row.postalOffice),
    areaKm2: row.areaKm2,
    lengthKm: row.lengthKm,
    boundingBox: {
      maxLat: row.bboxMaxLat,
      maxLon: row.bboxMaxLon,
      minLat: row.bboxMinLat,
      minLon: row.bboxMinLon
    },
    category: toParkCategory(row.typeSlug as SupportedParkTypeSlug),
    establishmentYear: row.establishmentYear,
    hasMagnet: row.hasMagnet,
    logo: await toLogo(row.logoKey, row.logoUpdatedAt, getLogoPublicUrl),
    parkUrl: row.parkUrl,
    map: await toMap(row.mapKey, row.mapUpdatedAt, getMapPublicUrl),
    markerPoint: {
      lat: row.markerLat,
      lon: row.markerLon
    },
    name: row.name,
    ...toRawLocationFields(row.locationLabel, row.postalCode, row.postalOffice),
    slug: row.slug,
    type: {
      code: row.typeCode,
      id: row.typeId,
      name: row.typeName,
      slug: row.typeSlug as SupportedParkTypeSlug
    }
  });
};

const toPublicVisitVersion = (
  row:
    | {
        updatedAt: string;
        version: number;
      }
    | null
    | undefined
): PublicVisitVersion => {
  return row ?? { updatedAt: null, version: 0 };
};

const toSearchPark = (row: LightweightParkRow) => {
  return withOptionalDisplayTypeName(row, {
    address: toAddress(row.locationLabel, row.postalCode, row.postalOffice),
    ...toRawLocationFields(row.locationLabel, row.postalCode, row.postalOffice),
    name: row.name,
    slug: row.slug,
    type: {
      code: row.typeCode,
      id: row.typeId,
      name: row.typeName,
      slug: row.typeSlug as SupportedParkTypeSlug
    }
  });
};

const toTripPlannerPark = (row: TripPlannerParkRow, visits: Array<{ visitedOn: string }>) => {
  return withOptionalDisplayTypeName(row, {
    address: toAddress(row.locationLabel, row.postalCode, row.postalOffice),
    boundingBox: {
      maxLat: row.bboxMaxLat,
      maxLon: row.bboxMaxLon,
      minLat: row.bboxMinLat,
      minLon: row.bboxMinLon
    },
    boundaryGeoJson: null,
    boundaryGeoJsonSource: row.boundaryGeojson,
    category: toParkCategory(row.typeSlug as SupportedParkTypeSlug),
    locationLabel: row.locationLabel,
    markerPoint: {
      lat: row.markerLat,
      lon: row.markerLon
    },
    name: row.name,
    postalCode: row.postalCode,
    postalOffice: row.postalOffice,
    slug: row.slug,
    type: {
      code: row.typeCode,
      id: row.typeId,
      name: row.typeName,
      slug: row.typeSlug as SupportedParkTypeSlug
    },
    visitedSummary: toVisitedSummary(visits)
  }) as TripPlannerParkCandidate;
};

const toAdminVisibilityPark = (row: LightweightParkRow) => {
  return {
    ...toSearchPark(row),
    boundingBox: {
      maxLat: row.bboxMaxLat,
      maxLon: row.bboxMaxLon,
      minLat: row.bboxMinLat,
      minLon: row.bboxMinLon
    },
    markerPoint: {
      lat: row.markerLat,
      lon: row.markerLon
    }
  };
};

export type VisitImage = {
  id: number;
  fullUrl: string;
  thumbUrl: string;
  fullWidth: number | null;
  fullHeight: number | null;
  thumbWidth: number | null;
  thumbHeight: number | null;
  originalName: string | null;
  displayOrder: number;
  createdAt: string;
};

export type TripImageReference = {
  imageId: number;
  source: 'visit-image' | 'trip-stop-image';
};

export type TripImageCandidate = {
  image: VisitImage;
  isPubliclyVisible: boolean;
  reference: TripImageReference;
  sourceId: number;
  sourceLabel: string;
  visitedOn: string;
};

type TripImageCandidateWithParkVisibility = TripImageCandidate & {
  isParkVisible: boolean;
};

export type PublicTripRouteWaypoint = {
  coordinate: { lat: number; lon: number };
  displayName: string;
  isHidden?: boolean;
  label: string;
  routeFallbackQueries: string[] | undefined;
};

export const createPublicTripRouteFingerprint = (waypoints: readonly PublicTripRouteWaypoint[]) =>
  createHash('sha256')
    .update(JSON.stringify(waypoints.map((waypoint) => waypoint.coordinate)))
    .digest('hex');

export const getPublicTripRouteCache = async (
  database: DbClient,
  tripId: number,
  fingerprint: string
) => {
  const row = await database.query.tripRoutes.findFirst({
    where: and(eq(tripRoutes.tripId, tripId), eq(tripRoutes.fingerprint, fingerprint))
  });

  if (!row) {
    return null;
  }

  try {
    const result = publicTripRouteSchema.safeParse(JSON.parse(row.routeJson) as unknown);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
};

export const savePublicTripRouteCache = async (
  database: DbClient,
  tripId: number,
  fingerprint: string,
  route: unknown,
  updatedAt: string
) => {
  const parsedRoute = publicTripRouteSchema.parse(route);

  await database
    .insert(tripRoutes)
    .values({
      fingerprint,
      routeJson: JSON.stringify(parsedRoute),
      tripId,
      updatedAt
    })
    .onConflictDoUpdate({
      set: {
        fingerprint,
        routeJson: JSON.stringify(parsedRoute),
        updatedAt
      },
      target: [tripRoutes.tripId, tripRoutes.fingerprint]
    });
};

export const invalidatePublicTripRouteCache = async (database: DbClient, tripId: number) => {
  await database.delete(tripRoutes).where(eq(tripRoutes.tripId, tripId));
};

const MAX_TRIP_STOP_IMAGES = 6;

const toVisitImage = async (
  row: {
    createdAt: string;
    displayOrder: number;
    fullHeight: number | null;
    fullKey: string;
    fullWidth: number | null;
    id: number;
    originalName: string | null;
    thumbHeight: number | null;
    thumbKey: string;
    thumbWidth: number | null;
  },
  getPublicUrl: (key: string) => Promise<string>
): Promise<VisitImage> => ({
  id: row.id,
  fullUrl: await getPublicUrl(row.fullKey),
  thumbUrl: await getPublicUrl(row.thumbKey),
  fullWidth: row.fullWidth,
  fullHeight: row.fullHeight,
  thumbWidth: row.thumbWidth,
  thumbHeight: row.thumbHeight,
  originalName: row.originalName,
  displayOrder: row.displayOrder,
  createdAt: row.createdAt
});

const toTripReference = (row: typeof trips.$inferSelect): TripReference => {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug
  };
};

const toTrip = (row: TripRow) => {
  return {
    createdAt: row.createdAt,
    dateRange:
      row.startVisitedOn && row.endVisitedOn
        ? {
            end: row.endVisitedOn,
            start: row.startVisitedOn
          }
        : null,
    description: row.description,
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    startingPoint: toTripStartingPoint(row),
    updatedAt: row.updatedAt,
    visitCount: row.visitCount
  };
};

const toTripStop = (row: TripStopRow, images: VisitImage[] = []) => {
  return {
    createdAt: row.createdAt,
    displayName: row.displayName,
    id: row.id,
    images,
    location: toTripStopLocation(row),
    note: row.note,
    tripStopOrder: row.tripStopOrder,
    updatedAt: row.updatedAt,
    visitedOn: row.visitedOn
  };
};

const toTripRouteWaypoint = (row: TripRouteWaypointRow) => ({
  createdAt: row.createdAt,
  id: row.id,
  location: {
    coordinate: { lat: row.lat, lon: row.lon },
    displayName: deriveDisplayNameFromLabel(row.label),
    label: row.label
  },
  tripId: row.tripId,
  tripStopOrder: row.tripStopOrder,
  updatedAt: row.updatedAt
});

const toPublicTripStop = (row: TripStopRow, imageCount: number) => {
  return {
    createdAt: row.createdAt,
    displayName: row.displayName,
    id: row.id,
    imageCount,
    location: toTripStopLocation(row),
    note: row.note,
    tripStopOrder: row.tripStopOrder,
    updatedAt: row.updatedAt,
    visitedOn: row.visitedOn
  };
};

const legacyVisitArea = (route: string | null | undefined) => {
  const name = route?.trim();
  return name ? [name] : [];
};

const toAdditionalVisitLocations = (row: VisitLocationRow) => {
  const legacyArea = legacyVisitArea(row.route);
  // An older API instance may still write route between migration and deployment.
  const additionalAreas =
    row.additionalAreas?.[0] === legacyArea[0]
      ? (row.additionalAreas ?? [])
      : [...legacyArea, ...(row.additionalAreas ?? []).slice(1)];
  return { additionalAreas, additionalTrails: row.additionalTrails };
};

const toTripItineraryVisitEntry = (
  row: TripDetailVisitRow,
  areas: AreaReference[] | undefined,
  trails: { id: number; name: string; slug: string }[]
) => {
  return {
    kind: 'visit' as const,
    tripStopOrder: row.tripStopOrder,
    visit: {
      ...(areas ? { areas } : {}),
      author: row.author,
      createdAt: row.createdAt,
      excludeFromRoute: row.excludeFromRoute,
      id: row.id,
      location: toOptionalMarkerPoint(row),
      note: row.note,
      park: {
        name: row.parkName,
        slug: row.parkSlug
      },
      ...toAdditionalVisitLocations(row),
      route: row.route,
      trails,
      updatedAt: row.updatedAt,
      visitedOn: row.visitedOn
    }
  };
};

const toPublicTripItineraryVisitEntry = (
  row: PublicTripDetailVisitRow,
  trails: { id: number; name: string; slug: string }[],
  areas: AreaReference[] | undefined
) => {
  const markerPoint = toOptionalMarkerPoint(row) ?? {
    lat: row.markerLat,
    lon: row.markerLon
  };

  return {
    kind: 'visit' as const,
    tripStopOrder: row.tripStopOrder,
    visit: {
      ...(areas ? { areas } : {}),
      author: row.author,
      createdAt: row.createdAt,
      excludeFromRoute: row.excludeFromRoute,
      id: row.id,
      imageCount: row.imageCount,
      location: toOptionalMarkerPoint(row),
      note: row.note,
      park: {
        markerPoint,
        name: row.parkName,
        slug: row.parkSlug,
        typeLabel: resolveTypeLabel(row)
      },
      ...toAdditionalVisitLocations(row),
      route: row.route,
      trails,
      updatedAt: row.updatedAt,
      visitedOn: row.visitedOn
    }
  };
};

const toTripItineraryStopEntry = (row: TripStopRow, images: VisitImage[] = []) => {
  return {
    kind: 'stop' as const,
    tripStopOrder: row.tripStopOrder,
    stop: toTripStop(row, images)
  };
};

const toTripItineraryRouteWaypointEntry = (row: TripRouteWaypointRow) => ({
  kind: 'route-waypoint' as const,
  routeWaypoint: toTripRouteWaypoint(row),
  tripStopOrder: row.tripStopOrder
});

const toPublicTripItineraryStopEntry = (row: TripStopRow, imageCount: number) => {
  return {
    kind: 'stop' as const,
    tripStopOrder: row.tripStopOrder,
    stop: toPublicTripStop(row, imageCount)
  };
};

const toVisit = (
  row: typeof parkVisits.$inferSelect,
  images: VisitImage[] = [],
  trip: TripReference | null = null,
  tripStopOrder = row.tripStopOrder,
  trails: { id: number; name: string; slug: string }[],
  areas: AreaReference[] | undefined
) => {
  return {
    ...(areas ? { areas } : {}),
    author: row.author,
    createdAt: row.createdAt,
    excludeFromRoute: row.excludeFromRoute,
    id: row.id,
    images,
    location: toOptionalMarkerPoint(row),
    note: row.note,
    ...toAdditionalVisitLocations(row),
    route: row.route,
    trails,
    status: row.status,
    trip,
    tripStopOrder,
    updatedAt: row.updatedAt,
    visitedOn: row.visitedOn
  };
};

const getParkRecordBySlug = async (database: Database, slug: string) => {
  return database.query.parks.findFirst({
    where: visibleParkBySlugWhere(slug)
  });
};

export const getParkMarkerBySlug = async (
  database: Database,
  slug: string,
  includeHidden: boolean
) => {
  const park = await database.query.parks.findFirst({
    columns: { markerLat: true, markerLon: true },
    where: includeHidden ? eq(parks.slug, slug) : visibleParkBySlugWhere(slug)
  });
  return park ? toMarkerPoint(park) : null;
};

const getTripRecordById = async (database: DbClient, tripId: number) => {
  return database.query.trips.findFirst({
    where: eq(trips.id, tripId)
  });
};

export const findTripStopRecordById = async (database: DbClient, tripStopId: number) => {
  return database.query.tripStops.findFirst({
    where: eq(tripStops.id, tripStopId)
  });
};

const findTripRecordBySlug = async (database: DbClient, slug: string) => {
  return database.query.trips.findFirst({
    where: eq(trips.slug, slug)
  });
};

const buildTripSlug = async (database: DbClient, value: string, excludeTripId?: number) => {
  const baseSlug = createSlug(value, 'trip');
  let nextSlug = baseSlug;
  let suffix = 2;

  while (true) {
    const conflict = await findTripRecordBySlug(database, nextSlug);

    if (!conflict || conflict.id === excludeTripId) {
      return nextSlug;
    }

    nextSlug = `${baseSlug}-${suffix}`;
    suffix += 1;
  }
};

const resolveTripId = async (database: Database, tripId?: number | null) => {
  if (tripId === undefined) {
    return undefined;
  }

  if (tripId === null) {
    return null;
  }

  const trip = await getTripRecordById(database, tripId);

  if (!trip) {
    throw new RepositoryNotFoundError('Trip not found.');
  }

  return trip.id;
};

export const findParkRecordBySlugIncludingRemoved = async (database: DbClient, slug: string) => {
  return database.query.parks.findFirst({
    where: eq(parks.slug, slug)
  });
};

export const listParkRecordsIncludingRemoved = async (database: Database) => {
  return database.query.parks.findMany({
    columns: {
      displayTypeName: true,
      slug: true
    },
    orderBy: parks.slug
  });
};

const getTypedParkBySlug = async (database: Database, slug: string) => {
  return (
    (
      await database
        .select({
          park: parks,
          parkType: parkTypes
        })
        .from(parks)
        .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
        .where(visibleParkBySlugWhere(slug))
    )[0] ?? null
  );
};

const getTypedParkBySlugIncludingRemoved = async (database: Database, slug: string) => {
  return (
    (
      await database
        .select({
          park: parks,
          parkType: parkTypes
        })
        .from(parks)
        .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
        .where(eq(parks.slug, slug))
    )[0] ?? null
  );
};

const listTypedParks = async (
  database: Database,
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {}
) => {
  return database
    .select({
      park: parks,
      parkType: parkTypes
    })
    .from(parks)
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .where(visibleCatalogWhere(options))
    .orderBy(parks.name);
};

const listPublicParkRows = async (database: Database) => {
  return database
    .select({
      areaKm2: parks.areaKm2,
      lengthKm: parks.lengthKm,
      bboxMaxLat: parks.bboxMaxLat,
      bboxMaxLon: parks.bboxMaxLon,
      bboxMinLat: parks.bboxMinLat,
      bboxMinLon: parks.bboxMinLon,
      displayTypeName: parks.displayTypeName,
      establishmentYear: parks.establishmentYear,
      hasMagnet: parks.hasMagnet,
      locationLabel: parks.locationLabel,
      logoKey: parks.logoKey,
      logoUpdatedAt: parks.logoUpdatedAt,
      parkUrl: parks.parkUrl,
      mapKey: parks.mapKey,
      mapUpdatedAt: parks.mapUpdatedAt,
      markerLat: parks.markerLat,
      markerLon: parks.markerLon,
      name: parks.name,
      parkId: parks.id,
      postalCode: parks.postalCode,
      postalOffice: parks.postalOffice,
      slug: parks.slug,
      typeCode: parkTypes.code,
      typeId: parkTypes.id,
      typeName: parkTypes.name,
      typeSlug: parkTypes.slug
    })
    .from(parks)
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .where(visibleCatalogWhere())
    .orderBy(parks.name);
};

const listPublicParkRowsByFilter = async (
  database: Database,
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {}
) => {
  return database
    .select({
      areaKm2: parks.areaKm2,
      lengthKm: parks.lengthKm,
      bboxMaxLat: parks.bboxMaxLat,
      bboxMaxLon: parks.bboxMaxLon,
      bboxMinLat: parks.bboxMinLat,
      bboxMinLon: parks.bboxMinLon,
      displayTypeName: parks.displayTypeName,
      establishmentYear: parks.establishmentYear,
      hasMagnet: parks.hasMagnet,
      locationLabel: parks.locationLabel,
      logoKey: parks.logoKey,
      logoUpdatedAt: parks.logoUpdatedAt,
      mapKey: parks.mapKey,
      mapUpdatedAt: parks.mapUpdatedAt,
      markerLat: parks.markerLat,
      markerLon: parks.markerLon,
      name: parks.name,
      parkId: parks.id,
      parkUrl: parks.parkUrl,
      postalCode: parks.postalCode,
      postalOffice: parks.postalOffice,
      slug: parks.slug,
      typeCode: parkTypes.code,
      typeId: parkTypes.id,
      typeName: parkTypes.name,
      typeSlug: parkTypes.slug
    })
    .from(parks)
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .where(visibleCatalogWhere(options))
    .orderBy(parks.name);
};

const listTripPlannerParkRows = async (database: Database) => {
  return database
    .select({
      bboxMaxLat: parks.bboxMaxLat,
      bboxMaxLon: parks.bboxMaxLon,
      bboxMinLat: parks.bboxMinLat,
      bboxMinLon: parks.bboxMinLon,
      boundaryGeojson: parks.boundaryGeojson,
      displayTypeName: parks.displayTypeName,
      locationLabel: parks.locationLabel,
      markerLat: parks.markerLat,
      markerLon: parks.markerLon,
      name: parks.name,
      parkId: parks.id,
      postalCode: parks.postalCode,
      postalOffice: parks.postalOffice,
      slug: parks.slug,
      typeCode: parkTypes.code,
      typeId: parkTypes.id,
      typeName: parkTypes.name,
      typeSlug: parkTypes.slug
    })
    .from(parks)
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .where(visibleCatalogWhere())
    .orderBy(parks.name);
};

const lightweightParkColumns = {
  bboxMaxLat: parks.bboxMaxLat,
  bboxMaxLon: parks.bboxMaxLon,
  bboxMinLat: parks.bboxMinLat,
  bboxMinLon: parks.bboxMinLon,
  displayTypeName: parks.displayTypeName,
  locationLabel: parks.locationLabel,
  markerLat: parks.markerLat,
  markerLon: parks.markerLon,
  name: parks.name,
  postalCode: parks.postalCode,
  postalOffice: parks.postalOffice,
  removed: parks.removed,
  slug: parks.slug,
  typeCode: parkTypes.code,
  typeId: parkTypes.id,
  typeName: parkTypes.name,
  typeSlug: parkTypes.slug
};

const listLightweightParkRows = async (
  database: Database,
  where: ReturnType<typeof visibleCatalogWhere>
) => {
  return database
    .select(lightweightParkColumns)
    .from(parks)
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .where(where)
    .orderBy(parks.name);
};

const getVisitsForPark = async (database: Database, parkId: number) => {
  const visitRows = await database.query.parkVisits.findMany({
    orderBy: [desc(parkVisits.visitedOn), desc(parkVisits.id)],
    where: and(eq(parkVisits.parkId, parkId), eq(parkVisits.status, 'published'))
  });

  return sortTripAwareVisitRows(visitRows);
};

const getImagesForVisitIds = async (database: Database, visitIds: number[]) => {
  if (visitIds.length === 0) {
    return [];
  }

  return database.query.visitImages.findMany({
    orderBy: [asc(visitImages.displayOrder), asc(visitImages.createdAt)],
    where: inArray(visitImages.visitId, visitIds)
  });
};

const getImagesForTripStopIds = async (database: Database, tripStopIds: number[]) => {
  if (tripStopIds.length === 0) {
    return [];
  }

  return database.query.tripStopImages.findMany({
    orderBy: [asc(tripStopImages.displayOrder), asc(tripStopImages.createdAt)],
    where: inArray(tripStopImages.tripStopId, tripStopIds)
  });
};

const buildVisitImagesByVisitId = async (
  database: Database,
  visitIds: number[],
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const imageRows = await getImagesForVisitIds(database, visitIds);
  const imagesByVisitId = new Map<number, (typeof visitImages.$inferSelect)[]>();

  for (const img of imageRows) {
    const list = imagesByVisitId.get(img.visitId) ?? [];
    list.push(img);
    imagesByVisitId.set(img.visitId, list);
  }

  const visitImagesByVisitId = new Map<number, VisitImage[]>();
  for (const visitId of visitIds) {
    const images = await Promise.all(
      (imagesByVisitId.get(visitId) ?? []).map((img) => toVisitImage(img, getImagePublicUrl))
    );
    visitImagesByVisitId.set(visitId, images);
  }

  return visitImagesByVisitId;
};

export const getYearReviewImageAssetsByVisitId = async (database: Database, visitIds: number[]) => {
  const imageRows = await getImagesForVisitIds(database, visitIds);
  const imageAssetsByVisitId = new Map<number, YearReviewStoryImageAsset[]>();

  for (const image of imageRows) {
    const assets = imageAssetsByVisitId.get(image.visitId) ?? [];
    assets.push({
      alt: null,
      fullHeight: image.fullHeight,
      fullKey: image.fullKey,
      fullWidth: image.fullWidth,
      thumbHeight: image.thumbHeight,
      thumbKey: image.thumbKey,
      thumbWidth: image.thumbWidth
    });
    imageAssetsByVisitId.set(image.visitId, assets);
  }

  return imageAssetsByVisitId;
};

export const getYearReviewTripFeaturedImageAssetsByTripId = async (
  database: Database,
  tripIds: number[]
) => {
  const assets = new Map<number, YearReviewStoryImageAsset>();
  if (tripIds.length === 0) return assets;

  const selections = await database.query.tripFeaturedImages.findMany({
    where: inArray(tripFeaturedImages.tripId, tripIds)
  });
  for (const selection of selections) {
    /* c8 ignore next 20 -- visit-image review assets are covered through the review integration. */
    if (selection.visitImageId !== null) {
      const rows = await database
        .select({
          image: visitImages,
          parkRemoved: isStandaloneParkHidden(),
          tripId: parkVisits.tripId
        })
        .from(visitImages)
        .innerJoin(parkVisits, eq(parkVisits.id, visitImages.visitId))
        .innerJoin(parks, eq(parks.id, parkVisits.parkId))
        .where(eq(visitImages.id, selection.visitImageId));
      const row = rows[0];
      if (row?.tripId === selection.tripId && !row.parkRemoved) {
        assets.set(selection.tripId, {
          alt: null,
          fullHeight: row.image.fullHeight,
          fullKey: row.image.fullKey,
          fullWidth: row.image.fullWidth,
          thumbHeight: row.image.thumbHeight,
          thumbKey: row.image.thumbKey,
          thumbWidth: row.image.thumbWidth
        });
      }
    } else if (selection.tripStopImageId !== null) {
      const rows = await database
        .select({ image: tripStopImages, tripId: tripStops.tripId })
        .from(tripStopImages)
        .innerJoin(tripStops, eq(tripStops.id, tripStopImages.tripStopId))
        .where(eq(tripStopImages.id, selection.tripStopImageId));
      const row = rows[0];
      /* c8 ignore next -- the ownership check is a defensive guard for corrupted selections. */
      if (row?.tripId === selection.tripId) {
        assets.set(selection.tripId, {
          alt: null,
          fullHeight: row.image.fullHeight,
          fullKey: row.image.fullKey,
          fullWidth: row.image.fullWidth,
          thumbHeight: row.image.thumbHeight,
          thumbKey: row.image.thumbKey,
          thumbWidth: row.image.thumbWidth
        });
      }
    }
  }
  return assets;
};

const buildTripStopImagesByTripStopId = async (
  database: Database,
  tripStopIds: number[],
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const imageRows = await getImagesForTripStopIds(database, tripStopIds);
  const imagesByTripStopId = new Map<number, (typeof tripStopImages.$inferSelect)[]>();

  for (const img of imageRows) {
    const list = imagesByTripStopId.get(img.tripStopId) ?? [];
    list.push(img);
    imagesByTripStopId.set(img.tripStopId, list);
  }

  const tripStopImagesByTripStopId = new Map<number, VisitImage[]>();

  for (const tripStopId of tripStopIds) {
    const images = await Promise.all(
      (imagesByTripStopId.get(tripStopId) ?? []).map((img) => toVisitImage(img, getImagePublicUrl))
    );
    tripStopImagesByTripStopId.set(tripStopId, images);
  }

  return tripStopImagesByTripStopId;
};

const getTripStopImageCountsByTripStopId = async (database: DbClient, tripStopIds: number[]) => {
  if (tripStopIds.length === 0) {
    return new Map<number, number>();
  }

  const rows = await database
    .select({
      count: sql<number>`COUNT(${tripStopImages.id})`,
      tripStopId: tripStopImages.tripStopId
    })
    .from(tripStopImages)
    .where(inArray(tripStopImages.tripStopId, tripStopIds))
    .groupBy(tripStopImages.tripStopId);

  return new Map(rows.map((row) => [row.tripStopId, row.count]));
};

const buildVisitTripsByTripId = async (
  database: Database,
  visitRows: (typeof parkVisits.$inferSelect)[],
  includeDrafts: boolean
) => {
  const tripIds = [
    ...new Set(
      visitRows.map((visit) => visit.tripId).filter((tripId): tripId is number => tripId !== null)
    )
  ];

  if (tripIds.length === 0) {
    return new Map<number, TripReference>();
  }

  const tripRows = await database.query.trips.findMany({
    where: and(
      inArray(trips.id, tripIds),
      ...(includeDrafts ? [] : [eq(trips.status, 'published')])
    )
  });

  return new Map(tripRows.map((trip) => [trip.id, toTripReference(trip)]));
};

const buildVisits = async (
  database: Database,
  visitRows: (typeof parkVisits.$inferSelect)[],
  getImagePublicUrl: (key: string) => Promise<string>,
  includeDraftTrips = false
) => {
  const visitIds = visitRows.map((visit) => visit.id);
  const visitImagesByVisitId = await buildVisitImagesByVisitId(
    database,
    visitIds,
    getImagePublicUrl
  );
  const visitTripsByTripId = await buildVisitTripsByTripId(database, visitRows, includeDraftTrips);
  const [trailsByVisitId, areasByVisitId] = await Promise.all([
    getVisitTrails(database, visitIds),
    getVisitAreas(database, visitIds)
  ]);

  return visitRows.map((visit) => {
    const trip = visit.tripId === null ? null : (visitTripsByTripId.get(visit.tripId) ?? null);
    return toVisit(
      visit,
      visitImagesByVisitId.get(visit.id)!,
      trip,
      visit.tripId !== null && trip === null ? null : visit.tripStopOrder,
      trailsByVisitId.get(visit.id) ?? [],
      areasByVisitId.get(visit.id)
    );
  });
};

const toVisitedSummary = (visits: Array<{ visitedOn: string }>) => {
  return {
    lastVisitedOn: visits[0]?.visitedOn ?? null,
    visitCount: visits.length,
    visited: visits.length > 0
  };
};

const getSeasonFromVisitedOn = (visitedOn: string) => {
  const month = Number(visitedOn.slice(5, 7));

  if (month >= 3 && month <= 5) {
    return 'spring';
  }

  if (month >= 6 && month <= 8) {
    return 'summer';
  }

  if (month >= 9 && month <= 11) {
    return 'autumn';
  }

  return 'winter';
};

const countVisitsBySeason = (visits: Array<{ visitedOn: string }>) => {
  const counts = { autumn: 0, spring: 0, summer: 0, winter: 0 };

  for (const visit of visits) {
    counts[getSeasonFromVisitedOn(visit.visitedOn)] += 1;
  }

  return counts;
};

type VisitListingScope = 'public' | 'admin';

const listVisitRowsWithPark = async (database: Database, scope: VisitListingScope) => {
  const visibilityWhere = and(standalonePublicParkWhere(), eq(parkVisits.status, 'published'));
  const visitRows = await database
    .select({
      park: parks,
      visit: parkVisits
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .where(scope === 'public' ? visibilityWhere : undefined)
    .orderBy(desc(parkVisits.visitedOn), desc(parkVisits.id));

  const rowsByVisitId = new Map(visitRows.map((row) => [row.visit.id, row]));

  return sortTripAwareVisitRows(visitRows.map((row) => row.visit)).map(
    (visit) => rowsByVisitId.get(visit.id)!
  );
};

const listPublicVisitRows = async (database: Database) => {
  return database
    .select({
      createdAt: parkVisits.createdAt,
      id: parkVisits.id,
      parkId: parkVisits.parkId,
      parkName: parks.name,
      parkSlug: parks.slug,
      tripId: parkVisits.tripId,
      tripStopOrder: parkVisits.tripStopOrder,
      updatedAt: parkVisits.updatedAt,
      visitedOn: parkVisits.visitedOn
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .where(and(standalonePublicParkWhere(), eq(parkVisits.status, 'published')))
    .orderBy(desc(parkVisits.createdAt), desc(parkVisits.id));
};

const listTripRows = async (database: Database, publicOnly = false): Promise<TripRow[]> => {
  const activeTripVisitStats = database
    .select({
      visitEndVisitedOn: sql<string | null>`MAX(${parkVisits.visitedOn})`.as(
        'visit_end_visited_on'
      ),
      visitStartVisitedOn: sql<string | null>`MIN(${parkVisits.visitedOn})`.as(
        'visit_start_visited_on'
      ),
      tripId: parkVisits.tripId,
      visitCount: sql<number>`COUNT(${parkVisits.id})`.as('visit_count')
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .where(
      publicOnly
        ? and(standalonePublicParkWhere(), eq(parkVisits.status, 'published'))
        : administrativeHistoryParkWhere()
    )
    .groupBy(parkVisits.tripId)
    .as('active_trip_visit_stats');

  const tripStopDateStats = database
    .select({
      stopEndVisitedOn: sql<string | null>`MAX(${tripStops.visitedOn})`.as('stop_end_visited_on'),
      stopStartVisitedOn: sql<string | null>`MIN(${tripStops.visitedOn})`.as(
        'stop_start_visited_on'
      ),
      tripId: tripStops.tripId
    })
    .from(tripStops)
    .groupBy(tripStops.tripId)
    .as('trip_stop_date_stats');

  return database
    .select({
      createdAt: trips.createdAt,
      description: trips.description,
      endVisitedOn: sql<string | null>`CASE
        WHEN ${activeTripVisitStats.visitEndVisitedOn} IS NULL THEN ${tripStopDateStats.stopEndVisitedOn}
        WHEN ${tripStopDateStats.stopEndVisitedOn} IS NULL THEN ${activeTripVisitStats.visitEndVisitedOn}
        WHEN ${activeTripVisitStats.visitEndVisitedOn} >= ${tripStopDateStats.stopEndVisitedOn}
          THEN ${activeTripVisitStats.visitEndVisitedOn}
        ELSE ${tripStopDateStats.stopEndVisitedOn}
      END`,
      id: trips.id,
      name: trips.name,
      slug: trips.slug,
      status: trips.status,
      startingPointLabel: trips.startingPointLabel,
      startingPointLat: trips.startingPointLat,
      startingPointLon: trips.startingPointLon,
      startVisitedOn: sql<string | null>`CASE
        WHEN ${activeTripVisitStats.visitStartVisitedOn} IS NULL THEN ${tripStopDateStats.stopStartVisitedOn}
        WHEN ${tripStopDateStats.stopStartVisitedOn} IS NULL THEN ${activeTripVisitStats.visitStartVisitedOn}
        WHEN ${activeTripVisitStats.visitStartVisitedOn} <= ${tripStopDateStats.stopStartVisitedOn}
          THEN ${activeTripVisitStats.visitStartVisitedOn}
        ELSE ${tripStopDateStats.stopStartVisitedOn}
      END`,
      updatedAt: trips.updatedAt,
      visitCount: sql<number>`COALESCE(${activeTripVisitStats.visitCount}, 0)`
    })
    .from(trips)
    .leftJoin(activeTripVisitStats, eq(activeTripVisitStats.tripId, trips.id))
    .leftJoin(tripStopDateStats, eq(tripStopDateStats.tripId, trips.id))
    .orderBy(asc(trips.name), asc(trips.id));
};

const listPublicTripRows = async (database: Database): Promise<TripRow[]> => {
  const rows = await listTripRows(database, true);
  return rows.filter((row) => row.status === 'published');
};

const listTripArchiveRows = async (
  database: Database,
  limit: number,
  cursor: TripArchiveCursor | null
): Promise<TripArchiveRow[]> => {
  const activeTripVisitStats = database
    .select({
      visitEndVisitedOn: sql<string | null>`MAX(${parkVisits.visitedOn})`.as(
        'archive_visit_end_visited_on'
      ),
      visitStartVisitedOn: sql<string | null>`MIN(${parkVisits.visitedOn})`.as(
        'archive_visit_start_visited_on'
      ),
      tripId: parkVisits.tripId,
      visitCount: sql<number>`COUNT(${parkVisits.id})`.as('archive_visit_count')
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .where(and(standalonePublicParkWhere(), eq(parkVisits.status, 'published')))
    .groupBy(parkVisits.tripId)
    .as('archive_active_trip_visit_stats');

  const tripStopStats = database
    .select({
      stopCount: sql<number>`COUNT(${tripStops.id})`.as('archive_stop_count'),
      stopEndVisitedOn: sql<string | null>`MAX(${tripStops.visitedOn})`.as(
        'archive_stop_end_visited_on'
      ),
      stopStartVisitedOn: sql<string | null>`MIN(${tripStops.visitedOn})`.as(
        'archive_stop_start_visited_on'
      ),
      tripId: tripStops.tripId
    })
    .from(tripStops)
    .groupBy(tripStops.tripId)
    .as('archive_trip_stop_stats');

  const startVisitedOn = sql<string | null>`CASE
    WHEN ${activeTripVisitStats.visitStartVisitedOn} IS NULL THEN ${tripStopStats.stopStartVisitedOn}
    WHEN ${tripStopStats.stopStartVisitedOn} IS NULL THEN ${activeTripVisitStats.visitStartVisitedOn}
    WHEN ${activeTripVisitStats.visitStartVisitedOn} <= ${tripStopStats.stopStartVisitedOn}
      THEN ${activeTripVisitStats.visitStartVisitedOn}
    ELSE ${tripStopStats.stopStartVisitedOn}
  END`;
  const createdAtAfterCursor = (archiveCursor: TripArchiveCursor) =>
    or(
      lt(trips.createdAt, archiveCursor.createdAt),
      and(eq(trips.createdAt, archiveCursor.createdAt), lt(trips.id, archiveCursor.id))
    );
  const cursorWhere = cursor
    ? cursor.startVisitedOn === null
      ? and(isNull(startVisitedOn), createdAtAfterCursor(cursor))
      : or(
          lt(startVisitedOn, cursor.startVisitedOn),
          isNull(startVisitedOn),
          and(eq(startVisitedOn, cursor.startVisitedOn), createdAtAfterCursor(cursor))
        )
    : undefined;

  return database
    .select({
      createdAt: trips.createdAt,
      description: trips.description,
      endVisitedOn: sql<string | null>`CASE
        WHEN ${activeTripVisitStats.visitEndVisitedOn} IS NULL THEN ${tripStopStats.stopEndVisitedOn}
        WHEN ${tripStopStats.stopEndVisitedOn} IS NULL THEN ${activeTripVisitStats.visitEndVisitedOn}
        WHEN ${activeTripVisitStats.visitEndVisitedOn} >= ${tripStopStats.stopEndVisitedOn}
          THEN ${activeTripVisitStats.visitEndVisitedOn}
        ELSE ${tripStopStats.stopEndVisitedOn}
      END`,
      id: trips.id,
      name: trips.name,
      slug: trips.slug,
      status: trips.status,
      startVisitedOn,
      startingPointLabel: trips.startingPointLabel,
      startingPointLat: trips.startingPointLat,
      startingPointLon: trips.startingPointLon,
      stopCount: sql<number>`COALESCE(${tripStopStats.stopCount}, 0)`,
      updatedAt: trips.updatedAt,
      visitCount: sql<number>`COALESCE(${activeTripVisitStats.visitCount}, 0)`
    })
    .from(trips)
    .leftJoin(activeTripVisitStats, eq(activeTripVisitStats.tripId, trips.id))
    .leftJoin(tripStopStats, eq(tripStopStats.tripId, trips.id))
    .where(
      cursorWhere ? and(eq(trips.status, 'published'), cursorWhere) : eq(trips.status, 'published')
    )
    .orderBy(desc(startVisitedOn), desc(trips.createdAt), desc(trips.id))
    .limit(limit) as Promise<TripArchiveRow[]>;
};

const listTripStopRowsByTripId = async (database: Database, tripId: number) => {
  return database.query.tripStops.findMany({
    orderBy: [asc(tripStops.tripStopOrder), asc(tripStops.id)],
    where: eq(tripStops.tripId, tripId)
  });
};

const listTripRouteWaypointRowsByTripId = async (database: Database, tripId: number) => {
  return database.query.tripRouteWaypoints.findMany({
    orderBy: [asc(tripRouteWaypoints.tripStopOrder), asc(tripRouteWaypoints.id)],
    where: eq(tripRouteWaypoints.tripId, tripId)
  });
};

const listTripDetailVisitRowsByTripId = async (
  database: Database,
  tripId: number
): Promise<TripDetailVisitRow[]> => {
  return database
    .select({
      author: parkVisits.author,
      createdAt: parkVisits.createdAt,
      excludeFromRoute: parkVisits.excludeFromRoute,
      id: parkVisits.id,
      locationLat: parkVisits.locationLat,
      locationLon: parkVisits.locationLon,
      note: parkVisits.note,
      parkName: parks.name,
      parkSlug: parks.slug,
      additionalAreas: parkVisits.additionalAreas,
      additionalTrails: parkVisits.additionalTrails,
      route: parkVisits.route,
      tripStopOrder: parkVisits.tripStopOrder,
      updatedAt: parkVisits.updatedAt,
      visitedOn: parkVisits.visitedOn
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .where(and(eq(parkVisits.tripId, tripId), administrativeHistoryParkWhere()))
    .orderBy(asc(parkVisits.tripStopOrder), asc(parkVisits.id)) as Promise<TripDetailVisitRow[]>;
};

const listPublicTripDetailVisitRowsByTripId = async (
  database: Database,
  tripId: number,
  includeDrafts = false
): Promise<PublicTripDetailVisitRow[]> => {
  return database
    .select({
      author: parkVisits.author,
      createdAt: parkVisits.createdAt,
      displayTypeName: parks.displayTypeName,
      excludeFromRoute: parkVisits.excludeFromRoute,
      id: parkVisits.id,
      imageCount: sql<number>`COUNT(${visitImages.id})`,
      locationLat: parkVisits.locationLat,
      locationLon: parkVisits.locationLon,
      markerLat: parks.markerLat,
      markerLon: parks.markerLon,
      note: parkVisits.note,
      parkName: parks.name,
      parkSlug: parks.slug,
      additionalAreas: parkVisits.additionalAreas,
      additionalTrails: parkVisits.additionalTrails,
      route: parkVisits.route,
      tripStopOrder: parkVisits.tripStopOrder,
      typeName: parkTypes.name,
      updatedAt: parkVisits.updatedAt,
      visitedOn: parkVisits.visitedOn
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .leftJoin(visitImages, eq(visitImages.visitId, parkVisits.id))
    .where(
      and(
        eq(parkVisits.tripId, tripId),
        ...(includeDrafts ? [] : [eq(parkVisits.status, 'published')]),
        includeDrafts ? administrativeHistoryParkWhere() : standalonePublicParkWhere()
      )
    )
    .groupBy(
      parkVisits.id,
      parkVisits.author,
      parkVisits.createdAt,
      parkVisits.excludeFromRoute,
      parkVisits.locationLat,
      parkVisits.locationLon,
      parkVisits.note,
      parkVisits.additionalAreas,
      parkVisits.additionalTrails,
      parkVisits.route,
      parkVisits.tripStopOrder,
      parkVisits.updatedAt,
      parkVisits.visitedOn,
      parks.displayTypeName,
      parks.markerLat,
      parks.markerLon,
      parks.name,
      parks.slug,
      parkTypes.name
    )
    .orderBy(asc(parkVisits.tripStopOrder), asc(parkVisits.id)) as Promise<
    PublicTripDetailVisitRow[]
  >;
};

const listVisitTimelineRows = async (database: Database): Promise<VisitTimelineRow[]> => {
  return database
    .select({
      createdAt: parkVisits.createdAt,
      displayTypeName: parks.displayTypeName,
      id: parkVisits.id,
      imageCount: sql<number>`COUNT(${visitImages.id})`,
      parkHasMagnet: parks.hasMagnet,
      parkName: parks.name,
      parkSlug: parks.slug,
      additionalAreas: parkVisits.additionalAreas,
      additionalTrails: parkVisits.additionalTrails,
      route: parkVisits.route,
      tripId: trips.id,
      tripName: trips.name,
      tripSlug: trips.slug,
      tripStopOrder: sql<
        number | null
      >`CASE WHEN ${trips.id} IS NULL THEN NULL ELSE ${parkVisits.tripStopOrder} END`,
      typeName: parkTypes.name,
      typeSlug: parkTypes.slug,
      visitedOn: parkVisits.visitedOn
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .leftJoin(trips, and(eq(parkVisits.tripId, trips.id), eq(trips.status, 'published')))
    .leftJoin(visitImages, eq(visitImages.visitId, parkVisits.id))
    .where(and(visibleCatalogWhere(), eq(parkVisits.status, 'published')))
    .groupBy(
      parkVisits.id,
      parkVisits.createdAt,
      parkVisits.additionalAreas,
      parkVisits.additionalTrails,
      parkVisits.route,
      parkVisits.tripId,
      parkVisits.tripStopOrder,
      parkVisits.visitedOn,
      parks.displayTypeName,
      parks.hasMagnet,
      parks.name,
      parks.slug,
      trips.id,
      trips.name,
      trips.slug,
      parkTypes.name,
      parkTypes.slug
    )
    .orderBy(desc(parkVisits.visitedOn), desc(parkVisits.createdAt), desc(parkVisits.id));
};

type TripOrderedItemRef = {
  id: number;
  kind: 'route-waypoint' | 'stop' | 'visit';
};

type TripOrderedItemRecord = {
  tripId: number | null;
  tripStopOrder: number | null;
} & TripOrderedItemRef;

const getTripItemCount = async (database: DbClient, tripId: number, excludeVisitId?: number) => {
  const visitWhere =
    excludeVisitId !== undefined
      ? and(eq(parkVisits.tripId, tripId), sql`${parkVisits.id} <> ${excludeVisitId}`)
      : eq(parkVisits.tripId, tripId);

  const [visitRows, tripStopRows, routeWaypointRows] = await Promise.all([
    database
      .select({
        count: sql<number>`COUNT(*)`
      })
      .from(parkVisits)
      .where(visitWhere),
    database
      .select({
        count: sql<number>`COUNT(*)`
      })
      .from(tripStops)
      .where(eq(tripStops.tripId, tripId)),
    database
      .select({
        count: sql<number>`COUNT(*)`
      })
      .from(tripRouteWaypoints)
      .where(eq(tripRouteWaypoints.tripId, tripId))
  ]);

  return (
    Number(visitRows[0]!.count) +
    Number(tripStopRows[0]!.count) +
    Number(routeWaypointRows[0]!.count)
  );
};

const normalizeTripStopOrder = (requestedOrder: number | undefined, maxOrder: number) => {
  if (requestedOrder === undefined) {
    return maxOrder;
  }

  return Math.min(Math.max(requestedOrder, 1), maxOrder);
};

const shiftTripStopOrdersUpFrom = async (
  database: DbClient,
  tripId: number,
  fromOrder: number,
  timestamp: string
) => {
  await Promise.all([
    database
      .update(parkVisits)
      .set({
        tripStopOrder: sql`${parkVisits.tripStopOrder} + 1`,
        updatedAt: timestamp
      })
      .where(and(eq(parkVisits.tripId, tripId), gte(parkVisits.tripStopOrder, fromOrder))),
    database
      .update(tripStops)
      .set({
        tripStopOrder: sql`${tripStops.tripStopOrder} + 1`,
        updatedAt: timestamp
      })
      .where(and(eq(tripStops.tripId, tripId), gte(tripStops.tripStopOrder, fromOrder))),
    database
      .update(tripRouteWaypoints)
      .set({
        tripStopOrder: sql`${tripRouteWaypoints.tripStopOrder} + 1`,
        updatedAt: timestamp
      })
      .where(
        and(eq(tripRouteWaypoints.tripId, tripId), gte(tripRouteWaypoints.tripStopOrder, fromOrder))
      )
  ]);
};

const closeTripStopOrderGap = async (
  database: DbClient,
  tripId: number,
  removedOrder: number,
  timestamp: string
) => {
  await Promise.all([
    database
      .update(parkVisits)
      .set({
        tripStopOrder: sql`${parkVisits.tripStopOrder} - 1`,
        updatedAt: timestamp
      })
      .where(and(eq(parkVisits.tripId, tripId), gt(parkVisits.tripStopOrder, removedOrder))),
    database
      .update(tripStops)
      .set({
        tripStopOrder: sql`${tripStops.tripStopOrder} - 1`,
        updatedAt: timestamp
      })
      .where(and(eq(tripStops.tripId, tripId), gt(tripStops.tripStopOrder, removedOrder))),
    database
      .update(tripRouteWaypoints)
      .set({
        tripStopOrder: sql`${tripRouteWaypoints.tripStopOrder} - 1`,
        updatedAt: timestamp
      })
      .where(
        and(
          eq(tripRouteWaypoints.tripId, tripId),
          gt(tripRouteWaypoints.tripStopOrder, removedOrder)
        )
      )
  ]);
};

const resolveCreateTripStopOrder = async (
  database: DbClient,
  tripId: number | null,
  requestedOrder: number | undefined,
  timestamp: string
) => {
  if (tripId === null) {
    if (requestedOrder !== undefined) {
      throw new RepositoryValidationError('Trip stop order requires an assigned trip.');
    }

    return null;
  }

  const tripItemCount = await getTripItemCount(database, tripId);
  const nextOrder = normalizeTripStopOrder(requestedOrder, tripItemCount + 1);

  if (nextOrder <= tripItemCount) {
    await shiftTripStopOrdersUpFrom(database, tripId, nextOrder, timestamp);
  }

  return nextOrder;
};

const resolveUpdatedTripStopOrder = async (
  database: DbClient,
  existingItem: TripOrderedItemRecord,
  nextTripId: number | null,
  requestedOrder: number | undefined,
  timestamp: string,
  existingVisitId?: number
) => {
  const currentTripId = existingItem.tripId;
  const currentOrder = existingItem.tripStopOrder;

  if (nextTripId === null) {
    if (requestedOrder !== undefined) {
      throw new RepositoryValidationError('Trip stop order requires an assigned trip.');
    }

    if (currentTripId !== null && currentOrder !== null) {
      await closeTripStopOrderGap(database, currentTripId, currentOrder, timestamp);
    }

    return null;
  }

  if (currentTripId === null || currentTripId !== nextTripId) {
    if (currentTripId !== null && currentOrder !== null) {
      await closeTripStopOrderGap(database, currentTripId, currentOrder, timestamp);
    }

    const nextTripItemCount = await getTripItemCount(database, nextTripId);
    const nextOrder = normalizeTripStopOrder(requestedOrder, nextTripItemCount + 1);

    if (nextOrder <= nextTripItemCount) {
      await shiftTripStopOrdersUpFrom(database, nextTripId, nextOrder, timestamp);
    }

    return nextOrder;
  }

  if (requestedOrder === undefined) {
    if (currentOrder !== null) {
      return currentOrder;
    }

    const nextTripItemCount = await getTripItemCount(database, nextTripId, existingVisitId);
    return nextTripItemCount + 1;
  }

  const tripItemCount = await getTripItemCount(database, nextTripId);
  const nextOrder = normalizeTripStopOrder(requestedOrder, tripItemCount);

  if (currentOrder === null) {
    await shiftTripStopOrdersUpFrom(database, nextTripId, nextOrder, timestamp);
    return nextOrder;
  }

  if (nextOrder === currentOrder) {
    return currentOrder;
  }

  if (nextOrder < currentOrder) {
    await Promise.all([
      database
        .update(parkVisits)
        .set({
          tripStopOrder: sql`${parkVisits.tripStopOrder} + 1`,
          updatedAt: timestamp
        })
        .where(
          and(
            eq(parkVisits.tripId, nextTripId),
            gte(parkVisits.tripStopOrder, nextOrder),
            lt(parkVisits.tripStopOrder, currentOrder)
          )
        ),
      database
        .update(tripStops)
        .set({
          tripStopOrder: sql`${tripStops.tripStopOrder} + 1`,
          updatedAt: timestamp
        })
        .where(
          and(
            eq(tripStops.tripId, nextTripId),
            gte(tripStops.tripStopOrder, nextOrder),
            lt(tripStops.tripStopOrder, currentOrder)
          )
        ),
      database
        .update(tripRouteWaypoints)
        .set({
          tripStopOrder: sql`${tripRouteWaypoints.tripStopOrder} + 1`,
          updatedAt: timestamp
        })
        .where(
          and(
            eq(tripRouteWaypoints.tripId, nextTripId),
            gte(tripRouteWaypoints.tripStopOrder, nextOrder),
            lt(tripRouteWaypoints.tripStopOrder, currentOrder)
          )
        )
    ]);
  } else {
    await Promise.all([
      database
        .update(parkVisits)
        .set({
          tripStopOrder: sql`${parkVisits.tripStopOrder} - 1`,
          updatedAt: timestamp
        })
        .where(
          and(
            eq(parkVisits.tripId, nextTripId),
            gt(parkVisits.tripStopOrder, currentOrder),
            lte(parkVisits.tripStopOrder, nextOrder)
          )
        ),
      database
        .update(tripStops)
        .set({
          tripStopOrder: sql`${tripStops.tripStopOrder} - 1`,
          updatedAt: timestamp
        })
        .where(
          and(
            eq(tripStops.tripId, nextTripId),
            gt(tripStops.tripStopOrder, currentOrder),
            lte(tripStops.tripStopOrder, nextOrder)
          )
        ),
      database
        .update(tripRouteWaypoints)
        .set({
          tripStopOrder: sql`${tripRouteWaypoints.tripStopOrder} - 1`,
          updatedAt: timestamp
        })
        .where(
          and(
            eq(tripRouteWaypoints.tripId, nextTripId),
            gt(tripRouteWaypoints.tripStopOrder, currentOrder),
            lte(tripRouteWaypoints.tripStopOrder, nextOrder)
          )
        )
    ]);
  }

  return nextOrder;
};

export const bumpPublicVisitDataVersion = async (database: DbClient, updatedAt: string) => {
  await database
    .insert(publicDataVersions)
    .values({
      key: PUBLIC_VISIT_DATA_VERSION_KEY,
      updatedAt,
      version: 1
    })
    .onConflictDoUpdate({
      set: {
        updatedAt,
        version: sql`${publicDataVersions.version} + 1`
      },
      target: publicDataVersions.key
    });
};

const getPublicVisitDataVersionRecord = async (database: Database) => {
  const rows = await buildPublicVisitDataVersionRecordQuery(database);

  return rows[0] ?? null;
};

const toPublishedYearReviewShare = (
  row: typeof yearReviewShares.$inferSelect
): PublishedYearReviewShare => ({
  generatedAt: row.generatedAt,
  publishedAt: row.publishedAt,
  shareId: row.shareId,
  story: JSON.parse(row.storyJson) as YearReviewStory,
  updatedAt: row.updatedAt,
  year: row.year
});

const toPublishedDateRangeReviewShare = (
  row: typeof dateRangeReviewShares.$inferSelect
): PublishedDateRangeReviewShare => ({
  endDate: row.endDate,
  generatedAt: row.generatedAt,
  name: row.name,
  overviewSlug: row.overviewSlug,
  publishedAt: row.publishedAt,
  shareId: row.shareId,
  startDate: row.startDate,
  story: JSON.parse(row.storyJson) as DateRangeReviewStory,
  updatedAt: row.updatedAt
});

const buildPublicVisitDataVersionRecordQuery = (database: Database) => {
  return database
    .select({
      updatedAt: publicDataVersions.updatedAt,
      version: publicDataVersions.version
    })
    .from(publicDataVersions)
    .where(eq(publicDataVersions.key, PUBLIC_VISIT_DATA_VERSION_KEY))
    .limit(1);
};

export const getPublishedYearReviewShareByYear = async (database: Database, year: number) => {
  const row =
    (
      await database.select().from(yearReviewShares).where(eq(yearReviewShares.year, year)).limit(1)
    )[0] ?? null;

  return row ? toPublishedYearReviewShare(row) : null;
};

export const getPublishedYearReviewShareByShareId = async (database: Database, shareId: string) => {
  const row =
    (
      await database
        .select()
        .from(yearReviewShares)
        .where(eq(yearReviewShares.shareId, shareId))
        .limit(1)
    )[0] ?? null;

  return row ? toPublishedYearReviewShare(row) : null;
};

export const getPublishedDateRangeReviewShareByName = async (database: Database, name: string) => {
  const overviewSlug = createSlug(normalizeDateRangeReviewName(name), 'overview');
  const row =
    (
      await database
        .select()
        .from(dateRangeReviewShares)
        .where(eq(dateRangeReviewShares.overviewSlug, overviewSlug))
        .limit(1)
    )[0] ?? null;

  return row ? toPublishedDateRangeReviewShare(row) : null;
};

export const getPublishedDateRangeReviewShareByShareId = async (
  database: Database,
  shareId: string
) => {
  const row =
    (
      await database
        .select()
        .from(dateRangeReviewShares)
        .where(eq(dateRangeReviewShares.shareId, shareId))
        .limit(1)
    )[0] ?? null;

  return row ? toPublishedDateRangeReviewShare(row) : null;
};

export const listPublishedDateRangeReviewShares = async (database: Database) => {
  const rows = await database
    .select()
    .from(dateRangeReviewShares)
    .orderBy(desc(dateRangeReviewShares.publishedAt), desc(dateRangeReviewShares.id));

  return rows.map(toPublishedDateRangeReviewShare);
};

export const publishYearReviewShare = async (
  database: Database,
  input: {
    generatedAt: string;
    publishedAt: string;
    shareId: string;
    story: YearReviewStory;
    updatedAt: string;
    year: number;
  }
) => {
  await database
    .insert(yearReviewShares)
    .values({
      createdAt: input.updatedAt,
      generatedAt: input.generatedAt,
      publishedAt: input.publishedAt,
      shareId: input.shareId,
      storyJson: JSON.stringify(input.story),
      updatedAt: input.updatedAt,
      year: input.year
    })
    .onConflictDoUpdate({
      set: {
        generatedAt: input.generatedAt,
        publishedAt: input.publishedAt,
        shareId: input.shareId,
        storyJson: JSON.stringify(input.story),
        updatedAt: input.updatedAt
      },
      target: yearReviewShares.year
    });

  return (await getPublishedYearReviewShareByYear(database, input.year))!;
};

export const publishDateRangeReviewShare = async (
  database: Database,
  input: {
    endDate: string;
    generatedAt: string;
    name: string;
    publishedAt: string;
    shareId: string;
    startDate: string;
    story: DateRangeReviewStory;
    updatedAt: string;
  }
) => {
  const name = normalizeDateRangeReviewName(input.name);
  const overviewSlug = createSlug(name, 'overview');

  await database
    .insert(dateRangeReviewShares)
    .values({
      createdAt: input.updatedAt,
      endDate: input.endDate,
      generatedAt: input.generatedAt,
      name,
      overviewSlug,
      publishedAt: input.publishedAt,
      shareId: input.shareId,
      startDate: input.startDate,
      storyJson: JSON.stringify(input.story),
      updatedAt: input.updatedAt
    })
    .onConflictDoUpdate({
      set: {
        endDate: input.endDate,
        generatedAt: input.generatedAt,
        name,
        publishedAt: input.publishedAt,
        shareId: input.shareId,
        startDate: input.startDate,
        storyJson: JSON.stringify(input.story),
        updatedAt: input.updatedAt
      },
      target: dateRangeReviewShares.overviewSlug
    });

  return (await getPublishedDateRangeReviewShareByName(database, name))!;
};

export const updatePublishedDateRangeReviewShareByShareId = async (
  database: Database,
  input: {
    endDate: string;
    generatedAt: string;
    name: string;
    publishedAt: string;
    shareId: string;
    startDate: string;
    story: DateRangeReviewStory;
    updatedAt: string;
  }
) => {
  const name = normalizeDateRangeReviewName(input.name);
  const overviewSlug = createSlug(name, 'overview');

  const result = await database
    .update(dateRangeReviewShares)
    .set({
      endDate: input.endDate,
      generatedAt: input.generatedAt,
      name,
      overviewSlug,
      publishedAt: input.publishedAt,
      startDate: input.startDate,
      storyJson: JSON.stringify(input.story),
      updatedAt: input.updatedAt
    })
    .where(eq(dateRangeReviewShares.shareId, input.shareId));

  if (Number(result.rowsAffected ?? 0) === 0) {
    return null;
  }

  return await getPublishedDateRangeReviewShareByShareId(database, input.shareId);
};

export const unpublishYearReviewShare = async (database: Database, year: number) => {
  const result = await database.delete(yearReviewShares).where(eq(yearReviewShares.year, year));
  return Number(result.rowsAffected ?? 0) > 0;
};

export const unpublishDateRangeReviewShare = async (database: Database, name: string) => {
  const overviewSlug = createSlug(normalizeDateRangeReviewName(name), 'overview');
  const result = await database
    .delete(dateRangeReviewShares)
    .where(eq(dateRangeReviewShares.overviewSlug, overviewSlug));
  return Number(result.rowsAffected ?? 0) > 0;
};

export const unpublishDateRangeReviewShareByShareId = async (
  database: Database,
  shareId: string
) => {
  const result = await database
    .delete(dateRangeReviewShares)
    .where(eq(dateRangeReviewShares.shareId, shareId));
  return Number(result.rowsAffected ?? 0) > 0;
};

const getVisitRowWithParkById = async (
  database: Database,
  visitId: number,
  includeHidden = false
) => {
  return (
    (
      await database
        .select({
          park: parks,
          visit: parkVisits
        })
        .from(parkVisits)
        .innerJoin(parks, eq(parkVisits.parkId, parks.id))
        .where(
          and(eq(parkVisits.id, visitId), includeHidden ? undefined : standalonePublicParkWhere())
        )
    )[0] ?? null
  );
};

const buildVisitWithPark = async (
  database: Database,
  row: VisitRowWithPark,
  getImagePublicUrl: (key: string) => Promise<string>,
  includeDraftTrips = false
) => {
  const [visit] = await buildVisits(database, [row.visit], getImagePublicUrl, includeDraftTrips);

  return {
    ...visit!,
    park: {
      name: row.park.name,
      slug: row.park.slug
    }
  };
};

const ADMIN_VISIT_BATCH_SIZE = 500;

const buildAdminVisitsWithPark = async (
  database: Database,
  rows: VisitRowWithPark[],
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const visitRows = rows.map((row) => row.visit);
  const visits = await buildVisits(database, visitRows, getImagePublicUrl, true);
  const tripIds = [
    ...new Set(visitRows.map((visit) => visit.tripId).filter((tripId) => tripId !== null))
  ];
  const tripRows =
    tripIds.length > 0
      ? await database
          .select({ id: trips.id, status: trips.status })
          .from(trips)
          .where(inArray(trips.id, tripIds))
      : [];
  const tripStatusesById = new Map(tripRows.map((trip) => [trip.id, trip.status]));

  return visits.map((visit, index) => {
    const row = rows[index]!;
    const tripStatus =
      row.visit.tripId === null ? undefined : tripStatusesById.get(row.visit.tripId);

    return {
      ...visit,
      park: {
        name: row.park.name,
        slug: row.park.slug
      },
      trip: visit.trip && tripStatus ? { ...visit.trip, status: tripStatus } : null
    };
  });
};

const buildAdminVisitsWithParkInBatches = async (
  database: Database,
  rows: VisitRowWithPark[],
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const visits = [];

  for (let offset = 0; offset < rows.length; offset += ADMIN_VISIT_BATCH_SIZE) {
    const batch = rows.slice(offset, offset + ADMIN_VISIT_BATCH_SIZE);
    visits.push(...(await buildAdminVisitsWithPark(database, batch, getImagePublicUrl)));
  }

  return visits;
};

export const getParkVisitsBySlug = async (
  database: Database,
  slug: string,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const park = await getParkRecordBySlug(database, slug);

  if (!park) {
    return null;
  }

  const visitRows = await getVisitsForPark(database, park.id);
  const visits = await buildVisits(database, visitRows, getImagePublicUrl);

  return {
    visitedSummary: toVisitedSummary(visits),
    visits
  };
};

export const getAdminParkVisitsBySlug = async (
  database: Database,
  slug: string,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const park = await findParkRecordBySlugIncludingRemoved(database, slug);

  if (!park) {
    return null;
  }

  const rows = await database
    .select({ park: parks, visit: parkVisits })
    .from(parkVisits)
    .innerJoin(parks, eq(parkVisits.parkId, parks.id))
    .where(eq(parks.id, park.id))
    .orderBy(desc(parkVisits.visitedOn), desc(parkVisits.id));

  return buildAdminVisitsWithParkInBatches(database, rows, getImagePublicUrl);
};

export const getPublicTripVisitImagesBySlug = async (
  database: Database,
  slug: string,
  visitId: number,
  limit: number,
  offset: number,
  getImagePublicUrl: (key: string) => Promise<string>,
  options: { includeDrafts?: boolean; tripId?: number } = {}
) => {
  const visit = await database
    .select({ id: parkVisits.id })
    .from(parkVisits)
    .innerJoin(trips, eq(trips.id, parkVisits.tripId))
    .innerJoin(parks, eq(parks.id, parkVisits.parkId))
    .where(
      and(
        options.tripId === undefined ? eq(trips.slug, slug) : eq(trips.id, options.tripId),
        ...(options.includeDrafts === true ? [] : [eq(trips.status, 'published')]),
        eq(parkVisits.id, visitId),
        ...(options.includeDrafts === true ? [] : [eq(parkVisits.status, 'published')]),
        options.includeDrafts === true
          ? administrativeHistoryParkWhere()
          : standalonePublicParkWhere()
      )
    )
    .limit(1);

  if (!visit[0]) {
    return null;
  }

  const rows = await database
    .select()
    .from(visitImages)
    .where(eq(visitImages.visitId, visitId))
    .orderBy(asc(visitImages.displayOrder), asc(visitImages.createdAt), asc(visitImages.id))
    .limit(limit + 1)
    .offset(offset);
  const page = rows.slice(0, limit);

  return {
    images: await Promise.all(page.map((row) => toVisitImage(row, getImagePublicUrl))),
    nextOffset: rows.length > limit ? offset + limit : null
  };
};

export const getPublicTripStopImagesBySlug = async (
  database: Database,
  slug: string,
  tripStopId: number,
  limit: number,
  offset: number,
  getImagePublicUrl: (key: string) => Promise<string>,
  options: { includeDrafts?: boolean; tripId?: number } = {}
) => {
  const stop = await database
    .select({ id: tripStops.id })
    .from(tripStops)
    .innerJoin(trips, eq(trips.id, tripStops.tripId))
    .where(
      and(
        options.tripId === undefined ? eq(trips.slug, slug) : eq(trips.id, options.tripId),
        ...(options.includeDrafts === true ? [] : [eq(trips.status, 'published')]),
        eq(tripStops.id, tripStopId)
      )
    )
    .limit(1);

  if (!stop[0]) {
    return null;
  }

  const rows = await database
    .select()
    .from(tripStopImages)
    .where(eq(tripStopImages.tripStopId, tripStopId))
    .orderBy(
      asc(tripStopImages.displayOrder),
      asc(tripStopImages.createdAt),
      asc(tripStopImages.id)
    )
    .limit(limit + 1)
    .offset(offset);
  const page = rows.slice(0, limit);

  return {
    images: await Promise.all(page.map((row) => toVisitImage(row, getImagePublicUrl))),
    nextOffset: rows.length > limit ? offset + limit : null
  };
};

export const findPublicMediaKey = async (database: Database, key: string) => {
  const publicVisitImage = await database
    .select({ fullKey: visitImages.fullKey, thumbKey: visitImages.thumbKey })
    .from(visitImages)
    .innerJoin(parkVisits, eq(parkVisits.id, visitImages.visitId))
    .innerJoin(parks, eq(parks.id, parkVisits.parkId))
    .where(
      and(
        standalonePublicParkWhere(),
        eq(parkVisits.status, 'published'),
        or(eq(visitImages.fullKey, key), eq(visitImages.thumbKey, key))
      )
    )
    .limit(1);

  if (publicVisitImage[0]) {
    return key;
  }

  const publicTripStopImage = await database
    .select({ fullKey: tripStopImages.fullKey, thumbKey: tripStopImages.thumbKey })
    .from(tripStopImages)
    .innerJoin(tripStops, eq(tripStops.id, tripStopImages.tripStopId))
    .innerJoin(trips, eq(trips.id, tripStops.tripId))
    .where(
      and(
        eq(trips.status, 'published'),
        or(eq(tripStopImages.fullKey, key), eq(tripStopImages.thumbKey, key))
      )
    )
    .limit(1);

  if (publicTripStopImage[0]) {
    return key;
  }

  const publicParkMap = await database
    .select({ mapKey: parks.mapKey })
    .from(parks)
    .where(and(eq(parks.mapKey, key), standalonePublicParkWhere()))
    .limit(1);

  return publicParkMap[0]?.mapKey ?? null;
};

export const syncParkTypes = async (database: DbClient) => {
  await database
    .insert(parkTypes)
    .values([...supportedParkTypes])
    .onConflictDoUpdate({
      set: {
        code: sql`excluded.code`,
        name: sql`excluded.name`,
        slug: sql`excluded.slug`
      },
      target: parkTypes.id
    });
};

export const createImportRun = async (
  database: DbClient,
  values: typeof importRuns.$inferInsert
) => {
  const row = (
    await database.insert(importRuns).values(values).returning({
      id: importRuns.id
    })
  )[0]!;

  return row.id;
};

export const listExistingParksByLipasIds = async (database: Database, lipasIds: number[]) => {
  if (lipasIds.length === 0) {
    return [];
  }

  return database.query.parks.findMany({
    columns: {
      lipasId: true,
      slug: true,
      importedSlug: true,
      bboxMinLon: true,
      bboxMinLat: true,
      bboxMaxLon: true,
      bboxMaxLat: true,
      importedMarkerLon: true,
      importedMarkerLat: true,
      markerLon: true,
      markerLat: true,
      lengthKm: true,
      importedLengthKm: true
    },
    where: and(inArray(parks.lipasId, lipasIds), eq(parks.managedByLipasImport, true))
  });
};

export const listParks = async (
  database: Database,
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {},
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  return Promise.all(
    (await listTypedParks(database, options)).map((row) =>
      toPark(row, getLogoPublicUrl, getMapPublicUrl)
    )
  );
};

export const listPublicParks = async (
  database: Database,
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {},
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  return Promise.all(
    (await listPublicParkRowsByFilter(database, options)).map((row) =>
      toPublicPark(row, getLogoPublicUrl, getMapPublicUrl)
    )
  );
};

export const listRemovedParks = async (
  database: Database,
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  const rows = await database
    .select({
      park: parks,
      parkType: parkTypes
    })
    .from(parks)
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .where(removedCatalogWhere())
    .orderBy(parks.name);

  return Promise.all(
    rows.map(async (row) =>
      withOptionalDisplayTypeName(row.park, {
        address: toAddress(row.park.locationLabel, row.park.postalCode, row.park.postalOffice),
        areaKm2: row.park.areaKm2,
        lengthKm: row.park.lengthKm,
        boundingBox: toBoundingBox(row.park),
        catalogStatus: row.park.catalogStatus as 'active' | 'inactive',
        establishmentYear: row.park.establishmentYear,
        hasMagnet: row.park.hasMagnet,
        logo: await toLogo(row.park.logoKey, row.park.logoUpdatedAt, getLogoPublicUrl),
        parkUrl: row.park.parkUrl,
        map: await toMap(row.park.mapKey, row.park.mapUpdatedAt, getMapPublicUrl),
        markerPoint: toMarkerPoint(row.park),
        name: row.park.name,
        ...toRawLocationFields(row.park.locationLabel, row.park.postalCode, row.park.postalOffice),
        removed: true as const,
        slug: row.park.slug,
        category: toParkCategory(row.parkType.slug as SupportedParkTypeSlug),
        type: toParkType(row.parkType),
        updatedAt: row.park.updatedAt
      })
    )
  );
};

export const listParkSearchEntries = async (
  database: Database,
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {}
) => {
  const rows = await listLightweightParkRows(database, visibleCatalogWhere(options));

  return rows.map((row) => toSearchPark(row));
};

export const listCombinedSearchEntries = async (database: Database) => {
  const trail = alias(parks, 'trail');
  const area = alias(parks, 'area');
  const [parkRows, tripRows, visitRows, trailRows, areaRows] = await Promise.all([
    listLightweightParkRows(database, visibleCatalogWhere()),
    database
      .select({
        name: trips.name,
        slug: trips.slug,
        stopDisplayName: tripStops.displayName,
        stopLabel: tripStops.label,
        tripId: trips.id
      })
      .from(trips)
      .leftJoin(tripStops, eq(tripStops.tripId, trips.id))
      .where(eq(trips.status, 'published'))
      .orderBy(asc(trips.name), asc(tripStops.tripStopOrder), asc(tripStops.id)),
    database
      .selectDistinct({
        parkSlug: parks.slug,
        tripId: parkVisits.tripId,
        tripStatus: trips.status
      })
      .from(parkVisits)
      .innerJoin(parks, eq(parkVisits.parkId, parks.id))
      .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
      .leftJoin(trips, eq(parkVisits.tripId, trips.id))
      .where(and(eq(parkVisits.status, 'published'), visibleCatalogWhere())),
    database
      .selectDistinct({ parkSlug: parks.slug, trailName: trail.name })
      .from(trailAreaLinks)
      .innerJoin(parks, eq(parks.id, trailAreaLinks.areaId))
      .innerJoin(parkTypes, eq(parkTypes.id, parks.typeId))
      .innerJoin(trail, eq(trail.id, trailAreaLinks.trailId))
      .where(
        and(
          visibleCatalogWhere(),
          eq(trail.catalogStatus, 'active'),
          inArray(trail.typeId, trailTypeCodes),
          unabsorbedTrailWhere(trail.id),
          effectiveTrailAreaLinkWhere()
        )
      )
      .orderBy(asc(trail.name)),
    database
      .selectDistinct({ parkSlug: parks.slug, areaName: area.name })
      .from(parkAreaLinks)
      .innerJoin(parks, eq(parks.id, parkAreaLinks.mainParkId))
      .innerJoin(parkTypes, eq(parkTypes.id, parks.typeId))
      .innerJoin(area, eq(area.id, parkAreaLinks.areaId))
      .where(
        and(
          visibleCatalogWhere(),
          eq(area.catalogStatus, 'active'),
          notInArray(area.typeId, [...trailTypeCodes])
        )
      )
      .orderBy(asc(area.name))
  ]);

  const visitedParkSlugs = new Set(visitRows.map((row) => row.parkSlug));
  const tripParkSlugs = new Map<number, Set<string>>();
  const tripStopNames = new Map<number, Set<string>>();
  const publishedTrips = new Map<number, { name: string; slug: string }>();
  const trailNamesByParkSlug = new Map<string, string[]>();
  const areaNamesByParkSlug = new Map<string, string[]>();

  for (const { parkSlug, areaName } of areaRows) {
    const areaNames = areaNamesByParkSlug.get(parkSlug) ?? [];
    areaNames.push(areaName);
    areaNamesByParkSlug.set(parkSlug, areaNames);
  }

  for (const row of trailRows) {
    const trailNames = trailNamesByParkSlug.get(row.parkSlug) ?? [];
    trailNames.push(row.trailName);
    trailNamesByParkSlug.set(row.parkSlug, trailNames);
  }

  for (const row of tripRows) {
    publishedTrips.set(row.tripId, { name: row.name, slug: row.slug });

    if (row.stopLabel === null) {
      continue;
    }

    const stopNames = tripStopNames.get(row.tripId) ?? new Set<string>();
    stopNames.add(row.stopDisplayName ?? deriveDisplayNameFromLabel(row.stopLabel));
    tripStopNames.set(row.tripId, stopNames);
  }

  for (const row of visitRows) {
    if (row.tripId === null || row.tripStatus !== 'published') {
      continue;
    }

    const parkSlugs = tripParkSlugs.get(row.tripId) ?? new Set<string>();
    parkSlugs.add(row.parkSlug);
    tripParkSlugs.set(row.tripId, parkSlugs);
  }

  return {
    parks: parkRows.map((row) => {
      const areaNames = areaNamesByParkSlug.get(row.slug);
      return {
        ...toSearchPark(row),
        ...(areaNames ? { areaNames } : {}),
        trailNames: trailNamesByParkSlug.get(row.slug) ?? [],
        visited: visitedParkSlugs.has(row.slug)
      };
    }),
    trips: [...publishedTrips.entries()].map(([tripId, trip]) => ({
      ...trip,
      stopNames: [...(tripStopNames.get(tripId) ?? [])],
      visitedParkSlugs: [...(tripParkSlugs.get(tripId) ?? [])].sort()
    }))
  };
};

const formerAreaMemberWhere = () =>
  and(
    eq(parks.catalogStatus, 'active'),
    eq(parks.trailPublicationRole, 'area_member'),
    eq(parks.areaLinkOnly, false),
    unabsorbedTrailWhere()
  );

const linkedAdminTrailWhere = () =>
  and(
    eq(parks.catalogStatus, 'active'),
    inArray(parks.typeId, trailTypeCodes),
    unabsorbedTrailWhere(),
    effectiveTrailAreaLinkWhere()
  );

export const getAdminParkVisibility = async (database: Database, slug: string) => {
  const area = alias(parks, 'area');
  const activeTrailLinks = database
    .select({ trailId: trailAreaLinks.trailId })
    .from(trailAreaLinks)
    .innerJoin(area, eq(area.id, trailAreaLinks.areaId))
    .where(
      and(
        eq(trailAreaLinks.trailId, parks.id),
        eq(area.catalogStatus, 'active'),
        linkedAdminTrailWhere()
      )
    );
  const hidden = or(
    removedCatalogWhere(),
    and(formerAreaMemberWhere(), notExists(activeTrailLinks))
  );
  const [park] = await database
    .select({
      visibility: sql<'visible' | 'hidden' | null>`CASE
        WHEN ${visibleCatalogWhere()} THEN 'visible'
        WHEN ${hidden} THEN 'hidden'
        ELSE NULL END`
    })
    .from(parks)
    .where(eq(parks.slug, slug))
    .limit(1);

  return park ?? { visibility: null };
};

export const listAdminParkVisibility = async (database: Database) => {
  const area = alias(parks, 'area');
  const mainPark = alias(parks, 'main_park');
  const [visibleRows, removedRows, linkedRows, linkedAreas] = await Promise.all([
    listLightweightParkRows(database, visibleCatalogWhere()),
    listLightweightParkRows(database, or(removedCatalogWhere(), formerAreaMemberWhere())),
    database
      .select({ ...lightweightParkColumns, linkedArea: { name: area.name, slug: area.slug } })
      .from(trailAreaLinks)
      .innerJoin(parks, eq(parks.id, trailAreaLinks.trailId))
      .innerJoin(parkTypes, eq(parkTypes.id, parks.typeId))
      .innerJoin(area, eq(area.id, trailAreaLinks.areaId))
      .where(and(linkedAdminTrailWhere(), eq(area.catalogStatus, 'active')))
      .orderBy(asc(area.name), asc(area.slug)),
    database
      .select({
        ...lightweightParkColumns,
        mainPark: { id: mainPark.id, name: mainPark.name, slug: mainPark.slug }
      })
      .from(parkAreaLinks)
      .innerJoin(parks, eq(parks.id, parkAreaLinks.areaId))
      .innerJoin(parkTypes, eq(parkTypes.id, parks.typeId))
      .innerJoin(mainPark, eq(mainPark.id, parkAreaLinks.mainParkId))
      .where(and(eq(parks.catalogStatus, 'active'), notInArray(parks.typeId, [...trailTypeCodes])))
      .orderBy(asc(mainPark.name), asc(parks.name), asc(parks.id))
  ]);

  const linkedTrails = new Map<
    string,
    ReturnType<typeof toAdminVisibilityPark> & { linkedAreas: { name: string; slug: string }[] }
  >();
  for (const row of linkedRows) {
    const trail = linkedTrails.get(row.slug);
    if (trail) {
      trail.linkedAreas.push(row.linkedArea);
    } else {
      linkedTrails.set(row.slug, { ...toAdminVisibilityPark(row), linkedAreas: [row.linkedArea] });
    }
  }

  return {
    linkedAreas: linkedAreas.map((row) => ({
      ...toAdminVisibilityPark(row),
      mainPark: row.mainPark
    })),
    linkedTrails: [...linkedTrails.values()],
    removedParks: removedRows
      .filter((row) => row.removed || !linkedTrails.has(row.slug))
      .map(toAdminVisibilityPark),
    visibleParks: visibleRows.map((row) => toAdminVisibilityPark(row))
  };
};

export const getParkBySlug = async (
  database: Database,
  slug: string,
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  const row = await getTypedParkBySlug(database, slug);
  return row
    ? {
        ...(await toPark(row, getLogoPublicUrl, getMapPublicUrl)),
        description: row.park.description,
        featuredImage: null
      }
    : null;
};

export const getParkBySlugIncludingRemoved = async (
  database: Database,
  slug: string,
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  const row = await getTypedParkBySlugIncludingRemoved(database, slug);
  return row
    ? {
        ...(await toPark(row, getLogoPublicUrl, getMapPublicUrl)),
        description: row.park.description,
        featuredImage: null
      }
    : null;
};

export const listVisits = async (
  database: Database,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const rows = await listVisitRowsWithPark(database, 'public');

  return Promise.all(rows.map((row) => buildVisitWithPark(database, row, getImagePublicUrl)));
};

export const listAdminVisits = async (
  database: Database,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const rows = await listVisitRowsWithPark(database, 'admin');
  return buildAdminVisitsWithParkInBatches(database, rows, getImagePublicUrl);
};

export const listTrips = async (database: Database) => {
  const rows = await listTripRows(database);
  return rows.map((row) => toTrip(row));
};

export const listPublicTrips = async (database: Database) => {
  const rows = await listPublicTripRows(database);
  return rows.map((row) => toTrip(row));
};

export const getTripById = async (
  database: Database,
  tripId: number,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const [tripRows, tripStopRows, tripRouteWaypointRows, tripVisitRows] = await Promise.all([
    listTripRows(database),
    listTripStopRowsByTripId(database, tripId),
    listTripRouteWaypointRowsByTripId(database, tripId),
    listTripDetailVisitRowsByTripId(database, tripId)
  ]);
  const trip = tripRows.find((row) => row.id === tripId);

  if (!trip) {
    return null;
  }

  const tripStopImagesByTripStopId = await buildTripStopImagesByTripStopId(
    database,
    tripStopRows.map((row) => row.id),
    getImagePublicUrl
  );

  const visitIds = tripVisitRows.map(({ id }) => id);
  const [visitAreasById, visitTrailsById] = await Promise.all([
    getVisitAreas(database, visitIds),
    getVisitTrails(database, visitIds)
  ]);
  const itinerary = [
    ...tripVisitRows.map((row) =>
      toTripItineraryVisitEntry(row, visitAreasById.get(row.id), visitTrailsById.get(row.id) ?? [])
    ),
    ...tripStopRows.map((row) =>
      toTripItineraryStopEntry(row, tripStopImagesByTripStopId.get(row.id))
    ),
    ...tripRouteWaypointRows.map((row) => toTripItineraryRouteWaypointEntry(row))
  ].sort((a, b) => a.tripStopOrder - b.tripStopOrder);

  return {
    ...toTrip(trip),
    itinerary
  };
};

export const getPublicTripBySlug = async (
  database: Database,
  slug: string,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const tripRecord = await findTripRecordBySlug(database, slug);

  if (tripRecord?.status !== 'published') {
    return null;
  }

  const [tripRows, tripStopRows, tripVisitRows] = await Promise.all([
    listTripRows(database, true),
    listTripStopRowsByTripId(database, tripRecord.id),
    listPublicTripDetailVisitRowsByTripId(database, tripRecord.id)
  ]);
  const trip = tripRows.find((row) => row.id === tripRecord.id)!;
  const resolvedTripStopImageCounts = await getTripStopImageCountsByTripStopId(
    database,
    tripStopRows.map((row) => row.id)
  );
  const tripVisitIds = tripVisitRows.map(({ id }) => id);
  const [visitTrailsById, visitAreasById] = await Promise.all([
    getVisitTrails(database, tripVisitIds),
    getVisitAreas(database, tripVisitIds)
  ]);

  const itinerary = [
    ...tripVisitRows.map((row) =>
      toPublicTripItineraryVisitEntry(
        row,
        visitTrailsById.get(row.id) ?? [],
        visitAreasById.get(row.id)
      )
    ),
    ...tripStopRows.map((row) =>
      toPublicTripItineraryStopEntry(row, resolvedTripStopImageCounts.get(row.id) ?? 0)
    )
  ].sort((a, b) => a.tripStopOrder - b.tripStopOrder);
  const publicItinerary = itinerary.map((entry, index) => {
    const tripStopOrder = index + 1;

    return entry.kind === 'visit'
      ? { ...entry, tripStopOrder }
      : {
          ...entry,
          stop: { ...entry.stop, tripStopOrder },
          tripStopOrder
        };
  });

  const featuredImageCandidate = await getTripFeaturedImage(
    database,
    tripRecord.id,
    getImagePublicUrl,
    false
  );

  return {
    ...toTrip(trip),
    featuredImage: featuredImageCandidate?.image ?? null,
    imageCount:
      tripVisitRows.reduce((total, row) => total + row.imageCount, 0) +
      Array.from(resolvedTripStopImageCounts.values()).reduce((total, count) => total + count, 0),
    itinerary: publicItinerary,
    stopCount: tripStopRows.length
  };
};

export const getAdminTripPreviewById = async (
  database: Database,
  tripId: number,
  getImagePublicUrl: (key: string) => Promise<string>,
  getRouteInput: typeof getPublicTripRouteInputByTripId = getPublicTripRouteInputByTripId
) => {
  const [tripRows, tripStopRows, tripVisitRows] = await Promise.all([
    listTripRows(database),
    listTripStopRowsByTripId(database, tripId),
    listPublicTripDetailVisitRowsByTripId(database, tripId, true)
  ]);
  const trip = tripRows.find((row) => row.id === tripId);
  if (!trip) return null;

  const resolvedTripStopImageCounts = await getTripStopImageCountsByTripStopId(
    database,
    tripStopRows.map((row) => row.id)
  );
  const tripVisitIds = tripVisitRows.map(({ id }) => id);
  const [visitTrailsById, visitAreasById] = await Promise.all([
    getVisitTrails(database, tripVisitIds),
    getVisitAreas(database, tripVisitIds)
  ]);
  const itinerary = [
    ...tripVisitRows.map((row) =>
      toPublicTripItineraryVisitEntry(
        row,
        visitTrailsById.get(row.id) ?? [],
        visitAreasById.get(row.id)
      )
    ),
    ...tripStopRows.map((row) =>
      toPublicTripItineraryStopEntry(row, resolvedTripStopImageCounts.get(row.id) ?? 0)
    )
  ].sort((left, right) => left.tripStopOrder - right.tripStopOrder);
  const featuredImageCandidate = await getTripFeaturedImage(
    database,
    tripId,
    getImagePublicUrl,
    true,
    true
  );
  const routeInput = await getRouteInput(database, tripId, true);

  return {
    ...toTrip(trip),
    featuredImage: featuredImageCandidate?.image ?? null,
    imageCount:
      tripVisitRows.reduce((total, row) => total + row.imageCount, 0) +
      Array.from(resolvedTripStopImageCounts.values()).reduce((total, count) => total + count, 0),
    itinerary: itinerary.map((entry, index) => ({ ...entry, tripStopOrder: index + 1 })),
    route: { available: routeInput?.available ?? false, data: null, error: null, success: true },
    stopCount: tripStopRows.length
  };
};

export const getPublicTripRouteInputByTripId = async (
  database: Database,
  tripId: number,
  includeDrafts = false
) => {
  const [tripRows, tripStopRows, tripRouteWaypointRows, tripVisitRows] = await Promise.all([
    listTripRows(database, !includeDrafts),
    listTripStopRowsByTripId(database, tripId),
    listTripRouteWaypointRowsByTripId(database, tripId),
    listPublicTripDetailVisitRowsByTripId(database, tripId, includeDrafts)
  ]);
  const trip = tripRows.find((row) => row.id === tripId);

  if (!trip || (!includeDrafts && trip.status !== 'published')) {
    return null;
  }

  const entries = [
    ...tripVisitRows.map((row) => ({
      excludeFromRoute: row.excludeFromRoute,
      kind: 'visit' as const,
      location:
        row.locationLat === null || row.locationLon === null
          ? null
          : { lat: row.locationLat, lon: row.locationLon },
      markerPoint: { lat: row.markerLat, lon: row.markerLon },
      parkName: row.parkName,
      parkSlug: row.parkSlug,
      tripStopOrder: row.tripStopOrder
    })),
    ...tripStopRows.map((row) => ({
      displayName: row.displayName ?? deriveDisplayNameFromLabel(row.label),
      kind: 'stop' as const,
      location: { lat: row.lat, lon: row.lon },
      label: row.label,
      tripStopOrder: row.tripStopOrder
    })),
    ...tripRouteWaypointRows.map((row) => ({
      displayName: deriveDisplayNameFromLabel(row.label),
      kind: 'route-waypoint' as const,
      location: { lat: row.lat, lon: row.lon },
      label: row.label,
      tripStopOrder: row.tripStopOrder
    }))
  ].sort((left, right) => left.tripStopOrder - right.tripStopOrder);
  const routeEntries = entries.filter((entry) => entry.kind !== 'visit' || !entry.excludeFromRoute);
  const startingPoint = toTrip(trip).startingPoint;

  return {
    available: startingPoint !== null && routeEntries.length > 0,
    entries: routeEntries,
    startingPoint,
    tripId
  };
};

const getTripFeaturedImageRow = async (database: DbClient, tripId: number) => {
  return database.query.tripFeaturedImages.findFirst({
    where: eq(tripFeaturedImages.tripId, tripId)
  });
};

const getTripImageCandidate = async (
  database: DbClient,
  tripId: number,
  reference: TripImageReference,
  getImagePublicUrl: (key: string) => Promise<string>
): Promise<TripImageCandidateWithParkVisibility | null> => {
  if (reference.source === 'visit-image') {
    const rows = await database
      .select({
        image: visitImages,
        parkName: parks.name,
        parkRemoved: isStandaloneParkHidden(),
        tripStatus: trips.status,
        visitStatus: parkVisits.status,
        tripId: parkVisits.tripId,
        visitId: parkVisits.id,
        visitedOn: parkVisits.visitedOn
      })
      .from(visitImages)
      .innerJoin(parkVisits, eq(parkVisits.id, visitImages.visitId))
      .innerJoin(parks, eq(parks.id, parkVisits.parkId))
      .innerJoin(trips, eq(trips.id, parkVisits.tripId))
      .where(eq(visitImages.id, reference.imageId));
    const row = rows[0];

    if (!row || row.tripId !== tripId) {
      return null;
    }

    return {
      image: await toVisitImage(row.image, getImagePublicUrl),
      isParkVisible: !row.parkRemoved,
      isPubliclyVisible:
        !row.parkRemoved && row.visitStatus === 'published' && row.tripStatus === 'published',
      reference,
      sourceId: row.visitId,
      sourceLabel: row.parkName,
      visitedOn: row.visitedOn
    };
  }

  const rows = await database
    .select({
      image: tripStopImages,
      sourceId: tripStops.id,
      sourceLabel: tripStops.displayName,
      fallbackLabel: tripStops.label,
      tripStatus: trips.status,
      tripId: tripStops.tripId,
      visitedOn: tripStops.visitedOn
    })
    .from(tripStopImages)
    .innerJoin(tripStops, eq(tripStops.id, tripStopImages.tripStopId))
    .innerJoin(trips, eq(trips.id, tripStops.tripId))
    .where(eq(tripStopImages.id, reference.imageId));
  const row = rows[0];

  if (!row || row.tripId !== tripId) {
    return null;
  }

  return {
    image: await toVisitImage(row.image, getImagePublicUrl),
    isParkVisible: true,
    isPubliclyVisible: row.tripStatus === 'published',
    reference,
    sourceId: row.sourceId,
    sourceLabel: row.sourceLabel ?? row.fallbackLabel,
    visitedOn: row.visitedOn
  };
};

export const getTripFeaturedImage = async (
  database: DbClient,
  tripId: number,
  getImagePublicUrl: (key: string) => Promise<string>,
  includeHidden = true,
  previewMode = false
) => {
  const selection = await getTripFeaturedImageRow(database, tripId);

  if (!selection) {
    return null;
  }

  /* c8 ignore next 3 -- the selection CHECK constraint makes the null fallback unreachable. */
  const reference = selection.visitImageId
    ? { imageId: selection.visitImageId, source: 'visit-image' as const }
    : selection.tripStopImageId
      ? { imageId: selection.tripStopImageId, source: 'trip-stop-image' as const }
      : null;

  /* c8 ignore next -- the migration CHECK constraint prevents an empty selection. */
  if (!reference) {
    return null;
  }

  const candidate = await getTripImageCandidate(database, tripId, reference, getImagePublicUrl);

  /* c8 ignore next -- hidden/public filtering is covered by the public read path. */
  if (
    !candidate ||
    (previewMode ? !candidate.isParkVisible : !includeHidden && !candidate.isPubliclyVisible)
  ) {
    return null;
  }
  return {
    image: candidate.image,
    isPubliclyVisible: candidate.isPubliclyVisible,
    reference: candidate.reference,
    sourceId: candidate.sourceId,
    sourceLabel: candidate.sourceLabel,
    visitedOn: candidate.visitedOn
  };
};

type TripArchiveFeaturedImageSource = {
  fullHeight: number | null;
  fullKey: string;
  fullWidth: number | null;
};

const getTripArchiveFeaturedImages = async (
  database: Database,
  tripIds: number[],
  getImagePublicUrl?: (key: string) => Promise<string>
) => {
  const imagesByTripId = new Map<number, TripArchiveFeaturedImageSource | null>();

  if (!getImagePublicUrl || tripIds.length === 0) {
    return imagesByTripId;
  }

  // Both callers select published trips. Source ownership below keeps stop covers
  // within those trips; visit covers additionally require their own publication.
  const selections = await database
    .select()
    .from(tripFeaturedImages)
    .where(inArray(tripFeaturedImages.tripId, tripIds));
  const visitImageIds = selections.flatMap((selection) =>
    selection.visitImageId === null ? [] : [selection.visitImageId]
  );
  const tripStopImageIds = selections.flatMap((selection) =>
    selection.tripStopImageId === null ? [] : [selection.tripStopImageId]
  );
  const [visitImageRows, tripStopImageRows] = await Promise.all([
    visitImageIds.length === 0
      ? Promise.resolve([])
      : database
          .select({
            image: visitImages,
            parkRemoved: isStandaloneParkHidden(),
            visitStatus: parkVisits.status,
            tripId: parkVisits.tripId
          })
          .from(visitImages)
          .innerJoin(parkVisits, eq(parkVisits.id, visitImages.visitId))
          .innerJoin(parks, eq(parks.id, parkVisits.parkId))
          .where(inArray(visitImages.id, visitImageIds)),
    tripStopImageIds.length === 0
      ? Promise.resolve([])
      : database
          .select({
            image: tripStopImages,
            tripId: tripStops.tripId
          })
          .from(tripStopImages)
          .innerJoin(tripStops, eq(tripStops.id, tripStopImages.tripStopId))
          .where(inArray(tripStopImages.id, tripStopImageIds))
  ]);
  const visitImagesById = new Map(visitImageRows.map((row) => [row.image.id, row] as const));
  const tripStopImagesById = new Map(tripStopImageRows.map((row) => [row.image.id, row] as const));

  await Promise.all(
    selections.map(async (selection) => {
      const visitImageId = selection.visitImageId;
      const tripStopImageId = selection.tripStopImageId;
      const visitImage = visitImageId === null ? undefined : visitImagesById.get(visitImageId);
      const tripStopImage =
        tripStopImageId === null ? undefined : tripStopImagesById.get(tripStopImageId);
      const selectedImage =
        visitImage?.tripId === selection.tripId &&
        !visitImage.parkRemoved &&
        visitImage.visitStatus === 'published'
          ? visitImage.image
          : tripStopImage?.tripId === selection.tripId
            ? tripStopImage.image
            : null;
      if (!selectedImage) {
        imagesByTripId.set(selection.tripId, null);
        return;
      }

      const url = await getImagePublicUrl(selectedImage.fullKey);
      imagesByTripId.set(
        selection.tripId,
        url
          ? {
              fullHeight: selectedImage.fullHeight,
              fullKey: url,
              fullWidth: selectedImage.fullWidth
            }
          : null
      );
    })
  );

  return imagesByTripId;
};

const toTripPreview = (
  row: TripArchiveRow,
  featuredImage: TripArchiveFeaturedImageSource | null | undefined
) => {
  return {
    dateRange:
      row.startVisitedOn && row.endVisitedOn
        ? {
            end: row.endVisitedOn,
            start: row.startVisitedOn
          }
        : null,
    descriptionExcerpt: createTripDescriptionExcerpt(row.description),
    featuredImage: featuredImage
      ? {
          height:
            featuredImage.fullHeight !== null && featuredImage.fullHeight > 0
              ? featuredImage.fullHeight
              : null,
          url: featuredImage.fullKey,
          width:
            featuredImage.fullWidth !== null && featuredImage.fullWidth > 0
              ? featuredImage.fullWidth
              : null
        }
      : null,
    id: row.id,
    name: row.name,
    slug: row.slug,
    stopCount: Number(row.stopCount),
    visitCount: Number(row.visitCount)
  };
};

export const listTripArchive = async (
  database: Database,
  limit: number,
  cursor: TripArchiveCursor | null,
  getImagePublicUrl?: (key: string) => Promise<string>
) => {
  const [rows, totalRows] = await Promise.all([
    listTripArchiveRows(database, limit + 1, cursor),
    database.select({ count: sql<number>`COUNT(*)` }).from(trips)
  ]);
  const pageRows = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  const featuredImagesByTripId = await getTripArchiveFeaturedImages(
    database,
    pageRows.map((row) => row.id),
    getImagePublicUrl
  );

  return {
    nextCursor:
      hasMore && pageRows.length > 0
        ? encodeTripArchiveCursor({
            createdAt: pageRows[pageRows.length - 1]!.createdAt,
            id: pageRows[pageRows.length - 1]!.id,
            startVisitedOn: pageRows[pageRows.length - 1]!.startVisitedOn
          })
        : null,
    total: Number(totalRows[0]!.count),
    trips: await Promise.all(
      pageRows.map(async (row) => {
        const featuredImage = featuredImagesByTripId.get(row.id);
        return { createdAt: row.createdAt, ...toTripPreview(row, featuredImage) };
      })
    )
  };
};

const publishedParkImageWhere = (parkId: number) =>
  and(eq(parkVisits.parkId, parkId), eq(parkVisits.status, 'published'));

export const hasParkImageCandidates = async (database: DbClient, parkId: number) => {
  const rows = await database
    .select({ id: visitImages.id })
    .from(visitImages)
    .innerJoin(parkVisits, eq(parkVisits.id, visitImages.visitId))
    .where(publishedParkImageWhere(parkId))
    .limit(1);
  return rows.length > 0;
};

const parkImageRows = (database: DbClient, parkId: number) =>
  database
    .select({
      image: visitImages,
      park: {
        name: parks.name,
        removed: isStandaloneParkHidden()
      },
      visit: { id: parkVisits.id, visitedOn: parkVisits.visitedOn }
    })
    .from(visitImages)
    .innerJoin(parkVisits, eq(parkVisits.id, visitImages.visitId))
    .innerJoin(parks, eq(parks.id, parkVisits.parkId))
    .where(publishedParkImageWhere(parkId))
    .$dynamic();

const toParkImageCandidate = async (
  row: Awaited<ReturnType<typeof parkImageRows>>[number],
  getImageUrl: (key: string) => Promise<string>
) => ({
  image: await toVisitImage(row.image, getImageUrl),
  isPubliclyVisible: !row.park.removed,
  reference: { imageId: row.image.id, source: 'visit-image' as const },
  sourceId: row.visit.id,
  sourceLabel: row.park.name,
  visitedOn: row.visit.visitedOn
});

export const listParkImageCandidates = async (
  database: DbClient,
  parkId: number,
  offset: number,
  limit: number,
  getImageUrl: (key: string) => Promise<string>
) => {
  const rows = await parkImageRows(database, parkId)
    .orderBy(
      desc(parkVisits.visitedOn),
      desc(parkVisits.id),
      asc(visitImages.displayOrder),
      asc(visitImages.id)
    )
    .limit(limit + 1)
    .offset(offset);
  return {
    images: await Promise.all(
      rows.slice(0, limit).map((row) => toParkImageCandidate(row, getImageUrl))
    ),
    nextOffset: rows.length > limit ? offset + limit : null
  };
};

export const getParkFeaturedImage = async (
  database: DbClient,
  parkId: number,
  getImageUrl: (key: string) => Promise<string>
) => {
  const [row] = await parkImageRows(database, parkId).innerJoin(
    parkFeaturedImages,
    and(eq(parkFeaturedImages.parkId, parkId), eq(parkFeaturedImages.visitImageId, visitImages.id))
  );
  if (!row) return null;
  return toParkImageCandidate(row, getImageUrl);
};

export const updateParkFeaturedImage = async (
  database: Database,
  parkId: number,
  imageId: number | null
) =>
  database.transaction(async (tx) => {
    if (imageId !== null) {
      const [row] = await parkImageRows(tx, parkId).where(
        and(publishedParkImageWhere(parkId), eq(visitImages.id, imageId))
      );
      if (!row) throw new RepositoryValidationError('Park featured image is unavailable.');
      await tx
        .insert(parkFeaturedImages)
        .values({ parkId, visitImageId: imageId })
        .onConflictDoUpdate({ target: parkFeaturedImages.parkId, set: { visitImageId: imageId } });
    } else {
      await tx.delete(parkFeaturedImages).where(eq(parkFeaturedImages.parkId, parkId));
    }
    await bumpPublicVisitDataVersion(tx, new Date().toISOString());
  });

export const backfillParkFeaturedImages = async (database: Database, dryRun: boolean) =>
  database.transaction(async (tx) => {
    // Match the admin picker's order without resolving URLs or loading galleries.
    const candidates = sql`
      SELECT parkId, name, slug, imageId FROM (
        SELECT p.id AS parkId, p.name, p.slug, i.id AS imageId,
          ROW_NUMBER() OVER (
            PARTITION BY p.id
            ORDER BY v.visited_on DESC, v.id DESC, i.display_order ASC, i.id ASC
          ) AS position
        FROM parks p
        JOIN park_visits v ON v.park_id = p.id
        JOIN visit_images i ON i.visit_id = v.id
        LEFT JOIN park_featured_images f ON f.park_id = p.id
        WHERE v.status = 'published' AND f.park_id IS NULL
      ) WHERE position = 1 ORDER BY parkId
    `;
    const selected = await tx.all<{
      parkId: number;
      name: string;
      slug: string;
      imageId: number;
    }>(candidates);
    if (!dryRun && selected.length > 0) {
      await tx.run(sql`
        INSERT INTO park_featured_images (park_id, visit_image_id)
        SELECT parkId, imageId FROM (${candidates})
      `);
      await bumpPublicVisitDataVersion(tx, new Date().toISOString());
    }
    return { dryRun, parks: selected };
  });

export const listTripImageCandidates = async (
  database: DbClient,
  tripId: number,
  offset: number,
  limit: number,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const visitRows = await database
    .select({
      image: visitImages,
      parkName: parks.name,
      parkRemoved: isStandaloneParkHidden(),
      sourceId: parkVisits.id,
      tripStopOrder: parkVisits.tripStopOrder,
      tripId: parkVisits.tripId,
      visitedOn: parkVisits.visitedOn
    })
    .from(visitImages)
    .innerJoin(parkVisits, eq(parkVisits.id, visitImages.visitId))
    .innerJoin(parks, eq(parks.id, parkVisits.parkId))
    .where(eq(parkVisits.tripId, tripId));
  const stopRows = await database
    .select({
      fallbackLabel: tripStops.label,
      image: tripStopImages,
      sourceId: tripStops.id,
      sourceLabel: tripStops.displayName,
      tripId: tripStops.tripId,
      tripStopOrder: tripStops.tripStopOrder,
      visitedOn: tripStops.visitedOn
    })
    .from(tripStopImages)
    .innerJoin(tripStops, eq(tripStops.id, tripStopImages.tripStopId))
    .where(eq(tripStops.tripId, tripId));
  const rows = [
    ...visitRows.map((row) => ({
      image: row.image,
      isPubliclyVisible: !row.parkRemoved,
      reference: { imageId: row.image.id, source: 'visit-image' as const },
      sourceId: row.sourceId,
      sourceLabel: row.parkName,
      sourceOrder: 0,
      /* c8 ignore next -- visits without an itinerary order are a legacy fallback. */
      tripStopOrder: row.tripStopOrder ?? Number.MAX_SAFE_INTEGER,
      visitedOn: row.visitedOn
    })),
    ...stopRows.map((row) => ({
      image: row.image,
      isPubliclyVisible: true,
      reference: { imageId: row.image.id, source: 'trip-stop-image' as const },
      sourceId: row.sourceId,
      sourceLabel: row.sourceLabel ?? row.fallbackLabel,
      sourceOrder: 1,
      tripStopOrder: row.tripStopOrder,
      visitedOn: row.visitedOn
    }))
    /* c8 ignore next 8 -- ordering fallbacks are deterministic tie-breakers. */
  ].sort(
    /* c8 ignore next 7 -- deterministic ordering fallback chain. */
    (a, b) =>
      a.tripStopOrder - b.tripStopOrder ||
      a.sourceOrder - b.sourceOrder ||
      a.sourceId - b.sourceId ||
      /* c8 ignore next -- deterministic tie-breakers are defensive ordering fallbacks. */
      a.image.displayOrder - b.image.displayOrder ||
      a.image.createdAt.localeCompare(b.image.createdAt) ||
      a.image.id - b.image.id
  );
  const page = rows.slice(offset, offset + limit);

  return {
    images: await Promise.all(
      page.map(async (row) => ({
        image: await toVisitImage(row.image, getImagePublicUrl),
        isPubliclyVisible: row.isPubliclyVisible,
        reference: row.reference,
        sourceId: row.sourceId,
        sourceLabel: row.sourceLabel,
        visitedOn: row.visitedOn
      }))
    ),
    nextOffset: offset + limit < rows.length ? offset + limit : null,
    total: rows.length
  };
};

export const updateTripFeaturedImage = async (
  database: Database,
  tripId: number,
  reference: TripImageReference | null
) => {
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    const trip = await getTripRecordById(tx, tripId);
    if (!trip) {
      throw new RepositoryNotFoundError('Trip not found.');
    }

    if (reference) {
      const candidate = await getTripImageCandidate(tx, tripId, reference, async () => '');
      if (!candidate) {
        throw new RepositoryValidationError('Trip featured image is unavailable.');
      }
      await tx
        .insert(tripFeaturedImages)
        .values({
          tripId,
          tripStopImageId: reference.source === 'trip-stop-image' ? reference.imageId : null,
          updatedAt: timestamp,
          visitImageId: reference.source === 'visit-image' ? reference.imageId : null
        })
        .onConflictDoUpdate({
          set: {
            tripStopImageId: reference.source === 'trip-stop-image' ? reference.imageId : null,
            updatedAt: timestamp,
            visitImageId: reference.source === 'visit-image' ? reference.imageId : null
          },
          target: tripFeaturedImages.tripId
        });
    } else {
      await tx.delete(tripFeaturedImages).where(eq(tripFeaturedImages.tripId, tripId));
    }

    await tx.update(trips).set({ updatedAt: timestamp }).where(eq(trips.id, tripId));
    await bumpPublicVisitDataVersion(tx, timestamp);
    return timestamp;
  });
};

export const getVisitById = async (
  database: Database,
  visitId: number,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const row = await getVisitRowWithParkById(database, visitId);
  if (row?.visit.status !== 'published') {
    return null;
  }
  return buildVisitWithPark(database, row, getImagePublicUrl);
};

export const getAdminVisitById = async (
  database: Database,
  visitId: number,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const row = await getVisitRowWithParkById(database, visitId, true);
  if (!row) {
    return null;
  }

  const [visit] = await buildAdminVisitsWithPark(database, [row], getImagePublicUrl);
  return visit!;
};

export const getPublicVisitDataVersion = async (
  database: Database
): Promise<PublicVisitVersion> => {
  return toPublicVisitVersion(await getPublicVisitDataVersionRecord(database));
};

const eligibleHomeParks = (database: DbClient) =>
  database
    .select({
      id: parks.id,
      name: parks.name,
      slug: parks.slug,
      visitCount: sql<number>`count(${parkVisits.id})`.mapWith(Number)
    })
    .from(parks)
    .innerJoin(parkVisits, eq(parkVisits.parkId, parks.id))
    .where(and(standalonePublicParkWhere(), eq(parkVisits.status, 'published')))
    .groupBy(parks.id)
    .having(sql`count(${parkVisits.id}) >= 2`)
    .orderBy(asc(parks.name));

export const listHomeFeaturedParkCandidates = async (database: Database) =>
  (await eligibleHomeParks(database)).map(({ name, slug, visitCount }) => ({
    name,
    slug,
    visitCount
  }));

export const getHomeFeaturedParkSlug = async (database: Database) => {
  const [selection] = await database
    .select({ slug: parks.slug })
    .from(homeFeaturedPark)
    .leftJoin(parks, eq(parks.id, homeFeaturedPark.parkId))
    .where(eq(homeFeaturedPark.id, 1));
  return selection?.slug ?? null;
};

export const updateHomeFeaturedPark = async (database: Database, parkSlug: string | null) =>
  database.transaction(async (tx) => {
    let parkId: number | null = null;
    if (parkSlug !== null) {
      const eligible = (await eligibleHomeParks(tx)).find((park) => park.slug === parkSlug);
      if (!eligible) return false;
      parkId = eligible.id;
    }
    await tx
      .insert(homeFeaturedPark)
      .values({ id: 1, parkId })
      .onConflictDoUpdate({ target: homeFeaturedPark.id, set: { parkId } });
    await bumpPublicVisitDataVersion(tx, new Date().toISOString());
    return true;
  });

const getSelectedHomeParkPreview = async (
  database: Database,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const [row] = await database
    .select({
      id: parks.id,
      name: parks.name,
      slug: parks.slug,
      description: parks.description,
      areaKm2: parks.areaKm2,
      lengthKm: parks.lengthKm,
      establishmentYear: parks.establishmentYear,
      visitCount: sql<number>`count(${parkVisits.id})`.mapWith(Number),
      displayTypeName: parks.displayTypeName,
      type: parkTypes
    })
    .from(homeFeaturedPark)
    .innerJoin(parks, eq(parks.id, homeFeaturedPark.parkId))
    .innerJoin(parkTypes, eq(parkTypes.id, parks.typeId))
    .innerJoin(parkVisits, eq(parkVisits.parkId, parks.id))
    .where(
      and(
        eq(homeFeaturedPark.id, 1),
        standalonePublicParkWhere(),
        eq(parkVisits.status, 'published')
      )
    )
    .groupBy(parks.id)
    .having(sql`count(${parkVisits.id}) >= 2`);
  if (!row) return null;
  const cover = await getParkFeaturedImage(database, row.id, getImagePublicUrl);
  return {
    name: row.name,
    slug: row.slug,
    areaKm2: row.areaKm2,
    lengthKm: row.lengthKm,
    establishmentYear: row.establishmentYear,
    visitCount: row.visitCount,
    displayTypeName: row.displayTypeName,
    type: toParkType(row.type),
    descriptionExcerpt: createTripDescriptionExcerpt(row.description),
    featuredImage: cover?.image.fullUrl
      ? { url: cover.image.fullUrl, width: cover.image.fullWidth, height: cover.image.fullHeight }
      : null
  };
};

export const getHomeFeaturedVisitId = async (database: Database) => {
  const [selection] = await database
    .select()
    .from(homeFeaturedVisit)
    .where(eq(homeFeaturedVisit.id, 1));
  return selection?.visitId ?? null;
};

export const listHomeFeaturedVisitCandidates = async (database: Database) => {
  const rows = await database
    .select({
      id: parkVisits.id,
      parkName: parks.name,
      parkSlug: parks.slug,
      visitedOn: parkVisits.visitedOn
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parks.id, parkVisits.parkId))
    .where(and(standalonePublicParkWhere(), eq(parkVisits.status, 'published')))
    .orderBy(desc(parkVisits.visitedOn), desc(parkVisits.createdAt), desc(parkVisits.id));
  return rows.map(({ id, parkName, parkSlug, visitedOn }) => ({
    id,
    park: { name: parkName, slug: parkSlug },
    visitedOn
  }));
};

export const updateHomeFeaturedVisit = async (database: Database, visitId: number | null) =>
  database.transaction(async (tx) => {
    if (visitId !== null) {
      const [eligible] = await tx
        .select({ id: parkVisits.id })
        .from(parkVisits)
        .innerJoin(parks, eq(parks.id, parkVisits.parkId))
        .where(
          and(
            eq(parkVisits.id, visitId),
            eq(parkVisits.status, 'published'),
            standalonePublicParkWhere()
          )
        );
      if (!eligible) return false;
    }
    await tx
      .insert(homeFeaturedVisit)
      .values({ id: 1, visitId })
      .onConflictDoUpdate({ target: homeFeaturedVisit.id, set: { visitId } });
    await bumpPublicVisitDataVersion(tx, new Date().toISOString());
    return true;
  });

const getSelectedHomeVisitPreview = async (
  database: Database,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const visitId = await getHomeFeaturedVisitId(database);
  return visitId === null ? null : getHomeVisitPreview(database, getImagePublicUrl, visitId);
};

const getHomeVisitPreview = async (
  database: Database,
  getImagePublicUrl: (key: string) => Promise<string>,
  selectedVisitId: number | null
) => {
  const [visit] = await database
    .select({
      id: parkVisits.id,
      note: parkVisits.note,
      additionalAreas: parkVisits.additionalAreas,
      additionalTrails: parkVisits.additionalTrails,
      route: parkVisits.route,
      parkName: parks.name,
      parkSlug: parks.slug,
      visitedOn: parkVisits.visitedOn
    })
    .from(parkVisits)
    .innerJoin(parks, eq(parks.id, parkVisits.parkId))
    .leftJoin(trips, eq(trips.id, parkVisits.tripId))
    .where(
      and(
        standalonePublicParkWhere(),
        eq(parkVisits.status, 'published'),
        selectedVisitId === null
          ? or(isNull(trips.id), eq(trips.status, 'draft'))
          : eq(parkVisits.id, selectedVisitId)
      )
    )
    .orderBy(desc(parkVisits.visitedOn), desc(parkVisits.createdAt), desc(parkVisits.id))
    .limit(1);
  if (!visit) return null;
  const [images, counts, areasByVisitId, trailsByVisitId] = await Promise.all([
    database
      .select()
      .from(visitImages)
      .where(eq(visitImages.visitId, visit.id))
      .orderBy(asc(visitImages.displayOrder), asc(visitImages.id))
      .limit(1),
    database
      .select({ count: sql<number>`COUNT(*)` })
      .from(visitImages)
      .where(eq(visitImages.visitId, visit.id)),
    getVisitAreas(database, [visit.id]),
    getVisitTrails(database, [visit.id])
  ]);
  const image = images[0];
  const url = image ? await getImagePublicUrl(image.fullKey) : null;
  return {
    id: visit.id,
    areas: areasByVisitId.get(visit.id),
    trails: trailsByVisitId.get(visit.id) ?? [],
    park: { name: visit.parkName, slug: visit.parkSlug },
    visitedOn: visit.visitedOn,
    ...toAdditionalVisitLocations(visit),
    route: visit.route,
    imageCount: Number(counts[0]!.count),
    descriptionExcerpt: createTripDescriptionExcerpt(visit.note),
    featuredImage:
      image && url
        ? {
            url,
            width: image.fullWidth !== null && image.fullWidth > 0 ? image.fullWidth : null,
            height: image.fullHeight !== null && image.fullHeight > 0 ? image.fullHeight : null
          }
        : null
  };
};

export const getPublicHomeSummary = async (
  database: Database,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const [
    parkRows,
    tripRows,
    visitRows,
    version,
    latestStandaloneVisit,
    featuredVisit,
    featuredPark
  ] = await Promise.all([
    listPublicParkRows(database),
    listTripArchiveRows(database, 1, null),
    listPublicVisitRows(database),
    getPublicVisitDataVersion(database),
    getHomeVisitPreview(database, getImagePublicUrl, null),
    getSelectedHomeVisitPreview(database, getImagePublicUrl),
    getSelectedHomeParkPreview(database, getImagePublicUrl)
  ]);
  const publicParks = await Promise.all(parkRows.map((row) => toPublicPark(row)));
  const visitsByParkId = new Map<number, PublicVisitRow[]>();

  for (const visit of visitRows) {
    const visits = visitsByParkId.get(visit.parkId) ?? [];
    visits.push(visit);
    visitsByParkId.set(visit.parkId, visits);
  }

  const progressByType = Array.from(
    publicParks.reduce<
      Map<
        SupportedParkTypeSlug,
        {
          totalParks: number;
          type: Pick<(typeof publicParks)[number]['type'], 'name' | 'slug'>;
          visible: boolean;
          visitedParks: number;
        }
      >
    >((accumulator, park, index) => {
      const existing = accumulator.get(park.type.slug) ?? {
        totalParks: 0,
        type: { name: park.type.name, slug: park.type.slug },
        visible:
          !isTrailTypeSlug(park.type.slug) && !isHikingAndWildernessAreaTypeSlug(park.type.slug),
        visitedParks: 0
      };
      const parkVisits = visitsByParkId.get(parkRows[index]!.parkId) ?? [];

      existing.totalParks += 1;
      if (parkVisits.length > 0) {
        existing.visitedParks += 1;
      }

      accumulator.set(park.type.slug, existing);
      return accumulator;
    }, new Map())
  )
    .map(([, value]) => value)
    .sort((a, b) => a.type.name.localeCompare(b.type.name));

  const progressByCategory = Array.from(
    publicParks.reduce<
      Map<
        SupportedParkCategorySlug,
        {
          category: (typeof publicParks)[number]['category'];
          totalParks: number;
          visitedParks: number;
        }
      >
    >((accumulator, park, index) => {
      const existing = accumulator.get(park.category.slug) ?? {
        category: park.category,
        totalParks: 0,
        visitedParks: 0
      };
      const parkVisits = visitsByParkId.get(parkRows[index]!.parkId) ?? [];

      existing.totalParks += 1;
      if (parkVisits.length > 0) {
        existing.visitedParks += 1;
      }

      accumulator.set(park.category.slug, existing);
      return accumulator;
    }, new Map())
  )
    .map(([, value]) => value)
    .sort((a, b) => a.category.name.localeCompare(b.category.name));

  const trip = tripRows[0];
  const featuredImages = await getTripArchiveFeaturedImages(
    database,
    trip ? [trip.id] : [],
    getImagePublicUrl
  );
  const magnetParkIds = new Set(
    parkRows
      .filter(
        (_, index) =>
          publicParks[index]!.type.slug === 'national-park' || publicParks[index]!.hasMagnet
      )
      .map((row) => row.parkId)
  );
  return {
    latestTrip: trip ? toTripPreview(trip, featuredImages.get(trip.id)) : null,
    latestStandaloneVisit,
    featuredVisit,
    featuredPark,
    magnetProgress: {
      totalParks: magnetParkIds.size,
      visitedParks: [...visitsByParkId.keys()].filter((id) => magnetParkIds.has(id)).length
    },
    progressByCategory,
    progressByType,
    seasonalVisitCounts: countVisitsBySeason(visitRows),
    totalVisits: visitRows.length,
    uniqueVisitedParks: visitsByParkId.size,
    updatedAt: version.updatedAt,
    version: version.version
  };
};

export const getPublicMapSummary = async (
  database: Database,
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  const [parkRows, visitRows, version] = await Promise.all([
    listPublicParkRows(database),
    listPublicVisitRows(database),
    getPublicVisitDataVersion(database)
  ]);

  const visitsByParkId = new Map<number, PublicVisitRow[]>();

  for (const visit of visitRows) {
    const visits = visitsByParkId.get(visit.parkId) ?? [];
    visits.push(visit);
    visitsByParkId.set(visit.parkId, visits);
  }

  return {
    parks: await Promise.all(
      parkRows.map(async (parkRow) => {
        const visits = visitsByParkId.get(parkRow.parkId) ?? [];
        visits.sort((a, b) => b.visitedOn.localeCompare(a.visitedOn) || b.id - a.id);
        return {
          ...(await toPublicPark(parkRow, getLogoPublicUrl, getMapPublicUrl)),
          lastVisitId: visits[0]?.id ?? null,
          visitedSummary: toVisitedSummary(visits)
        };
      })
    ),
    updatedAt: version.updatedAt,
    version: version.version
  };
};

export const listVisitsTimeline = async (
  database: Database,
  getImagePublicUrl: (key: string) => Promise<string>
) => {
  const [rows, images] = await Promise.all([
    listVisitTimelineRows(database),
    database
      .select({ visitId: parkVisits.id, thumbKey: visitImages.thumbKey })
      .from(parkVisits)
      .innerJoin(parks, eq(parks.id, parkVisits.parkId))
      .innerJoin(
        visitImages,
        sql`${visitImages.id} = (
        SELECT candidate.id FROM visit_images candidate
        WHERE candidate.visit_id = ${parkVisits.id}
        ORDER BY candidate.display_order, candidate.id LIMIT 1
      )`
      )
      .where(and(visibleCatalogWhere(), eq(parkVisits.status, 'published')))
  ]);
  const featuredImages = new Map(
    await Promise.all(
      images.map(async (image) => {
        const url = await getImagePublicUrl(image.thumbKey);
        return [image.visitId, url ? { url } : null] as const;
      })
    )
  );
  const visitRows = sortTripAwareVisitRows(rows);
  const visitIds = visitRows.map(({ id }) => id);
  const [trailsByVisitId, areasByVisitId] = await Promise.all([
    getVisitTrails(database, visitIds),
    getVisitAreas(database, visitIds)
  ]);

  return visitRows.map((visit) => {
    const { additionalAreas, additionalTrails } = toAdditionalVisitLocations(visit);
    return {
      featuredImage: featuredImages.get(visit.id) ?? null,
      createdAt: visit.createdAt,
      id: visit.id,
      imageCount: visit.imageCount,
      park: {
        name: visit.parkName,
        slug: visit.parkSlug,
        typeLabel: resolveTypeLabel(visit)
      },
      additionalAreas: additionalAreas.length > 0 ? additionalAreas : undefined,
      additionalTrails: additionalTrails.length > 0 ? additionalTrails : undefined,
      route: visit.route,
      trails: trailsByVisitId.get(visit.id) ?? [],
      areas: areasByVisitId.get(visit.id),
      trip:
        visit.tripId === null || !visit.tripName || !visit.tripSlug
          ? null
          : {
              id: visit.tripId,
              name: visit.tripName,
              slug: visit.tripSlug
            },
      tripStopOrder: visit.tripStopOrder,
      visitedOn: visit.visitedOn
    };
  });
};

export const listYearReviewTimelineVisits = async (database: Database) => {
  const visitRows = sortTripAwareVisitRows(await listVisitTimelineRows(database));

  const visitIds = visitRows.map(({ id }) => id);
  const [trailsByVisitId, areasByVisitId] = await Promise.all([
    getVisitTrails(database, visitIds),
    getVisitAreas(database, visitIds)
  ]);

  return visitRows.map((visit) => ({
    createdAt: visit.createdAt,
    id: visit.id,
    imageCount: visit.imageCount,
    park: {
      hasMagnet: visit.parkHasMagnet,
      name: visit.parkName,
      slug: visit.parkSlug,
      typeLabel: resolveTypeLabel(visit),
      typeSlug: visit.typeSlug
    },
    ...toAdditionalVisitLocations(visit),
    route: visit.route,
    trails: trailsByVisitId.get(visit.id) ?? [],
    areas: areasByVisitId.get(visit.id),
    trip:
      visit.tripId === null || !visit.tripName || !visit.tripSlug
        ? null
        : {
            id: visit.tripId,
            name: visit.tripName,
            slug: visit.tripSlug
          },
    tripStopOrder: visit.tripStopOrder,
    visitedOn: visit.visitedOn
  }));
};

export const listTripPlannerCandidateParks = async (database: Database) => {
  const [parkRows, visitRows] = await Promise.all([
    listTripPlannerParkRows(database),
    listPublicVisitRows(database)
  ]);
  const visitsByParkId = new Map<number, PublicVisitRow[]>();

  for (const visit of visitRows) {
    const visits = visitsByParkId.get(visit.parkId) ?? [];
    visits.push(visit);
    visitsByParkId.set(visit.parkId, visits);
  }

  return parkRows.map((parkRow) =>
    toTripPlannerPark(parkRow, visitsByParkId.get(parkRow.parkId) ?? [])
  );
};

export const createTrip = async (database: Database, input: PutTripInput) => {
  const timestamp = new Date().toISOString();
  const name = normalizeRequiredText(input.name, 'Trip name');
  const slug = await buildTripSlug(
    database,
    input.slug === undefined ? name : normalizeRequiredText(input.slug, 'Trip slug')
  );
  const startingPoint = normalizeTripStartingPoint(input.startingPoint);
  const row = (
    await database
      .insert(trips)
      .values({
        createdAt: timestamp,
        description: normalizeOptionalText(input.description),
        name,
        status: input.status ?? 'draft',
        slug,
        startingPointLabel: startingPoint?.label ?? null,
        startingPointLat: startingPoint?.lat ?? null,
        startingPointLon: startingPoint?.lon ?? null,
        updatedAt: timestamp
      })
      .returning()
  )[0]!;

  await bumpPublicVisitDataVersion(database, timestamp);

  return toTrip({
    createdAt: row.createdAt,
    description: row.description,
    endVisitedOn: null,
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    startingPointLabel: row.startingPointLabel,
    startingPointLat: row.startingPointLat,
    startingPointLon: row.startingPointLon,
    startVisitedOn: null,
    updatedAt: row.updatedAt,
    visitCount: 0
  });
};

export const createTripStop = async (
  database: Database,
  tripId: number,
  input: PutTripStopInput
) => {
  const trip = await getTripRecordById(database, tripId);

  if (!trip) {
    throw new RepositoryNotFoundError('Trip not found.');
  }

  const location = normalizeTripStopLocation(input.location);
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    await assertTripStopVisitedOn(tx, tripId, input.visitedOn);

    const tripStopOrder = (await resolveCreateTripStopOrder(
      tx,
      tripId,
      input.tripStopOrder,
      timestamp
    ))!;
    const row = (
      await tx
        .insert(tripStops)
        .values({
          createdAt: timestamp,
          displayName: normalizeOptionalText(input.displayName),
          label: location.label,
          lat: location.lat,
          lon: location.lon,
          note: normalizeOptionalText(input.note),
          tripId,
          tripStopOrder,
          visitedOn: input.visitedOn,
          updatedAt: timestamp
        })
        .returning()
    )[0]!;

    await bumpPublicVisitDataVersion(tx, timestamp);
    await invalidatePublicTripRouteCache(tx, tripId);

    return toTripStop(row, []);
  });
};

export const createTripRouteWaypoint = async (
  database: Database,
  tripId: number,
  input: PutTripRouteWaypointInput
) => {
  const trip = await getTripRecordById(database, tripId);

  if (!trip) {
    throw new RepositoryNotFoundError('Trip not found.');
  }

  const location = normalizeTripStopLocation(input.location);
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    const tripStopOrder = await resolveCreateTripStopOrder(
      tx,
      tripId,
      input.tripStopOrder,
      timestamp
    );
    const row = (
      await tx
        .insert(tripRouteWaypoints)
        .values({
          createdAt: timestamp,
          label: location.label,
          lat: location.lat,
          lon: location.lon,
          tripId,
          tripStopOrder: tripStopOrder!,
          updatedAt: timestamp
        })
        .returning()
    )[0]!;

    await bumpPublicVisitDataVersion(tx, timestamp);
    await invalidatePublicTripRouteCache(tx, tripId);

    return toTripRouteWaypoint(row);
  });
};

const getVisitTrails = async (database: DbClient, visitIds: number[]) => {
  const byVisit = new Map<number, { id: number; name: string; slug: string }[]>();
  if (visitIds.length === 0) return byVisit;
  const rows = await database
    .select({ visitId: visitTrails.visitId, id: parks.id, name: parks.name, slug: parks.slug })
    .from(visitTrails)
    .innerJoin(parks, eq(parks.id, visitTrails.trailId))
    .where(inArray(visitTrails.visitId, visitIds))
    .orderBy(asc(parks.name), asc(parks.id));
  for (const { visitId, ...trail } of rows) {
    const trails = byVisit.get(visitId) ?? [];
    trails.push(trail);
    byVisit.set(visitId, trails);
  }
  return byVisit;
};

const replaceVisitTrails = async (
  database: DbClient,
  visitId: number,
  parkId: number,
  trailIds: number[],
  timestamp: string
) => {
  const ids = [...new Set(trailIds)];
  if (ids.length > 0) {
    const eligible = new Set(
      (await listAreaTrails(database, parkId))
        .filter((trail) => trail.effective)
        .map((trail) => trail.trailId)
    );
    if (ids.some((id) => !eligible.has(id)))
      throw new RepositoryValidationError(
        'Only trails linked to this park can be attached to a visit.'
      );
    // A recorded visit pins membership across later geometry/import changes.
    await database
      .update(trailAreaLinks)
      .set({ override: 'include', updatedAt: timestamp })
      .where(and(eq(trailAreaLinks.areaId, parkId), inArray(trailAreaLinks.trailId, ids)));
  }
  await database.delete(visitTrails).where(eq(visitTrails.visitId, visitId));
  if (ids.length > 0)
    await database.insert(visitTrails).values(ids.map((trailId) => ({ visitId, trailId })));
};

export const createVisit = async (database: Database, slug: string, input: PutVisitInput) => {
  const park = await database.query.parks.findFirst({
    where: and(eq(parks.slug, slug), publishedCatalogParkWhere())
  });

  if (!park) {
    throw new RepositoryNotFoundError(`Park not found for slug "${slug}".`);
  }

  const tripId = await resolveTripId(database, input.tripId);
  if (tripId !== undefined && tripId !== null && (input.status ?? 'draft') !== 'published') {
    throw new RepositoryValidationError('Only published visits can be added to a trip.');
  }
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    if (await findVisitMainPark(tx, park.id)) {
      throw new ParkAreaValidationError('Record visits under the main park.');
    }
    const tripStopOrder = await resolveCreateTripStopOrder(
      tx,
      tripId ?? null,
      input.tripStopOrder,
      timestamp
    );
    const location = input.location ?? null;
    const additionalAreas = [...new Set(input.additionalAreas ?? legacyVisitArea(input.route))];
    const row = (
      await tx
        .insert(parkVisits)
        .values({
          author: input.author?.trim() || null,
          createdAt: timestamp,
          excludeFromRoute: input.excludeFromRoute ?? false,
          locationLat: location?.lat ?? null,
          locationLon: location?.lon ?? null,
          note: input.note?.trim() || null,
          parkId: park.id,
          status: input.status ?? 'draft',
          additionalAreas,
          additionalTrails: [...new Set(input.additionalTrails)],
          route: additionalAreas[0] ?? null,
          tripId: tripId ?? null,
          tripStopOrder,
          updatedAt: timestamp,
          visitedOn: input.visitedOn
        })
        .returning()
    )[0]!;

    if (input.trailIds !== undefined)
      await replaceVisitTrails(tx, row.id, park.id, input.trailIds, timestamp);
    if (input.areaIds !== undefined) await replaceVisitAreas(tx, row.id, park.id, input.areaIds);
    const trails = (await getVisitTrails(tx, [row.id])).get(row.id) ?? [];
    const areas =
      input.areaIds === undefined
        ? undefined
        : ((await getVisitAreas(tx, [row.id])).get(row.id) ?? []);
    await bumpPublicVisitDataVersion(tx, timestamp);

    if (row.tripId !== null && !row.excludeFromRoute) {
      await invalidatePublicTripRouteCache(tx, row.tripId);
    }

    const trip =
      row.tripId === null ? null : toTripReference((await getTripRecordById(tx, row.tripId))!);

    return toVisit(row, [], trip, row.tripStopOrder, trails, areas);
  });
};

export const reassignParkVisits = async (
  database: Database,
  input: ReassignParkVisitsInput
): Promise<ReassignParkVisitsResult> => {
  const fromSlug = input.fromSlug?.trim() ?? '';
  const toSlug = input.toSlug.trim();
  const dryRun = input.dryRun ?? false;
  const visitId = input.visitId;
  const hasFromSlug = fromSlug.length > 0;
  const hasVisitId = visitId !== undefined;

  if (!toSlug || (!hasFromSlug && !hasVisitId)) {
    throw new Error('Target park slug and either fromSlug or visitId are required.');
  }

  if (hasFromSlug && hasVisitId) {
    throw new Error('Provide either fromSlug or visitId, not both.');
  }

  if (hasVisitId && (!Number.isInteger(visitId) || visitId < 1)) {
    throw new Error('visitId must be a positive integer.');
  }

  let fromPark: typeof parks.$inferSelect | undefined;
  let movedVisitIds: number[] = [];

  if (hasVisitId) {
    const [visitRow] = await database
      .select({ id: parkVisits.id, parkId: parkVisits.parkId })
      .from(parkVisits)
      .where(eq(parkVisits.id, visitId!))
      .limit(1);

    if (!visitRow) {
      throw new Error(`Visit not found for id ${visitId}.`);
    }

    movedVisitIds = [visitRow.id];
    [fromPark] = await database.select().from(parks).where(eq(parks.id, visitRow.parkId)).limit(1);

    if (!fromPark) {
      throw new Error(`Source park not found for visit ${visitId}.`);
    }
  } else {
    [fromPark] = await database.select().from(parks).where(eq(parks.slug, fromSlug)).limit(1);

    if (!fromPark) {
      throw new Error(`Source park not found for slug "${fromSlug}".`);
    }
  }

  const [toPark] = await database.select().from(parks).where(eq(parks.slug, toSlug)).limit(1);

  if (!toPark) {
    throw new Error(`Target park not found for slug "${toSlug}".`);
  }

  if (toPark.removed) {
    throw new Error(`Target park "${toSlug}" is removed and cannot receive visits.`);
  }

  if (fromPark.id === toPark.id) {
    throw new Error('Source and target park slugs must be different.');
  }

  if (!hasVisitId) {
    const visitRows = await database
      .select({ id: parkVisits.id })
      .from(parkVisits)
      .where(eq(parkVisits.parkId, fromPark.id))
      .orderBy(asc(parkVisits.id));

    movedVisitIds = visitRows.map((visit) => visit.id);
  }
  const movedVisitCount = movedVisitIds.length;

  const imageRows =
    movedVisitIds.length === 0
      ? []
      : await database
          .select({ id: visitImages.id })
          .from(visitImages)
          .where(inArray(visitImages.visitId, movedVisitIds));

  const movedImageCount = imageRows.length;
  if (dryRun && movedVisitCount > 0) {
    await assertVisitMoveToMainPark(database, toPark.id, movedVisitIds);
  }

  if (!dryRun && movedVisitCount > 0) {
    const timestamp = new Date().toISOString();
    const movedTripRows = await database
      .select({ tripId: parkVisits.tripId })
      .from(parkVisits)
      .where(inArray(parkVisits.id, movedVisitIds));
    const movedTripIds = new Set(
      movedTripRows.flatMap((row) => (row.tripId === null ? [] : [row.tripId]))
    );

    await database.transaction(async (tx) => {
      await assertVisitMoveToMainPark(tx, toPark.id, movedVisitIds);
      await tx
        .update(parkVisits)
        .set({
          parkId: toPark.id,
          updatedAt: timestamp
        })
        .where(inArray(parkVisits.id, movedVisitIds));

      await bumpPublicVisitDataVersion(tx, timestamp);

      for (const tripId of movedTripIds) {
        await invalidatePublicTripRouteCache(tx, tripId);
      }
    });
  }

  return {
    dryRun,
    fromPark: {
      id: fromPark.id,
      name: fromPark.name,
      slug: fromPark.slug
    },
    movedImageCount,
    movedVisitCount,
    movedVisitIds,
    toPark: {
      id: toPark.id,
      name: toPark.name,
      slug: toPark.slug
    }
  };
};

export const findVisitRecordById = async (database: DbClient, visitId: number) => {
  const rows = await database.select().from(parkVisits).where(eq(parkVisits.id, visitId)).limit(1);
  return rows[0] ?? null;
};

export const updateParkRemoved = async (database: Database, slug: string, removed: boolean) =>
  database.transaction(async (tx) => {
    const park = await findParkRecordBySlugIncludingRemoved(tx, slug);
    if (!park) return false;

    if (
      !removed &&
      park.bboxMinLon === 0 &&
      park.bboxMaxLon === 0 &&
      park.bboxMinLat === 0 &&
      park.bboxMaxLat === 0 &&
      park.markerLon === 0 &&
      park.markerLat === 0
    ) {
      throw new RepositoryValidationError('A place without coordinates cannot be enabled.');
    }

    if (!removed && park.areaLinkOnly) {
      throw new RepositoryValidationError(
        'An area-only trail cannot be enabled as a standalone destination.'
      );
    }

    if (!removed && park.trailPublicationRole !== 'independent') {
      const activeLinks = await tx
        .select({ trailId: trailAreaLinks.trailId })
        .from(trailAreaLinks)
        .innerJoin(parks, eq(parks.id, trailAreaLinks.areaId))
        .where(
          and(
            eq(trailAreaLinks.trailId, park.id),
            eq(parks.catalogStatus, 'active'),
            effectiveTrailAreaLinkWhere()
          )
        )
        .limit(1);
      if (activeLinks.length)
        throw new RepositoryValidationError(
          'An area member cannot be enabled as a standalone destination.'
        );
    }

    await tx
      .update(parks)
      .set({
        removed,
        ...(!removed ? { trailPublicationRole: 'independent' as const } : {}),
        updatedAt: new Date().toISOString()
      })
      .where(eq(parks.id, park.id));
    return true;
  });

export const updateParkDetails = async (
  database: Database,
  slug: string,
  input: UpdateParkDetailsInput,
  getLogoPublicUrl?: GetLogoPublicUrl,
  getMapPublicUrl?: GetMapPublicUrl
) => {
  const park = await findParkRecordBySlugIncludingRemoved(database, slug);

  if (!park) {
    return null;
  }

  const nextName = input.name === undefined ? park.name : normalizeRequiredText(input.name, 'Name');
  const nextSlug =
    input.slug !== undefined
      ? createParkSlug(normalizeRequiredText(input.slug, 'Slug'))
      : input.name !== undefined
        ? createParkSlug(nextName)
        : park.slug;
  const nextLocationLabel =
    input.locationLabel === undefined
      ? park.locationLabel
      : normalizeRequiredText(input.locationLabel, 'Location label');
  const nextParkUrl =
    input.parkUrl === undefined
      ? park.parkUrl
      : input.parkUrl === null
        ? null
        : normalizeParkUrl(input.parkUrl);
  const nextMarkerPoint =
    input.markerPoint === undefined
      ? {
          lat: park.markerLat,
          lon: park.markerLon
        }
      : input.markerPoint === null
        ? {
            lat: park.importedMarkerLat ?? park.markerLat,
            lon: park.importedMarkerLon ?? park.markerLon
          }
        : input.markerPoint;

  if (input.parkUrl !== undefined && input.parkUrl !== null && !nextParkUrl) {
    throw new Error('Invalid park URL.');
  }

  const conflictingPark = await database.query.parks.findFirst({
    where: eq(parks.slug, nextSlug)
  });

  if (conflictingPark && conflictingPark.id !== park.id) {
    throw new Error(`Park slug "${nextSlug}" is already in use.`);
  }

  const timestamp = new Date().toISOString();

  await database.transaction(async (tx) => {
    await tx
      .update(parks)
      .set({
        areaKm2: input.areaKm2 === undefined ? park.areaKm2 : input.areaKm2,
        lengthKm: input.lengthKm === undefined ? park.lengthKm : input.lengthKm,
        description:
          input.description === undefined
            ? park.description
            : normalizeOptionalText(input.description),
        displayTypeName:
          input.displayTypeName === undefined
            ? park.displayTypeName
            : normalizeOptionalText(input.displayTypeName),
        establishmentYear:
          input.establishmentYear === undefined ? park.establishmentYear : input.establishmentYear,
        hasMagnet: input.hasMagnet === undefined ? park.hasMagnet : input.hasMagnet,
        locationLabel: nextLocationLabel,
        markerLat: nextMarkerPoint.lat,
        markerLon: nextMarkerPoint.lon,
        parkUrl: nextParkUrl,
        name: nextName,
        postalCode:
          input.postalCode === undefined
            ? park.postalCode
            : normalizeOptionalText(input.postalCode),
        postalOffice:
          input.postalOffice === undefined
            ? park.postalOffice
            : normalizeOptionalText(input.postalOffice),
        slug: nextSlug,
        updatedAt: timestamp
      })
      .where(eq(parks.id, park.id));
    if (
      (nextName !== park.name || nextSlug !== park.slug) &&
      (await findVisitMainPark(tx, park.id))
    ) {
      await bumpPublicVisitDataVersion(tx, timestamp);
    }
  });

  return getParkBySlugIncludingRemoved(database, nextSlug, getLogoPublicUrl, getMapPublicUrl);
};

export const updateParkLogo = async (
  database: Database,
  slug: string,
  logo: { key: string; updatedAt: string }
) => {
  const park = await findParkRecordBySlugIncludingRemoved(database, slug);

  if (!park) {
    return null;
  }

  await database
    .update(parks)
    .set({
      logoKey: logo.key,
      logoUpdatedAt: logo.updatedAt,
      updatedAt: logo.updatedAt
    })
    .where(eq(parks.id, park.id));

  return {
    id: park.id,
    name: park.name,
    slug: park.slug
  };
};

export const updateParkMap = async (
  database: Database,
  slug: string,
  map: { key: string; updatedAt: string }
) => {
  const park = await findParkRecordBySlugIncludingRemoved(database, slug);

  if (!park) {
    return null;
  }

  await database
    .update(parks)
    .set({
      mapKey: map.key,
      mapUpdatedAt: map.updatedAt,
      updatedAt: map.updatedAt
    })
    .where(eq(parks.id, park.id));

  return {
    id: park.id,
    name: park.name,
    slug: park.slug
  };
};

export const updateTrip = async (database: Database, tripId: number, input: UpdateTripInput) => {
  const existingTrip = await getTripRecordById(database, tripId);

  if (!existingTrip) {
    return null;
  }

  const nextName =
    input.name === undefined ? existingTrip.name : normalizeRequiredText(input.name, 'Trip name');
  const nextSlug = await buildTripSlug(
    database,
    input.slug !== undefined
      ? normalizeRequiredText(input.slug, 'Trip slug')
      : input.name !== undefined
        ? nextName
        : existingTrip.slug,
    tripId
  );
  const nextStartingPoint = normalizeTripStartingPoint(input.startingPoint);
  const startingPointChanged =
    input.startingPoint !== undefined &&
    (existingTrip.startingPointLat !== (nextStartingPoint?.lat ?? null) ||
      existingTrip.startingPointLon !== (nextStartingPoint?.lon ?? null));
  const timestamp = new Date().toISOString();

  const tripWasUpdated = await database.transaction(async (tx) => {
    const currentTrip = await getTripRecordById(tx, tripId);
    if (!currentTrip) return false;

    await tx
      .update(trips)
      .set({
        status: input.status ?? currentTrip.status,
        description:
          input.description === undefined
            ? existingTrip.description
            : normalizeOptionalText(input.description),
        name: nextName,
        slug: nextSlug,
        startingPointLabel:
          nextStartingPoint === undefined
            ? existingTrip.startingPointLabel
            : (nextStartingPoint?.label ?? null),
        startingPointLat:
          nextStartingPoint === undefined
            ? existingTrip.startingPointLat
            : (nextStartingPoint?.lat ?? null),
        startingPointLon:
          nextStartingPoint === undefined
            ? existingTrip.startingPointLon
            : (nextStartingPoint?.lon ?? null),
        updatedAt: timestamp
      })
      .where(eq(trips.id, tripId));

    await bumpPublicVisitDataVersion(tx, timestamp);

    if (startingPointChanged || input.status !== undefined) {
      await invalidatePublicTripRouteCache(tx, tripId);
    }
    return true;
  });

  if (!tripWasUpdated) return null;

  const row = (await listTripRows(database)).find((trip) => trip.id === tripId)!;

  return toTrip(row);
};

export const updateTripStop = async (
  database: Database,
  tripStopId: number,
  input: UpdateTripStopInput
) => {
  const existingTripStop = await findTripStopRecordById(database, tripStopId);

  if (!existingTripStop) {
    return null;
  }

  const nextLocation =
    input.location === undefined ? undefined : normalizeTripStopLocation(input.location);
  const nextDisplayName =
    input.displayName === undefined ? undefined : normalizeOptionalText(input.displayName);
  const timestamp = new Date().toISOString();
  const nextVisitedOn = input.visitedOn ?? existingTripStop.visitedOn;

  return database.transaction(async (tx) => {
    await assertTripStopVisitedOn(tx, existingTripStop.tripId, nextVisitedOn);

    const tripStopOrder = await resolveUpdatedTripStopOrder(
      tx,
      {
        id: existingTripStop.id,
        kind: 'stop',
        tripId: existingTripStop.tripId,
        tripStopOrder: existingTripStop.tripStopOrder
      },
      existingTripStop.tripId,
      input.tripStopOrder,
      timestamp
    );

    await tx
      .update(tripStops)
      .set({
        displayName:
          input.displayName === undefined ? existingTripStop.displayName : nextDisplayName,
        label: nextLocation?.label ?? existingTripStop.label,
        lat: nextLocation?.lat ?? existingTripStop.lat,
        lon: nextLocation?.lon ?? existingTripStop.lon,
        note: input.note === undefined ? existingTripStop.note : normalizeOptionalText(input.note),
        tripStopOrder: tripStopOrder!,
        updatedAt: timestamp,
        visitedOn: nextVisitedOn
      })
      .where(eq(tripStops.id, tripStopId));

    const updatedTripStop = (
      await tx.select().from(tripStops).where(eq(tripStops.id, tripStopId))
    )[0]!;

    await bumpPublicVisitDataVersion(tx, timestamp);

    const routeChanged =
      (nextLocation !== undefined &&
        (nextLocation.lat !== existingTripStop.lat || nextLocation.lon !== existingTripStop.lon)) ||
      (input.tripStopOrder !== undefined && tripStopOrder !== existingTripStop.tripStopOrder);

    if (routeChanged) {
      await invalidatePublicTripRouteCache(tx, existingTripStop.tripId);
    }

    return toTripStop(updatedTripStop, []);
  });
};

export const updateTripRouteWaypoint = async (
  database: Database,
  tripRouteWaypointId: number,
  input: UpdateTripRouteWaypointInput
) => {
  const existingRouteWaypoint = await database.query.tripRouteWaypoints.findFirst({
    where: eq(tripRouteWaypoints.id, tripRouteWaypointId)
  });

  if (!existingRouteWaypoint) {
    return null;
  }

  const nextLocation =
    input.location === undefined ? undefined : normalizeTripStopLocation(input.location);
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    const tripStopOrder = await resolveUpdatedTripStopOrder(
      tx,
      {
        id: existingRouteWaypoint.id,
        kind: 'route-waypoint',
        tripId: existingRouteWaypoint.tripId,
        tripStopOrder: existingRouteWaypoint.tripStopOrder
      },
      existingRouteWaypoint.tripId,
      input.tripStopOrder,
      timestamp
    );

    await tx
      .update(tripRouteWaypoints)
      .set({
        label: nextLocation?.label ?? existingRouteWaypoint.label,
        lat: nextLocation?.lat ?? existingRouteWaypoint.lat,
        lon: nextLocation?.lon ?? existingRouteWaypoint.lon,
        tripStopOrder: tripStopOrder!,
        updatedAt: timestamp
      })
      .where(eq(tripRouteWaypoints.id, tripRouteWaypointId));

    const updatedRouteWaypoint = (
      await tx
        .select()
        .from(tripRouteWaypoints)
        .where(eq(tripRouteWaypoints.id, tripRouteWaypointId))
    )[0]!;

    await bumpPublicVisitDataVersion(tx, timestamp);
    const routeChanged =
      (nextLocation !== undefined &&
        (nextLocation.lat !== existingRouteWaypoint.lat ||
          nextLocation.lon !== existingRouteWaypoint.lon)) ||
      (input.tripStopOrder !== undefined && tripStopOrder !== existingRouteWaypoint.tripStopOrder);

    if (routeChanged) {
      await invalidatePublicTripRouteCache(tx, existingRouteWaypoint.tripId);
    }

    return toTripRouteWaypoint(updatedRouteWaypoint);
  });
};

export const updateVisit = async (database: Database, visitId: number, input: UpdateVisitInput) => {
  const [existingVisit] = await database
    .select()
    .from(parkVisits)
    .where(eq(parkVisits.id, visitId));

  if (!existingVisit) {
    return null;
  }

  const nextTripId = await resolveTripId(database, input.tripId);
  const nextStatus = input.status ?? existingVisit.status;
  if (
    nextTripId !== undefined &&
    nextTripId !== null &&
    nextTripId !== existingVisit.tripId &&
    nextStatus !== 'published'
  ) {
    throw new RepositoryValidationError('Only published visits can be added to a trip.');
  }
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    if (input.trailIds !== undefined)
      await replaceVisitTrails(tx, visitId, existingVisit.parkId, input.trailIds, timestamp);
    if (input.areaIds !== undefined)
      await replaceVisitAreas(tx, visitId, existingVisit.parkId, input.areaIds);
    const resolvedTripId = nextTripId === undefined ? existingVisit.tripId : nextTripId;
    if (resolvedTripId !== existingVisit.tripId && existingVisit.tripId !== null) {
      const imageRows = await tx
        .select({ id: visitImages.id })
        .from(visitImages)
        .where(eq(visitImages.visitId, visitId));
      if (imageRows.length > 0) {
        await tx.delete(tripFeaturedImages).where(
          and(
            eq(tripFeaturedImages.tripId, existingVisit.tripId),
            inArray(
              tripFeaturedImages.visitImageId,
              imageRows.map((row) => row.id)
            )
          )
        );
      }
    }
    const tripStopOrder = await resolveUpdatedTripStopOrder(
      tx,
      {
        id: existingVisit.id,
        kind: 'visit',
        tripId: existingVisit.tripId,
        tripStopOrder: existingVisit.tripStopOrder
      },
      resolvedTripId,
      input.tripStopOrder,
      timestamp,
      existingVisit.id
    );

    const additionalAreas =
      input.additionalAreas ??
      (input.route === undefined
        ? undefined
        : [...legacyVisitArea(input.route), ...(existingVisit.additionalAreas ?? []).slice(1)]);
    const uniqueAdditionalAreas = additionalAreas && [...new Set(additionalAreas)];

    await tx
      .update(parkVisits)
      .set({
        author: input.author === undefined ? existingVisit.author : input.author?.trim() || null,
        excludeFromRoute:
          input.excludeFromRoute === undefined
            ? existingVisit.excludeFromRoute
            : input.excludeFromRoute,
        locationLat:
          input.location === undefined ? existingVisit.locationLat : (input.location?.lat ?? null),
        locationLon:
          input.location === undefined ? existingVisit.locationLon : (input.location?.lon ?? null),
        note: input.note === undefined ? existingVisit.note : input.note?.trim() || null,
        ...(uniqueAdditionalAreas === undefined
          ? {}
          : { additionalAreas: uniqueAdditionalAreas, route: uniqueAdditionalAreas[0] ?? null }),
        ...(input.additionalTrails === undefined
          ? {}
          : { additionalTrails: [...new Set(input.additionalTrails)] }),
        status: input.status ?? existingVisit.status,
        tripId: resolvedTripId,
        tripStopOrder,
        updatedAt: timestamp,
        visitedOn: input.visitedOn ?? existingVisit.visitedOn
      })
      .where(eq(parkVisits.id, visitId));

    const updatedVisit = (await tx.select().from(parkVisits).where(eq(parkVisits.id, visitId)))[0]!;

    await bumpPublicVisitDataVersion(tx, timestamp);

    const existingRouteRelevant = existingVisit.tripId !== null && !existingVisit.excludeFromRoute;
    const updatedRouteRelevant = updatedVisit.tripId !== null && !updatedVisit.excludeFromRoute;
    const routeChanged =
      existingRouteRelevant !== updatedRouteRelevant ||
      existingVisit.status !== updatedVisit.status ||
      (updatedRouteRelevant &&
        ((input.location !== undefined &&
          ((input.location?.lat ?? null) !== existingVisit.locationLat ||
            (input.location?.lon ?? null) !== existingVisit.locationLon)) ||
          resolvedTripId !== existingVisit.tripId ||
          tripStopOrder !== existingVisit.tripStopOrder));
    const affectedTripIds = new Set<number>();

    if (routeChanged) {
      if (existingVisit.tripId !== null) {
        affectedTripIds.add(existingVisit.tripId);
      }

      if (updatedVisit.tripId !== null) {
        affectedTripIds.add(updatedVisit.tripId);
      }
    }

    for (const affectedTripId of affectedTripIds) {
      await invalidatePublicTripRouteCache(tx, affectedTripId);
    }

    const trip =
      updatedVisit.tripId === null
        ? null
        : toTripReference((await getTripRecordById(tx, updatedVisit.tripId))!);

    const trails = (await getVisitTrails(tx, [visitId])).get(visitId) ?? [];
    const savedAreas = (await getVisitAreas(tx, [visitId])).get(visitId);
    return toVisit(
      updatedVisit,
      [],
      trip,
      updatedVisit.tripStopOrder,
      trails,
      input.areaIds !== undefined ? (savedAreas ?? []) : savedAreas
    );
  });
};

export const deleteTrip = async (database: Database, tripId: number) => {
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    const existingTrip = await getTripRecordById(tx, tripId);
    if (!existingTrip) return false;
    const tripStopImageRows = await tx
      .select({
        fullKey: tripStopImages.fullKey,
        thumbKey: tripStopImages.thumbKey,
        uploadKey: tripStopImages.uploadKey
      })
      .from(tripStopImages)
      .innerJoin(tripStops, eq(tripStopImages.tripStopId, tripStops.id))
      .where(eq(tripStops.tripId, tripId));
    const tripStopUploadRows = await tx
      .select({ id: tripStops.id })
      .from(tripStops)
      .where(eq(tripStops.tripId, tripId));
    const pendingUploadRows = (
      await Promise.all(
        tripStopUploadRows.map((row) => listMediaUploadKeysForParent(tx, 'trip-stop', row.id))
      )
    ).flat();
    await tx
      .update(parkVisits)
      .set({
        tripStopOrder: null,
        updatedAt: timestamp
      })
      .where(eq(parkVisits.tripId, tripId));

    const result = await tx.delete(trips).where(eq(trips.id, tripId));

    if (Number(result.rowsAffected) === 0) return false;

    await enqueueMediaCleanup(
      tx,
      [...tripStopImageRows, ...pendingUploadRows].flatMap(getMediaUploadKeys),
      timestamp
    );
    await bumpPublicVisitDataVersion(tx, timestamp);
    return true;
  });
};

export const deleteTripStop = async (database: Database, tripStopId: number) => {
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    const existingTripStop = await findTripStopRecordById(tx, tripStopId);

    if (!existingTripStop) {
      return false;
    }

    const [imageRows, pendingUploadRows] = await Promise.all([
      tx
        .select({
          fullKey: tripStopImages.fullKey,
          thumbKey: tripStopImages.thumbKey,
          uploadKey: tripStopImages.uploadKey
        })
        .from(tripStopImages)
        .where(eq(tripStopImages.tripStopId, tripStopId)),
      listMediaUploadKeysForParent(tx, 'trip-stop', tripStopId)
    ]);
    await tx.delete(tripStops).where(eq(tripStops.id, tripStopId));

    await enqueueMediaCleanup(
      tx,
      [...imageRows, ...pendingUploadRows].flatMap(getMediaUploadKeys),
      timestamp
    );
    await closeTripStopOrderGap(
      tx,
      existingTripStop.tripId,
      existingTripStop.tripStopOrder,
      timestamp
    );
    await bumpPublicVisitDataVersion(tx, timestamp);
    await invalidatePublicTripRouteCache(tx, existingTripStop.tripId);

    return true;
  });
};

export const deleteTripRouteWaypoint = async (database: Database, tripRouteWaypointId: number) => {
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    const existingRouteWaypoint = await tx.query.tripRouteWaypoints.findFirst({
      where: eq(tripRouteWaypoints.id, tripRouteWaypointId)
    });

    if (!existingRouteWaypoint) {
      return false;
    }

    await tx.delete(tripRouteWaypoints).where(eq(tripRouteWaypoints.id, tripRouteWaypointId));
    await closeTripStopOrderGap(
      tx,
      existingRouteWaypoint.tripId,
      existingRouteWaypoint.tripStopOrder,
      timestamp
    );
    await bumpPublicVisitDataVersion(tx, timestamp);
    await invalidatePublicTripRouteCache(tx, existingRouteWaypoint.tripId);

    return true;
  });
};

export const deleteVisit = async (database: Database, visitId: number) => {
  const timestamp = new Date().toISOString();

  return database.transaction(async (tx) => {
    const existingVisit = await findVisitRecordById(tx, visitId);

    if (!existingVisit) {
      return false;
    }

    const [imageRows, pendingUploadRows] = await Promise.all([
      tx
        .select({
          fullKey: visitImages.fullKey,
          thumbKey: visitImages.thumbKey,
          uploadKey: visitImages.uploadKey
        })
        .from(visitImages)
        .where(eq(visitImages.visitId, visitId)),
      listMediaUploadKeysForParent(tx, 'visit', visitId)
    ]);
    await tx.delete(parkVisits).where(eq(parkVisits.id, visitId));

    if (existingVisit.tripId !== null && existingVisit.tripStopOrder !== null) {
      await closeTripStopOrderGap(tx, existingVisit.tripId, existingVisit.tripStopOrder, timestamp);
    }

    await enqueueMediaCleanup(
      tx,
      [...imageRows, ...pendingUploadRows].flatMap(getMediaUploadKeys),
      timestamp
    );
    await bumpPublicVisitDataVersion(tx, timestamp);

    if (existingVisit.tripId !== null && !existingVisit.excludeFromRoute) {
      await invalidatePublicTripRouteCache(tx, existingVisit.tripId);
    }

    return true;
  });
};

export const createVisitImage = async (
  database: Database,
  values: typeof visitImages.$inferInsert
) => {
  return (
    await completeVisitImage(database, {
      ...values,
      uploadKey: values.uploadKey ?? values.fullKey
    })
  ).row;
};

export const countTripStopImages = async (database: DbClient, tripStopId: number) => {
  const rows = await database
    .select({ count: sql<number>`COUNT(*)` })
    .from(tripStopImages)
    .where(eq(tripStopImages.tripStopId, tripStopId));

  return Number(rows[0]?.count ?? 0);
};

export const createTripStopImage = async (
  database: Database,
  values: typeof tripStopImages.$inferInsert
) => {
  return (
    await completeTripStopImage(database, {
      ...values,
      uploadKey: values.uploadKey ?? values.fullKey
    })
  ).row;
};

type CompletedImage<Row> = {
  created: boolean;
  row: Row;
};

export type LegacyImageDerivativeType = 'trip-stop' | 'visit';

export type LegacyImageDerivativeRecord = {
  id: number;
  parentId: number;
  sourceKey: string;
  type: LegacyImageDerivativeType;
};

export type LegacyImageDerivativeCursor = {
  tripStopImageId: number;
  visitImageId: number;
};

const mapLegacyVisitImage = (
  row: typeof visitImages.$inferSelect
): LegacyImageDerivativeRecord => ({
  id: row.id,
  parentId: row.visitId,
  sourceKey: row.fullKey,
  type: 'visit'
});

const mapLegacyTripStopImage = (
  row: typeof tripStopImages.$inferSelect
): LegacyImageDerivativeRecord => ({
  id: row.id,
  parentId: row.tripStopId,
  sourceKey: row.fullKey,
  type: 'trip-stop'
});

export const listLegacyImageDerivativeRecords = async (
  database: Database,
  cursor: LegacyImageDerivativeCursor,
  limit: number
): Promise<LegacyImageDerivativeRecord[]> => {
  const visitRows = await database
    .select()
    .from(visitImages)
    .where(
      and(eq(visitImages.fullKey, visitImages.thumbKey), gt(visitImages.id, cursor.visitImageId))
    )
    .orderBy(asc(visitImages.id))
    .limit(limit);
  const remainingLimit = limit - visitRows.length;

  if (remainingLimit === 0) {
    return visitRows.map(mapLegacyVisitImage);
  }

  const tripStopRows = await database
    .select()
    .from(tripStopImages)
    .where(
      and(
        eq(tripStopImages.fullKey, tripStopImages.thumbKey),
        gt(tripStopImages.id, cursor.tripStopImageId)
      )
    )
    .orderBy(asc(tripStopImages.id))
    .limit(remainingLimit);

  return [...visitRows.map(mapLegacyVisitImage), ...tripStopRows.map(mapLegacyTripStopImage)];
};

export const replaceLegacyImageDerivatives = async (
  database: Database,
  record: LegacyImageDerivativeRecord,
  values: {
    fileSizeBytes: number;
    fullHeight: number;
    fullKey: string;
    fullWidth: number;
    thumbHeight: number;
    thumbKey: string;
    thumbWidth: number;
    updatedAt: string;
  }
) => {
  return database.transaction(async (transaction) => {
    const table = record.type === 'visit' ? visitImages : tripStopImages;
    const result = await transaction
      .update(table)
      .set({
        fileSizeBytes: values.fileSizeBytes,
        fullHeight: values.fullHeight,
        fullKey: values.fullKey,
        fullWidth: values.fullWidth,
        mimeType: 'image/jpeg',
        thumbHeight: values.thumbHeight,
        thumbKey: values.thumbKey,
        thumbWidth: values.thumbWidth,
        updatedAt: values.updatedAt
      })
      .where(
        and(
          eq(table.id, record.id),
          eq(table.fullKey, record.sourceKey),
          eq(table.thumbKey, record.sourceKey)
        )
      );
    const updated = Number(result.rowsAffected) > 0;

    if (updated) {
      await bumpPublicVisitDataVersion(transaction, values.updatedAt);
    }

    return updated;
  });
};

export const findVisitImageByUploadKey = async (
  database: DbClient,
  visitId: number,
  uploadKey: string
) => {
  const rows = await database
    .select()
    .from(visitImages)
    .where(and(eq(visitImages.visitId, visitId), eq(visitImages.uploadKey, uploadKey)))
    .limit(1);

  return rows[0] ?? null;
};

export const findTripStopImageByUploadKey = async (
  database: DbClient,
  tripStopId: number,
  uploadKey: string
) => {
  const rows = await database
    .select()
    .from(tripStopImages)
    .where(and(eq(tripStopImages.tripStopId, tripStopId), eq(tripStopImages.uploadKey, uploadKey)))
    .limit(1);

  return rows[0] ?? null;
};

export const completeVisitImage = async (
  database: Database,
  values: typeof visitImages.$inferInsert & { processingToken?: string | undefined }
): Promise<CompletedImage<typeof visitImages.$inferSelect>> => {
  return database.transaction(async (transaction) => {
    const visit = await findVisitRecordById(transaction, values.visitId);

    if (!visit) {
      throw new RepositoryNotFoundError('Visit not found.');
    }

    if (values.processingToken) {
      const claimRows = await transaction
        .select({ id: mediaUploads.id })
        .from(mediaUploads)
        .where(
          and(
            eq(mediaUploads.processingToken, values.processingToken),
            eq(mediaUploads.uploadKey, values.uploadKey ?? values.fullKey),
            isNull(mediaUploads.settledAt)
          )
        )
        .limit(1);

      if (claimRows.length === 0) {
        const existingImage = await findVisitImageByUploadKey(
          transaction,
          values.visitId,
          values.uploadKey ?? values.fullKey
        );

        if (existingImage) {
          return { created: false, row: existingImage };
        }

        throw new RepositoryValidationError('Upload completion claim expired. Retry completion.');
      }
    }

    const originalName = values.originalName ?? null;
    const uploadKey = values.uploadKey ?? values.fullKey;
    const fullWidth = values.fullWidth ?? null;
    const fullHeight = values.fullHeight ?? null;
    const thumbWidth = values.thumbWidth ?? null;
    const thumbHeight = values.thumbHeight ?? null;
    const fileSizeBytes = values.fileSizeBytes ?? null;
    const insertResult = await transaction.run(sql`
      INSERT INTO visit_images (
        visit_id, upload_key, full_key, thumb_key, original_name, mime_type,
        full_width, full_height, thumb_width, thumb_height,
        file_size_bytes, display_order, created_at, updated_at
      )
      SELECT
        ${values.visitId}, ${uploadKey}, ${values.fullKey}, ${values.thumbKey}, ${originalName}, ${values.mimeType},
        ${fullWidth}, ${fullHeight}, ${thumbWidth}, ${thumbHeight},
        ${fileSizeBytes}, ${values.displayOrder}, ${values.createdAt}, ${values.updatedAt}
      WHERE EXISTS (SELECT 1 FROM park_visits WHERE id = ${values.visitId})
      ON CONFLICT(visit_id, upload_key) DO NOTHING
    `);
    const row = await findVisitImageByUploadKey(transaction, values.visitId, uploadKey);

    const created = Number(insertResult.rowsAffected) > 0;

    if (created) {
      await bumpPublicVisitDataVersion(transaction, values.updatedAt);
    }

    if (await settleMediaUpload(transaction, uploadKey, values.updatedAt, values.processingToken)) {
      // The source upload is not referenced after the generated files are saved.
      // Keep it recoverable for the same window as a deleted image.
      await enqueueMediaCleanup(transaction, [uploadKey], values.updatedAt);
    }

    return { created, row: row! };
  });
};

export const completeTripStopImage = async (
  database: Database,
  values: typeof tripStopImages.$inferInsert & { processingToken?: string | undefined }
): Promise<CompletedImage<typeof tripStopImages.$inferSelect>> => {
  return database.transaction(async (transaction) => {
    const uploadKey = values.uploadKey ?? values.fullKey;
    const originalName = values.originalName ?? null;
    const fullWidth = values.fullWidth ?? null;
    const fullHeight = values.fullHeight ?? null;
    const thumbWidth = values.thumbWidth ?? null;
    const thumbHeight = values.thumbHeight ?? null;
    const fileSizeBytes = values.fileSizeBytes ?? null;

    if (values.processingToken) {
      const claimRows = await transaction
        .select({ id: mediaUploads.id })
        .from(mediaUploads)
        .where(
          and(
            eq(mediaUploads.processingToken, values.processingToken),
            eq(mediaUploads.uploadKey, uploadKey),
            isNull(mediaUploads.settledAt)
          )
        )
        .limit(1);

      if (claimRows.length === 0) {
        const existingImage = await findTripStopImageByUploadKey(
          transaction,
          values.tripStopId,
          uploadKey
        );

        if (existingImage) {
          return { created: false, row: existingImage };
        }

        throw new RepositoryValidationError('Upload completion claim expired. Retry completion.');
      }
    }
    const insertResult = await transaction.run(sql`
      INSERT INTO trip_stop_images (
        trip_stop_id, upload_key, full_key, thumb_key, original_name, mime_type,
        full_width, full_height, thumb_width, thumb_height,
        file_size_bytes, display_order, created_at, updated_at
      )
      SELECT
        ${values.tripStopId}, ${uploadKey}, ${values.fullKey}, ${values.thumbKey}, ${originalName}, ${values.mimeType},
        ${fullWidth}, ${fullHeight}, ${thumbWidth}, ${thumbHeight},
        ${fileSizeBytes}, ${values.displayOrder}, ${values.createdAt}, ${values.updatedAt}
      WHERE EXISTS (SELECT 1 FROM trip_stops WHERE id = ${values.tripStopId})
        AND (
          SELECT COUNT(*) FROM trip_stop_images WHERE trip_stop_id = ${values.tripStopId}
        ) < ${MAX_TRIP_STOP_IMAGES}
      ON CONFLICT(trip_stop_id, upload_key) DO NOTHING
    `);
    const row = await findTripStopImageByUploadKey(transaction, values.tripStopId, uploadKey);

    if (row) {
      const created = Number(insertResult.rowsAffected) > 0;

      if (created) {
        await bumpPublicVisitDataVersion(transaction, values.updatedAt);
      }

      if (
        await settleMediaUpload(transaction, uploadKey, values.updatedAt, values.processingToken)
      ) {
        // The source upload is not referenced after the generated files are saved.
        // Keep it recoverable for the same window as a deleted image.
        await enqueueMediaCleanup(transaction, [uploadKey], values.updatedAt);
      }

      return { created, row };
    }

    const tripStop = await findTripStopRecordById(transaction, values.tripStopId);

    if (!tripStop) {
      throw new RepositoryNotFoundError('Trip stop not found.');
    }

    throw new RepositoryValidationError(
      `Trip stop already has the maximum of ${MAX_TRIP_STOP_IMAGES} images.`
    );
  });
};

export const findTripStopImageById = async (database: DbClient, imageId: number) => {
  const rows = await database
    .select()
    .from(tripStopImages)
    .where(eq(tripStopImages.id, imageId))
    .limit(1);

  return rows[0] ?? null;
};

export const findVisitImageById = async (database: DbClient, imageId: number) => {
  const rows = await database
    .select()
    .from(visitImages)
    .where(eq(visitImages.id, imageId))
    .limit(1);

  return rows[0] ?? null;
};

export const deleteVisitImage = async (database: Database, imageId: number) => {
  const timestamp = new Date().toISOString();

  return database.transaction(async (transaction) => {
    const image = await findVisitImageById(transaction, imageId);

    if (!image) {
      return false;
    }

    await transaction.delete(visitImages).where(eq(visitImages.id, imageId));

    await enqueueMediaCleanup(transaction, getMediaUploadKeys(image), timestamp);
    await bumpPublicVisitDataVersion(transaction, timestamp);

    return true;
  });
};

export const deleteTripStopImage = async (database: Database, imageId: number) => {
  const timestamp = new Date().toISOString();

  return database.transaction(async (transaction) => {
    const image = await findTripStopImageById(transaction, imageId);

    if (!image) {
      return false;
    }

    await transaction.delete(tripStopImages).where(eq(tripStopImages.id, imageId));

    await enqueueMediaCleanup(transaction, getMediaUploadKeys(image), timestamp);
    await bumpPublicVisitDataVersion(transaction, timestamp);

    return true;
  });
};

export const reorderVisitImages = async (
  database: Database,
  visitId: number,
  orderedImageIds: number[]
) => {
  const existing = await database
    .select({ id: visitImages.id })
    .from(visitImages)
    .where(eq(visitImages.visitId, visitId));

  const existingIds = new Set(existing.map((r) => r.id));
  if (
    orderedImageIds.length !== existingIds.size ||
    !orderedImageIds.every((id) => existingIds.has(id))
  ) {
    throw new Error('Invalid image order: IDs do not match visit images.');
  }

  const timestamp = new Date().toISOString();

  for (let index = 0; index < orderedImageIds.length; index++) {
    const imageId = orderedImageIds[index]!;
    await database
      .update(visitImages)
      .set({ displayOrder: index, updatedAt: timestamp })
      .where(eq(visitImages.id, imageId));
  }

  await bumpPublicVisitDataVersion(database, timestamp);
};

export const reorderTripStopImages = async (
  database: Database,
  tripStopId: number,
  orderedImageIds: number[]
) => {
  const existing = await database
    .select({ id: tripStopImages.id })
    .from(tripStopImages)
    .where(eq(tripStopImages.tripStopId, tripStopId));

  const existingIds = new Set(existing.map((row) => row.id));

  if (
    orderedImageIds.length !== existingIds.size ||
    !orderedImageIds.every((id) => existingIds.has(id))
  ) {
    throw new Error('Invalid image order: IDs do not match trip stop images.');
  }

  const timestamp = new Date().toISOString();

  for (let index = 0; index < orderedImageIds.length; index++) {
    const imageId = orderedImageIds[index]!;
    await database
      .update(tripStopImages)
      .set({ displayOrder: index, updatedAt: timestamp })
      .where(eq(tripStopImages.id, imageId));
  }

  await bumpPublicVisitDataVersion(database, timestamp);
};

export const upsertCatalogParks = async (database: DbClient, inputs: UpsertCatalogParkInput[]) => {
  const valuesWithImportedFields = inputs.map((values) => ({
    ...values,
    importedAreaKm2: values.areaKm2,
    importedLengthKm: values.lengthKm ?? null,
    importedDisplayTypeName: values.displayTypeName,
    importedEstablishmentYear: values.establishmentYear,
    importedHasMagnet: values.hasMagnet,
    importedMarkerLat: values.markerLat,
    importedMarkerLon: values.markerLon,
    importedLocationLabel: values.locationLabel,
    importedParkUrl: values.parkUrl,
    importedName: values.name,
    importedPostalCode: values.postalCode,
    importedPostalOffice: values.postalOffice,
    importedSlug: values.slug
  }));

  await database
    .insert(parks)
    .values(valuesWithImportedFields)
    .onConflictDoUpdate({
      // Reuse the inserted row so large geometries are not sent a second time.
      set: {
        areaKm2: sql`CASE
          WHEN ${parks.areaKm2} IS ${parks.importedAreaKm2}
            THEN excluded.imported_area_km2
          ELSE ${parks.areaKm2}
        END`,
        lengthKm: sql`CASE
          WHEN ${parks.lengthKm} IS ${parks.importedLengthKm}
            THEN excluded.imported_length_km
          ELSE ${parks.lengthKm}
        END`,
        bboxMaxLat: sql`excluded.bbox_max_lat`,
        bboxMaxLon: sql`excluded.bbox_max_lon`,
        bboxMinLat: sql`excluded.bbox_min_lat`,
        bboxMinLon: sql`excluded.bbox_min_lon`,
        boundaryGeojson: sql`excluded.boundary_geojson`,
        catalogStatus: sql`excluded.catalog_status`,
        areaLinkOnly: sql`excluded.area_link_only`,
        displayTypeName: sql`CASE
          WHEN ${parks.displayTypeName} IS ${parks.importedDisplayTypeName}
            THEN excluded.imported_display_type_name
          ELSE ${parks.displayTypeName}
        END`,
        establishmentYear: sql`CASE
          WHEN ${parks.establishmentYear} IS ${parks.importedEstablishmentYear}
            THEN excluded.imported_establishment_year
          ELSE ${parks.establishmentYear}
        END`,
        hasMagnet: sql`CASE
          WHEN ${parks.hasMagnet} IS ${parks.importedHasMagnet}
            THEN excluded.imported_has_magnet
          ELSE ${parks.hasMagnet}
        END`,
        importedAreaKm2: sql`excluded.imported_area_km2`,
        importedLengthKm: sql`excluded.imported_length_km`,
        importedDisplayTypeName: sql`excluded.imported_display_type_name`,
        importedEstablishmentYear: sql`excluded.imported_establishment_year`,
        importedHasMagnet: sql`excluded.imported_has_magnet`,
        importedMarkerLat: sql`excluded.imported_marker_lat`,
        importedMarkerLon: sql`excluded.imported_marker_lon`,
        importedLocationLabel: sql`excluded.imported_location_label`,
        importedParkUrl: sql`excluded.imported_park_url`,
        importedName: sql`excluded.imported_name`,
        importedPostalCode: sql`excluded.imported_postal_code`,
        importedPostalOffice: sql`excluded.imported_postal_office`,
        importedSlug: sql`excluded.imported_slug`,
        lastImportRunId: sql`excluded.last_import_run_id`,
        locationLabel: sql`CASE
          WHEN ${parks.locationLabel} IS ${parks.importedLocationLabel}
            THEN excluded.imported_location_label
          ELSE ${parks.locationLabel}
        END`,
        parkUrl: sql`CASE
          WHEN ${parks.parkUrl} IS ${parks.importedParkUrl}
            THEN excluded.imported_park_url
          ELSE ${parks.parkUrl}
        END`,
        managedByLipasImport: sql`excluded.managed_by_lipas_import`,
        markerLat: sql`CASE
          WHEN ${parks.markerLat} IS ${parks.importedMarkerLat}
            AND ${parks.markerLon} IS ${parks.importedMarkerLon}
            THEN excluded.imported_marker_lat
          ELSE ${parks.markerLat}
        END`,
        markerLon: sql`CASE
          WHEN ${parks.markerLat} IS ${parks.importedMarkerLat}
            AND ${parks.markerLon} IS ${parks.importedMarkerLon}
            THEN excluded.imported_marker_lon
          ELSE ${parks.markerLon}
        END`,
        municipalityCode: sql`excluded.municipality_code`,
        name: sql`CASE
          WHEN ${parks.name} IS ${parks.importedName}
            THEN excluded.imported_name
          ELSE ${parks.name}
        END`,
        postalCode: sql`CASE
          WHEN ${parks.postalCode} IS ${parks.importedPostalCode}
            THEN excluded.imported_postal_code
          ELSE ${parks.postalCode}
        END`,
        postalOffice: sql`CASE
          WHEN ${parks.postalOffice} IS ${parks.importedPostalOffice}
            THEN excluded.imported_postal_office
          ELSE ${parks.postalOffice}
        END`,
        slug: sql`CASE
          WHEN ${parks.slug} IS ${parks.importedSlug}
            THEN excluded.imported_slug
          ELSE ${parks.slug}
        END`,
        sourceEventDate: sql`excluded.source_event_date`,
        typeId: sql`excluded.type_id`,
        updatedAt: sql`excluded.updated_at`
      },
      target: parks.lipasId
    });
};

export const markMissingParksInactive = async (
  database: DbClient,
  activeLipasIds: number[],
  lastImportRunId: number,
  updatedAt: string,
  scopeCondition?: ReturnType<typeof and>
) => {
  const managed = and(eq(parks.managedByLipasImport, true), scopeCondition);
  if (activeLipasIds.length === 0) {
    await database
      .update(parks)
      .set({
        catalogStatus: 'inactive',
        lastImportRunId,
        updatedAt
      })
      .where(managed);
    return;
  }

  await database
    .update(parks)
    .set({
      catalogStatus: 'inactive',
      lastImportRunId,
      updatedAt
    })
    .where(
      and(eq(parks.catalogStatus, 'active'), managed, notInArray(parks.lipasId, activeLipasIds))
    );
};

const buildCatalogListEtagSeedQuery = (
  database: Database,
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {}
) => {
  return database
    .select({
      activeCount: sql<number>`COUNT(*)`,
      latestImportRunId: sql<number | null>`MAX(${parks.lastImportRunId})`,
      latestUpdatedAt: sql<string | null>`MAX(${parks.updatedAt})`
    })
    .from(parks)
    .innerJoin(parkTypes, eq(parks.typeId, parkTypes.id))
    .where(visibleCatalogWhere(options));
};

const toCatalogListEtagSeed = (
  summary: {
    activeCount: number;
    latestImportRunId: number | null;
    latestUpdatedAt: string | null;
  },
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {}
) => {
  const filterKey =
    [
      options.typeSlug ? `type:${options.typeSlug}` : null,
      options.categorySlug ? `category:${options.categorySlug}` : null
    ]
      .filter(Boolean)
      .join('|') || null;

  return {
    activeCount: summary.activeCount,
    filterKey,
    latestImportRunId: summary.latestImportRunId,
    latestUpdatedAt: summary.latestUpdatedAt,
    typeSlug: options.typeSlug ?? null
  };
};

export const getCatalogListEtagSeed = async (
  database: Database,
  options: { categorySlug?: SupportedParkCategorySlug; typeSlug?: SupportedParkTypeSlug } = {}
) => {
  const summary = (await buildCatalogListEtagSeedQuery(database, options))[0]!;

  return toCatalogListEtagSeed(summary, options);
};

export const getPublicVisitSummaryEtagSeed = async (
  database: Database
): Promise<PublicVisitSummaryEtagSeed> => {
  const [catalogRows, versionRows] = await database.batch([
    buildCatalogListEtagSeedQuery(database),
    buildPublicVisitDataVersionRecordQuery(database)
  ]);
  const catalog = catalogRows[0]!;
  const version = toPublicVisitVersion(versionRows[0] ?? null);

  return {
    activeCount: catalog.activeCount,
    latestCatalogImportRunId: catalog.latestImportRunId,
    latestCatalogUpdatedAt: catalog.latestUpdatedAt,
    publicUpdatedAt: version.updatedAt,
    publicVersion: version.version
  };
};

export const findAdminByEmailAndGoogleSub = async (
  db: DbClient,
  email: string,
  googleSub: string
) => {
  const rows = await db
    .select()
    .from(admins)
    .where(and(eq(admins.email, normalizeAdminEmail(email)), eq(admins.googleSub, googleSub)))
    .limit(1);
  return rows[0] ?? null;
};

export const normalizeAdminEmail = (email: string) => email.trim().toLowerCase();

export const findAdminByEmail = async (db: DbClient, email: string) => {
  const rows = await db
    .select()
    .from(admins)
    .where(eq(admins.email, normalizeAdminEmail(email)))
    .limit(1);
  return rows[0] ?? null;
};

export const findAdminById = async (db: DbClient, id: number) => {
  const rows = await db.select().from(admins).where(eq(admins.id, id)).limit(1);
  return rows[0] ?? null;
};

export const findAdminByGoogleSub = async (db: DbClient, googleSub: string) => {
  const rows = await db.select().from(admins).where(eq(admins.googleSub, googleSub)).limit(1);
  return rows[0] ?? null;
};

export type AdminUser = {
  createdAt: string;
  email: string;
  id: number;
  isEnrolled: boolean;
  isSuperAdmin: boolean;
  updatedAt: string;
};

const toAdminUser = (admin: typeof admins.$inferSelect): AdminUser => ({
  createdAt: admin.createdAt,
  email: admin.email,
  id: admin.id,
  isEnrolled: admin.googleSub !== null,
  isSuperAdmin: admin.superAdmin,
  updatedAt: admin.updatedAt
});

export const listAdminUsers = async (database: Database) => {
  const rows = await database.select().from(admins).orderBy(asc(admins.email));
  return rows.map(toAdminUser);
};

export class AdminSelfModificationError extends Error {
  constructor() {
    super('A super admin cannot modify their own account.');
    this.name = 'AdminSelfModificationError';
  }
}

export const updateAdminUser = async (
  database: Database,
  params: { adminId: number; isSuperAdmin: boolean; actingAdminId: number }
) => {
  if (params.adminId === params.actingAdminId) {
    throw new AdminSelfModificationError();
  }

  return database.transaction(async (transaction) => {
    const existingAdmin = await findAdminById(transaction, params.adminId);

    if (!existingAdmin) {
      return null;
    }

    const updatedAt = new Date().toISOString();
    await transaction
      .update(admins)
      .set({ superAdmin: params.isSuperAdmin, updatedAt })
      .where(eq(admins.id, params.adminId));

    return toAdminUser({
      ...existingAdmin,
      superAdmin: params.isSuperAdmin,
      updatedAt
    });
  });
};

export const removeAdminUser = async (
  database: Database,
  params: { adminId: number; actingAdminId: number }
) => {
  if (params.adminId === params.actingAdminId) {
    throw new AdminSelfModificationError();
  }

  return database.transaction(async (transaction) => {
    const existingAdmin = await findAdminById(transaction, params.adminId);

    if (!existingAdmin) {
      return false;
    }

    await transaction
      .delete(adminInvitations)
      .where(eq(adminInvitations.createdByAdminId, params.adminId));

    const result = await transaction.delete(admins).where(eq(admins.id, params.adminId));
    return Number(result.rowsAffected) > 0;
  });
};

export class AdminAlreadyEnrolledError extends Error {
  constructor() {
    super('The email already belongs to an enrolled admin.');
    this.name = 'AdminAlreadyEnrolledError';
  }
}

const hashAdminInvitationToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export const isAdminInvitationUsable = async (database: Database, token: string) => {
  if (token.length === 0 || token.length > 256) {
    return false;
  }

  const now = new Date().toISOString();
  const rows = await database
    .select({ id: adminInvitations.id })
    .from(adminInvitations)
    .where(
      and(
        eq(adminInvitations.tokenHash, hashAdminInvitationToken(token)),
        gt(adminInvitations.expiresAt, now),
        isNull(adminInvitations.usedAt),
        isNull(adminInvitations.revokedAt)
      )
    )
    .limit(1);

  return rows.length > 0;
};

export const createAdminInvitation = async (
  database: Database,
  params: { createdByAdminId: number; email: string }
) => {
  const email = normalizeAdminEmail(params.email);
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashAdminInvitationToken(token);
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 30 * 60 * 1000);

  await database.transaction(async (transaction) => {
    const existingAdmin = await findAdminByEmail(transaction, email);

    if (existingAdmin?.googleSub) {
      throw new AdminAlreadyEnrolledError();
    }

    await transaction
      .update(adminInvitations)
      .set({ revokedAt: createdAt.toISOString() })
      .where(
        and(
          eq(adminInvitations.email, email),
          isNull(adminInvitations.usedAt),
          isNull(adminInvitations.revokedAt)
        )
      );

    await transaction.insert(adminInvitations).values({
      createdAt: createdAt.toISOString(),
      createdByAdminId: params.createdByAdminId,
      email,
      expiresAt: expiresAt.toISOString(),
      tokenHash
    });
  });

  return {
    email,
    expiresAt: expiresAt.toISOString(),
    token
  };
};

export const acceptAdminInvitation = async (
  database: Database,
  params: { email: string; googleSub: string; token: string }
) => {
  if (params.token.length === 0 || params.token.length > 256) {
    return false;
  }

  const now = new Date().toISOString();
  const tokenHash = hashAdminInvitationToken(params.token);
  const email = normalizeAdminEmail(params.email);

  return database.transaction(async (transaction) => {
    const invitationRows = await transaction
      .select()
      .from(adminInvitations)
      .where(
        and(
          eq(adminInvitations.tokenHash, tokenHash),
          gt(adminInvitations.expiresAt, now),
          isNull(adminInvitations.usedAt),
          isNull(adminInvitations.revokedAt)
        )
      )
      .limit(1);
    const invitation = invitationRows[0];

    if (!invitation || invitation.email !== email) {
      return false;
    }

    const existingAdmin = await findAdminByEmail(transaction, email);
    const subjectOwner = await findAdminByGoogleSub(transaction, params.googleSub);

    if (subjectOwner && (!existingAdmin || subjectOwner.id !== existingAdmin.id)) {
      return false;
    }

    if (existingAdmin?.googleSub && existingAdmin.googleSub !== params.googleSub) {
      return false;
    }

    if (existingAdmin) {
      await transaction
        .update(admins)
        .set({ googleSub: params.googleSub, updatedAt: now })
        .where(eq(admins.id, existingAdmin.id));
    } else {
      await transaction.insert(admins).values({
        createdAt: now,
        email,
        googleSub: params.googleSub,
        updatedAt: now
      });
    }

    await transaction
      .update(adminInvitations)
      .set({ usedAt: now })
      .where(eq(adminInvitations.id, invitation.id));

    return true;
  });
};
