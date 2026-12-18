import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const script = await readFile(process.env.FWB_WEBKIT || new URL('../.millennium/Dist/webkit.js', import.meta.url), 'utf8');
const origin = 'https://store.steampowered.com';
const other = 76561190000000002n;
const fixed = n=> Array.from({length:8},(_,i)=>Number((n>>BigInt(i*8))&255n));
const row = (id, name) => `<article id="game-${id}" data-rfd-draggable-id="WishlistItem-${id}-0">
  <span class="rank">271</span><a class="cover" href="/app/${id}/"><img alt="" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 288 135'%3E%3Crect width='288' height='135' fill='%23395467'/%3E%3C/svg%3E"></a>
  <div class="text"><a class="title" href="/app/${id}/">${name}</a><div class="categories">MY CATEGORIES: <button>+</button></div><div class="meta">RELEASE DATE: OCT 15, 2026 &nbsp; ENGLISH REVIEWS: VERY POSITIVE</div><div class="tags">USER TAGS: <a href="/search/">Open World</a></div></div>
  <div class="purchase"><div class="_6QzykeEsckc-"><a href="/app/${id}/" class="price"><span class="discount">−28%</span><span class="cost">$28.79</span></a><div class="E4PXslhR-fI-"><button class="cart">Add to Cart</button></div></div></div></article>`;
const html = `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;background:#101820;color:white}
  article{min-height:120px;display:grid;grid-template-columns:32px minmax(72px,24%) minmax(0,1fr) 183px;gap:8px;padding:10px;margin:8px;background:#192a39}
  .rank,.purchase{align-self:end}.purchase{justify-self:end;width:max-content}
  ._6QzykeEsckc-{background:#0003;padding:2px;display:flex}
  .price{display:flex;text-decoration:none;font:14px/27px Arial}
  .discount{background:#344520;color:#c7ed67;padding:0 5px}.cost{padding:0 5px}
  .cart{white-space:nowrap;background:#608113;color:white;border:0;font:14px/27px Arial;padding:0 8px}.cover{display:block;align-self:start}.cover img{display:block;width:100%;height:auto}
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
  const getGeometry=()=>page.locator('article,.rank,.cover,.title,.cart,.categories,.meta,.tags').evaluateAll(nodes=>nodes.map(n=>{
    const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
  }));
  const before=await getGeometry();
  const price=page.locator('#game-101 .price');
  const priceBefore=await price.boundingBox();
  await page.addScriptTag({content:script});
  const badge=page.locator('article [data-fwb-app="101"]');
  await badge.waitFor({timeout:3000});
  assert.deepEqual(await getGeometry(),before,`Cart, artwork, or row moved at width ${width}`);
  const cart=await page.locator('#game-101 .cart').boundingBox();
  const mark=await badge.boundingBox(), cover=await page.locator('#game-101 .cover').boundingBox();
  const title=await page.locator('#game-101 .title').boundingBox();
  assert(title.width < 146,'Reproduces the narrow Steam title link');
  assert(mark.x>=cover.x+cover.width,'Badge stays to the right of the artwork');
  assert.equal(cart.x - (mark.x + mark.width),8,'Icon is directly before the cart button');
  assert.equal(cart.y + cart.height/2,mark.y + mark.height/2,'Icon is centered with the button');
  const priceAfter=await price.boundingBox();
  assert.deepEqual(priceAfter,{...priceBefore,x:priceBefore.x-31},'Only the price slides left to make room');
  assert.equal(mark.x-(priceAfter.x+priceAfter.width),4,'Price-side spacing is unchanged');
  assert.equal(await badge.textContent(),'');
  assert.equal(await badge.getAttribute('aria-label'),'In Steam Family library');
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
      `Badge overlaps a native element at viewport ${width}: ${JSON.stringify({mark,r})}`);
  }
  assert.equal(await page.locator('#game-102 [data-fwb-app]').count(),0);
  const tooltip=page.locator('[data-fwb-tooltip]');
  assert.equal(await tooltip.count(),0);
  await badge.hover();
  await tooltip.waitFor({timeout:3000});
  assert.equal(await tooltip.textContent(),'In Steam Family library');
  assert.equal(await tooltip.evaluate(el=>getComputedStyle(el).pointerEvents),'none');
  const tip=await tooltip.boundingBox();
  assert(tip.x>=0 && tip.x+tip.width<=width && tip.y+tip.height<=mark.y,'Tooltip fits above the icon');
  assert.deepEqual(await badge.boundingBox(),mark,'Hover does not move the icon');
  assert.deepEqual(await getGeometry(),before,'Hover does not move native UI');
  if (width === 1225 && process.env.FWB_SCREENSHOT) await page.locator('body').screenshot({path:process.env.FWB_SCREENSHOT});
  await page.mouse.move(2,2);
  await tooltip.waitFor({state:'detached'});
  await badge.hover();
  await tooltip.waitFor();
  await page.locator('#game-101 .cart').evaluate(el=>el.addEventListener('click',()=>el.dataset.clicked='yes',{once:true}));
  await page.locator('#game-101 .cart').click();
  assert.equal(await page.locator('#game-101 .cart').getAttribute('data-clicked'),'yes');
  await tooltip.waitFor({state:'detached'});
  await page.locator('#game-101 .cart').evaluate(el=>{
    const a=document.createElement('a');
    a.href='/cart/';
    a.className='cart';
    a.textContent='Dans le panier';
    el.replaceWith(a);
  });
  assert.equal(await badge.count(),1,'Localized In Cart keeps exactly one icon');
  await badge.hover();
  await tooltip.waitFor();
  await page.locator('#game-101').evaluate(el=>el.setAttribute('data-rfd-draggable-id','WishlistItem-103-0'));
  await badge.waitFor({state:'detached'});
  await tooltip.waitFor({state:'detached'});
  await page.locator('#game-101').evaluate(el=>{
    el.querySelector('.purchase').remove();
    el.setAttribute('data-rfd-draggable-id','WishlistItem-101-0');
  });
  await page.locator('#game-101 > [data-fwb-app="101"]').waitFor({timeout:3000});
  await page.close();
 }
 // Exercise a larger fallback list: an unrelated mutation must not read
 // wishlist geometry, and a changed row must not measure its neighbors.
 const perfPage=await browser.newPage({viewport:{width:1225,height:650}});
 const perfRows=html.slice(0,html.indexOf('</style>')+8)+Array.from({length:80},(_,i)=>
   row(i+1,'Example game '+(i+1))).join('').replaceAll('_6QzykeEsckc-', 'alternate-purchase');
 await perfPage.route('**/*', r=>{
   const url=new URL(r.request().url());
   if (url.origin!==origin) return r.abort();
   if (url.pathname==='/wishlist/') return r.fulfill({contentType:'text/html',body:perfRows});
   const binary=body=>r.fulfill({contentType:'application/octet-stream',headers:{'x-eresult':'1'},body:Buffer.from(body)});
   if (url.pathname.endsWith('/GetFamilyGroupForUser/')) return binary([8,11]);
   if (url.pathname.endsWith('/GetSharedLibraryApps/')) {
     return binary(Array.from({length:40},(_,i)=>[10,11,8,i+1,17,...fixed(other)]).flat());
   }
   return r.abort();
 });
 await perfPage.goto(origin+'/wishlist/');
 await perfPage.evaluate(()=>{
   window.UserConfig={logged_in:true,steamid:'76561190000000001'};
   const timeout=window.setTimeout;
   let afterScan;
   window.setTimeout=(fn,ms,...args)=>timeout.call(window,ms===60 ? (...inner)=>{
     fn(...inner);
     const signal=afterScan;
     afterScan=undefined;
     signal?.();
   } : fn,ms,...args);
   window.afterWishlistScan=()=>new Promise(resolve=>{afterScan=resolve;});
 });
 await perfPage.addScriptTag({content:script});
 await perfPage.waitForFunction(()=>document.querySelectorAll('[data-fwb-app]').length===40);
 const measure=async task=>perfPage.evaluate(async task=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const calls=[], originals=[];
   const instrument=(prototype,key)=>{const orig=prototype[key];originals.push(()=>{prototype[key]=orig});
     prototype[key]=function(...args) {
       const owner=this instanceof Range ? this.commonAncestorContainer.parentElement : this;
       calls.push(owner?.closest?.('article')?.id ?? 'outside');
       return orig.apply(this,args);
     };
   };
   instrument(Element.prototype,'getBoundingClientRect');
   instrument(Element.prototype,'getClientRects');
   instrument(Range.prototype,'getClientRects');
   try {
     const scan=window.afterWishlistScan();
     if(task==='unrelated') document.body.appendChild(document.createElement('aside'));
     else document.querySelector('#game-2 .tags').append(' Extra tag');
     await scan;
     return calls;
   } finally { originals.forEach(restore=>restore()); }
 },task);
 // Let ResizeObserver's initial subscriptions settle before measuring.
 await perfPage.evaluate(async ()=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const scan=window.afterWishlistScan();
   document.body.appendChild(document.createElement('aside'));
   await scan;
 });
 const unrelated=await measure('unrelated');
 assert.deepEqual(unrelated,[],'Unrelated DOM updates do not measure Wishlist rows');
 const changed=await measure('row');
 assert(changed.length>0 && changed.every(id=>id==='game-2'),'Measure only the changed row');
 console.log('PASS: 80-row fallback fixture: zero geometry reads for unrelated updates; changed row only.');
 await perfPage.close();

 const sessionPage=await browser.newPage();
 const me='76561190000000001', second=String(other);
 let serverViewer=me, probes=0, familyReads=0, delayProbe=null;
 await sessionPage.route('**/*', async route=>{
   const request=route.request(), url=new URL(request.url());
   if (url.origin!==origin) return route.abort();
   if (url.pathname==='/wishlist/') {
     if (request.isNavigationRequest()) return route.fulfill({contentType:'text/html',body:html});
     probes++;
     const id=serverViewer;
     if (delayProbe) await delayProbe;
     return route.fulfill({contentType:'text/html',body:'<script type="application/json" id="valve-ssr-data">'+
       JSON.stringify({UserConfig:{steamid:id,logged_in:!!id}})+'</script>'}).catch(()=>{});
   }
   const binary=body=>route.fulfill({contentType:'application/octet-stream',headers:{'x-eresult':'1'},body:Buffer.from(body)});
   if (url.pathname.endsWith('/GetFamilyGroupForUser/')) { familyReads++; return binary([8,11]); }
   if (url.pathname.endsWith('/GetSharedLibraryApps/')) {
     return binary([10,11,8,101,17,...fixed(other),10,11,8,102,17,...fixed(BigInt(me))]);
   }
   return route.abort();
 });
 await sessionPage.goto(origin+'/wishlist/?fwb_debug=1');
 await sessionPage.addScriptTag({content:script});
 const firstBadge=sessionPage.locator('[data-fwb-app="101"]');
 const secondBadge=sessionPage.locator('[data-fwb-app="102"]');
 await firstBadge.waitFor({timeout:3000});
 assert.equal(probes,1);
 const firstReadCount=familyReads;
 const renewal=sessionPage.waitForResponse(res=>res.url()===origin+'/wishlist/' && !res.request().isNavigationRequest());
 await sessionPage.evaluate(()=>{
   const now=Date.now;
   Date.now=()=>now()+56_000;
   window.originalFamilyBadge=document.querySelector('[data-fwb-app="101"]');
   document.body.appendChild(document.createElement('aside'));
 });
 await renewal;
 await sessionPage.waitForFunction(()=>document.querySelector('[data-fwb-app="101"]')===window.originalFamilyBadge);
 assert.equal(familyReads,firstReadCount,'Same-account renewal reuses the unexpired ownership cache');
 assert.equal(probes,2);
 await sessionPage.evaluate(()=>{window.UserConfig={logged_in:false};window.dispatchEvent(new Event('focus'));});
 await firstBadge.waitFor({state:'detached',timeout:3000});
 assert.equal(probes,2,'Explicit logout does not reuse or fetch a fallback');
 serverViewer=second;
 await sessionPage.evaluate(()=>{delete window.UserConfig;window.dispatchEvent(new Event('focus'));});
 await secondBadge.waitFor({timeout:3000});
 assert.equal(familyReads,firstReadCount+1,'Only switching to a new account caused another family read');
 assert.equal(await firstBadge.count(),0,'The previous account badge does not survive the switch');

 // A rejected session must discard the cache, even if the same account logs
 // back in before the normal five-minute ownership refresh.
 serverViewer=null;
 await sessionPage.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await secondBadge.waitFor({state:'detached',timeout:3000});
 await sessionPage.getByText(/No signed-in Store session found/).waitFor({timeout:3000});
 const beforeReturn=familyReads;
 serverViewer=second;
 await sessionPage.evaluate(()=>{
   const now=Date.now;
   Date.now=()=>now()+61_000;
   document.body.appendChild(document.createElement('aside'));
 });
 await secondBadge.waitFor({timeout:3000});
 assert.equal(familyReads,beforeReturn+1,'A failed verification discards the previous account cache');


 // Hold a new fallback fetch, then explicitly sign out before its result.
 // A stale response must not restart family reads or restore either badge.
 let unpause;
 delayProbe=new Promise(resolve=>{unpause=resolve;});
 const started=sessionPage.waitForRequest(req=>!req.isNavigationRequest() && req.url()===origin+'/wishlist/');
 await sessionPage.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await started;
 await secondBadge.waitFor({state:'detached',timeout:3000});
 const readsBeforeLogout=familyReads;
 await sessionPage.evaluate(()=>{window.UserConfig={logged_in:false};window.dispatchEvent(new Event('focus'));});
 await sessionPage.getByText(/No signed-in Store session found/).waitFor({timeout:3000});
 unpause();
 await sessionPage.evaluate(()=>window.dispatchEvent(new Event('focus')));
 assert.equal(familyReads,readsBeforeLogout,'Cancelled lookup cannot restart family reads');
 assert.equal(await sessionPage.locator('[data-fwb-app]').count(),0);
 await sessionPage.close();
 console.log('PASS: isolated Wishlist reuses same-account cache and clears badges on logout, account switch, failed verification and in-flight session invalidation.');
 console.log('PASS: icon immediately before Cart at 1225, 700 and 425 pixels; only price shifts, no overlap; hover text, dismissal, Cart clicks, localized cart, recycled rows and no-cart fallback verified.');
} finally { await browser.close(); }
