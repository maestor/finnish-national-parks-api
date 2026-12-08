import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { z } from 'zod';
import type { areaReferenceSchema, parkAreaBlockReasonSchema } from '../contracts/park-areas.js';
import type { GeoJsonFeatureCollection } from '../importer/geometry.js';
import { isTrailTypeCode, trailTypeCodes } from '../parks/park-types.js';
import { toAddress } from './address.js';
import type { Database, DbClient } from './database.js';
import {
  parkAreaAutoLinkExclusions,
  parkAreaLinks,
  parks,
  parkVisits,
  visitAreas
} from './schema.js';

export type AreaReference = z.infer<typeof areaReferenceSchema>;
type BlockReason = z.infer<typeof parkAreaBlockReasonSchema>;
type BlockingVisit = { id: number; parkSlug: string; visitedOn: string };

export class ParkAreaValidationError extends Error {}
export class ParkAreaVisitConflictError extends Error {
  constructor(
    public code: 'AREA_HAS_VISITS' | 'AREA_ASSIGNED_TO_VISITS',
    public visits: BlockingVisit[]
  ) {
    super(
      code === 'AREA_HAS_VISITS'
        ? 'Area has direct visits; review those visits before linking.'
        : 'Area is assigned to visits; remove those assignments before unlinking.'
    );
  }
}

const reference = { id: parks.id, name: parks.name, slug: parks.slug };
const areaStatus = {
  ...reference,
  catalogStatus: parks.catalogStatus,
  typeId: parks.typeId,
  removed: parks.removed
};
const activeAreaWhere = () =>
  and(eq(parks.catalogStatus, 'active'), notInArray(parks.typeId, [...trailTypeCodes]));
const isActiveArea = (park: { catalogStatus: string; typeId: number }) =>
  park.catalogStatus === 'active' && !isTrailTypeCode(park.typeId);
const toLinkedArea = ({
  catalogStatus,
  typeId,
  isRestStop,
  ...park
}: Pick<
  typeof parks.$inferSelect,
  'id' | 'name' | 'slug' | 'removed' | 'catalogStatus' | 'typeId'
> & { isRestStop?: boolean }) => ({
  ...park,
  isRestStop: Boolean(isRestStop),
  active: isActiveArea({ catalogStatus, typeId })
});

export const findParkForAreaLinks = async (database: DbClient, slug: string) => {
  const [park] = await database.select(areaStatus).from(parks).where(eq(parks.slug, slug));
  return park;
};

export const findVisitMainPark = async (database: DbClient, areaId: number) => {
  const [link] = await database
    .select({ id: parks.id, name: parks.name, slug: parks.slug })
    .from(parkAreaLinks)
    .innerJoin(parks, eq(parks.id, parkAreaLinks.mainParkId))
    .where(eq(parkAreaLinks.areaId, areaId));
  return link;
};

export const listParkAreas = async (database: DbClient, mainParkId: number) => {
  const rows = await database
    .select({ ...areaStatus, isRestStop: parkAreaLinks.isRestStop })
    .from(parkAreaLinks)
    .innerJoin(parks, eq(parks.id, parkAreaLinks.areaId))
    .where(eq(parkAreaLinks.mainParkId, mainParkId))
    .orderBy(asc(parks.name), asc(parks.id));
  return rows.map(toLinkedArea);
};

export const listPublicParkAreas = async (database: DbClient, mainParkId: number) => {
  const parent = alias(parks, 'main_area');
  const rows = await database
    .select({
      ...reference,
      isRestStop: parkAreaLinks.isRestStop,
      areaKm2: parks.areaKm2,
      locationLabel: parks.locationLabel,
      postalCode: parks.postalCode,
      postalOffice: parks.postalOffice,
      parkUrl: parks.parkUrl,
      boundary: parks.boundaryGeojson
    })
    .from(parkAreaLinks)
    .innerJoin(parks, eq(parks.id, parkAreaLinks.areaId))
    .innerJoin(parent, eq(parent.id, parkAreaLinks.mainParkId))
    .where(
      and(
        eq(parkAreaLinks.mainParkId, mainParkId),
        eq(parent.catalogStatus, 'active'),
        activeAreaWhere()
      )
    )
    .orderBy(asc(parkAreaLinks.isRestStop), asc(parks.name), asc(parks.id));
  return rows.flatMap(({ boundary, locationLabel, postalCode, postalOffice, ...area }) => {
    const geometry = JSON.parse(boundary) as GeoJsonFeatureCollection;
    const features = geometry.features.filter(({ geometry }) => geometry.type === 'Polygon');
    return features.length
      ? [
          {
            ...area,
            address: toAddress(locationLabel, postalCode, postalOffice),
            boundaryGeoJson: { ...geometry, features }
          }
        ]
      : [];
  });
};

const eligibility = {
  parentId: sql<number | null>`(SELECT main_park_id FROM park_area_links WHERE area_id = parks.id)`,
  hasChildren:
    sql<boolean>`EXISTS (SELECT 1 FROM park_area_links WHERE main_park_id = parks.id)`.mapWith(
      Boolean
    ),
  hasVisits: sql<boolean>`EXISTS (SELECT 1 FROM park_visits WHERE park_id = parks.id)`.mapWith(
    Boolean
  )
};

const blockReason = (
  mainParkId: number,
  mainParkIsSubarea: boolean,
  area: { id: number; parentId: number | null; hasChildren: boolean; hasVisits: boolean }
): BlockReason | null => {
  if (area.id === mainParkId) return 'same_park';
  if (mainParkIsSubarea) return 'main_park_is_subarea';
  if (area.parentId !== null && area.parentId !== mainParkId) return 'already_linked';
  if (area.hasChildren) return 'has_subareas';
  if (area.hasVisits) return 'has_visits';
  return null;
};

export const listParkAreaCandidates = async (
  database: DbClient,
  park: { id: number; catalogStatus: string; typeId: number },
  q: string,
  limit: number,
  offset: number
) => {
  if (!isActiveArea(park)) throw new ParkAreaValidationError('An active main area is required.');
  const [parent, rows] = await Promise.all([
    findVisitMainPark(database, park.id),
    database
      .select({ ...areaStatus, ...eligibility })
      .from(parks)
      .where(
        and(
          activeAreaWhere(),
          sql`instr(
          lower(replace(replace(replace(${parks.name}, 'Å', 'å'), 'Ä', 'ä'), 'Ö', 'ö')),
          ${q.toLocaleLowerCase('fi-FI')}
        ) > 0`
        )
      )
      .orderBy(asc(parks.name), asc(parks.id))
      .limit(limit + 1)
      .offset(offset)
  ]);
  return {
    areas: rows.slice(0, limit).map(({ parentId, hasChildren, hasVisits, ...area }) => ({
      ...toLinkedArea(area),
      blockedBy: blockReason(park.id, Boolean(parent), {
        id: area.id,
        parentId,
        hasChildren,
        hasVisits
      })
    })),
    nextOffset: rows.length > limit ? offset + limit : null
  };
};

export const changeParkAreaLink = async (
  database: Database,
  slug: string,
  areaId: number,
  action: 'link' | 'unlink'
) =>
  database.transaction(async (tx) => {
    const main = await findParkForAreaLinks(tx, slug);
    const [row] = await tx
      .select({ ...areaStatus, ...eligibility })
      .from(parks)
      .where(eq(parks.id, areaId));
    if (!main || !row) return null;
    const { parentId, hasChildren: _hasChildren, hasVisits: _hasVisits, ...area } = row;
    const existing = parentId === main.id;
    if (action === 'unlink') {
      if (!existing) return null;
      const visits = await tx
        .select({ id: parkVisits.id, visitedOn: parkVisits.visitedOn })
        .from(visitAreas)
        .innerJoin(parkVisits, eq(parkVisits.id, visitAreas.visitId))
        .where(eq(visitAreas.areaId, areaId))
        .orderBy(desc(parkVisits.visitedOn), desc(parkVisits.id));
      if (visits.length) {
        throw new ParkAreaVisitConflictError(
          'AREA_ASSIGNED_TO_VISITS',
          visits.map((visit) => ({
            ...visit,
            parkSlug: main.slug
          }))
        );
      }
      await tx.delete(parkAreaLinks).where(eq(parkAreaLinks.areaId, areaId));
      await tx.insert(parkAreaAutoLinkExclusions).values({ areaId }).onConflictDoNothing();
    } else if (!existing) {
      if (!isActiveArea(main) || !isActiveArea(area)) {
        throw new ParkAreaValidationError('Both parks must be active areas.');
      }
      const parent = await findVisitMainPark(tx, main.id);
      const blockedBy = blockReason(main.id, Boolean(parent), row);
      if (blockedBy === 'has_visits') {
        const visits = await tx
          .select({ id: parkVisits.id, visitedOn: parkVisits.visitedOn })
          .from(parkVisits)
          .where(eq(parkVisits.parkId, areaId))
          .orderBy(desc(parkVisits.visitedOn), desc(parkVisits.id));
        throw new ParkAreaVisitConflictError(
          'AREA_HAS_VISITS',
          visits.map((visit) => ({
            ...visit,
            parkSlug: area.slug
          }))
        );
      }
      if (blockedBy) throw new ParkAreaValidationError(blockedBy);
      await tx.insert(parkAreaLinks).values({ areaId, mainParkId: main.id });
      await tx
        .delete(parkAreaAutoLinkExclusions)
        .where(eq(parkAreaAutoLinkExclusions.areaId, areaId));
    }
    return toLinkedArea(area);
  });

export const setParkAreaRestStop = async (
  database: Database,
  slug: string,
  areaId: number,
  isRestStop: boolean
) =>
  database.transaction(async (tx) => {
    const main = await findParkForAreaLinks(tx, slug);
    if (!main) return null;
    const where = and(eq(parkAreaLinks.areaId, areaId), eq(parkAreaLinks.mainParkId, main.id));
    const [membership] = await tx
      .select({ ...areaStatus, isRestStop: parkAreaLinks.isRestStop })
      .from(parkAreaLinks)
      .innerJoin(parks, eq(parks.id, parkAreaLinks.areaId))
      .where(where);
    if (!membership) return null;
    await tx.update(parkAreaLinks).set({ isRestStop }).where(where);
    return toLinkedArea({ ...membership, isRestStop });
  });

export const getVisitAreas = async (database: DbClient, visitIds: number[]) => {
  const byVisit = new Map<number, AreaReference[]>();
  if (visitIds.length === 0) return byVisit;
  // Keep large histories inside the remote SQLite parameter limit.
  for (let offset = 0; offset < visitIds.length; offset += 500) {
    const rows = await database
      .select({ ...reference, isRestStop: parkAreaLinks.isRestStop, visitId: visitAreas.visitId })
      .from(visitAreas)
      .innerJoin(parks, eq(parks.id, visitAreas.areaId))
      .leftJoin(parkAreaLinks, eq(parkAreaLinks.areaId, visitAreas.areaId))
      .where(inArray(visitAreas.visitId, visitIds.slice(offset, offset + 500)))
      .orderBy(asc(parkAreaLinks.isRestStop), asc(parks.name), asc(parks.id));
    for (const { visitId, ...area } of rows) {
      const areas = byVisit.get(visitId) ?? [];
      areas.push(area);
      byVisit.set(visitId, areas);
    }
  }
  return byVisit;
};

export const replaceVisitAreas = async (
  database: DbClient,
  visitId: number,
  parkId: number,
  requestedAreaIds: number[]
) => {
  const saved = (await getVisitAreas(database, [visitId])).get(visitId) ?? [];
  const savedIds = new Set(saved.map(({ id }) => id));
  const ids = new Set(requestedAreaIds);
  const addedIds = [...ids].filter((id) => !savedIds.has(id));
  const removedIds = [...savedIds].filter((id) => !ids.has(id));
  if (addedIds.length) {
    const eligible = (await listParkAreas(database, parkId)).filter(({ active }) => active);
    const eligibleIds = new Set(eligible.map(({ id }) => id));
    if (addedIds.some((id) => !eligibleIds.has(id))) {
      throw new ParkAreaValidationError(
        'Visit areas must be active areas linked to the visit park.'
      );
    }
  }
  if (removedIds.length) {
    await database
      .delete(visitAreas)
      .where(and(eq(visitAreas.visitId, visitId), inArray(visitAreas.areaId, removedIds)));
  }
  if (addedIds.length) {
    await database.insert(visitAreas).values(addedIds.map((areaId) => ({ visitId, areaId })));
  }
};

export const assertVisitMoveToMainPark = async (
  database: DbClient,
  parkId: number,
  visitIds: number[]
) => {
  if (await findVisitMainPark(database, parkId)) {
    throw new ParkAreaValidationError('Record visits under the main park.');
  }
  if ((await getVisitAreas(database, visitIds)).size) {
    throw new ParkAreaValidationError(
      'Remove visit area assignments before moving to another park.'
    );
  }
};
