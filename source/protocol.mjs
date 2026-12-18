import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { stripTypeScriptTypes } from 'node:module';
const source = stripTypeScriptTypes(await readFile(new URL('./preload.ts', import.meta.url), 'utf8'))
  .replace('export default function main()', 'function main()');
const {fields, familyIds, encodeVarint, encodeFixed, rowId} = vm.runInNewContext(
  source + '\n({fields, familyIds, encodeVarint, encodeFixed, rowId})', {Uint8Array, DataView});
const me = 76561190000000001n, family = 76561190000000002n;
function record(id, owners, exclude = 0, packed = false) {
 const ownerData = packed
   ? [18, owners.length * 8, ...owners.flatMap(encodeFixed)]
   : owners.flatMap(o => [17, ...encodeFixed(o)]);
 const b = [8, ...encodeVarint(BigInt(id)), ...ownerData, 80, exclude];
 return [10, ...encodeVarint(BigInt(b.length)), ...b];
}
const payload = Uint8Array.from([
 ...record(101, [family]),
 ...record(102, [me, family]),
 ...record(103, [family], 1),
 ...record(104, [family], 0, true),
 ...record(105, []),
 ...record(106, [family]), ...record(106, [me]),
]);
assert.deepEqual([...familyIds(fields(payload), String(me))], ['101', '104']);
assert.throws(() => fields(Uint8Array.from([10, 7, 2])));
assert.throws(() => fields(Uint8Array.from([8, 128])));
assert.equal(rowId({getAttribute: k => k==='data-rfd-draggable-id' ? 'WishlistItem-535930-18' : null}), '535930');
assert.equal(rowId({getAttribute: k => k==='data-app-id' ? '535930' : null}), '535930');
assert.equal(rowId({getAttribute: () => 'random'}), null);
console.log('PASS: family ownership, duplicate and excluded records, packed identities, malformed replies, current and legacy row IDs.');
