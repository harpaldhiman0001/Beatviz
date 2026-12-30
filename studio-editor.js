/* Release Studio editor integration. Loaded after the existing editor and cloud module. */
'use strict';
function leaveForStudio(){
  if(typeof cloudState!=='undefined'&&cloudState.busy){toast('Wait for the current cloud operation to finish.');return false;}
  if(typeof cloudState!=='undefined'&&!cloudState.id&&(audioTracks.length||videoLayers.length||chars.length||lyrics.length||textLayers.length)&&!confirm('Return to Studio? Save your open project first if you want to keep your edits.'))return false;
  return true;
}
async function applyStudioLaunch(){
  const params=new URLSearchParams(location.search);
  if(params.get('upgrade')==='1'){showPaywall();return;}
  const id=params.get('cloudProject');
  if(id&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)){
    document.getElementById('cloudProjectsModal').classList.add('show');
    await loadCloudProject(id);return;
  }
  const key=params.get('preset'),presets=window.BVRelease?.PRESETS;
  if(!presets||!Object.hasOwn(presets,key))return;
  const p=presets[key],option=(field,v)=>Array.from(document.querySelectorAll('['+field+']')).find(x=>x.getAttribute(field)===v);
  pickStyle(p.style,option('data-style',p.style));pickDance(p.dance,option('data-dm',p.dance));pickLS(p.lyricStyle,option('data-ls',p.lyricStyle));
  document.getElementById('lyricColor').value=p.color;
  if(p.ratio!=='16:9'&&!sub.isActive){toast(p.name+' loaded. Vertical or square format unlocks with Creator.');}
  else setAspectRatio(p.ratio,option('data-ar',p.ratio));
  drawIdle();toast(p.name+' preset loaded. Upload your audio and media.');
}
async function importTimedLyrics(event){
 const file=event.target.files?.[0];if(!file)return;
 try{
  if(isPlaying||isRecording||pvPlaying){toast('Pause playback before importing lyrics.');return;}
  if(file.size>2000000)throw new Error('Choose a timed lyric file under 2 MB.');
  if(!audioDuration){toast('Upload your song before importing timed lyrics.');return;}
  const text=await file.text();
  const cues=file.name.toLowerCase().endsWith('.lrc')?BVRelease.parseLRC(text,audioDuration):file.name.toLowerCase().endsWith('.srt')?BVRelease.parseSRT(text,audioDuration):[];
  if(!cues.length)throw new Error('No valid timestamped lines found within this audio. Use LRC or SRT.');
  if(lyrics.length&&!confirm('Replace your current '+lyrics.length+' lyric lines with '+cues.length+' imported lines? Export your current lyrics first if needed.'))return;
  lyrics=cues.map(c=>({...c,hidden:false,ds:{beatCount:0,jumpAmt:0,spinAng:0,spinDir:1,phase:Math.random()*Math.PI*2}}));
  selectedLyricIdx=-1;renderLyrics();TL.draw(pvOffset);drawIdle();toast('Imported '+lyrics.length+' timed lines. Review the sync against your song.');
 }catch(error){toast(error.message||'Could not import timed lyrics.');}
 finally{event.target.value='';}
}
function exportTimedLyrics(kind){
 const lines=lyrics.filter(l=>!l.hidden&&!l.isPlaceholder&&String(l.text||'').trim());
 if(!lines.length){toast('Add visible lyric lines before exporting.');return;}
 const data=kind==='lrc'?BVRelease.formatLRC(lines):BVRelease.formatSRT(lines);
 const blob=new Blob([data],{type:'text/plain;charset=utf-8'});
 bvProjectDownload(blob,'beatviz-lyrics.'+kind);toast(kind.toUpperCase()+' download started.');
}
