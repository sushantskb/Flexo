const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const owner = '111111111111111111111111';
const videoId = '11111111-1111-1111-1111-111111111111';
const uploadUrl = 'https://video.bunnycdn.com/tusupload/abcdef123456';
function setup(environment = {}) {
  const state = { remoteStatus: 200, deletions: 0, session: { id: videoId, ownerId: owner, scope: 'series:new', libraryId: '1', fingerprint: crypto.createHash('sha256').update(JSON.stringify(['episode.mkv', 100000, 123])).digest('hex'), uploadUrl, completed: true }, creations: 0 };
  const db = { adminUpload: {
    findFirst: async ({ where }) => state.session && state.session.ownerId === where.ownerId && (!where.fingerprint || state.session.fingerprint === where.fingerprint) && (!where.libraryId || state.session.libraryId === where.libraryId) ? state.session : null,
    update: async ({ data }) => { Object.assign(state.session, data); },
    create: async ({data}) => { state.creations++; state.session={...data,completed:false,uploadUrl:null}; },
    deleteMany: async () => { state.deletions++; state.session=null; return {count:1}; },
  } };
  function load(file) {
    const exports = {};
    vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, require: (id) => {
      if (id === 'crypto') return { default: crypto };
      if (id === '@/lib/prismadb') return { default: db };
      if (id === '@/lib/serverAuth') return { default: async (req) => ({ currentUser: { id: req.owner || owner, role: 'admin' } }) };
      if (id === '@/lib/bunnyConfig') return { getBunnyConfig: async () => ({ libraryId: '1', apiKey: 'key' }) };
      if (id === '@/lib/adminDrafts') return { draftId: () => 'draft' };
      if (id === '@/lib/withBunnyMigrationGuard') return { withBunnyMigrationGuard: (handler) => handler };
      if (id === 'axios') return { default: { get: async () => ({status: state.remoteStatus}), post: async () => { state.creations++; return { data: { guid: 'new-video' } }; } } };
      throw Error(id);
    }, Error, Date, console, process: {env: environment} });
    return exports.default;
  }
  async function invoke(file, body, request = {}) {
    const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() {} };
    await load(file)({ method: file.includes('create-upload') ? 'POST' : 'PATCH', body, ...request }, res);
    return res;
  }
  return { state, invoke };
}
test('reselecting an uploaded file returns its existing video and server checkpoint without creating another video', async () => {
  const { state, invoke } = setup();
  const response = await invoke('pages/api/admin/create-upload.ts', { title: 'episode.mkv', scope: 'series:new', file: { name: 'episode.mkv', size: 100000, lastModified: 123 } });
  assert.equal(response.code, 200);
  assert.equal(response.body.videoId, videoId);
  assert.equal(response.body.uploadUrl, uploadUrl);
  assert.equal(response.body.completed, true);
  assert.equal(state.creations, 0);
  assert.equal(response.body.signature.length, 64);
});
test('upload checkpoints are isolated by owner and reject non-Bunny URLs', async () => {
  const { invoke } = setup();
  assert.equal((await invoke('pages/api/admin/upload-session.ts', { videoId, completed: true }, { owner: '222222222222222222222222' })).code, 404);
  assert.equal((await invoke('pages/api/admin/upload-session.ts', { videoId, uploadUrl: 'https://untrusted.example/upload' })).code, 400);
});
test('upload completion remains saved and cannot be reverted by a late progress checkpoint', async () => {
  const { state, invoke } = setup();
  await invoke('pages/api/admin/upload-session.ts', { videoId, uploadUrl, completed: false });
  assert.equal(state.session.completed, true);
  assert.equal(state.session.uploadUrl, uploadUrl);
});

test('a deleted remote video gets a fresh upload ID and cannot masquerade as a completed upload', async () => {
 const {state,invoke}=setup();state.remoteStatus=404;
 const response=await invoke('pages/api/admin/create-upload.ts',{title:'episode.mkv',scope:'series:new',file:{name:'episode.mkv',size:100000,lastModified:123}});
 assert.equal(response.code,200);assert.equal(response.body.videoId,'new-video');assert.equal(response.body.completed,false);assert.equal(response.body.uploadedBytes,0);assert.equal(response.body.uploadUrl,undefined);assert.equal(state.deletions,1);
 assert.equal(response.body.signature,crypto.createHash('sha256').update('1'+'key'+response.body.expires+'new-video').digest('hex'));
});
test('temporary provider errors preserve the checkpoint instead of creating duplicate uploads', async () => {
 for(const status of [401,403,429,500]){
 const {state,invoke}=setup();state.remoteStatus=status;
 const response=await invoke('pages/api/admin/create-upload.ts',{title:'episode.mkv',scope:'series:new',file:{name:'episode.mkv',size:100000,lastModified:123}});
 assert.equal(response.code,502);assert.equal(state.deletions,0);assert.equal(state.creations,0);assert.equal(state.session.id,videoId);
 }
});

test('browser upload transport is runtime configurable and exposes no full library key',async()=>{
 const {invoke}=setup({VIDEO_UPLOAD_TRANSPORT:'browser'});
 const response=await invoke('pages/api/admin/create-upload.ts',{title:'episode.mkv',scope:'series:new',file:{name:'episode.mkv',size:100000,lastModified:123}});
 assert.equal(response.code,200);assert.equal(response.body.transport,'browser');assert.equal(response.body.apiKey,undefined);
});
