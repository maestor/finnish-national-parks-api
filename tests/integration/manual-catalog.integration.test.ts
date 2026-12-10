import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  changeParkAreaLink,
  findParkForAreaLinks,
  listParkAreas,
  listPublicParkAreas
} from '../../src/db/park-areas.js';
import {
  createImportRun,
  getParkBySlug,
  getParkBySlugIncludingRemoved,
  listParks,
  reassignParkVisits,
  syncParkTypes,
  updateParkRemoved
} from '../../src/db/repositories.js';
import {
  parkAreaLinks,
  parks,
  parkTypes,
  parkVisits,
  trailAreaLinks
} from '../../src/db/schema.js';
import {
  listAreaTrailCandidates,
  listAreaTrails,
  listPublicAreaTrails,
  listTrailAreas,
  setAreaTrailOverride
} from '../../src/db/trail-areas.js';
import { applyLipasBoundaryCorrections } from '../../src/importer/apply-lipas-boundary-corrections.js';
import { hasAnyPointInsideArea, isFullyInsideArea } from '../../src/importer/geometry.js';
import { importParks } from '../../src/importer/import-parks.js';
import {
  assertUniqueSyntheticLipasIds,
  importSpecialParkCatalog,
  importSpecialParks,
  selectSpecialParkConfigs
} from '../../src/importer/import-special-parks.js';
import jussaro from '../../src/importer/special-parks/data/jussaro.json' with { type: 'json' };
import langinkoski from '../../src/importer/special-parks/data/langinkoski.json' with {
  type: 'json'
};
import vanhaPorvoo from '../../src/importer/special-parks/data/vanha-porvoo.json' with {
  type: 'json'
};
import { specialParkConfigs } from '../../src/importer/special-parks/index.js';
import { measureTrailAreaOverlap } from '../../src/importer/trail-area-geometry.js';
import { createLipasPark, createLipasTrail, parkTypeFixtures } from '../fixtures/lipas.js';
import { createSpecialParksSource } from '../fixtures/special-parks.js';
import { importPublishedParkFixtures } from '../helpers/import-published-park-fixtures.js';
import { createTestDatabase } from '../helpers/test-db.js';

type ExpectedDestinationImport = {
  displayTypeName?: string;
  lipasId: number;
  name: string;
  slug: string;
  typeSlug: string;
};

type ExpectedManualImport = {
  lipasId: number;
  locationLabel?: string;
  name: string;
  parkUrl: string | null;
  postalCode?: string | null;
  postalOffice?: string | null;
  slug: string;
  typeSlug: string;
};

const specialParkSlugs = specialParkConfigs.map(({ slug }) => slug).sort();

const merenkurkkuSourceUrl =
  'https://geoserver.museovirasto.fi/geoserver/rajapinta_suojellut/wfs?service=WFS&request=GetFeature&version=2.0.0&typeNames=rajapinta_suojellut:maailmanperinto_alue&outputFormat=application/json&srsName=EPSG:4326';

const kevoSourceUrl =
  "https://paikkatiedot.ymparisto.fi/geoserver/inspire_ps/wfs?service=WFS&request=GetFeature&version=2.0.0&typeNames=inspire_ps:PS.ProtectedSitesValtionOmistamaLuonnonsuojelualue&outputFormat=application/json&srsName=EPSG:4326&cql_filter=nimi='Kevon luonnonpuisto'";

describe('manual catalog imports', () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;

  const importSpecialParkParents = async (includeAllParents = false) => {
    const nationalParks = includeAllParents
      ? ([
          [606187, 'Itäisen Suomenlahden kansallispuisto'],
          [606194, 'Kurjenrahkan kansallispuisto'],
          [606195, 'Leivonmäen kansallispuisto'],
          [606198, 'Nuuksion kansallispuisto'],
          [606203, 'Päijänteen kansallispuisto'],
          [606181, 'Perämeren kansallispuisto'],
          [514901, 'Liesjärven kansallispuisto'],
          [606202, 'Puurijärven ja Isosuon kansallispuisto'],
          [606204, 'Saaristomeren kansallispuisto'],
          [606206, 'Seitsemisen kansallispuisto'],
          [606251, 'Selkämeren kansallispuisto'],
          [606250, 'Sipoonkorven kansallispuisto'],
          [606207, 'Tammisaaren saariston kansallispuisto'],
          [606211, 'Tiilikkajärven kansallispuisto'],
          [606216, 'Valkmusan kansallispuisto'],
          [606176, 'Pyhä-Häkin kansallispuisto'],
          [606248, 'Kolin kansallispuisto'],
          [606186, 'Isojärven kansallispuisto'],
          [606193, 'Koloveden kansallispuisto'],
          [500322, 'Oulangan kansallispuisto'],
          [606178, 'Petkeljärven kansallispuisto'],
          [529996, 'Rokuan kansallispuisto'],
          [606205, 'Salamajärven kansallispuisto'],
          [514913, 'Torronsuon kansallispuisto'],
          [606226, 'Syötteen kansallispuisto'],
          [606182, 'Etelä-Konneveden kansallispuisto'],
          [606252, 'Hossan kansallispuisto'],
          [606196, 'Lauhanvuoren kansallispuisto'],
          [606197, 'Lemmenjoen kansallispuisto'],
          [606200, 'Linnansaaren kansallispuisto'],
          [606201, 'Patvinsuon kansallispuisto'],
          [606242, 'Pyhä-Luoston kansallispuisto'],
          [606215, 'Urho Kekkosen kansallispuisto'],
          [606253, 'Helvetinjärven kansallispuisto']
        ] as const)
      : [];
    const names = [
      'Kotkan kansallinen kaupunkipuisto',
      'Porin kansallinen kaupunkipuisto',
      'Turun kansallinen kaupunkipuisto',
      'Porvoon kansallinen kaupunkipuisto',
      'Kuopion kansallinen kaupunkipuisto',
      'Hämeenlinnan kansallinen kaupunkipuisto',
      'Forssan kansallinen kaupunkipuisto',
      'Savonlinnan kansallinen kaupunkipuisto',
      'Hangon kansallinen kaupunkipuisto',
      'Heinolan kansallinen kaupunkipuisto',
      'Kokkolan kansallinen kaupunkipuisto'
    ];
    const coordinates = [
      [20, 60],
      [21, 60],
      [21, 61],
      [20, 61],
      [20, 60]
    ];

    await importPublishedParkFixtures({
      database: testDatabase.database,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [
          createLipasPark({ 'lipas-id': 606228, name: 'Repoveden kansallispuisto' }),
          createLipasPark({ 'lipas-id': 606179, name: 'Teijon kansallispuisto' }),
          ...nationalParks.map(([id, name]) => createLipasPark({ 'lipas-id': id, name })),
          ...(includeAllParents
            ? [
                createLipasPark({
                  'lipas-id': 514911,
                  name: 'Evon retkeilyalue',
                  type: { 'type-code': parkTypeFixtures.stateHikingArea.typeCode }
                })
              ]
            : []),
          ...names.map((name, index) =>
            createLipasPark({
              'lipas-id': 7_654_321 + index,
              name,
              type: { 'type-code': parkTypeFixtures.outdoorRecreationArea.typeCode },
              location: {
                geometries: {
                  type: 'FeatureCollection',
                  features: [
                    {
                      type: 'Feature',
                      geometry: { type: 'Polygon', coordinates: [coordinates] }
                    }
                  ]
                }
              }
            })
          )
        ]
      })
    });
  };

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await testDatabase.dispose();
  });

  it('corrects an existing LIPAS boundary in place and preserves its visit and custom fields', async () => {
    const { database } = testDatabase;
    const imported = '2026-11-20T08:00:00.000Z';
    const typeId = createLipasPark().type['type-code'];
    await syncParkTypes(database);
    const lastImportRunId = await createImportRun(database, {
      activeCount: 1,
      importedAt: imported,
      responseShapeVersion: 'fixture',
      sourceUrl: 'https://example.com'
    });
    const slug = 'ruutinkosken-luonnonsuojelualue';
    const [park] = await database
      .insert(parks)
      .values({
        lipasId: 612863,
        slug,
        name: 'Oma nimi',
        typeId,
        areaKm2: 0.02,
        boundaryGeojson: '{"type":"FeatureCollection","features":[]}',
        bboxMinLon: 24,
        bboxMaxLon: 25,
        bboxMinLat: 60,
        bboxMaxLat: 61,
        markerLon: 24.95,
        markerLat: 60.28,
        importedMarkerLon: 24.5,
        importedMarkerLat: 60.5,
        catalogStatus: 'active',
        removed: true,
        locationLabel: 'Oma osoite',
        lastImportRunId,
        createdAt: imported,
        updatedAt: imported
      })
      .returning();
    const [visit] = await database
      .insert(parkVisits)
      .values({
        parkId: park!.id,
        visitedOn: '2026-11-22',
        note: 'Ruutinkosken retki',
        status: 'published',
        createdAt: imported,
        updatedAt: imported
      })
      .returning();

    await expect(applyLipasBoundaryCorrections(database, [12345])).rejects.toThrow(
      'No reviewed boundary for LIPAS ID 12345.'
    );
    const openTransaction = testDatabase.client.transaction.bind(testDatabase.client);
    const transaction = vi
      .spyOn(testDatabase.client, 'transaction')
      .mockImplementationOnce(async (...args) => {
        const tx = await openTransaction(...args);
        const execute = tx.execute.bind(tx);
        vi.spyOn(tx, 'execute').mockImplementation((statement) =>
          typeof statement !== 'string' && statement.sql.startsWith('select')
            ? Promise.reject(new Error('Connection closed during trail reconciliation'))
            : execute(statement)
        );
        return tx;
      });
    try {
      await expect(applyLipasBoundaryCorrections(database, [612863])).rejects.toMatchObject({
        cause: { message: 'Connection closed during trail reconciliation' }
      });
    } finally {
      transaction.mockRestore();
    }
    await expect(database.query.parks.findFirst({ where: eq(parks.slug, slug) })).resolves.toEqual(
      park
    );

    const timestamp = '2026-11-28T08:00:00.000Z';
    await expect(
      applyLipasBoundaryCorrections(database, [612863], timestamp)
    ).resolves.toMatchObject({
      changedSlugs: [slug],
      publicTrailSlugs: []
    });
    const corrected = await database.query.parks.findFirst({ where: eq(parks.slug, slug) });
    expect(corrected).toEqual({
      ...park,
      boundaryGeojson: corrected?.boundaryGeojson,
      bboxMinLat: 60.2757789,
      bboxMaxLat: 60.2785102,
      bboxMinLon: 24.9369709,
      bboxMaxLon: 24.9536162,
      importedMarkerLat: 60.27714455,
      importedMarkerLon: 24.94529355,
      updatedAt: timestamp
    });
    expect(JSON.parse(corrected!.boundaryGeojson).features).toHaveLength(1);
    await expect(database.query.parkVisits.findFirst()).resolves.toEqual(visit);
    await expect(applyLipasBoundaryCorrections(database, [612863])).resolves.toMatchObject({
      changedSlugs: [],
      publicTrailSlugs: []
    });
    await expect(database.query.parks.findFirst({ where: eq(parks.slug, slug) })).resolves.toEqual(
      corrected
    );
  });

  it('imports both Langinkoski polygons and preserves an explicit hide on reimport', async () => {
    const { database } = testDatabase;
    const slug = 'langinkoski';
    const options = { database, includeSlugs: [slug] };
    const stored = () => database.query.parks.findFirst({ where: eq(parks.slug, slug) });

    expect(langinkoski).toMatchObject({
      source: { retrieved_at: '2026-11-28', license: 'ODbL 1.0' },
      features: [
        {
          properties: {
            source_url: 'https://www.openstreetmap.org/way/1035590592',
            osm_way_version: 4
          }
        },
        {
          properties: {
            source_url: 'https://www.openstreetmap.org/way/1035590191',
            osm_way_version: 4
          }
        }
      ]
    });
    const result = await importSpecialParks(options);
    expect(result.results).toMatchObject([{ slug, featureCount: 2 }]);
    const first = (await stored())!;
    expect(first).toMatchObject({ name: 'Langinkoski', lipasId: 9002414, removed: false });
    const detail = await getParkBySlug(database, slug);
    expect(detail?.type.slug).toBe('nature-reserve-area');
    expect(detail?.boundaryGeoJson?.features.map(({ geometry }) => geometry.type)).toEqual([
      'Polygon',
      'Polygon'
    ]);

    await updateParkRemoved(database, slug, true);
    await importSpecialParks(options);
    await expect(stored()).resolves.toMatchObject({
      id: first.id,
      removed: true,
      boundaryGeojson: first.boundaryGeojson
    });
    await expect(getParkBySlug(database, slug)).resolves.toBeNull();
  });

  it('imports Uddskatan as a nature reserve linked to the Hanko city park', async () => {
    const { database } = testDatabase;
    const mainParkSlug = 'hangon-kansallinen-kaupunkipuisto';
    const slug = 'uddskatanin-luonnonsuojelualue';
    await importPublishedParkFixtures({
      database,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [
          createLipasPark({
            'lipas-id': 619878,
            name: 'Hangon kansallinen kaupunkipuisto',
            type: { 'type-code': 103 },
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
                          [22.78, 59.77],
                          [23.03, 59.77],
                          [23.03, 59.86],
                          [22.78, 59.86],
                          [22.78, 59.77]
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

    const result = await importSpecialParks({ database, includeSlugs: [slug] });

    expect(result.newParkAreaLinks).toEqual([{ mainParkSlug, areaSlug: slug }]);
    await expect(getParkBySlugIncludingRemoved(database, slug)).resolves.toMatchObject({
      name: 'Uddskatan',
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/uddskatanin-luonnonsuojelualue',
      areaKm2: 0.32,
      type: { slug: 'nature-reserve-area' }
    });
    const mainPark = await findParkForAreaLinks(database, mainParkSlug);
    const [area] = await listPublicParkAreas(database, mainPark!.id);
    expect(area).toMatchObject({ slug, name: 'Uddskatan' });
    expect(area?.boundaryGeoJson.features).toHaveLength(4);
    await expect(getParkBySlug(database, slug)).resolves.toBeNull();
  });

  it('imports a curated city park area under its configured parent', async () => {
    const { database } = testDatabase;
    const parentSlug = 'kotkan-kansallinen-kaupunkipuisto';
    await importParks({
      database,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [
          createLipasPark({
            'lipas-id': 7654321,
            name: 'Kotkan kansallinen kaupunkipuisto',
            type: { 'type-code': parkTypeFixtures.outdoorRecreationArea.typeCode },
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
                          [20, 60],
                          [21, 60],
                          [21, 61],
                          [20, 61],
                          [20, 60]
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
    await updateParkRemoved(database, parentSlug, false);

    const options = { database, includeSlugs: ['sapokka'] };
    const result = await importSpecialParks(options);
    const parent = await database.query.parks.findFirst({ where: eq(parks.slug, parentSlug) });
    const area = await database.query.parks.findFirst({ where: eq(parks.slug, 'sapokka') });

    expect(result.newParkAreaLinks).toContainEqual({
      mainParkSlug: parentSlug,
      areaSlug: 'sapokka'
    });
    await expect(database.select().from(parkAreaLinks)).resolves.toContainEqual({
      mainParkId: parent!.id,
      areaId: area!.id,
      isRestStop: false
    });

    await changeParkAreaLink(database, parentSlug, area!.id, 'unlink');
    await importSpecialParks(options);
    await expect(listParkAreas(database, parent!.id)).resolves.not.toContainEqual(
      expect.objectContaining({ slug: 'sapokka' })
    );
  });

  it('requires an active parent before importing a curated city park area', async () => {
    await expect(
      importSpecialParks({ database: testDatabase.database, includeSlugs: ['sapokka'] })
    ).rejects.toThrow(
      'Active parent area kotkan-kansallinen-kaupunkipuisto must exist before sapokka.'
    );
    await expect(
      testDatabase.database.query.parks.findFirst({ where: eq(parks.slug, 'sapokka') })
    ).resolves.toBeUndefined();
  });

  it('imports the four Kätkävaara parcels as one destination without interior outlines', async () => {
    const { database } = testDatabase;
    const slug = 'katkavaaran-luonnonsuojelualue';
    const groveSlug = 'katkavaaran-lehto';
    const fetchSource = createSpecialParksSource();
    const options = { database, fetchSource, includeSlugs: [slug] };

    const firstImport = await importSpecialParks(options);
    expect(firstImport.results).toMatchObject([{ slug, featureCount: 4 }]);
    const canonical = (await database.query.parks.findFirst({ where: eq(parks.slug, slug) }))!;
    const { id, ...existingFields } = canonical;
    const [grove] = await database
      .insert(parks)
      .values({
        ...existingFields,
        importedSlug: groveSlug,
        lipasId: 9002404,
        name: 'Kätkävaaran lehto',
        slug: groveSlug
      })
      .returning({ id: parks.id });
    const [visit] = await database
      .insert(parkVisits)
      .values({
        parkId: grove!.id,
        visitedOn: '2026-06-01',
        note: 'Retki Kätkävaaraan',
        status: 'published',
        createdAt: canonical.createdAt,
        updatedAt: canonical.updatedAt
      })
      .returning({ id: parkVisits.id });

    const result = await importSpecialParks(options);
    expect(result.retiredParkSlugs).toEqual([groveSlug]);
    expect(result.results).toMatchObject([{ slug, featureCount: 4 }]);
    const reserve = await getParkBySlug(database, slug);
    await expect(
      database.query.parks.findFirst({ where: eq(parks.lipasId, 9002397) })
    ).resolves.toMatchObject({ id });
    expect(reserve).toMatchObject({
      lipasId: 9002397,
      name: 'Kätkävaaran luonnonsuojelualue',
      areaKm2: 0.99
    });
    expect(reserve?.boundingBox).toMatchObject({ minLon: 24.93376404, maxLat: 66.23975232 });
    const polygons = reserve?.boundaryGeoJson?.features.map(({ geometry }) => geometry);
    expect(polygons).toHaveLength(2);
    const joinedOutline = polygons?.find(
      ({ type, coordinates }) =>
        type === 'Polygon' &&
        coordinates[0]?.some(([lon, lat]) => lon === 24.96755867 && lat === 66.2313351)
    );
    expect(joinedOutline).toMatchObject({ type: 'Polygon' });
    const outline = joinedOutline?.type === 'Polygon' ? joinedOutline.coordinates[0] : undefined;
    const notchMouth = [24.96157777, 66.23087353];
    const otherSide = [24.961517, 66.23088102];
    const mouthIndex =
      outline?.findIndex(([lon, lat]) => lon === notchMouth[0] && lat === notchMouth[1]) ?? -1;
    expect(outline?.slice(mouthIndex, mouthIndex + 2)).toEqual([notchMouth, otherSide]);
    expect(polygons?.map(({ coordinates }) => coordinates.length)).toEqual([1, 1]);
    await expect(getParkBySlug(database, groveSlug)).resolves.toBeNull();
    await expect(
      database.query.parks.findFirst({ where: eq(parks.id, grove!.id) })
    ).resolves.toMatchObject({ removed: true, catalogStatus: 'inactive' });
    await expect(
      database.query.parkVisits.findFirst({ where: eq(parkVisits.id, visit!.id) })
    ).resolves.toMatchObject({ parkId: grove!.id, note: 'Retki Kätkävaaraan' });

    await importSpecialParks(options);
    await expect(getParkBySlug(database, groveSlug)).resolves.toBeNull();
  });

  it('rejects a Kätkävaara source response missing the northwest parcel', async () => {
    const { database } = testDatabase;
    const slug = 'katkavaaran-luonnonsuojelualue';
    const source = createSpecialParksSource();
    await expect(
      importSpecialParks({
        database,
        includeSlugs: [slug],
        fetchSource: async (url) => {
          const response = await source(url);
          return { ...response, features: response.features.slice(0, -1) };
        }
      })
    ).rejects.toThrow(/Missing SYKE feature.*YSA207842/);
    await expect(getParkBySlug(database, slug)).resolves.toBeNull();
  });

  it('draws one public Orinoro outline around the gorge and Orkorinne', async () => {
    const slug = 'orinoro';
    const { database } = testDatabase;
    const result = await importSpecialParks({
      database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: [slug]
    });

    expect(result.results).toMatchObject([{ slug, featureCount: 2 }]);
    const park = await getParkBySlug(database, slug);
    expect(park).toMatchObject({
      lipasId: 9002384,
      name: 'Orinoro',
      areaKm2: 0.08,
      establishmentYear: 1986
    });
    expect(park?.boundaryGeoJson?.features).toMatchObject([
      { geometry: { type: 'Polygon', coordinates: [expect.any(Array)] } }
    ]);
    expect(park?.boundingBox).toMatchObject({ minLat: 62.50076215, minLon: 28.00449836 });
  });

  it.each([
    { kind: 'missing a ring', coordinates: [] },
    { kind: 'empty', coordinates: [[]] },
    {
      kind: 'self-intersecting',
      coordinates: [
        [
          [28, 62],
          [29, 63],
          [28, 63],
          [29, 62],
          [28, 62]
        ]
      ]
    }
  ])('preserves the Orinoro boundary when a parcel is $kind', async ({ coordinates }) => {
    const slug = 'orinoro';
    const { database } = testDatabase;
    const fetchSource = createSpecialParksSource();
    const options = { database, fetchSource, includeSlugs: [slug] };
    await importSpecialParks(options);
    const previous = await getParkBySlug(database, slug);

    await expect(
      importSpecialParks({
        ...options,
        fetchSource: async (url) => {
          const response = await fetchSource(url);
          return {
            ...response,
            features: [
              response.features[0],
              {
                ...response.features[1],
                geometry: { type: 'Polygon', coordinates }
              }
            ]
          };
        }
      })
    ).rejects.toThrow('Invalid parcel geometry for Orinoro.');
    await expect(getParkBySlug(database, slug)).resolves.toEqual(previous);
  });

  it('publishes new special trails as standalone destinations', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['torholan-luolan-polku'],
      fetchSource: createSpecialParksSource()
    });
    const trail = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'torholan-luolan-polku')
    });
    expect(trail).toMatchObject({
      removed: false,
      managedByLipasImport: false,
      trailPublicationRole: 'independent'
    });
    await expect(
      getParkBySlug(testDatabase.database, 'torholan-luolan-polku')
    ).resolves.toMatchObject({
      slug: 'torholan-luolan-polku'
    });
  });

  it('imports the Ounasvaara winter walking route as a standalone hiking trail', async () => {
    const { database } = testDatabase;
    const slug = 'ounasvaaran-talvikavelyreitti';
    await importSpecialParks({ database, includeSlugs: [slug] });

    const trail = await getParkBySlug(database, slug);
    expect(trail).toMatchObject({
      address: '96200 Rovaniemi',
      name: 'Ounasvaaran talvikävelyreitti',
      parkUrl:
        'https://www.visitrovaniemi.fi/fi/kayntikohde/ounasvaaran-ymparivuotinen-talvikavelyreitti/',
      type: { slug: 'hiking-trail' }
    });
    expect(trail?.boundaryGeoJson?.features.map(({ geometry }) => geometry.type)).toEqual(
      Array(16).fill('LineString')
    );
    await expect(
      database.query.parks.findFirst({ where: eq(parks.slug, slug) })
    ).resolves.toMatchObject({
      managedByLipasImport: false,
      removed: false,
      trailPublicationRole: 'independent'
    });
  });

  it('imports the Ounasvaara recreation boundary with its three linked Etiäinen routes', async () => {
    const { database } = testDatabase;
    const trails = [
      'ounasvaaran-kesakavelyreitti',
      'ounasvaaran-luontopolku',
      'ounasvaaran-satupolku'
    ];
    const options = { database, includeSlugs: ['ounasvaara', ...trails] };
    await importSpecialParks(options);

    const destination = await getParkBySlug(database, 'ounasvaara');
    expect(destination).toMatchObject({
      address: 'Taunontie 14, 96600 Rovaniemi',
      areaKm2: 23.32,
      type: { slug: 'outdoor-recreation-area' },
      boundaryGeoJson: { features: [{ geometry: { type: 'Polygon' } }] }
    });
    const area = (await database.query.parks.findFirst({ where: eq(parks.slug, 'ounasvaara') }))!;
    const linked = await listPublicAreaTrails(database, area.id);
    expect(linked.map(({ slug }) => slug)).toEqual(trails);
    expect(linked.map(({ boundaryGeoJson }) => boundaryGeoJson.features.length)).toEqual([5, 4, 1]);
    for (const { boundaryGeoJson } of linked) {
      const overlap = measureTrailAreaOverlap(boundaryGeoJson, destination!.boundaryGeoJson!);
      expect(overlap).toMatchObject({ status: 'ok' });
      if (overlap.status === 'ok') expect(overlap.ratio).toBeGreaterThan(0.97);
    }
    for (const slug of trails) await expect(getParkBySlug(database, slug)).resolves.toBeNull();

    const [summer] = await listAreaTrails(database, area.id);
    await setAreaTrailOverride(database, 'ounasvaara', summer!.trailId, 'exclude');
    await importSpecialParks(options);
    expect((await listPublicAreaTrails(database, area.id)).map(({ slug }) => slug)).toEqual(
      trails.slice(1)
    );
  });

  it('requires the parent for a new linked special trail and allows standalone special trails to be linked manually', async () => {
    const { database } = testDatabase;
    await expect(
      importSpecialParks({ database, includeSlugs: ['ounasvaaran-satupolku'] })
    ).rejects.toThrow('Parent area ounasvaara must be imported before ounasvaaran-satupolku');
    await expect(getParkBySlug(database, 'ounasvaaran-satupolku')).resolves.toBeNull();

    const winterSlug = 'ounasvaaran-talvikavelyreitti';
    await importSpecialParks({ database, includeSlugs: ['ounasvaara', winterSlug] });
    const area = (await database.query.parks.findFirst({ where: eq(parks.slug, 'ounasvaara') }))!;
    const winter = (await database.query.parks.findFirst({ where: eq(parks.slug, winterSlug) }))!;
    expect(await listPublicAreaTrails(database, area.id)).toEqual([]);
    await expect(listAreaTrailCandidates(database, 'Ounasvaaran', 10, 0)).resolves.toMatchObject({
      trails: [{ trailId: winter.id, slug: winterSlug }]
    });
    await setAreaTrailOverride(database, 'ounasvaara', winter.id, 'include');
    await expect(listAreaTrails(database, area.id)).resolves.toMatchObject([
      { slug: winterSlug, effective: true }
    ]);
    await expect(listTrailAreas(database, winterSlug)).resolves.toEqual([
      { name: 'Ounasvaara', slug: 'ounasvaara' }
    ]);
    await expect(getParkBySlug(database, winterSlug)).resolves.toBeNull();
  });

  it('reuses the old Torhola trail, moves its visit and links the OSM route under the cave area', async () => {
    const database = testDatabase.database;
    const timestamp = '2026-11-19T10:00:00.000Z';
    await syncParkTypes(database);
    const runId = await createImportRun(database, {
      activeCount: 1,
      importedAt: timestamp,
      responseShapeVersion: 'luontoon-torholan-route-v1',
      sourceUrl: 'https://www.luontoon.fi/'
    });
    const bounds = {
      bboxMinLon: 23.8566,
      bboxMaxLon: 23.8573,
      bboxMinLat: 60.2529,
      bboxMaxLat: 60.2547
    };
    const [legacyTrail] = await database
      .insert(parks)
      .values({
        ...bounds,
        lipasId: 9004406,
        managedByLipasImport: false,
        typeId: 4405,
        slug: 'torholan-luola',
        importedSlug: 'torholan-luola',
        name: 'Torholan luola',
        importedName: 'Torholan luola',
        locationLabel: 'Torholan luola',
        importedLocationLabel: 'Torholan luola',
        markerLon: 23.857,
        markerLat: 60.2538,
        importedMarkerLon: 23.857,
        importedMarkerLat: 60.2538,
        boundaryGeojson: '{"type":"FeatureCollection","features":[]}',
        lastImportRunId: runId,
        catalogStatus: 'active',
        createdAt: timestamp,
        updatedAt: timestamp
      })
      .returning({ id: parks.id });
    const [visit] = await database
      .insert(parkVisits)
      .values({
        parkId: legacyTrail!.id,
        visitedOn: '2026-06-01',
        note: 'Luolakäynti',
        status: 'published',
        createdAt: timestamp,
        updatedAt: timestamp
      })
      .returning({ id: parkVisits.id });

    const options = {
      database,
      includeSlugs: ['torholan-luolan-polku', 'torholan-luola']
    };
    await importSpecialParks(options);
    const trail = await database.query.parks.findFirst({
      where: eq(parks.slug, 'torholan-luolan-polku')
    });
    expect(trail).toMatchObject({ id: legacyTrail!.id, name: 'Torholan luolan polku' });
    await expect(
      setAreaTrailOverride(database, 'torholan-luola', trail!.id, 'include')
    ).rejects.toThrow('Trail has visits');
    await expect(
      reassignParkVisits(database, {
        visitId: visit!.id,
        toSlug: 'torholan-luola'
      })
    ).resolves.toMatchObject({ movedVisitIds: [visit!.id] });
    await setAreaTrailOverride(database, 'torholan-luola', trail!.id, 'include');
    await importSpecialParks(options);

    const area = await getParkBySlug(database, 'torholan-luola');
    expect(area).toMatchObject({
      name: 'Torholan luola',
      type: { slug: 'nature-reserve-area' },
      boundaryGeoJson: { features: [{ geometry: { type: 'Polygon' } }] }
    });
    const areaRecord = await database.query.parks.findFirst({
      where: eq(parks.slug, 'torholan-luola')
    });
    expect(await listPublicAreaTrails(database, areaRecord!.id)).toMatchObject([
      {
        name: 'Torholan luolan polku',
        slug: 'torholan-luolan-polku',
        source: {
          type: 'openstreetmap-curated',
          sourceUrls: [
            'https://www.openstreetmap.org/way/1375865890',
            'https://www.openstreetmap.org/way/41109913'
          ]
        },
        boundaryGeoJson: {
          features: [{ geometry: { type: 'LineString' } }, { geometry: { type: 'LineString' } }]
        }
      }
    ]);
    expect(
      await database.query.parkVisits.findFirst({ where: eq(parkVisits.id, visit!.id) })
    ).toMatchObject({ parkId: areaRecord!.id, note: 'Luolakäynti', status: 'published' });
    await expect(getParkBySlug(database, 'torholan-luolan-polku')).resolves.toBeNull();
  });

  it('imports the open area boundaries by catalog ID on repeat imports', async () => {
    const database = testDatabase.database;
    const destinations = {
      paistjarvi: 9001044,
      'litokairan-soidensuojelualue': 9001045,
      'martimoaavan-soidensuojelualue': 9001046,
      'paukanevan-soidensuojelualue': 9001047,
      'neitvuori-ja-luonterin-luonnonsuojelualue': 9001048,
      koskeljarvi: 9001049,
      kurimonkoski: 9001050,
      peurajarvi: 9001052,
      hepokongas: 9001053,
      auttikongas: 9001054,
      pinkjarvi: 9001055,
      soiperoinen: 9001056,
      iivaara: 9001091,
      'saana-ja-kilpisjarvi': 9002052
    };
    const timestamp = '2026-11-19T10:00:00.000Z';
    await syncParkTypes(database);
    const runId = await createImportRun(database, {
      activeCount: 1,
      importedAt: timestamp,
      responseShapeVersion: 'luontoon-destination-area-v1',
      sourceUrl: 'https://www.luontoon.fi/'
    });
    const legacyBoundary = '{"type":"FeatureCollection","features":[]}';
    const [paistjarvi] = await database
      .insert(parks)
      .values({
        lipasId: 9001044,
        managedByLipasImport: false,
        typeId: 103,
        slug: 'paistjarven-retkeilyalue',
        importedSlug: 'paistjarvi',
        name: 'Paistjärvi',
        importedName: 'Paistjärvi',
        locationLabel: 'Vierailijan sisäänkäynti',
        importedLocationLabel: 'Sonnasentie 948',
        areaKm2: 12.5,
        importedAreaKm2: 12.73,
        markerLat: 61.288408942,
        markerLon: 26.4025897345,
        importedMarkerLat: 61.288408942,
        importedMarkerLon: 26.4025897345,
        bboxMinLat: 61.26,
        bboxMinLon: 26.33,
        bboxMaxLat: 61.32,
        bboxMaxLon: 26.47,
        boundaryGeojson: legacyBoundary,
        lastImportRunId: runId,
        catalogStatus: 'active',
        removed: false,
        createdAt: timestamp,
        updatedAt: timestamp
      })
      .returning({ id: parks.id });
    await database.insert(parkVisits).values({
      parkId: paistjarvi!.id,
      visitedOn: '2026-06-01',
      note: 'Retki Paistjärvelle',
      status: 'published',
      createdAt: timestamp,
      updatedAt: timestamp
    });

    const fetch = vi.fn().mockRejectedValue(new Error('Boundary should load from the repository'));
    vi.stubGlobal('fetch', fetch);
    const options = { database, includeSlugs: Object.keys(destinations), now: () => timestamp };

    for (const attempt of [1, 2]) {
      const result = await importSpecialParks(options);
      expect(result.results, `import ${attempt}`).toHaveLength(14);
      const rows = await database.select().from(parks);
      expect(
        Object.fromEntries(rows.map(({ importedSlug, lipasId }) => [importedSlug, lipasId]))
      ).toEqual(destinations);
      const replacement = rows.find(({ lipasId }) => lipasId === 9001044);
      expect(replacement).toMatchObject({
        id: paistjarvi!.id,
        slug: 'paistjarven-retkeilyalue',
        removed: false,
        locationLabel: 'Vierailijan sisäänkäynti',
        importedAreaKm2: 12.46,
        areaKm2: 12.5,
        markerLat: 61.288408942,
        markerLon: 26.4025897345
      });
      expect(replacement?.boundaryGeojson).not.toEqual(legacyBoundary);
      expect(await database.select().from(parkVisits)).toMatchObject([
        { parkId: paistjarvi!.id, note: 'Retki Paistjärvelle', status: 'published' }
      ]);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('imports the Nurmijärvi areas while leaving a visited trail available for transfer', async () => {
    const { database } = testDatabase;
    const timestamp = '2026-11-19T10:00:00.000Z';
    const trailSlug = 'myllykosken-luontopolku';
    await importParks({
      database,
      sourceUrl: 'https://example.test',
      fetchSource: async () => ({
        items: [
          createLipasTrail({
            'lipas-id': 528637,
            name: 'Myllykosken luontopolku',
            location: {
              geometries: {
                type: 'FeatureCollection',
                features: [
                  {
                    type: 'Feature',
                    geometry: {
                      type: 'LineString',
                      coordinates: [
                        [24.8529299750738, 60.4559385101326],
                        [24.8525356394163, 60.4562644866984]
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
    await updateParkRemoved(database, trailSlug, false);
    const trail = await database.query.parks.findFirst({ where: eq(parks.slug, trailSlug) });
    const [visit] = await database
      .insert(parkVisits)
      .values({
        parkId: trail!.id,
        visitedOn: '2026-06-01',
        status: 'draft',
        createdAt: timestamp,
        updatedAt: timestamp
      })
      .returning({ id: parkVisits.id });

    const options = { database, includeSlugs: ['klaukkalan-isosuo', 'myllykoski'] };
    await importSpecialParks({
      database,
      includeSlugs: ['klaukkalan-isosuo'],
      deferTrailLinks: true
    });
    const imported = await importSpecialParks(options);
    expect(imported.results.map(({ slug }) => slug)).toEqual(['klaukkalan-isosuo', 'myllykoski']);
    expect(imported.publicTrailSlugs).toEqual([]);
    await expect(getParkBySlug(database, trailSlug)).resolves.toMatchObject({ slug: trailSlug });
    expect(await database.select().from(trailAreaLinks)).toEqual([]);
    expect(
      await database.query.parkVisits.findFirst({ where: eq(parkVisits.id, visit!.id) })
    ).toMatchObject({ parkId: trail!.id, status: 'draft' });

    for (const [slug, name, locationLabel, postalCode, postalOffice, areaKm2, parkUrl] of [
      [
        'klaukkalan-isosuo',
        'Klaukkalan Isosuo',
        'Lepsämäntie 12',
        '01800',
        'Klaukkala',
        1.48,
        'https://uuvi.fi/fi/kohde/isosuon-luontopolku/'
      ],
      [
        'myllykoski',
        'Myllykoski',
        'Siippoontie 771',
        '01900',
        'Nurmijärvi',
        0.1,
        'https://uuvi.fi/fi/kohde/myllykoski/'
      ]
    ] as const) {
      await expect(getParkBySlug(database, slug)).resolves.toMatchObject({
        name,
        areaKm2,
        locationLabel,
        postalCode,
        postalOffice,
        parkUrl,
        type: { slug: 'nature-reserve-area' },
        boundaryGeoJson: {
          features: expect.arrayContaining([
            expect.objectContaining({ geometry: expect.objectContaining({ type: 'Polygon' }) })
          ])
        }
      });
    }
    await reassignParkVisits(database, { visitId: visit!.id, toSlug: 'myllykoski' });
    await setAreaTrailOverride(database, 'myllykoski', trail!.id, 'include');
    await importSpecialParks(options);
    const area = await database.query.parks.findFirst({ where: eq(parks.slug, 'myllykoski') });
    expect(await listPublicAreaTrails(database, area!.id)).toMatchObject([{ slug: trailSlug }]);
    expect(
      await database.query.parkVisits.findFirst({ where: eq(parkVisits.id, visit!.id) })
    ).toMatchObject({ parkId: area!.id });
  });

  it('publishes a batch of special areas and links a public standalone trail', async () => {
    await importParks({
      database: testDatabase.database,
      sourceUrl: 'https://example.test',
      fetchSource: async () => ({ items: [createLipasTrail()] })
    });
    const trail = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.lipasId, 440401)
    });
    expect(trail?.trailPublicationRole).toBe('independent');
    await testDatabase.database
      .update(parks)
      .set({ removed: false })
      .where(eq(parks.id, trail!.id));
    const specialOptions = {
      database: testDatabase.database,
      includeSlugs: ['paistjarvi', 'torholan-luola'],
      fetchSource: async () => ({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [24, 60],
                  [26, 60],
                  [26, 62],
                  [24, 62],
                  [24, 60]
                ]
              ]
            }
          }
        ]
      })
    };
    const result = await importSpecialParks(specialOptions);
    expect(result.results.map(({ slug }) => slug).sort()).toEqual(['paistjarvi', 'torholan-luola']);
    expect(result.publicTrailSlugs).toEqual([trail!.slug]);
    const area = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'paistjarvi')
    });
    expect(area).toMatchObject({ removed: false, managedByLipasImport: false });
    await expect(getParkBySlug(testDatabase.database, 'paistjarvi')).resolves.toMatchObject({
      slug: 'paistjarvi'
    });
    await expect(listPublicAreaTrails(testDatabase.database, area!.id)).resolves.toMatchObject([
      { slug: trail!.slug }
    ]);
    expect(await testDatabase.database.select().from(trailAreaLinks)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ trailId: trail!.id, areaId: area!.id, automaticMatch: true })
      ])
    );
    expect(
      await testDatabase.database.query.parks.findFirst({ where: eq(parks.id, trail!.id) })
    ).toMatchObject({ trailPublicationRole: 'area_member', removed: false });

    await updateParkRemoved(testDatabase.database, 'paistjarvi', true);
    await importSpecialParks(specialOptions);
    await expect(getParkBySlug(testDatabase.database, 'paistjarvi')).resolves.toBeNull();
  });

  it('does not partially import a batch when a later special-area source fails', async () => {
    const source = createSpecialParksSource();
    let calls = 0;
    await expect(
      importSpecialParks({
        database: testDatabase.database,
        includeSlugs: ['torholan-luola', 'paistjarvi'],
        fetchSource: async (url) => {
          calls += 1;
          if (calls === 2) throw new Error('source failure');
          return source(url);
        }
      })
    ).rejects.toThrow('source failure');
    expect(await testDatabase.database.select().from(parks)).toHaveLength(0);
  });

  it('imports the two Haltiala nature reserves with their own boundaries', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['haltialanmetsan-luonnonsuojelualue', 'haltialan-aarnialue']
    });

    const forest = await getParkBySlug(testDatabase.database, 'haltialanmetsan-luonnonsuojelualue');
    const oldGrowth = await getParkBySlug(testDatabase.database, 'haltialan-aarnialue');
    expect(forest).toMatchObject({
      name: 'Haltialanmetsän luonnonsuojelualue',
      type: { slug: 'nature-reserve-area' },
      address: 'Pakilantie 124, 00670 Helsinki',
      postalOffice: 'Helsinki',
      areaKm2: 1.36
    });
    expect(oldGrowth).toMatchObject({
      name: 'Haltialan aarnialue',
      type: { slug: 'nature-reserve-area' },
      address: 'Haltialan aarnialue, 00690 Helsinki',
      areaKm2: 0.23
    });
    expect(forest?.boundaryGeoJson?.features.length).toBeGreaterThan(0);
    expect(oldGrowth?.boundaryGeoJson?.features.length).toBeGreaterThan(0);
    expect(forest?.boundaryGeoJson).not.toEqual(oldGrowth?.boundaryGeoJson);
  });

  it('publishes the approved parent-area pilot with its reviewed catalog types and boundaries', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: [
        'sulkaharjun-luonnonsuojelualue',
        'kellankoski',
        'vaakonpuisto',
        'kustavin-vuoret',
        'jyllinkosken-sahkopuisto'
      ],
      fetchSource: createSpecialParksSource()
    });

    const sulkaharjun = await getParkBySlug(
      testDatabase.database,
      'sulkaharjun-luonnonsuojelualue'
    );
    const kellankoski = await getParkBySlug(testDatabase.database, 'kellankoski');
    const vaakonpuisto = await getParkBySlug(testDatabase.database, 'vaakonpuisto');
    const kustavin = await getParkBySlug(testDatabase.database, 'kustavin-vuoret');
    const jyllinkoski = await getParkBySlug(testDatabase.database, 'jyllinkosken-sahkopuisto');

    expect(sulkaharjun).toMatchObject({ type: { slug: 'nature-reserve-area' } });
    expect(sulkaharjun?.boundaryGeoJson?.features).toHaveLength(3);
    expect(kellankoski).toMatchObject({ name: 'Kellankoski', areaKm2: 0.04 });
    expect(vaakonpuisto).toMatchObject({ type: { slug: 'outdoor-recreation-area' } });
    expect(kustavin).toMatchObject({ type: { slug: 'nature-reserve-area' } });
    expect(jyllinkoski).toMatchObject({
      name: 'Jyllinkosken Sähköpuisto',
      type: { slug: 'cultural-history-area' }
    });
  });

  it('imports each planned RKY feature and keeps a manual unlink on reimport', async () => {
    const { database } = testDatabase;
    await importSpecialParkParents();

    const expectedRkyAreas = [
      {
        areaKm2: 0.1494,
        objectId: 233,
        parentSlug: 'heinolan-kansallinen-kaupunkipuisto',
        slug: 'heinolan-kirkonkyla'
      },
      {
        areaKm2: 0.1157,
        objectId: 460,
        parentSlug: 'kokkolan-kansallinen-kaupunkipuisto',
        slug: 'neristan'
      },
      {
        areaKm2: 0.0788,
        objectId: 707,
        parentSlug: 'kotkan-kansallinen-kaupunkipuisto',
        slug: 'varissaari'
      },
      {
        areaKm2: 0.0232,
        objectId: 715,
        parentSlug: 'kotkan-kansallinen-kaupunkipuisto',
        slug: 'kukouri'
      }
    ] as const;
    const configs = expectedRkyAreas.map(({ slug }) =>
      specialParkConfigs.find((config) => config.slug === slug)
    );

    expect(configs.every((config) => config?.sourceUrl.includes('OBJECTID%3D'))).toBe(true);
    for (const [index, { objectId }] of expectedRkyAreas.entries()) {
      expect(configs[index]?.sourceUrl).toContain(encodeURIComponent(`OBJECTID=${objectId}`));
    }

    const options = {
      database,
      includeSlugs: expectedRkyAreas.map(({ slug }) => slug),
      fetchSource: createSpecialParksSource()
    };
    await importSpecialParks(options);

    for (const { areaKm2, parentSlug, slug } of expectedRkyAreas) {
      const parent = await database.query.parks.findFirst({ where: eq(parks.slug, parentSlug) });
      const area = await database.query.parks.findFirst({ where: eq(parks.slug, slug) });
      expect(parent).not.toBeNull();
      expect(area).toMatchObject({ areaKm2, slug });
      expect(await database.select().from(parkAreaLinks)).toContainEqual({
        areaId: area!.id,
        mainParkId: parent!.id,
        isRestStop: false
      });
    }

    const neristan = await database.query.parks.findFirst({ where: eq(parks.slug, 'neristan') });
    await changeParkAreaLink(
      database,
      'kokkolan-kansallinen-kaupunkipuisto',
      neristan!.id,
      'unlink'
    );
    await importSpecialParks(options);
    expect(
      await database.select().from(parkAreaLinks).where(eq(parkAreaLinks.areaId, neristan!.id))
    ).toEqual([]);
  });

  it('publishes the full Vanha Porvoo boundary as a linked area alongside Linnamäki', async () => {
    const { database } = testDatabase;
    await importSpecialParkParents();
    await importSpecialParks({
      database,
      includeSlugs: ['porvoon-linnamaki', 'vanha-porvoo']
    });

    const parent = await findParkForAreaLinks(database, 'porvoon-kansallinen-kaupunkipuisto');
    const areas = await listPublicParkAreas(database, parent!.id);
    const oldTown = areas.find(({ slug }) => slug === 'vanha-porvoo');
    expect(oldTown).toMatchObject({ name: 'Vanha Porvoo' });
    expect(oldTown?.boundaryGeoJson.features.map(({ geometry }) => geometry)).toEqual(
      vanhaPorvoo.features[0]!.geometry.coordinates.map((coordinates) => ({
        type: 'Polygon',
        coordinates
      }))
    );
    expect(areas).toContainEqual(
      expect.objectContaining({ slug: 'porvoon-linnamaki', name: 'Linnamäki' })
    );
    await expect(getParkBySlug(database, 'vanha-porvoo')).resolves.toBeNull();
  });

  it('publishes both parts of Kirjakkalan ruukki through Teijon kansallispuisto', async () => {
    const { database } = testDatabase;
    const areaSlug = 'kirjakkalan-ruukkialue';
    await importPublishedParkFixtures({
      database,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [createLipasPark({ 'lipas-id': 606179, name: 'Teijon kansallispuisto' })]
      })
    });
    await importSpecialParks({ database, includeSlugs: [areaSlug] });

    const parent = await findParkForAreaLinks(database, 'teijon-kansallispuisto');
    const areas = await listPublicParkAreas(database, parent!.id);
    const area = areas.find(({ slug }) => slug === areaSlug);
    expect(area).toMatchObject({ name: 'Kirjakkalan ruukki' });
    expect(area?.boundaryGeoJson.features.map(({ geometry }) => geometry.type)).toEqual([
      'Polygon',
      'Polygon'
    ]);
    await expect(getParkBySlug(database, areaSlug)).resolves.toBeNull();
    await expect(getParkBySlugIncludingRemoved(database, areaSlug)).resolves.toMatchObject({
      areaKm2: 0.02,
      type: { slug: 'cultural-history-area' }
    });
  });

  it('publishes the northern Liesjärvi places with their requested classifications', async () => {
    const { database } = testDatabase;
    const parentSlug = 'liesjarven-kansallispuisto';
    const places = [
      ['peukalolamminkangas', 'Peukalolammikangas', true],
      ['peukaloinen', 'Peukaloinen', true],
      ['peukalolammi', 'Peukalolammi', false],
      ['kaksvetinen', 'Kaksvetinen', false],
      ['sikomaki', 'Sikomäki', true],
      ['pikku-katavalammi', 'Pikku-Katavalammi', false]
    ] as const;
    await importPublishedParkFixtures({
      database,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [createLipasPark({ 'lipas-id': 514901, name: 'Liesjärven kansallispuisto' })]
      })
    });
    await importSpecialParks({ database, includeSlugs: places.map(([slug]) => slug) });

    const parent = await findParkForAreaLinks(database, parentSlug);
    const areas = await listPublicParkAreas(database, parent!.id);
    for (const [slug, name, isRestStop] of places) {
      expect(areas.filter((area) => area.slug === slug)).toEqual([
        expect.objectContaining({ name, isRestStop })
      ]);
      await expect(getParkBySlug(database, slug)).resolves.toBeNull();
    }
  });

  it('publishes the Sipoonkorpi parking areas as three linked rest stops', async () => {
    const { database } = testDatabase;
    const parentSlug = 'sipoonkorven-kansallispuisto';
    const stops = [
      ['kalkkiuunintie', 'Kalkkiuunintie', 'Kalkkiuunintie 8, 01200 Vantaa', 2],
      ['tasakallio', 'Tasakallio', 'Tasakalliontie 1, 01200 Vantaa', 2],
      ['kallangen', 'Källängen', 'Länsitie 152, 04130 Sipoo', 1]
    ] as const;
    await importPublishedParkFixtures({
      database,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [createLipasPark({ 'lipas-id': 606250, name: 'Sipoonkorven kansallispuisto' })]
      })
    });
    await importSpecialParks({ database, includeSlugs: stops.map(([slug]) => slug) });

    const parent = await findParkForAreaLinks(database, parentSlug);
    const areas = await listPublicParkAreas(database, parent!.id);
    expect(areas).toHaveLength(stops.length);
    for (const [slug, name, address, polygonCount] of stops) {
      const area = areas.find((entry) => entry.slug === slug);
      expect(area).toMatchObject({ name, address, isRestStop: true });
      expect(area?.boundaryGeoJson.features).toHaveLength(polygonCount);
      await expect(getParkBySlug(database, slug)).resolves.toBeNull();
    }
  });

  it('links full national park visitor areas to their curated parents on import and rerun', async () => {
    const { database } = testDatabase;
    await importSpecialParkParents(true);
    const expectedAreas = [
      ['jussaro', 'Jussarö', 'tammisaaren-saariston-kansallispuisto'],
      ['tervajarvi', 'Tervajärvi', 'repoveden-kansallispuisto'],
      ['stortrask-jarvi', 'Storträsk', 'sipoonkorven-kansallispuisto'],
      ['ukko-koli', 'Ukko-Koli', 'kolin-kansallispuisto'],
      ['korvenportti', 'Korvenportti', 'sipoonkorven-kansallispuisto'],
      ['knutersin-portti', 'Knutersin portti', 'sipoonkorven-kansallispuisto']
    ] as const;
    const includeSlugs = expectedAreas.map(([slug]) => slug);

    await importSpecialParks({ database, includeSlugs });
    await importSpecialParks({ database, includeSlugs });

    for (const [slug, name, parentSlug] of expectedAreas) {
      const parent = await findParkForAreaLinks(database, parentSlug);
      const areas = await listPublicParkAreas(database, parent!.id);
      expect(areas.filter((area) => area.slug === slug)).toEqual([
        expect.objectContaining({ name })
      ]);
      await expect(getParkBySlug(database, slug)).resolves.toBeNull();
    }
    const island = await getParkBySlugIncludingRemoved(database, 'jussaro');
    expect(island?.boundaryGeoJson?.features.map(({ geometry }) => geometry)).toEqual(
      jussaro.features[0]!.geometry.coordinates.map((coordinates) => ({
        type: 'Polygon',
        coordinates
      }))
    );
    const summit = await getParkBySlugIncludingRemoved(database, 'ukko-koli');
    expect(summit?.areaKm2).toBe(0.004);
  });

  it('publishes the follow-up visitor areas under their selected parks on import and rerun', async () => {
    const { database } = testDatabase;
    await importSpecialParkParents(true);
    const expectedAreas = [
      ['mustaviiri', 'Mustaviiri', 'itaisen-suomenlahden-kansallispuisto'],
      ['ukonvuori', 'Ukonvuori', 'koloveden-kansallispuisto'],
      ['kelvenne', 'Kelvenne', 'paijanteen-kansallispuisto'],
      ['algo', 'Älgö', 'tammisaaren-saariston-kansallispuisto'],
      ['heretty', 'Heretty', 'isojarven-kansallispuisto'],
      ['kuhankuono', 'Kuhankuono', 'kurjenrahkan-kansallispuisto'],
      ['joutsniemi', 'Joutsniemi', 'leivonmaen-kansallispuisto'],
      ['kiutakongas', 'Kiutaköngäs', 'oulangan-kansallispuisto'],
      ['petraniemi', 'Petraniemi', 'petkeljarven-kansallispuisto'],
      ['isosuo', 'Isosuo', 'puurijarven-ja-isosuon-kansallispuisto'],
      ['mastomaki', 'Mastomäki', 'pyha-hakin-kansallispuisto'],
      ['olhavanvuori', 'Olhavanvuori', 'repoveden-kansallispuisto'],
      ['pookivaara', 'Pookivaara', 'rokuan-kansallispuisto'],
      ['koirasalmi', 'Koirasalmi', 'salamajarven-kansallispuisto'],
      ['kiljamo', 'Kiljamo', 'torronsuon-kansallispuisto'],
      ['rytivaara', 'Rytivaara', 'syotteen-kansallispuisto'],
      ['iso-huituri', 'Iso-Huituri', 'perameren-kansallispuisto'],
      ['vaha-huituri', 'Vähä-Huituri', 'perameren-kansallispuisto']
    ] as const;
    const includeSlugs = expectedAreas.map(([slug]) => slug);

    await importSpecialParks({ database, includeSlugs });
    const firstLinks = await database.select().from(parkAreaLinks);
    expect(firstLinks).toHaveLength(expectedAreas.length);

    await importSpecialParks({ database, includeSlugs });
    expect(await database.select().from(parkAreaLinks)).toEqual(firstLinks);

    for (const [slug, name, parentSlug] of expectedAreas) {
      const parent = await findParkForAreaLinks(database, parentSlug);
      const areas = await listPublicParkAreas(database, parent!.id);
      expect(areas.filter((area) => area.slug === slug)).toEqual([
        expect.objectContaining({ name })
      ]);
      await expect(getParkBySlug(database, slug)).resolves.toBeNull();
    }
    await expect(getParkBySlugIncludingRemoved(database, 'algo')).resolves.toMatchObject({
      areaKm2: 7.3962,
      displayTypeName: 'Saari'
    });
    for (const slug of ['ukonvuori', 'heretty', 'kuhankuono', 'rytivaara']) {
      await expect(getParkBySlugIncludingRemoved(database, slug)).resolves.toMatchObject({
        type: { slug: 'cultural-history-area' }
      });
    }
  });

  it('publishes the five new Helvetinjärvi visitor areas through the national park', async () => {
    const { database } = testDatabase;
    const parentSlug = 'helvetinjarven-kansallispuisto';
    const expectedAreas = [
      ['haukanhieta', 'Haukanhieta'],
      ['heinalahti', 'Heinälahti'],
      ['loyttyjarvi', 'Löyttyjärvi'],
      ['iso-poikainlammi', 'Iso-Poikainlammi'],
      ['luomalahti', 'Luomalahti']
    ] as const;
    await importPublishedParkFixtures({
      database,
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [createLipasPark({ 'lipas-id': 606253, name: 'Helvetinjärven kansallispuisto' })]
      })
    });
    await importSpecialParks({
      database,
      includeSlugs: expectedAreas.map(([slug]) => slug)
    });

    const parent = await findParkForAreaLinks(database, parentSlug);
    const areas = await listPublicParkAreas(database, parent!.id);
    for (const [slug, name] of expectedAreas) {
      expect(areas.find((area) => area.slug === slug)).toMatchObject({
        name,
        boundaryGeoJson: {
          features: [
            expect.objectContaining({ geometry: expect.objectContaining({ type: 'Polygon' }) })
          ]
        }
      });
      await expect(getParkBySlug(database, slug)).resolves.toBeNull();
    }
  });

  it('seeds visitor guidance on import and preserves existing guidance on reimport', async () => {
    const { database } = testDatabase;
    await importSpecialParkParents(true);
    const includeSlugs = ['ravadaskongas'];

    await importSpecialParks({ database, includeSlugs });
    const imported = await getParkBySlugIncludingRemoved(database, 'ravadaskongas');
    expect(imported?.description).toContain('vain merkityillä reiteillä');

    const editedDescription = 'Tarkista reitin kunto ennen lähtöä.';
    await database
      .update(parks)
      .set({ description: editedDescription })
      .where(eq(parks.slug, 'ravadaskongas'));
    await importSpecialParks({ database, includeSlugs });

    await expect(getParkBySlugIncludingRemoved(database, 'ravadaskongas')).resolves.toMatchObject({
      description: editedDescription
    });
  });

  it('writes metadata and curated memberships for the full special-park catalog', async () => {
    await importSpecialParkParents(true);
    const result = await importSpecialParkCatalog({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      now: () => '2026-05-27T08:00:00.000Z'
    });

    expect(result.results.map(({ slug }) => slug).sort()).toEqual(specialParkSlugs);
    const urbanParkAreas = specialParkConfigs.filter(
      ({ syntheticLipasId }) => syntheticLipasId >= 9_002_524 && syntheticLipasId <= 9_002_547
    );
    expect(urbanParkAreas).toHaveLength(24);
    const storedParks = await testDatabase.database.select().from(parks);
    const storedLinks = await testDatabase.database.select().from(parkAreaLinks);
    const parkByLipasId = new Map(storedParks.map((park) => [park.lipasId, park]));
    const parkBySlug = new Map(storedParks.map((park) => [park.slug, park]));
    for (const { initialParentSlug, slug, syntheticLipasId } of urbanParkAreas) {
      const area = parkByLipasId.get(syntheticLipasId);
      const parent = initialParentSlug ? parkBySlug.get(initialParentSlug) : undefined;
      expect(area).toMatchObject({ slug, catalogStatus: 'active', removed: false });
      expect(parent).toBeDefined();
      expect(storedLinks).toContainEqual({
        areaId: area!.id,
        mainParkId: parent!.id,
        isRestStop: false
      });
    }
    const readImportedPark = (slug: string) =>
      getParkBySlugIncludingRemoved(testDatabase.database, slug);
    const parentAreas = storedParks.filter(
      ({ lipasId }) => lipasId >= 9_002_100 && lipasId <= 9_002_221
    );
    expect(parentAreas).toHaveLength(122);
    const ohtakari = await readImportedPark('ohtakari');
    expect(ohtakari).toMatchObject({
      name: 'Ohtakari',
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1655',
      type: { slug: 'cultural-history-area' }
    });
    expect(ohtakari?.boundaryGeoJson?.features).toMatchObject([
      {
        geometry: {
          type: 'Polygon',
          coordinates: [expect.arrayContaining([[23.41306404, 64.08946344]])]
        }
      }
    ]);
    const approvedParentAreas = storedParks.filter(
      ({ lipasId }) => lipasId >= 9_002_300 && lipasId <= 9_002_413
    );
    const types = await testDatabase.database.select().from(parkTypes);
    const typeById = new Map(types.map(({ id, slug }) => [id, slug]));
    expect(approvedParentAreas).toHaveLength(113);
    expect(
      approvedParentAreas.filter(({ typeId }) => typeById.get(typeId) === 'nature-reserve-area')
    ).toHaveLength(107);
    expect(
      approvedParentAreas.filter(({ typeId }) => typeById.get(typeId) === 'outdoor-recreation-area')
    ).toHaveLength(5);
    expect(
      approvedParentAreas.filter(({ typeId }) => typeById.get(typeId) === 'cultural-history-area')
    ).toHaveLength(1);
    expect(
      storedParks.filter(
        ({ lipasId, displayTypeName }) =>
          lipasId >= 9_002_300 && lipasId <= 9_002_413 && displayTypeName !== null
      )
    ).toHaveLength(32);
    expect(approvedParentAreas.find(({ slug }) => slug === 'tervajarven-rotko')).toMatchObject({
      displayTypeName: 'Rotkolaakso'
    });
    expect(specialParkConfigs.map(({ displayTypeName }) => displayTypeName)).not.toContain(
      'Natura 2000 -alue'
    );

    for (const [slug, name, type] of [
      ['alanne', 'Älänne', 'outdoor-recreation-area'],
      ['hameenkangas', 'Hämeenkangas', 'outdoor-recreation-area'],
      ['kokemaenjoen-suisto', 'Kokemäenjoen suisto', 'nature-reserve-area'],
      ['harakka', 'Harakka', 'outdoor-recreation-area'],
      ['kaunissaari-helsinki', 'Kaunissaari (Helsinki)', 'outdoor-recreation-area'],
      ['mustasaari-helsinki', 'Mustasaari (Helsinki)', 'outdoor-recreation-area'],
      ['vartiosaari', 'Vartiosaari', 'outdoor-recreation-area'],
      ['arboretum-mustila', 'Arboretum Mustila', 'nature-reserve-area'],
      ['niskalan-arboretum', 'Niskalan arboretum', 'nature-reserve-area'],
      ['kapeenniemen-ulkoilualue', 'Kapeenniemen virkistysalue', 'outdoor-recreation-area'],
      ['hanikan-ulkoilupuisto', 'Hanikan ulkoilupuisto', 'outdoor-recreation-area'],
      ['pesakallion-luonnonsuojelualue', 'Pesäkallion luonnonsuojelualue', 'nature-reserve-area'],
      ['bergoramson-luonnonsuojelualue', 'Bergö–Ramsön luonnonsuojelualue', 'nature-reserve-area'],
      ['bovalliuksen-luonnonsuojelualue', 'Bovalliuksen luonnonsuojelualue', 'nature-reserve-area'],
      ['elovaaran-luonnonsuojelualue', 'Elovaaran luonnonsuojelualue', 'nature-reserve-area'],
      ['erapyha', 'Eräpyhä', 'nature-reserve-area'],
      ['espoonlahden-luonnonsuojelualue', 'Espoonlahden luonnonsuojelualue', 'nature-reserve-area'],
      ['haapasaaren-luonnonsuojelualue', 'Haapasaaren luonnonsuojelualue', 'nature-reserve-area'],
      ['hakavuori', 'Hakavuori', 'nature-reserve-area'],
      ['halmejoen-lehto', 'Halmejoen lehto', 'nature-reserve-area'],
      ['hanhilammen-luonnonsuojelualue', 'Hanhilammen luonnonsuojelualue', 'nature-reserve-area'],
      [
        'haukkavuoren-luonnonsuojelualue-kerava',
        'Haukkavuoren luonnonsuojelualue (Kerava)',
        'nature-reserve-area'
      ],
      [
        'heina-suvannon-luonnonsuojelualue',
        'Heinä-Suvannon luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['helvetinkallio', 'Helvetinkallio', 'nature-reserve-area'],
      ['hyypparan-luonnonsuojelualue', 'Hyyppärän luonnonsuojelualue', 'nature-reserve-area'],
      [
        'hogholmenhenriksbergin-luonnonsuojelualue',
        'Högholmen–Henriksbergin luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'hoytiaisen-kanavan-suiston-luonnonsuojelualue',
        'Höytiäisen kanavan suiston luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['joensuonkankaan-suojelualue', 'Joensuonkankaan suojelualue', 'nature-reserve-area'],
      ['juupajoen-rotkon-luonnonsuojelualue', 'Juupajoen rotko', 'nature-reserve-area'],
      [
        'kaarinan-perintometsan-luonnonsuojelualue',
        'Kaarinan perintömetsän luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'kempeleenlahden-luonnonsuojelualue',
        'Kempeleenlahden luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['kilpisuon-luonnonsuojelualueet', 'Kilpisuon luonnonsuojelualueet', 'nature-reserve-area'],
      ['kintteron-luonnonsuojelualue', 'Kintterön luonnonsuojelualue', 'nature-reserve-area'],
      ['kirjovaaran-suojelualue', 'Kirjovaaran suojelualue', 'nature-reserve-area'],
      [
        'kolvananuuron-luonnonsuojelualue',
        'Kolvananuuron luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['korkeakoski-maaninka', 'Korkeakoski (Maaninka)', 'nature-reserve-area'],
      ['kulhanvuoren-suojelualue', 'Kulhanvuoren suojelualue', 'nature-reserve-area'],
      [
        'laajalahden-luonnonsuojelualue-kokkola',
        'Laajalahden luonnonsuojelualue (Kokkola)',
        'nature-reserve-area'
      ],
      ['lankosken-lehto', 'Lankosken lehto', 'nature-reserve-area'],
      ['linnaharjun-metso', 'Linnaharjun Metso', 'nature-reserve-area'],
      ['lintuharjun-luonnonsuojelualue', 'Lintuharjun luonnonsuojelualue', 'nature-reserve-area'],
      ['lahemaen-metsa', 'Lähemäen metsä', 'nature-reserve-area'],
      ['mettivuoren-luonnonsuojelualue', 'Mettivuoren luonnonsuojelualue', 'nature-reserve-area'],
      ['munkviken', 'Munkviken', 'outdoor-recreation-area'],
      ['myllymaen-alue', 'Myllymäen alue', 'nature-reserve-area'],
      ['mantanvuoren-luonnonsuojelualue', 'Mäntänvuoren luonnonsuojelualue', 'nature-reserve-area'],
      ['niinimaen-suojelualue', 'Niinimäen suojelualue', 'nature-reserve-area'],
      ['pappilanniemi', 'Pappilanniemi', 'nature-reserve-area'],
      [
        'polvelan-koppelon-luonnonsuojelualue',
        'Polvelan Koppelon luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['pomponrahkan-luonnonsuojelualue', 'Pomponrahkan luonnonsuojelualue', 'nature-reserve-area'],
      [
        'pyhajarvenkotasen-luonnonsuojelualue',
        'Pyhäjärven–Kotasen luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'pyynikinharjun-luonnonsuojelualue',
        'Pyynikinharjun luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'paretkivennevan-teerinevan-pohjoisnevan-soidensuojelualue',
        'Päretkivennevan-Teerinevan-Pohjoisnevan soidensuojelualue',
        'nature-reserve-area'
      ],
      [
        'raahen-saariston-luonnonsuojelualue',
        'Raahen saariston luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['rapolan-linnavuori', 'Rapolan linnavuori', 'nature-reserve-area'],
      ['rastunsuon-lintujarven-luonnonsuojelualue', 'Rastunsuon lintujärvi', 'nature-reserve-area'],
      ['ritamaen-luonnonsuojelualue', 'Ritamäen luonnonsuojelualue', 'nature-reserve-area'],
      ['ryokonkankaan-suojelualue', 'Ryökönkankaan suojelualue', 'nature-reserve-area'],
      ['sallaajarven-aarnialue', 'Sallaajärven aarnialue', 'nature-reserve-area'],
      [
        'sammalsillansuon-luonnonsuojelualue',
        'Sammalsillansuon luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['siikavaaran-luonnonsuojelualue', 'Siikavaaran luonnonsuojelualue', 'nature-reserve-area'],
      [
        'tourujoen-laakson-luonnonsuojelualue',
        'Tourujoen laakson luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'tremanskarrin-luonnonsuojelualue',
        'Tremanskärrin luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'tuusulanjarven-luonnonsuojelualue',
        'Tuusulanjärven luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'tvarminnen-tutkimusaseman-luonnonsuojelualue',
        'Tvärminnen tutkimusaseman luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['ulkuvaaran-luonnonsuojelualue', 'Ulkuvaaran luonnonsuojelualue', 'nature-reserve-area'],
      [
        'urpolajokilaakson-luonnonsuojelualue',
        'Urpolajokilaakson luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['vallonjarven-luonnonsuojelualue', 'Vallonjärven luonnonsuojelualue', 'nature-reserve-area'],
      [
        'vehmaanniemen-luonnonsuojelualue',
        'Vehmaanniemen luonnonsuojelualue',
        'nature-reserve-area'
      ],
      [
        'vehoniemenharjun-luonnonsuojelualue',
        'Vehoniemenharjun luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['vilkaharjun-luonnonsuojelualue', 'Vilkaharjun luonnonsuojelualue', 'nature-reserve-area'],
      [
        'villilansaaren-luonnonsuojelualue',
        'Villilänsaaren luonnonsuojelualue',
        'nature-reserve-area'
      ],
      ['viuhan-luonnonsuojelualue', 'Viuhan luonnonsuojelualue', 'nature-reserve-area']
    ] as const) {
      const area = await readImportedPark(slug);
      expect(area).toMatchObject({ name, type: { slug: type } });
      expect(area?.boundaryGeoJson?.features.length).toBeGreaterThan(0);
    }

    const arktinenPuutarha = await readImportedPark('arktinen-puutarha');
    expect(arktinenPuutarha).toMatchObject({
      address: 'Pohjoisranta 4, 96200 Rovaniemi',
      areaKm2: 0.0553,
      name: 'Arktinen puutarha',
      parkUrl: 'https://www.visitrovaniemi.fi/fi/kayntikohde/arktinen-puutarha/',
      type: { slug: 'outdoor-recreation-area' },
      boundingBox: {
        minLat: 66.5080279,
        maxLat: 66.5112179,
        minLon: 25.7217337,
        maxLon: 25.7321766
      },
      boundaryGeoJson: { features: [{ geometry: { type: 'Polygon' } }] }
    });

    const norvajarviCemetery = await readImportedPark('saksalaisten-sotilaiden-hautausmaa');
    expect(norvajarviCemetery).toMatchObject({
      address: 'Lentosatamantie 60, 96900 Rovaniemi',
      name: 'Saksalaisten sotilaiden hautausmaa',
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=5176',
      type: { slug: 'cultural-history-area' },
      boundingBox: {
        minLat: 66.62697917,
        maxLat: 66.62853236,
        minLon: 25.7835321,
        maxLon: 25.78700624
      },
      boundaryGeoJson: { features: [{ geometry: { type: 'Polygon' } }] }
    });

    const merenkurkku = await readImportedPark('merenkurkun-maailmanperintoalue');
    expect(merenkurkku).toMatchObject({
      displayTypeName: 'Maailmanperintökohde',
      lipasId: 9000898,
      name: 'Merenkurkun maailmanperintöalue',
      type: { slug: 'nature-reserve-area' }
    });
    const rawMerenkurkku = parkBySlug.get('merenkurkun-maailmanperintoalue');
    expect(rawMerenkurkku).toMatchObject({
      managedByLipasImport: false,
      postalCode: '65800',
      postalOffice: 'Raippaluoto'
    });

    const sammallahdenmaki = await readImportedPark('sammallahdenmaki');
    expect(sammallahdenmaki).toMatchObject({
      address: 'Sammallahdentie, 27230 Rauma',
      displayTypeName: 'Maailmanperintökohde',
      lipasId: 9000899,
      locationLabel: 'Sammallahdentie',
      name: 'Sammallahdenmäki',
      postalCode: '27230',
      postalOffice: 'Rauma',
      type: { slug: 'cultural-history-area' }
    });

    const suomenlinna = await readImportedPark('suomenlinna');
    expect(suomenlinna).toMatchObject({
      address: 'Suomenlinna, 00190 Helsinki',
      displayTypeName: 'Maailmanperintökohde',
      lipasId: 9000900,
      locationLabel: 'Suomenlinna',
      name: 'Suomenlinna',
      postalCode: '00190',
      postalOffice: 'Helsinki',
      type: { slug: 'cultural-history-area' }
    });

    const vanhaRauma = await readImportedPark('vanha-rauma');
    expect(vanhaRauma).toMatchObject({
      address: 'Vanha Rauma, 26100 Rauma',
      displayTypeName: 'Maailmanperintökohde',
      lipasId: 9000901,
      locationLabel: 'Vanha Rauma',
      name: 'Vanha Rauma',
      postalCode: '26100',
      postalOffice: 'Rauma',
      type: { slug: 'cultural-history-area' }
    });

    const kevo = await readImportedPark('kevon-luonnonpuisto');
    expect(kevo).toMatchObject({
      displayTypeName: 'Luonnonpuisto',
      lipasId: 9000915,
      name: 'Kevon luonnonpuisto',
      type: { slug: 'nature-reserve-area' }
    });
    expect(rawMerenkurkku).toMatchObject({ managedByLipasImport: false });

    const laajalahti = await readImportedPark('laajalahden-luonnonsuojelualue');
    expect(laajalahti).toMatchObject({
      lipasId: 9000824,
      name: 'Laajalahden luonnonsuojelualue',
      type: { slug: 'nature-reserve-area' }
    });

    const liminganlahti = await readImportedPark('liminganlahti');
    expect(liminganlahti).toMatchObject({
      displayTypeName: 'Lintuvesi',
      lipasId: 900070433,
      name: 'Liminganlahti',
      type: { slug: 'nature-reserve-area' }
    });

    const malla = await readImportedPark('mallan-luonnonpuisto');
    expect(malla).toMatchObject({
      displayTypeName: 'Luonnonpuisto',
      lipasId: 900042160,
      name: 'Mallan luonnonpuisto',
      type: { slug: 'nature-reserve-area' }
    });

    const siikalahti = await readImportedPark('siikalahden-luonnonsuojelualue');
    expect(siikalahti).toMatchObject({
      lipasId: 9000102829,
      name: 'Siikalahden luonnonsuojelualue',
      type: { slug: 'nature-reserve-area' }
    });

    const napapiiri = await readImportedPark('napapiirin-retkeilyalue');
    expect(napapiiri).toMatchObject({
      lipasId: 9000126313,
      name: 'Napapiirin retkeilyalue',
      displayTypeName: 'Valtion retkeilyalue',
      type: { slug: 'hiking-area' }
    });
    const rawNapapiiri = parkBySlug.get('napapiirin-retkeilyalue');
    expect(rawNapapiiri).toMatchObject({
      locationLabel: 'Vaattunkikönkääntie',
      managedByLipasImport: false,
      postalCode: '96930',
      postalOffice: 'Rovaniemi'
    });

    const inari = await readImportedPark('inarin-retkeilyalue');
    expect(inari).toMatchObject({
      lipasId: 606689,
      name: 'Inarin retkeilyalue',
      displayTypeName: 'Valtion retkeilyalue',
      type: { slug: 'hiking-area' }
    });
    const rawInari = parkBySlug.get('inarin-retkeilyalue');
    expect(rawInari).toMatchObject({
      locationLabel: 'Inarintie 46',
      managedByLipasImport: false,
      postalCode: '99870',
      postalOffice: 'Inari'
    });

    const santalahti = await readImportedPark('santalahden-luontopolku');
    expect(santalahti).toMatchObject({
      address: 'Kipparitie 4, 48310 Kotka',
      lipasId: 9004405,
      locationLabel: 'Kipparitie 4',
      parkUrl:
        'https://www.kotka.fi/asuminen-ja-ymparisto/puistot-ja-viheralueet/santalahden-luontopolku/',
      name: 'Santalahden luontopolku',
      postalCode: '48310',
      postalOffice: 'Kotka',
      type: { slug: 'nature-trail' }
    });
    expect(santalahti?.boundaryGeoJson?.features).toHaveLength(30);
    expect(
      santalahti?.boundaryGeoJson?.features.every(
        (feature) => feature.geometry.type === 'LineString'
      )
    ).toBe(true);
    const santalahtiLines = santalahti!.boundaryGeoJson!.features.flatMap(({ geometry }) =>
      geometry.type === 'LineString' ? [geometry.coordinates] : []
    );
    const adjacency = new Map<string, Set<string>>();
    for (const line of santalahtiLines) {
      for (let index = 1; index < line.length; index++) {
        const a = JSON.stringify(line[index - 1]);
        const b = JSON.stringify(line[index]);
        if (!adjacency.has(a)) adjacency.set(a, new Set());
        if (!adjacency.has(b)) adjacency.set(b, new Set());
        adjacency.get(a)!.add(b);
        adjacency.get(b)!.add(a);
      }
    }
    const pending = [[...adjacency.keys()][0]!];
    const reachable = new Set<string>();
    while (pending.length > 0) {
      const node = pending.pop()!;
      if (reachable.has(node)) continue;
      reachable.add(node);
      pending.push(...adjacency.get(node)!);
    }
    expect(reachable.size).toBe(adjacency.size);
    const degrees = [...adjacency.values()].map((neighbours) => neighbours.size);
    expect(Math.min(...degrees)).toBe(2);
    expect(degrees.reduce((sum, degree) => sum + degree, 0) / 2 - reachable.size + 1).toBe(2);
    expect(santalahti?.boundingBox.minLon).toBeCloseTo(26.8493899);
    expect(santalahti?.boundingBox.maxLon).toBeCloseTo(26.8592228);
    expect(santalahti?.boundingBox.minLat).toBeCloseTo(60.4302727);
    expect(santalahti?.boundingBox.maxLat).toBeCloseTo(60.443672);

    const torholan = await readImportedPark('torholan-luola');
    expect(torholan).toMatchObject({
      name: 'Torholan luola',
      lipasId: 9002058,
      type: { slug: 'nature-reserve-area' },
      areaKm2: 0.03,
      boundaryGeoJson: { features: [{ geometry: { type: 'Polygon' } }] }
    });
    expect(await readImportedPark('torholan-luolan-polku')).toMatchObject({
      name: 'Torholan luolan polku',
      lipasId: 9004406,
      type: { slug: 'nature-trail' },
      boundaryGeoJson: {
        features: [{ geometry: { type: 'LineString' } }, { geometry: { type: 'LineString' } }]
      }
    });

    const seili = await readImportedPark('seili');
    expect(seili).toMatchObject({
      lipasId: 9001034,
      name: 'Seili',
      type: { slug: 'cultural-history-area' }
    });

    const vallisaari = await readImportedPark('vallisaari');
    expect(vallisaari).toMatchObject({
      lipasId: 9001035,
      name: 'Vallisaari',
      type: { slug: 'outdoor-recreation-area' }
    });

    const hailuoto = await readImportedPark('hailuoto');
    expect(hailuoto).toMatchObject({
      lipasId: 9001036,
      name: 'Hailuoto',
      type: { slug: 'outdoor-recreation-area' }
    });

    const rokovallio = await readImportedPark('rokokallio');
    expect(rokovallio).toMatchObject({
      address: 'Rokokallio, 03790 Vihti',
      areaKm2: 0.89,
      lipasId: 9001080,
      locationLabel: 'Rokokallio',
      parkUrl: null,
      name: 'Rokokallio',
      postalCode: '03790',
      postalOffice: 'Vihti',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(rokovallio?.boundaryGeoJson?.features).toHaveLength(3);
    expect(
      rokovallio?.boundaryGeoJson?.features.every((feature) => feature.geometry.type === 'Polygon')
    ).toBe(true);

    const dagmarinPuisto = await readImportedPark('dagmarin-puisto');
    expect(dagmarinPuisto).toMatchObject({
      lipasId: 9001028,
      name: 'Dagmarin puisto',
      type: { slug: 'nature-reserve-area' }
    });

    const kuhakoski = await readImportedPark('kuhakoski');
    expect(kuhakoski).toMatchObject({
      address: 'Valkjärventie 604, Nurmijärvi',
      lipasId: 9001076,
      locationLabel: 'Valkjärventie 604',
      parkUrl:
        'https://www.suomenvesiputoukset.fi/vesiputoukset/suomen-vesiputoukset-luettelossa/kuhakoski/',
      name: 'Kuhakoski',
      postalCode: null,
      postalOffice: 'Nurmijärvi',
      type: { slug: 'cultural-history-area' }
    });
    expect(kuhakoski?.boundaryGeoJson?.features).toHaveLength(1);
    expect(kuhakoski?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const paistjarvi = await readImportedPark('paistjarvi');
    expect(paistjarvi).toMatchObject({
      address: 'Sonnasentie 948, 18300 Heinola',
      lipasId: 9001044,
      locationLabel: 'Sonnasentie 948',
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/paistjarvi',
      name: 'Paistjärvi',
      postalCode: '18300',
      postalOffice: 'Heinola',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(paistjarvi?.boundaryGeoJson?.features).toHaveLength(22);
    expect(paistjarvi?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const iivaara = await readImportedPark('iivaara');
    expect(iivaara).toMatchObject({
      address: 'Iivaara, 93700 Kuusamo',
      areaKm2: 25.72,
      locationLabel: 'Iivaara',
      name: 'Iivaara',
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/iivaara',
      postalCode: '93700',
      postalOffice: 'Kuusamo',
      type: { slug: 'nature-reserve-area' }
    });
    expect(iivaara?.boundaryGeoJson?.features.length).toBeGreaterThan(0);

    const saanaJaKilpisjarvi = await readImportedPark('saana-ja-kilpisjarvi');
    expect(saanaJaKilpisjarvi).toMatchObject({
      address: 'Käsivarrentie 14145, 99490 Kilpisjärvi',
      lipasId: 9002052,
      locationLabel: 'Käsivarrentie 14145',
      name: 'Saana ja Kilpisjärvi',
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/saana-ja-kilpisjarvi',
      postalCode: '99490',
      postalOffice: 'Kilpisjärvi',
      type: { slug: 'hiking-area' }
    });
    expect(saanaJaKilpisjarvi?.areaKm2).toBe(36.29);
    expect(saanaJaKilpisjarvi?.markerPoint).toEqual({
      lat: 69.03868956629405,
      lon: 20.84524850154123
    });
    expect(saanaJaKilpisjarvi?.boundaryGeoJson?.features).toHaveLength(1);
    expect(saanaJaKilpisjarvi?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const kalajoenHiekkasarkat = await readImportedPark('kalajoen-hiekkasarkat');
    expect(kalajoenHiekkasarkat).toMatchObject({
      address: 'Kalajoen hiekkasärkät, Kalajoki',
      lipasId: 9002032,
      locationLabel: 'Kalajoen hiekkasärkät',
      parkUrl: null,
      name: 'Kalajoen hiekkasärkät',
      postalCode: null,
      postalOffice: 'Kalajoki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(kalajoenHiekkasarkat?.boundaryGeoJson?.features).toHaveLength(1);
    expect(kalajoenHiekkasarkat?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');
    expect(kalajoenHiekkasarkat?.boundingBox.minLon).toBeCloseTo(23.8043738, 6);
    expect(kalajoenHiekkasarkat?.boundingBox.maxLon).toBeCloseTo(23.8277159, 6);
    expect(kalajoenHiekkasarkat?.boundingBox.minLat).toBeCloseTo(64.2320993, 6);
    expect(kalajoenHiekkasarkat?.boundingBox.maxLat).toBeCloseTo(64.2464813, 6);

    const uutela = await readImportedPark('uutelan-ulkoilualue');
    expect(uutela).toMatchObject({
      address: 'Uutelantie 1, 00990 Helsinki',
      lipasId: 9001070,
      locationLabel: 'Uutelantie 1',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/uutelan-ulkoilualue',
      name: 'Uutelan ulkoilualue',
      postalCode: '00990',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(uutela?.boundaryGeoJson?.features).toHaveLength(1);
    expect(uutela?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const kallahti = await readImportedPark('kallahden-ulkoilualue');
    expect(kallahti).toMatchObject({
      address: 'Rantapaadentie 7, 00980 Helsinki',
      lipasId: 9001071,
      locationLabel: 'Rantapaadentie 7',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/kallahden-ulkoilualue',
      name: 'Kallahden ulkoilualue',
      postalCode: '00980',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(kallahti?.boundaryGeoJson?.features).toHaveLength(1);
    expect(kallahti?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const seurasaari = await readImportedPark('seurasaari');
    expect(seurasaari).toMatchObject({
      address: 'Seurasaarentie 15, 00250 Helsinki',
      lipasId: 9001072,
      locationLabel: 'Seurasaarentie 15',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/seurasaari',
      name: 'Seurasaari',
      postalCode: '00250',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(seurasaari?.boundaryGeoJson?.features).toHaveLength(1);
    expect(seurasaari?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const mustikkamaa = await readImportedPark('mustikkamaa');
    expect(mustikkamaa).toMatchObject({
      address: 'Mustikkamaantie 10, 00570 Helsinki',
      lipasId: 9001073,
      locationLabel: 'Mustikkamaantie 10',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/mustikkamaa',
      name: 'Mustikkamaa',
      postalCode: '00570',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(mustikkamaa?.boundaryGeoJson?.features).toHaveLength(1);
    expect(mustikkamaa?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const tullisaari = await readImportedPark('tullisaaren-kartanopuisto');
    expect(tullisaari).toMatchObject({
      address: 'Henrik Borgströmin polku, Helsinki',
      lipasId: 9001084,
      locationLabel: 'Henrik Borgströmin polku',
      parkUrl: 'https://vihreatsylit.fi/tullisaaren-kartanopuisto/',
      name: 'Tullisaaren kartanopuisto',
      postalCode: null,
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(tullisaari?.areaKm2).toBeCloseTo(0.35, 2);
    expect(tullisaari?.boundaryGeoJson?.features).toHaveLength(7);
    expect(tullisaari?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const vernissa = await readImportedPark('vernissa');
    expect(vernissa).toMatchObject({
      address: 'Tikkurilantie 36, 01300 Vantaa',
      lipasId: 9002053,
      locationLabel: 'Tikkurilantie 36',
      name: 'Vernissa',
      postalCode: '01300',
      postalOffice: 'Vantaa',
      type: { slug: 'cultural-history-area' }
    });
    expect(vernissa?.boundaryGeoJson?.features).toHaveLength(1);
    expect(vernissa?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');
    expect(vernissa?.boundingBox.minLat).toBeLessThan(60.288);
    expect(vernissa?.boundingBox.maxLat).toBeGreaterThan(60.29);
    expect(vernissa?.boundingBox.minLon).toBeLessThan(25.044);
    expect(vernissa?.boundingBox.maxLon).toBeGreaterThan(25.046);
    expect(
      isFullyInsideArea(
        {
          features: [
            {
              geometry: {
                coordinates: [
                  [25.04368011, 60.2897894],
                  [25.0444814, 60.2895044],
                  [25.0450069, 60.289847]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        vernissa!.boundaryGeoJson!
      )
    ).toBe(true);

    const expectedNewManualImports: ExpectedManualImport[] = [
      {
        lipasId: 9002033,
        locationLabel: 'Pihlajamäki',
        name: 'Pihlajamäen hiidenkirnut',
        parkUrl: 'https://vihreatsylit.fi/aarnipata-ja-rauninmalja/',
        postalCode: null,
        postalOffice: 'Helsinki',
        slug: 'pihlajamaen-hiidenkirnut',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002034,
        locationLabel: 'Niinisaarentie',
        name: 'Vuosaarenhuippu',
        parkUrl: 'https://vihreatsylit.fi/vuosaarenhuippu/',
        postalCode: null,
        postalOffice: 'Helsinki',
        slug: 'vuosaarenhuippu',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002035,
        locationLabel: 'Sahaajankatu',
        name: 'Kirsikkapuisto',
        parkUrl: 'https://vihreatsylit.fi/kirsikkapuisto/',
        postalCode: null,
        postalOffice: 'Helsinki',
        slug: 'kirsikkapuisto',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002036,
        locationLabel: 'Tervasaarenkannas',
        name: 'Tervasaari',
        parkUrl: 'https://vihreatsylit.fi/tervasaari/',
        postalCode: null,
        postalOffice: 'Helsinki',
        slug: 'tervasaari',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002037,
        locationLabel: 'Talvipuutarha',
        name: 'Talvipuutarha',
        parkUrl: 'https://vihreatsylit.fi/kaupunginpuutarha/',
        postalCode: '00250',
        postalOffice: 'Helsinki',
        slug: 'talvipuutarha',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002038,
        locationLabel: 'Uutelankanava',
        name: 'Uutelan kanava',
        parkUrl: 'https://vihreatsylit.fi/uutelan-kanava-ja-kauniinilmanpuisto/',
        postalCode: null,
        postalOffice: 'Helsinki',
        slug: 'uutelan-kanava',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002040,
        locationLabel: 'Somerikkotie',
        name: 'Slåttmossen',
        parkUrl: null,
        postalCode: null,
        postalOffice: 'Helsinki',
        slug: 'slattmossen',
        typeSlug: 'nature-reserve-area'
      },
      {
        lipasId: 9002041,
        locationLabel: 'Hopeakaivoksentie 34',
        name: 'Kruunuvuori ja Kruunuvuorenlampi',
        parkUrl:
          'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/kruunuvuori-ja-kruunuvuorenlampi',
        postalCode: '00590',
        postalOffice: 'Helsinki',
        slug: 'kruunuvuoren-lahivirkistysalue',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002042,
        locationLabel: 'Kaivoshuvilankuja 10',
        name: 'Stansvikin lehto- ja kaivosalue',
        parkUrl: null,
        postalCode: '00590',
        postalOffice: 'Helsinki',
        slug: 'stansvikin-lehto-ja-kaivosalue',
        typeSlug: 'nature-reserve-area'
      },
      {
        lipasId: 9002043,
        locationLabel: 'Katariina Saksilaisen katu 11',
        name: 'Pornaistenniemi ja Lammassaari',
        parkUrl:
          'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/pornaistenniemi-ja-lammassaari',
        postalCode: '00560',
        postalOffice: 'Helsinki',
        slug: 'pornaistenniemi-ja-lammassaari',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002044,
        locationLabel: 'Kivinokantie 93',
        name: 'Kivinokan ulkoilualue',
        parkUrl:
          'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/kivinokan-ulkoilualue',
        postalCode: '00810',
        postalOffice: 'Helsinki',
        slug: 'kivinokan-ulkoilualue',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002045,
        locationLabel: 'Metsäläntie 9',
        name: 'Maunulan ulkoilualue',
        parkUrl:
          'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/maunulan-ulkoilualue',
        postalCode: '00620',
        postalOffice: 'Helsinki',
        slug: 'maunulan-ulkoilualue',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002046,
        locationLabel: 'Hakalantie 1',
        name: 'Viikin luontoalue',
        parkUrl:
          'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/viikin-luontoalue',
        postalCode: '00790',
        postalOffice: 'Helsinki',
        slug: 'viikin-luontoalue',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002047,
        locationLabel: 'Viikintie',
        name: 'Hallainvuoren luonnonsuojelualue',
        parkUrl: null,
        postalCode: '00920',
        postalOffice: 'Helsinki',
        slug: 'hallainvuoren-luonnonsuojelualue',
        typeSlug: 'nature-reserve-area'
      },
      {
        lipasId: 9002039,
        locationLabel: 'Hiidenkirnujentie',
        name: 'Askolan hiidenkirnut',
        parkUrl: null,
        postalCode: '07530',
        postalOffice: 'Askola',
        slug: 'askolan-hiidenkirnut',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9002051,
        locationLabel: 'Reimarintie 5',
        name: 'Rosalan Viikinkikeskus',
        parkUrl: 'https://rosala.fi/fi/',
        postalCode: '25950',
        postalOffice: 'Rosala',
        slug: 'rosalan-viikinkikeskus',
        typeSlug: 'cultural-history-area'
      },
      {
        lipasId: 9001085,
        name: 'Helsingin pitäjän kirkonkylä',
        parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1506',
        slug: 'helsingin-pitajan-kirkonkyla',
        typeSlug: 'cultural-history-area'
      },
      {
        lipasId: 9001086,
        name: 'Backaksen kartano',
        parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=4836',
        slug: 'backaksen-kartano',
        typeSlug: 'cultural-history-area'
      },
      {
        lipasId: 9001087,
        name: 'Håkansbölen kartano',
        parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1509',
        slug: 'hakansbolen-kartano',
        typeSlug: 'cultural-history-area'
      }
    ];

    for (const expectedPark of expectedNewManualImports) {
      const park = await readImportedPark(expectedPark.slug);

      expect(park).toMatchObject({
        ...(expectedPark.locationLabel ? { locationLabel: expectedPark.locationLabel } : {}),
        lipasId: expectedPark.lipasId,
        ...(expectedPark.parkUrl !== undefined ? { parkUrl: expectedPark.parkUrl } : {}),
        name: expectedPark.name,
        ...(expectedPark.postalCode !== undefined ? { postalCode: expectedPark.postalCode } : {}),
        ...(expectedPark.postalOffice !== undefined
          ? { postalOffice: expectedPark.postalOffice }
          : {}),
        type: { slug: expectedPark.typeSlug }
      });
      expect(park?.boundaryGeoJson?.features.length).toBeGreaterThan(0);
      if (expectedPark.slug !== 'pornaistenniemi-ja-lammassaari') {
        expect(
          park?.boundaryGeoJson?.features.every((feature) => feature.geometry.type === 'Polygon')
        ).toBe(true);
      }
    }

    const slattmossen = await readImportedPark('slattmossen');
    expect(slattmossen).toMatchObject({
      address: 'Somerikkotie, Helsinki',
      areaKm2: 0.07,
      lipasId: 9002040,
      locationLabel: 'Somerikkotie',
      parkUrl: null,
      name: 'Slåttmossen',
      postalCode: null,
      postalOffice: 'Helsinki',
      type: { slug: 'nature-reserve-area' }
    });
    expect(slattmossen?.boundaryGeoJson?.features).toHaveLength(1);
    expect(slattmossen?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const kruunuvuori = await readImportedPark('kruunuvuoren-lahivirkistysalue');
    expect(kruunuvuori).toMatchObject({
      address: 'Hopeakaivoksentie 34, 00590 Helsinki',
      lipasId: 9002041,
      locationLabel: 'Hopeakaivoksentie 34',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/kruunuvuori-ja-kruunuvuorenlampi',
      name: 'Kruunuvuori ja Kruunuvuorenlampi',
      postalCode: '00590',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(kruunuvuori?.areaKm2).toBeCloseTo(0.19, 2);
    expect(kruunuvuori?.boundaryGeoJson?.features).toHaveLength(1);
    expect(
      kruunuvuori?.boundaryGeoJson?.features.every((feature) => feature.geometry.type === 'Polygon')
    ).toBe(true);
    const kruunuvuoriFeature = kruunuvuori?.boundaryGeoJson?.features[0];
    if (kruunuvuoriFeature?.geometry.type === 'Polygon') {
      expect(kruunuvuoriFeature.geometry.coordinates).toHaveLength(1);
    }

    const stansviki = await readImportedPark('stansvikin-lehto-ja-kaivosalue');
    expect(stansviki).toMatchObject({
      address: 'Kaivoshuvilankuja 10, 00590 Helsinki',
      lipasId: 9002042,
      locationLabel: 'Kaivoshuvilankuja 10',
      parkUrl: null,
      name: 'Stansvikin lehto- ja kaivosalue',
      postalCode: '00590',
      postalOffice: 'Helsinki',
      type: { slug: 'nature-reserve-area' }
    });
    expect(stansviki?.areaKm2).toBeCloseTo(0.05, 2);
    expect(stansviki?.boundaryGeoJson?.features).toHaveLength(1);
    expect(stansviki?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const pornaistenniemi = await readImportedPark('pornaistenniemi-ja-lammassaari');
    expect(pornaistenniemi).toMatchObject({
      address: 'Katariina Saksilaisen katu 11, 00560 Helsinki',
      lipasId: 9002043,
      locationLabel: 'Katariina Saksilaisen katu 11',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/pornaistenniemi-ja-lammassaari',
      name: 'Pornaistenniemi ja Lammassaari',
      postalCode: '00560',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(pornaistenniemi?.areaKm2).toBeCloseTo(0.25, 2);
    expect(pornaistenniemi?.boundaryGeoJson?.features).toHaveLength(5);
    expect(
      pornaistenniemi?.boundaryGeoJson?.features.filter(
        (feature) => feature.geometry.type === 'Polygon'
      )
    ).toHaveLength(2);
    expect(
      pornaistenniemi?.boundaryGeoJson?.features.filter(
        (feature) => feature.geometry.type === 'LineString'
      )
    ).toHaveLength(3);
    expect(pornaistenniemi?.markerPoint).toMatchObject({
      lat: 60.21340418,
      lon: 24.98656493
    });
    expect(
      pornaistenniemi?.boundaryGeoJson?.features.every(
        (feature) => feature.geometry.type === 'Polygon' || feature.geometry.type === 'LineString'
      )
    ).toBe(true);

    const kivinokka = await readImportedPark('kivinokan-ulkoilualue');
    expect(kivinokka).toMatchObject({
      address: 'Kivinokantie 93, 00810 Helsinki',
      areaKm2: 0.49,
      lipasId: 9002044,
      locationLabel: 'Kivinokantie 93',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/kivinokan-ulkoilualue',
      name: 'Kivinokan ulkoilualue',
      postalCode: '00810',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(kivinokka?.boundaryGeoJson?.features).toHaveLength(17);
    expect(
      kivinokka?.boundaryGeoJson?.features.every((feature) => feature.geometry.type === 'Polygon')
    ).toBe(true);

    const maunula = await readImportedPark('maunulan-ulkoilualue');
    expect(maunula).toMatchObject({
      address: 'Metsäläntie 9, 00620 Helsinki',
      areaKm2: 0.74,
      lipasId: 9002045,
      locationLabel: 'Metsäläntie 9',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/maunulan-ulkoilualue',
      name: 'Maunulan ulkoilualue',
      postalCode: '00620',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(maunula?.boundaryGeoJson?.features).toHaveLength(1);
    expect(maunula?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const viikki = await readImportedPark('viikin-luontoalue');
    expect(viikki).toMatchObject({
      address: 'Hakalantie 1, 00790 Helsinki',
      areaKm2: 0.5,
      lipasId: 9002046,
      locationLabel: 'Hakalantie 1',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/viikin-luontoalue',
      name: 'Viikin luontoalue',
      postalCode: '00790',
      postalOffice: 'Helsinki',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(viikki?.boundaryGeoJson?.features).toHaveLength(1);
    expect(
      viikki?.boundaryGeoJson?.features.every((feature) => feature.geometry.type === 'Polygon')
    ).toBe(true);

    const hallainvuori = await readImportedPark('hallainvuoren-luonnonsuojelualue');
    expect(hallainvuori).toMatchObject({
      address: 'Viikintie, 00920 Helsinki',
      areaKm2: 0.53,
      lipasId: 9002047,
      locationLabel: 'Viikintie',
      parkUrl: null,
      name: 'Hallainvuoren luonnonsuojelualue',
      postalCode: '00920',
      postalOffice: 'Helsinki',
      type: { slug: 'nature-reserve-area' }
    });
    expect(hallainvuori?.boundaryGeoJson?.features).toHaveLength(3);
    expect(
      hallainvuori?.boundaryGeoJson?.features.every(
        (feature) => feature.geometry.type === 'Polygon'
      )
    ).toBe(true);

    const rosala = await readImportedPark('rosalan-viikinkikeskus');
    expect(rosala).toMatchObject({
      address: 'Reimarintie 5, 25950 Rosala',
      lipasId: 9002051,
      locationLabel: 'Reimarintie 5',
      markerPoint: {
        lat: 59.8522174,
        lon: 22.4158092
      },
      parkUrl: 'https://rosala.fi/fi/',
      name: 'Rosalan Viikinkikeskus',
      postalCode: '25950',
      postalOffice: 'Rosala',
      type: { slug: 'cultural-history-area' }
    });
    expect(rosala?.boundaryGeoJson?.features).toHaveLength(1);
    expect(rosala?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');

    const expectedDestinationImports: ExpectedDestinationImport[] = [
      {
        displayTypeName: 'Soidensuojelualue',
        lipasId: 9001045,
        name: 'Litokairan soidensuojelualue',
        slug: 'litokairan-soidensuojelualue',
        typeSlug: 'nature-reserve-area'
      },
      {
        displayTypeName: 'Soidensuojelualue',
        lipasId: 9001046,
        name: 'Martimoaavan soidensuojelualue',
        slug: 'martimoaavan-soidensuojelualue',
        typeSlug: 'nature-reserve-area'
      },
      {
        displayTypeName: 'Soidensuojelualue',
        lipasId: 9001047,
        name: 'Paukanevan soidensuojelualue',
        slug: 'paukanevan-soidensuojelualue',
        typeSlug: 'nature-reserve-area'
      },
      {
        lipasId: 9001048,
        name: 'Neitvuori ja Luonterin luonnonsuojelualue',
        slug: 'neitvuori-ja-luonterin-luonnonsuojelualue',
        typeSlug: 'nature-reserve-area'
      },
      {
        lipasId: 9001049,
        name: 'Koskeljärvi',
        slug: 'koskeljarvi',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9001050,
        name: 'Kurimonkoski',
        slug: 'kurimonkoski',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9001052,
        name: 'Peurajärvi',
        slug: 'peurajarvi',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9001053,
        name: 'Hepoköngäs',
        slug: 'hepokongas',
        typeSlug: 'nature-reserve-area'
      },
      {
        lipasId: 9001054,
        name: 'Auttiköngäs',
        slug: 'auttikongas',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9001055,
        name: 'Pinkjärvi',
        slug: 'pinkjarvi',
        typeSlug: 'outdoor-recreation-area'
      },
      {
        lipasId: 9001056,
        name: 'Soiperoinen',
        slug: 'soiperoinen',
        typeSlug: 'outdoor-recreation-area'
      }
    ] as const;

    for (const expectedPark of expectedDestinationImports) {
      const park = await readImportedPark(expectedPark.slug);

      expect(park).toMatchObject({
        ...(expectedPark.displayTypeName ? { displayTypeName: expectedPark.displayTypeName } : {}),
        lipasId: expectedPark.lipasId,
        parkUrl: `https://www.luontoon.fi/fi/kohteet/${expectedPark.slug}`,
        name: expectedPark.name,
        type: { slug: expectedPark.typeSlug }
      });
      expect(park?.boundaryGeoJson?.features.length).toBeGreaterThan(0);
      expect(
        park?.boundaryGeoJson?.features.every((feature) => feature.geometry.type === 'Polygon')
      ).toBe(true);
    }

    const soidensuojelualueSlugs = [
      'ilmakkiaavan-soidensuojelualue',
      'juortanansalon-lapinsuon-soidensuojelualue-ystavyyden-puisto',
      'siikanevan-soidensuojelualue',
      'viiankiaavan-soidensuojelualue'
    ] as const;

    for (const slug of soidensuojelualueSlugs) {
      const park = await readImportedPark(slug);
      expect(park).toMatchObject({ displayTypeName: 'Soidensuojelualue' });
    }

    const liimanninkoski = await readImportedPark('liimanninkosken-lehtojensuojelualue');
    expect(liimanninkoski).toMatchObject({
      lipasId: 9001027,
      name: 'Liimanninkosken lehtojensuojelualue',
      type: { slug: 'nature-reserve-area' }
    });

    const olvassuo = await readImportedPark('olvassuon-luonnonpuisto');
    expect(olvassuo).toMatchObject({
      displayTypeName: 'Luonnonpuisto',
      lipasId: 9001029,
      name: 'Olvassuon luonnonpuisto',
      type: { slug: 'nature-reserve-area' }
    });

    const korouoma = await readImportedPark('korouoma');
    expect(korouoma).toMatchObject({
      areaKm2: 50.91,
      lipasId: 9001037,
      name: 'Korouoma',
      type: { slug: 'nature-reserve-area' }
    });
    const korouomaPolygons = korouoma?.boundaryGeoJson?.features.map(({ geometry }) => geometry);
    expect(korouomaPolygons).toEqual([
      { type: 'Polygon', coordinates: [expect.any(Array), expect.any(Array), expect.any(Array)] }
    ]);

    const lapakisto = await readImportedPark('lapakisto');
    expect(lapakisto).toMatchObject({
      lipasId: 9001038,
      name: 'Lapakisto',
      type: { slug: 'nature-reserve-area' }
    });

    const sanginjoki = await readImportedPark('sanginjoki');
    expect(sanginjoki).toMatchObject({
      lipasId: 9001041,
      locationLabel: 'Loppula',
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/sanginjoki',
      name: 'Sanginjoki',
      type: { slug: 'nature-reserve-area' }
    });
    if (!sanginjoki) {
      throw new Error('Sanginjoki should have been imported.');
    }
    expect(sanginjoki.boundingBox.minLon).toBeLessThan(25.75);
    expect(sanginjoki.boundingBox.maxLon).toBeGreaterThan(25.9);
    expect(sanginjoki.boundingBox.maxLat).toBeGreaterThan(65.03);

    const koivusuo = await readImportedPark('koivusuon-luonnonpuisto');
    expect(koivusuo).toMatchObject({
      displayTypeName: 'Luonnonpuisto',
      lipasId: 9001040,
      parkUrl: 'https://www.luontoon.fi/fi/reitit/tapion-taival-reitti-ilomantsi-47985',
      name: 'Koivusuon luonnonpuisto',
      type: { slug: 'nature-reserve-area' }
    });

    const harola = await readImportedPark('harola');
    expect(harola).toMatchObject({
      lipasId: 9001030,
      name: 'Harola',
      type: { slug: 'outdoor-recreation-area' }
    });

    const kajaaninLinna = await readImportedPark('kajaanin-linna');
    expect(kajaaninLinna).toMatchObject({
      lipasId: 9001031,
      name: 'Kajaanin linna',
      type: { slug: 'cultural-history-area' }
    });

    const kuusistonLinna = await readImportedPark('kuusiston-linna');
    expect(kuusistonLinna).toMatchObject({
      lipasId: 9001039,
      name: 'Kuusiston linna',
      type: { slug: 'cultural-history-area' }
    });

    const latokartanonkoski = await readImportedPark('latokartanonkoski');
    expect(latokartanonkoski).toMatchObject({
      lipasId: 9001042,
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/latokartanonkoski',
      name: 'Latokartanonkoski',
      type: { slug: 'cultural-history-area' }
    });

    const karnakoskenLinnoitus = await readImportedPark('karnakosken-linnoitus');
    expect(karnakoskenLinnoitus).toMatchObject({
      lipasId: 9001043,
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/karnakosken-linnoitus',
      name: 'Kärnäkosken linnoitus',
      type: { slug: 'cultural-history-area' }
    });

    const finbynJatulintarha = await readImportedPark('finbyn-jatulintarha');
    expect(finbynJatulintarha).toMatchObject({
      lipasId: 9001096,
      locationLabel: 'Nauvo, Parainen',
      name: 'Finbyn jatulintarha',
      parkUrl: 'https://www.kyppi.fi/to.aspx?id=112.533010001',
      type: { slug: 'cultural-history-area' },
      boundaryGeoJson: { features: [{ geometry: { type: 'Polygon' } }] }
    });

    const expectedMuseovirastoHistoryImports = [
      {
        lipasId: 9001058,
        name: 'Bengtskärin majakka',
        slug: 'bengtskarin-majakka'
      },
      {
        lipasId: 9001059,
        name: 'Haapasaaren saaristokylä',
        slug: 'haapasaaren-saaristokyla'
      },
      {
        lipasId: 9001060,
        name: 'Kaunissaaren saaristokylä',
        slug: 'kaunissaaren-saaristokyla'
      },
      {
        lipasId: 9001061,
        name: 'Vanajanlinna',
        slug: 'vanajanlinna'
      },
      {
        lipasId: 9001062,
        name: 'Kissakosken kanava',
        slug: 'kissakosken-kanava'
      },
      {
        lipasId: 9001063,
        name: 'Jyväskylän harju',
        slug: 'harju'
      },
      {
        displayTypeName: 'Maailmanperintökohde',
        lipasId: 9001064,
        name: 'Petäjäveden vanha kirkko',
        slug: 'petajaveden-vanha-kirkko'
      },
      {
        lipasId: 9001065,
        name: 'Ylivieskan savisilta',
        slug: 'savisilta'
      },
      {
        lipasId: 9001066,
        name: 'Vääksyn kanava',
        slug: 'vaaksyn-kanava'
      },
      {
        lipasId: 9001067,
        name: 'Reposaari',
        slug: 'reposaari'
      },
      {
        lipasId: 9001068,
        name: 'Träskändan kartano',
        slug: 'traskandan-kartano'
      },
      {
        lipasId: 9001069,
        name: 'Helsingin Vanhakaupunki',
        slug: 'helsingin-vanhakaupunki'
      }
    ] as const;

    for (const expectedPark of expectedMuseovirastoHistoryImports) {
      const park = await readImportedPark(expectedPark.slug);

      expect(park).toMatchObject({
        lipasId: expectedPark.lipasId,
        parkUrl: null,
        name: expectedPark.name,
        type: { slug: 'cultural-history-area' }
      });
    }

    const pyhamaa = await readImportedPark('pyhamaa');
    expect(pyhamaa).toMatchObject({
      lipasId: 9001074,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1840',
      name: 'Pyhämaa',
      type: { slug: 'cultural-history-area' }
    });

    const hollolanKirkonkyla = await readImportedPark('hollolan-kirkonkyla');
    expect(hollolanKirkonkyla).toMatchObject({
      lipasId: 9001075,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=284',
      name: 'Hollolan kirkonkylä',
      type: { slug: 'cultural-history-area' }
    });

    const tammerkoski = await readImportedPark('tammerkoski');
    expect(tammerkoski).toMatchObject({
      lipasId: 9001077,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=5021',
      name: 'Tammerkoski',
      type: { slug: 'cultural-history-area' }
    });

    const loviisanAlakaupunki = await readImportedPark('loviisan-alakaupunki');
    expect(loviisanAlakaupunki).toMatchObject({
      lipasId: 9001078,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1519',
      name: 'Loviisan alakaupunki',
      type: { slug: 'cultural-history-area' }
    });

    const louhisaarenKartano = await readImportedPark('louhisaaren-kartano');
    expect(louhisaarenKartano).toMatchObject({
      lipasId: 9001081,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1750',
      name: 'Louhisaaren kartano',
      type: { slug: 'cultural-history-area' }
    });

    const sipoonlinna = await readImportedPark('sipoonlinna');
    expect(sipoonlinna).toMatchObject({
      lipasId: 9001082,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=4142',
      name: 'Sipoonlinna',
      type: { slug: 'cultural-history-area' }
    });

    const inionKirkonkyla = await readImportedPark('inion-kirkonkyla');
    expect(inionKirkonkyla).toMatchObject({
      lipasId: 9001083,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=5118',
      name: 'Iniön kirkonkylä',
      type: { slug: 'cultural-history-area' }
    });

    for (const expected of [
      {
        slug: 'lappeenrannan-linnoitus',
        address: 'Kristiinankatu 3-5, 53900 Lappeenranta',
        name: 'Lappeenrannan linnoitus',
        lipasId: 9001093,
        parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1170'
      },
      {
        slug: 'taavetin-linnoitus',
        address: 'Linnalantie 29, 54500 Taavetti',
        name: 'Taavetin linnoitus',
        lipasId: 9001094,
        parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1178'
      }
    ]) {
      const park = await readImportedPark(expected.slug);
      expect(park).toMatchObject({ ...expected, type: { slug: 'cultural-history-area' } });
      expect(park?.boundaryGeoJson?.features.length).toBeGreaterThan(0);
    }

    const haminanLinnoitus = await readImportedPark('haminan-linnoitus');
    expect(haminanLinnoitus).toMatchObject({
      lipasId: 9001088,
      parkUrl: 'https://www.hamina.fi/asuminen-ymparisto/linnoitus-ja-ympyrakeskusta/',
      name: 'Haminan linnoitus',
      type: { slug: 'cultural-history-area' }
    });

    const tammionSaaristokyla = await readImportedPark('tammion-saaristokyla');
    expect(tammionSaaristokyla).toMatchObject({
      lipasId: 9001089,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1164',
      name: 'Tammion saaristokylä',
      type: { slug: 'cultural-history-area' }
    });
    expect(tammionSaaristokyla?.boundingBox.minLat).toBeLessThan(60.415);
    expect(tammionSaaristokyla?.boundingBox.maxLat).toBeLessThan(60.43);
    expect(tammionSaaristokyla?.boundingBox.minLon).toBeGreaterThan(27.41);
    expect(tammionSaaristokyla?.boundingBox.maxLon).toBeLessThan(27.43);

    expect(tullisaari).toMatchObject({
      lipasId: 9001084,
      parkUrl: 'https://vihreatsylit.fi/tullisaaren-kartanopuisto/',
      name: 'Tullisaaren kartanopuisto',
      type: { slug: 'outdoor-recreation-area' }
    });

    const turunmaanKalkkilouhokset = await readImportedPark('turunmaan-kalkkilouhokset');
    expect(turunmaanKalkkilouhokset).toMatchObject({
      lipasId: 9001079,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1799',
      markerPoint: {
        lat: 60.2991,
        lon: 22.2944
      },
      name: 'Paraisten kalkkikaivos',
      type: { slug: 'cultural-history-area' }
    });

    const kastelholmanLinna = await readImportedPark('kastelholman-linna');
    expect(kastelholmanLinna).toMatchObject({
      lipasId: 9002048,
      locationLabel: 'Kastelholm',
      parkUrl:
        'https://itameri.fi/vapaa-ajan-vietto/nahtavaa-merella/linnakkeet/kastelholman-linna-ahvenanmaa/',
      name: 'Kastelholman linna',
      type: { slug: 'cultural-history-area' }
    });
    expect(kastelholmanLinna?.boundaryGeoJson?.features).toHaveLength(2);

    const bomarsundinLinnoitusrauniot = await readImportedPark('bomarsundin-linnoitusrauniot');
    expect(bomarsundinLinnoitusrauniot).toMatchObject({
      lipasId: 9002049,
      locationLabel: 'Bomarsund',
      parkUrl:
        'https://itameri.fi/vapaa-ajan-vietto/nahtavaa-merella/linnakkeet/bomarsundin-linnoitusrauniot-ahvenanmaa/',
      name: 'Bomarsundin linnoitusrauniot',
      type: { slug: 'cultural-history-area' }
    });
    expect(bomarsundinLinnoitusrauniot?.boundaryGeoJson?.features).toHaveLength(1);

    const maarianhaminanMerikortteli = await readImportedPark('maarianhaminan-merikortteli');
    expect(maarianhaminanMerikortteli).toMatchObject({
      address: 'Österleden 110, 22100 Mariehamn',
      lipasId: 9002050,
      locationLabel: 'Österleden 110',
      parkUrl: 'https://book.visitaland.com/fi/maarianhaminan-merikortteli',
      name: 'Maarianhaminan Merikortteli',
      postalCode: '22100',
      postalOffice: 'Mariehamn',
      type: { slug: 'cultural-history-area' }
    });
    expect(maarianhaminanMerikortteli?.boundaryGeoJson?.features).toHaveLength(1);

    const fiskars = await readImportedPark('fiskarsin-ruukki');
    expect(fiskars).toMatchObject({
      address: 'Fiskarsintie 9, 10470 Fiskars',
      displayTypeName: 'Tehdaskylä',
      lipasId: 9002003,
      locationLabel: 'Fiskarsintie 9',
      name: 'Fiskarsin ruukki',
      postalCode: '10470',
      postalOffice: 'Fiskars',
      type: { slug: 'cultural-history-area' }
    });

    const verla = await readImportedPark('verla');
    expect(verla).toMatchObject({
      address: 'Verlantie 295, 47850 Verla',
      displayTypeName: 'Maailmanperintökohde',
      lipasId: 9002023,
      locationLabel: 'Verlantie 295',
      name: 'Verla',
      postalCode: '47850',
      postalOffice: 'Verla',
      type: { slug: 'cultural-history-area' }
    });

    const juankoski = await readImportedPark('juankosken-ruukki');
    expect(juankoski).toMatchObject({
      displayTypeName: 'Tehdaskylä',
      lipasId: 9002024,
      name: 'Juankosken ruukki',
      type: { slug: 'cultural-history-area' }
    });

    const nuutajarvi = await readImportedPark('nuutajarven-lasikyla');
    expect(nuutajarvi).toMatchObject({
      address: 'Pruukinraitti 15, 31160 Urjala',
      displayTypeName: 'Tehdaskylä',
      lipasId: 9002025,
      locationLabel: 'Pruukinraitti 15',
      name: 'Nuutajärven lasikylä',
      postalCode: '31160',
      postalOffice: 'Urjala',
      type: { slug: 'cultural-history-area' }
    });

    const expectedFactoryVillageImports = [
      {
        lipasId: 9002028,
        name: 'Lapuan patruunatehdas',
        slug: 'lapuan-patruunatehdas'
      },
      {
        lipasId: 9002029,
        name: 'Vääräkosken kartonkitehdas',
        slug: 'vaarakosken-kartonkitehdas'
      },
      {
        lipasId: 9002030,
        name: 'Riihimäen lasitehdas',
        slug: 'riihimaen-lasitehdas'
      },
      {
        lipasId: 9002031,
        name: 'Koskenkylän ruukinalue',
        slug: 'koskenkylan-ruukinalue'
      }
    ] as const;

    for (const expectedPark of expectedFactoryVillageImports) {
      const park = await readImportedPark(expectedPark.slug);

      expect(park).toMatchObject({
        displayTypeName: 'Tehdaskylä',
        lipasId: expectedPark.lipasId,
        parkUrl: null,
        name: expectedPark.name,
        type: { slug: 'cultural-history-area' }
      });
    }
  });

  it('keeps synthetic LIPAS IDs unique across special park configs', () => {
    const ids = specialParkConfigs.map(({ syntheticLipasId }) => syntheticLipasId);

    expect(new Set(ids).size).toBe(ids.length);
  });

  it('rejects duplicate synthetic LIPAS IDs in special park configs', () => {
    expect(() =>
      assertUniqueSyntheticLipasIds([
        { slug: 'first-park', syntheticLipasId: 9_009_999 },
        { slug: 'second-park', syntheticLipasId: 9_009_999 }
      ])
    ).toThrow(
      'Special park configs cannot share synthetic LIPAS ID 9009999: "first-park" and "second-park".'
    );
  });

  it('deactivates an existing LIPAS park while keeping special parks active', async () => {
    const { database } = testDatabase;
    const importLipasPark = (park = createLipasPark()) =>
      importPublishedParkFixtures({
        database,
        now: () => '2026-05-28T08:00:00.000Z',
        sourceUrl: 'https://example.test/lipas',
        fetchSource: async () => ({ items: [park] })
      });

    await importLipasPark();
    const specialSlugs = ['merenkurkun-maailmanperintoalue', 'kevon-luonnonpuisto'];
    await importSpecialParks({
      database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: specialSlugs,
      now: () => '2026-05-27T08:00:00.000Z'
    });

    await importLipasPark(createLipasPark({ status: 'incorrect-data' }));

    const rows = await database
      .select({ slug: parks.slug, catalogStatus: parks.catalogStatus })
      .from(parks);
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        { slug: 'akasmannyn-kansallispuisto', catalogStatus: 'inactive' },
        ...specialSlugs.map((slug) => ({ slug, catalogStatus: 'active' }))
      ])
    );
  });

  it('fails loudly when a source fetch returns a non-ok response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503
      })
    );

    await expect(
      importSpecialParks({
        database: testDatabase.database
      })
    ).rejects.toThrow('Special parks import failed with status 503');
  });

  it('fails when a source payload has no matching features', async () => {
    await expect(
      importSpecialParks({
        database: testDatabase.database,
        fetchSource: async (sourceUrl) => {
          if (sourceUrl === kevoSourceUrl) {
            return { type: 'FeatureCollection', features: [] };
          }

          return createSpecialParksSource()(sourceUrl);
        }
      })
    ).rejects.toThrow('No features found for Kevon luonnonpuisto in the SYKE source.');
  });

  it('fails when a geojson source contains an unsupported geometry type', async () => {
    await expect(
      importSpecialParks({
        database: testDatabase.database,
        fetchSource: async (sourceUrl) => {
          if (sourceUrl === 'special://seili') {
            return {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'Point',
                    coordinates: [22.0, 60.0]
                  }
                }
              ]
            };
          }

          return createSpecialParksSource()(sourceUrl);
        }
      })
    ).rejects.toThrow('Unsupported geometry type "Point" in special parks source.');
  });

  it('supports the default fetch path used by the CLI importer', async () => {
    const fetchSource = createSpecialParksSource();
    const includeSlugs = [
      'merenkurkun-maailmanperintoalue',
      'napapiirin-retkeilyalue',
      'inarin-retkeilyalue',
      'seili',
      'vallisaari',
      'hailuoto',
      'rokokallio',
      'kuhakoski',
      'kallahden-ulkoilualue',
      'kivinokan-ulkoilualue'
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (url: string) => ({
        json: async () => fetchSource(url),
        ok: true
      }))
    );

    const result = await importSpecialParks({
      database: testDatabase.database,
      includeSlugs
    });

    expect(result.results.map(({ slug }) => slug).sort()).toEqual(includeSlugs.toSorted());

    const merenkurkku = await getParkBySlug(
      testDatabase.database,
      'merenkurkun-maailmanperintoalue'
    );
    expect(merenkurkku).toMatchObject({
      displayTypeName: 'Maailmanperintökohde',
      name: 'Merenkurkun maailmanperintöalue'
    });

    const napapiiri = await getParkBySlug(testDatabase.database, 'napapiirin-retkeilyalue');
    expect(napapiiri).toMatchObject({
      name: 'Napapiirin retkeilyalue',
      displayTypeName: 'Valtion retkeilyalue',
      type: { slug: 'hiking-area' }
    });

    const inari = await getParkBySlug(testDatabase.database, 'inarin-retkeilyalue');
    expect(inari).toMatchObject({
      name: 'Inarin retkeilyalue',
      displayTypeName: 'Valtion retkeilyalue',
      type: { slug: 'hiking-area' }
    });

    const seili = await getParkBySlug(testDatabase.database, 'seili');
    expect(seili).toMatchObject({
      name: 'Seili',
      type: { slug: 'cultural-history-area' }
    });

    const vallisaari = await getParkBySlug(testDatabase.database, 'vallisaari');
    expect(vallisaari).toMatchObject({
      name: 'Vallisaari',
      type: { slug: 'outdoor-recreation-area' }
    });

    const hailuoto = await getParkBySlug(testDatabase.database, 'hailuoto');
    expect(hailuoto).toMatchObject({
      name: 'Hailuoto',
      type: { slug: 'outdoor-recreation-area' }
    });

    const rokovallio = await getParkBySlug(testDatabase.database, 'rokokallio');
    expect(rokovallio).toMatchObject({
      name: 'Rokokallio',
      type: { slug: 'outdoor-recreation-area' }
    });

    const kuhakoski = await getParkBySlug(testDatabase.database, 'kuhakoski');
    expect(kuhakoski).toMatchObject({
      name: 'Kuhakoski',
      type: { slug: 'cultural-history-area' }
    });

    const kallahti = await getParkBySlug(testDatabase.database, 'kallahden-ulkoilualue');
    expect(kallahti).toMatchObject({
      name: 'Kallahden ulkoilualue',
      type: { slug: 'outdoor-recreation-area' }
    });

    const kivinokka = await getParkBySlug(testDatabase.database, 'kivinokan-ulkoilualue');
    expect(kivinokka).toMatchObject({
      name: 'Kivinokan ulkoilualue',
      type: { slug: 'outdoor-recreation-area' }
    });
  });

  it('can import only selected special parks by slug', async () => {
    const result = await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['loviisan-alakaupunki', 'turunmaan-kalkkilouhokset'],
      now: () => '2026-05-27T08:00:00.000Z'
    });

    expect(result.results).toEqual([
      {
        featureCount: 1,
        importRunId: 1,
        name: 'Loviisan alakaupunki',
        slug: 'loviisan-alakaupunki'
      },
      {
        featureCount: 1,
        importRunId: 2,
        name: 'Paraisten kalkkikaivos',
        slug: 'turunmaan-kalkkilouhokset'
      }
    ]);

    const allParks = await listParks(testDatabase.database);
    expect(allParks).toHaveLength(2);

    const loviisanAlakaupunki = await getParkBySlug(testDatabase.database, 'loviisan-alakaupunki');
    expect(loviisanAlakaupunki).toMatchObject({
      lipasId: 9001078,
      name: 'Loviisan alakaupunki',
      type: { slug: 'cultural-history-area' }
    });

    const turunmaanKalkkilouhokset = await getParkBySlug(
      testDatabase.database,
      'turunmaan-kalkkilouhokset'
    );
    expect(turunmaanKalkkilouhokset).toMatchObject({
      lipasId: 9001079,
      name: 'Paraisten kalkkikaivos',
      type: { slug: 'cultural-history-area' }
    });
  });

  it('imports Karhusaari in Espoo with the Karhusaarenpuisto boundary', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['karhusaari-espoo']
    });

    const park = await getParkBySlug(testDatabase.database, 'karhusaari-espoo');
    expect(park).toMatchObject({
      address: 'Karhusaarenpiha 5, 02100 Espoo',
      areaKm2: 0.13,
      name: 'Karhusaari',
      parkUrl: 'https://www.espoo.fi/fi/liikunta-ja-luonto/koe-karhusaari',
      type: { slug: 'outdoor-recreation-area' }
    });

    const features = park?.boundaryGeoJson?.features;
    expect(features).toHaveLength(1);
    const geometry = features?.[0]?.geometry;
    expect(geometry?.type).toBe('Polygon');
    if (geometry?.type === 'Polygon') {
      expect(geometry.coordinates).toHaveLength(1);
      expect(geometry.coordinates[0]).toHaveLength(186);
      expect(geometry.coordinates[0]?.[0]).toEqual([24.8198441, 60.1691271]);
      expect(geometry.coordinates[0]?.at(-1)).toEqual([24.8198441, 60.1691271]);
    }
  });

  it('imports Haagan alppiruusupuisto as an outdoor recreation area', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['haagan-alppiruusupuisto']
    });

    const park = await getParkBySlug(testDatabase.database, 'haagan-alppiruusupuisto');
    expect(park).toMatchObject({
      address: 'Laajasuontie 40, 00320 Helsinki',
      areaKm2: 0.08,
      name: 'Haagan alppiruusupuisto',
      type: { slug: 'outdoor-recreation-area' }
    });

    const features = park?.boundaryGeoJson?.features;
    expect(features).toHaveLength(1);
    const geometry = features?.[0]?.geometry;
    expect(geometry?.type).toBe('Polygon');
    if (geometry?.type === 'Polygon') {
      expect(geometry.coordinates).toHaveLength(1);
      expect(geometry.coordinates[0]).toHaveLength(32);
      expect(geometry.coordinates[0]?.[0]).toEqual([24.8915089, 60.2243488]);
      expect(geometry.coordinates[0]?.at(-1)).toEqual([24.8915089, 60.2243488]);
    }
  });

  it('can import Tammion saaristokylä without the Kuorsalo sibling geometry', async () => {
    const result = await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['tammion-saaristokyla'],
      now: () => '2026-05-27T08:00:00.000Z'
    });

    expect(result.results).toEqual([
      {
        featureCount: 1,
        importRunId: 1,
        name: 'Tammion saaristokylä',
        slug: 'tammion-saaristokyla'
      }
    ]);

    const tammionSaaristokyla = await getParkBySlug(testDatabase.database, 'tammion-saaristokyla');
    expect(tammionSaaristokyla).toMatchObject({
      lipasId: 9001089,
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1164',
      name: 'Tammion saaristokylä',
      type: { slug: 'cultural-history-area' }
    });
    expect(tammionSaaristokyla?.boundaryGeoJson?.features).toHaveLength(1);
    expect(tammionSaaristokyla?.boundingBox.maxLat).toBeLessThan(60.43);
    expect(tammionSaaristokyla?.boundingBox.maxLon).toBeLessThan(27.43);
  });

  it('imports Ruotsinkylän tutkimusmetsä from the local Luke map boundary', async () => {
    const result = await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['ruotsinkylan-tutkimusmetsa'],
      now: () => '2026-10-17T12:00:00.000Z'
    });

    expect(result.results).toMatchObject([
      { name: 'Ruotsinkylän tutkimusmetsä', slug: 'ruotsinkylan-tutkimusmetsa', featureCount: 5 }
    ]);
    const park = await getParkBySlug(testDatabase.database, 'ruotsinkylan-tutkimusmetsa');
    expect(park).toMatchObject({
      address: 'Maisalantie, 04360 Tuusula',
      areaKm2: 4.65,
      lipasId: 9002055,
      name: 'Ruotsinkylän tutkimusmetsä',
      parkUrl: 'https://www.luke.fi/fi/tietoa-lukesta/vierailukohteet/ruotsinkylan-tutkimusmetsa',
      postalCode: '04360',
      postalOffice: 'Tuusula',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(park?.boundaryGeoJson?.features).toHaveLength(5);
    expect(park?.boundingBox.minLat).toBeGreaterThan(60.34);
    expect(park?.boundingBox.maxLat).toBeLessThan(60.38);
    expect(park?.boundingBox.minLon).toBeGreaterThan(24.97);
    expect(park?.boundingBox.maxLon).toBeLessThan(25.04);
    expect(
      isFullyInsideArea(
        {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: [
                  [24.998, 60.368],
                  [24.999, 60.367]
                ]
              }
            }
          ]
        },
        park?.boundaryGeoJson ?? { type: 'FeatureCollection', features: [] }
      )
    ).toBe(true);
  });

  it('imports Nissbacka as a public cultural-history area covering the manor landscape', async () => {
    const { database } = testDatabase;
    await importSpecialParks({ database, includeSlugs: ['nissbacka'] });

    const park = await getParkBySlug(database, 'nissbacka');
    expect(park).toMatchObject({
      address: 'Sotungintie 4, 01200 Vantaa',
      lipasId: 9002416,
      name: 'Nissbacka',
      parkUrl: 'https://www.vantaa.fi/fi/laila-pullinen-veistospuisto-kotimuseo',
      type: { slug: 'cultural-history-area' }
    });
    expect(
      isFullyInsideArea(
        {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: [
                  [25.12313, 60.281625], // Manor ruins
                  [25.1243, 60.28145], // Nature reserve
                  [25.1256, 60.2814], // Sculpture park
                  [25.1244, 60.283], // Northern woodland
                  [25.12245, 60.28134] // Woodland west of the reserve
                ]
              }
            }
          ]
        },
        park!.boundaryGeoJson!
      )
    ).toBe(true);
    expect(
      hasAnyPointInsideArea(
        {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: [
                  [25.1271, 60.2816], // Farmland east of the sculpture park
                  [25.1251, 60.2801] // Meadow south of the sculpture park
                ]
              }
            }
          ]
        },
        park!.boundaryGeoJson!
      )
    ).toBe(false);
  });

  it('imports Nummelanharju using the local LIPAS MOBO area snapshot', async () => {
    const result = await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['nummelanharju'],
      now: () => '2026-10-10T12:00:00.000Z'
    });

    expect(result.results).toMatchObject([
      { name: 'Nummelanharju', slug: 'nummelanharju', featureCount: 1 }
    ]);
    const park = await getParkBySlug(testDatabase.database, 'nummelanharju');
    expect(park).toMatchObject({
      lipasId: 9002054,
      name: 'Nummelanharju',
      parkUrl: 'https://www.visitvihti.fi/seikkailu/nummelanharju/',
      postalOffice: 'Nummela',
      type: { slug: 'outdoor-recreation-area' }
    });
    expect(park?.boundaryGeoJson?.features).toHaveLength(1);
    expect(park?.boundaryGeoJson?.features[0]?.geometry.type).toBe('Polygon');
    expect(park?.boundingBox.minLat).toBeCloseTo(60.335189, 5);
    expect(park?.boundingBox.maxLat).toBeCloseTo(60.348698, 5);
  });

  it('imports Vihdin kirkonkylä with the published combined RKY boundary', async () => {
    const result = await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['vihdin-kirkonkyla'],
      now: () => '2026-10-10T12:00:00.000Z'
    });

    expect(result.results).toMatchObject([
      { name: 'Vihdin kirkonkylä', slug: 'vihdin-kirkonkyla', featureCount: 1 }
    ]);
    const park = await getParkBySlug(testDatabase.database, 'vihdin-kirkonkyla');
    expect(park).toMatchObject({
      lipasId: 9001092,
      name: 'Vihdin kirkonkylä',
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=4034',
      type: { slug: 'cultural-history-area' }
    });
    expect(park?.boundaryGeoJson?.features).toHaveLength(1);
    expect(park?.boundingBox.minLon).toBeCloseTo(24.27246, 4);
    expect(park?.boundingBox.maxLon).toBeCloseTo(24.32579, 4);
  });

  it('can import Isohaaran voimalaitos from the RKY source set', async () => {
    const result = await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['isohaaran-voimalaitos'],
      now: () => '2026-05-27T08:00:00.000Z'
    });

    expect(result.results).toEqual([
      {
        featureCount: 1,
        importRunId: 1,
        name: 'Isohaaran voimalaitos',
        slug: 'isohaaran-voimalaitos'
      }
    ]);

    const isohaaranVoimalaitos = await getParkBySlug(
      testDatabase.database,
      'isohaaran-voimalaitos'
    );
    expect(isohaaranVoimalaitos).toMatchObject({
      lipasId: 9001090,
      locationLabel: 'Torniontie 1',
      postalCode: '94450',
      postalOffice: 'Keminmaa',
      parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=2242',
      name: 'Isohaaran voimalaitos',
      type: { slug: 'cultural-history-area' }
    });
  });

  it('re-imports Viikin luontoalue in place when stale imported metadata exists', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['viikin-luontoalue'],
      now: () => '2026-05-27T08:00:00.000Z'
    });

    await testDatabase.database
      .update(parks)
      .set({
        importedLocationLabel: 'Viikintie',
        importedName: 'Vanhentunut Viikki-kohde',
        description: '**Viikin polut**',
        importedParkUrl: 'https://example.invalid/vanhentunut-viikki-kohde',
        locationLabel: 'Viikintie',
        name: 'Vanhentunut Viikki-kohde',
        parkUrl: 'https://example.invalid/vanhentunut-viikki-kohde',
        updatedAt: '2026-05-27T08:30:00.000Z'
      })
      .where(eq(parks.lipasId, 9002046));

    expect(await getParkBySlug(testDatabase.database, 'viikin-luontoalue')).toMatchObject({
      lipasId: 9002046,
      name: 'Vanhentunut Viikki-kohde',
      type: { slug: 'outdoor-recreation-area' }
    });

    await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['viikin-luontoalue'],
      now: () => '2026-05-27T09:00:00.000Z'
    });

    const allParks = await listParks(testDatabase.database);
    expect(allParks).toHaveLength(1);

    const viikki = await getParkBySlug(testDatabase.database, 'viikin-luontoalue');
    expect(viikki).toMatchObject({
      description: '**Viikin polut**',
      lipasId: 9002046,
      locationLabel: 'Hakalantie 1',
      name: 'Viikin luontoalue',
      parkUrl:
        'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/ulkoilu-puistot-ja-luontokohteet/ulkoilualueet/viikin-luontoalue',
      type: { slug: 'outdoor-recreation-area' }
    });
  });

  it('re-imports Hallainvuori in place when stale imported metadata exists', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['hallainvuoren-luonnonsuojelualue'],
      now: () => '2026-05-27T08:00:00.000Z'
    });

    const outdoorType = await testDatabase.database.query.parkTypes.findFirst({
      where: (parkType, { eq }) => eq(parkType.slug, 'outdoor-recreation-area')
    });

    if (!outdoorType) {
      throw new Error('Outdoor recreation area park type should exist after special import.');
    }

    await testDatabase.database
      .update(parks)
      .set({
        importedLocationLabel: 'Viikintie',
        importedName: 'Vanha Hallainvuori-kohde',
        importedParkUrl: 'https://example.invalid/vanha-hallainvuori-kohde',
        locationLabel: 'Viikintie',
        name: 'Vanha Hallainvuori-kohde',
        parkUrl: 'https://example.invalid/vanha-hallainvuori-kohde',
        typeId: outdoorType.id,
        updatedAt: '2026-05-27T08:30:00.000Z'
      })
      .where(eq(parks.lipasId, 9002047));

    expect(
      await getParkBySlug(testDatabase.database, 'hallainvuoren-luonnonsuojelualue')
    ).toMatchObject({
      lipasId: 9002047,
      name: 'Vanha Hallainvuori-kohde',
      type: { slug: 'outdoor-recreation-area' }
    });

    await importSpecialParks({
      database: testDatabase.database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['hallainvuoren-luonnonsuojelualue'],
      now: () => '2026-05-27T09:00:00.000Z'
    });

    const allParks = await listParks(testDatabase.database);
    expect(allParks).toHaveLength(1);

    const hallainvuori = await getParkBySlug(
      testDatabase.database,
      'hallainvuoren-luonnonsuojelualue'
    );
    expect(hallainvuori).toMatchObject({
      lipasId: 9002047,
      locationLabel: 'Viikintie',
      name: 'Hallainvuoren luonnonsuojelualue',
      parkUrl: null,
      type: { slug: 'nature-reserve-area' }
    });
  });

  it('selects the same full catalog for empty and omitted slug lists', () => {
    expect(selectSpecialParkConfigs([])).toEqual(selectSpecialParkConfigs());
    expect(
      selectSpecialParkConfigs([])
        .map(({ slug }) => slug)
        .sort()
    ).toEqual(specialParkSlugs);
  });

  it('fails clearly when a selected special-park slug is unknown', async () => {
    await expect(
      importSpecialParks({
        database: testDatabase.database,
        fetchSource: createSpecialParksSource(),
        includeSlugs: ['missing-special-park'],
        now: () => '2026-05-27T08:00:00.000Z'
      })
    ).rejects.toThrow('Unknown special park slug(s): missing-special-park.');
  });

  it('refuses to replace a different park that already owns a special park ID', async () => {
    const database = testDatabase.database;
    const tikkurila = specialParkConfigs.find(
      ({ slug }) => slug === 'tikkurilan-vanha-rautatieasema'
    )!;
    await importSpecialParks({
      database,
      fetchSource: createSpecialParksSource(),
      includeSlugs: ['kalajoen-hiekkasarkat']
    });
    await database
      .update(parks)
      .set({ lipasId: tikkurila.syntheticLipasId })
      .where(eq(parks.slug, 'kalajoen-hiekkasarkat'));
    const fetchSource = vi.fn(createSpecialParksSource());

    await expect(
      importSpecialParks({
        database,
        fetchSource,
        includeSlugs: [tikkurila.slug]
      })
    ).rejects.toThrow(
      `Special park "${tikkurila.slug}" cannot use synthetic LIPAS ID ${tikkurila.syntheticLipasId}; it is already owned by "kalajoen-hiekkasarkat".`
    );

    expect(fetchSource).not.toHaveBeenCalled();
    await expect(getParkBySlug(database, 'kalajoen-hiekkasarkat')).resolves.toMatchObject({
      lipasId: tikkurila.syntheticLipasId,
      name: 'Kalajoen hiekkasärkät',
      slug: 'kalajoen-hiekkasarkat'
    });
  });

  it('derives area and establishment year from SYKE features', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['kevon-luonnonpuisto', 'liminganlahti'],
      fetchSource: createSpecialParksSource(),
      now: () => '2026-05-27T08:00:00.000Z'
    });

    const kevo = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'kevon-luonnonpuisto')
    });

    expect(kevo?.areaKm2).toBe(710.65);
    expect(kevo?.establishmentYear).toBe(1956);

    const liminganlahti = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'liminganlahti')
    });

    expect(liminganlahti?.areaKm2).toBe(3.7);
    expect(liminganlahti?.establishmentYear).toBe(1998);
  });

  it('preserves the hole in the Peurajärvi regional plan boundary', async () => {
    const database = testDatabase.database;
    await importSpecialParks({ database, includeSlugs: ['peurajarvi'] });
    const park = await getParkBySlug(database, 'peurajarvi');
    expect(park).toMatchObject({
      lipasId: 9001052,
      areaKm2: 9.22,
      markerPoint: { lat: 63.8194402085, lon: 29.1736336055 },
      parkUrl: 'https://www.luontoon.fi/fi/kohteet/peurajarvi'
    });
    const geometry = park?.boundaryGeoJson?.features[0]?.geometry;
    expect(geometry?.type).toBe('Polygon');
    expect(geometry?.coordinates).toHaveLength(2);
  });

  it('filters Laajalahti by ELY to pick the Espoo feature', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['laajalahden-luonnonsuojelualue'],
      fetchSource: createSpecialParksSource(),
      now: () => '2026-05-27T08:00:00.000Z'
    });

    const laajalahti = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'laajalahden-luonnonsuojelualue')
    });

    expect(laajalahti?.areaKm2).toBe(1.89);
    expect(laajalahti?.establishmentYear).toBe(1989);
  });

  it('fails when Merenkurkku source has no matching features', async () => {
    await expect(
      importSpecialParks({
        database: testDatabase.database,
        fetchSource: async (sourceUrl) => {
          if (sourceUrl === merenkurkkuSourceUrl) {
            return { type: 'FeatureCollection', features: [] };
          }

          return createSpecialParksSource()(sourceUrl);
        }
      })
    ).rejects.toThrow('No Merenkurkku world heritage area features were found in the source.');
  });

  it('fails when a non-Merenkurkku world heritage source has no matching kohde feature', async () => {
    await expect(
      importSpecialParks({
        database: testDatabase.database,
        fetchSource: async (sourceUrl) => {
          if (sourceUrl === merenkurkkuSourceUrl) {
            return {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  geometry: {
                    type: 'Polygon',
                    coordinates: [
                      [
                        [21.0, 63.0],
                        [21.0, 63.1],
                        [21.1, 63.1],
                        [21.1, 63.0],
                        [21.0, 63.0]
                      ]
                    ]
                  },
                  properties: {
                    ID: 898,
                    Nimi: 'Merenkurkun saaristo A',
                    URL: 'https://example.test/merenkurkku',
                    aluetyyppi: 'Kohde'
                  }
                }
              ]
            };
          }

          return createSpecialParksSource()(sourceUrl);
        }
      })
    ).rejects.toThrow(
      'No world heritage area features were found for Sammallahdenmäki in the source.'
    );
  });

  it('handles MultiPolygon geometries from SYKE', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['kevon-luonnonpuisto'],
      fetchSource: async (sourceUrl) => {
        if (sourceUrl === kevoSourceUrl) {
          return {
            type: 'FeatureCollection',
            features: [
              {
                geometry: {
                  coordinates: [
                    [
                      [
                        [27.0, 69.5],
                        [27.0, 69.7],
                        [27.3, 69.7],
                        [27.3, 69.5],
                        [27.0, 69.5]
                      ]
                    ],
                    [
                      [
                        [27.4, 69.5],
                        [27.4, 69.6],
                        [27.5, 69.6],
                        [27.5, 69.5],
                        [27.4, 69.5]
                      ]
                    ]
                  ],
                  type: 'MultiPolygon'
                },
                properties: {
                  nimi: 'Kevon luonnonpuisto',
                  paatpvm: '1956-12-21T00:00:00Z',
                  shape_area: 710_648_647
                },
                type: 'Feature'
              }
            ]
          };
        }

        return createSpecialParksSource()(sourceUrl);
      }
    });

    const kevo = await getParkBySlug(testDatabase.database, 'kevon-luonnonpuisto');
    const boundaryFeatures = (kevo?.boundaryGeoJson as { features: unknown[] } | undefined)
      ?.features;

    expect(boundaryFeatures).toHaveLength(2);
  });

  it('derives area from GeoJSON shapefile features for hiking areas', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['napapiirin-retkeilyalue', 'inarin-retkeilyalue'],
      fetchSource: createSpecialParksSource(),
      now: () => '2026-05-27T08:00:00.000Z'
    });

    const napapiiri = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'napapiirin-retkeilyalue')
    });

    expect(napapiiri?.areaKm2).toBe(26.16);
    expect(napapiiri?.establishmentYear).toBeNull();

    const inari = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'inarin-retkeilyalue')
    });

    expect(inari?.areaKm2).toBeNull();
    expect(inari?.establishmentYear).toBeNull();
  });

  it('keeps GeoJSON area metadata null when area_m2 is missing', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['rokokallio'],
      fetchSource: async (sourceUrl) => {
        if (sourceUrl.includes("cql_filter=nimi='Rokokallio'")) {
          return {
            type: 'FeatureCollection',
            features: [
              {
                geometry: {
                  coordinates: [
                    [
                      [
                        [24.45, 60.48],
                        [24.47, 60.48],
                        [24.47, 60.5],
                        [24.45, 60.5],
                        [24.45, 60.48]
                      ]
                    ]
                  ],
                  type: 'MultiPolygon'
                },
                properties: {
                  nimi: 'Rokokallio'
                },
                type: 'Feature'
              }
            ]
          };
        }

        return createSpecialParksSource()(sourceUrl);
      },
      now: () => '2026-05-27T08:00:00.000Z'
    });

    const rokovallio = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'rokokallio')
    });

    expect(rokovallio?.areaKm2).toBeNull();
    expect(rokovallio?.establishmentYear).toBeNull();
  });

  it('fails when a special:// source has no matching features', async () => {
    await expect(
      importSpecialParks({
        database: testDatabase.database,
        fetchSource: async (sourceUrl) => {
          if (sourceUrl === 'special://napapiirin-retkeilyalue') {
            return { type: 'FeatureCollection', features: [] };
          }

          return createSpecialParksSource()(sourceUrl);
        }
      })
    ).rejects.toThrow('No features found for Napapiirin retkeilyalue in the source.');
  });

  it('handles missing SYKE metadata fields gracefully', async () => {
    await importSpecialParks({
      database: testDatabase.database,
      includeSlugs: ['kevon-luonnonpuisto'],
      fetchSource: async (sourceUrl) => {
        if (sourceUrl === kevoSourceUrl) {
          return {
            type: 'FeatureCollection',
            features: [
              {
                geometry: {
                  coordinates: [
                    [
                      [
                        [27.0, 69.5],
                        [27.0, 69.7],
                        [27.3, 69.7],
                        [27.3, 69.5],
                        [27.0, 69.5]
                      ]
                    ]
                  ],
                  type: 'MultiPolygon'
                },
                properties: { nimi: 'Kevon luonnonpuisto' },
                type: 'Feature'
              }
            ]
          };
        }

        return createSpecialParksSource()(sourceUrl);
      }
    });

    const kevo = await testDatabase.database.query.parks.findFirst({
      where: eq(parks.slug, 'kevon-luonnonpuisto')
    });

    expect(kevo?.areaKm2).toBeNull();
    expect(kevo?.establishmentYear).toBeNull();
  });
});
