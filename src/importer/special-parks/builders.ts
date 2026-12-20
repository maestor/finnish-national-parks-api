import type {
  MuseovirastoRkyAreaSeed,
  SpecialParkConfig,
  SykeProtectedSitesSourceType,
  SykeSpecialParkSeed
} from './types.js';

type MetadataFeature = { properties?: Record<string, unknown> | undefined };

const extractAreaMetadata = (features: MetadataFeature[], field: 'shape_area' | 'area_m2') => {
  const totalAreaM2 = features.reduce(
    (sum, feature) => sum + ((feature.properties?.[field] as number | undefined) ?? 0),
    0
  );

  return {
    areaKm2: totalAreaM2 > 0 ? Math.round((totalAreaM2 / 1_000_000) * 100) / 100 : null,
    establishmentYear: null
  };
};

export const extractHikingAreaMetadata = (features: MetadataFeature[]) =>
  extractAreaMetadata(features, 'shape_area');

export const extractGeoJsonAreaM2Metadata = (features: MetadataFeature[]) =>
  extractAreaMetadata(features, 'area_m2');

export const buildSykeProtectedSitesSourceUrl = (
  sourceName: string,
  sourceType: SykeProtectedSitesSourceType = 'state'
) => {
  const typeName =
    sourceType === 'state'
      ? 'inspire_ps:PS.ProtectedSitesValtionOmistamaLuonnonsuojelualue'
      : 'inspire_ps:PS.ProtectedSitesYksityistenMaillaOlevaLuonnonsuojelualue';

  return `https://paikkatiedot.ymparisto.fi/geoserver/inspire_ps/wfs?service=WFS&request=GetFeature&version=2.0.0&typeNames=${typeName}&outputFormat=application/json&srsName=EPSG:4326&cql_filter=nimi='${sourceName}'`;
};

export const buildSykePrivateProtectedSitesCompositeSourceUrl = (sourceNames: string[]) => {
  const cqlFilter = encodeURIComponent(
    sourceNames.map((sourceName) => `nimi='${sourceName}'`).join(' OR ')
  );

  return `https://paikkatiedot.ymparisto.fi/geoserver/inspire_ps/wfs?service=WFS&request=GetFeature&version=2.0.0&typeNames=inspire_ps:PS.ProtectedSitesYksityistenMaillaOlevaLuonnonsuojelualue&outputFormat=application/json&srsName=EPSG:4326&cql_filter=${cqlFilter}`;
};

const normalizeSpecialParkDisplayTypeName = (name: string, displayTypeName: string | null) => {
  if (name.toLocaleLowerCase('fi-FI').endsWith('soidensuojelualue')) {
    return 'Soidensuojelualue';
  }

  return displayTypeName;
};

export const buildMuseovirastoProtectedSitesSourceUrl = (sourceName: string) => {
  return `https://geoserver.museovirasto.fi/geoserver/rajapinta_suojellut/wfs?service=WFS&request=GetFeature&version=2.0.0&typeNames=rajapinta_suojellut:muinaisjaannos_alue&outputFormat=application/json&srsName=EPSG:4326&cql_filter=kohdenimi='${sourceName}'`;
};

export const buildSykeGeologicalRockAreaSourceUrl = (sourceName: string) => {
  return `https://paikkatiedot.ymparisto.fi/geoserver/syke_geologisetmuodostumat/wfs?service=WFS&request=GetFeature&version=2.0.0&typeNames=syke_geologisetmuodostumat:Arvokkaat_kallioalueet&outputFormat=application/json&srsName=EPSG:4326&cql_filter=nimi='${sourceName}'`;
};

export const buildMuseovirastoRkyAreaSourceUrl = ({
  excludedSourceNames = [],
  sourceFeatureName,
  sourceObjectId,
  sourceObjectIds,
  sourceName
}: {
  excludedSourceNames?: string[];
  sourceFeatureName?: string;
  sourceObjectId?: number;
  sourceObjectIds?: number[];
  sourceName: string;
}) => {
  const filters = [`kohdenimi='${sourceName}'`];

  if (sourceFeatureName) {
    filters.push(`nimi='${sourceFeatureName}'`);
  }
  if (sourceObjectId !== undefined) {
    filters.push(`OBJECTID=${sourceObjectId}`);
  }
  if (sourceObjectIds !== undefined) {
    filters.push(`OBJECTID IN (${sourceObjectIds.join(',')})`);
  }

  for (const excludedSourceName of excludedSourceNames) {
    filters.push(`nimi<>'${excludedSourceName}'`);
  }

  return `https://geoserver.museovirasto.fi/geoserver/rajapinta_suojellut/wfs?service=WFS&request=GetFeature&version=2.0.0&typeNames=rajapinta_suojellut:rky_alue&outputFormat=application/json&srsName=EPSG:4326&cql_filter=${encodeURIComponent(filters.join(' AND '))}`;
};

export const createSykeSpecialParkConfig = ({
  displayTypeName,
  locationLabel,
  parkUrl,
  name,
  parkTypeSlug,
  postalCode,
  postalOffice,
  slug,
  sourceName,
  sourceType,
  syntheticLipasId
}: SykeSpecialParkSeed): SpecialParkConfig => ({
  displayTypeName: normalizeSpecialParkDisplayTypeName(name, displayTypeName),
  locationLabel: locationLabel ?? name,
  parkUrl,
  name,
  parkTypeSlug,
  postalCode: postalCode ?? null,
  postalOffice: postalOffice ?? null,
  responseShapeVersion: 'syke-protected-sites-v1',
  slug,
  sourceUrl: buildSykeProtectedSitesSourceUrl(sourceName, sourceType),
  syntheticLipasId
});

export const createMuseovirastoSpecialParkConfig = ({
  displayTypeName,
  locationLabel,
  parkUrl,
  name,
  parkTypeSlug,
  postalCode,
  postalOffice,
  slug,
  sourceName,
  syntheticLipasId
}: SykeSpecialParkSeed): SpecialParkConfig => ({
  displayTypeName: normalizeSpecialParkDisplayTypeName(name, displayTypeName),
  locationLabel: locationLabel ?? name,
  parkUrl,
  name,
  parkTypeSlug,
  postalCode: postalCode ?? null,
  postalOffice: postalOffice ?? null,
  responseShapeVersion: 'museovirasto-protected-sites-v1',
  slug,
  sourceParser: 'geojson',
  sourceUrl: buildMuseovirastoProtectedSitesSourceUrl(sourceName),
  syntheticLipasId
});

export const createMuseovirastoRkyAreaConfig = ({
  areaKm2,
  establishmentYear,
  displayTypeName,
  excludedSourceNames,
  initialParentSlug,
  initialIsRestStop,
  linkedAreaSlugs,
  locationLabel,
  markerPoint,
  parkUrl,
  name,
  parkTypeSlug,
  postalCode,
  postalOffice,
  replacesExistingSlug,
  retiredSyntheticLipasId,
  slug,
  sourceFeatureName,
  sourceObjectId,
  sourceObjectIds,
  sourceSnapshot,
  sourceName,
  syntheticLipasId
}: MuseovirastoRkyAreaSeed): SpecialParkConfig => ({
  displayTypeName: normalizeSpecialParkDisplayTypeName(name, displayTypeName),
  ...(areaKm2 !== undefined
    ? { extractMetadata: () => ({ areaKm2, establishmentYear: establishmentYear ?? null }) }
    : sourceSnapshot
      ? { extractMetadata: extractGeoJsonAreaM2Metadata }
      : {}),
  ...(initialParentSlug ? { initialParentSlug } : {}),
  ...(initialIsRestStop !== undefined ? { initialIsRestStop } : {}),
  ...(linkedAreaSlugs ? { linkedAreaSlugs } : {}),
  locationLabel: locationLabel ?? name,
  ...(markerPoint ? { markerPoint } : {}),
  parkUrl,
  name,
  parkTypeSlug,
  postalCode: postalCode ?? null,
  postalOffice: postalOffice ?? null,
  responseShapeVersion: 'museovirasto-rky-areas-v1',
  ...(replacesExistingSlug ? { replacesExistingSlug } : {}),
  ...(retiredSyntheticLipasId !== undefined ? { retiredSyntheticLipasId } : {}),
  slug,
  sourceParser: 'geojson',
  sourceUrl: sourceSnapshot
    ? `special://${slug}`
    : buildMuseovirastoRkyAreaSourceUrl({
        ...(excludedSourceNames ? { excludedSourceNames } : {}),
        ...(sourceFeatureName ? { sourceFeatureName } : {}),
        ...(sourceObjectId !== undefined ? { sourceObjectId } : {}),
        ...(sourceObjectIds !== undefined ? { sourceObjectIds } : {}),
        sourceName
      }),
  syntheticLipasId
});
