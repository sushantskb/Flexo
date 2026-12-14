const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const ex = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/audienceAnalytics.ts','utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports: ex, Date, Map, Set, Number, Math });
const now = new Date('2026-12-14T00:00:00Z');
const at = days => new Date(now.getTime() - days*86400000);
const movie = { id:'m',title:'Film',type:'movie',posterUrl:null,createdAt:at(60),episodes:[] };
const show = { id:'s',title:'Show',type:'series',posterUrl:null,createdAt:at(60),episodes:[{id:'e1',publishedAt:at(60)},{id:'e2',publishedAt:at(60)}] };
const row = (extra={}) => ({ profileId:'p',userId:null,contentType:'movie',movieId:'m',episodeId:null,seriesId:null,watchedSeconds:600,maxPercentage:20,completedAt:null,lastPlaybackAt:at(10),duration:3600,...extra });
const get = (titles,rows,policy) => ex.buildAudienceAnalytics(titles,rows,policy,now);
test('movie crosses exact inactivity boundary, no premature dropped label',()=>{
 assert.equal(get([movie],[row({lastPlaybackAt:at(6.99)})]).summary.dropped,0);
 assert.equal(get([movie],[row({lastPlaybackAt:at(7)})]).summary.dropped,1);
});
test('resuming clears dropped; completion stays excluded on a later rewatch',()=>{
 assert.equal(get([movie],[row()]).summary.dropped,1);
 assert.equal(get([movie],[row({lastPlaybackAt:at(0)})]).summary.active,1);
 assert.equal(get([movie],[row({maxPercentage:10,completedAt:at(20)})]).summary.completed,1);
});
test('a completed episode does not mean the entire series is completed',()=>{
 const r=row({movieId:null,episodeId:'e1',seriesId:'s',maxPercentage:100,lastPlaybackAt:at(20)});
 assert.equal(get([show],[r]).summary.dropped,1);
 assert.equal(get([show],[r,row({...r,episodeId:'e2'})]).summary.completed,1);
});
test('series uses the most recent actual playback across all episodes',()=>{
 const base={movieId:null,seriesId:'s',contentType:'episode'};
 const r=get([show],[row({...base,episodeId:'e1',lastPlaybackAt:at(30)}),row({...base,episodeId:'e2',lastPlaybackAt:at(1)})]);
 assert.equal(r.summary.views,1);assert.equal(r.summary.active,1);assert.equal(r.summary.dropped,0);
});
test('new episodes get a grace period; metadata changes are not used for grace',()=>{
 const r=row({movieId:null,episodeId:'e1',seriesId:'s',maxPercentage:100,lastPlaybackAt:at(40)});
 const fresh={...show,episodes:[show.episodes[0],{id:'e2',publishedAt:at(1)}]};
 assert.equal(get([fresh],[r]).summary.active,1);
 assert.equal(get([show],[r]).summary.dropped,1);
});
test('accidental starts excluded from views and drop rate, actual time still counted',()=>{
 const a=get([movie],[row({watchedSeconds:10})]);
 assert.equal(a.summary.views,0);assert.equal(a.summary.dropped,0);assert.equal(a.summary.watchHours,10/3600);
});
test('short films qualify after half the runtime',()=>{
 assert.equal(get([movie],[row({watchedSeconds:35,duration:60})]).summary.views,1);
});
test('unique audience, title starts, hours and configurable windows have distinct semantics',()=>{
 const rows=[row(),row({movieId:null,episodeId:'e1',seriesId:'s'})];
 const r=get([movie,show],rows,{movieDays:14,seriesDays:7});
 assert.equal(r.summary.viewers,1);assert.equal(r.summary.views,2);assert.equal(r.summary.watchHours,1/3);assert.equal(r.summary.dropped,1);
});
test('durable history supersedes legacy resume data without double-counting',()=>{
 const durable=row({watchedSeconds:610});
 const merged=ex.mergeAudienceRecords([durable],[row(),row({watchedSeconds:590})]);
 assert.equal(merged.length,1);assert.equal(merged[0].watchedSeconds,610);
});
test('invalid/deleted assets and zero-time samples do not pollute analytics',()=>{
 const r=get([movie],[row({movieId:'deleted'}),row({watchedSeconds:0}),row({profileId:null,userId:null})]);
 assert.equal(r.summary.views,0);assert.equal(r.summary.watchHours,0);
});
test('profile and account IDs do not collide',()=>{
 const r=get([movie],[row(),row({profileId:null,userId:'p'})]);assert.equal(r.summary.viewers,2);
});
