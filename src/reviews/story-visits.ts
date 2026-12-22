export type ReviewTrail = { id: number; name: string; slug: string };

export type ReviewTimelineVisit = {
  markerPoint?: { lat: number; lon: number };
  createdAt: string;
  id: number;
  imageCount: number;
  park: {
    hasMagnet: boolean;
    name: string;
    slug: string;
    typeLabel: string;
    typeSlug: string;
  };
  route: string | null;
  trip: {
    id: number;
    name: string;
    slug: string;
  } | null;
  tripStopOrder: number | null;
  additionalAreas?: string[] | undefined;
  additionalTrails?: string[] | undefined;
  areas?: ReviewTrail[] | undefined;
  trails: ReviewTrail[];
  visitedOn: string;
};

export type ReviewTrip = {
  dateRange: {
    end: string;
    start: string;
  } | null;
  description: string | null;
  id: number;
  name: string;
  slug: string;
  visitCount: number;
};

export type ReviewVisitReference = {
  id: number;
  imageCount: number;
  park: {
    name: string;
    slug: string;
  };
  route: string | null;
  trip: {
    id: number;
    name: string;
    slug: string;
  } | null;
  additionalAreas?: string[] | undefined;
  additionalTrails?: string[] | undefined;
  areas?: ReviewTrail[] | undefined;
  trails?: ReviewTrail[];
  visitedOn: string;
};

export type ReviewStoryImageAsset = {
  alt: string | null;
  fullHeight: number | null;
  fullKey: string;
  fullWidth: number | null;
  thumbHeight: number | null;
  thumbKey: string;
  thumbWidth: number | null;
};

export const compareVisitsByNarrativeOrder = (
  left: ReviewTimelineVisit,
  right: ReviewTimelineVisit
) => {
  return (
    left.visitedOn.localeCompare(right.visitedOn) ||
    left.createdAt.localeCompare(right.createdAt) ||
    left.id - right.id
  );
};

const NATIONAL_PARK_TYPE_SLUG = 'national-park';

export const isIncludedInNewParksDataset = (park: ReviewTimelineVisit['park']) =>
  park.typeSlug === NATIONAL_PARK_TYPE_SLUG || park.hasMagnet;

export const toVisitReference = (visit: ReviewTimelineVisit): ReviewVisitReference => ({
  id: visit.id,
  imageCount: visit.imageCount,
  park: {
    name: visit.park.name,
    slug: visit.park.slug
  },
  route: visit.route,
  trip: visit.trip,
  additionalAreas: visit.additionalAreas,
  additionalTrails: visit.additionalTrails,
  areas: visit.areas,
  trails: visit.trails,
  visitedOn: visit.visitedOn
});

export const getFeaturedImageForVisit = (
  visit: ReviewTimelineVisit | null,
  visitImagesByVisitId: Map<number, ReviewStoryImageAsset[]>
) => {
  if (!visit) {
    return null;
  }

  const image = visitImagesByVisitId.get(visit.id)?.[0] ?? null;

  if (!image) {
    return null;
  }

  return {
    ...image,
    alt: `Kuva käynniltä ${visit.park.name} ${visit.visitedOn}`
  };
};
