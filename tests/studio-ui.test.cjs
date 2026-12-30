const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const T=require('../release-tools.js');
test('studio UI creates and reopens a release, saves brand, checklist, copy, and downloads correctly sized artwork',async()=>{
 const ids=new Map(),views=[],nav=[],saves=[],downloads=[],blobs=new Map();let serial=0;
 class Element {
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.value='';this.dataset={};this.style={};this.children=[];this.events={};this.textContent='';this.hidden=false;this.className='';this.disabled=false;this.classList={add(){},remove(){},toggle(){}};}
  append(...items){this.children.push(...items)}replaceChildren(...items){this.children=items}addEventListener(n,cb){this.events[n]=cb}setAttribute(n,v){this[n]=v}removeAttribute(n){delete this[n]}focus(){}remove(){}select(){}click(){if(this.download)downloads.push({name:this.download,blob:blobs.get(this.href)});return this.events.click?.({target:this,preventDefault(){}});}
  async input(v){this.value=v;await this.events.input?.({target:this});}
 }
 const html=fs.readFileSync(path.join(__dirname,'../studio.html'),'utf8');
 for(const m of html.matchAll(/\bid="([^"]+)"/g))ids.set(m[1],new Element());
 for(const m of html.matchAll(/\bdata-page="([^"]+)"/g)){const e=new Element('section');e.dataset.page=m[1];views.push(e);}
 for(const m of html.matchAll(/\bdata-view="([^"]+)"/g)){const e=new Element('button');e.dataset.view=m[1];nav.push(e);}
 for(let i=0;i<3;i++)saves.push(new Element('button'));
 const canvas=ids.get('posterCanvas');let nativeCanvas=null;
 try{const {createCanvas}=require('@napi-rs/canvas');nativeCanvas=createCanvas(1280,720);}catch{}
 if(nativeCanvas){
  Object.defineProperties(canvas,{width:{get:()=>nativeCanvas.width,set:v=>{nativeCanvas.width=v}},height:{get:()=>nativeCanvas.height,set:v=>{nativeCanvas.height=v}}});
  canvas.getContext=()=>nativeCanvas.getContext('2d');canvas.toBlob=cb=>cb(new Blob([nativeCanvas.toBuffer('image/png')],{type:'image/png'}));
 }else{
  canvas.width=1280;canvas.height=720;const gradient={addColorStop(){}};canvas.getContext=()=>({measureText:s=>({width:s.length*42}),createRadialGradient:()=>gradient,createLinearGradient:()=>gradient,fillRect(){},strokeRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){},arc(){},fillText(){}});canvas.toBlob=cb=>cb(new Blob(['mock-png'],{type:'image/png'}));
 }
 const document={body:new Element('body'),getElementById(id){assert.ok(ids.has(id),'Unknown DOM id '+id);return ids.get(id);},querySelectorAll(s){if(s==='[data-view]'||s==='.nav-item[data-view]')return nav;if(s==='[data-page]')return views;if(s==='[data-save]')return saves;if(s.startsWith('#shell '))return [...ids.values(),...nav,...saves];return [];},querySelector(s){return views.find(v=>s.includes('"'+v.dataset.page+'"'));},createElement:t=>new Element(t),addEventListener(){}};
 const tables={bv_release_kits:new Map(),bv_brand_kits:new Map(),bv_projects:new Map([['p',{id:'p',name:'Example video',aspect_ratio:'16:9',updated_at:new Date().toISOString()}]])};
 class Q {
  constructor(table){this.table=table;this.filters={};this.action='read';}
  select(){return this}order(){return this}limit(){return this}eq(k,v){this.filters[k]=v;return this}
  insert(payload){this.payload=payload;this.action='insert';return this}update(payload){this.payload=payload;this.action='update';return this}delete(){this.action='delete';return this}
  single(){this.singleRow=true;return this}maybeSingle(){return this.single()}
  then(resolve){const map=tables[this.table];let rows=[...map.values()].filter(r=>Object.entries(this.filters).every(([k,v])=>r[k]===v));if(this.action==='insert'){const r={...structuredClone(this.payload),revision:1,updated_at:new Date().toISOString()};map.set(r.id||r.user_id,r);rows=[r];}
   if(this.action==='update')rows=rows.map(r=>{const newRow={...r,...structuredClone(this.payload),revision:r.revision+1,updated_at:new Date().toISOString()};map.set(r.id||r.user_id,newRow);return newRow});if(this.action==='delete')rows.forEach(r=>map.delete(r.id||r.user_id));resolve({data:structuredClone(this.singleRow?rows[0]||null:rows),error:null});}
 }
 const fakeClient={from:table=>new Q(table),auth:{onAuthStateChange(){},signOut:async()=>({error:null})},storage:{from:()=>({list:async()=>({data:[]}),remove:async()=>({error:null})})}};
 const window={BVRelease:T,scrollTo(){},addEventListener(){}};
 const context=vm.createContext({window,document,BVRelease:T,BeatViz:{currentUser:async()=>({id:'u',email_confirmed_at:'now',user_metadata:{name:'Creator'}}),client:fakeClient,clearLegacySession(){},status:async()=>({isActive:true,expiresAt:'2027-01-01'})},history:{replaceState(){}},location:{hash:'',replace(){}},crypto:globalThis.crypto,confirm:()=>true,Blob,URL:{createObjectURL(b){const u='blob:'+serial++;blobs.set(u,b);return u},revokeObjectURL(){}},navigator:{clipboard:{writeText:async()=>{}}},setTimeout:()=>0,clearTimeout(){},console});
 window.BeatViz=context.BeatViz;
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../studio.js'),'utf8'),context);
 await new Promise(r=>setImmediate(r));
 const $=id=>ids.get(id);
 assert.equal($('accountPlan').textContent,'Creator active', $('gateMessage').textContent);
 assert.equal($('templateGrid').children.length,8);
 await $('newRelease').click();
 await $('song').input('Sample release');await $('artist').input('Example Artist');await $('language').input('Punjabi');
 assert.equal($('saveState').textContent,'Unsaved changes');
 const task=$('tasks').children[0].children[0];task.checked=true;await task.events.change();
 assert.equal($('checkCount').textContent,'1 / 10');
 await $('generateMarketing').click();
 const titleBox=$('copyGrid').children[0].children[1];assert.match(titleBox.value,/Sample release/);assert.match($('copyGrid').children[3].children[1].value,/ਗੀਤ/);
 await titleBox.input('Edited title');
 await $('downloadMarketing').click();assert.equal(downloads.at(-1).name,'Sample-release-release-kit.txt');
 assert.match(await downloads.at(-1).blob.text(),/Edited title/);
 await $('posterFormat').input('story');await $('posterTitle').input('Sample release');
 await $('downloadPoster').click();assert.equal(downloads.at(-1).name,'Sample-release-story.png');assert.equal(canvas.width,1080);assert.equal(canvas.height,1920);
 if(nativeCanvas){const png=Buffer.from(await downloads.at(-1).blob.arrayBuffer());assert.equal(png.subarray(1,4).toString(),'PNG');assert.equal(png.readUInt32BE(16),1080);assert.equal(png.readUInt32BE(20),1920);}
 await saves[0].click();assert.equal(tables.bv_release_kits.size,1);assert.equal($('saveState').textContent,'Saved to cloud');
 assert.deepEqual([...tables.bv_release_kits.values()][0].kit_data.checks,['audio']);
 await $('brandArtist').input('My saved artist');await $('saveBrand').click();assert.equal([...tables.bv_brand_kits.values()][0].brand_data.artist,'My saved artist');
 await $('newRelease').click();assert.equal($('artist').value,'My saved artist');
 await $('allKits').children[0].click();assert.equal($('song').value,'Sample release');assert.equal($('checkCount').textContent,'1 / 10');
 await $('deleteRelease').click();assert.equal(tables.bv_release_kits.size,0);
});
