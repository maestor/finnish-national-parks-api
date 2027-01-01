import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { getTableConfig } from 'drizzle-orm/sqlite-core';
import model from '../architecture.json' with { type: 'json' };
import { createApp } from '../src/app.ts';
import { snapshot } from '../src/contracts/system.ts';
import { createDatabase } from '../src/db/database.ts';
import * as schema from '../src/db/schema.ts';
import { createMemoryStorage } from '../src/storage/memory-storage.ts';

const owner = 'api';
const destination = 'src/system/inventory.json';

const client = createClient({ url: ':memory:' });
const app = createApp({ database: createDatabase(client), storage: createMemoryStorage() });
const doc = await (await app.request('/openapi.json')).json();
client.close();
const operations = Object.entries(doc.paths)
  .flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`))
  .sort();
const config = Object.values(schema).map(getTableConfig);
const tables = config.map((t) => t.name).sort();
const foreignKeys = config.flatMap((t) => t.foreignKeys.map((k) => k.getName())).sort();
const facts = { operations, tables, foreignKeys };
const evidence = {
  security: 'src/http/auth.ts',
  local: 'src/importer/import-parks.ts',
  storage: 'src/storage/r2-client.ts',
  authorization: 'src/app.ts',
  importing: 'docs/importing.md',
  privacy: 'docs/security.md'
};
const hash = (s) => createHash('sha256').update(s).digest('hex');
const workflows = readdirSync('.github/workflows')
  .filter((name) => /\.ya?ml$/.test(name))
  .sort();
for (const name of workflows) evidence[name] = `.github/workflows/${name}`;
const inputs = Object.fromEntries(
  Object.entries(evidence).map(([id, path]) => [id, hash(readFileSync(path))])
);
const ids = new Set();
for (const item of [...model.nodes, ...model.decisions, ...model.edges]) {
  assert(!ids.has(item.id), `Duplicate ${item.id}`);
  ids.add(item.id);
}
const nodes = model.nodes.map((n) => n.id);
for (const edge of model.edges)
  assert(nodes.includes(edge.from) && nodes.includes(edge.to), `Broken edge ${edge.id}`);
for (const d of model.decisions) {
  assert(
    ['active', 'retired', 'superseded'].includes(d.status) &&
      d.nodes.every((id) => nodes.includes(id)) &&
      d.evidence.every((id) => id in evidence),
    `Invalid decision ${d.id}`
  );
  assert.equal(d.status === 'superseded', !!d.successor);
  let current = d;
  const seen = new Set();
  while (current.successor) {
    assert(!seen.has(current.id), `Cycle ${d.id}`);
    seen.add(current.id);
    current = model.decisions.find((other) => other.id === current.successor);
    assert(current, `Missing successor ${d.id}`);
  }
}
const inventory = {
  ...model,
  owner,
  version: 1,
  workflows: workflows.map((n) => n.split('.')[0]),
  ...facts,
  fingerprint: hash(JSON.stringify({ facts, inputs, model }))
};
const { foreignKeys: keys, ...projection } = inventory;
snapshot.parse({ ...projection, generated: new Date().toISOString(), revision: null });
const baseline = { inputs, ...facts, fingerprint: inventory.fingerprint };
if (process.argv.includes('--refresh')) {
  writeFileSync('architecture-baseline.json', JSON.stringify(baseline, null, 2));
  writeFileSync(destination, JSON.stringify(projection, null, 2));
  execFileSync('node_modules/.bin/biome', [
    'format',
    '--write',
    destination,
    'architecture-baseline.json'
  ]);
} else {
  assert.deepEqual(
    baseline,
    JSON.parse(readFileSync('architecture-baseline.json', 'utf8')),
    'Review changed evidence and run npm run architecture:refresh'
  );
  assert.deepEqual(
    projection,
    JSON.parse(readFileSync(destination, 'utf8')),
    'Stale inventory. Run npm run architecture:refresh'
  );
}
