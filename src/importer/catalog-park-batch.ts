import type { DbClient } from '../db/database.js';
import { type UpsertCatalogParkInput, upsertCatalogParks } from '../db/repositories.js';

const MAX_ROWS = 10;
const MAX_GEOMETRY_BYTES = 1024 * 1024;

export const createCatalogParkBatch = (database: DbClient) => {
  let rows: UpsertCatalogParkInput[] = [];
  let bytes = 0;
  const flush = async () => {
    if (!rows.length) return;
    await upsertCatalogParks(database, rows);
    rows = [];
    bytes = 0;
  };

  return {
    add: async (park: UpsertCatalogParkInput) => {
      const geometryBytes = Buffer.byteLength(park.boundaryGeojson);
      if (rows.length === MAX_ROWS || (rows.length && bytes + geometryBytes > MAX_GEOMETRY_BYTES))
        await flush();
      rows.push(park);
      bytes += geometryBytes;
    },
    flush,
    get full() {
      return rows.length === MAX_ROWS;
    }
  };
};
