import { z } from 'zod';

import type { SpecialParkConfig } from '../types.js';

type NationalParkAreaSeed = Pick<
  SpecialParkConfig,
  'displayTypeName' | 'name' | 'parkTypeSlug' | 'parkUrl' | 'slug' | 'syntheticLipasId'
> & { initialParentSlug: string };

export const nationalParkAreaSeeds: NationalParkAreaSeed[] = [
  {
    name: 'Matildanjärvi',
    slug: 'matildanjarvi',
    initialParentSlug: 'teijon-kansallispuisto',
    parkUrl: 'https://www.eraluvat.fi/en/areas/6515-matildanjarvi-523',
    syntheticLipasId: 9002608,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Savojärvi',
    slug: 'savojarvi',
    initialParentSlug: 'kurjenrahkan-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/07/kurjenrahkafinsveeng.pdf#page=1',
    syntheticLipasId: 9002609,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Tervajärvi',
    slug: 'tervajarvi',
    initialParentSlug: 'repoveden-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/repoveden-kansallispuisto/palvelu/tervajarvi-pysakointialue-pysakointi-15999',
    syntheticLipasId: 9002610,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Haukkalampi',
    slug: 'haukkalampi',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.metsa.fi/projekti/nuuksion-kansallispuiston-hoidon-ja-kayton-suunnittelu/mika-muuttuu-nuuksiossa/',
    syntheticLipasId: 9002611,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi'
  },
  {
    name: 'Kurjolampi',
    slug: 'kurjolampi',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/09/nuuksio_vastuullisen_matkailun_kehitysohjelma_2023_2030.pdf#page=17',
    syntheticLipasId: 9002612,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi'
  },
  {
    name: 'Kirveslampi',
    slug: 'kirveslampi',
    initialParentSlug: 'leivonmaen-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/assets/pdf/lp/Esitteet/leivonmaki-kirveslammenkierrosfin.pdf#page=2',
    syntheticLipasId: 9002613,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi'
  },
  {
    name: 'Harjujärvi',
    slug: 'harjujarvi',
    initialParentSlug: 'leivonmaen-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/assets/pdf/lp/Esitteet/leivonmaki-kirveslammenkierrosfin.pdf#page=2',
    syntheticLipasId: 9002614,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Storträsk',
    slug: 'stortrask-jarvi',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/reitit/stortrask-vaativa-esteeton-reitti-vantaa-191974',
    syntheticLipasId: 9002615,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Gumböle träsk',
    slug: 'gumbole-trask-jarvi',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl: 'https://www.vantaa.fi/fi/palveluhakemisto/toimipiste/sipoonkorven-kansallispuisto',
    syntheticLipasId: 9002616,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Fiskträsk',
    slug: 'fisktrask',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/smn/kiainuh/fisktraskin-reitti-sipoo-142267',
    syntheticLipasId: 9002617,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Bisajärvi',
    slug: 'bisajarvi',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl: 'https://www.jarviwiki.fi/wiki/Bisaj%C3%A4rvi_%2881.048.1.002%29',
    syntheticLipasId: 9002618,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Isokari',
    slug: 'isokari',
    initialParentSlug: 'selkameren-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/artikkelit/selkameren-kansallispuiston-saaret',
    syntheticLipasId: 9002619,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Pensaskari',
    slug: 'pensaskari',
    initialParentSlug: 'perameren-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/artikkelit/perameren-saaret',
    syntheticLipasId: 9002620,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Ulko-Tammio',
    slug: 'ulko-tammio',
    initialParentSlug: 'itaisen-suomenlahden-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/en/articles/the-islands-of-gulf-of-finland-national-park',
    syntheticLipasId: 9002621,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Utö',
    slug: 'uto',
    initialParentSlug: 'saaristomeren-kansallispuisto',
    parkUrl:
      'https://www.metsa.fi/wp-content/uploads/2025/05/saaristomeri_hks_vahvistettu.pdf#page=57',
    syntheticLipasId: 9002622,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Pulkkilanharju',
    slug: 'pulkkilanharju',
    initialParentSlug: 'paijanteen-kansallispuisto',
    parkUrl:
      'https://asikkala.fi/matkailu-ja-tapahtumat/nahtavyydet-ja-kulttuurikohteet/pulkkilanharju-suomen-kaunein-maisematie/',
    syntheticLipasId: 9002623,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Harju'
  },
  {
    name: 'Högberget',
    slug: 'hogberget',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/01/c168.pdf#page=84',
    syntheticLipasId: 9002624,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Ronkansuo',
    slug: 'ronkansuo',
    initialParentSlug: 'puurijarven-ja-isosuon-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/01/c56.pdf#page=38',
    syntheticLipasId: 9002625,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Suo'
  },
  {
    name: 'Simonsaari',
    slug: 'simonsaari',
    initialParentSlug: 'valkmusan-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/07/valkmusaeng.pdf#page=1',
    syntheticLipasId: 9002627,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Moronvuori',
    slug: 'moronvuori',
    initialParentSlug: 'valkmusan-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/07/valkmusaeng.pdf#page=1',
    syntheticLipasId: 9002628,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Kurjenpesä',
    slug: 'kurjenpesa',
    initialParentSlug: 'kurjenrahkan-kansallispuisto',
    parkUrl: 'https://www.poytya.fi/koe-ja-nae/matkailu/luontomatkailu/',
    syntheticLipasId: 9002629,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: null
  },
  {
    name: 'Riihineva',
    slug: 'riihineva',
    initialParentSlug: 'pyha-hakin-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2022/04/pyhahakkifin.pdf#page=2',
    syntheticLipasId: 9002630,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Suo'
  },
  {
    name: 'Klassarinkallio',
    slug: 'klassarinkallio',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/09/nuuksio_vastuullisen_matkailun_kehitysohjelma_2023_2030.pdf#page=17',
    syntheticLipasId: 9002631,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Kyynäränharju',
    slug: 'kyynaranharju',
    initialParentSlug: 'liesjarven-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/assets/pdf/lp/Esitteet/liesjarvi-korteniemifin.pdf#page=2',
    syntheticLipasId: 9002632,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Harju'
  },
  {
    name: 'Savilahti',
    slug: 'savilahti',
    initialParentSlug: 'liesjarven-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/05/liesjarvifin.pdf#page=2',
    syntheticLipasId: 9002633,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: null
  },
  {
    name: 'Ahonnokka',
    slug: 'ahonnokka',
    initialParentSlug: 'liesjarven-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/en/trails/ahonnokka-nature-trail-tammela-21787-en',
    syntheticLipasId: 9002634,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: null
  },
  {
    name: 'Pitkäkärki',
    slug: 'pitkakarki',
    initialParentSlug: 'liesjarven-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/05/liesjarvifin.pdf#page=2',
    syntheticLipasId: 9002635,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: null
  },
  {
    name: 'Ukko-Koli',
    slug: 'ukko-koli',
    initialParentSlug: 'kolin-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2022/12/koli-huippujenkierros.pdf#page=2',
    syntheticLipasId: 9002636,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Akka-Koli',
    slug: 'akka-koli',
    initialParentSlug: 'kolin-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2022/12/koli-huippujenkierros.pdf#page=2',
    syntheticLipasId: 9002637,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Paha-Koli',
    slug: 'paha-koli',
    initialParentSlug: 'kolin-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2022/12/koli-huippujenkierros.pdf#page=2',
    syntheticLipasId: 9002638,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  }
];

const areaMetadataSchema = z.object({ area_m2: z.number().positive() });

export const nationalParkAreaConfigs: SpecialParkConfig[] = nationalParkAreaSeeds.map((seed) => ({
  ...seed,
  extractMetadata: (features) => {
    const totalAreaM2 = features.reduce(
      (sum, { properties }) => sum + areaMetadataSchema.parse(properties).area_m2,
      0
    );

    return { areaKm2: Math.round(totalAreaM2 / 100) / 10_000, establishmentYear: null };
  },
  locationLabel: seed.name,
  postalCode: null,
  postalOffice: null,
  responseShapeVersion: 'national-park-area-v1',
  sourceUrl: `special://${seed.slug}`
}));
