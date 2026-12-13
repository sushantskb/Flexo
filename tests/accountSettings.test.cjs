const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const profileId = '123456789012345678901234';
async function request({ method = 'PATCH', query = {}, body = { name: ' New name ', image: 'https://res.cloudinary.com/example/image.png' }, authenticated = true, ownsProfile = true } = {}) {
  const updates = [];
  const exports = {};
  const dependencies = {
    '@/lib/serverAuth': { default: async () => { if (!authenticated) throw Error('Not signed in'); return { currentUser: { id: 'account', name: 'Old', image: '', hashedPassword: 'secret' } }; } },
    '@/lib/prismadb': { default: {
      profiles: {
        findFirst: async ({ where }) => { assert.equal(where.userId, 'account'); return ownsProfile ? { id: profileId, name: 'Profile', avatar: '' } : null; },
        update: async (args) => { updates.push(args); return { id: profileId, ...args.data }; },
      },
      user: { update: async (args) => { updates.push(args); return { id: 'account', name: args.data.name, image: args.data.image }; } },
    } },
  };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('pages/api/account-settings.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, require: (id) => dependencies[id], URL, Error });
  const res = { code: 200, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }, end() {} };
  await exports.default({ method, query, body }, res);
  return { res, updates };
}
test('requires authentication', async () => { const { res, updates } = await request({ authenticated: false }); assert.equal(res.code, 401); assert.equal(updates.length, 0); });
test('rejects profiles owned by other accounts', async () => { const { res, updates } = await request({ query: { profileId }, ownsProfile: false }); assert.equal(res.code, 404); assert.equal(updates.length, 0); });
test('updates account name and image without accepting sensitive fields', async () => { const { res, updates } = await request({ body: { name: ' New name ', image: '', role: 'admin' } }); assert.equal(res.code, 200); assert.equal(updates[0].data.name, 'New name'); assert.equal(updates[0].data.role, undefined); assert.equal(updates[0].where.id, 'account'); });
test('updates owned profile without modifying account', async () => { const { res, updates } = await request({ query: { profileId } }); assert.equal(res.code, 200); assert.equal(updates[0].where.id, profileId); assert.equal(updates[0].data.avatar, 'https://res.cloudinary.com/example/image.png'); });
test('rejects invalid names, images and profile IDs', async () => { for (const args of [{ body: { name: ' ', image: '' } }, { body: { name: 'x'.repeat(51), image: '' } }, { body: { name: 'Name', image: 'javascript:alert(1)' } }, { query: { profileId: 'invalid' } }]) { const { res, updates } = await request(args); assert.equal(res.code, 400); assert.equal(updates.length, 0); } });
test('GET returns display fields without credentials', async () => { const { res } = await request({ method: 'GET' }); assert.equal(res.code, 200); assert.deepEqual(Object.keys(res.body).sort(), ['id', 'image', 'name']); });
