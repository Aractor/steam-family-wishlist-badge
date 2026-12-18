(() => {
// Steam storefront view only. No disk storage, API key, token extraction, or third-party calls.
const ORIGIN = 'https://store.steampowered.com';
const ROWS = '[data-rfd-draggable-id^="WishlistItem-"],.wishlist_row[data-app-id]';
const MARK = 'data-fwb-app';
const TTL = 5 * 60_000;
const SESSION_TTL = 60_000;
const MAX_SESSION_BYTES = 4 * 1024 * 1024;
const MAX_FAMILY_BYTES = 16 * 1024 * 1024;
                                         // account / explicitly signed out / not visible
                                                                       
                             
                                                         
                         
  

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

function accountId(data                                                                           )         {
  if (!data) return undefined;
  if (data.logged_in === false) return null;
  if (typeof data.steamid === 'string' && /^[1-9]\d{16}$/.test(data.steamid)) return data.steamid;
  if (Number.isInteger(data.accountid) && data.accountid  > 0 && data.accountid  <= 0xffffffff) {
    return String(76561197960265728n + BigInt(data.accountid ));
  }
  return undefined;
}

function viewerFromDocument(doc          )         {
  try {
    const ssr = doc.getElementById('valve-ssr-data')?.textContent;
    if (ssr) {
      const account = accountId(JSON.parse(ssr).UserConfig);
      if (account !== undefined) return account;
    }
    const legacy = doc.getElementById('application_config')?.dataset.userinfo;
    return legacy ? accountId(JSON.parse(legacy)) : undefined;
  } catch { return undefined; }
}
function viewer()         {
  const live = accountId((window               ).UserConfig);
  if (live === null) return null;
  const dom = viewerFromDocument(document);
  return dom !== undefined ? dom : live;
}

async function boundedBody(res          , limit        )                      {
  const declared = res.headers.get('content-length');
  if (declared && /^\d+$/.test(declared) && Number(declared) > limit) {
    if (res.body) void res.body.cancel().catch(() => {});
    throw Error('Unexpectedly large response');
  }
  if (!res.body) throw Error('Missing response body');
  const reader = res.body.getReader();
  const chunks               = [];
  let total = 0, complete = false;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (!value.byteLength) continue;
      if (value.byteLength > limit - total) throw Error('Unexpectedly large response');
      chunks.push(value);
      total += value.byteLength;
    }
    complete = true;
  } finally {
    if (!complete) void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return body;
}

// Millennium's packaged web scripts run in an isolated world. In the current SSR
// Store the page removes its bootstrap element after reading it. Read a fresh
// copy of the same signed-in Store page without executing its scripts.
async function sessionViewer(abort                 )                         {
  const url = new URL('/wishlist/', ORIGIN);
  const timer = window.setTimeout(() => abort.abort(), 8000);
  try {
    const res = await fetch(url, { credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal: abort.signal });
    if (!res.ok || new URL(res.url).origin !== ORIGIN) return null;
    const body = await boundedBody(res, MAX_SESSION_BYTES);
    return viewerFromDocument(new DOMParser().parseFromString(new TextDecoder().decode(body), 'text/html')) ?? null;
  } finally { clearTimeout(timer); }
}

async function familyCall(method                                                  , body          , sessionSignal             ) {
  const url = new URL('/um/FamilyGroups/' + method + '/', ORIGIN);
  url.searchParams.set('input_protobuf_encoded', btoa(String.fromCharCode(...body)));
  const abort = new AbortController();
  const timer = window.setTimeout(() => abort.abort(), 8000);
  try {
    const signal = AbortSignal.any([sessionSignal, abort.signal]);
    const res = await fetch(url, { credentials: 'same-origin', redirect: 'error',
      cache: 'no-store', signal });
    const code = res.headers.get('x-eresult');
    if (!res.ok || code !== '1') {
      const status = code && /^\d{1,4}$/.test(code) ? 'Steam result ' + code : 'HTTP ' + res.status;
      throw Error(method + ' failed (' + status + ')');
    }
    return fields(await boundedBody(res, MAX_FAMILY_BYTES));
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

async function readFamily(sid        , signal             ) {
  const membership = await familyCall('GetFamilyGroupForUser', [8, ...encodeVarint(BigInt(sid))], signal);
  const group = word(membership, 1, 0);
  if (!group || word(membership, 2, 0) === 1n) return new Set        ();
  // Include our own copies for subtraction. Excluded/free copies do not get a badge.
  const lang = [...new TextEncoder().encode('english')];
  const response = await familyCall('GetSharedLibraryApps', [
    9, ...encodeFixed(group), 16, 1, 24, 0, 42, lang.length, ...lang, 65, ...encodeFixed(BigInt(sid)),
  ], signal);
  return familyIds(response, sid);
}

function rowId(row         ) {
  return /^WishlistItem-(\d+)(?:-\d+)?$/i.exec(row.getAttribute('data-rfd-draggable-id') || '')?.[1]
    ?? (/^\d+$/.test(row.getAttribute('data-app-id') || '') ? row.getAttribute('data-app-id') : null);
}

// Absolute-placement fallback for rows without the standard purchase strip.
// The fallback is skipped rather than covering native UI.
const positionedRows = new WeakMap                     ();
const BADGE_WIDTH = 19, BADGE_HEIGHT = 14, CLEARANCE = 3;
const CART_GAP = 8;
// Both the loose-file build and Starlight compile this entry directly.
const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABsAAAAUCAYAAAB8gkaAAAAB8UlEQVR4Ae3AA6AkWZbG8f937o3IzKdyS2Oubdu2bdu2bdu2bWmMnpZKr54yMyLu+Xa3anqmhztr1S9sYxvb2MY2trGN7UfY/lHb52yPtp9h+wttz21jG9vYxja2sY1tbGMb29jGNrLNC/AGwK/y/D0NeDlglxcNAMHztwC+mxfsocA38aIDIHj+3gq4gRfu7YAbeNEAUHn+HsO/rAMeA9zFFdvAmwPHgF8GbuXZAKg8f9fyojnDFS8N/AGwwbN9CPDNXAFA8Pw9mBfNSa74dmCD5/RNwKO4AoDgeb0e8Ea8aN4LeDjwCJ6/V+UKACrP6xIvunuBDWCH5+8MVwAQPK8/B76eF83HA6/FC/aOXAFA8Px9PHA3L9wPAU8C5rxg57gCANnmBfho4Kt4wV4a+Buu+F3gNXhOa+ARwO0AAMEL9tXAt/H8vQfwNzzbRwLJc/oE4HauACB44e7g+buD5/TXwB/wnH6WZwMgeME+Dvgcnr/vB16LZ/sF4DV4Tr8IvCVXACDbPMAjgI8E3hvY4l/2V8CvAhNwBngfoOM57QNfDHyhbAM8EvhW4LX4t3kc8DXAPcDXAzfznAB+XbbfFPgF/mN8N/CjwHcADRiBBK4Dzlfgc/mP897Ak4AbeE4ApQLXc8Ul/n0MHAdejOcF0P4RQ7+ihTM8jbgAAAAASUVORK5CYII=';
const BADGE_LABEL = 'In Steam Family library';
let hoveredBadge                         ;
let hoverTooltip                         ;

function hideTooltip() {
  hoverTooltip?.remove();
  hoverTooltip = undefined;
  hoveredBadge = undefined;
}

function showTooltip(event              ) {
  if (event.pointerType !== 'mouse' || !document.body) return;
  const badge = event.currentTarget               ;
  hideTooltip();
  const tooltip = document.createElement('span');
  tooltip.setAttribute('role', 'tooltip');
  tooltip.setAttribute('data-fwb-tooltip', '');
  tooltip.textContent = BADGE_LABEL;
  Object.assign(tooltip.style, {
    position: 'fixed', zIndex: '2147483647', pointerEvents: 'none',
    padding: '5px 8px', borderRadius: '3px', whiteSpace: 'nowrap',
    color: '#e9f0f6', background: '#182431', boxShadow: '0 2px 8px #0008',
    font: '12px/16px Arial, sans-serif',
  });
  // Outside the card so Steam's row clipping cannot hide the tooltip.
  document.body.appendChild(tooltip);
  const anchor = badge.getBoundingClientRect(), box = tooltip.getBoundingClientRect();
  const vw = document.documentElement.clientWidth, vh = document.documentElement.clientHeight;
  const left = anchor.left + (anchor.width - box.width) / 2;
  const top = anchor.top >= box.height + 12 ? anchor.top - box.height - 6 : anchor.bottom + 6;
  tooltip.style.left = Math.max(6, Math.min(left, vw - box.width - 6)) + 'px';
  tooltip.style.top = Math.max(6, Math.min(top, vh - box.height - 6)) + 'px';
  hoveredBadge = badge;
  hoverTooltip = tooltip;
}

function removeBadge(badge             ) {
  if (hoveredBadge === badge) hideTooltip();
  const row = badge.parentElement;
  badge.remove();
  if (row && positionedRows.has(row) && !row.querySelector('[' + MARK + ']')) {
    if (row.style.position === 'relative') row.style.position = positionedRows.get(row) ;
    positionedRows.delete(row);
  }
}

// Anchor the details region to the actual cover, not the title element:
// Steam's title link and wrapper can shrink to the length of the game name.
function artworkFor(row             , id        )                      {
  for (const link of Array.from(row.querySelectorAll                   ('a[href]'))) {
    try {
      const url = new URL(link.href);
      if (url.origin !== ORIGIN || !new RegExp('^/app/' + id + '(?:/|$)').test(url.pathname)) continue;
      const art = link.querySelector('img, video, picture');
      if (art) return art;
    } catch { /* Ignore links without a valid Store URL. */ }
  }
  return undefined;
}

function occupiedRects(row             ) {
  const rects            = [];
  const add = (list             ) => {
    for (const r of Array.from(list)) if (r.width > 0 && r.height > 0) rects.push(r);
  };
  // Include media and entire control boxes, not just their text.
  for (const el of Array.from(row.querySelectorAll(
    'img,picture,video,svg,canvas,a,button,input,select,textarea,[role=button],[role=link],[role=combobox],[role=checkbox]'
  ))) {
    if (!el.closest('[' + MARK + ']') && window.getComputedStyle(el).visibility !== 'hidden') add(el.getClientRects());
  }
  // Rendered glyph bounds avoid treating the empty area of a full-width
  // metadata wrapper as occupied. Also protect blocks such as sale indicators.
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent?.trim() || !parent || parent.closest('[' + MARK + ']')) continue;
    const style = window.getComputedStyle(parent);
    if (style.visibility === 'hidden') continue;
    range.selectNodeContents(node);
    add(range.getClientRects());
    if (!parent.childElementCount && style.backgroundColor !== 'rgba(0, 0, 0, 0)') add(parent.getClientRects());
  }
  return rects;
}

function badgeSlot(row             , artwork         ) {
  const bounds = row.getBoundingClientRect(), art = artwork.getBoundingClientRect();
  if (!art.width || !art.height || !row.offsetWidth || !row.offsetHeight) return null;
  const sx = bounds.width / row.offsetWidth, sy = bounds.height / row.offsetHeight;
  if (!sx || !sy) return null;
  const gap = CLEARANCE * sx, height = BADGE_HEIGHT * sy;
  const left = art.right + 10 * sx, right = bounds.right - 10 * sx;
  const width = BADGE_WIDTH * sx;
  if (right - left < width) return null;
  const minY = Math.ceil(art.top + Math.min(28 * sy, art.height * .22));
  const maxY = Math.floor(Math.min(art.bottom - height - 3 * sy, art.top + 85 * sy, bounds.bottom - height - 5 * sy));
  // The first choice is the categories band. Find free horizontal space in that
  // band rather than requiring a gap between two vertically adjacent lines.
  const preferredY = Math.round(art.top + Math.min(28 * sy, art.height * .22));
  const candidates = Array.from({length: Math.max(0, maxY - minY + 1)}, (_, i) => minY + i)
    .sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY));
  const occupied = occupiedRects(row).filter(r => r.right > left - gap && r.left < right + gap)
    .sort((a, b) => a.left - b.left);
  for (const y of candidates) {
    let x = left;
    for (const rect of occupied) {
      if (y + height + CLEARANCE * sy <= rect.top || y - CLEARANCE * sy >= rect.bottom) continue;
      if (x + width + gap <= rect.left) break;
      if (x - gap < rect.right) x = rect.right + gap;
    }
    if (x + width > right) continue;
    return {
      left: (x - bounds.left) / sx - row.clientLeft + row.scrollLeft,
      top: (y - bounds.top) / sy - row.clientTop + row.scrollTop,
    };
  }
  return null;
}

// Steam's Wishlist purchase strip has distinct price and action children.
// Use the action wrapper rather than English text so localized and In Cart
// controls work. Do not insert a flex item into unknown layouts.
const CART_CONTROL = 'button,[role="button"],a[href*="/cart/"]';
function cartAction(row             ) {
  const wrapper = row.querySelector             ('._6QzykeEsckc- > .E4PXslhR-fI-');
  const control = wrapper?.querySelector             (CART_CONTROL);
  if (!wrapper || !control || !control.getClientRects().length) return null;
  const style = window.getComputedStyle(wrapper.parentElement );
  return /^(inline-)?flex$/.test(style.display) && style.flexDirection === 'row' &&
    style.flexWrap === 'nowrap' && style.direction === 'ltr' ? wrapper : null;
}

function standaloneCartSlot(row             ) {
  for (const control of Array.from(row.querySelectorAll             (CART_CONTROL))) {
    const name = (control.getAttribute('aria-label') || control.textContent || '').trim();
    if (!/^(add to cart|in cart|view cart)$/i.test(name) && !control.matches('a[href*="/cart/"]')) continue;
    const bounds = row.getBoundingClientRect(), cart = control.getBoundingClientRect();
    if (!cart.width || !cart.height || !row.offsetWidth || !row.offsetHeight) continue;
    const sx = bounds.width / row.offsetWidth, sy = bounds.height / row.offsetHeight;
    if (!sx || !sy) continue;
    const right = cart.left - CART_GAP * sx, x = right - BADGE_WIDTH * sx;
    const y = cart.top + (cart.height - BADGE_HEIGHT * sy) / 2;
    const bottom = y + BADGE_HEIGHT * sy;
    if (x < bounds.left || y < bounds.top || bottom > bounds.bottom) continue;
    if (occupiedRects(row).some(r => x < r.right && right > r.left && y < r.bottom && bottom > r.top)) continue;
    return {
      left: (x - bounds.left) / sx - row.clientLeft + row.scrollLeft,
      top: (y - bounds.top) / sy - row.clientTop + row.scrollTop,
    };
  }
  return null;
}

function makeBadge(id        , inPurchaseStrip         ) {
  const badge = document.createElement('span');
  badge.setAttribute(MARK, id);
  badge.setAttribute('role', 'img');
  badge.setAttribute('aria-label', BADGE_LABEL);
  Object.assign(badge.style, {
    display: 'block', width: BADGE_WIDTH + 'px', height: BADGE_HEIGHT + 'px',
    background: 'url("' + ICON + '") center / contain no-repeat',
    opacity: '0.85', pointerEvents: 'auto', userSelect: 'none',
  }, inPurchaseStrip ? {
    flex: '0 0 ' + BADGE_WIDTH + 'px', alignSelf: 'center', marginInlineStart: '4px', marginInlineEnd: CART_GAP + 'px',
  } : { position: 'absolute', zIndex: '1' });
  badge.addEventListener('pointerenter', showTooltip);
  badge.addEventListener('pointerleave', hideTooltip);
  badge.addEventListener('pointerdown', hideTooltip);
  return badge;
}

// Build a placement plan without mutating the document. Applying all plans
// together avoids forcing the next row to lay out after the previous write.
function planBadge(row             , id               ) {
  let badge = row.querySelector             ('[' + MARK + ']');
  const remove = badge ? () => removeBadge(badge ) : null;
  if (!id) return { apply: remove, watchSize: false };
  const action = cartAction(row);
  if (action) {
    return {
      watchSize: false,
      apply: badge?.getAttribute(MARK) === id && badge.nextElementSibling === action ? null : () => {
        if (badge) removeBadge(badge);
        action.before(makeBadge(id, true));
      },
    };
  }

  const artwork = artworkFor(row, id);
  const slot = standaloneCartSlot(row) ?? (artwork && badgeSlot(row, artwork));
  if (!slot) return { apply: remove, watchSize: true };
  const reuse = badge?.parentElement === row && badge.getAttribute(MARK) === id;
  const needsPosition = !reuse && (positionedRows.has(row) || window.getComputedStyle(row).position === 'static');
  const left = slot.left + 'px', top = slot.top + 'px';
  return {
    watchSize: true,
    apply: () => {
      if (!reuse) {
        if (badge) removeBadge(badge);
        if (needsPosition) {
          positionedRows.set(row, row.style.position);
          row.style.position = 'relative';
        }
        badge = makeBadge(id, false);
        row.appendChild(badge);
      }
      if (badge .style.left !== left) badge .style.left = left;
      if (badge .style.top !== top) badge .style.top = top;
    },
  };
}

function main() {
  const w = window               ;
  if (location.origin !== ORIGIN || w.__fwbRunning) return;
  w.__fwbRunning = true;
  let sid                = null, ids = new Set        (), timer = 0;
  let library                                                              = null;
  let familyRetry = 0, renewTimer = 0, expiryTimer = 0;
  let flight                         = null;
  let fallback                                         = null, sessionRetry = 0;
  let sessionJob                         = null;
  let pathname = location.pathname, seedRows = true;
  const rows = new Map                     ();
  const dirty = new Set             ();
  const watched = new Set             ();
  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
    for (const entry of entries) {
      const row = entry.target               ;
      if (watched.has(row)) dirty.add(row);
    }
    if (dirty.size) schedule();
  }) : null;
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
    const message = 'Family Wishlist Badge 0.1.3 | ' + stage +
      ' | rows: ' + rows + ' | shared titles: ' + ids.size + ' | badges: ' + marked;
    if (badge.textContent !== message) badge.textContent = message;
  }
  const isWishlist = () => /^\/wishlist(?:\/(?:profiles|id)\/[^/]+)?\/?$/.test(location.pathname);
  function registry(row             ) {
    const id = row.isConnected && row.matches(ROWS) ? rowId(row) : null;
    if (id) rows.set(row, id);
    else if (!rows.delete(row)) return;
    dirty.add(row);
  }
  function registerTree(node      ) {
    if (node.nodeType !== 1) return;
    const el = node               ;
    if (el.matches(ROWS) || rows.has(el)) registry(el);
    el.querySelectorAll             (ROWS).forEach(registry);
  }
  function watchSize(row             , watch         ) {
    if (!resizeObserver) return;
    if (watch && !watched.has(row)) { watched.add(row); resizeObserver.observe(row); }
    else if (!watch && watched.delete(row)) resizeObserver.unobserve(row);
  }
  function useTitles(next             ) {
    if (ids === next) return;
    for (const [row, id] of rows) if (ids.has(id) !== next.has(id)) dirty.add(row);
    ids = next;
  }
  function pauseIdentity() {
    flight?.abort();
    flight = null;
    sid = null;
    familyRetry = 0;
    useTitles(new Set());
  }
  function forgetFallback() {
    sessionJob?.abort();
    sessionJob = null;
    fallback = null;
    sessionRetry = 0;
    clearTimeout(renewTimer);
    clearTimeout(expiryTimer);
    renewTimer = expiryTimer = 0;
  }
  function recheckSession() {
    if (isWishlist() && viewer() === undefined && (fallback || sessionJob)) {
      forgetFallback();
      pauseIdentity();
      // Remove private indicators immediately; cached titles stay unusable
      // until Steam confirms the same account again.
      renderDirty();
    }
    schedule();
  }
  function renderDirty() {
    if (!dirty.size) return;
    const plans = Array.from(dirty, row => {
      const id = rows.get(row);
      const plan = planBadge(row, id && ids.has(id) && !row.matches('.ds_owned') ? id : null);
      return { row, ...plan };
    });
    dirty.clear();
    for (const {row, apply, watchSize: watch} of plans) {
      apply?.();
      watchSize(row, watch);
    }
  }
  function scan() {
    if (location.pathname !== pathname) {
      pathname = location.pathname;
      forgetFallback();
      library = null;
      pauseIdentity();
      renderDirty();
      rows.clear();
      dirty.clear();
      watched.clear();
      resizeObserver?.disconnect();
      seedRows = true;
    }
    if (!isWishlist()) {
      document.getElementById('fwb-diagnostics')?.remove();
      return;
    }
    if (seedRows) {
      seedRows = false;
      document.querySelectorAll             (ROWS).forEach(registry);
    }
    const live = viewer(), now = Date.now();
    if (live !== undefined && (sessionJob || fallback || sessionRetry)) forgetFallback();
    if (live === null) library = null;
    if (fallback && fallback.expires <= now) fallback = null;
    const next = live === undefined ? fallback?.id ?? null : live;
    if (next !== sid) {
      pauseIdentity();
      sid = next;
      if (next && library?.id !== next) library = null;
      if (next && library && library.expires > now) {
        useTitles(library.titles);
        stage = 'Family data read';
      }
    }
    // Refresh shortly before expiration. An unanswered probe never extends
    // the old session's deadline or authorizes displaying cached titles.
    if (live === undefined && !sessionJob && now >= sessionRetry) {
      const job = new AbortController(), requestedPath = pathname;
      if (!next) stage = 'Checking Steam Store session';
      sessionJob = job;
      const applySessionResult = (id               , failed         ) => {
        if (sessionJob !== job || location.pathname !== requestedPath || viewer() !== undefined) return;
        if (!id || (library && library.id !== id)) library = null;
        fallback = id ? { id, expires: Date.now() + SESSION_TTL } : null;
        clearTimeout(expiryTimer);
        expiryTimer = id ? window.setTimeout(schedule, SESSION_TTL) : 0;
        stage = failed ? 'Could not read the Store session'
          : !id ? 'No signed-in Store session found'
          : library && library.expires > Date.now() ? 'Family data read' : 'Store session found';
      };
      sessionViewer(job).then(id => applySessionResult(id, false), () => applySessionResult(null, true)).finally(() => {
        if (sessionJob !== job) return;
        sessionJob = null;
        sessionRetry = fallback ? fallback.expires - 5000 : Date.now() + SESSION_TTL;
        clearTimeout(renewTimer);
        renewTimer = window.setTimeout(schedule, Math.max(0, sessionRetry - Date.now()));
        schedule();
      });
    }
    if (live === null) stage = 'No signed-in Store session found';
    if (next && !rows.size) stage = 'Store session found; waiting for Wishlist rows';
    if (next && rows.size && !flight && now >= familyRetry && (!library || now >= library.expires)) {
      const job = new AbortController();
      flight = job;
      stage = 'Reading Steam Family library';
      readFamily(next, job.signal).then(found => {
        if (flight === job) {
          library = { id: next, titles: found, expires: Date.now() + TTL };
          useTitles(found);
          stage = 'Family data read';
        }
      }, error => {
        if (flight === job) {
          library = null;
          useTitles(new Set());
          familyRetry = Date.now() + SESSION_TTL;
          stage = error instanceof Error && /^(GetFamilyGroupForUser|GetSharedLibraryApps) failed/.test(error.message)
            ? error.message : 'Could not read family data';
        }
      }).finally(() => {
        if (flight === job) { flight = null; schedule(); }
      });
    }
    renderDirty();
    if (debug || new URL(location.href).searchParams.has('fwb_debug')) {
      diagnostics(rows.size, document.querySelectorAll('[' + MARK + ']').length);
    } else document.getElementById('fwb-diagnostics')?.remove();
  }
  function schedule() {
    if (timer) return;
    timer = window.setTimeout(() => { timer = 0; scan(); }, 60);
  }
  function boot() {
    const pluginNode = (e         ) => e.matches('[' + MARK + '],[data-fwb-tooltip],#fwb-diagnostics');
    new MutationObserver(records => {
      if (hoveredBadge && (!hoveredBadge.isConnected || !isWishlist())) hideTooltip();
      if (location.pathname !== pathname) { schedule(); return; }
      if (!isWishlist()) return;
      let changed = false;
      for (const record of records) {
        const target = record.target.nodeType === 1 ? record.target            : record.target.parentElement;
        if (!target || target.closest('[' + MARK + '],[data-fwb-tooltip],#fwb-diagnostics')) continue;
        if (record.type === 'childList') {
          const nodes = [...record.addedNodes, ...record.removedNodes].filter(n =>
            n.nodeType !== 1 || !pluginNode(n           ));
          if (!nodes.length) continue;
          for (const node of nodes) registerTree(node);
        }
        if (target.matches(ROWS) || rows.has(target               )) registry(target               );
        else {
          const row = target.closest             (ROWS);
          if (row) registry(row);
        }
        // Auth/UI state may change outside the list; check the session without
        // scanning those unrelated nodes for badge geometry.
        changed = true;
      }
      if (changed) schedule();
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true,
      attributeFilter: ['data-rfd-draggable-id', 'data-app-id', 'href', 'class', 'style', 'hidden', 'aria-label'] });
    window.addEventListener('popstate', recheckSession);
    window.addEventListener('pageshow', event => { if (event.persisted) recheckSession(); });
    window.addEventListener('focus', recheckSession);
    window.addEventListener('resize', () => {
      hideTooltip();
      for (const [row, id] of rows) if (ids.has(id)) dirty.add(row);
      schedule();
    });
    document.addEventListener('load', event => {
      const row = (event.target                  )?.closest?.             (ROWS);
      if (row && watched.has(row)) { dirty.add(row); schedule(); }
    }, true);
    window.addEventListener('scroll', hideTooltip, {capture: true, passive: true});
    window.addEventListener('blur', hideTooltip);
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hideTooltip();
      if (!event.repeat && isWishlist() && event.ctrlKey && event.altKey && event.code === 'KeyB') {
        debug = !debug; schedule();
      }
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) recheckSession(); });
    window.setInterval(() => { if (isWishlist() || sid) schedule(); }, 15_000);
    schedule();
  }
  if (document.documentElement) boot();
  else document.addEventListener('DOMContentLoaded', boot, { once: true });
}

main();
})();
