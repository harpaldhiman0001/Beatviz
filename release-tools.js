/* BeatViz Release Studio: local, deterministic tools. No third-party AI or posting service. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.BVRelease=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const FORMATS=Object.freeze({
  youtube:{label:'YouTube thumbnail',width:1280,height:720},
  square:{label:'Square cover',width:1080,height:1080},
  story:{label:'Story / Reel cover',width:1080,height:1920},
  poster:{label:'Portrait poster',width:1080,height:1350}
});
const THEMES=Object.freeze({
  midnight:{label:'Midnight cinema',background:'#10121f',accent:'#a78bfa',ink:'#ffffff',font:'Georgia',placement:'bottom'},
  gold:{label:'Golden hour',background:'#2d1913',accent:'#ffb86b',ink:'#fff3df',font:'Georgia',placement:'bottom'},
  noir:{label:'Black & white',background:'#171717',accent:'#d4d4d8',ink:'#ffffff',font:'Arial',placement:'center'},
  neon:{label:'Neon pulse',background:'#0d112b',accent:'#ff55bf',ink:'#ffffff',font:'Arial',placement:'left'},
  editorial:{label:'Editorial',background:'#192927',accent:'#9ee8d4',ink:'#ffffff',font:'Georgia',placement:'left'},
  clean:{label:'Clean type',background:'#26233b',accent:'#c8b9ff',ink:'#ffffff',font:'Arial',placement:'center'}
});
const PRESETS=Object.freeze({
  'sad-cinema':{name:'Sad cinema',style:'ocean',dance:'sway',lyricStyle:'subtitle',color:'#f5e1c9',ratio:'16:9'},
  'punjabi-stage':{name:'Punjabi stage',style:'stage',dance:'groove',lyricStyle:'karaoke',color:'#fbbf24',ratio:'16:9'},
  'night-drive':{name:'Night drive',style:'neon',dance:'sway',lyricStyle:'neon',color:'#f472b6',ratio:'16:9'},
  'romantic':{name:'Romantic lyrics',style:'forest',dance:'sway',lyricStyle:'subtitle',color:'#fbcfe8',ratio:'16:9'},
  'hiphop':{name:'Hip-hop visualizer',style:'retro',dance:'bob',lyricStyle:'neon',color:'#86efac',ratio:'16:9'},
  'reel-pulse':{name:'Reel pulse',style:'neon',dance:'jump',lyricStyle:'karaoke',color:'#fbbf24',ratio:'9:16'},
  'lofi':{name:'Lo-fi session',style:'space',dance:'sway',lyricStyle:'subtitle',color:'#bae6fd',ratio:'1:1'},
  'minimal':{name:'Minimal lyrics',style:'none',dance:'none',lyricStyle:'subtitle',color:'#ffffff',ratio:'16:9'}
});
const TASKS=Object.freeze([
  ['audio','Prepare the final audio'],['lyrics','Review lyrics and credits'],['cover','Export cover art / thumbnail'],
  ['video','Create full lyric video'],['visualizer','Create music visualizer'],['reels','Prepare short promotional clips'],
  ['captions','Prepare titles, captions and hashtags'],['schedule','Choose the release date and platform'],
  ['publish','Publish and share the release'],['review','Review performance and respond to listeners']
]);
const clean=(v,n=160)=>String(v??'').trim().slice(0,n);
const color=(v,fallback)=>/^#[0-9a-f]{6}$/i.test(v||'')?v:fallback;
const safeLink=v=>{try{const u=new URL(clean(v,1200));if(u.protocol==='https:'||u.protocol==='http:')return u.href;}catch{}return '';};
const safeName=v=>clean(v,100).normalize('NFKC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/\s+/g,'-').replace(/^\.+|\.+$/g,'')||'beatviz';
const pick=(o,k,f)=>Object.hasOwn(o,k)?k:f;
function normalizeRelease(value={}){
  const theme=pick(THEMES,value.theme,'midnight'),t=THEMES[theme];
  return {song:clean(value.song,120),artist:clean(value.artist,120),language:['English','Hindi','Punjabi','Other'].includes(value.language)?value.language:'English',
    mood:['Sad','Romantic','Energetic','Chill','Devotional','Other'].includes(value.mood)?value.mood:'Sad',
    stage:value.stage==='released'?'released':'upcoming',date:/^\d{4}-\d{2}-\d{2}$/.test(value.date||'')?value.date:'',
    link:safeLink(value.link),hook:clean(value.hook,500),credits:clean(value.credits,500),
    theme,format:pick(FORMATS,value.format,'youtube'),posterTitle:clean(value.posterTitle,120),posterSubtitle:clean(value.posterSubtitle,100),
    accent:color(value.accent,t.accent),background:color(value.background,t.background),
    position:['left','center','bottom'].includes(value.position)?value.position:t.placement,
    checks:[...new Set(Array.isArray(value.checks)?value.checks.filter(x=>TASKS.some(t=>t[0]===x)):[])],
    notes:clean(value.notes,2000), marketing:value.marketing&&typeof value.marketing==='object'?Object.fromEntries(['title','description','hashtags','caption','story','reels','plan'].map(k=>[k,clean(value.marketing[k],4000)])):null};
}
function normalizeBrand(v={}){return{artist:clean(v.artist,120),handle:clean(v.handle,100),theme:pick(THEMES,v.theme,'midnight'),accent:color(v.accent,'#a78bfa'),background:color(v.background,'#10121f'),tagline:clean(v.tagline,100)};}
function tag(v){return clean(v,80).replace(/[^\p{L}\p{N}\p{M}_]/gu,'');}
function promoPack(input){
  const d=normalizeRelease(input),song=d.song||'Your song',artist=d.artist||'Your artist name',type=d.language==='Other'?'music':d.language+' music',mood=d.mood==='Other'?'original':d.mood.toLowerCase();
  const availability=d.stage==='released'?'Out now':d.date?'Releasing '+d.date:'Coming soon';
  const tags=[tag(song),tag(artist),tag(d.language==='Other'?'IndependentMusic':d.language+'Music'),tag(mood+'Music'),'OriginalSong','MusicVideo','IndependentArtist'].filter(Boolean);
  const hashtags=[...new Set(tags)].map(t=>'#'+t).join(' ');
  const link=d.link?'\nListen / watch: '+d.link:'';
  const body=(d.hook?d.hook+'\n\n':'')+song+' by '+artist+' — '+mood+' '+type+'. '+availability+'.'+link+(d.credits?'\n\nCredits:\n'+d.credits:'')+'\n\n'+hashtags;
  let caption=availability+'! '+song+' — '+artist+'.'+(d.hook?'\n'+d.hook:'')+'\n'+(d.stage==='released'?'Listen and share your favourite moment.':'Follow for the release.')+link+'\n\n'+hashtags;
  let story=availability+' · '+song+'\n'+artist+'\n'+(d.stage==='released'?'Watch the full song':'Stay tuned')+link;
  if(d.language==='Hindi'){caption=availability+' — '+song+' | '+artist+'\n'+(d.hook?d.hook+'\n':'')+(d.stage==='released'?'गाना सुनें और अपनी पसंदीदा लाइन बताएं।':'नए गाने के लिए जुड़े रहें।')+link+'\n\n'+hashtags;story=song+' · '+artist+'\n'+(d.stage==='released'?'पूरा गाना सुनें':'जल्द आ रहा है')+link;}
  if(d.language==='Punjabi'){caption=availability+' — '+song+' | '+artist+'\n'+(d.hook?d.hook+'\n':'')+(d.stage==='released'?'ਗੀਤ ਸੁਣੋ ਤੇ ਆਪਣੀ ਮਨਪਸੰਦ ਲਾਈਨ ਦੱਸੋ।':'ਨਵੇਂ ਗੀਤ ਲਈ ਜੁੜੇ ਰਹੋ।')+link+'\n\n'+hashtags;story=song+' · '+artist+'\n'+(d.stage==='released'?'ਪੂਰਾ ਗੀਤ ਸੁਣੋ':'ਜਲਦੀ ਆ ਰਿਹਾ ਹੈ')+link;}
  return{title:clean(song+' | '+artist+' | '+(d.language==='Other'?'Original Song':d.language+' '+(d.mood==='Other'?'Song':d.mood+' Song')),100),
    description:body,hashtags,caption,story,
    reels:['15s teaser — select a striking hook','20s lyric clip — feature your favourite line','15s visualizer — show the strongest beat','20s behind-the-song — tell the story','15s release reminder — show title, artist and link'].join('\n'),
    plan:['7 days before: prepare cover and full video','3 days before: share a teaser','1 day before: share a release reminder','Release day: publish the full track and a short clip','1–3 days after: share a lyric clip and respond to listeners','7 days after: review actual platform analytics'].join('\n')};
}
function parseTime(v){const m=String(v).match(/^(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})$/);if(!m)return NaN;const h=Number(m[1]||0),min=Number(m[2]),sec=Number(m[3]);if(sec>59||(m[1]&&min>59))return NaN;return h*3600+min*60+sec+Number(m[4].padEnd(3,'0'))/1000;}
function normalizeCues(cues,duration=Infinity){return cues.filter(c=>Number.isFinite(c.time)&&c.time>=0&&c.time<duration&&clean(c.text,2000)).map(c=>({time:c.time,endTime:Math.min(duration,Math.max(c.time+0.01,Number.isFinite(c.endTime)?c.endTime:c.time+4)),text:clean(c.text,2000)})).sort((a,b)=>a.time-b.time).slice(0,10000);}
function parseSRT(text,duration=Infinity){
  const out=[];for(const block of String(text).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').trim().split(/\n\s*\n/)){
    const lines=block.split('\n'),idx=lines.findIndex(l=>l.includes('-->'));if(idx<0)continue;
    const [a,b]=lines[idx].split('-->');const start=parseTime(a.trim()),end=parseTime(b.trim().split(/\s+/)[0]);
    if(Number.isFinite(start)&&Number.isFinite(end)&&end>start)out.push({time:start,endTime:end,text:lines.slice(idx+1).join('\n')});
  }return normalizeCues(out,duration);
}
function parseLRC(text,duration=Infinity){
 const out=[],raw=String(text).replace(/^\uFEFF/,'');const offset=Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1]||0)/1000;
 for(const line of raw.split(/\r?\n/)){
  const stamps=[...line.matchAll(/\[(\d+):(\d{2})(?:[.:](\d{1,3}))?\]/g)];if(!stamps.length)continue;
  const lyric=line.replace(/\[\d+:\d{2}(?:[.:]\d{1,3})?\]/g,'').trim();if(!lyric)continue;
  for(const m of stamps){if(Number(m[2])>59)continue;out.push({time:Math.max(0,Number(m[1])*60+Number(m[2])+Number((m[3]||'0').padEnd(3,'0'))/1000+offset),text:lyric});}
 }
 out.sort((a,b)=>a.time-b.time);let next=Infinity;for(let i=out.length-1;i>=0;i--){if(i+1<out.length&&out[i+1].time>out[i].time)next=out[i+1].time;out[i].endTime=Number.isFinite(next)?next:out[i].time+4;}return normalizeCues(out,duration);
}
function clock(n,kind){const ms=Math.max(0,Math.round(Number(n)*1000)),h=Math.floor(ms/3600000),m=Math.floor(ms/60000),s=Math.floor(ms/1000)%60,f=ms%1000,p=(v,n=2)=>String(v).padStart(n,'0');return kind==='lrc'?p(m)+':'+p(s)+'.'+p(Math.floor(f/10)):p(h)+':'+p(m%60)+':'+p(s)+','+p(f,3);}
function formatSRT(cues){return normalizeCues(cues.map(c=>({...c,time:Number(c.time),endTime:Number(c.endTime)}))).map((c,i)=>i+1+'\n'+clock(c.time,'srt')+' --> '+clock(c.endTime,'srt')+'\n'+c.text).join('\n\n')+'\n';}
function formatLRC(cues){return normalizeCues(cues.map(c=>({...c,time:Number(c.time),endTime:Number(c.endTime)}))).map(c=>'['+clock(c.time,'lrc')+']'+c.text.replace(/\s*\n\s*/g,' ')).join('\n')+'\n';}
return Object.freeze({FORMATS,THEMES,PRESETS,TASKS,normalizeRelease,normalizeBrand,promoPack,safeName,safeLink,parseSRT,parseLRC,formatSRT,formatLRC});
});
