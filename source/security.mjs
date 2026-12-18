import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';

const src = stripTypeScriptTypes(await readFile(new URL('./preload.ts', import.meta.url), 'utf8'))
  .replace('export default function main()', 'function main()');
const { boundedBody, viewer } = vm.runInNewContext(
  src + '\n({boundedBody, viewer})',
  {
    Uint8Array, window: { UserConfig: { logged_in: false } },
    document: { getElementById: () => ({ textContent: '{"UserConfig":{"steamid":"76561190000000001"}}' }) },
  },
);
assert.equal(viewer(), null, 'Explicit sign-out overrides an old bootstrap identity');
assert.deepEqual([...await boundedBody(new Response(Uint8Array.of(1, 2, 3)), 3)], [1, 2, 3]);
assert.deepEqual([...await boundedBody(new Response(''), 0)], []);
await assert.rejects(boundedBody(new Response(null), 3), /Missing response body/);
for (const headers of [{}, {'content-length':'2'}, {'content-length':'100'}]) {
  let cancelled = false;
  let sent = 0;
  const body = new ReadableStream({
    pull(controller) {
      ++sent;
      controller.enqueue(Uint8Array.of(1, 2, 3));
    },
    cancel() { cancelled = true; },
  }, {highWaterMark: 0});
  await assert.rejects(boundedBody(new Response(body, {headers}), 5), /Unexpectedly large response/);
  assert.equal(sent, headers['content-length'] === '100' ? 0 : 2,
    'Reject a known large body before reading; otherwise stop at the first chunk over the cap');
  assert.equal(cancelled, true);
}
console.log('PASS: explicit logout wins over stale bootstrap; response limits cancel known or streamed oversized bodies.');
