const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function editor(initialServerDraft = null) {
  const slots = [];
  let cursor = 0, renderNeeded = true, pendingEffects = [], result;
  let value = { title: 'Initial' };
  const writes = [];
  const timers = new Map();
  let timerId = 0;
  const server = { data: initialServerDraft, revision: initialServerDraft ? 1 : 0, generation: initialServerDraft ? 'generation-1' : null };
  const equal = (a, b) => a && b && a.length === b.length && a.every((entry, i) => Object.is(entry, b[i]));
  const React = {
    useState(initial) { const id = cursor++; if (!slots[id]) slots[id] = { value: typeof initial === 'function' ? initial() : initial }; return [slots[id].value, (next) => { const changed = typeof next === 'function' ? next(slots[id].value) : next; if (!Object.is(changed, slots[id].value)) { slots[id].value = changed; renderNeeded = true; } }]; },
    useRef(initial) { const id = cursor++; return slots[id] ||= { current: initial }; },
    useCallback(callback, deps) { const id = cursor++; if (!slots[id] || !equal(slots[id].deps, deps)) slots[id] = { deps, callback }; return slots[id].callback; },
    useEffect(effect, deps) { const id = cursor++; if (!slots[id] || !equal(slots[id].deps, deps)) { const old = slots[id]; slots[id] = { deps, cleanup: null }; pendingEffects.push(() => { old?.cleanup?.(); slots[id].cleanup = effect(); }); } },
  };
  const axios = {
    get: async () => ({ data: { ...server } }),
    put: async (_url, body) => { writes.push(body); server.data = body.data; server.revision++; server.generation ||= 'generation-1'; return { data: { revision: server.revision, generation: server.generation } }; },
    delete: async () => {},
    isAxiosError: () => false,
  };
  const exports = {};
  const listeners = { addEventListener() {}, removeEventListener() {} };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync('hooks/useServerDraft.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText, {
    exports, require: (name) => name === 'react' ? React : { default: axios }, Error, Map, Symbol,
    setTimeout: (callback, delay) => { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeout: (id) => timers.delete(id), setInterval: () => ++timerId, clearInterval() {},
    window: listeners, document: { ...listeners, visibilityState: 'visible' },
  });
  function render() {
    cursor = 0; renderNeeded = false;
    result = exports.useServerDraft('movie:111111111111111111111111', value, (next) => { value = next; renderNeeded = true; });
    const effects = pendingEffects; pendingEffects = []; effects.forEach((effect) => effect());
  }
  async function settle() { for (let i = 0; i < 8; i++) { if (renderNeeded) render(); await new Promise(setImmediate); } }
  return { settle, get api() { return result; }, get value() { return value; }, writes, server,
    edit(next) { value = next; renderNeeded = true; },
    async debounce() { for (const [id, timer] of [...timers]) if (timer.delay === 800) { timers.delete(id); timer.callback(); } await settle(); },
  };
}
test('live SWR updates synchronize pristine forms while preserving pending edits', async () => {
  const view = editor(); await view.settle();
  view.api.syncPublished({ title: 'Remote update' }); await view.settle();
  assert.equal(view.value.title, 'Remote update');
  view.edit({ title: 'My typing' }); await view.settle();
  view.api.syncPublished({ title: 'Another remote update' }); await view.settle();
  assert.equal(view.value.title, 'My typing');
  assert.equal(view.writes.length, 0);
  await view.debounce();
  assert.equal(view.writes.length, 1);
  view.api.syncPublished({ title: 'Do not overwrite a saved draft' }); await view.settle();
  assert.equal(view.value.title, 'My typing');
});
test('restored server drafts are not overwritten by automatic catalogue fetching', async () => {
  const view = editor({ title: 'Restored work' }); await view.settle();
  view.api.syncPublished({ title: 'Live title' }); await view.settle();
  assert.equal(view.value.title, 'Restored work');
});
test('saving re-arms draft persistence and the next edit can save without reloading', async () => {
  const view = editor(); await view.settle();
  view.edit({ title: 'First edit' }); await view.settle(); await view.api.flush(); await view.settle();
  view.server.data = null; view.server.revision++;
  await view.api.acceptSaved({ title: 'First edit' }); await view.settle();
  assert.equal(view.api.status, 'All changes saved');
  view.edit({ title: 'Second edit' }); await view.settle(); await view.debounce();
  assert.equal(view.server.data.title, 'Second edit');
  assert.equal(view.writes.length, 2);
});

test('a newer server draft created during the save refresh is retained', async () => {
  const view = editor(); await view.settle();
  view.server.data = { title: 'Newer work from another tab' };
  view.server.revision = 3; view.server.generation = 'generation-2';
  await view.api.acceptSaved({ title: 'Just published title' }); await view.settle();
  assert.equal(view.value.title, 'Newer work from another tab');
  view.api.syncPublished({ title: 'Live published title' }); await view.settle();
  assert.equal(view.value.title, 'Newer work from another tab');
});
