const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');

test('cloud project saves original assets, updates without re-uploading, reopens, duplicates and deletes',async()=>{
 let uploads=0;
 const rows=new Map(),blobs=new Map();
 class Query {
  constructor(){this.filters={};this.action='select';}
  select(){return this}eq(k,v){this.filters[k]=v;return this}order(){return this}range(){return this}
  insert(row){this.action='insert';this.row=row;return this}
  update(row){this.action='update';this.row=row;return this}
  delete(){this.action='delete';return this}maybeSingle(){this.singleRow=true;return this}single(){return this.maybeSingle()}
  then(resolve){
   let matches=[...rows.values()].filter(r=>Object.keys(this.filters).every(k=>r[k]===this.filters[k]));
   if(this.action==='insert'){const row={...structuredClone(this.row),revision:1,updated_at:new Date().toISOString()};rows.set(row.id,row);matches=[row]}
   if(this.action==='update')matches=matches.map(r=>{const next={...r,...structuredClone(this.row),revision:r.revision+1,updated_at:new Date().toISOString()};rows.set(r.id,next);return next});
   if(this.action==='delete')matches.forEach(r=>rows.delete(r.id));
   resolve({data:structuredClone(this.singleRow?matches[0]||null:matches),error:null});
  }
 }
 const elements=new Map();
 const generic=()=>({classList:{add(){},remove(){}},dataset:{},append(){},replaceChildren(){},addEventListener(){},textContent:''});
 const document={hidden:false,visibilityState:'visible',createElement:generic,querySelectorAll:()=>[],addEventListener(){},getElementById(id){if(!elements.has(id))elements.set(id,generic());return elements.get(id)}};
 const client={from:()=>new Query(),storage:{from:()=>({
  upload:async(p,f)=>{uploads++;blobs.set(p,f);return{error:null}},download:async p=>({data:blobs.get(p),error:blobs.has(p)?null:{message:'Missing'}}),
  copy:async(a,b)=>{blobs.set(b,blobs.get(a));return{error:null}},remove:async paths=>{paths.forEach(p=>blobs.delete(p));return{error:null}},
  list:async p=>({data:[...blobs.keys()].filter(k=>k.startsWith(p+'/')).map(k=>({name:k.split('/').at(-1)})),error:null})
 })}};
 const context=vm.createContext({BeatViz:{client},document,window:{addEventListener(){}},crypto:globalThis.crypto,File,Blob,console,user:{id:'test-user'},isPlaying:false,isRecording:false,
  pendingProjectData:null,openReattachFlow:data=>{context.reattachment=data;},setInterval:()=>0,prompt:()=>'Studio project',confirm:()=>true,toast:()=>{},
  lyrics:[],textLayers:[],videoLayers:[],audioTracks:[],chars:[{file:new File(['image bytes'],'frame.png',{type:'image/png'})}],
  bvProjectSafeName:s=>s.replace(/[^a-zA-Z0-9._-]/g,'_')});
 context.bvProjectBaseState=()=>({formatVersion:2,appName:'BeatViz',settings:{aspectRatio:'16:9',exportQuality:'hd'},lyrics:structuredClone(context.lyrics),audioTracks:[],videos:[],images:[]});
 context.restoreProjectFromMedia=async(data,getFile)=>{
  vm.runInContext('detachCloudProject()',context);
  context.lyrics=data.lyrics;context.chars=[];
  for(const entry of data.images)context.chars.push({file:await getFile(entry)});
 };
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../beatviz-projects.js'),'utf8'),context);
 const exec=code=>vm.runInContext(code,context);
 await exec('saveProjectToCloud()');
 assert.equal(rows.size,1);assert.equal(uploads,1);
 const first=[...rows.values()][0];
 assert.match(first.project_data.images[0].path,/^test-user\//);
 context.lyrics.push({text:'Test lyric',time:0,endTime:2});
 await exec('saveProjectToCloud()');
 assert.equal(uploads,1);assert.equal([...rows.values()][0].revision,2);
 await exec('loadCloudProject(cloudState.id)');
 assert.equal(context.chars.length,1);assert.equal(context.lyrics[0].text,'Test lyric');
 assert.equal(await context.chars[0].file.text(),'image bytes');
 context.source=[...rows.values()][0];
 await exec('duplicateCloudProject(source)');
 assert.equal(rows.size,2);assert.equal(blobs.size,2);
 context.copy=[...rows.values()][1];
 await exec('deleteCloudProject(copy)');
 assert.equal(rows.size,1);assert.equal(blobs.size,1);
 // A stale tab cannot overwrite a newer row revision.
 rows.get(first.id).revision=99;
 await exec('saveProjectToCloud()');
 assert.equal(exec('cloudState.conflict'),true);
 assert.equal(rows.get(first.id).revision,99);
 // Legacy project metadata must open the reattachment dialog without downloading missing objects.
 const legacy={id:'legacy-id',user_id:'test-user',name:'Legacy project',revision:1,project_data:{appName:'BeatViz',formatVersion:1,legacyReattach:true,settings:{aspectRatio:'16:9',exportQuality:'hd'},audioTracks:[],videos:[],images:[{fingerprint:{name:'original.png',size:11}}],lyrics:[]}};
 rows.set(legacy.id,legacy);
 await exec('loadCloudProject("legacy-id")');
 assert.equal(context.reattachment.legacyReattach,true);
 assert.equal(exec('pendingLegacyCloudProject.id'),'legacy-id');
 await exec('saveProjectToCloud({automatic:true})');
 assert.equal(rows.get(legacy.id).revision,1);
 exec('cancelLegacyCloudRestore()');
 assert.equal(exec('pendingLegacyCloudProject'),null);
 context.legacy=legacy;
 await exec('duplicateCloudProject(legacy)');
 assert.equal(rows.size,3);
 assert.equal(blobs.size,1);
 await exec('loadCloudProject("legacy-id")');
 // Simulate successful reattachment by the editor, then upgrade the original record.
 exec('detachCloudProject()');
 context.chars=[{file:new File(['image bytes'],'original.png',{type:'image/png'})}];
 exec('completeLegacyCloudRestore()');
 assert.equal(exec('cloudState.id'),'legacy-id');
 await exec('saveProjectToCloud()');
 assert.equal(rows.get(legacy.id).revision,2);
 assert.equal(rows.get(legacy.id).project_data.formatVersion,3);
 assert.equal(rows.get(legacy.id).project_data.legacyReattach,undefined);
 assert.match(rows.get(legacy.id).project_data.images[0].path,/^test-user\/legacy-id\//);
});
