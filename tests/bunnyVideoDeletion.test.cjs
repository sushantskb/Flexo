const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');
const guid = '12345678-1234-1234-1234-123456789abc';
const videoUrl = `https://videos.example.com/${guid}/playlist.m3u8?token=secret`;
function load(file, dependencies = {}, fetch = async () => ({ ok: true, status: 200, json: async () => ({ success: true }) })) {
  const exports = {};
  dependencies = {
    '@/lib/prismadb': { default: { adminUpload: { deleteMany: async () => ({ count: 0 }) } } },
    '@/lib/bunnyConfig': { getBunnyConfig: async () => ({ libraryId: '123', apiKey: 'test-key', hostname: 'https://videos.example.com', tokenKey: '' }) },
    '@/lib/withBunnyMigrationGuard': { withBunnyMigrationGuard: (handler) => handler },
    ...dependencies,
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, require: (id) => dependencies[id], URL, AbortSignal, fetch,
    process: { env: { BUNNY_HOSTNAME: 'https://videos.example.com', BUNNY_LIBRARY_ID: '123', BUNNY_API_KEY: 'test-key' } }, console,
  });
  return exports;
}
test('extracts GUID from signed playback URL and rejects unrelated hosts and malformed paths', () => {
  const lib = load('lib/bunnyVideoDeletion.ts');
  assert.equal(lib.bunnyVideoId(videoUrl), guid);
  assert.throws(() => lib.bunnyVideoId(videoUrl.replace('videos.example.com', 'unrelated.example.com')));
  assert.throws(() => lib.bunnyVideoId('invalid'));
  assert.throws(() => lib.bunnyVideoId('https://videos.example.com/not-a-guid/playlist.m3u8'));
});
test('uses server library credentials and accepts already deleted videos', async () => {
  let request;
  const lib = load('lib/bunnyVideoDeletion.ts', {}, async (...args) => { request = args; return { status: 404 }; });
  await lib.deleteBunnyVideo(guid);
  assert.equal(request[0], `https://video.bunnycdn.com/library/123/videos/${guid}`);
  assert.equal(request[1].method, 'DELETE');
  assert.equal(request[1].headers.AccessKey, 'test-key');
});
test('rejects provider failures, timeouts, and unsuccessful responses', async () => {
  for (const fetch of [async () => ({ ok: false, status: 403 }), async () => { throw Error('timeout'); }, async () => ({ ok: true, status: 200, json: async () => ({ success: false }) })]) {
    await assert.rejects(load('lib/bunnyVideoDeletion.ts', {}, fetch).deleteBunnyVideo(guid));
  }
});
function endpoint(name, db, lib) {
  return load(`pages/api/admin/series/[seriesId]/${name}.ts`, {
    '@/lib/prismadb': { default: db }, '@/lib/serverAuth': { default: async () => ({ currentUser: { role: 'admin' } }) },
    '@/lib/bunnyVideoDeletion': lib, '@/lib/generateHSL': {},
  }).default;
}
async function invoke(handler, body) {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; }, end() { return this; } };
  await handler({ method: 'DELETE', query: { seriesId: 'series-1' }, body }, res);
  return res;
}
test('episode deletion checks ownership and deletes Bunny before database record', async () => {
  const calls = [];
  const lib = load('lib/bunnyVideoDeletion.ts');
  lib.deleteBunnyVideo = async () => calls.push('bunny');
  const handler = endpoint('episode', { episode: {
    findFirst: async ({ where }) => { assert.equal(where.season.seriesId, 'series-1'); return { videoUrl }; },
    delete: async () => calls.push('database'),
  } }, lib);
  assert.equal((await invoke(handler, { episodeId: 'ep-1' })).statusCode, 200);
  assert.deepEqual(calls, ['bunny', 'database']);
});
test('Bunny failure retains episode; foreign episode returns 404 without provider call', async () => {
  const lib = load('lib/bunnyVideoDeletion.ts');
  let deletes = 0;
  lib.deleteBunnyVideo = async () => { throw new lib.BunnyDeletionError('provider failure'); };
  for (const found of [{ videoUrl }, null]) {
    const handler = endpoint('episode', { episode: { findFirst: async () => found, delete: async () => deletes++ } }, lib);
    assert.equal((await invoke(handler, { episodeId: 'ep-1' })).statusCode, found ? 502 : 404);
  }
  assert.equal(deletes, 0);
});
test('season deletion removes each video and episode before season', async () => {
  const calls = [];
  const lib = load('lib/bunnyVideoDeletion.ts');
  lib.deleteBunnyVideo = async () => calls.push('bunny');
  const handler = endpoint('season', {
    season: { findFirst: async () => ({ episodes: [{ id: 'ep-1', videoUrl }, { id: 'ep-2', videoUrl }] }), delete: async () => { calls.push('season'); return { number: 1 }; } },
    episode: { delete: async ({ where }) => calls.push(where.id) }, series: { update: async () => {} },
  }, lib);
  assert.equal((await invoke(handler, { seasonId: 'season-1' })).statusCode, 200);
  assert.deepEqual(calls, ['bunny', 'ep-1', 'bunny', 'ep-2', 'season']);
});
test('season provider failure keeps failed episode and season for retry', async () => {
  const calls = [];
  const lib = load('lib/bunnyVideoDeletion.ts');
  let count = 0;
  lib.deleteBunnyVideo = async () => { if (++count === 2) throw new lib.BunnyDeletionError('retry'); };
  const handler = endpoint('season', {
    season: { findFirst: async () => ({ episodes: [{ id: 'ep-1', videoUrl }, { id: 'ep-2', videoUrl }] }), delete: async () => calls.push('season') },
    episode: { delete: async ({ where }) => calls.push(where.id) },
  }, lib);
  assert.equal((await invoke(handler, { seasonId: 'season-1' })).statusCode, 502);
  assert.deepEqual(calls, ['ep-1']);
});
