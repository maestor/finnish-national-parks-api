import {
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';

export const importRuns = sqliteTable('import_runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  sourceUrl: text('source_url').notNull(),
  activeCount: integer('active_count').notNull(),
  importedAt: text('imported_at').notNull(),
  responseShapeVersion: text('response_shape_version').notNull()
});

export const parkImportNotifications = sqliteTable('park_import_notifications', {
  importRunId: integer('import_run_id')
    .primaryKey()
    .references(() => importRuns.id),
  parksJson: text('parks_json').notNull()
});

export const parkTypes = sqliteTable(
  'park_types',
  {
    id: integer('id').primaryKey(),
    code: integer('code').notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull()
  },
  (table) => ({
    codeIndex: uniqueIndex('park_types_code_idx').on(table.code),
    slugIndex: uniqueIndex('park_types_slug_idx').on(table.slug)
  })
);

export const parks = sqliteTable(
  'parks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    lipasId: integer('lipas_id').notNull(),
    managedByLipasImport: integer('managed_by_lipas_import', { mode: 'boolean' })
      .notNull()
      .default(true),
    typeId: integer('type_id')
      .notNull()
      .references(() => parkTypes.id),
    slug: text('slug').notNull(),
    importedSlug: text('imported_slug'),
    name: text('name').notNull(),
    importedName: text('imported_name'),
    displayTypeName: text('display_type_name'),
    description: text('description'),
    importedDisplayTypeName: text('imported_display_type_name'),
    areaKm2: real('area_km2'),
    importedAreaKm2: real('imported_area_km2'),
    lengthKm: real('length_km'),
    importedLengthKm: real('imported_length_km'),
    establishmentYear: integer('establishment_year'),
    importedEstablishmentYear: integer('imported_establishment_year'),
    hasMagnet: integer('has_magnet', { mode: 'boolean' }).notNull().default(false),
    importedHasMagnet: integer('imported_has_magnet', { mode: 'boolean' }).notNull().default(false),
    locationLabel: text('location_label').notNull(),
    importedLocationLabel: text('imported_location_label'),
    postalCode: text('postal_code'),
    importedPostalCode: text('imported_postal_code'),
    postalOffice: text('postal_office'),
    importedPostalOffice: text('imported_postal_office'),
    logoKey: text('logo_key'),
    logoUpdatedAt: text('logo_updated_at'),
    mapKey: text('map_key'),
    mapUpdatedAt: text('map_updated_at'),
    municipalityCode: integer('municipality_code'),
    parkUrl: text('park_url'),
    importedParkUrl: text('imported_park_url'),
    sourceEventDate: text('source_event_date'),
    boundaryGeojson: text('boundary_geojson').notNull(),
    bboxMinLon: real('bbox_min_lon').notNull(),
    bboxMinLat: real('bbox_min_lat').notNull(),
    bboxMaxLon: real('bbox_max_lon').notNull(),
    bboxMaxLat: real('bbox_max_lat').notNull(),
    markerLon: real('marker_lon').notNull(),
    markerLat: real('marker_lat').notNull(),
    importedMarkerLon: real('imported_marker_lon'),
    importedMarkerLat: real('imported_marker_lat'),
    catalogStatus: text('catalog_status').notNull(),
    areaLinkOnly: integer('area_link_only', { mode: 'boolean' }).notNull().default(false),
    trailPublicationRole: text('trail_publication_role', { enum: ['independent', 'area_member'] })
      .notNull()
      .default('independent'),
    removed: integer('removed', { mode: 'boolean' }).notNull().default(false),
    lastImportRunId: integer('last_import_run_id')
      .notNull()
      .references(() => importRuns.id),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    lipasIdIndex: uniqueIndex('parks_lipas_id_idx').on(table.lipasId),
    managedByLipasImportIndex: index('parks_managed_by_lipas_import_idx').on(
      table.managedByLipasImport
    ),
    slugIndex: uniqueIndex('parks_slug_idx').on(table.slug),
    typeIndex: index('parks_type_id_idx').on(table.typeId),
    statusIndex: index('parks_catalog_status_idx').on(table.catalogStatus),
    removedIndex: index('parks_removed_idx').on(table.removed)
  })
);

export const parkAreaLinks = sqliteTable(
  'park_area_links',
  {
    areaId: integer('area_id')
      .primaryKey()
      .notNull()
      .references(() => parks.id),
    mainParkId: integer('main_park_id')
      .notNull()
      .references(() => parks.id),
    isRestStop: integer('is_rest_stop', { mode: 'boolean' }).notNull().default(false)
  },
  (table) => ({
    mainParkIndex: index('park_area_links_main_park_idx').on(table.mainParkId, table.areaId)
  })
);

export const parkAreaAutoLinkExclusions = sqliteTable('park_area_auto_link_exclusions', {
  areaId: integer('area_id')
    .primaryKey()
    .notNull()
    .references(() => parks.id)
});

export const trailAreaLinks = sqliteTable(
  'trail_area_links',
  {
    trailId: integer('trail_id')
      .notNull()
      .references(() => parks.id),
    areaId: integer('area_id')
      .notNull()
      .references(() => parks.id),
    automaticMatch: integer('automatic_match', { mode: 'boolean' }).notNull().default(false),
    override: text('override', { enum: ['include', 'exclude'] }),
    overlapMetres: real('overlap_metres'),
    routeMetres: real('route_metres'),
    overlapRatio: real('overlap_ratio'),
    calculationMethod: text('calculation_method'),
    geometryFingerprint: text('geometry_fingerprint'),
    geometryQuality: text('geometry_quality'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    primaryKey: primaryKey({ columns: [table.trailId, table.areaId] }),
    areaIndex: index('trail_area_links_area_idx').on(table.areaId, table.trailId)
  })
);

export const trips = sqliteTable(
  'trips',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description'),
    status: text('status', { enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    startingPointLabel: text('starting_point_label'),
    startingPointLat: real('starting_point_lat'),
    startingPointLon: real('starting_point_lon'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    nameIndex: index('trips_name_idx').on(table.name),
    slugIndex: uniqueIndex('trips_slug_idx').on(table.slug)
  })
);

export const tripRoutes = sqliteTable(
  'trip_routes',
  {
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    routeJson: text('route_json').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    primaryKey: primaryKey({ columns: [table.tripId, table.fingerprint] })
  })
);

export const tripStops = sqliteTable(
  'trip_stops',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    tripStopOrder: integer('trip_stop_order').notNull(),
    visitedOn: text('visited_on').notNull(),
    label: text('label').notNull(),
    displayName: text('display_name'),
    lat: real('lat').notNull(),
    lon: real('lon').notNull(),
    note: text('note'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    tripIdIndex: index('trip_stops_trip_id_idx').on(table.tripId),
    tripStopOrderIndex: index('trip_stops_trip_stop_order_idx').on(
      table.tripId,
      table.tripStopOrder
    )
  })
);

export const tripRouteWaypoints = sqliteTable(
  'trip_route_waypoints',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripId: integer('trip_id')
      .notNull()
      .references(() => trips.id, { onDelete: 'cascade' }),
    tripStopOrder: integer('trip_stop_order').notNull(),
    label: text('label').notNull(),
    lat: real('lat').notNull(),
    lon: real('lon').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    tripIdIndex: index('trip_route_waypoints_trip_id_idx').on(table.tripId),
    tripStopOrderIndex: index('trip_route_waypoints_trip_stop_order_idx').on(
      table.tripId,
      table.tripStopOrder
    )
  })
);

export const parkVisits = sqliteTable(
  'park_visits',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    parkId: integer('park_id')
      .notNull()
      .references(() => parks.id),
    tripId: integer('trip_id').references(() => trips.id, { onDelete: 'set null' }),
    tripStopOrder: integer('trip_stop_order'),
    visitedOn: text('visited_on').notNull(),
    locationLat: real('location_lat'),
    locationLon: real('location_lon'),
    note: text('note'),
    route: text('route'),
    additionalAreas: text('additional_areas', { mode: 'json' }).$type<string[]>(),
    additionalTrails: text('additional_trails', { mode: 'json' })
      .$type<string[]>()
      .notNull()
      .default([]),
    excludeFromRoute: integer('exclude_from_route', { mode: 'boolean' }).notNull().default(false),
    status: text('status', { enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    author: text('author'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    parkIdIndex: index('park_visits_park_id_idx').on(table.parkId),
    tripIdIndex: index('park_visits_trip_id_idx').on(table.tripId),
    tripStopOrderIndex: index('park_visits_trip_stop_order_idx').on(
      table.tripId,
      table.tripStopOrder
    ),
    visitedOnIndex: index('park_visits_visited_on_idx').on(table.visitedOn)
  })
);

export const visitAreas = sqliteTable(
  'visit_areas',
  {
    visitId: integer('visit_id')
      .notNull()
      .references(() => parkVisits.id, { onDelete: 'cascade' }),
    areaId: integer('area_id')
      .notNull()
      .references(() => parkAreaLinks.areaId)
  },
  (table) => ({
    primaryKey: primaryKey({ columns: [table.visitId, table.areaId] }),
    areaIndex: index('visit_areas_area_idx').on(table.areaId, table.visitId)
  })
);

export const visitTrails = sqliteTable(
  'visit_trails',
  {
    visitId: integer('visit_id')
      .notNull()
      .references(() => parkVisits.id, { onDelete: 'cascade' }),
    trailId: integer('trail_id')
      .notNull()
      .references(() => parks.id)
  },
  (table) => ({
    primaryKey: primaryKey({ columns: [table.visitId, table.trailId] }),
    trailIndex: index('visit_trails_trail_idx').on(table.trailId, table.visitId)
  })
);

export const visitImages = sqliteTable(
  'visit_images',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    visitId: integer('visit_id')
      .notNull()
      .references(() => parkVisits.id, { onDelete: 'cascade' }),
    uploadKey: text('upload_key'),
    fullKey: text('full_key').notNull(),
    thumbKey: text('thumb_key').notNull(),
    originalName: text('original_name'),
    mimeType: text('mime_type').notNull(),
    fullWidth: integer('full_width'),
    fullHeight: integer('full_height'),
    thumbWidth: integer('thumb_width'),
    thumbHeight: integer('thumb_height'),
    fileSizeBytes: integer('file_size_bytes'),
    displayOrder: integer('display_order').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    visitIdIndex: index('visit_images_visit_id_idx').on(table.visitId),
    visitUploadIdentityIndex: uniqueIndex('visit_images_visit_full_key_idx').on(
      table.visitId,
      table.fullKey
    ),
    visitUploadKeyIndex: uniqueIndex('visit_images_visit_upload_key_idx').on(
      table.visitId,
      table.uploadKey
    ),
    orderIndex: index('visit_images_order_idx').on(table.visitId, table.displayOrder)
  })
);

export const tripStopImages = sqliteTable(
  'trip_stop_images',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    tripStopId: integer('trip_stop_id')
      .notNull()
      .references(() => tripStops.id, { onDelete: 'cascade' }),
    uploadKey: text('upload_key'),
    fullKey: text('full_key').notNull(),
    thumbKey: text('thumb_key').notNull(),
    originalName: text('original_name'),
    mimeType: text('mime_type').notNull(),
    fullWidth: integer('full_width'),
    fullHeight: integer('full_height'),
    thumbWidth: integer('thumb_width'),
    thumbHeight: integer('thumb_height'),
    fileSizeBytes: integer('file_size_bytes'),
    displayOrder: integer('display_order').notNull().default(0),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    orderIndex: index('trip_stop_images_order_idx').on(table.tripStopId, table.displayOrder),
    tripStopIdIndex: index('trip_stop_images_trip_stop_id_idx').on(table.tripStopId),
    tripStopUploadIdentityIndex: uniqueIndex('trip_stop_images_trip_stop_full_key_idx').on(
      table.tripStopId,
      table.fullKey
    ),
    tripStopUploadKeyIndex: uniqueIndex('trip_stop_images_trip_stop_upload_key_idx').on(
      table.tripStopId,
      table.uploadKey
    )
  })
);

export const mediaUploads = sqliteTable(
  'media_uploads',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    parentType: text('parent_type').notNull(),
    parentId: integer('parent_id').notNull(),
    uploadKey: text('upload_key').notNull(),
    fullKey: text('full_key').notNull(),
    thumbKey: text('thumb_key').notNull(),
    processingToken: text('processing_token'),
    processingStartedAt: text('processing_started_at'),
    expiresAt: text('expires_at').notNull(),
    settledAt: text('settled_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    expiryIndex: index('media_uploads_expiry_idx').on(table.settledAt, table.expiresAt),
    parentIndex: index('media_uploads_parent_idx').on(table.parentType, table.parentId),
    uploadKeyIndex: uniqueIndex('media_uploads_upload_key_idx').on(table.uploadKey)
  })
);

export const mediaCleanupTasks = sqliteTable(
  'media_cleanup_tasks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    key: text('key').notNull(),
    eligibleAt: text('eligible_at').notNull(),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastAttemptAt: text('last_attempt_at'),
    lastError: text('last_error'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    eligibleAtIndex: index('media_cleanup_tasks_eligible_at_idx').on(table.eligibleAt),
    keyIndex: uniqueIndex('media_cleanup_tasks_key_idx').on(table.key)
  })
);

export const tripFeaturedImages = sqliteTable(
  'trip_featured_images',
  {
    tripId: integer('trip_id')
      .primaryKey()
      .references(() => trips.id, { onDelete: 'cascade' }),
    visitImageId: integer('visit_image_id').references(() => visitImages.id, {
      onDelete: 'cascade'
    }),
    tripStopImageId: integer('trip_stop_image_id').references(() => tripStopImages.id, {
      onDelete: 'cascade'
    }),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    visitImageIndex: index('trip_featured_visit_image_idx').on(table.visitImageId),
    tripStopImageIndex: index('trip_featured_trip_stop_image_idx').on(table.tripStopImageId)
  })
);

export const parkFeaturedImages = sqliteTable(
  'park_featured_images',
  {
    parkId: integer('park_id')
      .primaryKey()
      .references(() => parks.id, { onDelete: 'cascade' }),
    visitImageId: integer('visit_image_id')
      .notNull()
      .references(() => visitImages.id, { onDelete: 'cascade' })
  },
  (table) => ({ visitImageIndex: index('park_featured_visit_image_idx').on(table.visitImageId) })
);

export const publicDataVersions = sqliteTable('public_data_versions', {
  key: text('key').primaryKey(),
  version: integer('version').notNull(),
  updatedAt: text('updated_at').notNull()
});

export const catalogLinkRevision = sqliteTable('catalog_link_revision', {
  id: integer('id').primaryKey(),
  revision: integer('revision').notNull()
});

export const tripPlannerBudgetWindows = sqliteTable(
  'trip_planner_budget_windows',
  {
    key: text('key').primaryKey(),
    requestCount: integer('request_count').notNull(),
    windowStartedAt: integer('window_started_at').notNull()
  },
  (table) => ({
    expiryIndex: index('trip_planner_budget_windows_expiry_idx').on(table.windowStartedAt)
  })
);

export const yearReviewShares = sqliteTable(
  'year_review_shares',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    year: integer('year').notNull(),
    shareId: text('share_id').notNull(),
    storyJson: text('story_json').notNull(),
    generatedAt: text('generated_at').notNull(),
    publishedAt: text('published_at').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    shareIdIndex: uniqueIndex('year_review_shares_share_id_idx').on(table.shareId),
    yearIndex: uniqueIndex('year_review_shares_year_idx').on(table.year)
  })
);

export const dateRangeReviewShares = sqliteTable(
  'date_range_review_shares',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    name: text('name').notNull(),
    overviewSlug: text('overview_slug').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    shareId: text('share_id').notNull(),
    storyJson: text('story_json').notNull(),
    generatedAt: text('generated_at').notNull(),
    publishedAt: text('published_at').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    overviewSlugIndex: uniqueIndex('date_range_review_shares_overview_slug_idx').on(
      table.overviewSlug
    ),
    shareIdIndex: uniqueIndex('date_range_review_shares_share_id_idx').on(table.shareId)
  })
);

export const admins = sqliteTable(
  'admins',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    email: text('email').notNull().unique(),
    googleSub: text('google_sub'),
    superAdmin: integer('super_admin', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull()
  },
  (table) => ({
    emailIndex: uniqueIndex('admins_email_idx').on(table.email)
  })
);

export const adminInvitations = sqliteTable(
  'admin_invitations',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    email: text('email').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: text('expires_at').notNull(),
    createdByAdminId: integer('created_by_admin_id')
      .notNull()
      .references(() => admins.id),
    createdAt: text('created_at').notNull(),
    usedAt: text('used_at'),
    revokedAt: text('revoked_at')
  },
  (table) => ({
    emailIndex: index('admin_invitations_email_idx').on(table.email),
    expiryIndex: index('admin_invitations_expiry_idx').on(table.expiresAt),
    activeTokenIndex: index('admin_invitations_active_token_idx').on(
      table.tokenHash,
      table.usedAt,
      table.revokedAt
    )
  })
);

export const homeFeaturedVisit = sqliteTable('home_featured_visit', {
  id: integer('id').primaryKey(),
  visitId: integer('visit_id').references(() => parkVisits.id, { onDelete: 'set null' })
});

export const homeFeaturedPark = sqliteTable('home_featured_park', {
  id: integer('id').primaryKey(),
  parkId: integer('park_id').references(() => parks.id, { onDelete: 'set null' })
});

export const osmTrailSources = sqliteTable('osm_trail_sources', {
  trailId: integer('trail_id')
    .primaryKey()
    .references(() => parks.id),
  relationId: integer('relation_id').notNull().unique(),
  sourceTimestamp: text('source_timestamp').notNull()
});

export const curatedTrailSources = sqliteTable('curated_trail_sources', {
  selectionKey: text('selection_key').primaryKey(),
  trailId: integer('trail_id')
    .notNull()
    .unique()
    .references(() => parks.id),
  sourceKind: text('source_kind', { enum: ['osm-relation', 'osm-way-selection'] }).notNull(),
  manifestHash: text('manifest_hash').notNull(),
  geometryHash: text('geometry_hash').notNull(),
  sourceTimestamp: text('source_timestamp').notNull(),
  sourceUrlsJson: text('source_urls_json').notNull(),
  provenanceJson: text('provenance_json').notNull()
});

export const trailMergeGroups = sqliteTable('trail_merge_groups', {
  trailId: integer('trail_id')
    .primaryKey()
    .references(() => parks.id),
  measuredLengthKm: real('measured_length_km').notNull(),
  createdAt: text('created_at').notNull()
});

export const trailMergeMembers = sqliteTable(
  'trail_merge_members',
  {
    trailId: integer('trail_id')
      .primaryKey()
      .references(() => parks.id),
    canonicalTrailId: integer('canonical_trail_id')
      .notNull()
      .references(() => trailMergeGroups.trailId),
    sourceGeometry: text('source_geometry').notNull(),
    sourceLengthKm: real('source_length_km'),
    sourceTimestamp: text('source_timestamp').notNull()
  },
  (table) => ({
    canonicalIndex: index('trail_merge_members_canonical_idx').on(table.canonicalTrailId)
  })
);

export const trailMergeEvents = sqliteTable('trail_merge_events', {
  fromTrailId: integer('from_trail_id')
    .primaryKey()
    .references(() => parks.id),
  toTrailId: integer('to_trail_id')
    .notNull()
    .references(() => trailMergeGroups.trailId),
  fromSlug: text('from_slug').notNull(),
  toSlug: text('to_slug').notNull(),
  requestedName: text('requested_name'),
  createdAt: text('created_at').notNull()
});

export const performanceRuns = sqliteTable(
  'performance_runs',
  {
    id: text('id').primaryKey(),
    at: text('at').notNull(),
    source: text('source').notNull(),
    status: text('status').notNull(),
    digest: text('digest').notNull(),
    summary: text('summary').notNull(),
    samples: text('samples'),
    desktop: integer('desktop'),
    mobile: integer('mobile')
  },
  (t) => [index('performance_recent').on(t.source, t.at), index('performance_time').on(t.at)]
);
export const performanceDispatch = sqliteTable('performance_dispatch', {
  id: integer('id').primaryKey(),
  started: integer('started').notNull(),
  state: text('state').notNull()
});
