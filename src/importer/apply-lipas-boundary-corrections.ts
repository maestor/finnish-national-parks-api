import { and, eq, ne, or, sql } from 'drizzle-orm';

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
    const catalogWritingStartedAt = performance.now();
    const changedSlugs: string[] = [];
    for (const { lipasId, boundaryGeoJson, boundingBox, markerPoint, areaKm2 } of corrections) {
      const boundaryGeojson = JSON.stringify(boundaryGeoJson);
      const importedArea = sql`coalesce(${areaKm2 ?? null}, ${parks.importedAreaKm2})`;
      const replaceMarker = sql`${parks.markerLat} IS ${parks.importedMarkerLat}
        AND ${parks.markerLon} IS ${parks.importedMarkerLon}`;
      const updated = await tx
        .update(parks)
        .set({
          areaKm2: sql`CASE WHEN ${parks.areaKm2} IS ${parks.importedAreaKm2}
            THEN ${importedArea} ELSE ${parks.areaKm2} END`,
          importedAreaKm2: importedArea,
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
            or(
              ne(parks.boundaryGeojson, boundaryGeojson),
              sql`${parks.importedAreaKm2} IS NOT ${importedArea}`
            )
          )
        )
        .returning({ slug: parks.slug });

      changedSlugs.push(...updated.map(({ slug }) => slug));
    }

    const catalogWriteMs = performance.now() - catalogWritingStartedAt;
    const trailReport = changedSlugs.length ? await reconcileTrailAreas(tx, timestamp) : null;
    return {
      changedSlugs,
      publicTrailSlugs: trailReport?.newlyHiddenPublicSlugs ?? [],
      timings: { catalogWriteMs, ...trailReport?.timings },
      trailWorkload: trailReport?.workload
    };
  });
};
