import lock from '../../package-lock.json' with { type: 'json' };
import { snapshot } from '../contracts/system.js';
import inventory from './inventory.json' with { type: 'json' };

const versions: Record<string, string> = {
  Hono: lock.packages['node_modules/hono'].version,
  libSQL: lock.packages['node_modules/@libsql/client'].version
};
const generated = new Date().toISOString();
export const apiSnapshot = () =>
  snapshot.safeParse({
    ...inventory,
    nodes: inventory.nodes.map((n) => ({ ...n, version: versions[n.technology] ?? null })),
    generated,
    revision: process.env.VERCEL_GIT_COMMIT_SHA ?? null
  }).data;
