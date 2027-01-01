import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import {
  yearReviewPreviewSchema,
  yearReviewShareResponseSchema
} from '../../src/contracts/year-review.js';
import { createSessionToken } from '../../src/http/session.js';
import { createMemoryStorage } from '../../src/storage/memory-storage.js';
import { createLipasPark, parkTypeFixtures } from '../fixtures/lipas.js';
import { importPublishedParkFixtures } from '../helpers/import-published-park-fixtures.js';
import { createTestDatabase } from '../helpers/test-db.js';

const authConfig = {
  cookieName: '__session',
  frontendUrl: 'http://localhost:4300',
  googleClientId: 'test-google-client-id',
  googleClientSecret: 'test-google-client-secret',
  jwtSecret: 'test-jwt-secret-at-least-32-characters-long'
};

const createAdminSessionCookie = async () => {
  const token = await createSessionToken(
    {
      email: 'admin@example.com',
      name: 'Admin User',
      picture: 'https://example.com/photo.jpg',
      role: 'admin',
      sub: 'google-user-id'
    },
    new TextEncoder().encode(authConfig.jwtSecret)
  );

  return `${authConfig.cookieName}=${token}`;
};

describe('year review routes', () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let adminSessionCookie: string;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
    adminSessionCookie = await createAdminSessionCookie();

    await importPublishedParkFixtures({
      database: testDatabase.database,
      expectedActiveCount: 3,
      now: () => '2026-05-01T09:00:00.000Z',
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [
          createLipasPark(),
          createLipasPark({
            'lipas-id': 67890,
            name: 'Seitsemisen kansallispuisto',
            location: {
              address: 'Seitsemisentie 1',
              'postal-office': 'Ylöjärvi'
            },
            properties: {
              'area-km2': 45.2
            },
            www: 'https://www.luontoon.fi/seitseminen'
          }),
          createLipasPark({
            'lipas-id': 67891,
            name: 'Evon retkeilyalue',
            type: {
              'type-code': parkTypeFixtures.stateHikingArea.typeCode
            },
            location: {
              address: 'Evontie 1',
              'postal-office': 'Evo'
            },
            properties: {
              'area-km2': 47.0
            },
            www: 'https://www.luontoon.fi/evo'
          })
        ]
      })
    });
  });

  afterEach(async () => {
    await testDatabase.dispose();
  });

  const createAuthedApp = (overrides: Parameters<typeof createApp>[0] = {}) => {
    return createApp({
      auth: authConfig,
      database: testDatabase.database,
      ...overrides
    });
  };

  const requestAsAdmin = (
    app: ReturnType<typeof createApp>,
    input: Parameters<typeof app.request>[0],
    init?: Parameters<typeof app.request>[1]
  ) => {
    const headers = new Headers(init?.headers);
    headers.set('cookie', adminSessionCookie);
    headers.set('host', 'localhost:3004');

    return app.request(input, {
      ...init,
      headers
    });
  };

  const createVisit = async (
    app: ReturnType<typeof createApp>,
    slug: string,
    body: {
      route?: string;
      status?: 'draft' | 'published';
      tripId?: number | null;
      tripStopOrder?: number;
      visitedOn: string;
    }
  ) => {
    return requestAsAdmin(app, `/api/parks/${slug}/visits`, {
      method: 'POST',
      body: JSON.stringify({ status: 'published', ...body }),
      headers: {
        'content-type': 'application/json'
      }
    });
  };

  const createTrip = async (
    app: ReturnType<typeof createApp>,
    body: {
      description?: string | null;
      name: string;
      slug?: string;
      status?: 'draft' | 'published';
    }
  ) => {
    return requestAsAdmin(app, '/api/trips', {
      method: 'POST',
      body: JSON.stringify({ status: 'published', ...body }),
      headers: {
        'content-type': 'application/json'
      }
    });
  };

  const createTestImageBuffer = async (width = 1200, height = 800) => {
    return sharp({
      create: {
        background: { b: 100, g: 150, r: 50 },
        channels: 3,
        height,
        width
      }
    })
      .jpeg()
      .toBuffer();
  };

  const uploadImages = async (
    app: ReturnType<typeof createApp>,
    visitId: number,
    files: File[]
  ) => {
    const formData = new FormData();

    for (const file of files) {
      formData.append('images', file);
    }

    return requestAsAdmin(app, `/api/visits/${visitId}/images`, {
      body: formData,
      method: 'POST'
    });
  };

  it('counts each published trip once in its visit year and freezes the count on publication', async () => {
    const app = createAuthedApp();
    const tripIds: number[] = [];
    for (const [name, status] of [
      ['Kesäretki', 'published'],
      ['Syysretki', 'published'],
      ['Vanha retki', 'published'],
      ['Luonnosretki', 'draft']
    ] as const) {
      const response = await createTrip(app, { name, status });
      expect(response.status).toBe(201);
      tripIds.push(((await response.json()) as { id: number }).id);
    }
    for (const [tripId, visitedOn] of [
      [tripIds[0]!, '2026-06-01'],
      [tripIds[0]!, '2026-06-02'],
      [tripIds[1]!, '2026-09-01'],
      [null, '2026-09-02'],
      [tripIds[3]!, '2026-09-03'],
      [tripIds[2]!, '2025-06-01']
    ] as const) {
      expect(
        (await createVisit(app, 'akasmannyn-kansallispuisto', { tripId, visitedOn })).status
      ).toBe(201);
    }
    const readPreview = async (year: number) =>
      yearReviewPreviewSchema.parse(
        await (await requestAsAdmin(app, `/api/year-review/${year}/preview`)).json()
      );
    expect((await readPreview(2026)).story.summary).toMatchObject({
      tripCount: 2,
      visitCount: 5,
      distinctParkCount: 1
    });
    expect((await readPreview(2025)).story.summary).toMatchObject({ tripCount: 1 });
    expect((await readPreview(2024)).story.summary).toMatchObject({ tripCount: 0 });
    const published = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'POST'
    });
    const { shareId } = (await published.json()) as { shareId: string };
    await createVisit(app, 'akasmannyn-kansallispuisto', {
      tripId: tripIds[2]!,
      visitedOn: '2026-10-01'
    });
    const updated = await readPreview(2026);
    expect(updated.story.summary).toMatchObject({ tripCount: 3 });
    expect(updated.story.visitMap.events).toHaveLength(6);
    const share = yearReviewShareResponseSchema.parse(
      await (await app.request(`/api/year-review/shares/${shareId}`)).json()
    );
    expect(share.story.summary).toMatchObject({ tripCount: 2 });
    expect(share.story.visitMap.events).toHaveLength(5);
  });

  it('builds an admin-only preview from existing visits and trips', async () => {
    const app = createAuthedApp();
    const tripResponse = await createTrip(app, {
      description: 'Kesäreissu Kainuuseen',
      name: 'Kesäreissu 2026'
    });
    const trip = (await tripResponse.json()) as { id: number };

    await createVisit(app, 'akasmannyn-kansallispuisto', {
      route: 'North trail',
      tripId: trip.id,
      tripStopOrder: 1,
      visitedOn: '2026-01-15'
    });
    await createVisit(app, 'seitsemisen-kansallispuisto', {
      route: 'Harjupolku',
      tripId: trip.id,
      tripStopOrder: 2,
      visitedOn: '2026-07-20'
    });

    const requestedAt = Date.now();
    const previewResponse = await requestAsAdmin(app, '/api/year-review/2026/preview');
    const previewBody = (await previewResponse.json()) as {
      generatedAt: string;
      publishInfo: {
        publicUrl: string | null;
        publishedAt: string | null;
        publishedShareId: string | null;
        sharePath: string | null;
      };
      status: 'draft' | 'published';
      story: {
        cards: Array<{ kind: string }>;
        summary: {
          distinctParkCount: number;
          imageCount: number;
          newParkCount: number;
          visitCount: number;
        };
        year: number;
      };
      year: number;
    };

    expect(previewResponse.status).toBe(200);
    expect(previewResponse.headers.get('cache-control')).toBe('private, no-store');
    expect(previewBody.year).toBe(2026);
    const generatedAt = Date.parse(previewBody.generatedAt);
    expect(generatedAt).toBeGreaterThanOrEqual(requestedAt);
    expect(generatedAt).toBeLessThanOrEqual(Date.now());
    expect(previewBody.status).toBe('draft');
    expect(previewBody.publishInfo).toEqual({
      publicUrl: null,
      publishedAt: null,
      publishedShareId: null,
      sharePath: null
    });
    expect(previewBody.story.year).toBe(2026);
    expect(previewBody.story.summary).toMatchObject({
      distinctParkCount: 2,
      imageCount: 0,
      visitCount: 2
    });
    expect(previewBody.story.cards.map((card) => card.kind)).toEqual(
      expect.arrayContaining([
        'intro',
        'milestone',
        'photo-highlight',
        'profile',
        'trip-highlight',
        'seasonal',
        'summary'
      ])
    );
  });

  it('builds a preview without photo highlight assets when the selected year has no visits', async () => {
    const app = createAuthedApp();

    const previewResponse = await requestAsAdmin(app, '/api/year-review/2027/preview');
    const previewBody = (await previewResponse.json()) as {
      story: {
        cards: Array<
          | { kind: string }
          | {
              featuredImage: null;
              kind: 'photo-highlight';
              visit: null;
            }
        >;
        summary: {
          distinctParkCount: number;
          imageCount: number;
          newParkCount: number;
          visitCount: number;
        };
      };
      year: number;
    };

    expect(previewResponse.status).toBe(200);
    expect(previewBody.year).toBe(2027);
    expect(yearReviewPreviewSchema.parse(previewBody).story.visitMap).toEqual({
      destinations: [],
      events: []
    });
    expect(previewBody.story.summary).toMatchObject({
      distinctParkCount: 0,
      imageCount: 0,
      newParkCount: 0,
      visitCount: 0
    });

    const photoHighlightCard = previewBody.story.cards.find(
      (
        card
      ): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'photo-highlight' }> =>
        card.kind === 'photo-highlight'
    );

    expect(photoHighlightCard).toMatchObject({
      featuredImage: null,
      kind: 'photo-highlight',
      visit: null
    });
  });

  it('resolves milestone, photo, trip, and new national park images to fresh public urls for preview and legacy share reads', async () => {
    const apiKey = 'test-secret-key';
    const storage = createMemoryStorage();
    const app = createAuthedApp({
      apiKey,
      getPublicMediaUrl: (key) => `https://api.example.test/assets/media/${key}`,
      storage
    });
    type StoryImage = {
      alt: string | null;
      fullHeight: number | null;
      fullUrl: string;
      fullWidth: number | null;
      thumbHeight: number | null;
      thumbUrl: string;
      thumbWidth: number | null;
    };
    type StoryCard =
      | { kind: 'intro' | 'profile' | 'seasonal' | 'summary' }
      | {
          featuredImage: StoryImage | null;
          kind: 'milestone';
          milestone: 'first-visit' | 'last-visit';
        }
      | {
          featuredImage: StoryImage | null;
          kind: 'photo-highlight';
        }
      | {
          featuredImage: StoryImage | null;
          kind: 'trip-highlight';
        }
      | {
          kind: 'new-parks';
          parks: Array<{
            featuredImage: StoryImage | null;
            park: {
              name: string;
              slug: string;
            };
            visitedOn: string;
          }>;
        };

    const tripResponse = await createTrip(app, {
      description: 'Vuosikatsauskuville oma reissu',
      name: 'Vuosikatsaus 2026'
    });
    const trip = (await tripResponse.json()) as { id: number };
    const imageBuffer = await createTestImageBuffer();
    const firstImageFile = new File([imageBuffer], 'first.jpg', { type: 'image/jpeg' });
    const photoLeadImageFile = new File([imageBuffer], 'photo-lead.jpg', { type: 'image/jpeg' });
    const photoExtraImageFile = new File([imageBuffer], 'photo-extra.jpg', { type: 'image/jpeg' });
    const tripImageFile = new File([imageBuffer], 'trip.jpg', { type: 'image/jpeg' });
    const lastImageFile = new File([imageBuffer], 'last.jpg', { type: 'image/jpeg' });

    const firstVisitResponse = await createVisit(app, 'akasmannyn-kansallispuisto', {
      tripId: trip.id,
      tripStopOrder: 1,
      visitedOn: '2026-03-10'
    });
    const firstVisit = (await firstVisitResponse.json()) as { id: number };

    const photoVisitResponse = await createVisit(app, 'evon-retkeilyalue', {
      tripId: trip.id,
      tripStopOrder: 2,
      visitedOn: '2026-04-12'
    });
    const photoVisit = (await photoVisitResponse.json()) as { id: number };

    const tripVisitResponse = await createVisit(app, 'seitsemisen-kansallispuisto', {
      tripId: trip.id,
      tripStopOrder: 3,
      visitedOn: '2026-06-18'
    });
    const tripVisit = (await tripVisitResponse.json()) as { id: number };

    const lastVisitResponse = await createVisit(app, 'akasmannyn-kansallispuisto', {
      tripId: trip.id,
      tripStopOrder: 4,
      visitedOn: '2026-10-02'
    });
    const lastVisit = (await lastVisitResponse.json()) as { id: number };

    const firstUploadResponse = await uploadImages(app, firstVisit.id, [firstImageFile]);
    expect(firstUploadResponse.status).toBe(201);

    const photoUploadResponse = await uploadImages(app, photoVisit.id, [
      photoLeadImageFile,
      photoExtraImageFile
    ]);
    expect(photoUploadResponse.status).toBe(201);

    const tripUploadResponse = await uploadImages(app, tripVisit.id, [tripImageFile]);
    expect(tripUploadResponse.status).toBe(201);

    const lastUploadResponse = await uploadImages(app, lastVisit.id, [lastImageFile]);
    expect(lastUploadResponse.status).toBe(201);

    const previewResponse = await requestAsAdmin(app, '/api/year-review/2026/preview');
    const previewBody = (await previewResponse.json()) as {
      story: {
        cards: StoryCard[];
      };
    };
    const previewFirstVisitCard = previewBody.story.cards.find(
      (card): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'milestone' }> =>
        card.kind === 'milestone' && 'milestone' in card && card.milestone === 'first-visit'
    );
    const previewLastVisitCard = previewBody.story.cards.find(
      (card): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'milestone' }> =>
        card.kind === 'milestone' && 'milestone' in card && card.milestone === 'last-visit'
    );
    const previewPhotoCard = previewBody.story.cards.find(
      (
        card
      ): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'photo-highlight' }> =>
        card.kind === 'photo-highlight'
    );
    const previewTripCard = previewBody.story.cards.find(
      (
        card
      ): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'trip-highlight' }> =>
        card.kind === 'trip-highlight'
    );
    const previewNewParksCard = previewBody.story.cards.find(
      (card): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'new-parks' }> =>
        card.kind === 'new-parks'
    );

    expect(previewFirstVisitCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Äkäsmännyn kansallispuisto 2026-03-10',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(previewLastVisitCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Äkäsmännyn kansallispuisto 2026-10-02',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(previewPhotoCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Evon retkeilyalue 2026-04-12',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(previewTripCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Seitsemisen kansallispuisto 2026-06-18',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(previewNewParksCard?.parks).toEqual([
      expect.objectContaining({
        park: {
          name: 'Äkäsmännyn kansallispuisto',
          slug: 'akasmannyn-kansallispuisto'
        },
        visitedOn: '2026-03-10'
      }),
      expect.objectContaining({
        park: {
          name: 'Seitsemisen kansallispuisto',
          slug: 'seitsemisen-kansallispuisto'
        },
        visitedOn: '2026-06-18'
      })
    ]);
    expect(
      previewNewParksCard?.parks.every((parkMoment) =>
        parkMoment.featuredImage?.fullUrl.includes('https://memory-storage.test/')
      )
    ).toBe(true);
    expect(previewFirstVisitCard?.featuredImage?.fullUrl).toContain('https://memory-storage.test/');
    expect(previewLastVisitCard?.featuredImage?.thumbUrl).toContain('https://memory-storage.test/');
    expect(previewPhotoCard?.featuredImage?.fullUrl).toContain('https://memory-storage.test/');
    expect(previewTripCard?.featuredImage?.thumbUrl).toContain('https://memory-storage.test/');

    const publishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'POST'
    });
    const publishBody = (await publishResponse.json()) as {
      shareId: string;
    };

    await testDatabase.client.execute({
      sql: "UPDATE year_review_shares SET story_json = json_remove(story_json, '$.summary.tripCount') WHERE share_id = ?",
      args: [publishBody.shareId]
    });

    const shareResponse = await app.request(`/api/year-review/shares/${publishBody.shareId}`, {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const shareBody = (await shareResponse.json()) as {
      story: {
        cards: StoryCard[];
      };
    };
    const map = yearReviewPreviewSchema.parse(previewBody).story.visitMap;
    expect(map.events).toEqual([
      { destination: 0, month: 3, day: 10 },
      { destination: 1, month: 4, day: 12 },
      { destination: 2, month: 6, day: 18 },
      { destination: 0, month: 10, day: 2 }
    ]);
    expect(map.destinations).toHaveLength(3);
    expect(map.destinations[0]).toEqual({
      name: expect.any(String),
      point: { lat: expect.any(Number), lon: expect.any(Number) }
    });
    expect(yearReviewShareResponseSchema.parse(shareBody).story.visitMap).toEqual(map);

    const shareFirstVisitCard = shareBody.story.cards.find(
      (card): card is Extract<(typeof shareBody.story.cards)[number], { kind: 'milestone' }> =>
        card.kind === 'milestone' && 'milestone' in card && card.milestone === 'first-visit'
    );
    const shareLastVisitCard = shareBody.story.cards.find(
      (card): card is Extract<(typeof shareBody.story.cards)[number], { kind: 'milestone' }> =>
        card.kind === 'milestone' && 'milestone' in card && card.milestone === 'last-visit'
    );
    const sharePhotoCard = shareBody.story.cards.find(
      (
        card
      ): card is Extract<(typeof shareBody.story.cards)[number], { kind: 'photo-highlight' }> =>
        card.kind === 'photo-highlight'
    );
    const shareTripCard = shareBody.story.cards.find(
      (card): card is Extract<(typeof shareBody.story.cards)[number], { kind: 'trip-highlight' }> =>
        card.kind === 'trip-highlight'
    );
    const shareNewParksCard = shareBody.story.cards.find(
      (card): card is Extract<(typeof shareBody.story.cards)[number], { kind: 'new-parks' }> =>
        card.kind === 'new-parks'
    );

    expect(shareResponse.status).toBe(200);
    expect(yearReviewShareResponseSchema.parse(shareBody).story.summary).not.toHaveProperty(
      'tripCount'
    );
    expect(shareFirstVisitCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Äkäsmännyn kansallispuisto 2026-03-10',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(shareLastVisitCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Äkäsmännyn kansallispuisto 2026-10-02',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(sharePhotoCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Evon retkeilyalue 2026-04-12',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(shareTripCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Seitsemisen kansallispuisto 2026-06-18',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(shareNewParksCard?.parks).toEqual([
      expect.objectContaining({
        park: {
          name: 'Äkäsmännyn kansallispuisto',
          slug: 'akasmannyn-kansallispuisto'
        },
        visitedOn: '2026-03-10'
      }),
      expect.objectContaining({
        park: {
          name: 'Seitsemisen kansallispuisto',
          slug: 'seitsemisen-kansallispuisto'
        },
        visitedOn: '2026-06-18'
      })
    ]);
    expect(shareFirstVisitCard?.featuredImage?.fullUrl).toContain(
      'https://api.example.test/assets/media/'
    );
    expect(shareLastVisitCard?.featuredImage?.thumbUrl).toContain(
      'https://api.example.test/assets/media/'
    );
    expect(sharePhotoCard?.featuredImage?.fullUrl).toContain(
      'https://api.example.test/assets/media/'
    );
    expect(shareTripCard?.featuredImage?.thumbUrl).toContain(
      'https://api.example.test/assets/media/'
    );
    expect(
      shareNewParksCard?.parks.every((parkMoment) =>
        parkMoment.featuredImage?.thumbUrl.includes('https://api.example.test/assets/media/')
      )
    ).toBe(true);
  });

  it('keeps trip-highlight featuredImage populated in preview and share when the trip only has highlighted image visits', async () => {
    const apiKey = 'test-secret-key';
    const storage = createMemoryStorage();
    const app = createAuthedApp({ apiKey, storage });
    const tripResponse = await createTrip(app, {
      description: 'Fallback image case for year review',
      name: 'Fallback Trip 2026'
    });
    const trip = (await tripResponse.json()) as { id: number };
    const imageBuffer = await createTestImageBuffer();
    const firstImageFile = new File([imageBuffer], 'first.jpg', { type: 'image/jpeg' });

    const firstVisitResponse = await createVisit(app, 'akasmannyn-kansallispuisto', {
      tripId: trip.id,
      tripStopOrder: 1,
      visitedOn: '2026-03-10'
    });
    const firstVisit = (await firstVisitResponse.json()) as { id: number };

    const lastVisitResponse = await createVisit(app, 'evon-retkeilyalue', {
      tripId: trip.id,
      tripStopOrder: 2,
      visitedOn: '2026-10-02'
    });
    const lastVisit = (await lastVisitResponse.json()) as { id: number };

    const firstUploadResponse = await uploadImages(app, firstVisit.id, [firstImageFile]);
    expect(firstUploadResponse.status).toBe(201);

    const previewResponse = await requestAsAdmin(app, '/api/year-review/2026/preview');
    const previewBody = (await previewResponse.json()) as {
      story: {
        cards: Array<
          | { kind: string }
          | {
              featuredImage: {
                alt: string | null;
                fullHeight: number | null;
                fullUrl: string;
                fullWidth: number | null;
                thumbHeight: number | null;
                thumbUrl: string;
                thumbWidth: number | null;
              } | null;
              kind: 'trip-highlight';
            }
        >;
      };
    };
    const previewTripCard = previewBody.story.cards.find(
      (
        card
      ): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'trip-highlight' }> =>
        card.kind === 'trip-highlight'
    );

    expect(lastVisit.id).toBeGreaterThan(firstVisit.id);
    expect(previewTripCard?.featuredImage).toMatchObject({
      alt: 'Kuva käynniltä Äkäsmännyn kansallispuisto 2026-03-10',
      fullHeight: 800,
      fullWidth: 1200
    });
    expect(previewTripCard?.featuredImage?.fullUrl).toContain('https://memory-storage.test/');
    expect(previewTripCard?.featuredImage?.thumbUrl).toContain('https://memory-storage.test/');

    const publishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'POST'
    });
    const publishBody = (await publishResponse.json()) as {
      shareId: string;
    };

    const shareResponse = await app.request(`/api/year-review/shares/${publishBody.shareId}`, {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const shareBody = (await shareResponse.json()) as {
      story: {
        cards: Array<
          | { kind: string }
          | {
              featuredImage: {
                alt: string | null;
                fullHeight: number | null;
                fullUrl: string;
                fullWidth: number | null;
                thumbHeight: number | null;
                thumbUrl: string;
                thumbWidth: number | null;
              } | null;
              kind: 'trip-highlight';
            }
        >;
      };
    };
    const shareTripCard = shareBody.story.cards.find(
      (card): card is Extract<(typeof shareBody.story.cards)[number], { kind: 'trip-highlight' }> =>
        card.kind === 'trip-highlight'
    );

    expect(shareResponse.status).toBe(200);
    expect(shareTripCard?.featuredImage).toEqual(previewTripCard?.featuredImage ?? null);
  });

  it('drops the photo highlight image from the response when a fresh public url cannot be resolved', async () => {
    const baseStorage = createMemoryStorage();
    const storageWithMissingThumbUrl = {
      ...baseStorage,
      getPresignedUrl: async (key: string, expiresInSeconds: number) => {
        if (key.endsWith('-thumb.jpg')) {
          return '';
        }

        return baseStorage.getPresignedUrl(key, expiresInSeconds);
      }
    };
    const app = createAuthedApp({ storage: storageWithMissingThumbUrl });

    const visitResponse = await createVisit(app, 'akasmannyn-kansallispuisto', {
      visitedOn: '2026-06-07'
    });
    const visitBody = (await visitResponse.json()) as { id: number };
    const imageBuffer = await createTestImageBuffer();
    const imageFile = new File([imageBuffer], 'year-review.jpg', { type: 'image/jpeg' });

    const uploadResponse = await uploadImages(app, visitBody.id, [imageFile]);
    expect(uploadResponse.status).toBe(201);

    const previewResponse = await requestAsAdmin(app, '/api/year-review/2026/preview');
    const previewBody = (await previewResponse.json()) as {
      story: {
        cards: Array<
          | { kind: string }
          | {
              featuredImage: null;
              kind: 'photo-highlight';
            }
        >;
      };
    };
    const previewPhotoCard = previewBody.story.cards.find(
      (
        card
      ): card is Extract<(typeof previewBody.story.cards)[number], { kind: 'photo-highlight' }> =>
        card.kind === 'photo-highlight'
    );

    expect(previewResponse.status).toBe(200);
    expect(previewPhotoCard?.featuredImage).toBeNull();
  });

  it('returns a published preview state and reuses the share id when republishing the same year', async () => {
    const app = createAuthedApp();

    await createVisit(app, 'akasmannyn-kansallispuisto', {
      visitedOn: '2026-03-12'
    });

    const firstPublishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'POST'
    });
    const firstPublishBody = (await firstPublishResponse.json()) as {
      publicUrl: string;
      publishedAt: string;
      shareId: string;
      sharePath: string;
    };
    const secondPublishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'POST'
    });
    const secondPublishBody = (await secondPublishResponse.json()) as {
      publicUrl: string;
      publishedAt: string;
      shareId: string;
      sharePath: string;
    };
    const previewResponse = await requestAsAdmin(app, '/api/year-review/2026/preview');
    const previewBody = (await previewResponse.json()) as {
      publishInfo: {
        publicUrl: string | null;
        publishedAt: string | null;
        publishedShareId: string | null;
        sharePath: string | null;
      };
      status: 'draft' | 'published';
    };

    expect(firstPublishResponse.status).toBe(200);
    expect(secondPublishResponse.status).toBe(200);
    expect(secondPublishBody.shareId).toBe(firstPublishBody.shareId);
    expect(secondPublishBody.sharePath).toBe(firstPublishBody.sharePath);
    expect(previewResponse.status).toBe(200);
    expect(previewBody.status).toBe('published');
    expect(previewBody.publishInfo).toEqual({
      publicUrl: firstPublishBody.publicUrl,
      publishedAt: secondPublishBody.publishedAt,
      publishedShareId: firstPublishBody.shareId,
      sharePath: firstPublishBody.sharePath
    });
  });

  it('publishes a tokenized share snapshot and serves it to authorized callers', async () => {
    const apiKey = 'test-secret-key';
    const app = createAuthedApp({ apiKey });

    await createVisit(app, 'akasmannyn-kansallispuisto', {
      route: 'North trail',
      visitedOn: '2026-06-07'
    });

    const requestedAt = Date.now();
    const publishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'POST'
    });
    const publishBody = (await publishResponse.json()) as {
      publicUrl: string;
      publishedAt: string;
      shareId: string;
      sharePath: string;
    };

    expect(publishResponse.status).toBe(200);
    expect(publishResponse.headers.get('cache-control')).toBe('private, no-store');
    expect(publishBody.shareId).toMatch(/^[0-9a-f-]{36}$/);
    expect(publishBody.sharePath).toBe(`/vuosikatsaus/jako/${publishBody.shareId}`);
    expect(publishBody.publicUrl).toBe(
      `http://localhost:4300/vuosikatsaus/jako/${publishBody.shareId}`
    );
    const publishedAt = Date.parse(publishBody.publishedAt);
    expect(publishedAt).toBeGreaterThanOrEqual(requestedAt);
    expect(publishedAt).toBeLessThanOrEqual(Date.now());

    const shareResponse = await app.request(`/api/year-review/shares/${publishBody.shareId}`, {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const shareBody = (await shareResponse.json()) as {
      publishedAt: string;
      shareId: string;
      story: {
        summary: {
          visitCount: number;
        };
        year: number;
      };
      year: number;
    };

    expect(shareResponse.status).toBe(200);
    expect(shareResponse.headers.get('cache-control')).toBe('private, no-store');
    expect(shareBody.shareId).toBe(publishBody.shareId);
    expect(shareBody.year).toBe(2026);
    expect(shareBody.publishedAt).toBe(publishBody.publishedAt);
    expect(shareBody.story.year).toBe(2026);
    expect(shareBody.story.summary.visitCount).toBe(1);
  });

  it('keeps preview and publish admin-only while requiring the api key for share reads', async () => {
    const apiKey = 'test-secret-key';
    const app = createAuthedApp({ apiKey });

    const unauthorizedPreviewResponse = await app.request('/api/year-review/2026/preview', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const unauthorizedPublishResponse = await app.request('/api/year-review/2026/publish', {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const unauthorizedShareResponse = await app.request(
      '/api/year-review/shares/11111111-1111-4111-8111-111111111111',
      {
        headers: {
          'x-forwarded-for': '203.0.113.1'
        }
      }
    );

    expect(unauthorizedPreviewResponse.status).toBe(401);
    expect(unauthorizedPublishResponse.status).toBe(401);
    expect(unauthorizedShareResponse.status).toBe(401);
  });

  it('requires an admin session in the route handler for localhost preview and unpublish requests', async () => {
    const apiKey = 'test-secret-key';
    const app = createAuthedApp({ apiKey });

    const previewResponse = await app.request('/api/year-review/2026/preview', {
      headers: {
        host: 'localhost:3004'
      }
    });
    const unpublishResponse = await app.request('/api/year-review/2026/publish', {
      method: 'DELETE',
      headers: {
        host: 'localhost:3004'
      }
    });

    expect(previewResponse.status).toBe(401);
    expect(unpublishResponse.status).toBe(401);
  });

  it('unpublishes an existing share and makes the public token return not found', async () => {
    const app = createAuthedApp();

    await createVisit(app, 'akasmannyn-kansallispuisto', {
      visitedOn: '2026-06-07'
    });

    const publishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'POST'
    });
    const published = (await publishResponse.json()) as { shareId: string };

    const unpublishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'DELETE'
    });

    expect(unpublishResponse.status).toBe(204);
    expect(unpublishResponse.headers.get('cache-control')).toBe('private, no-store');

    const shareResponse = await app.request(`/api/year-review/shares/${published.shareId}`, {
      headers: {
        authorization: 'Bearer test-secret-key',
        'x-forwarded-for': '203.0.113.1'
      }
    });

    expect(shareResponse.status).toBe(404);
    expect(shareResponse.headers.get('cache-control')).toBe('private, no-store');
  });

  it('returns not found when unpublishing a year without a published share', async () => {
    const app = createAuthedApp();

    const unpublishResponse = await requestAsAdmin(app, '/api/year-review/2026/publish', {
      method: 'DELETE'
    });
    const unpublishBody = (await unpublishResponse.json()) as { error: string };

    expect(unpublishResponse.status).toBe(404);
    expect(unpublishResponse.headers.get('cache-control')).toBe('private, no-store');
    expect(unpublishBody).toEqual({
      error: 'Published year review share not found.'
    });
  });
});
