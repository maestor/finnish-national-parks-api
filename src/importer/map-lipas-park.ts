import { z } from 'zod';
import { createParkSlug, normalizeParkUrl } from '../parks/park-normalization.js';
import {
  fitnessTrailLipasTypeCode,
  getSupportedParkTypeByCode,
  getSupportedParkTypeBySlug,
  hasMagnetByDefaultForTypeSlug,
  walkingTrailTypeCode
} from '../parks/park-types.js';
import type { BoundingBox, GeoJsonFeatureCollection } from './geometry.js';
import { deriveBoundingBox } from './geometry.js';
import boundaryCorrections from './lipas-boundary-corrections.json' with { type: 'json' };

const coordinateSchema = z.tuple([z.number(), z.number()]).rest(z.number());

const geometryPolygonSchema = z.object({
  coordinates: z.array(z.array(coordinateSchema)),
  type: z.literal('Polygon')
});

const geometryLineStringSchema = z.object({
  coordinates: z.array(coordinateSchema),
  type: z.literal('LineString')
});
const geometryMultiLineStringSchema = z.object({
  coordinates: z.array(z.array(coordinateSchema)),
  type: z.literal('MultiLineString')
});
const geometryMultiPolygonSchema = z.object({
  coordinates: z.array(z.array(z.array(coordinateSchema))),
  type: z.literal('MultiPolygon')
});

const lipasGeometrySchema = z.object({
  features: z.array(
    z.object({
      geometry: z.union([
        geometryPolygonSchema,
        geometryLineStringSchema,
        geometryMultiLineStringSchema,
        geometryMultiPolygonSchema
      ]),
      type: z.literal('Feature')
    })
  ),
  type: z.literal('FeatureCollection')
});

const boundaryCorrectionSchema = lipasGeometrySchema.extend({
  area_km2: z.number().positive().optional()
});

const lipasParkSchema = z.object({
  'construction-year': z.number().int().optional(),
  'event-date': z.string().datetime().optional(),
  'lipas-id': z.number().int(),
  admin: z.string(),
  comment: z.string().optional(),
  email: z.string().optional(),
  location: z.object({
    'postal-code': z.string().optional(),
    'postal-office': z.string().optional(),
    address: z.string().optional(),
    city: z
      .object({
        'city-code': z.number().int().optional()
      })
      .optional(),
    geometries: lipasGeometrySchema
  }),
  name: z.string().min(1),
  owner: z.string(),
  'phone-number': z.string().optional(),
  properties: z
    .object({
      'area-km2': z.number().optional(),
      'route-length-km': z.number().optional()
    })
    .passthrough()
    .optional(),
  status: z.string(),
  type: z.object({
    'type-code': z.number().int()
  }),
  www: z.string().optional()
});

export type LipasPark = z.infer<typeof lipasParkSchema>;

export type MappedPark = {
  areaKm2: number | null;
  lengthKm: number | null;
  boundingBox: BoundingBox;
  boundaryGeoJson: GeoJsonFeatureCollection;
  establishmentYear: number | null;
  hasMagnet: boolean;
  lipasId: number;
  locationLabel: string;
  parkUrl: string | null;
  markerPoint: {
    lat: number;
    lon: number;
  };
  municipalityCode: number | null;
  name: string;
  postalCode: string | null;
  postalOffice: string | null;
  sourceTypeCode: number;
  slug: string;
  sourceEventDate: string | null;
  type: {
    code: number;
    id: number;
    name: string;
    slug: string;
  };
};

export const multiUseAreaLipasTypeCode = 106;

const shouldPromoteToHikingArea = (park: LipasPark) => {
  const normalizedName = park.name.trim().toLowerCase();
  const typeCode = park.type['type-code'];

  return normalizedName.endsWith('retkeilyalue') && (typeCode === 103 || typeCode === 112);
};

const deriveLipasBoundary = (sourceGeometry: z.infer<typeof lipasGeometrySchema>) => {
  const hasMultipart = sourceGeometry.features.some(
    ({ geometry }) => geometry.type === 'MultiLineString' || geometry.type === 'MultiPolygon'
  );
  const boundaryGeoJson: GeoJsonFeatureCollection = hasMultipart
    ? {
        type: 'FeatureCollection',
        features: sourceGeometry.features.flatMap(({ geometry }) => {
          if (geometry.type === 'MultiLineString')
            return geometry.coordinates.map((coordinates) => ({
              type: 'Feature' as const,
              geometry: { type: 'LineString' as const, coordinates }
            }));
          if (geometry.type === 'MultiPolygon')
            return geometry.coordinates.map((coordinates) => ({
              type: 'Feature' as const,
              geometry: { type: 'Polygon' as const, coordinates }
            }));
          return [{ type: 'Feature' as const, geometry }];
        })
      }
    : (sourceGeometry as GeoJsonFeatureCollection);
  const boundingBox = deriveBoundingBox(boundaryGeoJson);

  return {
    boundaryGeoJson,
    boundingBox,
    markerPoint: {
      lat: (boundingBox.minLat + boundingBox.maxLat) / 2,
      lon: (boundingBox.minLon + boundingBox.maxLon) / 2
    }
  };
};

const correctedBoundaries = new Map(
  Object.entries(boundaryCorrections).map(([id, snapshot]) => {
    const { area_km2: areaKm2, ...geometry } = boundaryCorrectionSchema.parse(snapshot);
    return [Number(id), { ...deriveLipasBoundary(geometry), areaKm2 }] as const;
  })
);

export const getLipasBoundaryCorrection = (lipasId: number) => correctedBoundaries.get(lipasId);

export const mapLipasPark = (source: unknown): MappedPark => {
  const park = lipasParkSchema.parse(source);
  const sourceTypeCode = park.type['type-code'];
  const parkType = shouldPromoteToHikingArea(park)
    ? getSupportedParkTypeBySlug('hiking-area')
    : getSupportedParkTypeByCode(
        sourceTypeCode === multiUseAreaLipasTypeCode
          ? 103
          : sourceTypeCode === fitnessTrailLipasTypeCode
            ? walkingTrailTypeCode
            : sourceTypeCode
      );
  const correction = getLipasBoundaryCorrection(park['lipas-id']);
  const { boundaryGeoJson, boundingBox, markerPoint } =
    correction ?? deriveLipasBoundary(park.location.geometries);

  return {
    areaKm2: correction?.areaKm2 ?? park.properties?.['area-km2'] ?? null,
    lengthKm: park.properties?.['route-length-km'] ?? null,
    boundaryGeoJson,
    boundingBox,
    markerPoint,
    establishmentYear: park['construction-year'] ?? null,
    hasMagnet: hasMagnetByDefaultForTypeSlug(parkType.slug),
    lipasId: park['lipas-id'],
    locationLabel: park.location.address ?? park.location['postal-office'] ?? park.name,
    parkUrl: normalizeParkUrl(park.www),
    municipalityCode: park.location.city?.['city-code'] ?? null,
    name: park.name,
    postalCode: park.location['postal-code'] ?? null,
    postalOffice: park.location['postal-office'] ?? null,
    sourceTypeCode,
    slug: createParkSlug(park.name),
    sourceEventDate: park['event-date'] ?? null,
    type: parkType
  };
};
