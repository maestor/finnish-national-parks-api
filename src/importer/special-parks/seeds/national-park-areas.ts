import { z } from 'zod';

import type { SpecialParkConfig } from '../types.js';

type NationalParkAreaSeed = Pick<
  SpecialParkConfig,
  | 'displayTypeName'
  | 'initialDescription'
  | 'initialIsRestStop'
  | 'markerPoint'
  | 'name'
  | 'parkTypeSlug'
  | 'parkUrl'
  | 'slug'
  | 'syntheticLipasId'
  | 'retiredSyntheticLipasId'
> &
  Partial<Pick<SpecialParkConfig, 'locationLabel' | 'postalCode' | 'postalOffice'>> & {
    initialParentSlug: string;
  };

export const nationalParkAreaSeeds: NationalParkAreaSeed[] = [
  {
    name: 'Matildanjärvi',
    slug: 'matildanjarvi',
    initialParentSlug: 'teijon-kansallispuisto',
    parkUrl: 'https://www.eraluvat.fi/kohteet/6515-matildanjarvi-523',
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
      'https://www.luontoon.fi/fi/palvelut/tervajarvi-pysakointialue-kohdekokonaisuus-e7317dcd-4a92-409c-aedb-f07c452c4153',
    syntheticLipasId: 9002610,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Haukkalampi',
    slug: 'haukkalampi',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/haukkalampi-kohdekokonaisuus-494ad5da-e4fb-4cb6-8ade-7432f1ea28b1',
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
    markerPoint: { lat: 61.88932548, lon: 26.01703148 },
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
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/stortrask-pohjoinen-taukopaikka-31437d90-2f1f-4283-9484-5738a2b86ba2',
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
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/fisktrask-taukopaikka-e6f6f406-5520-46c6-a6a5-54e812a3fe1d',
    syntheticLipasId: 9002617,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Bisajärvi',
    slug: 'bisajarvi',
    markerPoint: { lat: 60.30743128, lon: 25.14893744 },
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/bisajarvi-taukopaikka-4ce46e26-dc51-496a-b8f3-8ec3f8d12244',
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
    markerPoint: { lat: 60.56898199, lon: 26.71653614 },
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
  },
  {
    name: 'Mustaviiri',
    slug: 'mustaviiri',
    initialParentSlug: 'itaisen-suomenlahden-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/en/articles/the-islands-of-gulf-of-finland-national-park',
    syntheticLipasId: 9002641,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Ukonvuori',
    slug: 'ukonvuori',
    markerPoint: { lat: 62.24263134, lon: 28.86808378 },
    initialParentSlug: 'koloveden-kansallispuisto',
    parkUrl:
      'https://www.kyppi.fi/palveluikkuna/mjreki/read/asp/r_kohde_det.aspx?KOHDE_ID=46010028',
    syntheticLipasId: 9002642,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Kalliomaalaus'
  },
  {
    name: 'Kelvenne',
    slug: 'kelvenne',
    initialParentSlug: 'paijanteen-kansallispuisto',
    parkUrl: 'https://visitpaijanne.fi/aktiviteetit/retkeilyreitit/kelventeen-harjupolku-97-km/',
    syntheticLipasId: 9002643,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Älgö',
    slug: 'algo',
    initialParentSlug: 'tammisaaren-saariston-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/artikkelit/tammisaaren-saariston-kansallispuiston-saaret',
    syntheticLipasId: 9002644,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Heretty',
    slug: 'heretty',
    markerPoint: { lat: 61.67458835, lon: 25.00032335 },
    initialParentSlug: 'isojarven-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/artikkelit/isojarvenkampat',
    syntheticLipasId: 9002645,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Savottakämppä'
  },
  {
    name: 'Kuhankuono',
    slug: 'kuhankuono',
    initialParentSlug: 'kurjenrahkan-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/kohteet/kurjenrahkan-kansallispuisto/luonto',
    syntheticLipasId: 9002659,
    retiredSyntheticLipasId: 9002646,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Rajakivi'
  },
  {
    name: 'Joutsniemi',
    slug: 'joutsniemi',
    initialParentSlug: 'leivonmaen-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/05/leivonmakifin.pdf#page=2',
    syntheticLipasId: 9002647,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Harjuniemi'
  },
  {
    name: 'Kiutaköngäs',
    slug: 'kiutakongas',
    initialParentSlug: 'oulangan-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2022/05/oulankafineng.pdf#page=2',
    syntheticLipasId: 9002648,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Koski'
  },
  {
    name: 'Petraniemi',
    slug: 'petraniemi',
    initialParentSlug: 'petkeljarven-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2020/12/b255.pdf#page=10',
    syntheticLipasId: 9002649,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Niemi'
  },
  {
    name: 'Isosuo',
    slug: 'isosuo',
    initialParentSlug: 'puurijarven-ja-isosuon-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/09/puurijarvifin.pdf#page=2',
    syntheticLipasId: 9002650,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Suo'
  },
  {
    name: 'Mastomäki',
    slug: 'mastomaki',
    initialParentSlug: 'pyha-hakin-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/reitit/mastomaen-polku-saarijarvi-11042',
    syntheticLipasId: 9002651,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Vanha metsä'
  },
  {
    name: 'Olhava',
    slug: 'olhavanvuori',
    initialParentSlug: 'repoveden-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/07/repovesi-kaakkurinkierros.pdf#page=2',
    syntheticLipasId: 9002652,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Pookivaara',
    slug: 'pookivaara',
    initialParentSlug: 'rokuan-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/kohteet/rokuan-kansallispuisto/luonto',
    syntheticLipasId: 9002653,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Harju'
  },
  {
    name: 'Koirasalmi',
    slug: 'koirasalmi',
    markerPoint: { lat: 63.23578092, lon: 24.82313897 },
    initialParentSlug: 'salamajarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/salamajarven-kansallispuisto/palvelu/koirasalmen-luontotuvan-kahvio-salamajarven-kansallispuistossa-koirasalmi-7df6ecb7-c65d-4878-95fb-6b02850ee17e',
    syntheticLipasId: 9002654,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Luontotuvan piha'
  },
  {
    name: 'Kiljamo',
    slug: 'kiljamo',
    initialParentSlug: 'torronsuon-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/05/torronsuofin.pdf#page=2',
    syntheticLipasId: 9002655,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Suo'
  },
  {
    name: 'Rytivaara',
    slug: 'rytivaara',
    initialParentSlug: 'syotteen-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/artikkelit/rytivaaran-kruununmetsatorppa-kurjuudesta-kulttuuriperinnoksi',
    syntheticLipasId: 9002656,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Kruununmetsätorppa'
  },
  {
    name: 'Iso-Huituri',
    slug: 'iso-huituri',
    initialParentSlug: 'perameren-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2023/09/peramerifin.pdf#page=2',
    syntheticLipasId: 9002657,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Vähä-Huituri',
    slug: 'vaha-huituri',
    initialParentSlug: 'perameren-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/artikkelit/perameren-saaret#vaha-huituri',
    syntheticLipasId: 9002658,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Vuori-Kalaja',
    slug: 'vuori-kalaja',
    initialParentSlug: 'etela-konneveden-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/06/etelakonnevesi-patikointikartta.pdf#page=1',
    syntheticLipasId: 9002660,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Värikallio',
    slug: 'varikallio',
    initialParentSlug: 'hossan-kansallispuisto',
    parkUrl: 'https://www.kyppi.fi/vark.aspx?id=777010100',
    syntheticLipasId: 9002661,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Kalliomaalaus',
    markerPoint: { lat: 65.5142089, lon: 29.3032226 }
  },
  {
    name: 'Julma-Ölkky',
    slug: 'julma-olkky',
    markerPoint: { lat: 65.55750092, lon: 29.32537124 },
    initialParentSlug: 'hossan-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/reitit/olokyn-ylitys-kuusamo-190370',
    syntheticLipasId: 9002662,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Rotkojärvi'
  },
  {
    name: 'Ristisaari',
    slug: 'ristisaari',
    initialParentSlug: 'itaisen-suomenlahden-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/en/articles/the-islands-of-gulf-of-finland-national-park',
    syntheticLipasId: 9002663,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Kivijata',
    slug: 'kivijata',
    markerPoint: { lat: 62.12635653, lon: 22.09797568 },
    initialParentSlug: 'lauhanvuoren-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/reitit/lauhanvuoren-polut-kivijata-lauhanvuori-isojoki-35686',
    syntheticLipasId: 9002664,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kivikko'
  },
  {
    name: 'Kaapin Jounin kenttä',
    slug: 'kaapin-jounin-kentta',
    initialParentSlug: 'lemmenjoen-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/artikkelit/kaapin-jounin-kentta-saamelaisen-suvun-vanha-asuinpaikka',
    syntheticLipasId: 9002665,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Asuinkenttä'
  },
  {
    name: 'Linnavuori',
    slug: 'linnavuori',
    initialParentSlug: 'linnansaaren-kansallispuisto',
    parkUrl:
      'https://www.kyppi.fi/palveluikkuna/mjreki/read/asp/r_kohde_det.aspx?KOHDE_ID=681010004',
    syntheticLipasId: 9002666,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Holma-Saarijärvi',
    slug: 'holma-saarijarvi',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/holma-saarijarvi-itapuoli-taukopaikka-8634c867-834a-4f44-8d84-3c467cd49a80',
    syntheticLipasId: 9002667,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Suomunjärvi',
    slug: 'suomunjarvi',
    initialParentSlug: 'patvinsuon-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/en/destinations/patvinsuo-national-park/activities-and-trails/hiking-and-outdoor-recreation',
    syntheticLipasId: 9002668,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Isokuru',
    slug: 'isokuru',
    initialParentSlug: 'pyha-luoston-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/09/pyhaluostoreitit-kesa.pdf#page=2',
    syntheticLipasId: 9002669,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kuru'
  },
  {
    name: 'Säppi',
    slug: 'sappi',
    initialParentSlug: 'selkameren-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/artikkelit/selkameren-kansallispuiston-saaret#sappi',
    syntheticLipasId: 9002670,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Luirojärvi',
    slug: 'luirojarvi',
    initialParentSlug: 'urho-kekkosen-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/en/articles/from-kiilopaa-to-luirojarvi-unmarked-trail',
    syntheticLipasId: 9002671,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Raja-Jooseppi',
    slug: 'raja-joosepin-asuinkentta',
    initialParentSlug: 'urho-kekkosen-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/en/articles/raja-jooseppi-homestead',
    syntheticLipasId: 9002672,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Asuinkenttä',
    initialDescription:
      'Asuinkentälle kuljetaan merkittyä reittiä Raja-Joosepin pysäköintialueelta. Noudata maastossa rajavyöhykkeen opasteita.'
  },
  {
    name: 'Helvetinkolu',
    slug: 'helvetinkolu',
    initialParentSlug: 'helvetinjarven-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2022/09/c182.pdf#page=102',
    syntheticLipasId: 9002673,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kalliosola'
  },
  {
    name: 'Nahkiaissalo',
    slug: 'nahkiaissalo',
    initialParentSlug: 'koloveden-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/reitit/nahkiaissalo-luontopolku-savonlinna-16580',
    syntheticLipasId: 9002674,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Vanha metsä'
  },
  {
    name: 'Ravadasköngäs',
    slug: 'ravadaskongas',
    initialParentSlug: 'lemmenjoen-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/kohteet/lemmenjoen-kansallispuisto/ohjeet-ja-saannot',
    syntheticLipasId: 9002675,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Vesiputous',
    initialDescription:
      'Ravadaskönkään putouksia voi katsella merkityltä reitiltä. Rajoitusalueella saa liikkua vain merkityillä reiteillä.',
    markerPoint: { lat: 68.6836853, lon: 25.9577368 }
  },
  {
    name: 'Sammakkoniemi',
    slug: 'sammakkoniemi',
    initialParentSlug: 'linnansaaren-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2022/12/linnansaarifin.pdf#page=2',
    syntheticLipasId: 9002676,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Leirintäalue'
  },
  {
    name: 'Kattila',
    slug: 'kattila',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.metsa.fi/projekti/nuuksion-kansallispuiston-hoidon-ja-kayton-suunnittelu/mika-muuttuu-nuuksiossa/',
    syntheticLipasId: 9002677,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Retkeilyalue'
  },
  {
    name: 'Jyrävä',
    slug: 'jyrava',
    initialParentSlug: 'oulangan-kansallispuisto',
    parkUrl: 'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/07/oulanka-js.pdf#page=9',
    syntheticLipasId: 9002678,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Vesiputous'
  },
  {
    name: 'Päijätsalo',
    slug: 'paijatsalo',
    initialParentSlug: 'paijanteen-kansallispuisto',
    parkUrl:
      'https://www.ymparisto.fi/fi/luonto-vesistot-ja-meri/luonnon-monimuotoisuus/suojelu-ennallistaminen-ja-luonnonhoito/natura-2000-alueet/paijatsalo',
    syntheticLipasId: 9002679,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Retkeilyalue'
  },
  {
    name: 'Lapinsalmi',
    slug: 'lapinsalmi',
    initialParentSlug: 'repoveden-kansallispuisto',
    parkUrl:
      'https://julkaisut.metsa.fi/wp-content/uploads/sites/2/2021/07/repovesi-ketunlenkki.pdf#page=1',
    syntheticLipasId: 9002680,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Salmi'
  },
  {
    name: 'Syvyydenkaivo',
    slug: 'syvyydenkaivo',
    initialParentSlug: 'rokuan-kansallispuisto',
    parkUrl: 'https://rokuageopark.fi/palveluhaku/syvyydenkaivo-suomen-suurin-suppa/',
    syntheticLipasId: 9002681,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Suppa'
  },
  {
    name: 'Nikkallio',
    slug: 'nikkallio',
    initialParentSlug: 'teijon-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/reitit/onnelannummen-reitti-salo-57047',
    syntheticLipasId: 9002682,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kallioalue'
  },
  {
    name: 'Håkansbölen louhos',
    slug: 'hakansbolen-louhos',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl:
      'https://www.kyppi.fi/palveluikkuna/mjreki/read/asp/r_kohde_det.aspx?KOHDE_ID=1000001621',
    syntheticLipasId: 9002683,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Kalkkilouhos',
    markerPoint: { lat: 60.29345391, lon: 25.14709499 }
  },
  {
    name: 'Byabäckenin laakso',
    slug: 'byabackenin-laakso',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/kohteet/sipoonkorven-kansallispuisto/luonto',
    syntheticLipasId: 9002684,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Perinnemaisema',
    initialDescription:
      'Byabäckenin purolaaksossa on peltoja, laidunniittyjä ja hakamaita. Karttarajaus on suuntaa antava. Kulje merkityillä reiteillä ja vältä viljelyksiä.'
  },
  {
    name: 'Korvenportti',
    slug: 'korvenportti',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl: 'https://www.sipoo.fi/fi/visit-sipoo/korvenportti/',
    syntheticLipasId: 9002685,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Sisääntuloportti',
    locationLabel: 'Knutersintie 256',
    postalCode: '04130',
    postalOffice: 'Sipoo'
  },
  {
    name: 'Knutersin portti',
    slug: 'knutersin-portti',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/knutersin-portti-pysakointialue-pysakointi-193537',
    syntheticLipasId: 9002686,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Sisääntuloportti',
    locationLabel: 'Knutersintie 667',
    postalCode: '00890',
    postalOffice: 'Helsinki'
  },
  {
    name: 'Haukanhieta',
    slug: 'haukanhieta',
    initialParentSlug: 'helvetinjarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/helvetinjarven-kansallispuisto/palvelu/haukanhieta-telttailualue-telttailupaikka-59038',
    syntheticLipasId: 9002689,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Retkeilyalue'
  },
  {
    name: 'Heinälahti',
    slug: 'heinalahti',
    initialParentSlug: 'helvetinjarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/helvetinjarven-kansallispuisto/palvelu/heinalahti-tulentekopaikka-tulentekopaikka-9423',
    syntheticLipasId: 9002690,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Telttailualue'
  },
  {
    name: 'Löyttyjärvi',
    slug: 'loyttyjarvi',
    initialParentSlug: 'helvetinjarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/helvetinjarven-kansallispuisto/palvelu/loyttyjarvi-laavu-laavu-211826',
    syntheticLipasId: 9002691,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Iso-Poikainlammi',
    slug: 'iso-poikainlammi',
    initialParentSlug: 'helvetinjarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/helvetinjarven-kansallispuisto/palvelu/iso-poikainlammi-laavu-laavu-202966',
    syntheticLipasId: 9002692,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Luomalahti',
    slug: 'luomalahti',
    initialParentSlug: 'helvetinjarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/helvetinjarven-kansallispuisto/palvelu/luomanlahti-keittokatos-keittokatos-9393',
    syntheticLipasId: 9002693,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Kirkas-Soljanen',
    slug: 'kirkas-soljanen',
    initialParentSlug: 'seitsemisen-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kirkas-soljanen-taukopaikka-43af5679-8390-4aca-b4ab-229821749282',
    syntheticLipasId: 9002694,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Saari-Soljanen',
    slug: 'saari-soljanen',
    initialParentSlug: 'seitsemisen-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/saari-soljanen-taukopaikka-37ea456e-603d-49d6-94e9-0aa763c8857f',
    syntheticLipasId: 9002695,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Kortesalo',
    slug: 'kortesalo',
    initialParentSlug: 'seitsemisen-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kortesalo-taukopaikka-1a6af131-4508-41d9-9e17-19d2462a2eca',
    syntheticLipasId: 9002696,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Retkeilyalue'
  },
  {
    name: 'Multiharju',
    slug: 'multiharju',
    initialParentSlug: 'seitsemisen-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/reitit/aarnipolku-ikaalinen-36945',
    syntheticLipasId: 9002697,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Harju',
    initialDescription:
      'Multiharjun aarnimetsään tutustutaan Aarnipolulla. Multiharjun rajoitusosalla liiku vain merkityillä reiteillä.'
  },
  {
    name: 'Haukilampi',
    slug: 'haukilampi',
    initialParentSlug: 'seitsemisen-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/haukilampi-taukopaikka-de528737-3205-4194-9554-f7d114883d57',
    syntheticLipasId: 9002699,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi'
  },
  {
    name: 'Kirkaslampi',
    slug: 'kirkaslampi',
    initialParentSlug: 'seitsemisen-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kirkaslampi-taukopaikka-f98bfef0-8602-4f1c-8680-372473761bbe',
    syntheticLipasId: 9002700,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi'
  },
  {
    name: 'Kalkkiruukki',
    slug: 'kalkkiruukki',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kalkkiruukki-taukopaikka-3cb3d7eb-c92a-483b-889b-d7de8d04357f',
    syntheticLipasId: 9002701,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Telttailualue'
  },
  {
    name: 'Bakunkärr',
    slug: 'bakunkarr',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/bakunkarr-taukopaikka-4b47bccb-23df-41c0-bcce-20bfb51ddce4',
    syntheticLipasId: 9002702,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Telttailualue'
  },
  {
    name: 'Ängesböle',
    slug: 'angesbole',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/angesbole-taukopaikka-09e1e87f-be3b-4975-91aa-3ae2c7f07b74',
    syntheticLipasId: 9002703,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Telttailualue'
  },
  {
    name: 'Saarilampi',
    slug: 'saarilampi',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/saarilampi-taukopaikka-99128ad8-6c47-42ff-8a21-955f2be1d4ad',
    syntheticLipasId: 9002704,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi'
  },
  {
    name: 'Iso-Holma',
    slug: 'iso-holma',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/iso-holma-taukopaikka-b4410f15-d3fd-465d-b977-0d88049f89f1',
    syntheticLipasId: 9002705,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Mustalampi',
    slug: 'mustalampi',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/mustalampi-taukopaikka-9947a2ec-9a5b-4624-b90f-14ee3c989ac7',
    syntheticLipasId: 9002706,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi'
  },
  {
    name: 'Haukanholma',
    slug: 'haukanholma',
    initialParentSlug: 'nuuksion-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/haukanholma-taukopaikka-1170b974-76a8-4982-a604-b3be3ae4ae8c',
    syntheticLipasId: 9002707,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Telttailualue'
  },
  {
    name: 'Kuutinkanava',
    slug: 'kuutinkanava',
    initialParentSlug: 'repoveden-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kuutinkanava-taukopaikka-202ba2c7-e0ed-4c5e-9205-978a48af7c68',
    syntheticLipasId: 9002708,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Retkeilyalue'
  },
  {
    name: 'Lojukoski',
    slug: 'lojukoski',
    initialParentSlug: 'repoveden-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/lojukoski-taukopaikka-62dd0368-7a2e-4ac7-972d-66ece8a56a3e',
    syntheticLipasId: 9002709,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka'
  },
  {
    name: 'Jurmo',
    slug: 'jurmo',
    initialParentSlug: 'saaristomeren-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/jurmo-retkisatama-retkisatama-2ce5d321-32db-46ee-9735-535b5350d02e',
    syntheticLipasId: 9002710,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Berghamn',
    slug: 'berghamn',
    initialParentSlug: 'saaristomeren-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/berghamn-nauvo-retkisatama-retkisatama-ee61ff95-178a-4c8b-bc90-e2cb0ef422cd',
    syntheticLipasId: 9002711,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Nötö',
    slug: 'noto',
    initialParentSlug: 'saaristomeren-kansallispuisto',
    parkUrl: 'https://www.visitsaaristo.net/fi/kohde/noto-noto-parainen-7758',
    syntheticLipasId: 9002712,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Saari'
  },
  {
    name: 'Onnelannummi',
    slug: 'onnelannummi',
    initialParentSlug: 'teijon-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/onnelannummi-taukopaikka-48cf9925-e8de-486a-a252-3c90e893b3fc',
    syntheticLipasId: 9002713,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka'
  },
  {
    name: 'Vaarinkorpi',
    slug: 'vaarinkorpi',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/vaarinkorpi-taukopaikka-930bf4da-c857-4c27-8272-c10d94034554',
    syntheticLipasId: 9002714,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka'
  },
  {
    name: 'Sorsakolu',
    slug: 'sorsakolu',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/sorsakolu-taukopaikka-e92f17a9-e2f9-44b8-9b5a-f6ea6e770467',
    syntheticLipasId: 9002715,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka'
  },
  {
    name: 'Sorsajärvi',
    slug: 'sorsajarvi',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/evon-retkeilyalue/aktiviteetit-ja-reitit/retkeily-ja-ulkoilu',
    syntheticLipasId: 9002716,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Evajärvi',
    slug: 'evajarvi',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/evon-retkeilyalue/aktiviteetit-ja-reitit/retkeily-ja-ulkoilu',
    syntheticLipasId: 9002717,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Hakojärvi',
    slug: 'hakojarvi',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl:
      'https://www.luontoon.fi/fi/kohteet/evon-retkeilyalue/aktiviteetit-ja-reitit/retkeily-ja-ulkoilu',
    syntheticLipasId: 9002718,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Haarajärvi',
    slug: 'haarajarvi',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/haarajarven-pysakointialue-pysakointi-193036',
    syntheticLipasId: 9002719,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Niemisjärvi',
    slug: 'niemisjarvi',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/niemisjarvi-kohdekokonaisuus-78fca936-87c5-4740-83c5-cafb9fe14376',
    syntheticLipasId: 9002720,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvialue'
  },
  {
    name: 'Vähä-Koukkujärvi',
    slug: 'vaha-koukkujarvi',
    initialParentSlug: 'evon-retkeilyalue',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/vaha-koukkujarvi-taukopaikka-1bc4e752-5350-4ac9-b315-32ca77f0a573',
    syntheticLipasId: 9002721,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi'
  },
  {
    name: 'Kokko',
    slug: 'kokko',
    initialParentSlug: 'perameren-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kokko-kohdekokonaisuus-f7d7670d-a1f8-4c47-b12e-4182f777b29f',
    syntheticLipasId: 9002722,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 24.19938065, lat: 65.60658366 }
  },
  {
    name: 'Leveäkari',
    slug: 'leveakari',
    initialParentSlug: 'selkameren-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/leveakari-luontotorni-kohdekokonaisuus-7f8aacaa-9174-402b-b31f-dcaf54e90457',
    syntheticLipasId: 9002723,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Luontotorni',
    markerPoint: { lon: 21.59609457, lat: 61.53232296 }
  },
  {
    name: 'Ulkotammion telttailualue',
    slug: 'ulkotammion-telttailualue',
    initialParentSlug: 'itaisen-suomenlahden-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/ulkotammion-telttailualue-taukopaikka-5a6e5d2a-62e7-4c8e-a3ae-782b2feb8cf9',
    syntheticLipasId: 9002724,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Telttailualue',
    markerPoint: { lon: 27.45728696, lat: 60.34723917 }
  },
  {
    name: 'Ulko-Tammio itälahti',
    slug: 'ulko-tammio-italahti',
    initialParentSlug: 'itaisen-suomenlahden-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/ulko-tammio-italahti-taukopaikka-99f4d076-bbd1-49d3-bfe1-e8a1844e8efa',
    syntheticLipasId: 9002725,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 27.459164, lat: 60.34805846 }
  },
  {
    name: 'Ulko-Tammio autiotupa',
    slug: 'ulko-tammio-autiotupa',
    initialParentSlug: 'itaisen-suomenlahden-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/ulko-tammio-autiotupa-tupa-72d6e522-887f-473c-852e-324a93137c9c',
    syntheticLipasId: 9002726,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Autiotupa',
    markerPoint: { lon: 27.4565135, lat: 60.35097849 }
  },
  {
    name: 'Luontokeskus Ukko',
    slug: 'luontokeskus-ukko',
    initialParentSlug: 'kolin-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/luontokeskus-ukko-kohdekokonaisuus-c2028f4d-5b73-44cc-952d-50be71fe0fc1',
    syntheticLipasId: 9002727,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Luontokeskus',
    markerPoint: { lon: 29.80570152, lat: 63.09594373 }
  },
  {
    name: 'Moronvuori päivätupa',
    slug: 'moronvuori-paivatupa',
    initialParentSlug: 'valkmusan-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/moronvuori-paivatupa-ja-polttopuusuoja-taukopaikka-8dc1984f-a516-404b-b471-0c852d216b8f',
    syntheticLipasId: 9002728,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Päivätupa',
    markerPoint: { lon: 26.75834059, lat: 60.56498694 }
  },
  {
    name: 'Virkkulan katselutasanne',
    slug: 'virkkulan-katselutasanne',
    initialParentSlug: 'liminganlahti',
    initialIsRestStop: true,
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/virkkulan-katselutasanne-liminka-500999',
    syntheticLipasId: 9002729,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Katselutasanne',
    markerPoint: { lon: 25.31049325, lat: 64.82915742 }
  },
  {
    name: 'Luontokeskus',
    slug: 'liminganlahden-luontokeskus',
    initialParentSlug: 'liminganlahti',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/liminganlahden-luontokeskus-dce0bd49-5ad1-416f-8228-e8a21a3685aa',
    syntheticLipasId: 9002730,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Luontokeskus',
    markerPoint: { lon: 25.31059194, lat: 64.82419776 }
  },
  {
    name: 'Turasenlammit',
    slug: 'turasenlammit',
    initialParentSlug: 'leivonmaen-kansallispuisto',
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/turasenlampi-penkki-levahdyspaikka-216840',
    syntheticLipasId: 9002731,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampialue',
    markerPoint: { lon: 26.0052321, lat: 61.89193425 }
  },
  {
    name: 'Luontokeskus',
    slug: 'teijon-luontokeskus',
    initialParentSlug: 'teijon-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/teijon-luontokeskus-kohdekokonaisuus-1e9879bb-d886-404a-accd-2ba3c185e41e',
    syntheticLipasId: 9002732,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Luontokeskus',
    markerPoint: { lon: 22.93617172, lat: 60.21013999 }
  },
  {
    name: 'Maailmanperintöportti',
    slug: 'maailmanperintoportti',
    initialParentSlug: 'merenkurkun-maailmanperintoalue',
    initialIsRestStop: true,
    parkUrl:
      'https://www.vaasa.fi/merenkurkun-saariston-maailmanperintokohde/maailmanperintoportti/',
    syntheticLipasId: 9002733,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Vierailukeskus',
    markerPoint: { lon: 21.4620629, lat: 63.2072037 }
  },
  {
    name: 'Rantapiha',
    slug: 'rantapiha',
    initialParentSlug: 'kurjenrahkan-kansallispuisto',
    initialIsRestStop: true,
    parkUrl: 'https://nousiainen.fi/vapaa-aika-ja-hyvinvointi/tapahtumat/nahtavyydet/',
    syntheticLipasId: 9002734,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Virkistysalue',
    markerPoint: { lon: 22.3898617, lat: 60.7433733 },
    initialDescription:
      'Rantapiha on Nousiaisten kunnan virkistysalue Savojärven rannalla, Kurjenrahkan kansallispuiston ulkopuolella.'
  },
  {
    name: 'Svedjehamn',
    slug: 'svedjehamn',
    initialParentSlug: 'merenkurkun-maailmanperintoalue',
    parkUrl:
      'https://www.vaasa.fi/merenkurkun-saariston-maailmanperintokohde/koe-merenkurkku/merenkurkun-saariston-helmet/',
    syntheticLipasId: 9002735,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Satama',
    markerPoint: { lon: 21.2993335, lat: 63.359466 }
  },
  {
    name: 'Björköby',
    slug: 'bjorkoby',
    initialParentSlug: 'merenkurkun-maailmanperintoalue',
    parkUrl: 'https://www.rky.fi/read/asp/r_kohde_det.aspx?KOHDE_ID=1679',
    syntheticLipasId: 9002736,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Kylä',
    markerPoint: { lon: 21.3235398, lat: 63.3448024 }
  },
  {
    name: 'Replot hamn',
    slug: 'replot-hamn',
    initialParentSlug: 'merenkurkun-maailmanperintoalue',
    parkUrl:
      'https://mustasaari.fi/asuminen-ja-yhteiskunta/liikenne-ja-infrastruktuuri/satamat-ja-laiturit',
    syntheticLipasId: 9002737,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Satama',
    markerPoint: { lon: 21.4435339, lat: 63.2356415 }
  },
  {
    name: 'Pyhän Laurin kirkko',
    slug: 'pyhan-laurin-kirkko',
    initialParentSlug: 'helsingin-pitajan-kirkonkyla',
    parkUrl:
      'https://kirkkovantaalla.fi/kirkot-tilat-ja-hautausmaat/kirkot-ja-kappelit/vantaan-pyhan-laurin-kirkko/',
    syntheticLipasId: 9002738,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Kirkko',
    locationLabel: 'Kirkkotie 45',
    postalCode: '01510',
    postalOffice: 'Vantaa'
  },
  {
    name: 'Kirkonkylän mylly',
    slug: 'kirkonkylan-mylly',
    initialParentSlug: 'helsingin-pitajan-kirkonkyla',
    parkUrl: 'https://www.finna.fi/Record/vantaa.rakennus%3A101752333A?lng=fi',
    syntheticLipasId: 9002739,
    parkTypeSlug: 'cultural-history-area',
    displayTypeName: 'Mylly',
    locationLabel: 'Myllykuja 6',
    postalCode: '01510',
    postalOffice: 'Vantaa'
  },
  {
    name: 'Lehdos',
    slug: 'lehdos',
    initialParentSlug: 'liesjarven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/lehdos-pysakointialue-pysakointi-2472',
    syntheticLipasId: 9002740,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 23.87834741, lat: 60.6528938 }
  },
  {
    name: 'Pirttilahti',
    slug: 'pirttilahti',
    initialParentSlug: 'liesjarven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/pirttilahti-pysakointialue-pysakointi-2475',
    syntheticLipasId: 9002741,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 23.84310883, lat: 60.68325211 }
  },
  {
    name: 'Pehku',
    slug: 'pehku',
    initialParentSlug: 'torronsuon-kansallispuisto',
    initialIsRestStop: true,
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/pehku-pysakointialue-pysakointi-212714',
    syntheticLipasId: 9002742,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 23.56787326, lat: 60.73015181 }
  },
  {
    name: 'Peukalolammikangas',
    slug: 'peukalolamminkangas',
    initialParentSlug: 'liesjarven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/peukalolamminkangas-pysakointilalue-pysakointi-198414',
    syntheticLipasId: 9002743,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 23.89587337, lat: 60.69450985 }
  },
  {
    name: 'Peukaloinen',
    slug: 'peukaloinen',
    initialParentSlug: 'liesjarven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/peukaloinen-kohdekokonaisuus-3e5974f1-878a-472c-b403-8b7b95946ba5',
    syntheticLipasId: 9002744,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 23.88959164, lat: 60.69742487 }
  },
  {
    name: 'Peukalolammi',
    slug: 'peukalolammi',
    initialParentSlug: 'liesjarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/peukalolampi-taukopaikka-a78cdbdc-8fd6-47dc-9959-68691de019b2',
    syntheticLipasId: 9002745,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi',
    markerPoint: { lon: 23.8915343, lat: 60.69905755 }
  },
  {
    name: 'Kaksvetinen',
    slug: 'kaksvetinen',
    initialParentSlug: 'liesjarven-kansallispuisto',
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kaksvetinen-taukopaikka-9d253db7-c32e-4a0f-a171-ab27d25bf711',
    syntheticLipasId: 9002746,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi',
    markerPoint: { lon: 23.87128853, lat: 60.70168464 }
  },
  {
    name: 'Sikomäki',
    slug: 'sikomaki',
    initialParentSlug: 'liesjarven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/sikomaki-pysakointialue-pysakointi-140344',
    syntheticLipasId: 9002748,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 23.89600176, lat: 60.69188554 }
  },
  {
    name: 'Pikku-Katavalammi',
    slug: 'pikku-katavalammi',
    initialParentSlug: 'liesjarven-kansallispuisto',
    parkUrl: 'https://www.openstreetmap.org/way/31180301',
    syntheticLipasId: 9002749,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Lampi',
    markerPoint: { lon: 23.89994902, lat: 60.6913657 }
  },
  {
    name: 'Kalkkiuunintie',
    slug: 'kalkkiuunintie',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kalkkiuunintie-p-alue-kohdekokonaisuus-f61331bc-32d4-4186-b2d4-d2f9baadca5b',
    syntheticLipasId: 9002750,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 25.1483076, lat: 60.29377332 },
    locationLabel: 'Kalkkiuunintie 8',
    postalCode: '01200',
    postalOffice: 'Vantaa'
  },
  {
    name: 'Tasakallio',
    slug: 'tasakallio',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/tasakallio-p-alue-kohdekokonaisuus-7fb8d7cc-b303-4c21-9ba7-a72bba25a78b',
    syntheticLipasId: 9002751,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 25.15651758, lat: 60.28082961 },
    locationLabel: 'Tasakalliontie 1',
    postalCode: '01200',
    postalOffice: 'Vantaa'
  },
  {
    name: 'Källängen',
    slug: 'kallangen',
    initialParentSlug: 'sipoonkorven-kansallispuisto',
    initialIsRestStop: true,
    parkUrl:
      'https://www.luontoon.fi/fi/palvelut/kallangen-kohdekokonaisuus-fa65ca4a-3412-4a57-b21a-c351310b0587',
    syntheticLipasId: 9002752,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Taukopaikka',
    markerPoint: { lon: 25.19724749, lat: 60.35232607 },
    locationLabel: 'Länsitie 152',
    postalCode: '04130',
    postalOffice: 'Sipoo'
  },
  {
    name: 'Otsamo',
    slug: 'otsamo',
    initialParentSlug: 'inarin-retkeilyalue',
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/ocomas-otsamo-paivatupa-paivatupa-1609',
    syntheticLipasId: 9002763,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Tunturi',
    locationLabel: 'Inari',
    markerPoint: { lon: 26.8379254, lat: 68.8837611 }
  },
  {
    name: 'Tuulijärvi',
    slug: 'tuulijarvi',
    initialParentSlug: 'inarin-retkeilyalue',
    parkUrl: 'https://www.luontoon.fi/fi/palvelut/tuulijarvi-tulipaikka-tulentekopaikka-221833',
    syntheticLipasId: 9002762,
    parkTypeSlug: 'outdoor-recreation-area',
    displayTypeName: 'Järvi',
    locationLabel: 'Inari',
    markerPoint: { lon: 27.1282459, lat: 68.8446643 }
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
  locationLabel: seed.locationLabel ?? seed.name,
  postalCode: seed.postalCode ?? null,
  postalOffice: seed.postalOffice ?? null,
  responseShapeVersion: 'national-park-area-v1',
  sourceUrl: `special://${seed.slug}`
}));
