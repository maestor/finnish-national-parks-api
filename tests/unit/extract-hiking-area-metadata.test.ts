import { expect, it } from 'vitest';

import { extractHikingAreaMetadata } from '../../src/importer/import-special-parks.js';

it('sums and rounds the area in km² when some features have no area', () => {
  expect(
    extractHikingAreaMetadata([
      { properties: { shape_area: 10_000_000 } },
      { properties: { shape_area: 5_156_780 } },
      { properties: {} },
      { properties: undefined }
    ])
  ).toEqual({ areaKm2: 15.16, establishmentYear: null });
});

it('returns null area when no features have shape_area', () => {
  expect(extractHikingAreaMetadata([{ properties: {} }, { properties: undefined }])).toEqual({
    areaKm2: null,
    establishmentYear: null
  });
});
