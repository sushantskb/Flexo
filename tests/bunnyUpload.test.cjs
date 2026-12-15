const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(fetch = async () => { throw Error('unexpected request'); }) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/bunnyUpload.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, fetch, Error, URL });
  return exports;
}
const credentials = { videoId: 'video', libraryId: '123', expires: 1234567890, signature: 'signed' };
test('upload options bound chunks and include required metadata for MKV files with no browser MIME type', () => {
  const options = load().bunnyUploadOptions({ name: 'episode.mkv', type: '' }, credentials);
  assert.equal(options.chunkSize, 2 * 1024 * 1024);
  assert.equal(options.metadata.filetype, 'video/x-matroska');
  assert.equal(options.metadata.title, 'episode.mkv');
  assert.equal(options.endpoint, '/api/admin/tus/video');
  assert.equal(options.headers, undefined);
  assert.ok(options.retryDelays.length > 1);
  assert.equal(options.storeFingerprintForResuming, false);
});
test('authorization reports API failures rather than starting a transfer with missing credentials', async () => {
  await assert.rejects(load(async () => ({ ok: false, json: async () => ({ message: 'Migration in progress' }) })).authorizeBunnyUpload({ name: 'episode.mkv' }), /Migration in progress/);
  await assert.rejects(load(async () => ({ ok: true, json: async () => ({ videoId: 'missing-fields' }) })).authorizeBunnyUpload({ name: 'episode.mkv' }), /incomplete upload credentials/);
});
test('authorization returns credentials from a successful response', async () => {
  const result = await load(async () => ({ ok: true, json: async () => credentials })).authorizeBunnyUpload({ name: 'episode.mkv' });
  assert.equal(result.videoId, credentials.videoId);
});
test('network and provider failures produce readable messages without signed request details', () => {
  const { bunnyUploadError } = load();
  const raw = { message: 'PATCH https://secret-signed-request', originalResponse: undefined };
  assert.match(bunnyUploadError(raw), /connection.*interrupted/i);
  assert.equal(bunnyUploadError(raw).includes('secret-signed'), false);
  assert.match(bunnyUploadError({ originalResponse: { getStatus: () => 401 } }), /credentials/);
  assert.match(bunnyUploadError({ originalResponse: { getStatus: () => 429 } }), /limiting uploads/);
});

test('saved server upload URLs resume the existing resource and checkpoints persist through the API', async () => {
  const requests = [];
  const helper = load(async (url, init) => { requests.push({ url, body: JSON.parse(init.body) }); return { ok: true }; });
  const url = 'https://video.bunnycdn.com/tusupload/abcdef123456';
  const options = helper.bunnyUploadOptions({ name: 'episode.mp4', type: 'video/mp4' }, { ...credentials, uploadUrl: url });
  assert.equal(options.uploadUrl, '/api/admin/tus/video');
  await helper.saveUploadSession(credentials.videoId, { completed: true });
  assert.equal(requests[0].body.completed, true);
});

test('transient connection failures retry even when browser offline detection would stop the default client', () => {
  const messages = [];
  const options = load().bunnyUploadOptions({ name: 'episode.mkv', type: '' }, credentials, (message) => messages.push(message));
  assert.equal(options.onShouldRetry({ originalResponse: undefined }, 4, options), true);
  assert.match(messages[0], /chunks are saved/);
  assert.equal(options.onShouldRetry({ originalResponse: { getStatus: () => 429 } }, 1, options), true);
  assert.equal(options.onShouldRetry({ originalResponse: { getStatus: () => 401 } }, 0, options), false);
});

test('browser transport sends video bytes directly to the video server with scoped credentials', () => {
  const options = load().bunnyUploadOptions({name:'movie.mp4',type:'video/mp4'}, {...credentials,transport:'browser'});
  assert.equal(options.endpoint,'https://video.bunnycdn.com/tusupload');
  assert.equal(options.headers.AuthorizationSignature,credentials.signature);
  assert.equal(options.headers.VideoId,credentials.videoId);
  assert.equal(options.headers.LibraryId,credentials.libraryId);
  assert.equal(options.headers.AuthorizationExpire,String(credentials.expires));
});
test('browser transport checkpoints the returned upload resource and resumes it without relaying video bytes', async () => {
  const calls=[];
  const helper=load(async (url, init)=>{calls.push({url,body:JSON.parse(init.body)});return {ok:true};});
  const uploadUrl='https://video.bunnycdn.com/tusupload/abcdef123456';
  const options=helper.bunnyUploadOptions({name:'movie.mp4',type:'video/mp4'},{...credentials,transport:'browser',uploadUrl});
  assert.equal(options.uploadUrl,uploadUrl);
  await options.onAfterResponse({getMethod:()=> 'POST'},{getStatus:()=>201,getHeader:()=>uploadUrl});
  assert.equal(calls[0].url,'/api/admin/upload-session');assert.equal(calls[0].body.uploadUrl,uploadUrl);
  await assert.rejects(options.onAfterResponse({getMethod:()=> 'POST'},{getStatus:()=>201,getHeader:()=> 'https://example.com/private'}),/invalid upload session/);
});
