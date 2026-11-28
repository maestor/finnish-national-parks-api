import { describe, expect, it } from 'vitest';

import corrections from '../../src/importer/lipas-boundary-corrections.json' with { type: 'json' };
import { mapLipasPark } from '../../src/importer/map-lipas-park.js';
import { createLipasPark, createLipasTrail, parkTypeFixtures } from '../fixtures/lipas.js';

describe('mapLipasPark', () => {
  it('maps the supported catalog fields and excludes upstream contact fields', () => {
    const mapped = mapLipasPark(createLipasPark());

    expect(mapped).toMatchObject({
      lipasId: 12345,
      slug: 'akasmannyn-kansallispuisto',
      name: 'Äkäsmännyn kansallispuisto',
      areaKm2: 12.5,
      establishmentYear: 1982,
      locationLabel: 'Puistotie 1',
      postalOffice: 'Testikylä',
      municipalityCode: 734,
      parkUrl: 'https://www.luontoon.fi/testi-puisto?foo=bar',
      sourceEventDate: '2024-04-01T12:00:00.000Z',
      boundingBox: {
        minLon: 24,
        minLat: 60,
        maxLon: 31,
        maxLat: 65
      },
      markerPoint: {
        lon: 27.5,
        lat: 62.5
      },
      type: {
        code: parkTypeFixtures.nationalPark.typeCode,
        id: parkTypeFixtures.nationalPark.typeCode,
        name: parkTypeFixtures.nationalPark.name,
        slug: parkTypeFixtures.nationalPark.slug
      }
    });
    expect(mapped).not.toHaveProperty('email');
    expect(mapped).not.toHaveProperty('phoneNumber');
    expect(mapped).not.toHaveProperty('comment');
  });

  it('uses the reviewed Ruutinkoski boundary while keeping upstream metadata', () => {
    const mapped = mapLipasPark({
      ...createLipasPark(),
      'lipas-id': 612863,
      name: 'Ruutinkosken luonnonsuojelualue'
    });

    expect(mapped).toMatchObject({
      name: 'Ruutinkosken luonnonsuojelualue',
      areaKm2: 12.5,
      boundingBox: {
        minLon: 24.9369709,
        minLat: 60.2757789,
        maxLon: 24.9536162,
        maxLat: 60.2785102
      },
      markerPoint: { lon: 24.94529355, lat: 60.27714455 }
    });
    expect(mapped.boundaryGeoJson.features).toHaveLength(1);
    expect(corrections[612863]).toMatchObject({
      source: { retrieved_at: '2026-11-28', license: 'ODbL 1.0' },
      features: [
        {
          properties: {
            source_url: 'https://www.openstreetmap.org/way/96810500',
            osm_way_version: 9
          }
        }
      ]
    });
  });

  it('normalizes multipart LIPAS line and polygon geometry into stored features', () => {
    const source = createLipasTrail();
    const mapped = mapLipasPark({
      ...source,
      location: {
        ...source.location,
        geometries: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: {
                type: 'MultiLineString',
                coordinates: [
                  [
                    [24, 60],
                    [24.1, 60.1]
                  ],
                  [
                    [25, 61],
                    [25.1, 61.1]
                  ]
                ]
              }
            },
            {
              type: 'Feature',
              geometry: {
                type: 'MultiPolygon',
                coordinates: [
                  [
                    [
                      [24, 60],
                      [24.2, 60],
                      [24.2, 60.2],
                      [24, 60]
                    ]
                  ],
                  [
                    [
                      [25, 61],
                      [25.2, 61],
                      [25.2, 61.2],
                      [25, 61]
                    ]
                  ]
                ]
              }
            },
            {
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: [
                  [24.5, 60.5],
                  [24.6, 60.6]
                ]
              }
            }
          ]
        }
      }
    });
    expect(mapped.boundaryGeoJson.features.map((feature) => feature.geometry.type)).toEqual([
      'LineString',
      'LineString',
      'Polygon',
      'Polygon',
      'LineString'
    ]);
    expect(mapped.boundingBox).toMatchObject({ minLon: 24, maxLon: 25.2 });
  });

  it('falls back cleanly when url, address, and slug inputs are sparse', () => {
    const source = createLipasPark({
      name: '!!!'
    });
    delete source.www;
    delete source.location.address;
    delete source.location['postal-office'];
    const mapped = mapLipasPark(source);

    expect(mapped.slug).toBe('park');
    expect(mapped.parkUrl).toBeNull();
    expect(mapped.locationLabel).toBe('!!!');
  });

  it('normalizes root-relative Luontoon urls to absolute urls', () => {
    const mapped = mapLipasPark(
      createLipasPark({
        www: '/saaristo'
      })
    );

    expect(mapped.parkUrl).toBe('https://www.luontoon.fi/saaristo');
  });

  it('preserves non-Luontoon hosts for absolute park urls', () => {
    const mapped = mapLipasPark(
      createLipasPark({
        www: 'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/kohteet/testipuisto/'
      })
    );

    expect(mapped.parkUrl).toBe(
      'https://www.hel.fi/fi/kulttuuri-ja-vapaa-aika/kohteet/testipuisto'
    );
  });

  it('preserves root-level absolute park urls with query and hash', () => {
    const mapped = mapLipasPark(
      createLipasPark({
        www: 'https://www.hel.fi?foo=bar#baz'
      })
    );

    expect(mapped.parkUrl).toBe('https://www.hel.fi?foo=bar#baz');
  });

  it('falls back to null for missing optional numeric and date fields', () => {
    const source = createLipasPark();
    delete source['construction-year'];
    delete source['event-date'];
    source.properties = {};
    source.location.city = {};

    const mapped = mapLipasPark(source);

    expect(mapped.areaKm2).toBeNull();
    expect(mapped.establishmentYear).toBeNull();
    expect(mapped.municipalityCode).toBeNull();
    expect(mapped.sourceEventDate).toBeNull();
  });

  it('accepts live LIPAS records that omit the properties object', () => {
    const source = createLipasPark({
      'lipas-id': 72648,
      name: 'Aittovuoren ulkoilualue',
      type: {
        'type-code': parkTypeFixtures.outdoorRecreationArea.typeCode
      }
    });
    const { properties: _properties, ...sourceWithoutProperties } = source;

    const mapped = mapLipasPark(sourceWithoutProperties);

    expect(mapped).toMatchObject({
      areaKm2: null,
      lipasId: 72648,
      name: 'Aittovuoren ulkoilualue',
      type: {
        code: parkTypeFixtures.outdoorRecreationArea.typeCode,
        slug: parkTypeFixtures.outdoorRecreationArea.slug
      }
    });
  });

  it('maps linestring nature trails and derives bounds from route coordinates', () => {
    const mapped = mapLipasPark(createLipasTrail());

    expect(mapped).toMatchObject({
      areaKm2: null,
      lipasId: 440401,
      name: 'Testin luontopolku',
      postalOffice: 'Testikylä',
      slug: 'testin-luontopolku',
      parkUrl: 'https://www.luontoon.fi/testi-luontopolku',
      boundingBox: {
        minLon: 24.2,
        minLat: 60.2,
        maxLon: 24.8,
        maxLat: 60.8
      },
      markerPoint: {
        lon: 24.5,
        lat: 60.5
      },
      type: {
        code: parkTypeFixtures.natureTrail.typeCode,
        slug: parkTypeFixtures.natureTrail.slug
      }
    });
  });

  it('promotes outdoor recreation retkeilyalue names into the generic hiking-area category', () => {
    const mapped = mapLipasPark(
      createLipasPark({
        name: 'Testin retkeilyalue',
        type: {
          'type-code': parkTypeFixtures.outdoorRecreationArea.typeCode
        }
      })
    );

    expect(mapped.type).toMatchObject({
      code: parkTypeFixtures.stateHikingArea.typeCode,
      name: parkTypeFixtures.stateHikingArea.name,
      slug: parkTypeFixtures.stateHikingArea.slug
    });
  });

  it('promotes nature reserve retkeilyalue names into the generic hiking-area category', () => {
    const mapped = mapLipasPark(
      createLipasPark({
        name: 'Suojeltu retkeilyalue',
        type: {
          'type-code': parkTypeFixtures.otherNatureReserve.typeCode
        }
      })
    );

    expect(mapped.type).toMatchObject({
      code: parkTypeFixtures.stateHikingArea.typeCode,
      name: parkTypeFixtures.stateHikingArea.name,
      slug: parkTypeFixtures.stateHikingArea.slug
    });
  });

  it('falls back to null when www contains an invalid url', () => {
    const mapped = mapLipasPark(
      createLipasPark({
        www: 'https://www.rauma.fi › Koe kaupunki › Meri ja saaristo › Saariston retkeilyreitit'
      })
    );

    expect(mapped.parkUrl).toBeNull();
  });
});
