(() => {
// Steam storefront view only. No disk storage, API key, token extraction, or third-party calls.
const ORIGIN = 'https://store.steampowered.com';
const ROWS = '[data-rfd-draggable-id^="WishlistItem-"],.wishlist_row[data-app-id]';
const MARK = 'data-fwb-app';
const TTL = 5 * 60_000;
                                                                       
                             
                                                         
                         
  

function fields(data            )          {
  let i = 0;
  const result          = [];
  function varint() {
    let n = 0n;
    for (let p = 0; p < 10; p++) {
      if (i >= data.length) break;
      const b = data[i++];
      n |= BigInt(b & 127) << BigInt(p * 7);
      if (!(b & 128)) return n;
    }
    throw Error('Invalid varint');
  }
  while (i < data.length) {
    const key = varint();
    const tag = Number(key >> 3n), wire = Number(key & 7n);
    if (!tag) throw Error('Invalid field number');
    let value                ;
    if (wire === 0) value = varint();
    else if (wire === 1 || wire === 5) {
      const width = wire === 1 ? 8 : 4;
      if (i + width > data.length) throw Error('Truncated fixed field');
      value = 0n;
      for (let j = 0; j < width; j++) value |= BigInt(data[i++]) << BigInt(8 * j);
    } else if (wire === 2) {
      const count = varint();
      if (count > BigInt(data.length - i)) throw Error('Truncated field');
      const end = i + Number(count);
      value = data.subarray(i, end);
      i = end;
    } else throw Error('Unsupported wire type');
    result.push({ tag, wire, value });
  }
  return result;
}

function encodeVarint(n        )           {
  const out           = [];
  do {
    const low = Number(n & 127n);
    n >>= 7n;
    out.push(low | (n ? 128 : 0));
  } while (n);
  return out;
}
function encodeFixed(n        )           {
  return Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(i * 8)) & 255n));
}
function word(list         , tag        , wire        ) {
  const v = list.find(f => f.tag === tag && f.wire === wire)?.value;
  return typeof v === 'bigint' ? v : undefined;
}

function viewer()                {
  const current = (window               ).UserConfig;
  if (current?.logged_in === false) return null;
  let id = current?.steamid;
  if (!id) {
    try { id = JSON.parse(document.getElementById('application_config')?.dataset.userinfo || '{}').steamid; }
    catch { return null; }
  }
  return typeof id === 'string' && /^\d{17}$/.test(id) ? id : null;
}

async function familyCall(method                                                  , body          ) {
  const url = new URL('/um/FamilyGroups/' + method + '/', ORIGIN);
  url.searchParams.set('input_protobuf_encoded', btoa(String.fromCharCode(...body)));
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), 8000);
  try {
    const res = await fetch(url, { credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal: abort.signal });
    if (!res.ok || res.headers.get('x-eresult') !== '1') throw Error('Steam family request failed');
    const buffer = await res.arrayBuffer();
    if (buffer.byteLength > 16 * 1024 * 1024) throw Error('Unexpectedly large response');
    return fields(new Uint8Array(buffer));
  } finally { clearTimeout(timer); }
}

function familyIds(response         , sid        ) {
  const eligible = new Set        (), own = new Set        ();
  for (const record of response) {
    if (record.tag !== 1 || !(record.value instanceof Uint8Array)) continue;
    const app = fields(record.value), id = word(app, 1, 0);
    if (!id || id > 4294967295n) continue;
    const owners           = [];
    for (const f of app) {
      if (f.tag !== 2) continue;
      if (f.wire === 1 && typeof f.value === 'bigint') owners.push(f.value);
      else if (f.wire === 2 && f.value instanceof Uint8Array && f.value.length % 8 === 0) {
        const view = new DataView(f.value.buffer, f.value.byteOffset, f.value.length);
        for (let i = 0; i < view.byteLength; i += 8) owners.push(view.getBigUint64(i, true));
      }
    }
    const key = String(id);
    if (owners.some(o => String(o) === sid)) own.add(key);
    if ((word(app, 10, 0) ?? 0n) === 0n && owners.some(o => o !== 0n && String(o) !== sid)) eligible.add(key);
  }
  own.forEach(id => eligible.delete(id));
  return eligible;
}

async function readFamily(sid        ) {
  const membership = await familyCall('GetFamilyGroupForUser', [8, ...encodeVarint(BigInt(sid))]);
  const group = word(membership, 1, 0);
  if (!group || word(membership, 2, 0) === 1n) return new Set        ();
  // Include our own copies for subtraction. Excluded/free copies do not get a badge.
  const lang = [...new TextEncoder().encode('english')];
  const response = await familyCall('GetSharedLibraryApps', [
    9, ...encodeFixed(group), 16, 1, 24, 0, 42, lang.length, ...lang,
  ]);
  return familyIds(response, sid);
}

function rowId(row         ) {
  return /^WishlistItem-(\d+)(?:-\d+)?$/.exec(row.getAttribute('data-rfd-draggable-id') || '')?.[1]
    ?? (/^\d+$/.test(row.getAttribute('data-app-id') || '') ? row.getAttribute('data-app-id') : null);
}

function addBadge(row         , id        ) {
  const current = row.querySelector             ('[' + MARK + ']');
  if (current?.getAttribute(MARK) === id) return;
  current?.remove();
  const title = Array.from(row.querySelectorAll                   ('a[href]')).find(a => {
    if (!a.textContent?.trim()) return false;
    try {
      const url = new URL(a.href);
      return url.origin === ORIGIN && new RegExp('^/app/' + id + '(?:/|$)').test(url.pathname);
    } catch { return false; }
  }) || row.querySelector('.title');
  if (!title) return;
  const badge = document.createElement('span');
  badge.setAttribute(MARK, id);
  badge.setAttribute('role', 'note');
  badge.textContent = 'In Steam Family Library';
  badge.title = 'A member of your Steam Family shares this game with you.';
  Object.assign(badge.style, {
    display: 'inline-block', verticalAlign: 'middle', marginInlineStart: '8px',
    borderRadius: '2px', padding: '2px 6px', color: '#fff',
    background: 'linear-gradient(100deg, #167b9e, #254fa2)', font: '600 10px/14px Arial,sans-serif',
    textTransform: 'uppercase', whiteSpace: 'nowrap', pointerEvents: 'none',
  });
  title.after(badge);
}

function main() {
  const w = window               ;
  if (location.origin !== ORIGIN || w.__fwbRunning) return;
  w.__fwbRunning = true;
  let sid                = null, ids = new Set        (), until = 0, timer = 0;
  let flight                         = null;
  const isWishlist = () => /^\/wishlist(?:\/(?:profiles|id)\/[^/]+)?\/?$/.test(location.pathname);
  const clearBadges = () => document.querySelectorAll('[' + MARK + ']').forEach(n => n.remove());
  function scan() {
    const next = isWishlist() ? viewer() : null;
    if (next !== sid) { sid = next; ids = new Set(); until = 0; flight = null; clearBadges(); }
    if (!next) return;
    const rows = document.querySelectorAll(ROWS);
    if (rows.length && !flight && Date.now() >= until) {
      const job = { sid: next };
      flight = job;
      readFamily(next).then(found => {
        if (flight === job) { ids = found; until = Date.now() + TTL; }
      }, () => {
        if (flight === job) { ids = new Set(); until = Date.now() + 60_000; }
      }).finally(() => {
        if (flight === job) { flight = null; schedule(); }
      });
    }
    for (const row of rows) {
      const id = rowId(row);
      if (id && ids.has(id) && !row.matches('.ds_owned')) addBadge(row, id);
      else row.querySelector('[' + MARK + ']')?.remove();
    }
  }
  function schedule() {
    if (timer) return;
    timer = window.setTimeout(() => { timer = 0; scan(); }, 60);
  }
  function boot() {
    new MutationObserver(records => {
      if (isWishlist() || sid) {
        if (records.some(record => record.type === 'attributes' || record.type === 'characterData' || [...record.addedNodes, ...record.removedNodes]
          .some(n => n.nodeType === 1 && !(n           ).hasAttribute(MARK)))) schedule();
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['data-rfd-draggable-id', 'data-app-id', 'href'] });
    window.addEventListener('popstate', schedule);
    window.addEventListener('focus', schedule);
    document.addEventListener('visibilitychange', schedule);
    window.setInterval(() => { if (isWishlist() || sid) schedule(); }, 15_000);
    schedule();
  }
  if (document.documentElement) boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
}

main();
})();
