const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function checkpoints() {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('hooks/useServerDraft.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, { exports, require: () => ({}), Map, Symbol, Error });
  return exports;
}
test('publishing flushes parent and child drafts without affecting another editor', async () => {
  const registry = checkpoints();
  const calls = [];
  registry.registerDraftCheckpoint('series:new', async () => calls.push('parent'));
  registry.registerDraftCheckpoint('series:new:bulk', async () => calls.push('bulk'));
  registry.registerDraftCheckpoint('movie:new', async () => calls.push('movie'));
  await registry.flushDraftScope('series:new');
  assert.deepEqual(calls, ['parent', 'bulk']);
});
test('an in-flight upload blocks publishing and removed checkpoints are ignored', async () => {
  const registry = checkpoints();
  const unregister = registry.registerDraftCheckpoint('movie:new', async () => { throw Error('Wait for upload'); });
  await assert.rejects(registry.flushDraftScope('movie:new'), /Wait for upload/);
  unregister();
  await registry.flushDraftScope('movie:new');
});
