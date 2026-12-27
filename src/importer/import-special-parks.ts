import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { and, eq, inArray, notExists, or, sql } from 'drizzle-orm';
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import { z } from 'zod';

import type { Database, Transaction } from '../db/database.js';
import { createImportRun, syncParkTypes } from '../db/repositories.js';
import {
  catalogLinkRevision,
  curatedTrailSources,
  parkAreaLinks,
  parks,
  parkVisits,
  visitAreas
} from '../db/schema.js';
import { applyAreaTrailOverride } from '../db/trail-areas.js';
import {
  getSupportedParkTypeBySlug,
  hasMagnetByDefaultForTypeSlug,
  isTrailTypeCode
} from '../parks/park-types.js';
import { createCatalogParkBatch } from './catalog-park-batch.js';
import type { GeoJsonFeatureCollection, LineStringGeometry, PolygonGeometry } from './geometry.js';
import { deriveBoundingBox } from './geometry.js';
import { planParkAreaLinks } from './reconcile-park-areas.js';
import { planTrailAreaLinks } from './reconcile-trail-areas.js';
import { extractHikingAreaMetadata } from './special-parks/builders.js';
import { specialParkConfigs } from './special-parks/index.js';
import type {
  BoundaryUnion,
  SpecialParkConfig,
  SpecialParkMetadata
} from './special-parks/types.js';

export const assertUniqueSyntheticLipasIds = (
  configs: readonly Pick<SpecialParkConfig, 'slug' | 'syntheticLipasId'>[]
) => {
  const configByLipasId = new Map<number, string>();

  for (const { slug, syntheticLipasId } of configs) {
    const existingSlug = configByLipasId.get(syntheticLipasId);
    if (existingSlug) {
      throw new Error(
        `Special park configs cannot share synthetic LIPAS ID ${syntheticLipasId}: "${existingSlug}" and "${slug}".`
      );
    }
    configByLipasId.set(syntheticLipasId, slug);
  }
};

const assertSyntheticLipasIdOwnership = async (
  database: Database | Transaction,
  configs: readonly SpecialParkConfig[]
) => {
  const configByLipasId = new Map(
    configs.map(({ replacesExistingSlug, slug, syntheticLipasId }) => [
      syntheticLipasId,
      { replacesExistingSlug, slug }
    ])
  );
  const existingParks = await database
    .select({ importedSlug: parks.importedSlug, lipasId: parks.lipasId, slug: parks.slug })
    .from(parks)
    .where(inArray(parks.lipasId, [...configByLipasId.keys()]));

  for (const park of existingParks) {
    const config = configByLipasId.get(park.lipasId);
    if (
      config &&
      park.slug !== config.slug &&
      park.slug !== config.replacesExistingSlug &&
      park.importedSlug !== config.slug
    ) {
      throw new Error(
        `Special park "${config.slug}" cannot use synthetic LIPAS ID ${park.lipasId}; it is already owned by "${park.slug}".`
      );
    }
  }
  return new Set(existingParks.map(({ lipasId }) => lipasId));
};

const coordinateSchema = z.tuple([z.number(), z.number()]).rest(z.number());

const polygonGeometrySchema = z.object({
  coordinates: z.array(z.array(coordinateSchema)),
  type: z.literal('Polygon')
});

const multiPolygonGeometrySchema = z.object({
  coordinates: z.array(z.array(z.array(coordinateSchema))),
  type: z.literal('MultiPolygon')
});

const lineStringGeometrySchema = z.object({
  coordinates: z.array(coordinateSchema),
  type: z.literal('LineString')
});

const multiLineStringGeometrySchema = z.object({
  coordinates: z.array(z.array(coordinateSchema)),
  type: z.literal('MultiLineString')
});

const worldHeritageAreaFeatureSchema = z.object({
  geometry: polygonGeometrySchema,
  properties: z.object({
    ID: z.number().int(),
    Nimi: z.string().nullable().optional(),
    URL: z.string().nullable().optional(),
    aluetyyppi: z.string().nullable().optional()
  }),
  type: z.literal('Feature')
});

const worldHeritageAreaResponseSchema = z.object({
  features: z.array(worldHeritageAreaFeatureSchema)
});

const sykeGeometrySchema = z.union([
  z.object({
    coordinates: z.array(z.array(z.array(z.array(z.number())))),
    type: z.literal('MultiPolygon')
  }),
  z.object({
    coordinates: z.array(z.array(z.array(z.number()))),
    type: z.literal('Polygon')
  })
]);

const sykeFeatureSchema = z.object({
  geometry: sykeGeometrySchema,
  properties: z.object({
    ely: z.string().optional(),
    lsaluetunnus: z.string().optional(),
    nimi: z.string(),
    paatpvm: z.string().optional(),
    shape_area: z.number().optional()
  }),
  type: z.literal('Feature')
});

const sykeResponseSchema = z.object({
  features: z.array(sykeFeatureSchema),
  type: z.literal('FeatureCollection')
});

const geoJsonFeatureCollectionSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({
        coordinates: z.unknown(),
        type: z.string()
      }),
      properties: z.record(z.string(), z.unknown()).optional(),
      type: z.literal('Feature')
    })
  ),
  type: z.literal('FeatureCollection')
});

const defaultFetchSource = async (sourceUrl: string) => {
  if (sourceUrl.startsWith('special://')) {
    const slug = sourceUrl.slice('special://'.length);
    const fileUrl = new URL(`./special-parks/data/${slug}.json`, import.meta.url);
    const content = await readFile(fileUrl, 'utf8');
    return JSON.parse(content);
  }

  const response = await fetch(sourceUrl);

  if (!response.ok) {
    throw new Error(`Special parks import failed with status ${response.status} for ${sourceUrl}.`);
  }

  return response.json();
};

const normalizeGeometry = (geometry: {
  coordinates: unknown;
  type: string;
}): Array<PolygonGeometry | LineStringGeometry> => {
  if (geometry.type === 'MultiPolygon') {
    return multiPolygonGeometrySchema.parse(geometry).coordinates.map((coords) => ({
      coordinates: coords,
      type: 'Polygon' as const
    }));
  }

  if (geometry.type === 'Polygon') {
    return [polygonGeometrySchema.parse(geometry)];
  }

  if (geometry.type === 'LineString') {
    return [lineStringGeometrySchema.parse(geometry)];
  }

  if (geometry.type === 'MultiLineString') {
    return multiLineStringGeometrySchema.parse(geometry).coordinates.map((coordinates) => ({
      coordinates,
      type: 'LineString' as const
    }));
  }

  throw new Error(`Unsupported geometry type "${geometry.type}" in special parks source.`);
};

const dissolvePolygonBoundary = (
  sourceGeometries: Array<{ coordinates: unknown; type: string }>,
  parkName: string,
  boundaryUnion: BoundaryUnion
) => {
  const factory = new GeometryFactory();
  const reader = new GeoJSONReader(factory);
  try {
    const parcels = sourceGeometries.map(
      (geometry) => reader.read(sykeGeometrySchema.parse(geometry)) as Geometry
    );
    if (parcels.some((parcel) => !IsValidOp.isValid(parcel) || parcel.getArea() <= 0)) {
      throw new Error('A parcel is empty or topologically invalid.');
    }

    const union = UnaryUnionOp.union(factory.createGeometryCollection(parcels));
    const boundary = sykeGeometrySchema.parse(new GeoJSONWriter().write(union));
    const polygons = boundary.type === 'Polygon' ? [boundary.coordinates] : boundary.coordinates;
    return polygons.map((rings) =>
      polygonGeometrySchema.parse({
        type: 'Polygon',
        coordinates: boundaryUnion === 'exterior-only' ? rings.slice(0, 1) : rings
      })
    );
  } catch (cause) {
    throw new Error(`Invalid parcel geometry for ${parkName}.`, { cause });
  }
};

const parseWorldHeritageAreaFeatures = (payload: unknown, sourceFeatureId?: number) => {
  const parsed = worldHeritageAreaResponseSchema.parse(payload);
  return parsed.features.filter(
    (feature) =>
      feature.properties.aluetyyppi === 'Kohde' &&
      (sourceFeatureId === undefined || feature.properties.ID === sourceFeatureId)
  );
};

const extractSykeMetadata = (
  features: Array<{
    properties: { paatpvm?: string | undefined; shape_area?: number | undefined };
  }>
) => {
  const totalAreaM2 = features.reduce((sum, f) => sum + (f.properties.shape_area ?? 0), 0);
  const earliestDate = features
    .map((f) => f.properties.paatpvm)
    .filter(Boolean)
    .sort()[0];

  return {
    areaKm2: totalAreaM2 > 0 ? Math.round((totalAreaM2 / 1_000_000) * 100) / 100 : null,
    establishmentYear: earliestDate ? new Date(earliestDate).getFullYear() : null
  };
};

type ImportSpecialParkCatalogOptions = {
  database: Database;
  fetchSource?: (sourceUrl: string) => Promise<unknown>;
  includeSlugs?: string[];
  now?: () => string;
};

type ImportSpecialParksOptions = ImportSpecialParkCatalogOptions & {
  reconciliationDatabase?: Database;
  deferTrailLinks?: boolean;
};

type SpecialParkCatalogResult = {
  timings: { sourcePreparationMs: number; catalogWriteMs: number };
  results: { featureCount: number; importRunId: number; name: string; slug: string }[];
  retiredParkSlugs: string[];
  newParkAreaLinks: { mainParkSlug: string; areaSlug: string }[];
};

export class SpecialParkLinkReconciliationError extends Error {
  constructor(
    readonly catalogResult: SpecialParkCatalogResult,
    cause: unknown
  ) {
    super(
      'Special parks and curated links were committed. Run import:special-parks with --reconcile-only to finish automatic links.',
      { cause }
    );
  }
}

export const reconcileSpecialParkLinks = async (
  database: Database,
  importedAt: string,
  deferTrailLinks: boolean
) => {
  const [revision] = await database.select().from(catalogLinkRevision);
  const parkPlanningStartedAt = performance.now();
  const parkPlan = await planParkAreaLinks(database);
  const parkPlanningMs = performance.now() - parkPlanningStartedAt;
  const trailPlanningStartedAt = performance.now();
  const trailPlan = deferTrailLinks
    ? null
    : await planTrailAreaLinks(database, importedAt, 'catalog');
  const trailPlanningMs = performance.now() - trailPlanningStartedAt;

  // A stale revision violates the named CHECK constraint and rolls back the batch.
  const guard = database.update(catalogLinkRevision).set({
    revision: sql`CASE WHEN ${catalogLinkRevision.revision} = ${revision!.revision} THEN ${catalogLinkRevision.revision} ELSE -1 END`
  });
  const linkWritingStartedAt = performance.now();
  await database.batch([
    guard,
    ...parkPlan.map(({ values }) => database.insert(parkAreaLinks).values(values)),
    ...(trailPlan?.statements ?? [])
  ]);

  return {
    timings: {
      parkPlanningMs,
      ...(!deferTrailLinks && { trailPlanningMs }),
      linkWriteMs: performance.now() - linkWritingStartedAt
    },
    parkLinks: parkPlan.map(({ mainParkSlug, areaSlug }) => ({ mainParkSlug, areaSlug })),
    trailReport: trailPlan?.report
  };
};

export const selectSpecialParkConfigs = (includeSlugs?: string[]) => {
  if (!includeSlugs?.length) return specialParkConfigs;

  const requestedSlugs = new Set(includeSlugs);
  const matchingConfigs = specialParkConfigs.filter(({ slug }) => requestedSlugs.has(slug));
  const missingSlugs = includeSlugs.filter(
    (slug) => !matchingConfigs.some((config) => config.slug === slug)
  );
  if (missingSlugs.length) {
    throw new Error(`Unknown special park slug(s): ${missingSlugs.join(', ')}.`);
  }
  return matchingConfigs;
};

export const importSpecialParkCatalog = async ({
  database,
  fetchSource = defaultFetchSource,
  includeSlugs,
  now = () => new Date().toISOString()
}: ImportSpecialParkCatalogOptions) => {
  assertUniqueSyntheticLipasIds(specialParkConfigs);
  const importedAt = now();
  const selectedConfigs = selectSpecialParkConfigs(includeSlugs);

  await assertSyntheticLipasIdOwnership(database, selectedConfigs);

  const publicTrailSlugs: string[] = [];
  const retiredParkSlugs: SpecialParkCatalogResult['retiredParkSlugs'] = [];
  const newParkAreaLinks: SpecialParkCatalogResult['newParkAreaLinks'] = [];
  const results: SpecialParkCatalogResult['results'] = [];

  const sourcePreparationStartedAt = performance.now();
  const prepared: Array<{
    config: (typeof selectedConfigs)[number];
    featureCount: number;
    metadata: SpecialParkMetadata;
    boundaryGeojson: string;
    boundingBox: ReturnType<typeof deriveBoundingBox>;
    parkType: ReturnType<typeof getSupportedParkTypeBySlug>;
  }> = [];
  for (const config of selectedConfigs) {
    const payload = await fetchSource(config.sourceUrl);

    let sourceFeatures: Array<{
      geometry: { coordinates: unknown; type: string };
    }>;
    let metadata: SpecialParkMetadata;

    if (config.sourceParser === 'world-heritage-area') {
      const features = parseWorldHeritageAreaFeatures(payload, config.sourceFeatureId);
      if (features.length === 0) {
        if (config.slug === 'merenkurkun-maailmanperintoalue') {
          throw new Error('No Merenkurkku world heritage area features were found in the source.');
        }

        throw new Error(
          `No world heritage area features were found for ${config.name} in the source.`
        );
      }
      sourceFeatures = features;
      metadata = { areaKm2: null, establishmentYear: null };
    } else if (config.sourceParser === 'geojson' || config.sourceUrl.startsWith('special://')) {
      const features = geoJsonFeatureCollectionSchema.parse(payload).features;
      if (features.length === 0) {
        throw new Error(`No features found for ${config.name} in the source.`);
      }
      sourceFeatures = features;
      metadata = config.extractMetadata
        ? config.extractMetadata(features)
        : { areaKm2: null, establishmentYear: null };
    } else {
      const features = sykeResponseSchema.parse(payload).features;
      const filteredFeatures = config.filterFeatures
        ? features.filter(config.filterFeatures)
        : features;
      if (filteredFeatures.length === 0) {
        throw new Error(`No features found for ${config.name} in the SYKE source.`);
      }
      if (config.requiredSykeSiteIds) {
        const siteIds = new Set(filteredFeatures.map((feature) => feature.properties.lsaluetunnus));
        const missingIds = config.requiredSykeSiteIds.filter((id) => !siteIds.has(id));
        if (missingIds.length) {
          throw new Error(`Missing SYKE feature for ${config.name}: ${missingIds.join(', ')}.`);
        }
      }
      sourceFeatures = filteredFeatures;
      metadata = extractSykeMetadata(filteredFeatures);
    }

    const sourceGeometries = sourceFeatures.map(({ geometry }) => geometry);
    const boundaryGeometries = config.boundaryUnion
      ? dissolvePolygonBoundary(
          [...sourceGeometries, ...(config.boundaryUnionAdditions ?? [])],
          config.name,
          config.boundaryUnion
        )
      : sourceGeometries.flatMap(normalizeGeometry);

    const boundaryGeoJson: GeoJsonFeatureCollection = {
      features: boundaryGeometries.map((geometry) => ({ geometry, type: 'Feature' })),
      type: 'FeatureCollection'
    };

    const boundingBox = deriveBoundingBox(boundaryGeoJson);
    const parkType = getSupportedParkTypeBySlug(config.parkTypeSlug);
    prepared.push({
      config,
      featureCount: sourceFeatures.length,
      metadata,
      boundaryGeojson: JSON.stringify(boundaryGeoJson),
      boundingBox,
      parkType
    });
  }

  const sourcePreparationMs = performance.now() - sourcePreparationStartedAt;
  const catalogWritingStartedAt = performance.now();
  await database.transaction(async (tx) => {
    const existingLipasIds = await assertSyntheticLipasIdOwnership(tx, selectedConfigs);
    await syncParkTypes(tx);
    const newTrailLinks: { parentSlug: string; trailSlug: string; importRunId: number }[] = [];
    const newAreaLinks: {
      areaLipasId: number;
      areaSlug: string;
      parentSlug: string;
      isRestStop: boolean;
    }[] = [];
    const parkBatch = createCatalogParkBatch(tx);
    for (const {
      config,
      featureCount,
      metadata,
      boundaryGeojson,
      boundingBox,
      parkType
    } of prepared) {
      const importRunId = await createImportRun(tx, {
        activeCount: 1,
        importedAt,
        responseShapeVersion: config.responseShapeVersion,
        sourceUrl: config.sourceUrl
      });

      if (config.initialParentSlug && !existingLipasIds.has(config.syntheticLipasId)) {
        if (isTrailTypeCode(parkType.code)) {
          newTrailLinks.push({
            parentSlug: config.initialParentSlug,
            trailSlug: config.slug,
            importRunId
          });
        } else {
          newAreaLinks.push({
            areaLipasId: config.syntheticLipasId,
            areaSlug: config.slug,
            parentSlug: config.initialParentSlug,
            isRestStop: config.initialIsRestStop ?? false
          });
        }
      }
      await parkBatch.add({
        areaKm2: metadata.areaKm2,
        bboxMaxLat: boundingBox.maxLat,
        bboxMaxLon: boundingBox.maxLon,
        bboxMinLat: boundingBox.minLat,
        bboxMinLon: boundingBox.minLon,
        boundaryGeojson,
        catalogStatus: 'active',
        createdAt: importedAt,
        description: config.initialDescription ?? null,
        displayTypeName: config.displayTypeName,
        establishmentYear: metadata.establishmentYear,
        hasMagnet: hasMagnetByDefaultForTypeSlug(parkType.slug),
        lastImportRunId: importRunId,
        lengthKm: config.lengthKm,
        lipasId: config.syntheticLipasId,
        locationLabel: config.locationLabel,
        parkUrl: config.parkUrl,
        managedByLipasImport: false,
        removed: false,
        markerLat: config.markerPoint?.lat ?? (boundingBox.minLat + boundingBox.maxLat) / 2,
        markerLon: config.markerPoint?.lon ?? (boundingBox.minLon + boundingBox.maxLon) / 2,
        municipalityCode: null,
        name: config.name,
        postalCode: config.postalCode,
        postalOffice: config.postalOffice,
        slug: config.slug,
        sourceEventDate: null,
        typeId: parkType.id,
        updatedAt: importedAt
      });
      if (config.retiredSyntheticLipasId !== undefined || config.curatedOsmWays)
        await parkBatch.flush();
      if (config.retiredSyntheticLipasId !== undefined) {
        const retired = await tx
          .update(parks)
          .set({ catalogStatus: 'inactive', removed: true, updatedAt: importedAt })
          .where(eq(parks.lipasId, config.retiredSyntheticLipasId))
          .returning({ id: parks.id, slug: parks.slug });
        await tx.delete(parkAreaLinks).where(
          and(
            inArray(
              parkAreaLinks.areaId,
              retired.map(({ id }) => id)
            ),
            notExists(
              tx
                .select({ areaId: visitAreas.areaId })
                .from(visitAreas)
                .where(eq(visitAreas.areaId, parkAreaLinks.areaId))
            )
          )
        );
        retiredParkSlugs.push(...retired.map(({ slug }) => slug));
      }
      if (config.curatedOsmWays) {
        const [trail] = await tx
          .select({ id: parks.id })
          .from(parks)
          .where(eq(parks.lipasId, config.syntheticLipasId));
        const sourceUrls = config.curatedOsmWays.ids.map(
          (id) => `https://www.openstreetmap.org/way/${id}`
        );
        const provenanceJson = JSON.stringify({
          ...config.curatedOsmWays,
          sourceUrl: config.sourceUrl,
          responseShapeVersion: config.responseShapeVersion
        });
        const source = {
          geometryHash: createHash('sha256').update(boundaryGeojson).digest('hex'),
          manifestHash: createHash('sha256').update(provenanceJson).digest('hex'),
          provenanceJson,
          sourceTimestamp: config.curatedOsmWays.retrievedAt,
          sourceUrlsJson: JSON.stringify(sourceUrls)
        };
        await tx
          .insert(curatedTrailSources)
          .values({
            selectionKey: `special-${config.syntheticLipasId}`,
            trailId: trail!.id,
            sourceKind: 'osm-way-selection',
            ...source
          })
          .onConflictDoUpdate({ target: curatedTrailSources.selectionKey, set: source });
      }
      results.push({ featureCount, importRunId, name: config.name, slug: config.slug });
    }
    await parkBatch.flush();

    const declaredAreaLinks = selectedConfigs.flatMap(({ linkedAreaSlugs, slug: parentSlug }) =>
      (linkedAreaSlugs ?? []).map((areaSlug) => ({ areaSlug, parentSlug }))
    );
    if (declaredAreaLinks.length) {
      const requiredSlugs = [
        ...new Set(declaredAreaLinks.flatMap(({ areaSlug, parentSlug }) => [areaSlug, parentSlug]))
      ];
      const linkedParks = await tx
        .select({
          catalogStatus: parks.catalogStatus,
          id: parks.id,
          removed: parks.removed,
          slug: parks.slug
        })
        .from(parks)
        .where(inArray(parks.slug, requiredSlugs));
      const parkBySlug = new Map(linkedParks.map((park) => [park.slug, park]));
      const memberships = declaredAreaLinks.map(({ areaSlug, parentSlug }) => {
        const area = parkBySlug.get(areaSlug);
        const parent = parkBySlug.get(parentSlug)!;
        if (area?.catalogStatus !== 'active' || area.removed) {
          throw new Error(
            `Active linked area ${areaSlug} must exist before linking it to ${parentSlug}.`
          );
        }
        return { areaId: area.id, isRestStop: false, mainParkId: parent.id };
      });
      const linkedAreaIds = memberships.map(({ areaId }) => areaId);
      const areaVisits = await tx
        .select({ parkId: parkVisits.parkId })
        .from(parkVisits)
        .where(inArray(parkVisits.parkId, linkedAreaIds));
      const linkedVisits = await tx
        .select({ areaId: visitAreas.areaId })
        .from(visitAreas)
        .where(inArray(visitAreas.areaId, linkedAreaIds));
      if (areaVisits.length || linkedVisits.length) {
        throw new Error(
          'Configured linked areas must not have visits before their parent links change.'
        );
      }
      await tx.delete(parkAreaLinks).where(inArray(parkAreaLinks.areaId, linkedAreaIds));
      await tx.insert(parkAreaLinks).values(memberships);
      newParkAreaLinks.push(
        ...declaredAreaLinks.map(({ areaSlug, parentSlug }) => ({
          mainParkSlug: parentSlug,
          areaSlug
        }))
      );
    }

    if (newAreaLinks.length) {
      const matchingParks = await tx.query.parks.findMany({
        columns: {
          id: true,
          lipasId: true,
          importedSlug: true,
          catalogStatus: true,
          removed: true
        },
        where: or(
          inArray(parks.importedSlug, [
            ...new Set(newAreaLinks.map(({ parentSlug }) => parentSlug))
          ]),
          inArray(
            parks.lipasId,
            newAreaLinks.map(({ areaLipasId }) => areaLipasId)
          )
        )
      });
      const memberships = newAreaLinks.map(({ areaLipasId, areaSlug, parentSlug, isRestStop }) => {
        const parent = matchingParks.find(({ importedSlug }) => importedSlug === parentSlug);
        if (parent?.catalogStatus !== 'active' || parent.removed) {
          throw new Error(`Active parent area ${parentSlug} must exist before ${areaSlug}.`);
        }
        const area = matchingParks.find(({ lipasId }) => lipasId === areaLipasId)!;
        return { mainParkId: parent.id, areaId: area.id, isRestStop };
      });
      await tx.insert(parkAreaLinks).values(memberships);
      newParkAreaLinks.push(
        ...newAreaLinks.map(({ parentSlug, areaSlug }) => ({ mainParkSlug: parentSlug, areaSlug }))
      );
    }
    for (const { parentSlug, trailSlug, importRunId } of newTrailLinks) {
      const parent = await tx.query.parks.findFirst({
        columns: { slug: true },
        where: eq(parks.importedSlug, parentSlug)
      });
      if (!parent)
        throw new Error(`Parent area ${parentSlug} must be imported before ${trailSlug}.`);
      const [trail] = await tx
        .select({ id: parks.id })
        .from(parks)
        .where(eq(parks.lastImportRunId, importRunId));
      await applyAreaTrailOverride(tx, parent.slug, trail!.id, 'include', importedAt);
    }
  });

  const timings = {
    sourcePreparationMs,
    catalogWriteMs: performance.now() - catalogWritingStartedAt
  };
  const areaSlugs = prepared
    .filter(({ parkType }) => !isTrailTypeCode(parkType.code))
    .map(({ config }) => config.slug);

  return {
    importedAt,
    timings,
    results,
    publicTrailSlugs,
    retiredParkSlugs,
    newParkAreaLinks,
    areaSlugs
  };
};

export const importSpecialParks = async ({
  database,
  reconciliationDatabase = database,
  deferTrailLinks = false,
  ...catalogOptions
}: ImportSpecialParksOptions) => {
  const {
    importedAt,
    timings,
    results,
    publicTrailSlugs,
    retiredParkSlugs,
    newParkAreaLinks,
    areaSlugs
  } = await importSpecialParkCatalog({ database, ...catalogOptions });
  const trailAreaReports: Array<{
    areaSlug: string;
    report: Awaited<ReturnType<typeof planTrailAreaLinks>>['report'];
  }> = [];
  const reconciliation = areaSlugs.length
    ? await reconcileSpecialParkLinks(reconciliationDatabase, importedAt, deferTrailLinks).catch(
        (cause: unknown) => {
          throw new SpecialParkLinkReconciliationError(
            { timings, results, retiredParkSlugs, newParkAreaLinks },
            cause
          );
        }
      )
    : null;
  if (reconciliation) {
    const { parkLinks, trailReport } = reconciliation;
    newParkAreaLinks.push(...parkLinks);
    if (trailReport) {
      publicTrailSlugs.push(...trailReport.newlyHiddenPublicSlugs);
      trailAreaReports.push({
        areaSlug: areaSlugs.join(', '),
        report: trailReport
      });
    }
  }

  return {
    importedAt,
    timings: { ...timings, ...reconciliation?.timings },
    results,
    publicTrailSlugs,
    retiredParkSlugs,
    trailAreaReports,
    newParkAreaLinks
  };
};

export { extractHikingAreaMetadata };
