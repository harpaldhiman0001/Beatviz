const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../release-tools.js');
test('LRC timestamps, repeated lines, offsets and Punjabi text survive import/export',()=>{
 const cues=T.parseLRC('[ar:Artist]\n[offset:100]\n[00:01.20][00:07.50]ਪਿਆਰ\n[00:03.00]दिल\n[00:99.01]invalid',8);
 assert.deepEqual(cues.map(x=>x.text),['ਪਿਆਰ','दिल','ਪਿਆਰ']);
 assert.deepEqual(cues.map(x=>Number(x.time.toFixed(2))),[1.3,3.1,7.6]);
 assert.equal(cues.at(-1).endTime,8);
 const lrc=T.formatLRC(cues);assert.match(lrc,/ਪਿਆਰ/);
 assert.deepEqual(T.parseLRC(lrc,8).map(x=>x.text),cues.map(x=>x.text));
});
test('SRT reads multi-line captions, duration bounds and handles invalid files',()=>{
 const cues=T.parseSRT('1\r\n00:00:01,500 --> 00:00:03,000\r\nHello\r\nworld\r\n\r\n2\r\n00:00:04,000 --> 00:00:06,000\r\nਦਿਲ\r\n\r\n3\r\n00:00:08,000 --> 00:00:07,000\r\nBad',5);
 assert.deepEqual(cues,[{time:1.5,endTime:3,text:'Hello\nworld'},{time:4,endTime:5,text:'ਦਿਲ'}]);
 assert.deepEqual(T.parseSRT(T.formatSRT(cues),5),cues);
 assert.deepEqual(T.parseSRT('nonsense'),[]);
});
test('promo drafts use only user-entered credits and link, localized captions and Unicode tags',()=>{
 const input={song:'ਮੇਰਾ ਗੀਤ',artist:'Test Artist',language:'Punjabi',mood:'Sad',stage:'released',link:'https://example.com/song',credits:'Lyrics: Harpal'};
 const p=T.promoPack(input);
 assert.match(p.description,/Lyrics: Harpal/);
 assert.match(p.description,/https:\/\/example.com\/song/);
 assert.match(p.caption,/ਗੀਤ ਸੁਣੋ/);
 assert.match(p.hashtags,/#ਮੇਰਾਗੀਤ/);
 assert.equal(T.promoPack({...input,stage:'upcoming',date:'2027-01-01'}).description.includes('Out now'),false);
 assert.equal(T.promoPack({song:'x',link:'javascript:alert(1)'}).description.includes('javascript:'),false);
 assert.equal(p.reels.split('\n').length,5);
});
test('release and brand normalizers reject invalid paths, colors, templates and task IDs',()=>{
 const d=T.normalizeRelease({theme:'__proto__',accent:'evil',checks:['cover','cover','bogus'],format:'evil',link:'javascript:1',song:'x'.repeat(150)});
 assert.equal(d.theme,'midnight');assert.equal(d.accent,'#a78bfa');assert.equal(d.format,'youtube');assert.equal(d.link,'');assert.deepEqual(d.checks,['cover']);assert.equal(d.song.length,120);
 assert.equal(T.normalizeBrand({theme:'noir',accent:'bad'}).accent,'#a78bfa');
 assert.equal(T.FORMATS.youtube.width,1280);assert.equal(T.FORMATS.story.height,1920);
 assert.equal(Object.keys(T.PRESETS).length,8);
 assert.ok(!T.safeName('a/b?c').includes('/'));
});
