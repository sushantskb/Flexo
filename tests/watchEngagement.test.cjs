const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(file, dependencies) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports, require: id => dependencies[id] || require(id), Date, Error, console });
  return exports;
}
const userId = '111111111111111111111111';
const movieId = '222222222222222222222222';
const episodeId = '333333333333333333333333';
const profileId = '444444444444444444444444';
const seriesId = '555555555555555555555555';
const playback = (overrides = {}) => ({ userId, contentType: 'movie', movieId, duration: 600, percentage: 96, watchedSecondsDelta: 10, ...overrides });
function analytics() {
  const rows = new Map();
  const writes = [];
  const matches = (row, where) => Object.entries(where).every(([key, value]) => {
    if (key === 'OR') return value.some(condition => matches(row, condition));
    if (value && typeof value === 'object') {
      if ('lt' in value) return row[key] < value.lt;
      if ('gte' in value) return row[key] >= value.gte;
      if ('isSet' in value) return (row[key] !== undefined) === value.isSet;
    }
    return row[key] === value;
  });
  const delegate = {
    async upsert({ where, create }) { writes.push('upsert'); if (!rows.has(where.id)) rows.set(where.id, { ...create }); },
    async updateMany({ where, data }) {
      writes.push({ where, data });
      const row = rows.get(where.id);
      if (row && matches(row, where)) for (const [key, value] of Object.entries(data)) {
        row[key] = value && typeof value === 'object' && 'increment' in value ? row[key] + value.increment : value;
      }
    },
  };
  const helper = load('lib/watchEngagement.ts', { '@/lib/prismadb': { default: { watchEngagement: delegate } } });
  return { ...helper, rows, writes, delegate };
}
test('seeds legacy before delta once and keeps completion across rewatches', async () => {
  const a = analytics();
  const updatedAt = new Date('2025-01-01');
  const input = playback({ seed: { watchedSeconds: 125, percentage: 98, duration: 600, updatedAt } });
  await a.recordWatchEngagement(input);
  const row = a.rows.get(a.watchEngagementId(input));
  assert.equal(row.watchedSeconds, 135);
  assert.equal(row.duration, 600);
  assert.equal(row.maxPercentage, 98);
  assert.equal(row.completedAt, updatedAt);
  await a.recordWatchEngagement({ ...input, percentage: 1 });
  assert.equal(row.watchedSeconds, 145);
  assert.equal(row.maxPercentage, 98);
  assert.equal(row.completedAt, updatedAt);
});
test('zero/invalid deltas neither create rows nor modify playback dates', async () => {
  const a = analytics();
  for (const delta of [0, -1, 31, NaN]) await a.recordWatchEngagement(playback({ watchedSecondsDelta: delta }));
  assert.equal(a.writes.length, 0);
  await a.recordWatchEngagement(playback());
  const row = [...a.rows.values()][0];
  const date = row.lastPlaybackAt;
  await a.recordWatchEngagement(playback({ percentage: 100, watchedSecondsDelta: 0 }));
  assert.equal(row.lastPlaybackAt, date);
  assert.equal(row.watchedSeconds, 10);
  assert.equal(row.duration, 600);
});
test('seek to end requires meaningful playback; short videos use half duration', async () => {
  for (const [duration, threshold] of [[600, 120], [60, 30]]) {
    const a = analytics();
    const input = playback({ duration, watchedSecondsDelta: 10 });
    for (let total = 10; total <= threshold; total += 10) {
      await a.recordWatchEngagement(input);
      assert.equal(Boolean([...a.rows.values()][0].completedAt), total >= threshold);
    }
  }
});
test('concurrent updates accumulate and never regress percentage or completion', async () => {
  const a = analytics();
  await Promise.all(Array.from({ length: 20 }, (_, i) => a.recordWatchEngagement(playback({ percentage: i === 0 ? 100 : 3 }))));
  const row = [...a.rows.values()][0];
  assert.equal(a.rows.size, 1);
  assert.equal(row.watchedSeconds, 200);
  assert.equal(row.maxPercentage, 100);
  assert.ok(row.completedAt);
  const milestone = row.completedAt;
  await a.recordWatchEngagement(playback({ percentage: 0 }));
  assert.equal(row.completedAt, milestone);
});
test('keys isolate profiles, users and asset kinds', () => {
  const a = analytics();
  const ids = [playback(), playback({ profileId }), playback({ contentType: 'episode', movieId: null, episodeId: movieId })].map(a.watchEngagementId);
  assert.equal(new Set(ids).size, 3);
  assert.match(ids[0], /^[a-f0-9]{64}$/);
});
function route(options = {}) {
  const calls = [];
  const a = analytics();
  const previous = { id: movieId, userId, contentType: 'movie', movieId, watchedSeconds: 125, percentage: 96, duration: 600, updatedAt: new Date('2025-01-01') };
  const db = {
    profiles: { findFirst: async args => { calls.push(['profile', args]); return options.ownsProfile === false ? null : { id: profileId }; } },
    movie: { findUnique: async () => options.missing ? null : { id: movieId } },
    episode: { findUnique: async () => options.missing ? null : { seasonId: movieId, season: { seriesId } } },
    watchProgress: {
      findFirst: async () => { calls.push(['read']); return { ...previous }; },
      findUnique: async () => options.progress ? { ...previous, ...options.progress } : previous,
      upsert: async args => { calls.push(['save', args]); previous.watchedSeconds += args.update.watchedSeconds.increment; },
      update: async args => { calls.push(['save', args]); previous.watchedSeconds += args.data.watchedSeconds.increment; },
      updateMany: async args => { calls.push(['reset', args]); previous.percentage = 0; },
      findMany: async args => { calls.push(['list', args]); return []; },
      delete: async args => calls.push(['delete', args]),
    },
  };
  db.watchEngagement = a.delegate;
  db.$transaction = async callback => {
    const snapshot = { ...previous };
    const durable = new Map([...a.rows].map(([key, row]) => [key, { ...row }]));
    try { return await callback(db); }
    catch (error) {
      Object.assign(previous, snapshot);
      a.rows.clear();
      for (const [key, row] of durable) a.rows.set(key, row);
      throw error;
    }
  };
  const handler = load('pages/api/watch-progress/index.ts', {
    '@/lib/prismadb': { default: db },
    '@/lib/serverAuth': { default: async () => { if (options.unauthenticated) throw new Error('Not signed in'); return { currentUser: { id: userId } }; } },
    '@/lib/watchEngagement': { recordWatchEngagement: async (args, tx) => { assert.equal(tx, db); calls.push(['analytics', args]); if (options.realAnalytics) await a.recordWatchEngagement(args, tx); if (options.failAnalytics) throw Error('write failed'); } },
  }).default;
  return { calls, previous, rows: a.rows, async request(method = 'POST', body = {}, query = {}) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() {} };
    await handler({ method, body: { ...playback(), currentTime: 576, ...body }, query }, res);
    return res;
  } };
}
test('POST passes pre-write legacy seed and canonical episode context, awaiting analytics', async () => {
  const r = route();
  const res = await r.request('POST', { contentType: 'episode', movieId: null, episodeId, seriesId: userId, seasonId: userId });
  assert.equal(res.code, 200);
  assert.equal(r.calls.map(c => c[0]).join(','), 'read,save,analytics');
  const input = r.calls[2][1];
  assert.equal(input.seed.watchedSeconds, 125);
  assert.equal(r.previous.watchedSeconds, 135);
  assert.equal(input.seriesId, seriesId);
  assert.equal(r.calls[1][1].update.seasonId, movieId);
});
test('rejects invalid content, invalid deltas, absent assets and unauthenticated requests', async () => {
  for (const body of [{ contentType: 'other' }, { episodeId }, { movieId: null }, { watchedSecondsDelta: 31 }, { duration: 0 }]) {
    const r = route();
    assert.equal((await r.request('POST', body)).code, 400);
    assert.equal(r.calls.length, 0);
  }
  assert.equal((await route({ missing: true }).request()).code, 404);
  assert.equal((await route({ unauthenticated: true }).request()).code, 401);
});
test('profile ownership applies to GET, POST and DELETE', async () => {
  for (const method of ['GET', 'POST', 'DELETE']) {
    const r = route({ ownsProfile: false });
    assert.equal((await r.request(method, { profileId }, { profileId, id: movieId })).code, 404);
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0][1].where.userId, userId);
  }
});
test('DELETE checks row ownership before preserving owned rows', async () => {
  for (const options of [{ progress: { userId: seriesId } }, { progress: { profileId }, ownsProfile: false }]) {
    const r = route(options);
    assert.equal((await r.request('DELETE', {}, { id: movieId })).code, 404);
    assert.ok(!r.calls.some(c => c[0] === 'delete'));
  }
  const r = route({ progress: { profileId } });
  assert.equal((await r.request('DELETE', {}, { id: movieId })).code, 200);
  assert.equal(r.calls.map(c => c[0]).join(','), 'profile,analytics,delete');
});
test('reset retains response contract and supplies previous row to analytics', async () => {
  const r = route();
  const res = await r.request('POST', { contentType: 'episode', movieId: null, episodeId, currentTime: 0, watchedSecondsDelta: 0 });
  assert.equal(res.body.reset, true);
  assert.equal(r.calls.map(c => c[0]).join(','), 'read,analytics,reset');
  assert.equal(r.calls[1][1].seed.percentage, 96);
});

test('duration updates on positive deltas and remains untouched on zero delta', async () => {
  const a = analytics();
  await a.recordWatchEngagement(playback({ seed: { watchedSeconds: 5, percentage: 10, duration: 90, updatedAt: new Date() } }));
  const row = [...a.rows.values()][0];
  assert.equal(row.duration, 600);
  await a.recordWatchEngagement(playback({ duration: 80 }));
  assert.equal(row.duration, 80);
  await a.recordWatchEngagement(playback({ duration: 10, watchedSecondsDelta: 0 }));
  assert.equal(row.duration, 80);
});

test('legacy DELETE preserves totals, completion, duration and original playback date', async () => {
  const r = route({ realAnalytics: true });
  const originalDate = r.previous.updatedAt;
  assert.equal((await r.request('DELETE', {}, { id: movieId })).code, 200);
  const row = [...r.rows.values()][0];
  assert.equal(row.watchedSeconds, 125);
  assert.equal(row.maxPercentage, 96);
  assert.equal(row.duration, 600);
  assert.equal(row.completedAt, originalDate);
  assert.equal(row.lastPlaybackAt, originalDate);
  assert.equal(r.calls.map(c => c[0]).join(','), 'analytics,delete');
});
test('legacy reset preserves completion before clearing resume and does not record new playback', async () => {
  const r = route({ realAnalytics: true });
  const originalDate = r.previous.updatedAt;
  assert.equal((await r.request('POST', { contentType: 'episode', movieId: null, episodeId, currentTime: 0, watchedSecondsDelta: 0 })).code, 200);
  const row = [...r.rows.values()][0];
  assert.equal(r.previous.percentage, 0);
  assert.equal(row.maxPercentage, 96);
  assert.equal(row.watchedSeconds, 125);
  assert.equal(row.completedAt, originalDate);
  assert.equal(row.lastPlaybackAt, originalDate);
});
test('failed analytics rolls back resume and durable writes; successful retry seeds delta once', async () => {
  const options = { realAnalytics: true, failAnalytics: true };
  const r = route(options);
  assert.equal((await r.request()).code, 500);
  assert.equal(r.previous.watchedSeconds, 125);
  assert.equal(r.rows.size, 0);
  options.failAnalytics = false;
  assert.equal((await r.request()).code, 200);
  assert.equal([...r.rows.values()][0].watchedSeconds, 135);
  assert.equal(r.previous.watchedSeconds, 135);
});
test('seed-only preservation never changes an existing durable milestone or playback date', async () => {
  const a = analytics();
  await a.recordWatchEngagement(playback());
  const row = [...a.rows.values()][0];
  const before = { ...row };
  await a.recordWatchEngagement(playback({ watchedSecondsDelta: 0, seed: {
    watchedSeconds: 900, percentage: 100, duration: 80, updatedAt: new Date('2020-01-01'),
  } }));
  assert.deepEqual(row, before);
});

test('failed preservation prevents legacy reset or deletion', async () => {
  for (const method of ['POST', 'DELETE']) {
    const r = route({ realAnalytics: true, failAnalytics: true });
    const result = await r.request(method, {
      contentType: 'episode', movieId: null, episodeId, currentTime: 0, watchedSecondsDelta: 0,
    }, { id: movieId });
    assert.equal(result.code, 500);
    assert.equal(r.previous.percentage, 96);
    assert.equal(r.rows.size, 0);
    assert.ok(!r.calls.some(([operation]) => operation === 'reset' || operation === 'delete'));
  }
});

test('party movie and episode viewing records analytics without writing or resetting solo resume', async () => {
  for (const asset of [{contentType:'movie',movieId},{contentType:'episode',movieId:null,episodeId}]) {
    const r=route({realAnalytics:true});const before={...r.previous};
    const result=await r.request('POST',{...asset,playbackContext:'party',currentTime:120});
    assert.equal(result.code,200);assert.equal(result.body.analyticsOnly,true);
    assert.equal(r.calls.map(call=>call[0]).join(','),'read,analytics');assert.deepEqual(r.previous,before);
    assert.equal([...r.rows.values()][0].watchedSeconds,135);
  }
});
