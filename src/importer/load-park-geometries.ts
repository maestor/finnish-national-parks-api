import { inArray, sql } from 'drizzle-orm';
import type { DbClient } from '../db/database.js';
import { parks } from '../db/schema.js';

export const parkGeometryBytes = sql<number>`length(cast(${parks.boundaryGeojson} as blob))`;

const MAX_GEOMETRY_BATCH_BYTES = 2 * 1024 * 1024;
const MAX_GEOMETRY_BATCH_ROWS = 50;

export const loadParkGeometries = async (
  database: DbClient,
  metadata: { id: number; geometryBytes: number }[]
) => {
  const geometries = new Map<number, string>();
  let ids: number[] = [];
  let bytes = 0;
  const flushGeometryBatch = async () => {
    const rows = await database
      .select({ id: parks.id, geometry: parks.boundaryGeojson })
      .from(parks)
      .where(inArray(parks.id, ids));
    for (const row of rows) geometries.set(row.id, row.geometry);
    ids = [];
    bytes = 0;
  };
  for (const park of metadata) {
    if (
      ids.length > 0 &&
      (ids.length === MAX_GEOMETRY_BATCH_ROWS ||
        bytes + park.geometryBytes > MAX_GEOMETRY_BATCH_BYTES)
    ) {
      await flushGeometryBatch();
    }
    ids.push(park.id);
    bytes += park.geometryBytes;
  }
  if (ids.length > 0) await flushGeometryBatch();
  return geometries;
};
