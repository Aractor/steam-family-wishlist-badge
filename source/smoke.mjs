import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL('../.millennium/Dist/' + file, import.meta.url), 'utf8');
const id = 'local.family-wishlist-badge';
const client = {};
const notices = [];
vm.runInNewContext(read('index.js'), {window:client, MILLENNIUM_BACKEND_IPC:{postMessage:(...args)=>notices.push(args)}});
assert.equal(typeof client.PLUGIN_LIST[id].default, 'function');
assert.equal(notices[0][0], 1);
assert.equal(notices[0][1].pluginName, id);

const origin = 'https://store.steampowered.com';
let badge;
const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
const art = {getBoundingClientRect:()=>rect(45,12,75,85)};
const title = { href:origin+'/app/101/', querySelector:()=>art };
const row = { style:{position:''}, getBoundingClientRect:()=>rect(10,10,500,130),
  offsetWidth:500,offsetHeight:130,clientLeft:0,clientTop:0,scrollLeft:0,scrollTop:0,
  appendChild:n=>{badge=n; n.parentElement=row;},getAttribute:()=> 'WishlistItem-101-0',
  isConnected:true, matches:s=>s.startsWith('[data-rfd'), querySelectorAll:s=>s==='a[href]'?[title]:[],querySelector:()=>badge };
const document = { documentElement:{}, createTreeWalker:()=>({nextNode:()=>null}),createRange:()=>({}), getElementById:()=>null, addEventListener(){}, getElementById:()=>null, querySelectorAll:s=>s.startsWith('[data-rfd')?[row]:[],
  createElement(){ const attrs = {}; return {style:{}, addEventListener(){}, setAttribute:(k,v)=>{attrs[k]=v;}, getAttribute:k=>attrs[k]}; } };
const own = 76561190000000001n, other = own+1n;
const win = { UserConfig:{logged_in:true,steamid:String(own)}, addEventListener(){},setTimeout,setInterval(){},getComputedStyle:()=>({position:'static'}) };
const bytes = n => Array.from({length:8},(_,i)=>Number((n>>BigInt(i*8))&255n));
let calls = 0;
const ctx = {window:win,document,NodeFilter:{SHOW_TEXT:4},location:{origin,pathname:'/wishlist/',href:origin+'/wishlist/'},URL,TextEncoder,TextDecoder,
  AbortController,AbortSignal,clearTimeout,btoa, MutationObserver:class { observe(){} },
  fetch:async (u, opts)=>{
    calls++;
    assert.equal(u.origin,origin);
    assert.equal(opts.redirect,'error');
    const data = u.pathname.endsWith('GetFamilyGroupForUser/')?[8,11]:[10,11,8,101,17,...bytes(other)];
    return new Response(Uint8Array.from(data), {headers:{'x-eresult':'1'}});
  }};
vm.runInNewContext(read('webkit.js'), ctx);
for(let i=0;i<15&&!badge;i++) await new Promise(r=>setTimeout(r,50));
assert.equal(calls,2);
assert.equal(badge?.getAttribute('aria-label'),'In Steam Family library');
assert.equal(badge?.getAttribute('role'),'img');
assert.match(badge?.style.background,/^url\("data:image\/png;base64,iVBOR/);
assert.equal(badge?.getAttribute('data-fwb-app'),'101');
assert.equal(badge?.parentElement,row);
assert.equal(badge?.style.position,'absolute');
assert.equal(badge?.style.pointerEvents,'auto');
assert.equal(badge?.style.left,'120px');
console.log('PASS: packaged desktop entry registers; packaged web entry renders a confirmed shared badge in a simulated Wishlist.');

badge = undefined;
calls = 0;
const isolated = {...ctx, window:{addEventListener(){},setTimeout(fn,ms){const handle=setTimeout(fn,ms);if(ms>50000)handle.unref();return handle;},setInterval(){},getComputedStyle:()=>({position:'static'})},
  DOMParser: class { parseFromString() { return {
    getElementById:id=>id==='valve-ssr-data'?{textContent:JSON.stringify({UserConfig:{steamid:String(own),logged_in:true}})}:null,
  }; }},
  fetch: async (u, opts) => {
    if (String(u) === origin+'/wishlist/') {
      calls++;
      assert.equal(opts.redirect,'error');
      const response = new Response('<html></html>');
      Object.defineProperty(response,'url',{value:String(u)});
      return response;
    }
    return ctx.fetch(u, opts);
  }};
vm.runInNewContext(read('webkit.js'), isolated);
for(let i=0;i<15&&!badge;i++) await new Promise(r=>setTimeout(r,50));
assert.equal(calls,3);
assert.equal(badge?.getAttribute('aria-label'),'In Steam Family library');
assert.equal(badge?.getAttribute('role'),'img');
assert.match(badge?.style.background,/^url\("data:image\/png;base64,iVBOR/);
console.log('PASS: isolated WebKit without Steam globals reads same-origin bootstrap and renders badge.');
