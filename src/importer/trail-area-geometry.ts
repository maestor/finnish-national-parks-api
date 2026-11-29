import CoordinateFilter from 'jsts/org/locationtech/jts/geom/CoordinateFilter.js';
import type Geometry from 'jsts/org/locationtech/jts/geom/Geometry.js';
import GeometryFactory from 'jsts/org/locationtech/jts/geom/GeometryFactory.js';
import GeoJSONReader from 'jsts/org/locationtech/jts/io/GeoJSONReader.js';
import BoundaryOp from 'jsts/org/locationtech/jts/operation/BoundaryOp.js';
import OverlayOp from 'jsts/org/locationtech/jts/operation/overlay/OverlayOp.js';
import UnaryUnionOp from 'jsts/org/locationtech/jts/operation/union/UnaryUnionOp.js';
import IsValidOp from 'jsts/org/locationtech/jts/operation/valid/IsValidOp.js';
import proj4 from 'proj4';

import type {
  GeoJsonCoordinate,
  GeoJsonFeatureCollection,
  LineStringGeometry,
  PolygonGeometry
} from './geometry.js';

const wgs84ToTm35fin = proj4('WGS84', '+proj=utm +zone=35 +ellps=GRS80 +units=m +no_defs');
export const isValidWgs84Coordinate = (coordinate: GeoJsonCoordinate) =>
  Number.isFinite(coordinate[0]) &&
  Number.isFinite(coordinate[1]) &&
  coordinate[0] >= -180 &&
  coordinate[0] <= 180 &&
  coordinate[1] >= -90 &&
  coordinate[1] <= 90;
const project = (coordinate: GeoJsonCoordinate) => {
  if (!isValidWgs84Coordinate(coordinate)) throw new Error('Invalid WGS84 coordinate.');
  return wgs84ToTm35fin.forward(coordinate.slice(0, 2));
};
const reader = new GeoJSONReader(new GeometryFactory());

const projectGeometry = (geometry: Geometry) => {
  const projected = geometry.copy() as Geometry & {
    apply: (filter: {
      interfaces_: (typeof CoordinateFilter)[];
      filter: (coordinate: { x: number; y: number }) => void;
    }) => void;
  };
  projected.apply({
    interfaces_: [CoordinateFilter],
    filter: (coordinate) => {
      const transformed = project([coordinate.x, coordinate.y]);
      coordinate.x = transformed[0]!;
      coordinate.y = transformed[1]!;
    }
  });
  projected.geometryChanged();
  return projected;
};

const projectedLength = (geometry: Geometry) => projectGeometry(geometry).getLength();
export const projectedArea = (geometry: Geometry) => projectGeometry(geometry).getArea();

export const hasUsableLineLength = (line: LineStringGeometry) =>
  line.coordinates.some((point, index) => {
    const previous = line.coordinates[index - 1];
    return previous !== undefined && (point[0] !== previous[0] || point[1] !== previous[1]);
  });

const measureLines = (
  lines: LineStringGeometry[]
): { status: 'ok'; route: Geometry; routeMetres: number } | { status: 'invalid-line' } => {
  try {
    const lineGeometry = reader.read({
      type: 'GeometryCollection',
      geometries: lines.map((geometry) => ({
        type: 'LineString',
        coordinates: geometry.coordinates
      }))
    });
    const route = UnaryUnionOp.union(lineGeometry) as Geometry;
    const routeMetres = projectedLength(route);
    if (!Number.isFinite(routeMetres) || routeMetres <= 0) return { status: 'invalid-line' };
    return { status: 'ok', route, routeMetres };
  } catch {
    return { status: 'invalid-line' };
  }
};

export const measureTrailLengthKm = (trail: GeoJsonFeatureCollection): number | null => {
  const lines = trail.features.flatMap(({ geometry }) =>
    geometry.type === 'LineString' && hasUsableLineLength(geometry) ? [geometry] : []
  );
  const measurement = measureLines(lines);
  return measurement.status === 'ok' ? measurement.routeMetres / 1000 : null;
};

export const qualifiesTrailAreaOverlap = (ratio: number) => ratio + 1e-7 >= 0.1;

type Measurement =
  | { status: 'ok'; overlapMetres: number; routeMetres: number; ratio: number }
  | { status: 'missing-line' | 'invalid-line' | 'invalid-area' };

const unionAreaPolygons = (polygons: PolygonGeometry[]): Geometry | null => {
  if (
    polygons.some(({ coordinates }) =>
      coordinates.some((ring) => ring.some((coordinate) => !isValidWgs84Coordinate(coordinate)))
    )
  )
    return null;

  const areaGeometry = reader.read({
    type: 'GeometryCollection',
    geometries: polygons
  });
  for (let index = 0; index < areaGeometry.getNumGeometries(); index += 1) {
    if (!IsValidOp.isValid(areaGeometry.getGeometryN(index))) return null;
  }
  const areaUnion = UnaryUnionOp.union(areaGeometry);
  return areaUnion.getArea() <= 0 ? null : areaUnion;
};

const measureTrailAreaOverlapUsing =
  (readArea: (area: GeoJsonFeatureCollection, polygons: PolygonGeometry[]) => Geometry | null) =>
  (trail: GeoJsonFeatureCollection, area: GeoJsonFeatureCollection): Measurement => {
    const lineParts = trail.features.flatMap(({ geometry }) =>
      geometry.type === 'LineString' ? [geometry] : []
    );
    if (!lineParts.length) return { status: 'missing-line' };
    const lines = lineParts.filter(hasUsableLineLength);
    if (!lines.length) return { status: 'invalid-line' };
    const polygons = area.features.flatMap(({ geometry }) =>
      geometry.type === 'Polygon' ? [geometry] : []
    );
    if (!polygons.length) return { status: 'invalid-area' };

    const measurement = measureLines(lines);
    if (measurement.status !== 'ok') return measurement;
    const { route, routeMetres } = measurement;

    try {
      const areaUnion = readArea(area, polygons);
      if (!areaUnion) return { status: 'invalid-area' };
      const clipped = OverlayOp.intersection(route, areaUnion);
      const interior = OverlayOp.difference(clipped, BoundaryOp.getBoundary(areaUnion));
      const overlapMetres = Math.min(routeMetres, projectedLength(interior as Geometry));
      return { status: 'ok', overlapMetres, routeMetres, ratio: overlapMetres / routeMetres };
    } catch {
      return { status: 'invalid-area' };
    }
  };

export const measureTrailAreaOverlap = measureTrailAreaOverlapUsing((_, polygons) =>
  unionAreaPolygons(polygons)
);

export const createTrailAreaOverlapMeasurer = () => {
  const areaUnions = new WeakMap<GeoJsonFeatureCollection, Geometry | null>();

  return measureTrailAreaOverlapUsing((area, polygons) => {
    const cached = areaUnions.get(area);
    if (cached !== undefined) return cached;
    const areaUnion = unionAreaPolygons(polygons);
    areaUnions.set(area, areaUnion);
    return areaUnion;
  });
};
