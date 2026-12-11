import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Database } from '../../src/db/database.js';
import type { GeoJsonFeatureCollection } from '../../src/importer/geometry.js';
import type {
  TripPlannerParkCandidate,
  TripPlannerProvider
} from '../../src/trip-planner/types.js';

const listTripPlannerCandidateParks = vi.fn();

vi.mock('../../src/db/repositories.js', () => ({
  listTripPlannerCandidateParks
}));

const { TripPlannerError, createTripPlannerService } = await import(
  '../../src/trip-planner/search.js'
);

const routeGeometry: GeoJsonFeatureCollection = {
  features: [
    {
      geometry: {
        coordinates: [
          [24, 60],
          [24.2, 60]
        ],
        type: 'LineString'
      },
      type: 'Feature'
    }
  ],
  type: 'FeatureCollection'
};

const longRouteGeometry: GeoJsonFeatureCollection = {
  features: [
    {
      geometry: {
        coordinates: [
          [24, 60],
          [27, 60]
        ],
        type: 'LineString'
      },
      type: 'Feature'
    }
  ],
  type: 'FeatureCollection'
};

const createCandidate = (
  overrides: Partial<TripPlannerParkCandidate> = {}
): TripPlannerParkCandidate => ({
  address: 'Testitie 1, 00100 Helsinki',
  boundingBox: {
    maxLat: 60.01,
    maxLon: 24.05,
    minLat: 59.99,
    minLon: 24.02
  },
  boundaryGeoJson: {
    features: [
      {
        geometry: {
          coordinates: [
            [
              [24.02, 59.99],
              [24.05, 59.99],
              [24.05, 60.01],
              [24.02, 60.01],
              [24.02, 59.99]
            ]
          ],
          type: 'Polygon'
        },
        type: 'Feature'
      }
    ],
    type: 'FeatureCollection'
  },
  category: {
    name: 'Ulkoilu-/virkistysalue',
    slug: 'outdoor-recreation-area'
  },
  locationLabel: 'Testitie 1',
  markerPoint: {
    lat: 60,
    lon: 24.03
  },
  name: 'A Park',
  postalCode: '00100',
  postalOffice: 'Helsinki',
  slug: 'a-park',
  type: {
    code: 103,
    id: 103,
    name: 'Ulkoilu-/virkistysalue',
    slug: 'outdoor-recreation-area'
  },
  visitedSummary: {
    lastVisitedOn: null,
    visitCount: 0,
    visited: false
  },
  ...overrides
});

const createTrailCandidate = (
  overrides: Partial<TripPlannerParkCandidate> = {}
): TripPlannerParkCandidate =>
  createCandidate({
    category: {
      name: 'Polut/Reitit',
      slug: 'trails-and-routes'
    },
    type: {
      code: 4404,
      id: 4404,
      name: 'Luontopolku',
      slug: 'nature-trail'
    },
    ...overrides
  });

const createProvider = (overrides: Partial<TripPlannerProvider> = {}): TripPlannerProvider => ({
  geocode: vi.fn(async (query: string) => ({
    coordinate: query === 'Origin' ? { lat: 60, lon: 24 } : { lat: 60, lon: 24.2 },
    displayName: `${query} label`,
    label: `${query} label`
  })),
  route: vi.fn(async () => ({
    boundingBox: {
      maxLat: 60.01,
      maxLon: 24.2,
      minLat: 59.99,
      minLon: 24
    },
    distanceMeters: 12_345,
    durationSeconds: 1_234,
    geometry: routeGeometry,
    mode: 'drive' as const
  })),
  suggest: vi.fn(async (query: string) => [
    {
      coordinate: { lat: 60.1699, lon: 24.9384 },
      displayName: `${query} label`,
      label: `${query} label`
    }
  ]),
  ...overrides
});

const createDeferred = <T>() => {
  let reject!: (reason?: unknown) => void;
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    reject = promiseReject;
    resolve = promiseResolve;
  });

  return {
    promise,
    reject,
    resolve
  };
};

describe('trip planner service', () => {
  beforeEach(() => {
    listTripPlannerCandidateParks.mockReset();
  });

  it('returns provider suggestions unchanged for valid suggestion queries', async () => {
    const suggest = vi.fn(async () => [
      {
        coordinate: { lat: 60.1699, lon: 24.9384 },
        displayName: 'Helsinki, Finland',
        label: 'Helsinki, Finland'
      },
      {
        coordinate: { lat: 60.2055, lon: 24.6559 },
        displayName: 'Espoo, Finland',
        label: 'Espoo, Finland'
      }
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        suggest
      })
    });

    await expect(service.suggest('He')).resolves.toEqual([
      {
        coordinate: { lat: 60.1699, lon: 24.9384 },
        displayName: 'Helsinki, Finland',
        label: 'Helsinki, Finland'
      },
      {
        coordinate: { lat: 60.2055, lon: 24.6559 },
        displayName: 'Espoo, Finland',
        label: 'Espoo, Finland'
      }
    ]);
    expect(suggest).toHaveBeenCalledWith('He');
  });

  it('builds a merged round trip route across multiple waypoints', async () => {
    const route = vi
      .fn()
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 61,
          maxLon: 25,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 10_000,
        durationSeconds: 900,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [24, 60],
                  [25, 61]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      })
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 62,
          maxLon: 26,
          minLat: 61,
          minLon: 25
        },
        distanceMeters: 20_000,
        durationSeconds: 1_800,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [25, 61],
                  [26, 62]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      })
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 62,
          maxLon: 26,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 30_000,
        durationSeconds: 2_700,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [26, 62],
                  [24, 60]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      });
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route
      })
    });

    const result = await service.buildRoundTripRoute?.({
      mode: 'drive',
      waypoints: [
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        },
        {
          coordinate: { lat: 61, lon: 25 },
          displayName: 'Midpoint',
          label: 'Midpoint'
        },
        {
          coordinate: { lat: 62, lon: 26 },
          displayName: 'Destination',
          label: 'Destination'
        },
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        }
      ]
    });

    expect(result).toEqual({
      distanceMeters: 60_000,
      durationSeconds: 5_400,
      geometry: {
        coordinates: [
          [24, 60],
          [25, 61],
          [26, 62],
          [24, 60]
        ],
        type: 'LineString'
      },
      returnsToStart: true,
      waypointCount: 4
    });
    expect(route).toHaveBeenCalledTimes(3);
  });

  it('ignores consecutive duplicate round trip waypoints', async () => {
    const route = vi
      .fn()
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 62,
          maxLon: 26,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 20_000,
        durationSeconds: 1_800,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [24, 60],
                  [26, 62]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      })
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 62,
          maxLon: 26,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 30_000,
        durationSeconds: 2_700,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [26, 62],
                  [24, 60]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      });
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route
      })
    });

    const result = await service.buildRoundTripRoute?.({
      mode: 'drive',
      waypoints: [
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        },
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start duplicate',
          label: 'Start duplicate'
        },
        {
          coordinate: { lat: 62, lon: 26 },
          displayName: 'Destination',
          label: 'Destination'
        },
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        }
      ]
    });

    expect(route.mock.calls).toEqual([
      [
        {
          destination: { lat: 62, lon: 26 },
          mode: 'drive',
          origin: { lat: 60, lon: 24 }
        }
      ],
      [
        {
          destination: { lat: 60, lon: 24 },
          mode: 'drive',
          origin: { lat: 62, lon: 26 }
        }
      ]
    ]);
    expect(result).toEqual({
      distanceMeters: 50_000,
      durationSeconds: 4_500,
      geometry: {
        coordinates: [
          [24, 60],
          [26, 62],
          [24, 60]
        ],
        type: 'LineString'
      },
      returnsToStart: true,
      waypointCount: 3
    });
  });

  it('returns null for round trip routing with fewer than two waypoints', async () => {
    const route = vi.fn();
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route
      })
    });

    await expect(
      service.buildRoundTripRoute?.({
        mode: 'drive',
        waypoints: [
          {
            coordinate: { lat: 60, lon: 24 },
            displayName: 'Start',
            label: 'Start'
          }
        ]
      })
    ).resolves.toBeNull();
    expect(route).not.toHaveBeenCalled();
  });

  it('returns null for round trip routing when a leg cannot be simplified into a line', async () => {
    const polygonOnlyGeometry: GeoJsonFeatureCollection = {
      features: [
        {
          geometry: {
            coordinates: [
              [
                [24, 60],
                [25, 60],
                [25, 61],
                [24, 60]
              ]
            ],
            type: 'Polygon'
          },
          type: 'Feature'
        }
      ],
      type: 'FeatureCollection'
    };
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => ({
          boundingBox: {
            maxLat: 61,
            maxLon: 25,
            minLat: 60,
            minLon: 24
          },
          distanceMeters: 10_000,
          durationSeconds: 900,
          geometry: polygonOnlyGeometry,
          mode: 'drive' as const
        }))
      })
    });

    await expect(
      service.buildRoundTripRoute?.({
        mode: 'drive',
        waypoints: [
          {
            coordinate: { lat: 60, lon: 24 },
            displayName: 'Start',
            label: 'Start'
          },
          {
            coordinate: { lat: 61, lon: 25 },
            displayName: 'Stop',
            label: 'Stop'
          }
        ]
      })
    ).rejects.toMatchObject({
      code: 'route_not_found',
      message: 'Driving route could not be displayed from Start to Stop.',
      routeFailure: {
        destination: {
          displayName: 'Stop',
          label: 'Stop'
        },
        origin: {
          displayName: 'Start',
          label: 'Start'
        },
        waypointIndex: 1
      },
      status: 422
    });
  });

  it('returns route_not_found for round trip routing when any leg cannot be routed', async () => {
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi
          .fn()
          .mockResolvedValueOnce({
            boundingBox: {
              maxLat: 61,
              maxLon: 25,
              minLat: 60,
              minLon: 24
            },
            distanceMeters: 10_000,
            durationSeconds: 900,
            geometry: routeGeometry,
            mode: 'drive' as const
          })
          .mockResolvedValueOnce(null)
      })
    });

    await expect(
      service.buildRoundTripRoute?.({
        mode: 'drive',
        waypoints: [
          {
            coordinate: { lat: 60, lon: 24 },
            displayName: 'Start',
            label: 'Start'
          },
          {
            coordinate: { lat: 61, lon: 25 },
            displayName: 'Stop',
            label: 'Stop'
          },
          {
            coordinate: { lat: 60, lon: 24 },
            displayName: 'Start',
            label: 'Start'
          }
        ]
      })
    ).rejects.toMatchObject({
      code: 'route_not_found',
      message: 'Driving route could not be found from Stop to Start.',
      routeFailure: {
        destination: {
          displayName: 'Start',
          label: 'Start'
        },
        origin: {
          displayName: 'Stop',
          label: 'Stop'
        },
        waypointIndex: 2
      },
      status: 422
    });
  });

  it('falls back to a destination geocode when a waypoint marker is not drive-routable', async () => {
    const geocode = vi.fn(async (query: string) => {
      if (query === 'Stop address') {
        return {
          coordinate: { lat: 61.2, lon: 25.2 },
          displayName: 'Stop address',
          label: 'Stop address'
        };
      }

      return null;
    });
    const route = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 61.2,
          maxLon: 25.2,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 15_000,
        durationSeconds: 1_200,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [24, 60],
                  [25.2, 61.2]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      })
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 61.2,
          maxLon: 25.2,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 16_000,
        durationSeconds: 1_300,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [25.2, 61.2],
                  [24, 60]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      });
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode,
        route
      })
    });

    const result = await service.buildRoundTripRoute?.({
      mode: 'drive',
      waypoints: [
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        },
        {
          coordinate: { lat: 61, lon: 25 },
          displayName: 'Stop',
          label: 'Stop',
          routeFallbackQueries: ['Stop address']
        },
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        }
      ]
    });

    expect(geocode).toHaveBeenCalledWith('Stop address');
    expect(route.mock.calls).toEqual([
      [
        {
          destination: { lat: 61, lon: 25 },
          mode: 'drive',
          origin: { lat: 60, lon: 24 }
        }
      ],
      [
        {
          destination: { lat: 61.2, lon: 25.2 },
          mode: 'drive',
          origin: { lat: 60, lon: 24 }
        }
      ],
      [
        {
          destination: { lat: 60, lon: 24 },
          mode: 'drive',
          origin: { lat: 61.2, lon: 25.2 }
        }
      ]
    ]);
    expect(result).toEqual({
      distanceMeters: 31_000,
      durationSeconds: 2_500,
      geometry: {
        coordinates: [
          [24, 60],
          [25.2, 61.2],
          [24, 60]
        ],
        type: 'LineString'
      },
      returnsToStart: true,
      waypointCount: 3
    });
  });

  it('wraps unexpected round trip provider failures as provider_unavailable errors', async () => {
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => {
          throw new Error('provider down');
        })
      })
    });

    await expect(
      service.buildRoundTripRoute?.({
        mode: 'drive',
        waypoints: [
          {
            coordinate: { lat: 60, lon: 24 },
            displayName: 'Start',
            label: 'Start'
          },
          {
            coordinate: { lat: 61, lon: 25 },
            displayName: 'Stop',
            label: 'Stop'
          }
        ]
      })
    ).rejects.toMatchObject({
      code: 'provider_unavailable',
      message: 'Trip planner provider is unavailable.',
      status: 503
    });
  });

  it('rethrows existing trip planner errors from round trip routing unchanged', async () => {
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => {
          throw new TripPlannerError(
            'provider_unavailable',
            'Trip planner provider is unavailable.',
            503
          );
        })
      })
    });

    await expect(
      service.buildRoundTripRoute?.({
        mode: 'drive',
        waypoints: [
          {
            coordinate: { lat: 60, lon: 24 },
            displayName: 'Start',
            label: 'Start'
          },
          {
            coordinate: { lat: 61, lon: 25 },
            displayName: 'Stop',
            label: 'Stop'
          }
        ]
      })
    ).rejects.toMatchObject({
      code: 'provider_unavailable',
      message: 'Trip planner provider is unavailable.',
      status: 503
    });
  });

  it('returns default and max distance metadata for route search', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.maxDistanceKm).toBe(25);
    expect(result.defaultDistanceKm).toBe(13);
  });

  it('caps the route-based default distance by the requested max distance', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      maxDistanceKm: 10,
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.maxDistanceKm).toBe(10);
    expect(result.defaultDistanceKm).toBe(10);
  });

  it('wraps provider failures from suggestions as provider_unavailable errors', async () => {
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        suggest: vi.fn(async () => {
          throw new Error('provider down');
        })
      })
    });

    await expect(service.suggest('He')).rejects.toMatchObject({
      code: 'provider_unavailable',
      message: 'Trip planner provider is unavailable.',
      status: 503
    });
  });

  it('rethrows existing trip planner errors from suggestions unchanged', async () => {
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        suggest: vi.fn(async () => {
          throw new TripPlannerError(
            'trip_planner_not_configured',
            'Trip planner is not configured.',
            503
          );
        })
      })
    });

    await expect(service.suggest('He')).rejects.toMatchObject({
      code: 'trip_planner_not_configured',
      message: 'Trip planner is not configured.',
      status: 503
    });
  });

  it('starts origin and destination geocoding in parallel', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const originDeferred = createDeferred<{
      coordinate: { lat: number; lon: number };
      displayName: string;
      label: string;
    } | null>();
    const destinationDeferred = createDeferred<{
      coordinate: { lat: number; lon: number };
      displayName: string;
      label: string;
    } | null>();
    const geocode = vi.fn((query: string) => {
      return query === 'Origin' ? originDeferred.promise : destinationDeferred.promise;
    });
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode
      })
    });

    const searchPromise = service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    await Promise.resolve();

    expect(geocode.mock.calls).toEqual([['Origin'], ['Destination']]);

    originDeferred.resolve({
      coordinate: { lat: 60, lon: 24 },
      displayName: 'Origin label',
      label: 'Origin label'
    });
    destinationDeferred.resolve({
      coordinate: { lat: 60, lon: 24.2 },
      displayName: 'Destination label',
      label: 'Destination label'
    });

    await expect(searchPromise).resolves.toMatchObject({
      destination: {
        displayName: 'Destination label',
        label: 'Destination label'
      },
      origin: {
        displayName: 'Origin label',
        label: 'Origin label'
      }
    });
  });

  it('resolves known park names from the local catalog before provider geocoding', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        markerPoint: {
          lat: 63.9117535,
          lon: 23.0120755
        },
        name: 'Kokkolan kansallinen kaupunkipuisto',
        slug: 'kokkolan-kansallinen-kaupunkipuisto'
      }),
      createCandidate({
        markerPoint: {
          lat: 64.2392903,
          lon: 23.81604485
        },
        name: 'Kalajoen hiekkasarkat',
        slug: 'kalajoen-hiekkasarkat'
      })
    ]);
    const geocode = vi.fn(async (_query: string) => null);
    const route = vi.fn(async () => ({
      boundingBox: {
        maxLat: 64.2392903,
        maxLon: 23.81604485,
        minLat: 63.9117535,
        minLon: 23.0120755
      },
      distanceMeters: 95_000,
      durationSeconds: 5_400,
      geometry: routeGeometry,
      mode: 'drive' as const
    }));
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode,
        route
      })
    });

    const result = await service.search({
      destinationQuery: 'Kokkolan kansallinen kaupunkipuisto',
      mode: 'drive',
      originQuery: 'Kalajoen hiekkasarkat'
    });

    expect(geocode).not.toHaveBeenCalled();
    expect(route).toHaveBeenCalledWith({
      destination: {
        lat: 63.9117535,
        lon: 23.0120755
      },
      mode: 'drive',
      origin: {
        lat: 64.2392903,
        lon: 23.81604485
      }
    });
    expect(result.origin).toEqual({
      coordinate: {
        lat: 64.2392903,
        lon: 23.81604485
      },
      displayName: 'Kalajoen hiekkasarkat',
      label: 'Kalajoen hiekkasarkat'
    });
    expect(result.destination).toEqual({
      coordinate: {
        lat: 63.9117535,
        lon: 23.0120755
      },
      displayName: 'Kokkolan kansallinen kaupunkipuisto',
      label: 'Kokkolan kansallinen kaupunkipuisto'
    });
  });

  it('resolves known park slugs from the local catalog before provider geocoding', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        markerPoint: {
          lat: 63.9117535,
          lon: 23.0120755
        },
        name: 'Kokkolan puisto',
        slug: 'kokkolan-kansallinen-kaupunkipuisto'
      }),
      createCandidate({
        markerPoint: {
          lat: 64.2392903,
          lon: 23.81604485
        },
        name: 'Kalajoen puisto',
        slug: 'kalajoen-hiekkasarkat'
      })
    ]);
    const geocode = vi.fn(async (_query: string) => null);
    const route = vi.fn(async () => ({
      boundingBox: {
        maxLat: 64.2392903,
        maxLon: 23.81604485,
        minLat: 63.9117535,
        minLon: 23.0120755
      },
      distanceMeters: 95_000,
      durationSeconds: 5_400,
      geometry: routeGeometry,
      mode: 'drive' as const
    }));
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode,
        route
      })
    });

    const result = await service.search({
      destinationQuery: 'kokkolan-kansallinen-kaupunkipuisto',
      mode: 'drive',
      originQuery: 'kalajoen-hiekkasarkat'
    });

    expect(geocode).not.toHaveBeenCalled();
    expect(result.origin.label).toBe('Kalajoen puisto');
    expect(result.destination.label).toBe('Kokkolan puisto');
  });

  it('resolves known park location labels from the local catalog before provider geocoding', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        locationLabel: 'Kokkolan vierailukeskus',
        markerPoint: {
          lat: 63.9117535,
          lon: 23.0120755
        },
        name: 'Kokkolan puisto',
        slug: 'kokkolan-kansallinen-kaupunkipuisto'
      }),
      createCandidate({
        locationLabel: 'Kalajoen hiekkasarkkien pysakointi',
        markerPoint: {
          lat: 64.2392903,
          lon: 23.81604485
        },
        name: 'Kalajoen puisto',
        slug: 'kalajoen-hiekkasarkat'
      })
    ]);
    const geocode = vi.fn(async (_query: string) => null);
    const route = vi.fn(async () => ({
      boundingBox: {
        maxLat: 64.2392903,
        maxLon: 23.81604485,
        minLat: 63.9117535,
        minLon: 23.0120755
      },
      distanceMeters: 95_000,
      durationSeconds: 5_400,
      geometry: routeGeometry,
      mode: 'drive' as const
    }));
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode,
        route
      })
    });

    const result = await service.search({
      destinationQuery: 'Kokkolan vierailukeskus',
      mode: 'drive',
      originQuery: 'Kalajoen hiekkasarkkien pysakointi'
    });

    expect(geocode).not.toHaveBeenCalled();
    expect(result.origin.label).toBe('Kalajoen puisto');
    expect(result.destination.label).toBe('Kokkolan puisto');
  });

  it('searches nearby parks around the origin without routing and returns a map-ready search area', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createTrailCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.001,
          maxLon: 24.07,
          minLat: 59.999,
          minLon: 24.05
        },
        name: 'Nearby Trail',
        slug: 'nearby-trail'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.02,
          maxLon: 24.16,
          minLat: 60.01,
          minLon: 24.12
        },
        name: 'National Park Nearby',
        slug: 'national-park-nearby',
        type: {
          code: 111,
          id: 111,
          name: 'Kansallispuisto',
          slug: 'national-park'
        }
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.01,
          maxLon: 24.23,
          minLat: 59.99,
          minLon: 24.2
        },
        name: 'Visited Nearby Area',
        slug: 'visited-nearby-area',
        visitedSummary: {
          lastVisitedOn: '2026-07-10',
          visitCount: 1,
          visited: true
        }
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.01,
          maxLon: 24.5,
          minLat: 59.99,
          minLon: 24.45
        },
        name: 'Far Away Area',
        slug: 'far-away-area'
      })
    ]);
    const route = vi.fn();
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route
      })
    });

    const result = await service.searchNearby({
      originQuery: 'Origin'
    });

    expect(route).not.toHaveBeenCalled();
    expect(result.origin).toEqual({
      coordinate: { lat: 60, lon: 24 },
      displayName: 'Origin label',
      label: 'Origin label'
    });
    expect(result.defaultDistanceKm).toBe(10);
    expect(result.maxDistanceKm).toBe(25);
    expect(result.searchArea.center).toEqual({ lat: 60, lon: 24 });
    expect(result.searchArea.maxDistanceKm).toBe(25);
    expect(result.searchArea.boundingBox.minLat).toBeLessThan(59.8);
    expect(result.searchArea.boundingBox.maxLat).toBeGreaterThan(60.2);
    expect(result.parks.map((park) => park.slug)).toEqual([
      'national-park-nearby',
      'nearby-trail',
      'visited-nearby-area'
    ]);
    expect(result.parks[0]?.distanceFromOriginKm).toBeGreaterThan(6);
    expect(result.parks[1]?.distanceFromOriginKm).toBeLessThan(4);
    expect(result.parks[2]?.distanceFromOriginKm).toBeGreaterThan(10);
  });

  it('sorts nearby same-group parks by shorter origin distance before name', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.02,
          maxLon: 24.2,
          minLat: 60.01,
          minLon: 24.18
        },
        name: 'Far Nearby Area',
        slug: 'far-nearby-area'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.005,
          maxLon: 24.08,
          minLat: 60.001,
          minLon: 24.06
        },
        name: 'Near Nearby Area',
        slug: 'near-nearby-area'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.searchNearby({
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual(['near-nearby-area', 'far-nearby-area']);
    expect(result.parks[0]?.distanceFromOriginKm).toBeLessThan(
      result.parks[1]?.distanceFromOriginKm ?? 0
    );
  });

  it('filters nearby parks by exact distance and breaks rounded ties by name', async () => {
    listTripPlannerCandidateParks.mockResolvedValue(
      [
        { minLon: 24.053, name: 'Zulu', slug: 'closer' },
        { minLon: 24.0535, name: 'Bravo', slug: 'farther' },
        { minLon: 24.055, name: 'Alpha', slug: 'outside-cutoff' }
      ].map(({ minLon, name, slug }) =>
        createCandidate({
          boundaryGeoJson: null,
          boundingBox: { maxLat: 60.037, maxLon: minLon + 0.001, minLat: 60.036, minLon },
          name,
          slug
        })
      )
    );
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.searchNearby({ maxDistanceKm: 5, originQuery: 'Origin' });

    expect(
      result.parks.map(({ distanceFromOriginKm, slug }) => [slug, distanceFromOriginKm])
    ).toEqual([
      ['farther', 5],
      ['closer', 5]
    ]);
  });

  it('returns matching default and max distance metadata for nearby search', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.searchNearby({
      maxDistanceKm: 7,
      originQuery: 'Origin'
    });

    expect(result.maxDistanceKm).toBe(7);
    expect(result.defaultDistanceKm).toBe(7);
    expect(result.searchArea.maxDistanceKm).toBe(7);
  });

  it('groups unvisited areas first, then unvisited trails, then visited results', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createTrailCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.005,
          maxLon: 24.12,
          minLat: 60.001,
          minLon: 24.1
        },
        name: 'Trail First By Distance',
        slug: 'trail-first'
      }),
      createCandidate({
        name: 'A Park',
        slug: 'visited-park',
        visitedSummary: {
          lastVisitedOn: '2026-07-10',
          visitCount: 2,
          visited: true
        }
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.04,
          maxLon: 24.18,
          minLat: 60.03,
          minLon: 24.16
        },
        name: 'Far Area',
        slug: 'far-area'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.003,
          maxLon: 24.08,
          minLat: 60.001,
          minLon: 24.06
        },
        name: 'Near Area',
        slug: 'near-area'
      }),
      createTrailCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.006,
          maxLon: 24.19,
          minLat: 60.004,
          minLon: 24.17
        },
        name: 'Trail Second By Distance',
        slug: 'trail-second'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual([
      'near-area',
      'far-area',
      'trail-first',
      'trail-second',
      'visited-park'
    ]);
  });

  it('keeps national parks first and sorts other unvisited areas by distance', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.003,
          maxLon: 24.08,
          minLat: 60.001,
          minLon: 24.06
        },
        name: 'Nearby Outdoor Area',
        slug: 'nearby-outdoor-area'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.02,
          maxLon: 24.12,
          minLat: 60.01,
          minLon: 24.1
        },
        name: 'Far National Park',
        slug: 'far-national-park',
        type: {
          code: 111,
          id: 111,
          name: 'Kansallispuisto',
          slug: 'national-park'
        }
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.01,
          maxLon: 24.1,
          minLat: 60.008,
          minLon: 24.09
        },
        name: 'Mid Hiking Area',
        slug: 'mid-hiking-area',
        type: {
          code: 109,
          id: 109,
          name: 'Retkeilyalue',
          slug: 'hiking-area'
        }
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.005,
          maxLon: 24.09,
          minLat: 60.003,
          minLon: 24.08
        },
        name: 'Near Wilderness Area',
        slug: 'near-wilderness-area',
        type: {
          code: 110,
          id: 110,
          name: 'Erämaa-alue',
          slug: 'wilderness-area'
        }
      }),
      createTrailCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.006,
          maxLon: 24.19,
          minLat: 60.004,
          minLon: 24.17
        },
        name: 'Trail Result',
        slug: 'trail-result'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual([
      'far-national-park',
      'nearby-outdoor-area',
      'near-wilderness-area',
      'mid-hiking-area',
      'trail-result'
    ]);
  });

  it('excludes trails just outside the exact route cutoff even if they round to the limit', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createTrailCandidate({
        boundaryGeoJson: {
          features: [
            {
              geometry: {
                coordinates: [
                  [24.2, 60.0451],
                  [24.225, 60.0449]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        boundingBox: { maxLat: 60.0451, maxLon: 24.225, minLat: 60.0449, minLon: 24.2 },
        slug: 'trail-outside-corridor'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });
    const input = {
      destinationQuery: 'Destination',
      mode: 'drive' as const,
      originQuery: 'Origin'
    };

    const atCutoff = await service.search({ ...input, maxDistanceKm: 5 });
    const widerCorridor = await service.search({ ...input, maxDistanceKm: 6 });

    expect(atCutoff.parks).toEqual([]);
    expect(
      widerCorridor.parks.map(({ distanceFromRouteKm, slug }) => [slug, distanceFromRouteKm])
    ).toEqual([['trail-outside-corridor', 5]]);
  });

  it('applies stricter start-zone filtering only on long routes', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.14,
          maxLon: 24.12,
          minLat: 60.1,
          minLon: 24.08
        },
        markerPoint: {
          lat: 60.12,
          lon: 24.1
        },
        name: 'Start Zone Wide Detour',
        slug: 'start-zone-wide-detour'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.14,
          maxLon: 25.52,
          minLat: 60.1,
          minLon: 25.48
        },
        markerPoint: {
          lat: 60.12,
          lon: 25.5
        },
        name: 'Farther Along Route',
        slug: 'farther-along-route'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => ({
          boundingBox: {
            maxLat: 60,
            maxLon: 27,
            minLat: 60,
            minLon: 24
          },
          distanceMeters: 160_000,
          durationSeconds: 9_000,
          geometry: longRouteGeometry,
          mode: 'drive' as const
        }))
      })
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual(['farther-along-route']);
  });

  it('pushes remaining start-zone parks behind later route matches on long trips', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.05,
          maxLon: 24.07,
          minLat: 60.03,
          minLon: 24.05
        },
        markerPoint: {
          lat: 60.04,
          lon: 24.06
        },
        name: 'Start Zone Close Park',
        slug: 'start-zone-close-park'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.07,
          maxLon: 24.72,
          minLat: 60.05,
          minLon: 24.7
        },
        markerPoint: {
          lat: 60.06,
          lon: 24.71
        },
        name: 'Later Route Park',
        slug: 'later-route-park'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => ({
          boundingBox: {
            maxLat: 60,
            maxLon: 27,
            minLat: 60,
            minLon: 24
          },
          distanceMeters: 160_000,
          durationSeconds: 9_000,
          geometry: longRouteGeometry,
          mode: 'drive' as const
        }))
      })
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(
      result.parks.map(({ distanceFromRouteKm, slug }) => [slug, distanceFromRouteKm])
    ).toEqual([
      ['later-route-park', 5.6],
      ['start-zone-close-park', 3.3]
    ]);
  });

  it('breaks same-distance ties on long trips by earlier route progress before name', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.09,
          maxLon: 25.42,
          minLat: 60.07,
          minLon: 25.38
        },
        markerPoint: {
          lat: 60.08,
          lon: 25.4
        },
        name: 'Zulu Later Park',
        slug: 'zulu-later-park'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.09,
          maxLon: 24.82,
          minLat: 60.07,
          minLon: 24.78
        },
        markerPoint: {
          lat: 60.08,
          lon: 24.8
        },
        name: 'Alpha Earlier Park',
        slug: 'alpha-earlier-park'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => ({
          boundingBox: {
            maxLat: 60,
            maxLon: 27,
            minLat: 60,
            minLon: 24
          },
          distanceMeters: 160_000,
          durationSeconds: 9_000,
          geometry: longRouteGeometry,
          mode: 'drive' as const
        }))
      })
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual([
      'alpha-earlier-park',
      'zulu-later-park'
    ]);
    expect(result.parks[0]?.distanceFromRouteKm).toBe(result.parks[1]?.distanceFromRouteKm);
  });

  it('keeps current near-start behavior on shorter routes', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.06,
          maxLon: 24.12,
          minLat: 60.02,
          minLon: 24.08
        },
        markerPoint: {
          lat: 60.04,
          lon: 24.1
        },
        name: 'Short Trip Start Zone Park',
        slug: 'short-trip-start-zone-park'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.14,
          maxLon: 24.5,
          minLat: 60.1,
          minLon: 24.46
        },
        markerPoint: {
          lat: 60.12,
          lon: 24.48
        },
        name: 'Short Trip Later Park',
        slug: 'short-trip-later-park'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => ({
          boundingBox: {
            maxLat: 60,
            maxLon: 24.6,
            minLat: 60,
            minLon: 24
          },
          distanceMeters: 60_000,
          durationSeconds: 4_000,
          geometry: {
            features: [
              {
                geometry: {
                  coordinates: [[24, 60] as [number, number], [24.6, 60] as [number, number]],
                  type: 'LineString' as const
                },
                type: 'Feature' as const
              }
            ],
            type: 'FeatureCollection' as const
          },
          mode: 'drive' as const
        }))
      })
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual([
      'short-trip-start-zone-park',
      'short-trip-later-park'
    ]);
  });

  it('limits unvisited trails to the 10 nearest results', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.003,
          maxLon: 24.08,
          minLat: 60.001,
          minLon: 24.06
        },
        name: 'Area Result',
        slug: 'area-result'
      }),
      ...Array.from({ length: 12 }, (_, index) =>
        createTrailCandidate({
          boundaryGeoJson: null,
          boundingBox: {
            maxLat: 60.001 + (index + 1) * 0.002,
            maxLon: 24.06 + (index + 1) * 0.01,
            minLat: 60 + (index + 1) * 0.002,
            minLon: 24.05 + (index + 1) * 0.01
          },
          name: `Trail ${index + 1}`,
          slug: `trail-${index + 1}`
        })
      )
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual([
      'area-result',
      'trail-1',
      'trail-2',
      'trail-3',
      'trail-4',
      'trail-5',
      'trail-6',
      'trail-7',
      'trail-8',
      'trail-9',
      'trail-10'
    ]);
  });

  it('sorts same-distance trails by name inside the unvisited trail group', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createTrailCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.02,
          maxLon: 24.12,
          minLat: 60.01,
          minLon: 24.1
        },
        name: 'Zoo Trail',
        slug: 'zoo-trail'
      }),
      createTrailCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.02,
          maxLon: 24.12,
          minLat: 60.01,
          minLon: 24.1
        },
        name: 'Alpha Trail',
        slug: 'alpha-trail'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual(['alpha-trail', 'zoo-trail']);
    expect(result.parks[0]?.distanceFromRouteKm).toBe(result.parks[1]?.distanceFromRouteKm);
  });

  it('sorts same-distance areas by name inside the unvisited area group', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.02,
          maxLon: 24.12,
          minLat: 60.01,
          minLon: 24.1
        },
        name: 'Zoo Area',
        slug: 'zoo-area'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.02,
          maxLon: 24.12,
          minLat: 60.01,
          minLon: 24.1
        },
        name: 'Alpha Area',
        slug: 'alpha-area'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual(['alpha-area', 'zoo-area']);
    expect(result.parks[0]?.distanceFromRouteKm).toBe(result.parks[1]?.distanceFromRouteKm);
  });

  it('omits displayTypeName when it is missing and falls back to marker point distance', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundingBox: {
          maxLat: Number.POSITIVE_INFINITY,
          maxLon: Number.POSITIVE_INFINITY,
          minLat: Number.NEGATIVE_INFINITY,
          minLon: Number.NEGATIVE_INFINITY
        },
        boundaryGeoJson: null,
        displayTypeName: null,
        markerPoint: {
          lat: 60,
          lon: 24.01
        }
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks).toHaveLength(1);
    expect(result.parks[0]).not.toHaveProperty('displayTypeName');
    expect(result.parks[0]?.distanceFromRouteKm).toBe(0);
  });

  it('falls back to marker point distance for nearby search when bounds are not finite', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundingBox: {
          maxLat: Number.POSITIVE_INFINITY,
          maxLon: Number.POSITIVE_INFINITY,
          minLat: Number.NEGATIVE_INFINITY,
          minLon: Number.NEGATIVE_INFINITY
        },
        boundaryGeoJson: null,
        markerPoint: {
          lat: 60,
          lon: 24.01
        },
        slug: 'marker-fallback-nearby'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.searchNearby({
      originQuery: 'Origin'
    });

    expect(result.parks).toHaveLength(1);
    expect(result.parks[0]?.slug).toBe('marker-fallback-nearby');
    expect(result.parks[0]?.distanceFromOriginKm).toBeLessThan(1);
  });

  it('includes displayTypeName when it is present', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        displayTypeName: 'Retkikohde'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks[0]?.displayTypeName).toBe('Retkikohde');
  });

  it('returns map-ready route geometry and park bounding boxes', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundingBox: {
          maxLat: 60.01,
          maxLon: 24.05,
          minLat: 59.99,
          minLon: 24.02
        }
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => ({
          boundingBox: {
            maxLat: 60.01,
            maxLon: 24.2,
            minLat: 59.99,
            minLon: 24
          },
          distanceMeters: 12_345,
          durationSeconds: 1_234,
          geometry: {
            features: [
              {
                geometry: {
                  coordinates: [[24, 60] as [number, number], [24.1, 60] as [number, number]],
                  type: 'LineString' as const
                },
                type: 'Feature' as const
              },
              {
                geometry: {
                  coordinates: [[24.1, 60] as [number, number], [24.2, 60.01] as [number, number]],
                  type: 'LineString' as const
                },
                type: 'Feature' as const
              }
            ],
            type: 'FeatureCollection' as const
          },
          mode: 'drive' as const
        }))
      })
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.route).toEqual({
      boundingBox: {
        maxLat: 60.01,
        maxLon: 24.2,
        minLat: 59.99,
        minLon: 24
      },
      distanceMeters: 12_345,
      durationSeconds: 1_234,
      geometry: {
        coordinates: [
          [24, 60],
          [24.1, 60],
          [24.2, 60.01]
        ],
        type: 'LineString'
      },
      mode: 'drive'
    });
    expect(result.maxDistanceKm).toBe(25);
    expect(result.defaultDistanceKm).toBe(13);
    expect(result.parks[0]?.boundingBox).toEqual({
      maxLat: 60.01,
      maxLon: 24.05,
      minLat: 59.99,
      minLon: 24.02
    });
  });

  it('uses bounding box distance when geometry is missing but bounds are finite', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.01,
          maxLon: 24.07,
          minLat: 59.99,
          minLon: 24.03
        },
        markerPoint: {
          lat: 61,
          lon: 26
        }
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks[0]?.distanceFromRouteKm).toBe(0);
  });

  it('sorts same-visit-state parks by shorter distance before name', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.003,
          maxLon: 24.12,
          minLat: 60.001,
          minLon: 24.1
        },
        name: 'Near Park',
        slug: 'near-park'
      }),
      createCandidate({
        boundaryGeoJson: null,
        boundingBox: {
          maxLat: 60.06,
          maxLon: 24.19,
          minLat: 60.05,
          minLon: 24.17
        },
        name: 'Far Park',
        slug: 'far-park'
      })
    ]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    const result = await service.search({
      destinationQuery: 'Destination',
      mode: 'drive',
      originQuery: 'Origin'
    });

    expect(result.parks.map((park) => park.slug)).toEqual(['near-park', 'far-park']);
    expect(result.parks[0]?.distanceFromRouteKm).toBeLessThan(
      result.parks[1]?.distanceFromRouteKm ?? 0
    );
  });

  it('returns destination_not_found when the destination geocode misses', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const provider = createProvider({
      geocode: vi.fn(async (query: string) =>
        query === 'Destination'
          ? null
          : {
              coordinate: { lat: 60, lon: 24 },
              displayName: 'Origin label',
              label: 'Origin label'
            }
      )
    });
    const service = createTripPlannerService({
      database: {} as Database,
      provider
    });

    await expect(
      service.search({
        destinationQuery: 'Destination',
        mode: 'drive',
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'destination_not_found',
      status: 422
    });
  });

  it('returns origin_not_found when the nearby origin geocode misses', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode: vi.fn(async () => null)
      })
    });

    await expect(
      service.searchNearby({
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'origin_not_found',
      status: 422
    });
  });

  it('returns route_not_found when routing produces no path', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => null)
      })
    });

    await expect(
      service.search({
        destinationQuery: 'Destination',
        mode: 'drive',
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'route_not_found',
      status: 422
    });
  });

  it('returns route_not_found when routing geometry cannot produce a displayable line', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        route: vi.fn(async () => ({
          boundingBox: {
            maxLat: 60,
            maxLon: 24,
            minLat: 60,
            minLon: 24
          },
          distanceMeters: 12_345,
          durationSeconds: 1_234,
          geometry: {
            features: [
              {
                geometry: {
                  coordinates: [[24, 60] as [number, number], [24, 60] as [number, number]],
                  type: 'LineString' as const
                },
                type: 'Feature' as const
              }
            ],
            type: 'FeatureCollection' as const
          },
          mode: 'drive' as const
        }))
      })
    });

    await expect(
      service.search({
        destinationQuery: 'Destination',
        mode: 'drive',
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'route_not_found',
      status: 422
    });
  });

  it('skips duplicate fallback coordinates and keeps trying later fallback destinations', async () => {
    const geocode = vi
      .fn()
      .mockResolvedValueOnce({
        coordinate: { lat: 61, lon: 25 },
        displayName: 'Same stop',
        label: 'Same stop'
      })
      .mockResolvedValueOnce({
        coordinate: { lat: 61.1, lon: 25.1 },
        displayName: 'First fallback',
        label: 'First fallback'
      })
      .mockResolvedValueOnce({
        coordinate: { lat: 61.2, lon: 25.2 },
        displayName: 'Second fallback',
        label: 'Second fallback'
      });
    const route = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 61.2,
          maxLon: 25.2,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 18_000,
        durationSeconds: 1_400,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [24, 60],
                  [25.2, 61.2]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      })
      .mockResolvedValueOnce({
        boundingBox: {
          maxLat: 61.2,
          maxLon: 25.2,
          minLat: 60,
          minLon: 24
        },
        distanceMeters: 13_000,
        durationSeconds: 1_000,
        geometry: {
          features: [
            {
              geometry: {
                coordinates: [
                  [25.2, 61.2],
                  [24, 60]
                ],
                type: 'LineString'
              },
              type: 'Feature'
            }
          ],
          type: 'FeatureCollection'
        },
        mode: 'drive' as const
      });
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode,
        route
      })
    });

    const result = await service.buildRoundTripRoute?.({
      mode: 'drive',
      waypoints: [
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        },
        {
          coordinate: { lat: 61, lon: 25 },
          displayName: 'Stop',
          label: 'Stop',
          routeFallbackQueries: ['Same stop', 'First fallback', 'Second fallback']
        },
        {
          coordinate: { lat: 60, lon: 24 },
          displayName: 'Start',
          label: 'Start'
        }
      ]
    });

    expect(geocode.mock.calls).toEqual([['Same stop'], ['First fallback'], ['Second fallback']]);
    expect(route.mock.calls).toEqual([
      [
        {
          destination: { lat: 61, lon: 25 },
          mode: 'drive',
          origin: { lat: 60, lon: 24 }
        }
      ],
      [
        {
          destination: { lat: 61.1, lon: 25.1 },
          mode: 'drive',
          origin: { lat: 60, lon: 24 }
        }
      ],
      [
        {
          destination: { lat: 61.2, lon: 25.2 },
          mode: 'drive',
          origin: { lat: 60, lon: 24 }
        }
      ],
      [
        {
          destination: { lat: 60, lon: 24 },
          mode: 'drive',
          origin: { lat: 61.2, lon: 25.2 }
        }
      ]
    ]);
    expect(result).toEqual({
      distanceMeters: 31_000,
      durationSeconds: 2_400,
      geometry: {
        coordinates: [
          [24, 60],
          [25.2, 61.2],
          [24, 60]
        ],
        type: 'LineString'
      },
      returnsToStart: true,
      waypointCount: 3
    });
  });

  it('wraps unexpected provider errors as provider_unavailable', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode: vi.fn(async () => {
          throw new Error('boom');
        })
      })
    });

    await expect(
      service.search({
        destinationQuery: 'Destination',
        mode: 'drive',
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'provider_unavailable',
      status: 503
    });
  });

  it('wraps unexpected nearby provider errors as provider_unavailable', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode: vi.fn(async () => {
          throw new Error('boom');
        })
      })
    });

    await expect(
      service.searchNearby({
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'provider_unavailable',
      status: 503
    });
  });

  it('rejects unsupported travel modes defensively', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider()
    });

    await expect(
      service.search({
        destinationQuery: 'Destination',
        mode: 'walk' as never,
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'provider_unavailable',
      message: 'Unsupported travel mode.',
      status: 503
    });
    expect(listTripPlannerCandidateParks).not.toHaveBeenCalled();
  });

  it('preserves explicit TripPlannerError failures', async () => {
    listTripPlannerCandidateParks.mockResolvedValue([]);
    const service = createTripPlannerService({
      database: {} as Database,
      provider: createProvider({
        geocode: vi.fn(async () => {
          throw new TripPlannerError('origin_not_found', 'Origin was not found.', 422);
        })
      })
    });

    await expect(
      service.search({
        destinationQuery: 'Destination',
        mode: 'drive',
        originQuery: 'Origin'
      })
    ).rejects.toMatchObject({
      code: 'origin_not_found',
      status: 422
    });
  });
});
