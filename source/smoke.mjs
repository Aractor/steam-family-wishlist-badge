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
const title = { href:origin+'/app/101/', textContent:'Shared title', querySelector:()=>null };
const wrongCover = { href:origin+'/app/999/', querySelector:()=>({}), appendChild:()=>assert.fail('Wrong app cover') };
const cover = { href:origin+'/app/101/', style:{position:''}, querySelector:()=>({}),
  appendChild:n=>{badge=n; n.parentElement=cover;} };
const row = { appendChild:()=>assert.fail('Badge must not be a row child'), getAttribute:()=> 'WishlistItem-101-0',
  matches:()=>false, querySelectorAll:()=>[title,wrongCover,cover], querySelector:()=>badge };
const document = { documentElement:{}, getElementById:()=>null, addEventListener(){}, getElementById:()=>null, querySelectorAll:s=>s.startsWith('[data-rfd')?[row]:[],
  createElement(){ const attrs = {}; return {style:{}, setAttribute:(k,v)=>{attrs[k]=v;}, getAttribute:k=>attrs[k]}; } };
const own = 76561190000000001n, other = own+1n;
const win = { UserConfig:{logged_in:true,steamid:String(own)}, addEventListener(){},setTimeout,setInterval(){},getComputedStyle:()=>({position:'static'}) };
const bytes = n => Array.from({length:8},(_,i)=>Number((n>>BigInt(i*8))&255n));
let calls = 0;
const ctx = {window:win,document,location:{origin,pathname:'/wishlist/',href:origin+'/wishlist/'},URL,TextEncoder,
  AbortController,clearTimeout,btoa, MutationObserver:class { observe(){} },
  fetch:async u=>{
    calls++;
    assert.equal(u.origin,origin);
    const data = u.pathname.endsWith('GetFamilyGroupForUser/')?[8,11]:[10,11,8,101,17,...bytes(other)];
    return new Response(Uint8Array.from(data), {headers:{'x-eresult':'1'}});
  }};
vm.runInNewContext(read('webkit.js'), ctx);
for(let i=0;i<15&&!badge;i++) await new Promise(r=>setTimeout(r,50));
assert.equal(calls,2);
assert.equal(badge?.textContent,'In Steam Family Library');
assert.equal(badge?.getAttribute('data-fwb-app'),'101');
assert.equal(badge?.parentElement,cover);
assert.equal(badge?.style.position,'absolute');
assert.equal(badge?.style.pointerEvents,'none');
console.log('PASS: packaged desktop entry registers; packaged web entry renders a confirmed shared badge in a simulated Wishlist.');

badge = undefined;
calls = 0;
const isolated = {...ctx, window:{addEventListener(){},setTimeout,setInterval(){},getComputedStyle:()=>({position:'static'})},
  DOMParser: class { parseFromString() { return {
    getElementById:id=>id==='valve-ssr-data'?{textContent:JSON.stringify({UserConfig:{steamid:String(own),logged_in:true}})}:null,
  }; }},
  fetch: async u => {
    if (String(u) === origin+'/wishlist/') {
      calls++;
      return { ok:true,url:String(u),text:async()=>'<html></html>' };
    }
    return ctx.fetch(u);
  }};
vm.runInNewContext(read('webkit.js'), isolated);
for(let i=0;i<15&&!badge;i++) await new Promise(r=>setTimeout(r,50));
assert.equal(calls,3);
assert.equal(badge?.textContent,'In Steam Family Library');
console.log('PASS: isolated WebKit without Steam globals reads same-origin bootstrap and renders badge.');
