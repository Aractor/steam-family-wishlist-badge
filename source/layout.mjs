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
  <div class="text"><a class="title" href="/app/${id}/">${name}</a><div class="categories">MY CATEGORIES: <button>+</button></div><div class="meta">RELEASE DATE: OCT 15, 2026 &nbsp; ENGLISH REVIEWS: VERY POSITIVE</div><div class="tags">USER TAGS: <a href="/search/">Open World</a></div></div>
  <button class="price">Add to Cart</button></article>`;
const html = `<!doctype html><style>
  body{margin:0;background:#101820;color:white}
  article{display:grid;grid-template-columns:32px minmax(72px,24%) minmax(0,1fr) 95px;gap:8px;padding:10px;margin:8px;background:#192a39}
  .rank,.price{align-self:end}.cover{display:block;align-self:start}.cover img{display:block;width:100%;height:auto}
  .text .title{display:block;width:max-content;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font:22px/24px Arial}
  .categories{font:11px/24px Arial}.categories button{font:11px/18px Arial}
  .meta{margin-top:24px;font:11px/14px Arial;white-space:nowrap;overflow:hidden}
  .tags{font:11px/20px Arial}.blocked .categories{margin-bottom:0}.blocked .meta{margin-top:0}
  .blocked .tags{min-height:40px;display:flex;align-items:stretch}.blocked .tags a{display:block;width:150px;background:#233a4f}a{color:inherit}
</style>${row(101,'Enshrouded')}${row(102,'Frosthaven')}`;
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH || undefined, headless:true });
try {
 for (const width of [1225,700,425]) {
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
  const getGeometry=()=>page.locator('article,.rank,.cover,.title,.price,.categories,.meta,.tags').evaluateAll(nodes=>nodes.map(n=>{
    const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
  }));
  const before=await getGeometry();
  await page.addScriptTag({content:script});
  const badge=page.locator('article > [data-fwb-app="101"]');
  await badge.waitFor({timeout:3000});
  assert.deepEqual(await getGeometry(),before,`Layout changed at width ${width}`);
  const mark=await badge.boundingBox(), cover=await page.locator('#game-101 .cover').boundingBox();
  const title=await page.locator('#game-101 .title').boundingBox();
  assert(title.width < 146,'Reproduces the narrow Steam title link');
  assert(mark.x>=cover.x+cover.width,'Badge stays to the right of the artwork');
  assert.equal(await badge.textContent(),'');
  assert.equal(await badge.getAttribute('aria-label'),'In Steam Family Library');
  assert.equal(await badge.getAttribute('role'),'img');
  assert.equal(mark.width,19);
  assert.equal(mark.height,14);
  const icon = await badge.evaluate(async el=>{
    const src = /url\("([^"]+)"\)/.exec(getComputedStyle(el).backgroundImage)?.[1];
    const image = new Image();
    image.src = src;
    await image.decode();
    return [src, image.naturalWidth, image.naturalHeight];
  });
  const expected = (await readFile(new URL('familyview.png.base64', import.meta.url),'utf8')).trim();
  assert.deepEqual(icon,['data:image/png;base64,'+expected,27,20]);
  const boxes=await page.locator('#game-101').evaluate(el=>{
    const box=r=>({x:r.x,y:r.y,width:r.width,height:r.height});
    const result=[...el.querySelectorAll('.cover,.title,.price,button,.tags a')].map(n=>box(n.getBoundingClientRect()));
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT), range=document.createRange();
    for (let n=walker.nextNode(); n; n=walker.nextNode()) {
      if (!n.textContent.trim() || n.parentElement.closest('[data-fwb-app]')) continue;
      range.selectNodeContents(n);
      result.push(...[...range.getClientRects()].map(box));
    }
    return result;
  });
  for (const r of boxes) {
    assert(!(mark.x<r.x+r.width && mark.x+mark.width>r.x && mark.y<r.y+r.height && mark.y+mark.height>r.y),
      `Badge overlaps a native element at viewport ${width}`);
  }
  assert.equal(await page.locator('#game-102 [data-fwb-app]').count(),0);
  assert.equal(await badge.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  if (width === 1225 && process.env.FWB_SCREENSHOT) await page.locator('body').screenshot({path:process.env.FWB_SCREENSHOT});
  await page.locator('#game-101').evaluate(el=>{
    el.classList.add('blocked');
    // Opening a native control in the gap must evict, not cover, the badge.
    const blocker=document.createElement('button');
    blocker.textContent='Edit this note';
    Object.assign(blocker.style,{position:'absolute',top:'0',left:'25%',right:'0',bottom:'0',width:'75%'});
    el.appendChild(blocker);
  });
  await badge.waitFor({state:'detached',timeout:3000});
  await page.locator('#game-101').evaluate(el=>el.setAttribute('data-rfd-draggable-id','WishlistItem-103-0'));
  await badge.waitFor({state:'detached'});
  assert.equal(await page.locator('#game-101 .cover').evaluate(el=>el.style.position),'');
  await page.close();
 }
 console.log('PASS: unchanged Wishlist geometry at 1225, 700 and 425 pixels; exact icon with accessible label instead of banner, no overlap, and dynamic controls and recycled rows verified.');
} finally { await browser.close(); }
