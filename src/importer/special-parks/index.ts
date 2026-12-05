import {
  createMuseovirastoRkyAreaConfig,
  createMuseovirastoSpecialParkConfig,
  createSykeSpecialParkConfig
} from './builders.js';
import { baseSpecialParkConfigs } from './direct-configs.js';
import { approvedMissingParentAreaConfigs } from './seeds/approved-missing-parent-areas.js';
import { missingTrailParentAreaConfigs } from './seeds/missing-trail-parent-areas.js';
import {
  sourceReadyFactoryVillageProtectedSiteSeeds,
  sourceReadyHistoryAreaSeeds
} from './seeds/museovirasto-protected-sites.js';
import {
  nationalParkRkyAreaSeeds,
  sourceReadyFactoryVillageSeeds,
  sourceReadyHistoryRkyAreaSeeds
} from './seeds/museovirasto-rky-areas.js';
import { nationalParkAreaConfigs } from './seeds/national-park-areas.js';
import { nationalUrbanParkAreaConfigs } from './seeds/national-urban-park-areas.js';
import { nationalUrbanParkRkyAreaSeeds } from './seeds/national-urban-park-rky-areas.js';
import { openDestinationAreaConfigs } from './seeds/open-destination-areas.js';
import {
  sourceReadyDestinationAreaSeeds,
  sourceReadyReserveParkSeeds
} from './seeds/syke-protected-sites.js';

export const specialParkConfigs = [
  ...baseSpecialParkConfigs,
  ...nationalParkAreaConfigs,
  ...nationalParkRkyAreaSeeds.map(createMuseovirastoRkyAreaConfig),
  ...missingTrailParentAreaConfigs,
  ...nationalUrbanParkAreaConfigs,
  ...nationalUrbanParkRkyAreaSeeds.map(createMuseovirastoRkyAreaConfig),
  ...approvedMissingParentAreaConfigs,
  ...sourceReadyReserveParkSeeds.map(createSykeSpecialParkConfig),
  ...sourceReadyDestinationAreaSeeds.map(createSykeSpecialParkConfig),
  ...openDestinationAreaConfigs,
  ...sourceReadyHistoryAreaSeeds.map(createMuseovirastoSpecialParkConfig),
  ...sourceReadyHistoryRkyAreaSeeds.map(createMuseovirastoRkyAreaConfig),
  ...sourceReadyFactoryVillageProtectedSiteSeeds.map(createMuseovirastoSpecialParkConfig),
  ...sourceReadyFactoryVillageSeeds.map(createMuseovirastoRkyAreaConfig)
];
