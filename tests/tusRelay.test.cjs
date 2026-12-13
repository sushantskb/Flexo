const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const crypto = require('node:crypto');
const stream = require('node:stream');
async function request({ method = 'POST', owns = true, signed = true, library = '1', uploadUrl = 'https://video.bunnycdn.com/tusupload/abcdef', contentLength = '0' } = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('pages/api/admin/tus/[videoId].ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, require: (name) => {
      if (name === 'crypto') return { default: crypto };
      if (name === 'stream') return stream;
      if (name === 'https') return { default: { request: () => { throw Error('Unexpected upstream request'); } } };
      if (name === '@/lib/serverAuth') return { default: async () => { if (!signed) throw Error('Not signed in'); return { currentUser: { id: 'owner', role: 'admin' } }; } };
      if (name === '@/lib/prismadb') return { default: { adminUpload: { findFirst: async () => owns ? { libraryId: library, uploadUrl } : null } } };
      if (name === '@/lib/bunnyConfig') return { getBunnyConfig: async () => ({ libraryId: '1', apiKey: 'private-key' }) };
      throw Error(name);
    }, Error, Date, URL,
  });
  const res = { statusCode: 200, headers: {}, headersSent: false, setHeader(key, value) { this.headers[key] = value; }, status(code) { this.statusCode = code; return this; }, end(body) { this.body = body; return this; } };
  await exports.default({ method, query: { videoId: 'video-id' }, headers: { 'content-length': contentLength } }, res);
  return res;
}
test('relay rejects unsigned requests and upload sessions belonging to another owner', async () => {
  assert.equal((await request({ signed: false })).statusCode, 401);
  assert.equal((await request({ owns: false })).statusCode, 404);
});
test('relay cannot forward uploads to arbitrary hosts or to a different library', async () => {
  assert.equal((await request({ uploadUrl: 'https://internal.example/upload' })).statusCode, 400);
  assert.equal((await request({ library: '2' })).statusCode, 409);
});
test('saved sessions reuse a same-origin location without creating another Bunny resource', async () => {
  const response = await request();
  assert.equal(response.statusCode, 201);
  assert.equal(response.headers.Location, '/api/admin/tus/video-id');
  assert.equal(JSON.stringify(response).includes('private-key'), false);
});
test('oversized chunks are rejected before opening an upstream request', async () => {
  assert.equal((await request({ method: 'PATCH', contentLength: String(3 * 1024 * 1024) })).statusCode, 413);
});
