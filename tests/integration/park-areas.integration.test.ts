import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { eq } from 'drizzle-orm';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import {
  parkDetailSchema,
  parkVisitsResponseSchema,
  publicHomeSummaryResponseSchema,
  visitSchema
} from '../../src/contracts/parks.js';
import { setParkAreaRestStop } from '../../src/db/park-areas.js';
import { createTrip, reassignParkVisits } from '../../src/db/repositories.js';
import {
  importRuns,
  parkAreaAutoLinkExclusions,
  parkAreaLinks,
  parks,
  parkVisits,
  visitAreas
} from '../../src/db/schema.js';
import { createSessionToken } from '../../src/http/session.js';
import { applyLipasBoundaryCorrections } from '../../src/importer/apply-lipas-boundary-corrections.js';
import { importParks } from '../../src/importer/import-parks.js';
import {
  importSpecialParks,
  SpecialParkLinkReconciliationError
} from '../../src/importer/import-special-parks.js';
import { reconcileParkAreas } from '../../src/importer/reconcile-park-areas.js';
import { specialParkConfigs } from '../../src/importer/special-parks/index.js';
import { createLipasPark } from '../fixtures/lipas.js';
import { importPublishedParkFixtures } from '../helpers/import-published-park-fixtures.js';
import { createTestDatabase } from '../helpers/test-db.js';

const auth = {
  cookieName: '__session',
  frontendUrl: 'http://localhost:4300',
  googleClientId: 'test',
  googleClientSecret: 'test',
  jwtSecret: 'test-jwt-secret-at-least-32-characters-long'
};

const main = 'hameenlinnan-kansallinen-kaupunkipuisto';
const appUrl = (slug: string) => `/api/admin/parks/${slug}`;
let db: Awaited<ReturnType<typeof createTestDatabase>>;
let app: ReturnType<typeof createApp>;
let headers: Record<string, string>;
let aulanko: typeof parks.$inferSelect;
let reserve: typeof parks.$inferSelect;

beforeEach(async () => {
  db = await createTestDatabase();
  const cookie = await createSessionToken(
    { email: 'admin@example.com', name: 'Admin', picture: '', role: 'admin', sub: 'admin' },
    new TextEncoder().encode(auth.jwtSecret)
  );
  headers = { cookie: `__session=${cookie}`, 'content-type': 'application/json' };
  await importParks({
    database: db.database,
    sourceUrl: 'https://example.test',
    fetchSource: async () => ({
      items: [
        createLipasPark({ 'lipas-id': 101, name: 'Hämeenlinnan kansallinen kaupunkipuisto' }),
        createLipasPark({ 'lipas-id': 102, name: 'Aulanko' }),
        createLipasPark({ 'lipas-id': 103, name: 'Aulangon luonnonsuojelualue' })
      ]
    })
  });
  await db.database.update(parks).set({ removed: false }).where(eq(parks.lipasId, 101));
  [aulanko] = (await db.database
    .update(parks)
    .set({ removed: false })
    .where(eq(parks.lipasId, 102))
    .returning()) as [typeof parks.$inferSelect];
  reserve = (await db.database.query.parks.findFirst({ where: eq(parks.lipasId, 103) }))!;
  app = createApp({ auth, database: db.database });
});
afterEach(async () => {
  await db.dispose();
});

const link = (slug: string, id: number, method = 'PUT') =>
  app.request(`${appUrl(slug)}/subareas/${id}`, { method, headers });
const setRestStop = (slug: string, id: number, isRestStop: boolean, requestHeaders = headers) =>
  app.request(`${appUrl(slug)}/subareas/${id}`, {
    method: 'PATCH',
    headers: requestHeaders,
    body: JSON.stringify({ isRestStop })
  });

it('publishes Repovesi as one destination with three mapped subareas after reimport', async () => {
  const lipasId = 606228;
  const slug = 'repoveden-kansallispuisto';
  const areas = {
    'aarnikotkan-metsan-luonnonsuojelualue': 'Aarnikotkan metsä',
    'repoveden-kansallispuistoalue': 'Kansallispuistoalue',
    'tri-bertil-palmbergin-luonnonsuojelualue': 'B. Palmbergin LS-alue'
  };
  const upstream = createLipasPark({
    'lipas-id': lipasId,
    name: 'Repoveden kansallispuisto',
    properties: { 'area-km2': 16 }
  });
  const options = {
    database: db.database,
    sourceUrl: 'https://example.test/lipas',
    fetchSource: async () => ({ items: [upstream] })
  };
  await importPublishedParkFixtures(options);
  const parent = (await db.database.query.parks.findFirst({ where: eq(parks.slug, slug) }))!;
  await db.database
    .update(parks)
    .set({
      areaKm2: 16,
      importedAreaKm2: 16,
      boundaryGeojson: JSON.stringify(upstream.location.geometries)
    })
    .where(eq(parks.id, parent.id));
  const timestamp = '2026-11-25T12:00:00.000Z';
  const [visit] = await db.database
    .insert(parkVisits)
    .values({
      parkId: parent.id,
      visitedOn: '2026-11-25',
      note: 'Retki Repovedelle',
      status: 'published',
      createdAt: timestamp,
      updatedAt: timestamp
    })
    .returning();

  const specialParks = { database: db.database, includeSlugs: Object.keys(areas) };
  await expect(applyLipasBoundaryCorrections(db.database, [lipasId])).resolves.toMatchObject({
    changedSlugs: [slug]
  });
  const path = `/api/parks/${slug}?includeBoundary=true`;
  const corrected = parkDetailSchema.parse(await (await app.request(path)).json());
  expect(corrected.areaKm2).toBe(30.08);
  await importSpecialParks(specialParks);
  await importParks(options);
  await importSpecialParks(specialParks);

  const response = await app.request(path);
  expect(response.status).toBe(200);
  const detail = parkDetailSchema.parse(await response.json());
  expect(detail).toMatchObject({
    lipasId,
    slug,
    name: 'Repoveden kansallispuisto',
    areaKm2: 30.08
  });
  expect(Object.fromEntries(detail.linkedAreas!.map((area) => [area.slug, area.name]))).toEqual(
    areas
  );
  const factory = new GeometryFactory();
  const reader = new GeoJSONReader(factory);
  const parentBoundary = UnaryUnionOp.union(
    factory.createGeometryCollection(
      detail.boundaryGeoJson!.features.map(({ geometry }) => reader.read(geometry))
    )
  );
  for (const area of detail.linkedAreas!) {
    expect(area.boundaryGeoJson.features.length).toBeGreaterThan(0);
    for (const { geometry } of area.boundaryGeoJson.features) {
      expect(OverlayOp.difference(reader.read(geometry), parentBoundary).getArea()).toBeCloseTo(
        0,
        10
      );
    }
    expect((await app.request(`/api/parks/${area.slug}`)).status).toBe(404);
  }
  expect(await db.database.query.parkVisits.findFirst()).toEqual(visit);
  expect(await (await app.request('/api/search')).json()).toMatchObject({
    parks: [{ slug, areaNames: expect.arrayContaining(Object.values(areas)) }]
  });
  await db.database
    .update(parks)
    .set({
      areaKm2: 30,
      importedAreaKm2: 16
    })
    .where(eq(parks.id, parent.id));
  await applyLipasBoundaryCorrections(db.database, [lipasId]);
  expect(parkDetailSchema.parse(await (await app.request(path)).json()).areaKm2).toBe(30);
  await expect(applyLipasBoundaryCorrections(db.database, [lipasId])).resolves.toMatchObject({
    changedSlugs: []
  });
});

it('publishes a linked area only through its parent and restores standalone visibility on unlink', async () => {
  const detailPath = `/api/parks/${aulanko.slug}`;
  const catalogs = ['/api/parks', '/api/parks/search', '/api/search', '/api/map-summary'] as const;
  const home = async () =>
    publicHomeSummaryResponseSchema.parse(await (await app.request('/api/home-summary')).json());
  const countParks = (summary: { progressByType: { totalParks: number }[] }) =>
    summary.progressByType.reduce((count, row) => count + row.totalParks, 0);
  expect((await app.request(detailPath)).status).toBe(200);
  const before = countParks(await home());
  const catalogEtag = (await app.request(catalogs[0])).headers.get('etag')!;

  expect((await link(main, aulanko.id)).status).toBe(200);
  expect((await app.request(detailPath)).status).toBe(404);
  expect((await app.request(`${detailPath}/weather`)).status).toBe(404);
  expect((await app.request(`${detailPath}/visits`)).status).toBe(404);
  expect(
    await (await app.request(`/api/admin/parks/${aulanko.slug}/visibility`, { headers })).json()
  ).toEqual({ visibility: null });
  const adminDetail = await app.request(detailPath, { headers });
  expect(adminDetail.headers.get('cache-control')).toContain('private');
  expect(await adminDetail.json()).toMatchObject({ mainPark: { slug: main } });
  for (const path of catalogs) {
    const response = await app.request(path);
    expect(response.status).toBe(200);
    const { parks } = (await response.json()) as { parks: { slug: string }[] };
    expect(parks.map(({ slug }) => slug)).toEqual([main]);
  }
  expect(
    (await app.request(catalogs[0], { headers: { 'If-None-Match': catalogEtag } })).status
  ).toBe(200);
  expect(await (await app.request('/api/search')).json()).toMatchObject({
    parks: [{ slug: main, areaNames: [aulanko.name] }]
  });
  expect(countParks(await home())).toBe(before - 1);
  expect(await (await app.request(`/api/parks/${main}?includeBoundary=true`)).json()).toMatchObject(
    {
      linkedAreas: [{ slug: aulanko.slug }]
    }
  );

  expect((await link(main, aulanko.id, 'DELETE')).status).toBe(200);
  expect((await app.request(detailPath)).status).toBe(200);
  expect(countParks(await home())).toBe(before);
});

it('publishes linked area details and changes the parent ETag after edits', async () => {
  await db.database.update(parks).set({ parkUrl: null }).where(eq(parks.id, aulanko.id));
  expect((await link(main, aulanko.id)).status).toBe(200);
  const path = `/api/parks/${main}?includeBoundary=true`;
  const before = await app.request(path);
  const etag = before.headers.get('etag')!;
  expect(parkDetailSchema.parse(await before.json()).linkedAreas).toMatchObject([
    { slug: aulanko.slug, areaKm2: aulanko.areaKm2, parkUrl: null }
  ]);

  const parkUrl = 'https://www.luontoon.fi/aulanko';
  const update = await app.request(`/api/parks/${aulanko.slug}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({
      areaKm2: 0.0125,
      locationLabel: 'Aulangontie 1',
      postalCode: '13220',
      postalOffice: 'Hämeenlinna',
      parkUrl
    })
  });
  expect(update.status).toBe(200);
  const after = await app.request(path, { headers: { 'If-None-Match': etag } });
  expect(after.status).toBe(200);
  expect(after.headers.get('etag')).not.toBe(etag);
  expect(parkDetailSchema.parse(await after.json()).linkedAreas).toMatchObject([
    { slug: aulanko.slug, address: 'Aulangontie 1, 13220 Hämeenlinna', areaKm2: 0.0125, parkUrl }
  ]);
});

it('classifies a linked area without changing its visit assignment', async () => {
  expect((await link(main, aulanko.id)).status).toBe(200);
  expect((await link(main, reserve.id)).status).toBe(200);
  const parent = (await db.database.query.parks.findFirst({ where: eq(parks.slug, main) }))!;
  const [visit] = await db.database
    .insert(parkVisits)
    .values({
      parkId: parent.id,
      visitedOn: '2026-11-28',
      status: 'published',
      createdAt: '2026-11-28T10:00:00Z',
      updatedAt: '2026-11-28T10:00:00Z'
    })
    .returning();
  await db.database.insert(visitAreas).values([
    { visitId: visit!.id, areaId: aulanko.id },
    { visitId: visit!.id, areaId: reserve.id }
  ]);
  const visitPath = `/api/parks/${main}/visits`;
  const firstVisitResponse = parkVisitsResponseSchema.parse(
    await (await app.request(visitPath)).json()
  );
  expect(firstVisitResponse.visits[0]?.areas).toHaveLength(2);
  expect(firstVisitResponse.visits[0]?.areas?.every(({ isRestStop }) => !isRestStop)).toBe(true);
  const boundaryPath = `/api/parks/${main}?includeBoundary=true`;
  const originalBoundary = await app.request(boundaryPath);
  const originalEtag = originalBoundary.headers.get('etag');

  expect(
    (await setRestStop(main, aulanko.id, true, { 'content-type': 'application/json' })).status
  ).toBe(401);
  expect((await setRestStop('missing-parent', aulanko.id, true)).status).toBe(404);
  expect((await setRestStop(aulanko.slug, aulanko.id, true)).status).toBe(404);
  expect(await (await setRestStop(main, aulanko.id, true)).json()).toMatchObject({
    id: aulanko.id,
    isRestStop: true
  });
  const updatedBoundary = await app.request(boundaryPath, {
    ...(originalEtag ? { headers: { 'If-None-Match': originalEtag } } : {})
  });
  expect(updatedBoundary.status).toBe(200);
  expect(updatedBoundary.headers.get('etag')).not.toBe(originalEtag);
  expect(parkDetailSchema.parse(await updatedBoundary.json()).linkedAreas).toMatchObject([
    { id: reserve.id, isRestStop: false },
    { id: aulanko.id, isRestStop: true }
  ]);
  const updatedVisitResponse = parkVisitsResponseSchema.parse(
    await (await app.request(visitPath)).json()
  );
  expect(updatedVisitResponse.visits[0]?.areas).toMatchObject([
    { id: reserve.id, isRestStop: false },
    { id: aulanko.id, isRestStop: true }
  ]);

  expect(await (await setRestStop(main, aulanko.id, false)).json()).toMatchObject({
    id: aulanko.id,
    isRestStop: false
  });
  expect(await db.database.query.parkAreaLinks.findFirst()).toMatchObject({
    areaId: aulanko.id,
    mainParkId: parent.id,
    isRestStop: false
  });
  expect(await db.database.query.visitAreas.findFirst()).toMatchObject({
    visitId: visit!.id,
    areaId: aulanko.id
  });
});

it('applies the curated rest-stop opt-in on first import and preserves later edits', async () => {
  const slug = 'aarnikotkan-metsan-luonnonsuojelualue';
  const config = specialParkConfigs.find((candidate) => candidate.slug === slug)!;
  const originalValue = config.initialIsRestStop;
  const originalParentSlug = config.initialParentSlug;
  config.initialIsRestStop = true;
  config.initialParentSlug = main;
  try {
    const options = { database: db.database, includeSlugs: [slug] };
    await importSpecialParks(options);
    const area = (await db.database.query.parks.findFirst({ where: eq(parks.slug, slug) }))!;
    expect(
      await db.database.query.parkAreaLinks.findFirst({
        where: eq(parkAreaLinks.areaId, area.id)
      })
    ).toMatchObject({ isRestStop: true });

    await setParkAreaRestStop(db.database, main, area.id, false);
    await importSpecialParks(options);
    expect(
      await db.database.query.parkAreaLinks.findFirst({
        where: eq(parkAreaLinks.areaId, area.id)
      })
    ).toMatchObject({ isRestStop: false });
  } finally {
    if (originalValue === undefined) delete config.initialIsRestStop;
    else config.initialIsRestStop = originalValue;
    if (originalParentSlug === undefined) delete config.initialParentSlug;
    else config.initialParentSlug = originalParentSlug;
  }
});

it.each([
  {
    parentName: 'Hämeenlinnan kansallinen kaupunkipuisto',
    parentSlug: main,
    castleName: 'Hämeen linna',
    castleSlug: 'hameenlinna',
    parkSlug: 'hameenlinnan-linnanpuisto',
    parkLipasId: 9002519,
    points: [
      [24.458923, 61.003514],
      [24.45988, 61.001702]
    ]
  },
  {
    parentName: 'Turun kansallinen kaupunkipuisto',
    parentSlug: 'turun-kansallinen-kaupunkipuisto',
    castleName: 'Turun linna',
    castleSlug: 'turun-linna',
    parkSlug: 'turun-linnanpuisto',
    parkLipasId: 9002513,
    points: [
      [22.228624, 60.435344],
      [22.227396, 60.435063]
    ]
  }
])(
  'combines $castleName with its park and retires the separate Linnanpuisto entry',
  async ({ parentName, parentSlug, castleName, castleSlug, parkSlug, parkLipasId, points }) => {
    await importParks({
      database: db.database,
      sourceUrl: 'https://example.test',
      fetchSource: async () => ({ items: [createLipasPark({ 'lipas-id': 101, name: parentName })] })
    });
    await db.database
      .update(parks)
      .set({ importedSlug: parentSlug, slug: parentSlug, removed: false })
      .where(eq(parks.lipasId, 101));
    const options = { database: db.database, includeSlugs: [castleSlug], deferTrailLinks: true };
    await importSpecialParks(options);
    const castle = (await db.database.query.parks.findFirst({
      where: eq(parks.slug, castleSlug)
    }))!;
    const { id, ...existingFields } = castle;
    const [park] = await db.database
      .insert(parks)
      .values({
        ...existingFields,
        importedSlug: parkSlug,
        lipasId: parkLipasId,
        name: 'Linnanpuisto',
        slug: parkSlug
      })
      .returning({ id: parks.id });
    expect((await link(parentSlug, park!.id)).status).toBe(200);
    const result = await importSpecialParks(options);
    expect(result.retiredParkSlugs).toEqual([parkSlug]);
    const areaChoices = await app.request(`${appUrl(parentSlug)}/visit-trails`, { headers });
    expect(await areaChoices.json()).toMatchObject({ areas: [{ id, slug: castleSlug }] });
    const detail = await app.request(`/api/parks/${parentSlug}?includeBoundary=true`);
    const { linkedAreas } = parkDetailSchema.parse(await detail.json());
    expect(linkedAreas).toMatchObject([{ id, name: castleName, slug: castleSlug }]);
    const reader = new GeoJSONReader(new GeometryFactory());
    const polygons = linkedAreas![0]!.boundaryGeoJson.features.map(({ geometry }) =>
      reader.read(geometry)
    );
    for (const coordinates of points) {
      const point = reader.read({ type: 'Point', coordinates });
      expect(polygons.some((polygon) => !OverlayOp.intersection(polygon, point).isEmpty())).toBe(
        true
      );
    }
    expect(
      await db.database.query.parks.findFirst({ where: eq(parks.id, park!.id) })
    ).toMatchObject({
      slug: parkSlug,
      catalogStatus: 'inactive',
      removed: true
    });
  }
);

it('links active hidden and visible siblings and protects assignments without changing visibility', async () => {
  const list = `${appUrl(main)}/subareas`;
  expect((await app.request(list)).status).toBe(401);
  expect((await link(main, aulanko.id)).status).toBe(200);
  expect((await link(main, reserve.id)).status).toBe(200);
  expect((await link(main, reserve.id)).status).toBe(200);
  expect((await link(aulanko.slug, reserve.id)).status).toBe(422);
  const response = await app.request(list, { headers });
  expect(await response.json()).toMatchObject({
    areas: [
      { id: reserve.id, removed: true, active: true },
      { id: aulanko.id, removed: false, active: true }
    ]
  });
  expect(response.headers.get('cache-control')).toContain('private');
  const choices = await app.request(`${appUrl(main)}/visit-trails`, { headers });
  expect(await choices.json()).toMatchObject({
    areas: [
      { id: reserve.id, active: true },
      { id: aulanko.id, active: true }
    ]
  });
  const detail = await app.request(`/api/parks/${main}?includeBoundary=true`);
  expect(await detail.json()).toMatchObject({
    linkedAreas: [
      { id: reserve.id, boundaryGeoJson: { type: 'FeatureCollection' } },
      { id: aulanko.id, boundaryGeoJson: { type: 'FeatureCollection' } }
    ]
  });
  const create = await app.request(`/api/parks/${main}/visits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ visitedOn: '2026-11-28', areaIds: [aulanko.id, reserve.id, reserve.id] })
  });
  expect(create.status).toBe(201);
  const visit = visitSchema.parse(await create.json());
  expect(visit.areas?.map(({ id }) => id)).toEqual([reserve.id, aulanko.id]);
  const conflict = await link(main, reserve.id, 'DELETE');
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({
    code: 'AREA_ASSIGNED_TO_VISITS',
    visits: [{ id: visit.id, parkSlug: main, visitedOn: '2026-11-28' }]
  });

  const update = (data: object) =>
    app.request(`/api/visits/${visit.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data)
    });
  expect(await (await update({ route: 'Oma kohde' })).json()).toMatchObject({
    route: 'Oma kohde',
    areas: visit.areas
  });
  expect(await (await update({ areaIds: [] })).json()).toMatchObject({ areas: [] });
  expect((await link(main, reserve.id, 'DELETE')).status).toBe(200);
  expect(
    await (await app.request('/api/admin/parks/visibility', { headers })).json()
  ).toMatchObject({
    linkedAreas: [{ slug: aulanko.slug, mainPark: { slug: main } }],
    removedParks: expect.arrayContaining([expect.objectContaining({ slug: reserve.slug })]),
    visibleParks: [expect.objectContaining({ slug: main })]
  });
});

it('blocks direct visits, self-links, chains and competing parents while searching active areas', async () => {
  const mainPark = (await db.database.query.parks.findFirst({ where: eq(parks.lipasId, 101) }))!;
  const linkVersion = {
    visitedOn: '2026-11-20',
    createdAt: '2026-11-20T10:00:00Z',
    updatedAt: '2026-11-20T10:00:00Z'
  };
  await db.database.insert(parkVisits).values([
    { ...linkVersion, parkId: aulanko.id, status: 'published' },
    { ...linkVersion, parkId: aulanko.id, status: 'draft' }
  ]);
  const doSearch = (slug: string, query: string) =>
    app.request(`${appUrl(slug)}/subarea-candidates?${query}`, { headers });
  expect(await (await doSearch(main, 'q=hämeenlinnan')).json()).toMatchObject({
    areas: [{ id: mainPark.id, blockedBy: 'same_park' }]
  });
  expect((await app.request(`${appUrl('puuttuva')}/subareas`, { headers })).status).toBe(404);
  const search = await doSearch(main, 'q=Aulan&limit=1');
  expect(search.status).toBe(200);
  expect(await search.json()).toMatchObject({
    areas: [{ id: reserve.id, blockedBy: null, removed: true }],
    nextOffset: 1
  });
  expect(await (await doSearch(main, 'q=Aulan&offset=1')).json()).toMatchObject({
    areas: [{ id: aulanko.id, blockedBy: 'has_visits' }],
    nextOffset: null
  });
  expect((await doSearch(main, 'limit=0')).status).toBe(400);
  expect((await doSearch('puuttuva', '')).status).toBe(404);
  const conflict = await link(main, aulanko.id);
  expect(conflict.status).toBe(409);
  expect(await conflict.json()).toMatchObject({
    code: 'AREA_HAS_VISITS',
    visits: [
      { parkSlug: aulanko.slug, visitedOn: '2026-11-20' },
      { parkSlug: aulanko.slug, visitedOn: '2026-11-20' }
    ]
  });
  expect((await link(main, mainPark.id)).status).toBe(422);
  expect((await link('puuttuva', reserve.id)).status).toBe(404);

  expect((await link(aulanko.slug, reserve.id)).status).toBe(200);
  expect((await link(main, reserve.id)).status).toBe(422);
  const mainAsChild = await link(main, aulanko.id);
  expect(mainAsChild.status).toBe(422);
  expect(await mainAsChild.json()).toEqual({ error: 'has_subareas' });
  await expect(
    db.database.insert(parkAreaLinks).values({
      mainParkId: mainPark.id,
      areaId: aulanko.id
    })
  ).rejects.toThrow();
  await expect(
    db.database.insert(parkAreaLinks).values({
      mainParkId: reserve.id,
      areaId: mainPark.id
    })
  ).rejects.toThrow();

  await db.database
    .update(parks)
    .set({ catalogStatus: 'inactive' })
    .where(eq(parks.id, reserve.id));
  expect((await doSearch(reserve.slug, '')).status).toBe(422);
  expect(await (await doSearch(main, 'q=Aulangon')).json()).toEqual({
    areas: [],
    nextOffset: null
  });
  expect((await link(aulanko.slug, reserve.id, 'DELETE')).status).toBe(200);
  expect((await link(main, reserve.id)).status).toBe(422);
  expect((await link(main, reserve.id, 'DELETE')).status).toBe(404);
});

it('rolls back invalid assignments, rejects moving visits, and preserves retired area labels', async () => {
  expect((await link(main, aulanko.id)).status).toBe(200);
  expect((await link(main, reserve.id)).status).toBe(200);
  const create = (slug: string, data: object) =>
    app.request(`/api/parks/${slug}/visits`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ visitedOn: '2026-11-20', ...data })
    });
  expect((await create(aulanko.slug, {})).status).toBe(422);
  expect(
    await (await app.request(`${appUrl(aulanko.slug)}/visit-trails`, { headers })).json()
  ).toMatchObject({ mainPark: { slug: main } });
  expect((await create(main, { areaIds: [reserve.id, 99999] })).status).toBe(422);
  expect(await db.database.select().from(parkVisits)).toHaveLength(0);
  const noAssignments = await create(main, { areaIds: [] });
  const emptyVisit = visitSchema.parse(await noAssignments.json());
  expect(emptyVisit.areas).toEqual([]);
  await app.request(`/api/visits/${emptyVisit.id}`, { method: 'DELETE', headers });
  const created = await create(main, { areaIds: [aulanko.id, reserve.id], status: 'published' });
  const visit = visitSchema.parse(await created.json());
  const patch = (data: object) =>
    app.request(`/api/visits/${visit.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(data)
    });
  await db.database
    .update(parks)
    .set({ catalogStatus: 'inactive' })
    .where(eq(parks.id, reserve.id));
  expect((await create(main, { areaIds: [reserve.id] })).status).toBe(422);
  expect((await patch({ areaIds: [aulanko.id, 99999], route: 'Virhe' })).status).toBe(422);
  const current = await app.request(`/api/parks/${main}/visits`);
  expect(await current.json()).toMatchObject({ visits: [{ areas: visit.areas, route: null }] });
  const detail = await app.request(`/api/parks/${main}?includeBoundary=true`);
  expect(await detail.json()).toMatchObject({ linkedAreas: [{ id: aulanko.id }] });
  const home = await app.request('/api/home-summary');
  expect(await home.json()).toMatchObject({ latestStandaloneVisit: { areas: visit.areas } });
  const timeline = await app.request('/api/visits-timeline');
  expect(await timeline.json()).toMatchObject({ visits: [{ areas: visit.areas }] });
  await expect(
    db.database.delete(parkAreaLinks).where(eq(parkAreaLinks.areaId, reserve.id))
  ).rejects.toThrow();
  await expect(
    db.database.update(parkVisits).set({ parkId: reserve.id }).where(eq(parkVisits.id, visit.id))
  ).rejects.toThrow();
  expect((await patch({ areaIds: [reserve.id] })).status).toBe(200);
  expect((await link(main, reserve.id, 'DELETE')).status).toBe(409);
  await expect(
    reassignParkVisits(db.database, {
      visitId: visit.id,
      toSlug: aulanko.slug
    })
  ).rejects.toThrow('Record visits under the main park.');
  expect((await link(main, aulanko.id, 'DELETE')).status).toBe(200);
  await expect(
    reassignParkVisits(db.database, {
      visitId: visit.id,
      toSlug: aulanko.slug,
      dryRun: true
    })
  ).rejects.toThrow('Remove visit area assignments');
  await expect(
    reassignParkVisits(db.database, {
      visitId: visit.id,
      toSlug: aulanko.slug
    })
  ).rejects.toThrow('Remove visit area assignments');
  const removed = await app.request(`/api/visits/${visit.id}`, { method: 'DELETE', headers });
  expect(removed.ok).toBe(true);
  expect(await db.database.select().from(visitAreas)).toHaveLength(0);
  expect((await link(main, reserve.id, 'DELETE')).status).toBe(200);
});

it('updates the parent map and trip visit labels when a hidden linked area is renamed', async () => {
  expect((await link(main, reserve.id)).status).toBe(200);
  const trip = await createTrip(db.database, { name: 'Syysretki', status: 'published' });
  const created = await app.request(`/api/parks/${main}/visits`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      visitedOn: '2026-11-20',
      areaIds: [reserve.id],
      status: 'published',
      tripId: trip.id
    })
  });
  expect(created.status).toBe(201);

  const timeline = await app.request('/api/visits-timeline');
  const oldTag = timeline.headers.get('etag')!;
  const rename = await app.request(`/api/parks/${reserve.slug}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ name: 'Uusi Aulangon alue' })
  });
  expect(rename.status).toBe(200);
  expect(await rename.json()).toMatchObject({ mainPark: { slug: main } });
  const expected = [{ id: reserve.id, name: 'Uusi Aulangon alue', slug: 'uusi-aulangon-alue' }];
  const freshTimeline = await app.request('/api/visits-timeline', {
    headers: { 'if-none-match': oldTag }
  });
  expect(freshTimeline.status).toBe(200);
  expect(await freshTimeline.json()).toMatchObject({ visits: [{ areas: expected }] });
  const itinerary = await app.request(`/api/trips/slug/${trip.slug}`);
  expect(itinerary.status).toBe(200);
  expect(await itinerary.json()).toMatchObject({ itinerary: [{ visit: { areas: expected } }] });
  const adminItinerary = await app.request(`/api/admin/trips/${trip.id}`, { headers });
  expect(adminItinerary.status).toBe(200);
  expect(await adminItinerary.json()).toMatchObject({
    itinerary: [{ visit: { areas: expected } }]
  });
  const withoutBoundary = await (await app.request(`/api/parks/${main}`)).json();
  expect(withoutBoundary).not.toHaveProperty('linkedAreas');
  expect(await (await app.request(`/api/parks/${main}?includeBoundary=true`)).json()).toMatchObject(
    { linkedAreas: [expected[0]] }
  );
});

it('keeps a linked area available for visits when its catalog record has no polygon', async () => {
  expect((await link(main, reserve.id)).status).toBe(200);
  await db.database
    .update(parks)
    .set({
      boundaryGeojson: '{"type":"FeatureCollection","features":[]}'
    })
    .where(eq(parks.id, reserve.id));
  const detail = await app.request(`/api/parks/${main}?includeBoundary=true`);
  expect(await detail.json()).toMatchObject({ linkedAreas: [] });
  const choices = await app.request(`${appUrl(main)}/visit-trails`, { headers });
  expect(await choices.json()).toMatchObject({ areas: [{ id: reserve.id, active: true }] });
});

it('keeps a missing membership migration distinct from eligibility and visit conflicts', async () => {
  await db.client.execute('ALTER TABLE park_area_links RENAME TO unavailable_park_area_links');
  const search = await app.request(`${appUrl(main)}/subarea-candidates`, { headers });
  const mutation = await link(main, reserve.id);
  expect(search.status).toBe(500);
  expect(mutation.status).toBe(500);
  expect(search.headers.get('cache-control')).toContain('private');
});

it('imports nested areas as siblings and remembers an admin unlink on reimport', async () => {
  const items = [101, 102, 103].map((id, i) => {
    const park = createLipasPark({
      'lipas-id': id,
      name: ['Hämeenlinnan kansallinen kaupunkipuisto', 'Aulanko', 'Aulangon luonnonsuojelualue'][
        i
      ]!
    });
    const edge = 3 - i;
    return {
      ...park,
      location: {
        ...park.location,
        geometries: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [24, 60],
                    [24 + edge, 60],
                    [24 + edge, 60 + edge],
                    [24, 60 + edge],
                    [24, 60]
                  ]
                ]
              }
            }
          ]
        }
      }
    };
  });
  const reimport = () =>
    importParks({
      database: db.database,
      sourceUrl: 'https://example.test',
      fetchSource: async () => ({ items })
    });
  const areas = async () =>
    await (await app.request(`${appUrl(main)}/subareas`, { headers })).json();
  await reimport();
  expect(await areas()).toMatchObject({
    areas: [
      { id: reserve.id, removed: true },
      { id: aulanko.id, removed: false }
    ]
  });
  expect((await link(main, reserve.id, 'DELETE')).status).toBe(200);
  await reimport();
  expect(await areas()).toMatchObject({ areas: [{ id: aulanko.id }] });
  expect((await link(main, reserve.id)).status).toBe(200);
  await reimport();
  expect(await areas()).toMatchObject({ areas: [{ id: reserve.id }, { id: aulanko.id }] });
});

it('links a special-park area against an existing LIPAS main park', async () => {
  await importParks({
    database: db.database,
    sourceUrl: 'https://example.test',
    fetchSource: async () => ({
      items: [
        createLipasPark({
          'lipas-id': 101,
          name: 'Hämeenlinnan kansallinen kaupunkipuisto',
          location: {
            geometries: {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'Polygon',
                    coordinates: [
                      [
                        [26, 60],
                        [27, 60],
                        [27, 61],
                        [26, 61],
                        [26, 60]
                      ]
                    ]
                  }
                }
              ]
            }
          }
        })
      ]
    })
  });
  const options = { database: db.database, includeSlugs: ['arboretum-mustila'] };
  const intersect = vi.spyOn(OverlayOp, 'intersection').mockImplementationOnce(() => {
    throw new Error('Unable to clip the stored polygons');
  });
  try {
    expect((await importSpecialParks(options)).newParkAreaLinks).toEqual([]);
  } finally {
    intersect.mockRestore();
  }
  const imported = await importSpecialParks(options);
  expect(imported.newParkAreaLinks).toEqual([
    { mainParkSlug: main, areaSlug: 'arboretum-mustila' }
  ]);
  const detail = await app.request(`/api/parks/${main}?includeBoundary=true`);
  expect(await detail.json()).toMatchObject({ linkedAreas: [{ slug: 'arboretum-mustila' }] });
  expect((await importSpecialParks(options)).newParkAreaLinks).toEqual([]);
});

const nestedSpecialParkSlug = 'arboretum-mustila';
const importNestedSpecialPark = () =>
  importSpecialParks({
    database: db.database,
    includeSlugs: [nestedSpecialParkSlug],
    fetchSource: async () => ({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [24.1, 60.1],
                [24.2, 60.1],
                [24.2, 60.2],
                [24.1, 60.1]
              ]
            ]
          }
        }
      ]
    })
  });

it('imports a special park and its automatic link when one polygon exceeds the transaction deadline', async () => {
  let time = 0;
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => time);
  const read = GeoJSONReader.prototype.read;
  const geometryReader = vi.spyOn(GeoJSONReader.prototype, 'read').mockImplementation(function (
    this: GeoJSONReader,
    geometry
  ) {
    time += 6000;
    return read.call(this, geometry);
  });
  const openTransaction = db.client.transaction.bind(db.client);
  const transaction = vi.spyOn(db.client, 'transaction').mockImplementation(async (...args) => {
    const tx = await openTransaction(...args);
    const execute = tx.execute.bind(tx);
    const commit = tx.commit.bind(tx);
    const startedAt = time;
    const checkDeadline = () => {
      if (time - startedAt >= 5000) {
        throw new TypeError('fetch failed', {
          cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' })
        });
      }
    };
    vi.spyOn(tx, 'execute').mockImplementation(async (statement) => {
      checkDeadline();
      return execute(statement);
    });
    vi.spyOn(tx, 'commit').mockImplementation(async () => {
      checkDeadline();
      await commit();
    });
    return tx;
  });

  try {
    const imported = await importNestedSpecialPark();
    expect(imported.newParkAreaLinks).toEqual([
      { mainParkSlug: main, areaSlug: nestedSpecialParkSlug }
    ]);
  } finally {
    transaction.mockRestore();
    geometryReader.mockRestore();
    clock.mockRestore();
  }

  const detail = await app.request(`/api/parks/${main}?includeBoundary=true`);
  expect(await detail.json()).toMatchObject({ linkedAreas: [{ slug: nestedSpecialParkSlug }] });
});

it('rejects stale automatic links after a concurrent exclusion and preserves the imported park', async () => {
  const executeBatch = db.client.batch.bind(db.client);
  const batch = vi.spyOn(db.client, 'batch').mockImplementationOnce(async (...args) => {
    const area = await db.database.query.parks.findFirst({
      columns: { id: true },
      where: eq(parks.slug, nestedSpecialParkSlug)
    });
    await db.database.insert(parkAreaAutoLinkExclusions).values({ areaId: area!.id });
    return executeBatch(...args);
  });
  try {
    const imported = importNestedSpecialPark();
    await expect(imported).rejects.toBeInstanceOf(SpecialParkLinkReconciliationError);
    await expect(imported).rejects.toMatchObject({
      catalogResult: { results: [{ slug: nestedSpecialParkSlug }] },
      cause: { message: expect.stringContaining('catalog_link_revision_matches') }
    });
  } finally {
    batch.mockRestore();
  }

  expect(await db.database.select().from(parkAreaLinks)).toEqual([]);
  expect((await importNestedSpecialPark()).newParkAreaLinks).toEqual([]);
  expect(await db.database.select().from(parkAreaAutoLinkExclusions)).toHaveLength(1);
});

it('resumes automatic linking after a partial special-park import without importing the park again', async () => {
  const batch = vi.spyOn(db.client, 'batch').mockRejectedValueOnce(new Error('Connection closed'));
  try {
    await expect(importNestedSpecialPark()).rejects.toBeInstanceOf(
      SpecialParkLinkReconciliationError
    );
  } finally {
    batch.mockRestore();
  }
  expect(await db.database.select().from(parkAreaLinks)).toEqual([]);
  const runs = await db.database.select().from(importRuns);
  const file = String((await db.client.execute('PRAGMA database_list')).rows[0]!.file);

  await promisify(execFile)(
    process.execPath,
    [
      '--import',
      resolve('node_modules/tsx/dist/esm/index.mjs'),
      resolve('src/cli/import-special-parks.ts'),
      '--reconcile-only'
    ],
    {
      cwd: dirname(file),
      env: { DATABASE_URL: `file:${file}`, NODE_ENV: 'test', PATH: process.env.PATH }
    }
  );

  const detail = await app.request(`/api/parks/${main}?includeBoundary=true`);
  expect(await detail.json()).toMatchObject({ linkedAreas: [{ slug: nestedSpecialParkSlug }] });
  expect(await db.database.select().from(importRuns)).toEqual(runs);
});

it('skips unusable stored polygons without failing area reconciliation', async () => {
  const boundaries = [
    [],
    [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [] } }],
    [{ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[]] } }],
    [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [24, 60],
              [25, 60],
              [24, 61]
            ]
          ]
        }
      }
    ],
    [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [24, 60],
              [25, 61],
              [24, 61],
              [25, 60],
              [24, 60]
            ]
          ]
        }
      }
    ]
  ];
  for (const features of boundaries) {
    await db.database
      .update(parks)
      .set({ boundaryGeojson: JSON.stringify({ type: 'FeatureCollection', features }) })
      .where(eq(parks.id, reserve.id));
    expect(await db.database.transaction(reconcileParkAreas)).toEqual([]);
  }
  expect(await db.database.select().from(parkAreaLinks)).toEqual([]);
});
