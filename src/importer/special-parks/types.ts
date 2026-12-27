import type { SupportedParkTypeSlug } from '../../parks/park-types.js';
import type { PolygonGeometry } from '../geometry.js';

export type SpecialParkMetadata = {
  areaKm2: number | null;
  establishmentYear: number | null;
};

export type BoundaryUnion = 'preserve-holes' | 'exterior-only';

export type SpecialParkConfig = {
  boundaryUnion?: BoundaryUnion;
  boundaryUnionAdditions?: PolygonGeometry[];
  curatedOsmWays?: { ids: number[]; retrievedAt: string };
  displayTypeName: string | null;
  extractMetadata?: (
    features: Array<{ properties?: Record<string, unknown> | undefined }>
  ) => SpecialParkMetadata;
  filterFeatures?: (feature: { properties: { ely?: string | undefined; nimi: string } }) => boolean;
  initialDescription?: string;
  initialIsRestStop?: boolean;
  initialParentSlug?: string;
  lengthKm?: number;
  linkedAreaSlugs?: string[];
  locationLabel: string;
  markerPoint?: {
    lat: number;
    lon: number;
  };
  parkUrl: string | null;
  name: string;
  parkTypeSlug: SupportedParkTypeSlug;
  postalCode: string | null;
  postalOffice: string | null;
  replacesExistingSlug?: string;
  requiredSykeSiteIds?: string[];
  responseShapeVersion: string;
  retiredSyntheticLipasId?: number;
  slug: string;
  sourceFeatureId?: number;
  sourceParser?: 'geojson' | 'syke' | 'world-heritage-area';
  sourceUrl: string;
  syntheticLipasId: number;
};

export type SykeProtectedSitesSourceType = 'private' | 'state';

export type SykeSpecialParkSeed = {
  displayTypeName: string | null;
  locationLabel?: string;
  parkUrl: string | null;
  name: string;
  parkTypeSlug: SupportedParkTypeSlug;
  postalCode?: string | null;
  postalOffice?: string | null;
  slug: string;
  sourceName: string;
  sourceType?: SykeProtectedSitesSourceType;
  syntheticLipasId: number;
};

export type DestinationAreaSeed = {
  displayTypeName: string | null;
  locationLabel?: string;
  parkUrl: string | null;
  name: string;
  parkTypeSlug: SupportedParkTypeSlug;
  postalCode?: string | null;
  postalOffice?: string | null;
  slug: string;
  syntheticLipasId: number;
};

export type MuseovirastoRkyAreaSeed = {
  areaKm2?: number;
  establishmentYear?: number | null;
  displayTypeName: string | null;
  excludedSourceNames?: string[];
  initialParentSlug?: string;
  linkedAreaSlugs?: string[];
  initialIsRestStop?: boolean;
  locationLabel?: string;
  markerPoint?: {
    lat: number;
    lon: number;
  };
  parkUrl: string | null;
  name: string;
  parkTypeSlug: SupportedParkTypeSlug;
  postalCode?: string | null;
  postalOffice?: string | null;
  replacesExistingSlug?: string;
  slug: string;
  sourceFeatureName?: string;
  sourceObjectId?: number;
  sourceObjectIds?: number[];
  sourceSnapshot?: boolean;
  sourceName: string;
  retiredSyntheticLipasId?: number;
  syntheticLipasId: number;
};
