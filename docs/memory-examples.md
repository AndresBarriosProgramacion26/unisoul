# Trace a decision back to its evidence

Why did the team pick a ten-minute cache? Start with two observations, record
the decision, then find its evidence without knowing either note's title.

Use Node.js 22.16 or later. In a fresh directory, run
`npm install @unisoul-ai/memory@0.3.7`, save the following as `cache.mjs`
and run `node cache.mjs`. The in-memory store starts empty on every run and
leaves your local Unisoul database untouched.

```js
import assert from 'node:assert/strict';
import { InMemoryMemoryStore } from '@unisoul-ai/memory';

const memory = new InMemoryMemoryStore({ defaultActor: { name: 'Release team', client: 'demo' } });
const write = (change) => memory.commitChange({ change });

try {
  const { record: project } = await write({
    kind: 'create',
    type: 'project',
    title: 'Catalog rollout',
  });
  const create = async (type, title) =>
    (await write({ kind: 'create', type, title, parentProjectId: project.id })).record;

  const latency = await create('note', 'Uncached requests take two seconds');
  const freshness = await create('note', 'Prices refresh every ten minutes');
  const decision = await create('decision', 'Cache catalog responses');

  // Point each note at the decision so a backlink query finds both sources.
  for (const note of [latency, freshness]) {
    await write({ kind: 'link', fromId: note.id, toId: decision.id, linkType: 'related_to' });
  }

  await write({
    kind: 'update',
    id: decision.id,
    expectedRevision: decision.revision,
    patch: { title: 'Cache catalog responses for ten minutes' },
    reason: 'Match the price refresh interval',
  });

  const { items } = await memory.search({ type: 'decision', query: 'catalog' });
  assert.equal(items.length, 1);
  const { record } = items[0];
  console.log(record.title);

  const { groups } = await memory.getBacklinks(record.id, { linkTypes: ['related_to'] });
  const sources = groups.flatMap((group) => group.links.map(({ from }) => from));
  assert.deepEqual(
    new Set(sources.map((source) => source.id)),
    new Set([latency.id, freshness.id]),
  );
  for (const source of sources) console.log(source.title);

  const history = await memory.getHistory(record.id);
  assert.deepEqual(
    history.map((revision) => revision.changeKind),
    ['update', 'create'],
  );
  console.log(history[0].reason);
} finally {
  await memory.close();
}
```

The search finds the revised title. The backlinks give you both observations,
while the newest history entry explains the ten-minute interval. There are
only two revisions because adding links does not edit the decision itself.
That is also why the update can use the revision returned at creation.

For persistent storage and the other link types, see the
[memory package guide](../packages/memory/README.md).
