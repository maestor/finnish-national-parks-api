import { and, eq, notInArray, sql } from 'drizzle-orm';
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';

import type { DbClient } from '../db/database.js';
import { parkAreaAutoLinkExclusions, parkAreaLinks, parks } from '../db/schema.js';
import { trailTypeCodes } from '../parks/park-types.js';
import { loadParkGeometries } from './area-link-only-trails.js';
import type { GeoJsonFeatureCollection } from './geometry.js';
import { projectedArea } from './trail-area-geometry.js';
import { createTransactionKeepalive } from './transaction-keepalive.js';

const minimumOverlap = 0.5;
const precisionTolerance = 1e-7;
const factory = new GeometryFactory();
const reader = new GeoJSONReader(factory);

type Bounds = Pick<
  typeof parks.$inferSelect,
  'bboxMinLon' | 'bboxMaxLon' | 'bboxMinLat' | 'bboxMaxLat'
>;
const boundsOverlap = (a: Bounds, b: Bounds) =>
  a.bboxMinLon < b.bboxMaxLon &&
  a.bboxMaxLon > b.bboxMinLon &&
  a.bboxMinLat < b.bboxMaxLat &&
  a.bboxMaxLat > b.bboxMinLat;

const readArea = (json: string) => {
  try {
    const { features } = JSON.parse(json) as GeoJsonFeatureCollection;
    const parts = features
      .filter(({ geometry }) => geometry.type === 'Polygon')
      .map(({ geometry }) => reader.read(geometry) as Geometry);
    if (!parts.length || parts.some((part) => !IsValidOp.isValid(part))) return null;
    const geometry = UnaryUnionOp.union(factory.createGeometryCollection(parts)) as Geometry;
    const size = projectedArea(geometry);
    return size > 0 ? { geometry, size } : null;
  } catch {
    return null;
  }
};

const overlapQualifies = (
  child: { geometry: Geometry; size: number },
  parent: { geometry: Geometry }
) => {
  try {
    const shared = OverlayOp.intersection(child.geometry, parent.geometry) as Geometry;
    return projectedArea(shared) / child.size + precisionTolerance >= minimumOverlap;
  } catch {
    return false;
  }
};

export const planParkAreaLinks = async (
  database: DbClient,
  keepTransactionActive?: () => Promise<void>
) => {
  const rows = await database
    .select({
      id: parks.id,
      slug: parks.slug,
      removed: parks.removed,
      bboxMinLon: parks.bboxMinLon,
      bboxMaxLon: parks.bboxMaxLon,
      bboxMinLat: parks.bboxMinLat,
      bboxMaxLat: parks.bboxMaxLat,
      geometryBytes: sql<number>`length(cast(${parks.boundaryGeojson} as blob))`,
      hasVisits: sql<boolean>`EXISTS (SELECT 1 FROM park_visits WHERE park_id = parks.id)`.mapWith(
        Boolean
      )
    })
    .from(parks)
    .where(and(eq(parks.catalogStatus, 'active'), notInArray(parks.typeId, [...trailTypeCodes])));
  const links = await database.select().from(parkAreaLinks);
  const excluded = new Set(
    (await database.select().from(parkAreaAutoLinkExclusions)).map(({ areaId }) => areaId)
  );
  const linkedChildren = new Set(links.map(({ areaId }) => areaId));
  const mainParks = new Set(links.map(({ mainParkId }) => mainParkId));
  const parents = rows.filter(({ id, removed }) => !removed && !linkedChildren.has(id));
  const candidates = rows.filter(
    (child) =>
      !child.hasVisits &&
      !excluded.has(child.id) &&
      !linkedChildren.has(child.id) &&
      !mainParks.has(child.id) &&
      parents.some((parent) => parent.id !== child.id && boundsOverlap(child, parent))
  );
  if (!candidates.length) return [];
  const parentCandidates = parents.filter((parent) =>
    candidates.some((child) => child.id !== parent.id && boundsOverlap(child, parent))
  );
  const required = [
    ...new Map([...candidates, ...parentCandidates].map((row) => [row.id, row])).values()
  ];
  const geometries = await loadParkGeometries(database, required);
  const measured = new Map<number, ReturnType<typeof readArea>>();
  for (const { id } of required) {
    measured.set(id, readArea(geometries.get(id)!));
    await keepTransactionActive?.();
  }
  const sortBySize = (entries: typeof rows) =>
    entries
      .flatMap((row) => {
        const area = measured.get(row.id);
        return area ? [{ ...row, ...area }] : [];
      })
      .sort((a, b) => b.size - a.size || a.id - b.id);
  const orderedParents = sortBySize(parentCandidates);
  const orderedChildren = sortBySize(candidates);
  const added: {
    mainParkSlug: string;
    areaSlug: string;
    values: typeof parkAreaLinks.$inferInsert;
  }[] = [];
  for (const child of orderedChildren) {
    await keepTransactionActive?.();
    const parent = orderedParents.find(
      (parent) =>
        parent.size > child.size * (1 + precisionTolerance) &&
        !linkedChildren.has(parent.id) &&
        boundsOverlap(child, parent) &&
        overlapQualifies(child, parent)
    );
    if (!parent) continue;
    linkedChildren.add(child.id);
    added.push({
      mainParkSlug: parent.slug,
      areaSlug: child.slug,
      values: { mainParkId: parent.id, areaId: child.id }
    });
  }
  return added;
};

export const reconcileParkAreas = async (database: DbClient) => {
  const added = await planParkAreaLinks(database, createTransactionKeepalive(database));
  for (const { values } of added) await database.insert(parkAreaLinks).values(values);
  return added.map(({ mainParkSlug, areaSlug }) => ({ mainParkSlug, areaSlug }));
};
