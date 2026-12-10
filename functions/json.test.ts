import assert from 'node:assert/strict';
import { parseJsonObject } from './json.ts';

const fallback = { score: 0 };
assert.deepEqual(parseJsonObject('{"score":42}', fallback), { score: 42 });
assert.deepEqual(
  parseJsonObject('  ```json\n{"score":42}\n```  ', fallback),
  { score: 42 }
);
for (const input of [undefined, 'null', '[]', '42', '"unexpected"', '{']) {
  assert.equal(parseJsonObject(input, fallback), fallback);
}

console.log('Model JSON response tests passed.');
