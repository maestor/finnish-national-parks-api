import { and, eq, ne, sql } from 'drizzle-orm';

import type { Database } from '../db/database.js';
import { parks } from '../db/schema.js';
import { getLipasBoundaryCorrection } from './map-lipas-park.js';
import { reconcileTrailAreas } from './reconcile-trail-areas.js';

export const applyLipasBoundaryCorrections = async (
  database: Database,
  lipasIds: number[],
  timestamp = new Date().toISOString()
) => {
  const corrections = lipasIds.map((lipasId) => {
    const correction = getLipasBoundaryCorrection(lipasId);
    if (!correction) throw new Error(`No reviewed boundary for LIPAS ID ${lipasId}.`);
    return { lipasId, ...correction };
  });

  return database.transaction(async (tx) => {
    const changedSlugs: string[] = [];
    for (const { lipasId, boundaryGeoJson, boundingBox, markerPoint } of corrections) {
      const boundaryGeojson = JSON.stringify(boundaryGeoJson);
      const replaceMarker = sql`${parks.markerLat} IS ${parks.importedMarkerLat}
        AND ${parks.markerLon} IS ${parks.importedMarkerLon}`;
      const updated = await tx
        .update(parks)
        .set({
          boundaryGeojson,
          bboxMaxLat: boundingBox.maxLat,
          bboxMaxLon: boundingBox.maxLon,
          bboxMinLat: boundingBox.minLat,
          bboxMinLon: boundingBox.minLon,
          importedMarkerLat: markerPoint.lat,
          importedMarkerLon: markerPoint.lon,
          markerLat: sql`CASE WHEN ${replaceMarker} THEN ${markerPoint.lat} ELSE ${parks.markerLat} END`,
          markerLon: sql`CASE WHEN ${replaceMarker} THEN ${markerPoint.lon} ELSE ${parks.markerLon} END`,
          updatedAt: timestamp
        })
        .where(
          and(
            eq(parks.lipasId, lipasId),
            eq(parks.managedByLipasImport, true),
            ne(parks.boundaryGeojson, boundaryGeojson)
          )
        )
        .returning({ slug: parks.slug });

      changedSlugs.push(...updated.map(({ slug }) => slug));
    }

    if (!changedSlugs.length) return { changedSlugs, publicTrailSlugs: [] };
    const report = await reconcileTrailAreas(tx, timestamp);
    return { changedSlugs, publicTrailSlugs: report.newlyHiddenPublicSlugs };
  });
};
