const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const oldId = '11111111-1111-1111-1111-111111111111';
const newId = '22222222-2222-2222-2222-222222222222';
const otherId = '33333333-3333-3333-3333-333333333333';
const source = { libraryId: '1', hostname: 'https://old.b-cdn.net', apiKey: 'old-api-key', tokenKey: 'old-token-key' };
const destination = { libraryId: '2', hostname: 'https://new.b-cdn.net', apiKey: 'new-api-key', tokenKey: 'new-token-key' };
function modules(db = {}, network = async () => { throw Error('unexpected request'); }, environment = {}) {
  const cache = {};
  const env = { BUNNY_CONFIG_ENCRYPTION_KEY: 'test-master-key', BUNNY_LIBRARY_ID: '1', BUNNY_API_KEY: source.apiKey, BUNNY_HOSTNAME: source.hostname, BUNNY_CDN_TOKEN_KEY: source.tokenKey, ...environment };
  function load(name) {
    if (cache[name]) return cache[name];
    const exports = {};
    cache[name] = exports;
    const requireModule = (id) => {
      if (id === 'crypto') return { default: crypto };
      if (id === '@/lib/prismadb') return { default: { stagedUpload: { count: async () => 0 }, ...db } };
      if (id.startsWith('@/lib/')) return load(id.slice('@/lib/'.length));
      throw Error(`Unexpected module ${id}`);
    };
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(`lib/${name}.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, require: requireModule, Buffer, URL, AbortSignal, fetch: network, process: { env }, Error, Date, Map, Set, console });
    return exports;
  }
  return { load, env };
}
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => typeof body === 'string' ? body : JSON.stringify(body), headers: new Headers({ 'content-type': typeof body === 'string' ? 'application/vnd.apple.mpegurl' : 'application/json' }) });

test('encrypted settings round-trip and reject tampering or a different key', () => {
  const config = modules().load('bunnyConfig');
  const encrypted = config.sealConfig(destination);
  assert.equal(encrypted.includes(destination.apiKey), false);
  assert.equal(encrypted.includes(destination.tokenKey), false);
  assert.deepEqual(JSON.parse(JSON.stringify(config.openConfig(encrypted))), destination);
  const pieces = encrypted.split('.');
  pieces[2] = Buffer.from('tampered').toString('base64url');
  assert.throws(() => config.openConfig(pieces.join('.')));
  assert.throws(() => modules({}, undefined, { BUNNY_CONFIG_ENCRYPTION_KEY: 'wrong-key' }).load('bunnyConfig').openConfig(encrypted));
});
test('validation rejects internal hosts, URL credentials, paths and invalid library IDs', () => {
  const config = modules().load('bunnyConfig');
  for (const hostname of ['http://old.b-cdn.net', 'localhost', '127.0.0.1', 'old.b-cdn.net.evil.com', 'https://old.b-cdn.net/path', 'https://user:password@old.b-cdn.net']) assert.throws(() => config.validateBunnyConfig({ ...destination, hostname }));
  assert.throws(() => config.validateBunnyConfig({ ...destination, libraryId: '../secret' }));
  assert.equal(config.validateBunnyConfig({ ...destination, hostname: 'new.b-cdn.net' }).hostname, destination.hostname);
});
test('database settings override environment settings for runtime signing', async () => {
  let encrypted;
  const mod = modules({ bunnyConfiguration: { findUnique: async () => encrypted ? { encryptedConfig: encrypted } : null } });
  const config = mod.load('bunnyConfig');
  assert.equal((await config.getBunnyConfig()).libraryId, '1');
  encrypted = config.sealConfig(destination);
  assert.equal((await config.getBunnyConfig()).libraryId, '2');
  assert.equal(new URL(await mod.load('generateHSL').default(newId)).hostname, 'new.b-cdn.net');
});
test('signing handles disabled authentication and rejects traversal', () => {
  const { signBunnyPath } = modules().load('bunnyConfig');
  assert.equal(signBunnyPath({ ...destination, tokenKey: '' }, newId), `${destination.hostname}/${newId}/playlist.m3u8`);
  assert.throws(() => signBunnyPath(destination, '../bad'));
  assert.throws(() => signBunnyPath(destination, newId, '../original'));
  assert.ok(signBunnyPath(destination, newId, 'captions/en.vtt').includes('/captions/en.vtt'));
});
test('source selection prefers originals and blocks silent quality downgrade', async () => {
  await assert.rejects(modules({}, async (url) => json({}, url.includes('/original') ? 404 : 200)).load('bunnyMigration').chooseSourceFile(source, oldId, false), /Original file is unavailable/);
  assert.equal((await modules({}, async () => json({})).load('bunnyMigration').chooseSourceFile(source, oldId, false)).kind, 'original');
});
test('MP4 fallback tries highest available playable quality', async () => {
  const calls = [];
  const mod = modules({}, async (url) => {
    calls.push(url);
    if (url.includes('video.bunnycdn.com')) return json({ hasMP4Fallback: true, availableResolutions: '360p,1080p,720p' });
    return json({}, url.includes('/original') || url.includes('1080p') ? 404 : 200);
  });
  assert.equal((await mod.load('bunnyMigration').chooseSourceFile(source, oldId, true)).kind, '720p MP4');
  assert.ok(calls.findIndex((url) => url.includes('1080p')) < calls.findIndex((url) => url.includes('720p')));
});
test('playback verification rejects denied and invalid playlists', async () => {
  await assert.rejects(modules({}, async () => json('', 403)).load('bunnyMigration').verifyPlayback(destination, newId), /403/);
  await assert.rejects(modules({}, async () => json('not a playlist')).load('bunnyMigration').verifyPlayback(destination, newId), /playable/);
  await modules({}, async () => json('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\nvideo.m3u8')).load('bunnyMigration').verifyPlayback(destination, newId);
});
test('mapping rewrites nested videos and artwork, preserves external assets, blocks unknown IDs', () => {
  const { rewriteBunnyValue } = modules().load('bunnyMigration');
  const mapped = rewriteBunnyValue({ videoUrl: `${source.hostname}/${oldId}/playlist.m3u8?oldToken=secret`, extras: [{ videoUrl: `${source.hostname}/${oldId}/playlist.m3u8` }], thumbnailUrl: `${source.hostname}/${oldId}/thumbnail.jpg`, external: 'https://res.cloudinary.com/image.jpg' }, source, destination, new Map([[oldId, newId]]));
  assert.equal(new URL(mapped.videoUrl).hostname, 'new.b-cdn.net');
  assert.ok(mapped.videoUrl.includes(newId));
  assert.equal(new URL(mapped.videoUrl).searchParams.has('oldToken'), false);
  assert.ok(mapped.extras[0].videoUrl.includes(newId));
  assert.ok(mapped.thumbnailUrl.includes(newId));
  assert.equal(mapped.external, 'https://res.cloudinary.com/image.jpg');
  assert.throws(() => rewriteBunnyValue(`${source.hostname}/${otherId}/playlist.m3u8`, source, destination, new Map([[oldId, newId]])), /missing from the migration/);
});
function memoryDatabase() {
  const state = { job: null, items: [], active: null, movies: [{ id: 'movie-1', videoUrl: `${source.hostname}/${oldId}/playlist.m3u8`, extras: [{ videoUrl: `${source.hostname}/${oldId}/playlist.m3u8` }] }], episodes: [{ id: 'episode-1', videoUrl: `${source.hostname}/${oldId}/playlist.m3u8` }], series: [], seasons: [], progress: [{ id: 'progress-1', thumbnailUrl: `${source.hostname}/${oldId}/thumbnail.jpg`, currentTime: 125, updatedAt: new Date('2026-01-01T00:00:00Z') }] };
  const matches = (record, where) => Object.entries(where ?? {}).every(([key, value]) => {
    if (value && typeof value === 'object' && !(value instanceof Date)) {
      if (value.in) return value.in.includes(record[key]);
      if (value.lt) return new Date(record[key]) < value.lt;
    }
    return record[key] === value;
  });
  const update = (record, data) => { Object.assign(record, { updatedAt: new Date() }, data); return structuredClone(record); };
  const db = {
    stagedUpload: { count: async () => 0, findMany: async () => [], update: async () => {} },
    bunnyConfiguration: { findUnique: async () => state.active, upsert: async ({ create, update: changed }) => state.active = state.active ? { ...state.active, ...changed } : create },
    bunnyMigration: {
      findUnique: async () => state.job && structuredClone(state.job),
      upsert: async ({ create, update: changed }) => { state.job = state.job ? { ...state.job, ...changed } : { ...create, updatedAt: new Date() }; return state.job; },
      update: async ({ data }) => update(state.job, data),
      updateMany: async ({ where, data }) => { if (!state.job || !matches(state.job, where)) return { count: 0 }; update(state.job, data); return { count: 1 }; },
    },
    bunnyMigrationItem: {
      findMany: async ({ where } = {}) => structuredClone(state.items.filter((item) => matches(item, where))),
      findFirst: async ({ where }) => structuredClone(state.items.filter((item) => matches(item, where)).sort((a, b) => new Date(a.updatedAt) - new Date(b.updatedAt))[0] ?? null),
      createMany: async ({ data }) => { state.items.push(...data.map((item) => ({ ...item, newId: null, lastError: null, sourceKind: null, updatedAt: new Date() }))); },
      update: async ({ where, data }) => update(state.items.find((item) => item.id === where.id), data),
      updateMany: async ({ where, data }) => { const found = state.items.filter((item) => matches(item, where)); found.forEach((item) => update(item, data)); return { count: found.length }; },
      count: async ({ where }) => state.items.filter((item) => matches(item, where)).length,
    },
  };
  for (const [model, collection] of [['movie', 'movies'], ['episode', 'episodes'], ['series', 'series'], ['season', 'seasons'], ['watchProgress', 'progress']]) db[model] = { findMany: async () => structuredClone(state[collection]), update: async ({ where, data }) => update(state[collection].find((item) => item.id === where.id), data) };
  db.adminDraft = { findMany: async () => [], update: async () => {} };
  db.adminUpload = { findMany: async () => [], upsert: async () => {}, delete: async () => {} };
  db.$transaction = async (callback) => { const before = structuredClone(state); try { return await callback(db); } catch (error) { Object.assign(state, before); throw error; } };
  return { db, state };
}
function provider({ failPlayback = false, acknowledgeOnly = false } = {}) {
  let imports = 0;
  let marker = "";
  const network = async (url, init = {}) => {
    const parsed = new URL(url);
    if (parsed.hostname.endsWith('.b-cdn.net')) return init.method === 'HEAD' ? json({}) : failPlayback ? json('', 403) : json('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100\nvideo.m3u8');
    if (parsed.pathname.endsWith('/videos/fetch')) { imports++; marker = JSON.parse(init.body).title; return json(acknowledgeOnly ? { success: true, statusCode: 200 } : { guid: newId }); }
    if (parsed.searchParams.has('search') && imports && acknowledgeOnly) return json({ items: [{ guid: newId, title: marker, status: 4 }], totalItems: 1 });
    if (parsed.pathname.endsWith('/videos')) return json({ items: parsed.pathname.includes('/1/') && !parsed.searchParams.has('search') ? [{ guid: oldId, title: 'Original title', status: 4 }] : [], totalItems: parsed.pathname.includes('/1/') ? 1 : 0 });
    if (init.method === 'POST') return json({ success: true });
    return json({ guid: parsed.pathname.endsWith(oldId) ? oldId : newId, status: 4, encodeProgress: 100, length: 600 });
  };
  return { network, imports: () => imports };
}
test('full migration updates links and active configuration while retaining identities and watch time', async () => {
  const { db, state } = memoryDatabase();
  const bunny = provider();
  const { load } = modules(db, bunny.network);
  const migration = load('bunnyMigration');
  await migration.startMigration(destination, false);
  for (let step = 0; step < 10 && state.job.status !== 'completed'; step++) await migration.advanceMigration();
  assert.equal(state.job.status, 'completed');
  assert.equal(bunny.imports(), 1);
  assert.ok(state.movies[0].videoUrl.includes(newId));
  assert.ok(state.movies[0].extras[0].videoUrl.includes(newId));
  assert.ok(state.episodes[0].videoUrl.includes(newId));
  assert.equal(state.movies[0].id, 'movie-1');
  assert.equal(state.progress[0].currentTime, 125);
  assert.equal(state.progress[0].updatedAt.toISOString(), '2026-01-01T00:00:00.000Z');
  assert.equal((await load('bunnyConfig').getBunnyConfig()).libraryId, '2');
  const status = JSON.stringify(await migration.migrationStatus());
  for (const secret of [source.apiKey, source.tokenKey, destination.apiKey, destination.tokenKey, 'test-master-key']) assert.equal(status.includes(secret), false);
});
test('failed copy keeps old library active and retry retains destination GUID', async () => {
  const { db, state } = memoryDatabase();
  const bunny = provider({ failPlayback: true });
  const migration = modules(db, bunny.network).load('bunnyMigration');
  await migration.startMigration(destination, false);
  for (let step = 0; step < 8 && state.job.status !== 'blocked'; step++) await migration.advanceMigration();
  assert.equal(state.job.status, 'blocked');
  assert.equal(state.active, null);
  assert.ok(state.movies[0].videoUrl.includes(oldId));
  assert.equal(state.items[0].newId, newId);
  await migration.controlMigration('retry');
  assert.equal(state.job.status, 'scanning');
  assert.equal(state.items[0].newId, newId);
  assert.equal(bunny.imports(), 1);
});
test('missing catalogue mapping rolls back all changes in the switch', async () => {
  const { db, state } = memoryDatabase();
  const migration = modules(db, provider().network).load('bunnyMigration');
  await migration.startMigration(destination, false);
  for (let step = 0; step < 8 && state.job.status !== 'switching'; step++) await migration.advanceMigration();
  state.episodes.push({ id: 'unknown-episode', videoUrl: `${source.hostname}/${otherId}/playlist.m3u8` });
  await migration.advanceMigration();
  assert.equal(state.job.status, 'blocked');
  assert.equal(state.active, null);
  assert.ok(state.movies[0].videoUrl.includes(oldId));
});
test('worker lease prevents concurrent advancement and cancellation preserves original settings', async () => {
  const { db, state } = memoryDatabase();
  const migration = modules(db, provider().network).load('bunnyMigration');
  await migration.startMigration(destination, false);
  state.job.lockUntil = new Date(Date.now() + 60000);
  await migration.advanceMigration();
  assert.equal(state.items.length, 0);
  await assert.rejects(migration.controlMigration('cancel'), /still finishing/);
  state.job.lockUntil = new Date(0);
  await migration.controlMigration('cancel');
  assert.equal(state.job.status, 'cancelled');
  assert.equal(state.active, null);
});
test('catalogue mutations are blocked during migration; reads and completed jobs remain available', async () => {
  let calls = 0;
  const { db, state } = memoryDatabase();
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/withBunnyMigrationGuard.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, require: (id) => id.includes('serverAuth') ? { default: async () => ({ currentUser: { role: 'admin' } }) } : { default: db }, Error });
  const handler = exports.withBunnyMigrationGuard(async () => calls++);
  const res = { status(code) { this.code = code; return this; }, json(body) { this.body = body; } };
  state.job = { status: 'copying' };
  await handler({ method: 'POST' }, res);
  assert.equal(res.code, 423);
  assert.equal(calls, 0);
  await handler({ method: 'GET' }, res);
  state.job.status = 'completed';
  await handler({ method: 'POST' }, res);
  assert.equal(calls, 2);
});

test('success-only fetch responses discover the imported GUID without submitting twice', async () => {
  const { db, state } = memoryDatabase();
  const bunny = provider({ acknowledgeOnly: true });
  const migration = modules(db, bunny.network).load('bunnyMigration');
  await migration.startMigration(destination, false);
  for (let step = 0; step < 12 && state.job.status !== 'completed'; step++) await migration.advanceMigration();
  assert.equal(state.job.status, 'completed');
  assert.equal(state.items[0].newId, newId);
  assert.equal(bunny.imports(), 1);
});

test('hosting status gives a restart instruction when the running client lacks new models', async () => {
  await assert.rejects(modules({}).load('bunnyMigration').migrationStatus(), /outdated database client.*Restart the admin server/);
});

test('source CDN authorization failures explain the shared blocker and never import a copy',async()=>{
 let downloads=0;
 const migration=modules({},async(url)=>{downloads++;assert.ok(url.includes('/original'));return json({},403)}).load('bunnyMigration');
 await assert.rejects(migration.chooseSourceFile(source,oldId,false),/Source CDN denied access.*403.*CDN token authentication key/);
 assert.equal(downloads,1);
});

test('explicit MP4 fallback works when original downloads return 403 but encoded files are accessible',async()=>{
 const calls=[];const migration=modules({},async url=>{calls.push(url);if(url.includes('/original'))return json({},403);if(url.includes('video.bunnycdn.com'))return json({hasMP4Fallback:true,availableResolutions:'360p,720p,1080p'});return json({});}).load('bunnyMigration');
 const selected=await migration.chooseSourceFile(source,oldId,true);assert.equal(selected.kind,'1080p MP4');assert.ok(selected.url.includes('play_1080p.mp4'));assert.equal(calls.length,3);
});
test('original access error remains actionable when an approved MP4 fallback does not exist',async()=>{
 const migration=modules({},async url=>url.includes('/original')?json({},403):json({hasMP4Fallback:false})).load('bunnyMigration');await assert.rejects(migration.chooseSourceFile(source,oldId,true),/Source CDN denied access/);
});

test('MP4 duration mismatches use completed source and destination video playlists',async()=>{
 const master='#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100,RESOLUTION=1920x1080\n1080p/video.m3u8';
 const vod=seconds=>'#EXTM3U\n#EXTINF:'+seconds+',\nsegment.ts\n#EXT-X-ENDLIST\n';
 const calls=[];const migration=modules({},async url=>{calls.push(url);return json(url.includes('playlist.m3u8')?master:vod(url.includes('old.b-cdn.net')?1420.952:1420.963));}).load('bunnyMigration');
 await migration.verifyCopiedDuration(source,destination,{oldId,newId,sourceKind:'1080p MP4'},1525,1420);
 assert.equal(calls.length,4);
});
test('completed playlists still reject an actually shortened destination',async()=>{
 const vod=seconds=>'#EXTM3U\n#EXTINF:'+seconds+',\nsegment.ts\n#EXT-X-ENDLIST\n';
 const migration=modules({},async url=>json(vod(url.includes('old.b-cdn.net')?1500:1420))).load('bunnyMigration');
 await assert.rejects(migration.verifyCopiedDuration(source,destination,{oldId,newId,sourceKind:'1080p MP4'},1525,1420),/duration does not match/);
});
test('missing or external video playlists cannot approve a duration mismatch',async()=>{
 for(const playlist of ['#EXTM3U\n#EXTINF:1420,\nsegment.ts', '#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080\nhttps://other.example/video.m3u8']){
  const migration=modules({},async()=>json(playlist)).load('bunnyMigration');
  await assert.rejects(migration.verifyCopiedDuration(source,destination,{oldId,newId,sourceKind:'1080p MP4'},1525,1420),/not complete|Unexpected video playlist/);
 }
});
test('matching metadata avoids extra requests and original-file mismatches remain blocked',async()=>{
 const migration=modules().load('bunnyMigration');
 await migration.verifyCopiedDuration(source,destination,{oldId,newId,sourceKind:'1080p MP4'},1421,1420);
 await assert.rejects(migration.verifyCopiedDuration(source,destination,{oldId,newId,sourceKind:'original'},1525,1420),/duration does not match/);
});

async function preparedSwitch(){
 const {db,state}=memoryDatabase();const bunny=provider();
 const network=async(url,init)=>url.includes('/videos/'+otherId)?json({},404):bunny.network(url,init);
 const migration=modules(db,network).load('bunnyMigration');await migration.startMigration(destination,false);
 for(let n=0;n<10&&state.job.status!=='switching';n++)await migration.advanceMigration();
 return {db,state,migration};
}
test('final switch retains obsolete incomplete checkpoints whose remote videos no longer exist',async()=>{
 const {db,state,migration}=await preparedSwitch();let deletes=0;
 db.adminUpload.findMany=async()=>[{id:otherId,completed:false,libraryId:source.libraryId}];db.adminUpload.delete=async()=>{deletes++};
 await migration.advanceMigration();assert.equal(state.job.status,'completed');assert.equal(deletes,0);assert.equal(state.active!==null,true);
});
test('a referenced missing upload still blocks the switch and rolls back catalogue edits',async()=>{
 const {db,state,migration}=await preparedSwitch();
 db.adminUpload.findMany=async()=>[{id:otherId,completed:false,libraryId:source.libraryId}];
 db.adminDraft.findMany=async()=>[{id:'draft',data:{videoId:otherId}}];
 await migration.advanceMigration();assert.equal(state.job.status,'blocked');assert.equal(state.active,null);assert.ok(state.movies[0].videoUrl.includes(oldId));assert.match(state.job.lastError,/draft references a video missing/);
});
test('completed checkpoints without a mapping are never silently skipped',async()=>{
 const {db,state,migration}=await preparedSwitch();db.adminUpload.findMany=async()=>[{id:otherId,completed:true,libraryId:source.libraryId}];
 await migration.advanceMigration();assert.equal(state.job.status,'blocked');assert.equal(state.active,null);assert.match(state.job.lastError,/upload checkpoint/);
});
test('failed-step retry cannot reset an active batch',async()=>{
 const {db,state}=memoryDatabase();const migration=modules(db,provider().network).load('bunnyMigration');await migration.startMigration(destination,false);
 await assert.rejects(migration.controlMigration('retry'),/in-progress batch/);assert.equal(state.job.status,'scanning');
});
