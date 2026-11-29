import { createHash } from 'node:crypto';

import { and, eq, notInArray, or, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';

import type { DbClient } from '../db/database.js';
import {
  curatedTrailSources,
  osmTrailSources,
  parks,
  parkVisits,
  trailAreaLinks
} from '../db/schema.js';
import { isTrailTypeCode, isVisibleTrailParent, trailTypeCodes } from '../parks/park-types.js';
import { loadParkGeometries } from './area-link-only-trails.js';
import type { GeoJsonFeatureCollection } from './geometry.js';
import {
  createTrailAreaOverlapMeasurer,
  hasUsableLineLength,
  isValidWgs84Coordinate,
  qualifiesTrailAreaOverlap
} from './trail-area-geometry.js';
import { createTransactionKeepalive } from './transaction-keepalive.js';

const method = 'jsts-wgs84-clip-epsg3067-v3';
type BoundedPark = Pick<
  typeof parks.$inferSelect,
  'bboxMinLon' | 'bboxMaxLon' | 'bboxMinLat' | 'bboxMaxLat'
>;
const intersectsBounds = (a: BoundedPark, b: BoundedPark) =>
  a.bboxMinLon <= b.bboxMaxLon &&
  a.bboxMaxLon >= b.bboxMinLon &&
  a.bboxMinLat <= b.bboxMaxLat &&
  a.bboxMaxLat >= b.bboxMinLat;
const fingerprint = (trail: string, area: string) =>
  createHash('sha256')
    .update(JSON.stringify([method, trail, area]))
    .digest('hex');

export const planTrailAreaLinks = async (
  database: DbClient,
  timestamp: string,
  scope: 'catalog' | 'area-link-only',
  keepTransactionActive?: () => Promise<void>
) => {
  const areaLinkOnly = scope === 'area-link-only';
  const metadata = await database
    .select({
      id: parks.id,
      slug: parks.slug,
      name: parks.name,
      catalogStatus: parks.catalogStatus,
      typeId: parks.typeId,
      managedByLipasImport: parks.managedByLipasImport,
      trailPublicationRole: parks.trailPublicationRole,
      removed: parks.removed,
      areaLinkOnly: parks.areaLinkOnly,
      bboxMinLon: parks.bboxMinLon,
      bboxMinLat: parks.bboxMinLat,
      bboxMaxLon: parks.bboxMaxLon,
      bboxMaxLat: parks.bboxMaxLat,
      geometryBytes: sql<number>`length(cast(${parks.boundaryGeojson} as blob))`
    })
    .from(parks)
    .where(
      and(
        eq(parks.catalogStatus, 'active'),
        areaLinkOnly
          ? or(eq(parks.areaLinkOnly, true), notInArray(parks.typeId, [...trailTypeCodes]))
          : undefined
      )
    );
  const links = areaLinkOnly
    ? (
        await database
          .select({ link: trailAreaLinks })
          .from(trailAreaLinks)
          .innerJoin(parks, eq(parks.id, trailAreaLinks.trailId))
          .where(eq(parks.areaLinkOnly, true))
      ).map(({ link }) => link)
    : await database.select().from(trailAreaLinks);
  const visited = new Set(
    (await database.selectDistinct({ id: parkVisits.parkId }).from(parkVisits)).map((row) => row.id)
  );
  const areas = metadata.filter((park) => !isTrailTypeCode(park.typeId));
  const trails = metadata.filter(
    (park) =>
      park.managedByLipasImport &&
      isTrailTypeCode(park.typeId) &&
      (!areaLinkOnly || park.areaLinkOnly) &&
      !(park.trailPublicationRole === 'independent' && visited.has(park.id))
  );
  const requiredAreas = new Set<(typeof areas)[number]>();
  let candidatePairs = 0;
  const candidates = trails.map((trail) => {
    const nearbyAreas = areas.filter(
      (area) => intersectsBounds(trail, area) && (!trail.areaLinkOnly || isVisibleTrailParent(area))
    );
    for (const area of nearbyAreas) requiredAreas.add(area);
    candidatePairs += nearbyAreas.length;
    return { trail, nearbyAreas };
  });
  // Even trails without nearby areas need validation for the reconciliation report.
  const requiredGeometries = [...trails, ...requiredAreas];
  const geometries = await loadParkGeometries(database, requiredGeometries);
  const areaGeometries = new Map<number, GeoJsonFeatureCollection>();
  const measureOverlap = createTrailAreaOverlapMeasurer();
  let reusedMeasurements = 0;
  let recalculatedOverlaps = 0;
  const byPair = new Map(links.map((link) => [`${link.trailId}:${link.areaId}`, link]));
  const seen = new Set<string>();
  const unresolved: { trailId: number; areaId: number | null; status: string }[] = [];
  const newlyHiddenPublicSlugs: string[] = [];
  let automaticLinks = 0;
  const newAreaOnlyLinks: { trailName: string; areaName: string }[] = [];
  let newlyHidden = 0;
  const statements: (BatchItem<'sqlite'> & PromiseLike<unknown>)[] = [];

  for (const { trail, nearbyAreas } of candidates) {
    await keepTransactionActive?.();
    const trailJson = geometries.get(trail.id)!;
    let geometryQuality = 'valid';
    let trailGeometry: GeoJsonFeatureCollection;
    try {
      trailGeometry = JSON.parse(trailJson) as GeoJsonFeatureCollection;
      const lineFeatures = trailGeometry.features.flatMap(({ geometry: line }) =>
        line.type === 'LineString' ? [line] : []
      );
      if (!lineFeatures.length) {
        unresolved.push({ trailId: trail.id, areaId: null, status: 'missing-line' });
        continue;
      }
      if (
        lineFeatures.some((line) =>
          line.coordinates.some((point) => !isValidWgs84Coordinate(point))
        )
      ) {
        unresolved.push({ trailId: trail.id, areaId: null, status: 'invalid-line' });
        continue;
      }
      if (!lineFeatures.some(hasUsableLineLength)) {
        unresolved.push({ trailId: trail.id, areaId: null, status: 'invalid-line' });
        continue;
      }
      if (lineFeatures.some((line) => !hasUsableLineLength(line))) {
        geometryQuality = 'degenerate-line-parts';
        unresolved.push({ trailId: trail.id, areaId: null, status: 'degenerate-line-part' });
      }
    } catch {
      unresolved.push({ trailId: trail.id, areaId: null, status: 'invalid-line' });
      continue;
    }
    for (const area of nearbyAreas) {
      await keepTransactionActive?.();
      const key = `${trail.id}:${area.id}`;
      const prior = byPair.get(key);
      const areaJson = geometries.get(area.id)!;
      const existingPairHash = prior ? fingerprint(trailJson, areaJson) : undefined;
      let measurement: ReturnType<typeof measureOverlap>;
      if (
        prior &&
        prior.geometryFingerprint === existingPairHash &&
        prior.overlapRatio !== null &&
        prior.routeMetres !== null &&
        prior.overlapMetres !== null
      ) {
        reusedMeasurements += 1;
        measurement = {
          status: 'ok',
          ratio: prior.overlapRatio,
          routeMetres: prior.routeMetres,
          overlapMetres: prior.overlapMetres
        };
      } else {
        recalculatedOverlaps += 1;
        try {
          let areaGeometry = areaGeometries.get(area.id);
          if (areaGeometry === undefined) {
            areaGeometry = JSON.parse(areaJson) as GeoJsonFeatureCollection;
            areaGeometries.set(area.id, areaGeometry);
          }
          measurement = measureOverlap(trailGeometry, areaGeometry);
        } catch {
          measurement = { status: 'invalid-area' };
        }
      }
      if (measurement.status !== 'ok') {
        unresolved.push({ trailId: trail.id, areaId: area.id, status: measurement.status });
        continue;
      }
      const matches = qualifiesTrailAreaOverlap(measurement.ratio);
      if (!matches && !prior) continue;
      if (!matches && !prior!.override) {
        statements.push(
          database
            .delete(trailAreaLinks)
            .where(and(eq(trailAreaLinks.trailId, trail.id), eq(trailAreaLinks.areaId, area.id)))
        );
        seen.add(key);
        continue;
      }
      seen.add(key);
      if (matches) automaticLinks += 1;
      if (trail.areaLinkOnly && matches && !prior?.automaticMatch && !prior?.override) {
        newAreaOnlyLinks.push({ trailName: trail.name, areaName: area.name });
      }
      const effective = prior?.override === 'include' || (matches && prior?.override !== 'exclude');
      if (effective && trail.trailPublicationRole === 'independent') {
        statements.push(
          database
            .update(parks)
            .set({ trailPublicationRole: 'area_member', updatedAt: timestamp })
            .where(eq(parks.id, trail.id))
        );
        trail.trailPublicationRole = 'area_member';
        if (!trail.removed) newlyHiddenPublicSlugs.push(trail.slug);
        newlyHidden += 1;
      }
      if (
        prior &&
        prior.geometryFingerprint === existingPairHash &&
        prior.automaticMatch === matches
      )
        continue;

      const hash = existingPairHash ?? fingerprint(trailJson, areaJson);
      statements.push(
        database
          .insert(trailAreaLinks)
          .values({
            trailId: trail.id,
            areaId: area.id,
            automaticMatch: matches,
            overlapMetres: measurement.overlapMetres,
            routeMetres: measurement.routeMetres,
            overlapRatio: measurement.ratio,
            calculationMethod: method,
            geometryFingerprint: hash,
            geometryQuality,
            createdAt: timestamp,
            updatedAt: timestamp
          })
          .onConflictDoUpdate({
            target: [trailAreaLinks.trailId, trailAreaLinks.areaId],
            set: {
              automaticMatch: matches,
              overlapMetres: measurement.overlapMetres,
              routeMetres: measurement.routeMetres,
              overlapRatio: measurement.ratio,
              calculationMethod: method,
              geometryFingerprint: hash,
              geometryQuality,
              updatedAt: timestamp
            }
          })
      );
    }
  }
  const osmTrailIds = new Set(
    (await database.select({ id: osmTrailSources.trailId }).from(osmTrailSources)).map(
      (row) => row.id
    )
  );
  for (const row of await database
    .select({ id: curatedTrailSources.trailId })
    .from(curatedTrailSources))
    osmTrailIds.add(row.id);
  for (const link of links) {
    if (osmTrailIds.has(link.trailId)) continue;
    if (seen.has(`${link.trailId}:${link.areaId}`) || !link.automaticMatch) continue;
    const pair = and(
      eq(trailAreaLinks.trailId, link.trailId),
      eq(trailAreaLinks.areaId, link.areaId)
    );
    statements.push(
      link.override
        ? database
            .update(trailAreaLinks)
            .set({ automaticMatch: false, updatedAt: timestamp })
            .where(pair)
        : database.delete(trailAreaLinks).where(pair)
    );
  }
  return {
    statements,
    report: {
      automaticLinks,
      newAreaOnlyLinks,
      manualExclusions: links.filter((link) => link.override === 'exclude').length,
      newlyHidden,
      newlyHiddenPublicSlugs,
      unresolved,
      workload: {
        geometryRows: geometries.size,
        geometryBytes: requiredGeometries.reduce((bytes, park) => bytes + park.geometryBytes, 0),
        candidatePairs,
        reusedMeasurements,
        recalculatedOverlaps
      }
    }
  };
};

export const reconcileTrailAreas = async (
  database: DbClient,
  timestamp: string,
  scope: 'catalog' | 'area-link-only' = 'catalog'
) => {
  const planningStartedAt = performance.now();
  const { statements, report } = await planTrailAreaLinks(
    database,
    timestamp,
    scope,
    createTransactionKeepalive(database)
  );
  const writingStartedAt = performance.now();
  for (const statement of statements) await statement;
  return {
    ...report,
    timings: {
      trailPlanningMs: writingStartedAt - planningStartedAt,
      linkWriteMs: performance.now() - writingStartedAt
    }
  };
};
