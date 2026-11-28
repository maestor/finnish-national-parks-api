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
  hasUsableLineLength,
  isValidWgs84Coordinate,
  measureTrailAreaOverlap,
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
  const geometries = await loadParkGeometries(database, metadata);
  const records = metadata.map((park) => ({ ...park, boundaryGeojson: geometries.get(park.id)! }));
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
  const areas = records.filter(
    (park) => park.catalogStatus === 'active' && !isTrailTypeCode(park.typeId)
  );
  const trails = records.filter(
    (park) =>
      park.catalogStatus === 'active' &&
      park.managedByLipasImport &&
      isTrailTypeCode(park.typeId) &&
      (!areaLinkOnly || park.areaLinkOnly)
  );
  const byPair = new Map(links.map((link) => [`${link.trailId}:${link.areaId}`, link]));
  const seen = new Set<string>();
  const unresolved: { trailId: number; areaId: number | null; status: string }[] = [];
  const newlyHiddenPublicSlugs: string[] = [];
  let automaticLinks = 0;
  const newAreaOnlyLinks: { trailName: string; areaName: string }[] = [];
  let newlyHidden = 0;
  const statements: (BatchItem<'sqlite'> & PromiseLike<unknown>)[] = [];

  for (const trail of trails) {
    if (trail.trailPublicationRole === 'independent' && visited.has(trail.id)) continue;

    await keepTransactionActive?.();
    let geometryQuality = 'valid';
    try {
      const geometry = JSON.parse(trail.boundaryGeojson) as GeoJsonFeatureCollection;
      const lineFeatures = geometry.features.flatMap(({ geometry: line }) =>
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
    for (const area of areas) {
      if (trail.areaLinkOnly && !isVisibleTrailParent(area)) continue;
      if (!intersectsBounds(trail, area)) continue;
      await keepTransactionActive?.();
      const key = `${trail.id}:${area.id}`;
      const prior = byPair.get(key);
      const hash = fingerprint(trail.boundaryGeojson, area.boundaryGeojson);
      let measurement: ReturnType<typeof measureTrailAreaOverlap>;
      if (
        prior?.geometryFingerprint === hash &&
        prior.overlapRatio !== null &&
        prior.routeMetres !== null &&
        prior.overlapMetres !== null
      ) {
        measurement = {
          status: 'ok',
          ratio: prior.overlapRatio,
          routeMetres: prior.routeMetres,
          overlapMetres: prior.overlapMetres
        };
      } else {
        try {
          measurement = measureTrailAreaOverlap(
            JSON.parse(trail.boundaryGeojson) as GeoJsonFeatureCollection,
            JSON.parse(area.boundaryGeojson) as GeoJsonFeatureCollection
          );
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
      if (prior?.geometryFingerprint === hash && prior.automaticMatch === matches) continue;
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
      unresolved
    }
  };
};

export const reconcileTrailAreas = async (
  database: DbClient,
  timestamp: string,
  scope: 'catalog' | 'area-link-only' = 'catalog'
) => {
  const { statements, report } = await planTrailAreaLinks(
    database,
    timestamp,
    scope,
    createTransactionKeepalive(database)
  );
  for (const statement of statements) await statement;
  return report;
};
