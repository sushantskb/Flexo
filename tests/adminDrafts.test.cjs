const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const owner = '111111111111111111111111';
function setup() {
  const state = { rows: [], publications: 0, uploads: [] };
  const db = { adminDraft: {
    findUnique: async ({ where }) => state.rows.find((row) => row.id === where.id) || null,
    findMany: async ({ where }) => state.rows.filter((row) => row.ownerId === where.ownerId && row.scope.startsWith(where.scope.startsWith) && !row.publishedId),
    create: async ({ data }) => { const row = { ...data, publishedId: null }; state.rows.push(row); return row; },
    updateMany: async ({ where, data }) => { const row = state.rows.find((row) => row.id === where.id && row.ownerId === where.ownerId && row.revision === where.revision); if (!row) return { count: 0 }; Object.assign(row, { ...data, revision: row.revision + 1 }); return { count: 1 }; },
    update: async ({ where, data }) => { const row = state.rows.find((row) => row.id === where.id); Object.assign(row, { ...data, revision: row.revision + 1 }); return row; },
    deleteMany: async ({ where }) => { const i = state.rows.findIndex((row) => row.id === where.id && row.ownerId === where.ownerId && row.revision === where.revision); if (i < 0) return { count: 0 }; state.rows.splice(i, 1); return { count: 1 }; },
  } };
  db.adminUpload = { updateMany: async () => ({ count: 0 }) };
  db.$transaction = async (callback) => { const before = structuredClone(state); try { return await callback(db); } catch (error) { Object.assign(state, before); throw error; } };
  const cache = {};
  function load(file) {
    if (cache[file]) return cache[file];
    const exports = {}; cache[file] = exports;
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, require: (id) => {
      if (id === 'crypto') return { default: crypto };
      if (id === '@/lib/prismadb') return { default: db };
      if (id === '@/lib/serverAuth') return { default: async (req) => { if (req.unsigned) throw Error('Not signed in'); return { currentUser: { id: req.owner || owner, role: 'admin' } }; } };
      if (id === '@/lib/adminDrafts') return load('lib/adminDrafts.ts');
      throw Error(id);
    }, Error, Date, console });
    return exports;
  }
  async function request(method, scope, body = {}, extra = {}) {
    const res = { code: 200, setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() { return this; } };
    await load('pages/api/admin/drafts.ts').default({ method, query: { scope }, body, ...extra }, res);
    return res;
  }
  return { state, db, load, request };
}
test('server draft saves incomplete forms, restores them, and stays isolated by owner', async () => {
  const { request } = setup();
  const saved = await request('PUT', 'series:new', { revision: 0, data: { form: { title: 'Unfinished show' }, seasons: [] } });
  assert.equal(saved.code, 200); assert.equal(saved.body.revision, 1);
  assert.equal((await request('GET', 'series:new')).body.data.form.title, 'Unfinished show');
  assert.equal((await request('GET', 'series:new', {}, { owner: '222222222222222222222222' })).body.data, null);
});
test('stale revisions cannot overwrite a newer server draft', async () => {
  const { request } = setup();
  await request('PUT', 'movie:new', { revision: 0, data: { title: 'Current' } });
  assert.equal((await request('PUT', 'movie:new', { revision: 0, data: { title: 'Stale' } })).code, 409);
  assert.equal((await request('GET', 'movie:new')).body.data.title, 'Current');
});
test('draft endpoints require admin authentication and validate scope', async () => {
  const { request } = setup();
  assert.equal((await request('GET', 'movie:new', {}, { unsigned: true })).code, 401);
  assert.equal((await request('GET', '../../invalid')).code, 400);
});
test('publishing is idempotent and a published cache is not restored as an unfinished draft', async () => {
  const { request, load, state } = setup();
  const saved = await request('PUT', 'movie:new', { revision: 0, data: { title: 'Ready' } });
  const publish = load('lib/adminDrafts.ts').publishDraft;
  const operation = async () => { state.publications++; return { id: 'movie-id' }; };
  await publish(owner, 'movie:new', saved.body, operation);
  await publish(owner, 'movie:new', saved.body, operation);
  assert.equal(state.publications, 1);
  assert.equal((await request('GET', 'movie:new')).body.data, null);
});
test('queued upload drafts block publishing until added to the parent draft', async () => {
  const { request, load } = setup();
  const root = await request('PUT', 'series:new', { revision: 0, data: { form: { title: 'Show' } } });
  await request('PUT', 'series:new:bulk', { revision: 0, data: { files: [{ videoId: 'uploaded' }] } });
  await assert.rejects(load('lib/adminDrafts.ts').publishDraft(owner, 'series:new', root.body, async () => ({ id: 'show-id' })), /queued uploads/);
});
test('a new draft after publication gets a new publishing generation', async () => {
  const { request, load } = setup();
  const first = await request('PUT', 'movie:new', { revision: 0, data: { title: 'First' } });
  await load('lib/adminDrafts.ts').publishDraft(owner, 'movie:new', first.body, async () => ({ id: 'first' }));
  const current = await request('GET', 'movie:new');
  const next = await request('PUT', 'movie:new', { revision: current.body.revision, data: { title: 'Second' } });
  assert.notEqual(next.body.generation, first.body.generation);
  assert.equal((await request('GET', 'movie:new')).body.data.title, 'Second');
});

test('clearing a draft is retryable without clearing a different later generation', async () => {
  const { request } = setup();
  const saved = await request('PUT', 'series:new:bulk', { revision: 0, data: { files: [] } });
  assert.equal((await request('DELETE', 'series:new:bulk', saved.body)).code, 200);
  assert.equal((await request('DELETE', 'series:new:bulk', saved.body)).code, 200);
  await request('PUT', 'series:new:bulk', { revision: 0, data: { metadataText: 'New batch' } });
  assert.equal((await request('DELETE', 'series:new:bulk', saved.body)).code, 409);
});
