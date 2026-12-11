import { describe, expect, it } from 'vitest';

import type { ReviewTimelineVisit, ReviewTrip } from '../../src/reviews/story-visits.js';
import { buildYearReviewStory, createYearReviewSharePath } from '../../src/year-review/story.js';

const createTrip = (overrides: Partial<ReviewTrip> = {}): ReviewTrip => {
  return {
    dateRange: {
      end: '2026-10-02',
      start: '2026-03-10'
    },
    description: null,
    id: 1,
    name: 'Alpha Trip',
    slug: 'alpha-trip',
    visitCount: 1,
    ...overrides
  };
};

const createVisit = (overrides: Partial<ReviewTimelineVisit> = {}): ReviewTimelineVisit => {
  return {
    createdAt: '2026-03-10T09:00:00.000Z',
    id: 1,
    imageCount: 0,
    park: {
      hasMagnet: true,
      name: 'Akasmännyn kansallispuisto',
      slug: 'akasmannyn-kansallispuisto',
      typeLabel: 'Kansallispuisto',
      typeSlug: 'national-park'
    },
    route: null,
    trip: {
      id: 1,
      name: 'Alpha Trip',
      slug: 'alpha-trip'
    },
    tripStopOrder: null,
    trails: [],
    visitedOn: '2026-03-10',
    ...overrides
  };
};

describe('year review story builder', () => {
  it('builds share paths with the public frontend route shape', () => {
    expect(createYearReviewSharePath('share-123')).toBe('/vuosikatsaus/jako/share-123');
  });

  it('prefers an explicitly selected trip image for the trip highlight', () => {
    const story = buildYearReviewStory({
      tripFeaturedImagesByTripId: new Map([
        [
          1,
          {
            alt: null,
            fullHeight: 900,
            fullKey: 'trip-cover/full.jpg',
            fullWidth: 1200,
            thumbHeight: 180,
            thumbKey: 'trip-cover/thumb.jpg',
            thumbWidth: 240
          }
        ]
      ]),
      trips: [createTrip()],
      visits: [createVisit()],
      year: 2026
    });
    const card = story.cards.find((entry) => entry.kind === 'trip-highlight');

    expect(card?.kind === 'trip-highlight' && card.featuredImage?.fullKey).toBe(
      'trip-cover/full.jpg'
    );
  });

  it('returns a minimal empty-state story when the requested year has no visits', () => {
    const story = buildYearReviewStory({
      trips: [],
      visits: [
        createVisit({
          createdAt: '2025-01-10T09:00:00.000Z',
          id: 99,
          visitedOn: '2025-01-10'
        })
      ],
      year: 2026
    });
    const profileCard = story.cards.find((card) => card.kind === 'profile');
    const photoHighlightCard = story.cards.find((card) => card.kind === 'photo-highlight');
    const seasonalCard = story.cards.find((card) => card.kind === 'seasonal');

    expect(story.summary).toEqual({
      tripCount: 0,
      activeMonthCount: 0,
      distinctParkCount: 0,
      imageCount: 0,
      newParkCount: 0,
      revisitedParkCount: 0,
      visitCount: 0,
      visitsBySeason: {
        autumn: 0,
        spring: 0,
        summer: 0,
        winter: 0
      }
    });
    expect(story.cards).toEqual([
      {
        kind: 'intro',
        primaryStat: {
          key: 'visitCount',
          value: 0
        },
        year: 2026
      },
      {
        featuredImage: null,
        kind: 'photo-highlight',
        totalImageCount: 0,
        visit: null
      },
      {
        busiestMonth: null,
        busiestWeekday: null,
        kind: 'profile',
        mostVisitedPark: null,
        topRoute: null,
        topTypeLabel: null
      },
      {
        kind: 'seasonal',
        strongestSeason: null,
        visitsBySeason: {
          autumn: 0,
          spring: 0,
          summer: 0,
          winter: 0
        }
      },
      {
        highlights: ['0 visits', '0 distinct parks', '0 photos'],
        kind: 'summary'
      }
    ]);
    expect(profileCard).toBeDefined();
    expect(photoHighlightCard).toBeDefined();
    expect(seasonalCard).toBeDefined();
  });

  it('covers spring and autumn visits and breaks tied trip highlights by trip name', () => {
    const trips = [
      createTrip({
        id: 2,
        name: 'Beta Trip',
        slug: 'beta-trip'
      }),
      createTrip()
    ];
    const visits = [
      createVisit({
        createdAt: '2025-08-20T09:00:00.000Z',
        id: 10,
        park: {
          hasMagnet: true,
          name: 'Akasmännyn kansallispuisto',
          slug: 'akasmannyn-kansallispuisto',
          typeLabel: 'Kansallispuisto',
          typeSlug: 'national-park'
        },
        trip: null,
        visitedOn: '2025-08-20'
      }),
      createVisit({
        id: 11,
        trip: {
          id: 2,
          name: 'Beta Trip',
          slug: 'beta-trip'
        },
        visitedOn: '2026-10-02'
      }),
      createVisit({
        id: 12,
        imageCount: 0,
        park: {
          hasMagnet: true,
          name: 'Seitsemisen kansallispuisto',
          slug: 'seitsemisen-kansallispuisto',
          typeLabel: 'Kansallispuisto',
          typeSlug: 'national-park'
        },
        trip: {
          id: 1,
          name: 'Alpha Trip',
          slug: 'alpha-trip'
        },
        visitedOn: '2026-03-10'
      })
    ];

    const story = buildYearReviewStory({
      trips,
      visits,
      year: 2026
    });
    const tripHighlightCard = story.cards.find((card) => card.kind === 'trip-highlight');
    const seasonalCard = story.cards.find((card) => card.kind === 'seasonal');

    expect(story.summary.visitsBySeason).toEqual({
      autumn: 1,
      spring: 1,
      summer: 0,
      winter: 0
    });
    expect(story.summary.newParkCount).toBe(1);
    expect(story.summary.revisitedParkCount).toBe(1);
    expect(tripHighlightCard).toEqual({
      featuredImage: null,
      kind: 'trip-highlight',
      trip: {
        dateRange: {
          end: '2026-10-02',
          start: '2026-03-10'
        },
        id: 1,
        imageCount: 0,
        name: 'Alpha Trip',
        slug: 'alpha-trip',
        visitCount: 1
      }
    });
    expect(seasonalCard).toEqual({
      kind: 'seasonal',
      strongestSeason: 'autumn',
      visitsBySeason: {
        autumn: 1,
        spring: 1,
        summer: 0,
        winter: 0
      }
    });
  });

  it('keeps the strongest photo visit image as a stable asset reference', () => {
    const story = buildYearReviewStory({
      trips: [],
      visitImagesByVisitId: new Map([
        [
          1,
          [
            {
              alt: 'Kuva käynniltä Akasmännyn kansallispuisto 2026-03-10',
              fullHeight: 900,
              fullKey: 'visits/1/alpha-full.jpg',
              fullWidth: 1400,
              thumbHeight: 450,
              thumbKey: 'visits/1/alpha-thumb.jpg',
              thumbWidth: 700
            }
          ]
        ]
      ]),
      visits: [
        createVisit({
          id: 1,
          imageCount: 3,
          visitedOn: '2026-03-10'
        }),
        createVisit({
          createdAt: '2026-04-11T09:00:00.000Z',
          id: 2,
          imageCount: 1,
          visitedOn: '2026-04-11'
        })
      ],
      year: 2026
    });

    expect(story.cards).toEqual(
      expect.arrayContaining([
        {
          featuredImage: {
            alt: 'Kuva käynniltä Akasmännyn kansallispuisto 2026-03-10',
            fullHeight: 900,
            fullKey: 'visits/1/alpha-full.jpg',
            fullWidth: 1400,
            thumbHeight: 450,
            thumbKey: 'visits/1/alpha-thumb.jpg',
            thumbWidth: 700
          },
          kind: 'milestone',
          milestone: 'first-visit',
          visit: expect.objectContaining({
            id: 1
          })
        },
        {
          featuredImage: {
            alt: 'Kuva käynniltä Akasmännyn kansallispuisto 2026-03-10',
            fullHeight: 900,
            fullKey: 'visits/1/alpha-full.jpg',
            fullWidth: 1400,
            thumbHeight: 450,
            thumbKey: 'visits/1/alpha-thumb.jpg',
            thumbWidth: 700
          },
          kind: 'photo-highlight',
          totalImageCount: 4,
          visit: expect.objectContaining({
            id: 1
          })
        }
      ])
    );
  });

  it('orders same-day visits deterministically and ignores missing trip records', () => {
    const story = buildYearReviewStory({
      trips: [],
      visits: [
        createVisit({
          createdAt: '2026-06-10T10:00:00.000Z',
          id: 2,
          trip: {
            id: 999,
            name: 'Ghost Trip',
            slug: 'ghost-trip'
          },
          visitedOn: '2026-06-10'
        }),
        createVisit({
          createdAt: '2026-06-10T10:00:00.000Z',
          id: 1,
          park: {
            hasMagnet: true,
            name: 'Seitsemisen kansallispuisto',
            slug: 'seitsemisen-kansallispuisto',
            typeLabel: 'Kansallispuisto',
            typeSlug: 'national-park'
          },
          trip: {
            id: 999,
            name: 'Ghost Trip',
            slug: 'ghost-trip'
          },
          visitedOn: '2026-06-10'
        })
      ],
      year: 2026
    });

    expect(story.cards).toEqual(
      expect.arrayContaining([
        {
          featuredImage: null,
          kind: 'milestone',
          milestone: 'first-visit',
          visit: expect.objectContaining({
            id: 1
          })
        },
        {
          featuredImage: null,
          kind: 'milestone',
          milestone: 'last-visit',
          visit: expect.objectContaining({
            id: 2
          })
        }
      ])
    );
    expect(story.cards.some((card) => card.kind === 'trip-highlight')).toBe(false);
  });

  it('uses visit images for milestones, trip highlights, and new national parks without reusing the trip image visit', () => {
    const story = buildYearReviewStory({
      trips: [createTrip()],
      visitImagesByVisitId: new Map([
        [
          1,
          [
            {
              alt: null,
              fullHeight: 900,
              fullKey: 'visits/1/first-full.jpg',
              fullWidth: 1400,
              thumbHeight: 450,
              thumbKey: 'visits/1/first-thumb.jpg',
              thumbWidth: 700
            }
          ]
        ],
        [
          2,
          [
            {
              alt: null,
              fullHeight: 900,
              fullKey: 'visits/2/photo-full.jpg',
              fullWidth: 1400,
              thumbHeight: 450,
              thumbKey: 'visits/2/photo-thumb.jpg',
              thumbWidth: 700
            }
          ]
        ],
        [
          3,
          [
            {
              alt: null,
              fullHeight: 900,
              fullKey: 'visits/3/trip-full.jpg',
              fullWidth: 1400,
              thumbHeight: 450,
              thumbKey: 'visits/3/trip-thumb.jpg',
              thumbWidth: 700
            }
          ]
        ],
        [
          4,
          [
            {
              alt: null,
              fullHeight: 900,
              fullKey: 'visits/4/last-full.jpg',
              fullWidth: 1400,
              thumbHeight: 450,
              thumbKey: 'visits/4/last-thumb.jpg',
              thumbWidth: 700
            }
          ]
        ]
      ]),
      visits: [
        createVisit({
          id: 1,
          imageCount: 1,
          visitedOn: '2026-03-10'
        }),
        createVisit({
          createdAt: '2026-04-12T09:00:00.000Z',
          id: 2,
          imageCount: 4,
          park: {
            hasMagnet: true,
            name: 'Helvetinjärven kansallispuisto',
            slug: 'helvetinjarven-kansallispuisto',
            typeLabel: 'Kansallispuisto',
            typeSlug: 'national-park'
          },
          visitedOn: '2026-04-12'
        }),
        createVisit({
          createdAt: '2026-06-18T09:00:00.000Z',
          id: 3,
          imageCount: 2,
          park: {
            hasMagnet: true,
            name: 'Seitsemisen kansallispuisto',
            slug: 'seitsemisen-kansallispuisto',
            typeLabel: 'Kansallispuisto',
            typeSlug: 'national-park'
          },
          visitedOn: '2026-06-18'
        }),
        createVisit({
          createdAt: '2026-10-02T09:00:00.000Z',
          id: 4,
          imageCount: 1,
          park: {
            hasMagnet: false,
            name: 'Evon retkeilyalue',
            slug: 'evon-retkeilyalue',
            typeLabel: 'Retkeilyalue',
            typeSlug: 'state-hiking-area'
          },
          visitedOn: '2026-10-02'
        }),
        createVisit({
          createdAt: '2025-08-20T09:00:00.000Z',
          id: 99,
          imageCount: 1,
          park: {
            hasMagnet: true,
            name: 'Helvetinjärven kansallispuisto',
            slug: 'helvetinjarven-kansallispuisto',
            typeLabel: 'Kansallispuisto',
            typeSlug: 'national-park'
          },
          visitedOn: '2025-08-20'
        })
      ],
      year: 2026
    });

    expect(story.cards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          featuredImage: expect.objectContaining({
            fullKey: 'visits/1/first-full.jpg',
            thumbKey: 'visits/1/first-thumb.jpg'
          }),
          kind: 'milestone',
          milestone: 'first-visit',
          visit: expect.objectContaining({
            id: 1
          })
        }),
        expect.objectContaining({
          featuredImage: expect.objectContaining({
            fullKey: 'visits/4/last-full.jpg',
            thumbKey: 'visits/4/last-thumb.jpg'
          }),
          kind: 'milestone',
          milestone: 'last-visit',
          visit: expect.objectContaining({
            id: 4
          })
        }),
        expect.objectContaining({
          featuredImage: expect.objectContaining({
            fullKey: 'visits/2/photo-full.jpg',
            thumbKey: 'visits/2/photo-thumb.jpg'
          }),
          kind: 'photo-highlight',
          visit: expect.objectContaining({
            id: 2
          })
        }),
        expect.objectContaining({
          featuredImage: expect.objectContaining({
            fullKey: 'visits/3/trip-full.jpg',
            thumbKey: 'visits/3/trip-thumb.jpg'
          }),
          kind: 'trip-highlight',
          trip: expect.objectContaining({
            id: 1
          })
        }),
        expect.objectContaining({
          kind: 'new-parks',
          parks: [
            expect.objectContaining({
              featuredImage: expect.objectContaining({
                fullKey: 'visits/1/first-full.jpg',
                thumbKey: 'visits/1/first-thumb.jpg'
              }),
              park: {
                name: 'Akasmännyn kansallispuisto',
                slug: 'akasmannyn-kansallispuisto'
              },
              trails: [],
              visitedOn: '2026-03-10'
            }),
            expect.objectContaining({
              featuredImage: expect.objectContaining({
                fullKey: 'visits/3/trip-full.jpg',
                thumbKey: 'visits/3/trip-thumb.jpg'
              }),
              park: {
                name: 'Seitsemisen kansallispuisto',
                slug: 'seitsemisen-kansallispuisto'
              },
              trails: [],
              visitedOn: '2026-06-18'
            })
          ]
        })
      ])
    );
  });

  it('includes new magnet parks in the new-parks dataset even when they are not national parks', () => {
    const story = buildYearReviewStory({
      trips: [],
      visits: [
        createVisit({
          id: 1,
          visitedOn: '2026-03-10'
        }),
        createVisit({
          createdAt: '2026-04-12T09:00:00.000Z',
          id: 2,
          park: {
            hasMagnet: true,
            name: 'Evon retkeilyalue',
            slug: 'evon-retkeilyalue',
            typeLabel: 'Retkeilyalue',
            typeSlug: 'state-hiking-area'
          },
          trip: null,
          visitedOn: '2026-04-12'
        }),
        createVisit({
          createdAt: '2026-05-18T09:00:00.000Z',
          id: 3,
          park: {
            hasMagnet: false,
            name: 'Porkkalan virkistysalue',
            slug: 'porkkalan-virkistysalue',
            typeLabel: 'Virkistysalue',
            typeSlug: 'recreation-area'
          },
          trip: null,
          visitedOn: '2026-05-18'
        })
      ],
      year: 2026
    });

    expect(story.cards.find((card) => card.kind === 'new-parks')).toEqual({
      kind: 'new-parks',
      parks: [
        {
          featuredImage: null,
          park: {
            name: 'Akasmännyn kansallispuisto',
            slug: 'akasmannyn-kansallispuisto'
          },
          trails: [],
          visitedOn: '2026-03-10'
        },
        {
          featuredImage: null,
          park: {
            name: 'Evon retkeilyalue',
            slug: 'evon-retkeilyalue'
          },
          trails: [],
          visitedOn: '2026-04-12'
        }
      ]
    });
  });

  it('falls back to another highlighted trip visit image when the trip has no dedicated image visit left', () => {
    const story = buildYearReviewStory({
      trips: [createTrip()],
      visitImagesByVisitId: new Map([
        [
          1,
          [
            {
              alt: null,
              fullHeight: 900,
              fullKey: 'visits/1/first-full.jpg',
              fullWidth: 1400,
              thumbHeight: 450,
              thumbKey: 'visits/1/first-thumb.jpg',
              thumbWidth: 700
            }
          ]
        ]
      ]),
      visits: [
        createVisit({
          id: 1,
          imageCount: 3,
          visitedOn: '2026-03-10'
        }),
        createVisit({
          createdAt: '2026-10-02T09:00:00.000Z',
          id: 2,
          imageCount: 0,
          park: {
            hasMagnet: false,
            name: 'Evon retkeilyalue',
            slug: 'evon-retkeilyalue',
            typeLabel: 'Retkeilyalue',
            typeSlug: 'state-hiking-area'
          },
          visitedOn: '2026-10-02'
        })
      ],
      year: 2026
    });

    expect(story.cards).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          featuredImage: expect.objectContaining({
            alt: 'Kuva käynniltä Akasmännyn kansallispuisto 2026-03-10'
          }),
          kind: 'trip-highlight',
          trip: expect.objectContaining({
            id: 1,
            imageCount: 3,
            visitCount: 2
          })
        })
      ])
    );
  });
});
