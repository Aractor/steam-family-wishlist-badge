import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const script = await readFile(new URL('../.millennium/Dist/webkit.js', import.meta.url), 'utf8');
const origin = 'https://store.steampowered.com';
const other = 76561190000000002n;
const fixed = n=> Array.from({length:8},(_,i)=>Number((n>>BigInt(i*8))&255n));
const row = (id, name) => `<article id="game-${id}" data-rfd-draggable-id="WishlistItem-${id}-0">
  <span class="rank">271</span><a class="cover" href="/app/${id}/"><img alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 288 135'%3E%3Crect width='288' height='135' fill='%23395467'/%3E%3C/svg%3E"></a>
  <div class="text"><a class="title" href="/app/${id}/">${name}</a><p>MY CATEGORIES: +</p></div>
  <button class="price">Add to Cart</button></article>`;
const html = `<!doctype html><style>
  body{margin:0;background:#101820;color:white}
  article{display:grid;grid-template-columns:32px minmax(72px,24%) minmax(0,1fr) 95px;gap:8px;padding:10px;margin:8px;background:#192a39}
  .rank,.price{align-self:end}.cover{display:block;align-self:start}.cover img{display:block;width:100%;height:auto}
  .text .title{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}a{color:inherit}
</style>${row(101,'Vampire Crawlers: An intentionally long test title with ellipsis')}${row(102,'Frosthaven')}`;
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined, headless:true });
try {
 for (const width of [1300,700,425]) {
  const page=await browser.newPage({viewport:{width,height:650}});
  await page.route('**/*', r=>{
    const url=new URL(r.request().url());
    if (url.origin!==origin) return r.abort();
    if (url.pathname==='/wishlist/') return r.fulfill({contentType:'text/html',body:html});
    const binary=(body)=>r.fulfill({contentType:'application/octet-stream',headers:{'x-eresult':'1'},body:Buffer.from(body)});
    if (url.pathname.endsWith('/GetFamilyGroupForUser/')) return binary([8,11]);
    if (url.pathname.endsWith('/GetSharedLibraryApps/')) return binary([10,11,8,101,17,...fixed(other)]);
    return r.abort();
  });
  await page.goto(origin+'/wishlist/');
  await page.evaluate(()=>window.UserConfig={logged_in:true,steamid:'76561190000000001'});
  const getGeometry=()=>page.locator('article,.rank,.cover,.title,.price').evaluateAll(nodes=>nodes.map(n=>{
    const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
  }));
  const before=await getGeometry();
  await page.addScriptTag({content:script});
  const badge=page.locator('.cover > [data-fwb-app="101"]');
  await badge.waitFor();
  assert.deepEqual(await getGeometry(),before,`Layout changed at width ${width}`);
  const coverBox=await page.locator('#game-101 .cover').boundingBox(), mark=await badge.boundingBox();
  assert(mark.x>=coverBox.x && mark.x+mark.width<=coverBox.x+coverBox.width);
  assert(mark.y>=coverBox.y && mark.y+mark.height<=coverBox.y+coverBox.height);
  assert.equal(await page.locator('#game-102 [data-fwb-app]').count(),0);
  assert.equal(await badge.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  await page.locator('#game-101').evaluate(el=>el.setAttribute('data-rfd-draggable-id','WishlistItem-103-0'));
  await badge.waitFor({state:'detached'});
  assert.equal(await page.locator('#game-101 .cover').evaluate(el=>el.style.position),'');
  await page.close();
 }
 console.log('PASS: unchanged Wishlist geometry at 1300, 700 and 425 pixels; overlay within artwork; pointer events and recycled rows verified.');
} finally { await browser.close(); }
