import assert from 'node:assert/strict';
import { readAgentResponse } from './agentApiResponse.ts';

const payload = { matches: [] };
assert.deepEqual(await readAgentResponse(Response.json(payload)), payload);

await assert.rejects(
  readAgentResponse(new Response('<!doctype html><title>Foundly</title>')),
  /invalid response/
);
await assert.rejects(readAgentResponse(Response.json({})), /invalid response/);
await assert.rejects(readAgentResponse(Response.json(null)), /invalid response/);
await assert.rejects(
  readAgentResponse(Response.json({ error: 'Service unavailable' }, { status: 503 })),
  /Service unavailable/
);
await assert.rejects(
  readAgentResponse(new Response('Service unavailable', { status: 503 })),
  /Request failed \(503\)/
);

console.log('Agent API response checks passed.');
