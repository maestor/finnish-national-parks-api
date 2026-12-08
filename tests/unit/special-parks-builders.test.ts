import { expect, it } from 'vitest';
import { createMuseovirastoRkyAreaConfig } from '../../src/importer/special-parks/builders.js';
import type { MuseovirastoRkyAreaSeed } from '../../src/importer/special-parks/types.js';

const seed = {
  displayTypeName: 'Ulkoilualue',
  initialParentSlug: 'kotka',
  initialIsRestStop: true,
  parkUrl: null,
  name: 'Sapokka',
  parkTypeSlug: 'outdoor-recreation-area',
  slug: 'sapokka',
  sourceName: 'Sapokka',
  syntheticLipasId: 1
} satisfies MuseovirastoRkyAreaSeed;

it('passes an explicit initial rest-stop value through the curated config builder', () => {
  expect(createMuseovirastoRkyAreaConfig(seed).initialIsRestStop).toBe(true);

  const regularAreaSeed: MuseovirastoRkyAreaSeed = { ...seed };
  delete regularAreaSeed.initialIsRestStop;
  const regularArea = createMuseovirastoRkyAreaConfig(regularAreaSeed);
  expect('initialIsRestStop' in regularArea).toBe(false);
});
