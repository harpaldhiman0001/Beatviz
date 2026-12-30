/* Full cloud project persistence. The editor's existing .beatviz format is
 * reused for timeline state; large media stays in private Storage objects. */
'use strict';
const cloudBucket = 'beatviz-media';
const cloudTable = 'bv_projects';
const cloudState = { id:null, name:null, revision:null, signature:null, busy:false, conflict:false };
let pendingLegacyCloudProject = null;
let mediaLocations = new WeakMap();
const fileIdentities = new WeakMap();
const cloudClient = BeatViz.client;
function cloudStatus(message) {
  const el=document.getElementById('cloudStatus');
  if(el)el.textContent=message;
}
function cloudBusy(on, message='') {
  cloudState.busy=on;
  document.querySelectorAll('[data-cloud-action]').forEach(b=>b.disabled=on);
  if(message)cloudStatus(message);
}
function detachCloudProject() {
  Object.assign(cloudState,{id:null,name:null,revision:null,signature:null,conflict:false});
  mediaLocations=new WeakMap();
  cloudStatus('Save to cloud to keep editing anywhere.');
}
function cancelLegacyCloudRestore() {
  if(!pendingLegacyCloudProject)return;
  pendingLegacyCloudProject=null;
  cloudStatus(cloudState.id?'Editing '+cloudState.name:'Save to cloud to keep editing anywhere.');
}
function completeLegacyCloudRestore() {
  if(!pendingLegacyCloudProject)return;
  Object.assign(cloudState,pendingLegacyCloudProject,{signature:null,conflict:false});
  pendingLegacyCloudProject=null;
  cloudStatus('Media restored · save to cloud to keep all originals.');
}
function fileId(file) {
  if(!fileIdentities.has(file))fileIdentities.set(file,crypto.randomUUID());
  return fileIdentities.get(file);
}
function cloudSnapshot() {
  const payload=bvProjectBaseState();
  delete payload.savedAt;
  payload.formatVersion=3;
  const entries=[];
  function media(list,field,extra) {
    payload[field]=list.map((layer,index)=>{
      if(!layer.file)throw new Error('The original file for '+(layer.name||'a media layer')+' is missing. Reattach it before saving.');
      const descriptor={name:layer.file.name,type:layer.file.type,size:layer.file.size,...extra(layer)};
      entries.push({file:layer.file,descriptor,field,index});
      return descriptor;
    });
  }
  const rect=x=>({px:x.px,py:x.py,pw:x.pw,ph:x.ph,opacity:x.opacity??1,hidden:!!x.hidden});
  media(audioTracks,'audioTracks',x=>({volume:x.volume??1,muted:!!x.muted}));
  media(videoLayers,'videos',x=>({...rect(x),audioEnabled:!!x.audioEnabled}));
  media(chars,'images',x=>({...rect(x),userPlaced:!!x.userPlaced}));
  const signature=JSON.stringify(payload)+entries.map(x=>fileId(x.file)).join('|');
  return {payload,entries,signature};
}
function mediaEntries(data) {
  return [...(data.audioTracks||[]),...(data.videos||[]),...(data.images||[])];
}
function checkedPath(path,uid,projectId) {
  if(typeof path!=='string'||!path.startsWith(uid+'/'+projectId+'/')||path.split('/').length!==3)throw new Error('Invalid media reference in project.');
  return path;
}
async function workBatches(items,worker) {
  for(let i=0;i<items.length;i+=3){
    const results=await Promise.allSettled(items.slice(i,i+3).map(worker));
    const failed=results.find(result=>result.status==='rejected');
    if(failed)throw failed.reason;
  }
}
async function removeCloudPaths(paths) {
  if(!paths.length)return;
  for(let i=0;i<paths.length;i+=100){
    const {error}=await cloudClient.storage.from(cloudBucket).remove(paths.slice(i,i+100));
    if(error)throw error;
  }
}
async function saveProjectToCloud({automatic=false,saveAs=false}={}) {
  if(cloudState.busy||pendingLegacyCloudProject||automatic&&(!cloudState.id||cloudState.conflict||isPlaying||isRecording||document.hidden))return;
  if(!user.id){toast('Please sign in before saving.');return;}
  let snapshot;
  try{snapshot=cloudSnapshot();}catch(error){if(!automatic)toast(error.message);return;}
  if(automatic&&snapshot.signature===cloudState.signature)return;
  const existing=!saveAs&&!!cloudState.id;
  let name=existing?cloudState.name:prompt('Project name:',cloudState.name?cloudState.name+' copy':'Untitled project');
  if(name===null)return;
  name=name.trim();
  if(!name||name.length>120){toast('Use a project name between 1 and 120 characters.');return;}
  const id=existing?cloudState.id:crypto.randomUUID();
  const revision=cloudState.revision;
  const uploaded=[];
  let writeAttempted=false;
  const toRemember=[];
  cloudBusy(true,automatic?'Autosaving…':'Saving '+name+'…');
  try {
    await workBatches(snapshot.entries,async entry=>{
      const cached=mediaLocations.get(entry.file);
      if(cached?.projectId===id){entry.descriptor.path=cached.path;return;}
      const path=user.id+'/'+id+'/'+crypto.randomUUID()+'-'+bvProjectSafeName(entry.file.name).slice(0,100);
      const {error}=await cloudClient.storage.from(cloudBucket).upload(path,entry.file,{contentType:entry.file.type||'application/octet-stream',upsert:false});
      if(error)throw new Error('Could not upload '+entry.file.name+': '+error.message);
      uploaded.push(path);entry.descriptor.path=path;toRemember.push({file:entry.file,path});
    });
    const row={name,aspect_ratio:snapshot.payload.settings.aspectRatio,export_quality:snapshot.payload.settings.exportQuality,project_data:snapshot.payload};
    let query=existing?cloudClient.from(cloudTable).update(row).eq('id',id).eq('revision',revision):cloudClient.from(cloudTable).insert({...row,id,user_id:user.id});
    writeAttempted=true;
    const {data,error}=await query.select('id,name,revision,updated_at').maybeSingle();
    if(error)throw error;
    if(!data){cloudState.conflict=true;throw new Error('This project changed on another device. Open the latest version, or select Save as copy to preserve your edits.');}
    toRemember.forEach(x=>mediaLocations.set(x.file,{projectId:id,path:x.path}));
    Object.assign(cloudState,{id:data.id,name:data.name,revision:data.revision,signature:snapshot.signature,conflict:false});
    cloudStatus('Saved · '+new Date(data.updated_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}));
    if(!automatic)toast('Saved to My Projects with all original media.');
  }catch(error){
    if(!writeAttempted||cloudState.conflict){try{await removeCloudPaths(uploaded);}catch{}}
    // A database response may be lost after committing. Keep uploaded objects
    // on an uncertain failure rather than deleting a potentially saved file.
    cloudStatus(cloudState.conflict?'Conflict: Save as copy or reopen.':'Save failed · changes are still in this editor');
    if(!automatic||cloudState.conflict)toast(error.message||'Cloud save failed.');
  }finally{cloudBusy(false);}
}
function cloudButton(label,css,click) {
  const b=document.createElement('button');b.type='button';b.className=css;b.textContent=label;b.dataset.cloudAction='1';b.disabled=cloudState.busy;
  b.addEventListener('click',click);return b;
}
function cloudListMessage(text) {
  const el=document.createElement('div');el.className='cloud-empty';el.textContent=text;
  document.getElementById('cloudProjectsList').replaceChildren(el);
}
let cloudListOffset=0;
async function openCloudProjects(offset=0) {
  if(cloudState.busy||!user.id)return;
  cloudListOffset=offset;
  document.getElementById('cloudProjectsModal').classList.add('show');cloudListMessage('Loading projects…');
  const {data,error}=await cloudClient.from(cloudTable).select('id,name,aspect_ratio,export_quality,updated_at,revision').eq('user_id',user.id).order('updated_at',{ascending:false}).order('id').range(offset,offset+24);
  if(error){cloudListMessage('Could not load projects. '+error.message);return;}
  const list=document.getElementById('cloudProjectsList');list.replaceChildren();
  if(!data.length){cloudListMessage('No cloud projects yet. Select Save to cloud to create one.');}
  for(const row of data){
    const card=document.createElement('div');card.className='cloud-project-card';
    const details=document.createElement('div');details.className='cloud-project-details';
    const title=document.createElement('div');title.className='cloud-project-name';title.textContent=row.name;
    const meta=document.createElement('div');meta.className='cloud-project-meta';meta.textContent=row.aspect_ratio+' · '+new Date(row.updated_at).toLocaleString();
    details.append(title,meta);
    const actions=document.createElement('div');actions.className='cloud-project-actions';
    actions.append(cloudButton('Open','cloud-open-btn',()=>loadCloudProject(row.id)),cloudButton('Rename','cloud-open-btn',()=>renameCloudProject(row)),cloudButton('Duplicate','cloud-open-btn',()=>duplicateCloudProject(row)),cloudButton('Delete','cloud-delete-btn',()=>deleteCloudProject(row)));
    card.append(details,actions);list.append(card);
  }
  if(offset||data.length===25){const pages=document.createElement('div');pages.className='cloud-project-actions';
    if(offset)pages.append(cloudButton('Previous','cloud-open-btn',()=>openCloudProjects(Math.max(0,offset-25))));
    if(data.length===25)pages.append(cloudButton('Next','cloud-open-btn',()=>openCloudProjects(offset+25)));
    list.append(pages);}
}
function closeCloudProjects(){if(!cloudState.busy)document.getElementById('cloudProjectsModal').classList.remove('show');}
async function readCloudProject(id) {
  const {data,error}=await cloudClient.from(cloudTable).select('id,name,revision,project_data').eq('id',id).eq('user_id',user.id).single();
  if(error)throw error;return data;
}
async function loadCloudProject(id) {
  if(cloudState.busy)return;
  if((audioTracks.length||videoLayers.length||chars.length||lyrics.length||textLayers.length)&&!confirm('Open this saved project? Unsaved changes in the current editor will be replaced.'))return;
  cloudBusy(true,'Opening cloud project…');cloudListMessage('Downloading original media…');
  try{
    const row=await readCloudProject(id),data=row.project_data;
    if(data.appName!=='BeatViz'||!Array.isArray(data.audioTracks)||!Array.isArray(data.images)||!Array.isArray(data.videos))throw new Error('This project has an unsupported format.');
    if(data.legacyReattach){
      pendingLegacyCloudProject={id:row.id,name:row.name,revision:row.revision};
      pendingProjectData=data;
      openReattachFlow(data);
      document.getElementById('cloudProjectsModal').classList.remove('show');
      cloudStatus('Reattach the original media to restore this project.');
      return;
    }
    const fetched=new Map(),files=mediaEntries(data);
    let done=0;
    await workBatches(files,async entry=>{
      const path=checkedPath(entry.path,user.id,id);
      const {data:blob,error}=await cloudClient.storage.from(cloudBucket).download(path);
      if(error)throw new Error('Unable to download '+entry.name+': '+error.message);
      const file=new File([blob],entry.name||'media',{type:entry.type||blob.type||'application/octet-stream'});
      fetched.set(path,file);cloudListMessage('Downloading original media… '+(++done)+' / '+files.length);
    });
    await restoreProjectFromMedia(data,entry=>Promise.resolve(fetched.get(entry.path)));
    for(const entry of files){const file=fetched.get(entry.path);mediaLocations.set(file,{projectId:id,path:entry.path});}
    Object.assign(cloudState,{id:row.id,name:row.name,revision:row.revision,signature:cloudSnapshot().signature,conflict:false});
    cloudStatus('Saved · '+row.name);
    document.getElementById('cloudProjectsModal').classList.remove('show');
    toast('Cloud project opened with all original media.');
  }catch(error){cloudListMessage('Could not open project. '+error.message);toast(error.message);cloudStatus('Project could not be opened.');}
  finally{cloudBusy(false);}
}
async function renameCloudProject(row) {
  const name=prompt('Rename project:',row.name)?.trim();
  if(!name||name===row.name||cloudState.busy)return;
  if(name.length>120){toast('Use a name with at most 120 characters.');return;}
  cloudBusy(true);
  try{
    const {data,error}=await cloudClient.from(cloudTable).update({name}).eq('id',row.id).eq('revision',row.revision).select('id,name,revision').maybeSingle();
    if(error||!data)throw new Error(error?.message||'Project changed. Refresh and retry.');
    if(cloudState.id===row.id){
      // Only adopt the new revision if the editor was on the same version.
      if(cloudState.revision===row.revision){cloudState.name=data.name;cloudState.revision=data.revision;}
      else cloudState.conflict=true;
    }
    toast('Project renamed.');
  }catch(error){toast(error.message);}
  finally{cloudBusy(false);openCloudProjects(cloudListOffset);}
}
async function duplicateCloudProject(row) {
  if(cloudState.busy)return;
  const name=prompt('Name of the copy:',(row.name+' copy').slice(0,120))?.trim();
  if(!name||name.length>120)return;
  cloudBusy(true);cloudListMessage('Copying project and media…');
  try {
    const source=await readCloudProject(row.id),data=source.project_data,id=crypto.randomUUID();
    if(!data.legacyReattach)await workBatches(mediaEntries(data),async entry=>{
      const from=checkedPath(entry.path,user.id,row.id),to=user.id+'/'+id+'/'+crypto.randomUUID()+'-'+bvProjectSafeName(entry.name).slice(0,100);
      const {error}=await cloudClient.storage.from(cloudBucket).copy(from,to);
      if(error)throw error;
      entry.path=to;
    });
    const {error}=await cloudClient.from(cloudTable).insert({id,user_id:user.id,name,aspect_ratio:source.project_data.settings?.aspectRatio||'16:9',export_quality:source.project_data.settings?.exportQuality||'hd',project_data:data});
    if(error)throw error;toast('Project duplicated.');
  }catch(error){toast('Could not duplicate project: '+error.message);}
  finally{cloudBusy(false);openCloudProjects();}
}
async function deleteCloudProject(row) {
  if(cloudState.busy||!confirm('Permanently delete "'+row.name+'" and its uploaded media?'))return;
  cloudBusy(true);
  try{
    const {data,error}=await cloudClient.from(cloudTable).delete().eq('id',row.id).eq('revision',row.revision).select('id').maybeSingle();
    if(error||!data)throw new Error(error?.message||'Project changed. Refresh and retry.');
    if(cloudState.id===row.id)detachCloudProject();
    // Delete only after confirmed metadata deletion. Includes previously replaced
    // media so no other project copy is affected.
    const folder=user.id+'/'+row.id;
    while(true){
      const {data:files,error:listError}=await cloudClient.storage.from(cloudBucket).list(folder,{limit:100});
      if(listError)throw listError;
      if(!files.length)break;
      await removeCloudPaths(files.map(f=>folder+'/'+f.name));
    }
    toast('Cloud project deleted.');
  }catch(error){toast('Delete could not finish: '+error.message);}
  finally{cloudBusy(false);openCloudProjects();}
}
document.getElementById('cloudProjectsModal').addEventListener('click',e=>{if(e.target===e.currentTarget)closeCloudProjects();});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeCloudProjects();});
setInterval(()=>{if(cloudState.id&&!cloudState.busy&&!cloudState.conflict&&document.visibilityState==='visible')saveProjectToCloud({automatic:true});},20000);

window.addEventListener('beforeunload',event=>{
  if(!cloudState.id)return;
  try{if(cloudState.busy||cloudSnapshot().signature!==cloudState.signature){event.preventDefault();event.returnValue='';}}catch{}
});
