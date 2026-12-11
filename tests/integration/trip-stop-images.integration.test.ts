import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import * as repositories from '../../src/db/repositories.js';
import { mediaUploads, tripStopImages } from '../../src/db/schema.js';
import { createSessionToken } from '../../src/http/session.js';
import { createMemoryStorage } from '../../src/storage/memory-storage.js';
import type { StorageClient } from '../../src/storage/types.js';
import { createLipasPark } from '../fixtures/lipas.js';
import { importPublishedParkFixtures } from '../helpers/import-published-park-fixtures.js';
import { createTestDatabase } from '../helpers/test-db.js';

const authConfig = {
  cookieName: '__session',
  frontendUrl: 'http://localhost:4300',
  googleClientId: 'test-google-client-id',
  googleClientSecret: 'test-google-client-secret',
  jwtSecret: 'test-jwt-secret-at-least-32-characters-long'
};

describe('Trip stop image routes', () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let storage: ReturnType<typeof createMemoryStorage>;
  let adminSessionCookie: string;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
    storage = createMemoryStorage();
    adminSessionCookie = await createSessionToken(
      {
        email: 'admin@example.com',
        name: 'Admin User',
        picture: 'https://example.com/photo.jpg',
        role: 'admin',
        sub: 'google-user-id'
      },
      new TextEncoder().encode(authConfig.jwtSecret)
    ).then((token) => `${authConfig.cookieName}=${token}`);

    await importPublishedParkFixtures({
      database: testDatabase.database,
      expectedActiveCount: 1,
      now: () => '2026-05-01T09:00:00.000Z',
      sourceUrl: 'https://example.test/lipas',
      fetchSource: async () => ({
        items: [createLipasPark()]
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

    return app.request(input, {
      ...init,
      headers
    });
  };

  const createTestImageBuffer = async (width = 800, height = 600) => {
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

  const createTripStopFixture = async () => {
    const app = createAuthedApp({ storage });

    const tripResponse = await requestAsAdmin(app, '/api/trips', {
      body: JSON.stringify({
        name: 'Kesäreissu 2026',
        status: 'published',
        startingPoint: {
          coordinate: {
            lat: 60.1699,
            lon: 24.9384
          },
          label: 'Helsinki'
        }
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const trip = (await tripResponse.json()) as { id: number; slug: string };

    await requestAsAdmin(app, '/api/parks/akasmannyn-kansallispuisto/visits', {
      body: JSON.stringify({
        status: 'published',
        tripId: trip.id,
        tripStopOrder: 1,
        visitedOn: '2026-06-07'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });

    const stopResponse = await requestAsAdmin(app, `/api/trips/${trip.id}/stops`, {
      body: JSON.stringify({
        location: {
          coordinate: {
            lat: 61.3167,
            lon: 22.1333
          },
          label: 'ABC Huittinen'
        },
        note: 'Lunch break',
        tripStopOrder: 2,
        visitedOn: '2026-06-07'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const stop = (await stopResponse.json()) as { id: number };

    return {
      app,
      stopId: stop.id,
      tripId: trip.id,
      tripSlug: trip.slug
    };
  };

  const uploadImages = async (stopId: number, files: File[]) => {
    const app = createAuthedApp({ storage });
    const formData = new FormData();
    for (const file of files) {
      formData.append('images', file);
    }

    return requestAsAdmin(app, `/api/trip-stops/${stopId}/images`, {
      body: formData,
      method: 'POST'
    });
  };

  const createDirectUploadPlan = async (
    stopId: number,
    file: File,
    app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    })
  ) => {
    return requestAsAdmin(app, `/api/trip-stops/${stopId}/images/upload-url`, {
      body: JSON.stringify({
        contentType: file.type,
        fileSizeBytes: file.size,
        originalName: file.name
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
  };

  it('uploads, reorders, and deletes trip stop images through trip detail responses', async () => {
    const { app, stopId, tripId, tripSlug } = await createTripStopFixture();
    const firstFile = new File([await createTestImageBuffer()], 'first.jpg', {
      type: 'image/jpeg'
    });
    const secondFile = new File([await createTestImageBuffer()], 'second.jpg', {
      type: 'image/jpeg'
    });

    const uploadResponse = await uploadImages(stopId, [firstFile, secondFile]);
    const uploadBody = (await uploadResponse.json()) as {
      images: Array<{ displayOrder: number; id: number; originalName: string | null }>;
    };

    expect(uploadResponse.status).toBe(201);
    expect(uploadBody.images).toHaveLength(2);
    expect(uploadBody.images[0]!.originalName).toBe('first.jpg');
    expect(uploadBody.images[1]!.originalName).toBe('second.jpg');

    const reorderResponse = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/reorder`, {
      body: JSON.stringify({
        imageIds: [uploadBody.images[1]!.id, uploadBody.images[0]!.id]
      }),
      headers: { 'content-type': 'application/json' },
      method: 'PATCH'
    });

    expect(reorderResponse.status).toBe(204);

    const tripDetailResponse = await requestAsAdmin(app, `/api/trips/${tripId}`);
    const tripDetailBody = (await tripDetailResponse.json()) as {
      itinerary: Array<
        | { kind: 'visit' }
        | {
            kind: 'stop';
            stop: {
              id: number;
              images: Array<{ id: number; originalName: string | null }>;
            };
          }
      >;
    };

    expect(tripDetailResponse.status).toBe(200);
    expect(tripDetailBody.itinerary.find((entry) => entry.kind === 'stop')).toMatchObject({
      kind: 'stop',
      stop: {
        id: stopId,
        images: [
          {
            id: uploadBody.images[1]!.id,
            originalName: 'second.jpg'
          },
          {
            id: uploadBody.images[0]!.id,
            originalName: 'first.jpg'
          }
        ]
      }
    });

    const publicTripResponse = await app.request(`/api/trips/slug/${tripSlug}`);
    const publicTripBody = (await publicTripResponse.json()) as {
      itinerary: Array<
        | { kind: 'visit' }
        | {
            kind: 'stop';
            stop: {
              id: number;
              imageCount: number;
            };
          }
      >;
    };

    expect(publicTripResponse.status).toBe(200);
    expect(publicTripBody.itinerary.find((entry) => entry.kind === 'stop')).toMatchObject({
      kind: 'stop',
      stop: {
        id: stopId,
        imageCount: 2
      }
    });

    const publicStopImagesResponse = await app.request(
      `/api/trips/slug/${tripSlug}/stops/${stopId}/images`
    );
    const publicStopImagesBody = (await publicStopImagesResponse.json()) as {
      images: Array<{ originalName: string | null }>;
      nextOffset: number | null;
    };

    expect(publicStopImagesResponse.status).toBe(200);
    expect(publicStopImagesBody).toMatchObject({
      images: [{ originalName: 'second.jpg' }, { originalName: 'first.jpg' }],
      nextOffset: null
    });

    const publicStopImagesPageResponse = await app.request(
      `/api/trips/slug/${tripSlug}/stops/${stopId}/images?limit=1`
    );
    const publicStopImagesPageBody = (await publicStopImagesPageResponse.json()) as {
      images: Array<{ originalName: string | null }>;
      nextOffset: number | null;
    };

    expect(publicStopImagesPageResponse.status).toBe(200);
    expect(publicStopImagesPageBody).toMatchObject({
      images: [{ originalName: 'second.jpg' }],
      nextOffset: 1
    });

    const deleteResponse = await requestAsAdmin(
      app,
      `/api/trip-stops/${stopId}/images/${uploadBody.images[1]!.id}`,
      {
        method: 'DELETE'
      }
    );

    expect(deleteResponse.status).toBe(204);
  });

  it('finalizes direct trip stop uploads as distinct server-produced derivatives', async () => {
    const { stopId } = await createTripStopFixture();
    const buffer = await createTestImageBuffer(1400, 900);
    const file = new File([buffer], 'cloud.jpg', { type: 'image/jpeg' });
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });

    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as {
      expiresAt: string;
      headers: { 'content-type': string };
      key: string;
      method: string;
      uploadUrl: string;
    };

    expect(initResponse.status).toBe(201);
    expect(initResponse.headers.get('cache-control')).toBe('private, no-store');
    expect(initBody.method).toBe('PUT');
    expect(initBody.headers['content-type']).toBe('image/jpeg');
    expect(initBody.key).toMatch(new RegExp(`^trip-stops/${stopId}/staged/[^/]+\\.jpg$`));
    expect(initBody.uploadUrl).toContain(initBody.key);
    await expect(
      repositories.findMediaUploadByUploadKey(testDatabase.database, initBody.key)
    ).resolves.toMatchObject({
      expiresAt: initBody.expiresAt,
      fullKey: expect.stringMatching(new RegExp(`^trip-stops/${stopId}/final/[^/]+-full\\.jpg$`)),
      parentId: stopId,
      parentType: 'trip-stop',
      settledAt: null,
      thumbKey: expect.stringMatching(new RegExp(`^trip-stops/${stopId}/final/[^/]+-thumb\\.jpg$`)),
      uploadKey: initBody.key
    });

    await storage.upload(initBody.key, buffer, file.type);

    const completeResponse = await requestAsAdmin(
      app,
      `/api/trip-stops/${stopId}/images/complete`,
      {
        body: JSON.stringify({
          fullHeight: 900,
          fullWidth: 1400,
          key: initBody.key,
          originalName: file.name
        }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      }
    );
    const completeBody = (await completeResponse.json()) as {
      image: {
        fullWidth: number | null;
        originalName: string | null;
        thumbWidth: number | null;
      };
    };

    expect(completeResponse.status).toBe(201);
    expect(completeBody.image.originalName).toBe('cloud.jpg');
    expect(completeBody.image.fullWidth).toBe(1400);
    expect(completeBody.image.thumbWidth).toBe(480);
  });

  it('returns 200 when trip stop completion persistence reports an existing image', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({ allowServerImageUploads: false, storage });
    const firstFile = new File([await createTestImageBuffer()], 'first.jpg', {
      type: 'image/jpeg'
    });
    const firstPlan = await createDirectUploadPlan(stopId, firstFile, app);
    const firstKey = ((await firstPlan.json()) as { key: string }).key;
    await storage.upload(firstKey, await createTestImageBuffer(), firstFile.type);
    await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({ key: firstKey, originalName: firstFile.name }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const [existingImage] = await testDatabase.database
      .select()
      .from(tripStopImages)
      .where(eq(tripStopImages.tripStopId, stopId));
    const secondFile = new File([await createTestImageBuffer()], 'second.jpg', {
      type: 'image/jpeg'
    });
    const secondPlan = await createDirectUploadPlan(stopId, secondFile, app);
    const secondKey = ((await secondPlan.json()) as { key: string }).key;
    await storage.upload(secondKey, await createTestImageBuffer(), secondFile.type);
    const completeSpy = vi
      .spyOn(repositories, 'completeTripStopImage')
      .mockResolvedValue({ created: false, row: existingImage! });

    try {
      const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: secondKey, originalName: secondFile.name }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });

      expect(response.status).toBe(200);
      expect(completeSpy).toHaveBeenCalledTimes(1);
    } finally {
      completeSpy.mockRestore();
    }
  });

  it('completes a valid staged trip stop upload that predates the upload ledger', async () => {
    const { stopId } = await createTripStopFixture();
    const key = `trip-stops/${stopId}/staged/pre-ledger.jpg`;
    const app = createAuthedApp({ allowServerImageUploads: false, storage });
    await storage.upload(key, await createTestImageBuffer(), 'image/jpeg');

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({ key, originalName: 'pre-ledger.jpg' }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });

    expect(response.status).toBe(201);
  });

  it('returns the same trip stop image when direct completion is retried', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'retry.jpg', { type: 'image/jpeg' });
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, await createTestImageBuffer(), file.type);

    const complete = () =>
      requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: initBody.key, originalName: file.name }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });
    const [firstResponse, retryResponse] = await Promise.all([complete(), complete()]);
    const [firstBody, retryBody] = (await Promise.all([
      firstResponse.json(),
      retryResponse.json()
    ])) as [{ image: { id: number } }, { image: { id: number } }];
    const rows = await testDatabase.database
      .select()
      .from(tripStopImages)
      .where(eq(tripStopImages.tripStopId, stopId));

    expect([firstResponse.status, retryResponse.status].sort()).toEqual([200, 201]);
    expect(firstBody.image.id).toBe(retryBody.image.id);
    expect(rows).toHaveLength(1);
  });

  it('returns 422 when a newly created trip stop upload ledger row cannot be read back', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'missing-ledger.jpg', {
      type: 'image/jpeg'
    });
    const app = createAuthedApp({ allowServerImageUploads: false, storage });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };
    const findSpy = vi.spyOn(repositories, 'findMediaUploadByUploadKey').mockResolvedValue(null);
    const createSpy = vi
      .spyOn(repositories, 'createPendingMediaUpload')
      .mockResolvedValue(undefined);

    try {
      const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: initBody.key, originalName: file.name }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });

      expect(response.status).toBe(422);
      await expect(response.json()).resolves.toEqual({
        error: 'Upload could not be prepared for completion.'
      });
    } finally {
      findSpy.mockRestore();
      createSpy.mockRestore();
    }
  });

  it('returns 422 when the trip stop upload ledger disappears before claiming completion', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'missing-during-claim.jpg', {
      type: 'image/jpeg'
    });
    const app = createAuthedApp({ allowServerImageUploads: false, storage });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };
    const pendingUpload = await repositories.findMediaUploadByUploadKey(
      testDatabase.database,
      initBody.key
    );
    await storage.upload(initBody.key, await createTestImageBuffer(), file.type);
    const findSpy = vi
      .spyOn(repositories, 'findMediaUploadByUploadKey')
      .mockResolvedValueOnce(pendingUpload)
      .mockResolvedValueOnce(null);

    try {
      const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: initBody.key, originalName: file.name }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });

      expect(response.status).toBe(422);
      await expect(response.json()).resolves.toEqual({
        error: 'Upload could not be prepared for completion.'
      });
    } finally {
      findSpy.mockRestore();
    }
  });

  it('returns 422 when another trip stop completion keeps the processing claim', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'claim-in-progress.jpg', {
      type: 'image/jpeg'
    });
    const app = createAuthedApp({ allowServerImageUploads: false, storage });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };
    await storage.upload(initBody.key, await createTestImageBuffer(), file.type);
    const claimSpy = vi.spyOn(repositories, 'claimPendingMediaUpload').mockResolvedValue(null);
    const dateNowSpy = vi.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(4_000);

    try {
      const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: initBody.key, originalName: file.name }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });

      expect(response.status).toBe(422);
      await expect(response.json()).resolves.toEqual({
        error: 'Upload completion is already in progress. Retry shortly.'
      });
      expect(claimSpy).toHaveBeenCalledTimes(1);
    } finally {
      claimSpy.mockRestore();
      dateNowSpy.mockRestore();
    }
  });

  it('keeps the first published derivatives immutable when completion races across app instances', async () => {
    const { stopId } = await createTripStopFixture();
    const firstImage = await createTestImageBuffer(800, 600);
    const secondImage = await createTestImageBuffer(400, 300);
    const file = new File([firstImage], 'race.jpg', { type: 'image/jpeg' });
    const baseStorage = createMemoryStorage();
    const stagedReadGate = (() => {
      let resolveGate: (() => void) | undefined;
      const promise = new Promise<void>((resolve) => {
        resolveGate = resolve;
      });
      return { promise, resolve: () => resolveGate?.() };
    })();
    const winnerUploadGate = (() => {
      let resolveGate: (() => void) | undefined;
      const promise = new Promise<void>((resolve) => {
        resolveGate = resolve;
      });
      return { promise, resolve: () => resolveGate?.() };
    })();
    let stagedReads = 0;
    let stagedMetadataReads = 0;
    let fullUploads = 0;
    const controlledStorage: StorageClient = {
      ...baseStorage,
      getObjectMetadata: async (key) => {
        if (key.includes('/staged/')) {
          stagedMetadataReads += 1;
        }

        return baseStorage.getObjectMetadata(key);
      },
      getObject: async (key) => {
        if (key.includes('/staged/')) {
          stagedReads += 1;
          if (stagedReads === 2) {
            await stagedReadGate.promise;
            return Buffer.from(secondImage);
          }

          return Buffer.from(firstImage);
        }

        return baseStorage.getObject(key);
      },
      upload: async (key, buffer, contentType) => {
        if (key.endsWith('-full.jpg')) {
          fullUploads += 1;
          if (fullUploads === 1) {
            await winnerUploadGate.promise;
          }
        }

        await baseStorage.upload(key, buffer, contentType);
      }
    };
    const firstApp = createAuthedApp({
      allowServerImageUploads: false,
      storage: controlledStorage
    });
    const secondApp = createAuthedApp({
      allowServerImageUploads: false,
      storage: controlledStorage
    });
    const initResponse = await createDirectUploadPlan(stopId, file, firstApp);
    const initBody = (await initResponse.json()) as { key: string };

    await baseStorage.upload(initBody.key, firstImage, file.type);

    const complete = (app: ReturnType<typeof createApp>) =>
      requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: initBody.key, originalName: file.name }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });
    const firstResponsePromise = complete(firstApp);

    while (fullUploads < 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    const secondResponsePromise = complete(secondApp);
    while (stagedMetadataReads < 2) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    winnerUploadGate.resolve();
    const firstResponse = await firstResponsePromise;
    stagedReadGate.resolve();
    const secondResponse = await secondResponsePromise;
    const [firstBody, secondBody] = (await Promise.all([
      firstResponse.json(),
      secondResponse.json()
    ])) as [
      { image: { fullHeight: number; fullWidth: number; id: number } },
      { image: { id: number } }
    ];
    const [row] = await testDatabase.database
      .select()
      .from(tripStopImages)
      .where(eq(tripStopImages.tripStopId, stopId));

    expect([firstResponse.status, secondResponse.status].sort()).toEqual([200, 201]);
    expect(firstBody.image.id).toBe(secondBody.image.id);
    expect(firstBody.image.fullWidth).toBe(800);
    expect(firstBody.image.fullHeight).toBe(600);
    expect(fullUploads).toBe(1);
    expect(row).toHaveProperty('fullKey');
    expect((await sharp((await baseStorage.getObject(row!.fullKey))!).metadata()).width).toBe(800);
    expect((await sharp((await baseStorage.getObject(row!.fullKey))!).metadata()).height).toBe(600);
    expect(
      await testDatabase.database
        .select()
        .from(tripStopImages)
        .where(eq(tripStopImages.tripStopId, stopId))
    ).toHaveLength(1);
  });

  it('returns the completed trip stop image when its staged upload has already been removed', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'retry-after-cleanup.jpg', {
      type: 'image/jpeg'
    });
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, await createTestImageBuffer(), file.type);

    const complete = () =>
      requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: initBody.key, originalName: file.name }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });
    const firstResponse = await complete();
    const firstBody = (await firstResponse.json()) as { image: { id: number } };

    await storage.delete(initBody.key);

    const retryResponse = await complete();
    const retryBody = (await retryResponse.json()) as { image: { id: number } };

    expect(firstResponse.status).toBe(201);
    expect(retryResponse.status).toBe(200);
    expect(retryBody.image.id).toBe(firstBody.image.id);
  });

  it('commits at most one concurrent direct completion when a trip stop has five images', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const imageBuffer = await createTestImageBuffer();

    const complete = (key: string, originalName: string) =>
      requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key, originalName }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });

    for (const index of Array.from({ length: 5 }, (_, position) => position)) {
      const file = new File(['image'], `existing-${index}.jpg`, { type: 'image/jpeg' });
      const initResponse = await createDirectUploadPlan(stopId, file, app);
      const initBody = (await initResponse.json()) as { key: string };

      await storage.upload(initBody.key, imageBuffer, file.type);

      expect((await complete(initBody.key, file.name)).status).toBe(201);
    }

    const firstFile = new File(['first'], 'first-race.jpg', { type: 'image/jpeg' });
    const secondFile = new File(['second'], 'second-race.jpg', { type: 'image/jpeg' });
    const [firstPlanResponse, secondPlanResponse] = await Promise.all([
      createDirectUploadPlan(stopId, firstFile, app),
      createDirectUploadPlan(stopId, secondFile, app)
    ]);
    const [firstPlan, secondPlan] = (await Promise.all([
      firstPlanResponse.json(),
      secondPlanResponse.json()
    ])) as [{ key: string }, { key: string }];

    await Promise.all([
      storage.upload(firstPlan.key, imageBuffer, firstFile.type),
      storage.upload(secondPlan.key, imageBuffer, secondFile.type)
    ]);

    const [firstCompletion, secondCompletion] = await Promise.all([
      complete(firstPlan.key, firstFile.name),
      complete(secondPlan.key, secondFile.name)
    ]);
    const rows = await testDatabase.database
      .select()
      .from(tripStopImages)
      .where(eq(tripStopImages.tripStopId, stopId));

    expect([firstCompletion.status, secondCompletion.status].sort()).toEqual([201, 422]);
    expect(rows).toHaveLength(6);
  });

  it('returns 404 when creating a direct trip stop upload plan for a missing stop', async () => {
    const file = new File([await createTestImageBuffer()], 'missing.jpg', { type: 'image/jpeg' });
    const response = await createDirectUploadPlan(99999, file);
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(404);
    expect(body.error).toContain('Trip stop not found');
  });

  it('returns 413 when a direct trip stop upload plan declares a file above the size limit', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([Buffer.alloc(16 * 1024 * 1024)], 'huge.jpg', { type: 'image/jpeg' });

    const response = await createDirectUploadPlan(stopId, file);
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(413);
    expect(body.error).toBe('File too large.');
  });

  it('requires an admin session for direct trip stop upload plan creation', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });

    const response = await app.request(`/api/trip-stops/${stopId}/images/upload-url`, {
      body: JSON.stringify({
        contentType: 'image/jpeg',
        fileSizeBytes: 1024,
        originalName: 'private.jpg'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(body.error).toBe('Unauthorized');
  });

  it('returns 422 when a stored direct trip stop upload has an unsupported content type', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(
      stopId,
      new File(['hello'], 'bad.jpg', { type: 'image/jpeg' }),
      app
    );
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, Buffer.from('hello'), 'text/plain');

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({
        key: initBody.key,
        originalName: 'bad.jpg'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toContain('Unsupported file type');
  });

  it('returns 422 when a direct trip stop upload declared as an image cannot be decoded', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(
      stopId,
      new File(['not an image'], 'corrupt.jpg', { type: 'image/jpeg' }),
      app
    );
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, Buffer.from('not an image'), 'image/jpeg');

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({ key: initBody.key }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toBe('Invalid image content.');
  });

  it('returns 422 when direct trip stop upload metadata is missing a content type', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(
      stopId,
      new File(['hello'], 'unknown.jpg', { type: 'image/jpeg' }),
      app
    );
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, Buffer.from('hello'), 'image/jpeg');
    vi.spyOn(storage, 'getObjectMetadata').mockResolvedValueOnce({
      contentLength: 5,
      contentType: undefined as unknown as string
    });

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({
        key: initBody.key,
        originalName: 'unknown.jpg'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toContain('Unsupported file type');
  });

  it.each([
    ['exceeds the stored size limit', 15 * 1024 * 1024 + 1, 413, 'File too large.'],
    ['has a zero stored size', 0, 422, 'Invalid stored file size.'],
    ['has a negative stored size', -1, 422, 'Invalid stored file size.'],
    ['has no stored size', null, 422, 'Invalid stored file size.']
  ])(
    'rejects a direct trip stop upload that %s',
    async (_scenario, contentLength, status, error) => {
      const { stopId } = await createTripStopFixture();
      const app = createAuthedApp({
        allowServerImageUploads: false,
        storage
      });
      const initResponse = await createDirectUploadPlan(
        stopId,
        new File(['small'], 'stored-size.jpg', { type: 'image/jpeg' }),
        app
      );
      const initBody = (await initResponse.json()) as { key: string };

      await storage.upload(initBody.key, await createTestImageBuffer(), 'image/jpeg');
      vi.spyOn(storage, 'getObjectMetadata').mockResolvedValueOnce({
        contentLength,
        contentType: 'image/jpeg'
      });

      const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
        body: JSON.stringify({ key: initBody.key }),
        headers: { 'content-type': 'application/json' },
        method: 'POST'
      });
      const body = (await response.json()) as { error: string };
      const rows = await testDatabase.database
        .select()
        .from(tripStopImages)
        .where(eq(tripStopImages.tripStopId, stopId));

      expect(response.status).toBe(status);
      expect(body.error).toBe(error);
      expect(rows).toHaveLength(0);
    }
  );

  it('accepts a direct trip stop upload at the stored size limit', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(
      stopId,
      new File(['small'], 'stored-limit.jpg', { type: 'image/jpeg' }),
      app
    );
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, await createTestImageBuffer(), 'image/jpeg');
    vi.spyOn(storage, 'getObjectMetadata').mockResolvedValueOnce({
      contentLength: 15 * 1024 * 1024,
      contentType: 'image/jpeg'
    });

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({ key: initBody.key }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const rows = await testDatabase.database
      .select()
      .from(tripStopImages)
      .where(eq(tripStopImages.tripStopId, stopId));

    expect(response.status).toBe(201);
    expect(rows[0]?.fileSizeBytes).toBeGreaterThan(0);
  });

  it('returns 422 when completing a direct trip stop upload before the object exists in storage', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'pending.jpg', { type: 'image/jpeg' });
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({
        fullHeight: 600,
        fullWidth: 800,
        key: initBody.key,
        originalName: file.name
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toContain('Upload is missing');
  });

  it('requires an admin session for direct trip stop upload completion', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });

    const response = await app.request(`/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({
        key: `trip-stops/${stopId}/private.jpg`,
        originalName: 'private.jpg'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(body.error).toBe('Unauthorized');
  });

  it('returns 404 when completing a direct trip stop upload for a missing stop', async () => {
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });

    const response = await requestAsAdmin(app, '/api/trip-stops/99999/images/complete', {
      body: JSON.stringify({
        key: 'trip-stops/99999/missing.jpg',
        originalName: 'missing.jpg'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(404);
    expect(body.error).toContain('Trip stop not found');
  });

  it('returns 422 when a direct trip stop upload key belongs to a different stop', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({
        key: 'trip-stops/99999/wrong.jpg',
        originalName: 'wrong.jpg'
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toContain('does not belong to this trip stop');
  });

  it('rejects a structurally valid trip stop key when its pending-upload record belongs elsewhere', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'mismatched-ledger.jpg', {
      type: 'image/jpeg'
    });
    const app = createAuthedApp({ allowServerImageUploads: false, storage });
    const plan = await createDirectUploadPlan(stopId, file, app);
    const { key } = (await plan.json()) as { key: string };

    await testDatabase.database
      .update(mediaUploads)
      .set({ parentType: 'visit' })
      .where(eq(mediaUploads.uploadKey, key));

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({ key, originalName: file.name }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });

    expect(response.status).toBe(422);
  });

  it('returns 422 when direct trip stop upload completion fails validation', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'late-failure.jpg', {
      type: 'image/jpeg'
    });
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, await createTestImageBuffer(), file.type);

    const spy = vi
      .spyOn(repositories, 'completeTripStopImage')
      .mockRejectedValueOnce(
        new repositories.RepositoryValidationError('Trip stop already has the maximum of 6 images.')
      );

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({
        key: initBody.key,
        originalName: file.name
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toContain('maximum of 6 images');

    spy.mockRestore();
  });

  it('returns 500 when direct trip stop upload completion fails unexpectedly', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File([await createTestImageBuffer()], 'boom.jpg', { type: 'image/jpeg' });
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const initResponse = await createDirectUploadPlan(stopId, file, app);
    const initBody = (await initResponse.json()) as { key: string };

    await storage.upload(initBody.key, await createTestImageBuffer(), file.type);

    const spy = vi
      .spyOn(repositories, 'completeTripStopImage')
      .mockRejectedValueOnce(new Error('boom'));

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/complete`, {
      body: JSON.stringify({
        key: initBody.key,
        originalName: file.name
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST'
    });

    expect(response.status).toBe(500);

    spy.mockRestore();
  });

  it('uses the final key as an upload identity for compatible repository callers', async () => {
    const { stopId } = await createTripStopFixture();
    const fullKey = `trip-stops/${stopId}/final/legacy-full.jpg`;

    const result = await repositories.completeTripStopImage(testDatabase.database, {
      createdAt: '2026-05-01T09:00:00.000Z',
      displayOrder: 0,
      fullKey,
      mimeType: 'image/jpeg',
      thumbKey: `trip-stops/${stopId}/final/legacy-thumb.jpg`,
      tripStopId: stopId,
      updatedAt: '2026-05-01T09:00:00.000Z'
    });

    expect(result).toMatchObject({ created: true, row: { uploadKey: fullKey } });
  });

  it('rejects completion when the processing claim has expired', async () => {
    const { stopId } = await createTripStopFixture();

    await expect(
      repositories.completeTripStopImage(testDatabase.database, {
        createdAt: '2026-05-01T09:00:00.000Z',
        displayOrder: 0,
        fullKey: `trip-stops/${stopId}/final/expired-full.jpg`,
        mimeType: 'image/jpeg',
        processingToken: 'expired-token',
        thumbKey: `trip-stops/${stopId}/final/expired-thumb.jpg`,
        uploadKey: `trip-stops/${stopId}/staged/expired.jpg`,
        tripStopId: stopId,
        updatedAt: '2026-05-01T09:00:00.000Z'
      })
    ).rejects.toThrow('Upload completion claim expired');
  });

  it('returns the existing image when a retry presents an expired processing claim', async () => {
    const { stopId } = await createTripStopFixture();
    const uploadKey = `trip-stops/${stopId}/staged/retry-existing.jpg`;
    const values = {
      createdAt: '2026-05-01T09:00:00.000Z',
      displayOrder: 0,
      fullKey: `trip-stops/${stopId}/final/retry-existing-full.jpg`,
      mimeType: 'image/jpeg' as const,
      thumbKey: `trip-stops/${stopId}/final/retry-existing-thumb.jpg`,
      tripStopId: stopId,
      uploadKey,
      updatedAt: '2026-05-01T09:00:00.000Z'
    };
    await repositories.completeTripStopImage(testDatabase.database, values);

    await expect(
      repositories.completeTripStopImage(testDatabase.database, values)
    ).resolves.toMatchObject({ created: false, row: { uploadKey } });

    await expect(
      repositories.completeTripStopImage(testDatabase.database, {
        ...values,
        processingToken: 'expired-token'
      })
    ).resolves.toMatchObject({ created: false, row: { uploadKey } });
  });

  it('counts declared multipart files against the trip stop limit before processing', async () => {
    const { stopId } = await createTripStopFixture();
    const buffer = await createTestImageBuffer();

    const initialResponse = await uploadImages(
      stopId,
      Array.from(
        { length: 5 },
        (_, index) => new File([buffer], `image-${index + 1}.jpg`, { type: 'image/jpeg' })
      )
    );
    expect(initialResponse.status).toBe(201);

    const sixthImage = new File([buffer], 'image-6.jpg', { type: 'image/jpeg' });
    const overLimitResponse = await uploadImages(stopId, [
      sixthImage,
      new File(['not an image'], 'invalid.txt', { type: 'text/plain' })
    ]);
    expect(overLimitResponse.status).toBe(422);
    await expect(overLimitResponse.json()).resolves.toEqual({
      error: 'Trip stop already has the maximum of 6 images.'
    });
    expect(storage.getStore().size).toBe(10);

    const atLimitResponse = await uploadImages(stopId, [sixthImage]);
    expect(atLimitResponse.status).toBe(201);

    const directUploadPlanResponse = await createDirectUploadPlan(
      stopId,
      new File([Buffer.from('jpeg-data')], 'image-8.jpg', { type: 'image/jpeg' })
    );
    const directUploadPlanBody = (await directUploadPlanResponse.json()) as { error: string };

    expect(directUploadPlanResponse.status).toBe(422);
    expect(directUploadPlanBody.error).toContain('maximum of 6 images');
  });

  it('returns 422 when a trip stop image file exceeds the size limit', async () => {
    const { stopId } = await createTripStopFixture();
    const largeBuffer = Buffer.alloc(16 * 1024 * 1024);
    const file = new File([largeBuffer], 'huge.jpg', { type: 'image/jpeg' });

    const response = await uploadImages(stopId, [file]);
    const body = (await response.json()) as {
      error: string;
      errors: Array<{ reason: string }>;
    };

    expect(response.status).toBe(422);
    expect(body.error).toContain('All uploads failed');
    expect(body.errors[0]!.reason).toBe('File too large.');
  });

  it('returns 422 for unsupported trip stop image file types', async () => {
    const { stopId } = await createTripStopFixture();
    const file = new File(['not an image'], 'readme.txt', { type: 'text/plain' });

    const response = await uploadImages(stopId, [file]);
    const body = (await response.json()) as {
      error: string;
      errors: Array<{ reason: string }>;
    };

    expect(response.status).toBe(422);
    expect(body.error).toContain('All uploads failed');
    expect(body.errors[0]!.reason).toBe('Unsupported file type.');
  });

  it('returns 404 when uploading images to a missing trip stop', async () => {
    const response = await uploadImages(99999, [
      new File([await createTestImageBuffer()], 'missing-stop.jpg', { type: 'image/jpeg' })
    ]);
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(404);
    expect(body.error).toBe('Trip stop not found.');
  });

  it('returns 404 when reordering a missing trip stop', async () => {
    const { app } = await createTripStopFixture();

    const response = await requestAsAdmin(app, '/api/trip-stops/99999/images/reorder', {
      body: JSON.stringify({ imageIds: [1] }),
      headers: { 'content-type': 'application/json' },
      method: 'PATCH'
    });

    expect(response.status).toBe(404);
  });

  it('returns 422 when reordering with invalid trip stop image IDs', async () => {
    const { app, stopId } = await createTripStopFixture();
    const uploadResponse = await uploadImages(stopId, [
      new File([await createTestImageBuffer()], 'first.jpg', { type: 'image/jpeg' })
    ]);

    expect(uploadResponse.status).toBe(201);

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/reorder`, {
      body: JSON.stringify({ imageIds: [99999] }),
      headers: { 'content-type': 'application/json' },
      method: 'PATCH'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toContain('Invalid image order');
  });

  it('returns 404 when deleting a missing trip stop image', async () => {
    const { app, stopId } = await createTripStopFixture();

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/99999`, {
      method: 'DELETE'
    });

    expect(response.status).toBe(404);
  });

  it('returns 422 when all trip stop image uploads fail processing', async () => {
    const { stopId } = await createTripStopFixture();
    const badFile = new File(['not-a-valid-jpeg'], 'bad.jpg', { type: 'image/jpeg' });

    const response = await uploadImages(stopId, [badFile]);
    const body = (await response.json()) as {
      error: string;
      errors: Array<{ reason: string }>;
    };

    expect(response.status).toBe(422);
    expect(body.error).toContain('All uploads failed');
    expect(body.errors[0]!.reason).toBe('Processing failed.');
  });

  it('requires an admin session for uploading trip stop images', async () => {
    const { stopId } = await createTripStopFixture();
    const formData = new FormData();
    formData.append(
      'images',
      new File([await createTestImageBuffer()], 'unauthorized.jpg', { type: 'image/jpeg' })
    );

    const response = await createAuthedApp({ storage }).request(
      `/api/trip-stops/${stopId}/images`,
      {
        body: formData,
        method: 'POST'
      }
    );
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(body.error).toBe('Unauthorized');
  });

  it('returns 501 when server-side trip stop uploads are disabled', async () => {
    const { stopId } = await createTripStopFixture();
    const app = createAuthedApp({
      allowServerImageUploads: false,
      storage
    });
    const formData = new FormData();
    formData.append(
      'images',
      new File([await createTestImageBuffer()], 'direct-only.jpg', { type: 'image/jpeg' })
    );

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images`, {
      body: formData,
      method: 'POST'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(501);
    expect(body.error).toContain('direct upload flow');
  });

  it('returns 400 when multipart trip stop images contain no files', async () => {
    const { stopId } = await createTripStopFixture();
    const formData = new FormData();
    formData.append('images', 'not-a-file');

    const response = await requestAsAdmin(
      createAuthedApp({ storage }),
      `/api/trip-stops/${stopId}/images`,
      {
        body: formData,
        method: 'POST'
      }
    );
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(400);
    expect(body.error).toBe('No images provided.');
  });

  it('keeps valid trip stop images in request order and reports invalid files', async () => {
    const { stopId } = await createTripStopFixture();
    const buffer = await createTestImageBuffer();
    const formData = new FormData();
    formData.append('images', 'not-a-file');
    formData.append('images', new File([buffer], 'first.jpg', { type: 'image/jpeg' }));
    formData.append('images', new File(['not a jpeg'], 'invalid.jpg', { type: 'image/jpeg' }));
    formData.append('images', new File([buffer], 'last.jpg', { type: 'image/jpeg' }));

    const response = await requestAsAdmin(
      createAuthedApp({ storage }),
      `/api/trip-stops/${stopId}/images`,
      {
        body: formData,
        method: 'POST'
      }
    );

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toMatchObject({
      errors: [{ originalName: 'invalid.jpg', reason: 'Processing failed.' }],
      images: [{ originalName: 'first.jpg' }, { originalName: 'last.jpg' }]
    });
  });

  it('requires an admin session for reordering trip stop images', async () => {
    const { app, stopId } = await createTripStopFixture();

    const response = await app.request(`/api/trip-stops/${stopId}/images/reorder`, {
      body: JSON.stringify({ imageIds: [1] }),
      headers: { 'content-type': 'application/json' },
      method: 'PATCH'
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(body.error).toBe('Unauthorized');
  });

  it('requires an admin session for deleting trip stop images', async () => {
    const { stopId } = await createTripStopFixture();

    const response = await createAuthedApp({ storage }).request(
      `/api/trip-stops/${stopId}/images/1`,
      {
        method: 'DELETE'
      }
    );
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(body.error).toBe('Unauthorized');
  });

  it('returns 422 when trip stop image creation fails validation after upload processing', async () => {
    const { stopId } = await createTripStopFixture();
    const spy = vi
      .spyOn(repositories, 'createTripStopImage')
      .mockRejectedValueOnce(
        new repositories.RepositoryValidationError('Trip stop already has the maximum of 6 images.')
      );

    const response = await uploadImages(stopId, [
      new File([await createTestImageBuffer()], 'late-failure.jpg', { type: 'image/jpeg' })
    ]);
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(422);
    expect(body.error).toContain('maximum of 6 images');

    spy.mockRestore();
  });

  it('returns 500 when trip stop image reorder fails unexpectedly', async () => {
    const { app, stopId } = await createTripStopFixture();
    const uploadResponse = await uploadImages(stopId, [
      new File([await createTestImageBuffer()], 'first.jpg', { type: 'image/jpeg' })
    ]);
    const uploadBody = (await uploadResponse.json()) as {
      images: Array<{ id: number }>;
    };

    const spy = vi
      .spyOn(repositories, 'reorderTripStopImages')
      .mockRejectedValueOnce(new Error('boom'));

    const response = await requestAsAdmin(app, `/api/trip-stops/${stopId}/images/reorder`, {
      body: JSON.stringify({ imageIds: [uploadBody.images[0]!.id] }),
      headers: { 'content-type': 'application/json' },
      method: 'PATCH'
    });

    expect(response.status).toBe(500);

    spy.mockRestore();
  });
});
