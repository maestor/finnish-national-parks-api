import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import GeoJSONWriter from 'jsts/org/locationtech/jts/io/GeoJSONWriter.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import { z } from 'zod';

import type { Database } from '../db/database.js';
import { createImportRun, syncParkTypes, upsertCatalogPark } from '../db/repositories.js';
import { curatedTrailSources, parkAreaLinks, parks } from '../db/schema.js';
import { applyAreaTrailOverride } from '../db/trail-areas.js';
import {
  getSupportedParkTypeBySlug,
  hasMagnetByDefaultForTypeSlug,
  isTrailTypeCode
} from '../parks/park-types.js';
import type { GeoJsonFeatureCollection, LineStringGeometry, PolygonGeometry } from './geometry.js';
import { deriveBoundingBox } from './geometry.js';
import { reconcileParkAreas } from './reconcile-park-areas.js';
import { reconcileTrailAreas } from './reconcile-trail-areas.js';
import { extractHikingAreaMetadata } from './special-parks/builders.js';
import { specialParkConfigs } from './special-parks/index.js';
import type { BoundaryUnion } from './special-parks/types.js';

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
    const content = await readFile(fileURLToPath(fileUrl), 'utf-8');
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

const toBoundaryGeoJson = (
  features: Array<{
    geometry: PolygonGeometry | LineStringGeometry;
    sortKey?: string | null;
  }>
): GeoJsonFeatureCollection => ({
  features: features
    .slice()
    .sort((a, b) => (a.sortKey ?? '').localeCompare(b.sortKey ?? ''))
    .map((feature) => ({
      geometry: feature.geometry,
      type: 'Feature' as const
    })),
  type: 'FeatureCollection'
});

const parseGeoJsonFeatures = (payload: unknown) => {
  const parsed = geoJsonFeatureCollectionSchema.parse(payload);
  return parsed.features;
};

const parseSykeFeatures = (payload: unknown) => {
  const parsed = sykeResponseSchema.parse(payload);
  return parsed.features;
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

type ImportSpecialParksOptions = {
  database: Database;
  fetchSource?: (sourceUrl: string) => Promise<unknown>;
  includeSlugs?: string[];
  deferTrailLinks?: boolean;
  now?: () => string;
};

export const importSpecialParks = async ({
  database,
  fetchSource = defaultFetchSource,
  includeSlugs,
  deferTrailLinks = false,
  now = () => new Date().toISOString()
}: ImportSpecialParksOptions) => {
  const importedAt = now();
  const selectedConfigs =
    includeSlugs && includeSlugs.length > 0
      ? (() => {
          const requestedSlugs = new Set(includeSlugs);
          const matchingConfigs = specialParkConfigs.filter((config) =>
            requestedSlugs.has(config.slug)
          );
          const missingSlugs = includeSlugs.filter(
            (slug) => !matchingConfigs.some((config) => config.slug === slug)
          );

          if (missingSlugs.length > 0) {
            throw new Error(`Unknown special park slug(s): ${missingSlugs.join(', ')}.`);
          }

          return matchingConfigs;
        })()
      : specialParkConfigs;

  const publicTrailSlugs: string[] = [];
  const retiredParkSlugs: string[] = [];
  const newParkAreaLinks: Awaited<ReturnType<typeof reconcileParkAreas>> = [];
  const trailAreaReports: Array<{
    areaSlug: string;
    report: Awaited<ReturnType<typeof reconcileTrailAreas>>;
  }> = [];
  const results: Array<{
    featureCount: number;
    importRunId: number;
    name: string;
    slug: string;
  }> = [];

  const prepared: Array<{
    config: (typeof selectedConfigs)[number];
    featureCount: number;
    metadata: { areaKm2: number | null; establishmentYear: number | null };
    boundaryGeoJson: GeoJsonFeatureCollection;
    boundingBox: ReturnType<typeof deriveBoundingBox>;
    parkType: ReturnType<typeof getSupportedParkTypeBySlug>;
  }> = [];
  for (const config of selectedConfigs) {
    const payload = await fetchSource(config.sourceUrl);

    let sourceFeatures: Array<{
      geometry: { coordinates: unknown; type: string };
      properties?: Record<string, unknown> | undefined;
      type: string;
    }>;
    let metadata: { areaKm2: number | null; establishmentYear: number | null };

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
      const features = parseGeoJsonFeatures(payload);
      if (features.length === 0) {
        throw new Error(`No features found for ${config.name} in the source.`);
      }
      sourceFeatures = features;
      metadata = config.extractMetadata
        ? config.extractMetadata(features)
        : { areaKm2: null, establishmentYear: null };
    } else {
      const features = parseSykeFeatures(payload);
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

    const boundaryGeoJson = toBoundaryGeoJson(
      boundaryGeometries.map((geom) => ({
        geometry: geom,
        sortKey: config.slug === 'merenkurkun-maailmanperintoalue' ? null : config.name
      }))
    );

    const boundingBox = deriveBoundingBox(boundaryGeoJson);
    const parkType = getSupportedParkTypeBySlug(config.parkTypeSlug);
    prepared.push({
      config,
      featureCount: sourceFeatures.length,
      metadata,
      boundaryGeoJson,
      boundingBox,
      parkType
    });
  }

  await database.transaction(async (tx) => {
    await syncParkTypes(tx);
    const newTrailLinks: { parentSlug: string; trailSlug: string; importRunId: number }[] = [];
    const newAreaLinks: { areaLipasId: number; areaSlug: string; parentSlug: string }[] = [];
    for (const {
      config,
      featureCount,
      metadata,
      boundaryGeoJson,
      boundingBox,
      parkType
    } of prepared) {
      const importRunId = await createImportRun(tx, {
        activeCount: 1,
        importedAt,
        responseShapeVersion: config.responseShapeVersion,
        sourceUrl: config.sourceUrl
      });

      if (config.initialParentSlug) {
        const existingPark = await tx.query.parks.findFirst({
          columns: { id: true },
          where: eq(parks.lipasId, config.syntheticLipasId)
        });
        if (!existingPark) {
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
              parentSlug: config.initialParentSlug
            });
          }
        }
      }
      await upsertCatalogPark(tx, {
        areaKm2: metadata.areaKm2,
        bboxMaxLat: boundingBox.maxLat,
        bboxMaxLon: boundingBox.maxLon,
        bboxMinLat: boundingBox.minLat,
        bboxMinLon: boundingBox.minLon,
        boundaryGeojson: JSON.stringify(boundaryGeoJson),
        catalogStatus: 'active',
        createdAt: importedAt,
        displayTypeName: config.displayTypeName,
        establishmentYear: metadata.establishmentYear,
        hasMagnet: hasMagnetByDefaultForTypeSlug(parkType.slug),
        lastImportRunId: importRunId,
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
      if (config.retiredSyntheticLipasId !== undefined) {
        const retired = await tx
          .update(parks)
          .set({ catalogStatus: 'inactive', removed: true, updatedAt: importedAt })
          .where(eq(parks.lipasId, config.retiredSyntheticLipasId))
          .returning({ slug: parks.slug });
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
          geometryHash: createHash('sha256').update(JSON.stringify(boundaryGeoJson)).digest('hex'),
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
    for (const { areaLipasId, areaSlug, parentSlug } of newAreaLinks) {
      const parent = await tx.query.parks.findFirst({
        columns: { id: true, catalogStatus: true, removed: true },
        where: eq(parks.importedSlug, parentSlug)
      });
      if (parent?.catalogStatus !== 'active' || parent.removed) {
        throw new Error(`Active parent area ${parentSlug} must exist before ${areaSlug}.`);
      }
      const area = await tx.query.parks.findFirst({
        columns: { id: true },
        where: eq(parks.lipasId, areaLipasId)
      });
      // The row was upserted in this transaction before it was queued for linking.
      await tx.insert(parkAreaLinks).values({ mainParkId: parent.id, areaId: area!.id });
      newParkAreaLinks.push({ mainParkSlug: parentSlug, areaSlug });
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
    const areas = prepared.filter(({ parkType }) => !isTrailTypeCode(parkType.code));
    if (areas.length) newParkAreaLinks.push(...(await reconcileParkAreas(tx)));
    if (areas.length && !deferTrailLinks) {
      const report = await reconcileTrailAreas(tx, importedAt);
      publicTrailSlugs.push(...report.newlyHiddenPublicSlugs);
      trailAreaReports.push({
        areaSlug: areas.map(({ config }) => config.slug).join(', '),
        report
      });
    }
  });

  return {
    importedAt,
    results,
    publicTrailSlugs,
    retiredParkSlugs,
    trailAreaReports,
    newParkAreaLinks
  };
};

export { extractHikingAreaMetadata };
