import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { createMemoryStorage } from '../../src/storage/memory-storage.js';
import { createTestDatabase } from '../helpers/test-db.js';

describe('health endpoint', () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
  });

  afterEach(async () => {
    await testDatabase.dispose();
  });

  it('returns a healthy response', async () => {
    const response = await createApp().request('/health');

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      service: 'finnish-national-parks-api'
    });
  });

  it('exposes the OpenAPI 3.1 document with JSON Schema nullability', async () => {
    const response = await createApp({
      database: testDatabase.database,
      storage: createMemoryStorage()
    }).request('/openapi.json');
    const document: unknown = await response.json();
    const serialized = JSON.stringify(document);

    expect(response.status).toBe(200);
    expect(document).toMatchObject({
      paths: {
        '/health': { get: expect.any(Object) },
        '/api/admin/parks/{slug}/subarea-candidates': {
          get: {
            responses: {
              '200': {
                content: {
                  'application/json': {
                    schema: {
                      properties: {
                        nextOffset: { type: ['integer', 'null'] }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        '/api/visits/{id}/images/complete': {
          post: { responses: { '200': expect.any(Object) } }
        },
        '/api/trip-stops/{id}/images/complete': {
          post: { responses: { '200': expect.any(Object) } }
        }
      }
    });
    expect(document).toHaveProperty('openapi', '3.1.2');
    expect(serialized).toContain('hasMagnet');
  });

  it('returns safe 500 for unhandled errors without leaking stack traces', async () => {
    const app = createApp();
    app.get('/test-error', () => {
      throw new Error('Unexpected failure');
    });

    const response = await app.request('/test-error');
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(500);
    expect(body.error).toBe('Internal server error.');
  });
});
