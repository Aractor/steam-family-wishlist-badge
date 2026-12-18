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

function accountId(data                                                                           )                {
  if (!data || data.logged_in === false) return null;
  if (typeof data.steamid === 'string' && /^[1-9]\d{16}$/.test(data.steamid)) return data.steamid;
  if (Number.isInteger(data.accountid) && data.accountid  > 0 && data.accountid  <= 0xffffffff) {
    return String(76561197960265728n + BigInt(data.accountid ));
  }
  return null;
}

function viewerFromDocument(doc          )                {
  try {
    const ssr = doc.getElementById('valve-ssr-data')?.textContent;
    if (ssr) return accountId(JSON.parse(ssr).UserConfig);
    const legacy = doc.getElementById('application_config')?.dataset.userinfo;
    return legacy ? accountId(JSON.parse(legacy)) : null;
  } catch { return null; }
}
function viewer()                {
  return accountId((window               ).UserConfig) || viewerFromDocument(document);
}

// Millennium's packaged web scripts run in an isolated world. In the current SSR
// Store the page removes its bootstrap element after reading it. Read a fresh
// copy of the same signed-in Store page without executing its scripts.
async function sessionViewer()                         {
  const url = new URL('/wishlist/', ORIGIN);
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), 8000);
  try {
    const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', signal: abort.signal });
    if (!res.ok || new URL(res.url).origin !== ORIGIN) return null;
    return viewerFromDocument(new DOMParser().parseFromString(await res.text(), 'text/html'));
  } finally { clearTimeout(timer); }
}

async function familyCall(method                                                  , body          ) {
  const url = new URL('/um/FamilyGroups/' + method + '/', ORIGIN);
  url.searchParams.set('input_protobuf_encoded', btoa(String.fromCharCode(...body)));
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), 8000);
  try {
    const res = await fetch(url, { credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal: abort.signal });
    const code = res.headers.get('x-eresult');
    if (!res.ok || code !== '1') {
      const status = code && /^\d{1,4}$/.test(code) ? 'Steam result ' + code : 'HTTP ' + res.status;
      throw Error(method + ' failed (' + status + ')');
    }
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
    9, ...encodeFixed(group), 16, 1, 24, 0, 42, lang.length, ...lang, 65, ...encodeFixed(BigInt(sid)),
  ]);
  return familyIds(response, sid);
}

function rowId(row         ) {
  return /^WishlistItem-(\d+)(?:-\d+)?$/i.exec(row.getAttribute('data-rfd-draggable-id') || '')?.[1]
    ?? (/^\d+$/.test(row.getAttribute('data-app-id') || '') ? row.getAttribute('data-app-id') : null);
}

// An absolutely positioned child of the cover link does not become a wishlist
// grid/flex item. Never append a badge directly to the row or its title wrapper.
const positionedCovers = new WeakMap                     ();

function removeBadge(badge             ) {
  const cover = badge.parentElement;
  badge.remove();
  if (cover && positionedCovers.has(cover) && !cover.querySelector('[' + MARK + ']')) {
    if (cover.style.position === 'relative') cover.style.position = positionedCovers.get(cover) ;
    positionedCovers.delete(cover);
  }
}

function coverFor(row         , id        )                                {
  return Array.from(row.querySelectorAll                   ('a[href]')).find(link => {
    if (!link.querySelector('img, picture, video')) return false;
    try {
      const url = new URL(link.href);
      return url.origin === ORIGIN && new RegExp('^/app/' + id + '(?:/|$)').test(url.pathname);
    } catch { return false; }
  });
}

function addBadge(row         , id        ) {
  const current = row.querySelector             ('[' + MARK + ']');
  const cover = coverFor(row, id);
  if (current && current.parentElement === cover && current.getAttribute(MARK) === id) return;
  if (current) removeBadge(current);
  if (!cover) return;

  const nativePosition = window.getComputedStyle(cover).position;
  if (!nativePosition || nativePosition === 'static') {
    positionedCovers.set(cover, cover.style.position);
    cover.style.position = 'relative';
  }

  const badge = document.createElement('span');
  badge.setAttribute(MARK, id);
  badge.setAttribute('role', 'note');
  badge.setAttribute('aria-label', 'In Steam Family Library');
  badge.textContent = 'In Steam Family Library';
  Object.assign(badge.style, {
    position: 'absolute', insetInlineStart: '6px', insetBlockEnd: '6px',
    zIndex: '1', display: 'block', boxSizing: 'border-box', maxWidth: 'calc(100% - 12px)',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    borderRadius: '2px', border: '1px solid rgba(102, 192, 244, .32)',
    padding: '2px 5px', color: '#b9ddf5', background: 'rgba(20, 38, 55, .94)',
    fontFamily: 'inherit', fontSize: '10px', fontWeight: '600', lineHeight: '12px',
    letterSpacing: '.035em', textTransform: 'uppercase', pointerEvents: 'none', userSelect: 'none',
  });
  cover.appendChild(badge);
}

function main() {
  const w = window               ;
  if (location.origin !== ORIGIN || w.__fwbRunning) return;
  w.__fwbRunning = true;
  let sid                = null, ids = new Set        (), until = 0, timer = 0;
  let flight                         = null;
  let lookedUp                = null, sessionPending = false, sessionRetry = 0;
  let stage = 'Waiting for Wishlist rows', debug = false;
  function diagnostics(rows        , marked        ) {
    if (!debug && !new URL(location.href).searchParams.has('fwb_debug')) {
      document.getElementById('fwb-diagnostics')?.remove();
      return;
    }
    let badge = document.getElementById('fwb-diagnostics');
    if (!badge) {
      badge = document.createElement('aside');
      badge.id = 'fwb-diagnostics';
      Object.assign(badge.style, {
        position: 'fixed', right: '12px', bottom: '12px', zIndex: '2147483647',
        padding: '8px', color: '#fff', background: '#152637', font: '12px sans-serif',
        border: '1px solid #4980b3', pointerEvents: 'none',
      });
      document.body?.appendChild(badge);
    }
    const message = 'Family Wishlist Badge 0.1.2 | ' + stage +
      ' | rows: ' + rows + ' | shared titles: ' + ids.size + ' | badges: ' + marked;
    if (badge.textContent !== message) badge.textContent = message;
  }
  const isWishlist = () => /^\/wishlist(?:\/(?:profiles|id)\/[^/]+)?\/?$/.test(location.pathname);
  const clearBadges = () => document.querySelectorAll             ('[' + MARK + ']').forEach(removeBadge);
  function scan() {
    if (!isWishlist()) {
      if (sid) clearBadges();
      sid = null; ids = new Set(); until = 0; flight = null;
      document.getElementById('fwb-diagnostics')?.remove();
      return;
    }
    const rows = document.querySelectorAll(ROWS);
    const next = viewer() || lookedUp;
    if (!next && !sessionPending && Date.now() >= sessionRetry) {
      stage = 'Checking Steam Store session';
      sessionPending = true;
      sessionViewer().then(id => {
        lookedUp = id;
        stage = id ? 'Store session found' : 'No signed-in Store session found';
      }, () => { stage = 'Could not read the Store session'; }).finally(() => {
        sessionPending = false; sessionRetry = Date.now() + 60_000; schedule();
      });
    }
    if (next !== sid) { sid = next; ids = new Set(); until = 0; flight = null; clearBadges(); }
    if (!next) { diagnostics(rows.length, 0); return; }
    if (!rows.length) stage = 'Store session found; waiting for Wishlist rows';
    if (rows.length && !flight && Date.now() >= until) {
      const job = { sid: next };
      flight = job;
      stage = 'Reading Steam Family library';
      readFamily(next).then(found => {
        if (flight === job) {
          ids = found; until = Date.now() + TTL; stage = 'Family data read';
        }
      }, error => {
        if (flight === job) {
          ids = new Set(); until = Date.now() + 60_000;
          stage = error instanceof Error && /^(GetFamilyGroupForUser|GetSharedLibraryApps) failed/.test(error.message)
            ? error.message : 'Could not read family data';
        }
      }).finally(() => {
        if (flight === job) { flight = null; schedule(); }
      });
    }
    for (const row of rows) {
      const id = rowId(row);
      if (id && ids.has(id) && !row.matches('.ds_owned')) addBadge(row, id);
      else {
        const badge = row.querySelector             ('[' + MARK + ']');
        if (badge) removeBadge(badge);
      }
    }
    diagnostics(rows.length, document.querySelectorAll('[' + MARK + ']').length);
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
    window.addEventListener('keydown', (event) => {
      if (!event.repeat && isWishlist() && event.ctrlKey && event.altKey && event.code === 'KeyB') {
        debug = !debug; schedule();
      }
    });
    document.addEventListener('visibilitychange', schedule);
    window.setInterval(() => { if (isWishlist() || sid) schedule(); }, 15_000);
    schedule();
  }
  if (document.documentElement) boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
}

main();
})();
