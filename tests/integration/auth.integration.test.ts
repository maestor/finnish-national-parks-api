import { SignJWT } from 'jose';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { createSessionToken } from '../../src/http/session.js';
import { createMemoryStorage } from '../../src/storage/memory-storage.js';
import { createTestDatabase } from '../helpers/test-db.js';

const authConfig = {
  cookieName: '__session',
  frontendUrl: 'http://localhost:4300',
  googleClientId: 'test-google-client-id',
  googleClientSecret: 'test-google-client-secret',
  jwtSecret: 'test-jwt-secret-at-least-32-characters-long'
};

const localAgentAuthConfig = {
  cookieName: '__session',
  frontendUrl: 'http://localhost:4300',
  jwtSecret: 'test-jwt-secret-at-least-32-characters-long',
  localAgentAuthEnabled: true
};

const getSessionCookieValue = (response: Response) => {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith('__session='));

  return cookie?.split(';', 1)[0]?.slice('__session='.length);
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

const createSignedSessionCookie = async (payload: Record<string, unknown>, withExpiry = true) => {
  const builder = new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setIssuer('reissuvihko-api')
    .setAudience('reissuvihko-ui');

  if (withExpiry) {
    builder.setExpirationTime('1 hour');
  }

  return `${authConfig.cookieName}=${await builder.sign(
    new TextEncoder().encode(authConfig.jwtSecret)
  )}`;
};

describe('auth middleware', () => {
  const apiKey = 'test-secret-key';
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeEach(async () => {
    testDatabase = await createTestDatabase();
  });

  afterEach(async () => {
    await testDatabase.dispose();
  });

  it('allows all requests when no api key is configured', async () => {
    const app = createApp({ database: testDatabase.database });
    const response = await app.request('/api/parks');

    expect(response.status).toBe(200);
  });

  it('allows localhost requests without an api key', async () => {
    const app = createApp({ apiKey, database: testDatabase.database });

    const localhostResponse = await app.request('/api/parks', {
      headers: {
        host: 'localhost:3004'
      }
    });
    const ipv4Response = await app.request('/api/parks', {
      headers: {
        host: '127.0.0.1'
      }
    });
    const ipv6Response = await app.request('/api/parks', {
      headers: {
        host: '::1'
      }
    });

    expect(localhostResponse.status).toBe(200);
    expect(ipv4Response.status).toBe(200);
    expect(ipv6Response.status).toBe(200);
  });

  it('rejects remote requests without an api key', async () => {
    const app = createApp({ apiKey, database: testDatabase.database });
    const response = await app.request('/api/parks', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const body = (await response.json()) as { error: string };

    expect(response.status).toBe(401);
    expect(body.error).toBe('Unauthorized');
  });

  it('rejects remote requests with an invalid api key', async () => {
    const app = createApp({ apiKey, database: testDatabase.database });
    const response = await app.request('/api/parks', {
      headers: {
        authorization: 'Bearer wrong-key',
        'x-forwarded-for': '203.0.113.1'
      }
    });

    expect(response.status).toBe(401);
  });

  it('allows remote requests with a valid api key', async () => {
    const app = createApp({ apiKey, database: testDatabase.database });
    const response = await app.request('/api/parks', {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });

    expect(response.status).toBe(200);
  });

  it.each(['/api/admin/parks/visibility', '/api/admin/parks/park/visibility'])(
    'keeps %s protected by both the API key and an admin session',
    async (path) => {
      const app = createApp({ apiKey, auth: authConfig, database: testDatabase.database });
      const remote = { 'x-forwarded-for': '203.0.113.1' };
      const authorization = `Bearer ${apiKey}`;
      const cookie = await createAdminSessionCookie();

      expect((await app.request(path, { headers: { ...remote, cookie } })).status).toBe(401);
      expect((await app.request(path, { headers: { ...remote, authorization } })).status).toBe(401);
      expect(
        (await app.request(path, { headers: { ...remote, authorization, cookie } })).status
      ).toBe(200);
    }
  );

  it('rejects signed sessions with a non-admin role or missing expiry', async () => {
    const app = createApp({ auth: authConfig, database: testDatabase.database });
    const nonAdminResponse = await app.request('/api/admin/parks/visibility', {
      headers: {
        cookie: await createSignedSessionCookie({
          email: 'admin@example.com',
          name: 'Admin User',
          picture: '',
          role: 'user',
          sub: 'google-user-id'
        })
      }
    });
    const missingExpiryResponse = await app.request('/api/admin/parks/visibility', {
      headers: {
        cookie: await createSignedSessionCookie(
          {
            email: 'admin@example.com',
            name: 'Admin User',
            picture: '',
            role: 'admin',
            sub: 'google-user-id'
          },
          false
        )
      }
    });

    expect(nonAdminResponse.status).toBe(401);
    expect(missingExpiryResponse.status).toBe(401);
  });

  it('marks every configured auth response as private and non-cacheable', async () => {
    const app = createApp({ auth: authConfig, database: testDatabase.database });
    const responses = await Promise.all([
      app.request('/auth/google'),
      app.request('/auth/google/callback'),
      app.request('/auth/me'),
      app.request('/auth/logout', { method: 'POST' })
    ]);

    for (const response of responses) {
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
  });

  it('creates a local agent session only for loopback requests', async () => {
    const app = createApp({ auth: localAgentAuthConfig, database: testDatabase.database });

    const response = await app.request('/auth/dev-login', {
      headers: { host: 'localhost:3004' }
    });

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe('http://localhost:4300/control-panel');
    expect(response.headers.get('cache-control')).toBe('private, no-store');

    const sessionCookie = getSessionCookieValue(response);
    expect(sessionCookie).toBeDefined();

    const meResponse = await app.request('/auth/me', {
      headers: {
        cookie: `__session=${sessionCookie}`,
        host: 'localhost:3004'
      }
    });

    expect(meResponse.status).toBe(200);
    expect(await meResponse.json()).toEqual({
      email: 'ai-agent@localhost.invalid',
      id: 'local-ai-agent',
      isSuperAdmin: false,
      name: 'Local AI agent',
      picture: ''
    });

    const remoteResponse = await app.request('/auth/dev-login', {
      headers: {
        host: 'localhost:3004',
        'x-forwarded-for': '203.0.113.1'
      }
    });

    expect(remoteResponse.status).toBe(404);

    const wrongHostResponse = await app.request('https://example.com/auth/dev-login');

    expect(wrongHostResponse.status).toBe(404);
  });

  it('does not expose the local agent login when it is disabled', async () => {
    const app = createApp({
      auth: { ...localAgentAuthConfig, localAgentAuthEnabled: false },
      database: testDatabase.database
    });

    const response = await app.request('/auth/dev-login', {
      headers: { host: 'localhost:3004' }
    });

    expect(response.status).toBe(404);
  });

  it('leaves health and openapi.json unprotected', async () => {
    const app = createApp({
      apiKey,
      database: testDatabase.database,
      storage: createMemoryStorage()
    });

    const healthResponse = await app.request('/health', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const openApiResponse = await app.request('/openapi.json', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const mediaResponse = await app.request('/assets/media/missing.jpg', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });

    expect(healthResponse.status).toBe(200);
    expect(openApiResponse.status).toBe(200);
    expect(mediaResponse.status).toBe(404);
  });

  it('protects published year review share reads with the api key while keeping previews admin-only', async () => {
    const app = createApp({ apiKey, database: testDatabase.database });

    const unauthorizedShareResponse = await app.request(
      '/api/year-review/shares/11111111-1111-4111-8111-111111111111',
      {
        headers: {
          'x-forwarded-for': '203.0.113.1'
        }
      }
    );
    const authorizedShareResponse = await app.request(
      '/api/year-review/shares/11111111-1111-4111-8111-111111111111',
      {
        headers: {
          authorization: `Bearer ${apiKey}`,
          'x-forwarded-for': '203.0.113.1'
        }
      }
    );
    const previewResponse = await app.request('/api/year-review/2026/preview', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });

    expect(unauthorizedShareResponse.status).toBe(401);
    expect(authorizedShareResponse.status).toBe(404);
    expect(previewResponse.status).toBe(401);
  });

  it('protects frontend summary and timeline endpoints', async () => {
    const app = createApp({ apiKey, database: testDatabase.database });

    const unauthorizedHomeResponse = await app.request('/api/home-summary', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const authorizedHomeResponse = await app.request('/api/home-summary', {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const unauthorizedMapResponse = await app.request('/api/map-summary', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const authorizedMapResponse = await app.request('/api/map-summary', {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const unauthorizedTimelineResponse = await app.request('/api/visits-timeline', {
      headers: {
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const unauthorizedSearchResponse = await app.request('/api/search', {
      headers: { 'x-forwarded-for': '203.0.113.1' }
    });
    const authorizedSearchResponse = await app.request('/api/search', {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });
    const authorizedTimelineResponse = await app.request('/api/visits-timeline', {
      headers: {
        authorization: `Bearer ${apiKey}`,
        'x-forwarded-for': '203.0.113.1'
      }
    });

    expect(unauthorizedHomeResponse.status).toBe(401);
    expect(authorizedHomeResponse.status).toBe(200);
    expect(unauthorizedMapResponse.status).toBe(401);
    expect(authorizedMapResponse.status).toBe(200);
    expect(unauthorizedTimelineResponse.status).toBe(401);
    expect(authorizedTimelineResponse.status).toBe(200);
    expect(unauthorizedSearchResponse.status).toBe(401);
    expect(authorizedSearchResponse.status).toBe(200);
    expect(authorizedSearchResponse.headers.get('cache-control')).toBe('no-store');
  });
});
