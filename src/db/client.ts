import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import { createClient } from '@libsql/client';

import { getEnv } from '../env.js';

const ensureLocalSqliteDirectory = (databaseUrl: string) => {
  if (!databaseUrl.startsWith('file:')) {
    return;
  }

  const filePath = databaseUrl.slice('file:'.length).split('?')[0];

  if (!filePath || filePath === ':memory:' || filePath.includes('mode=memory')) {
    return;
  }

  mkdirSync(dirname(filePath), { recursive: true });
};

const fetchWithoutConnectionReuse: typeof fetch = (input, init) => {
  const request = new Request(input, init);
  request.headers.set('connection', 'close');
  return fetch(request);
};

export const createDatabaseClient = ({ reuseHttpConnections = true } = {}) => {
  const env = getEnv();
  ensureLocalSqliteDirectory(env.DATABASE_URL);

  return createClient({
    url: env.DATABASE_URL,
    ...(env.DATABASE_AUTH_TOKEN ? { authToken: env.DATABASE_AUTH_TOKEN } : {}),
    ...(reuseHttpConnections ? {} : { fetch: fetchWithoutConnectionReuse })
  });
};
