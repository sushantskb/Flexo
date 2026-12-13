const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const exportsForTest = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('lib/seriesDraft.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: exportsForTest, Set, Error });
const { normalizeSeriesDraft, mergeMappedEpisodes, seriesDraftErrors } = exportsForTest;
const blank = () => ({ number: 1, title: '', videoId: '', duration: '' });
const episode = (number) => ({ number, title: `Episode ${number}`, videoId: `video-${number}`, duration: '24m' });
test('bulk mapping fills the empty Season 1 instead of creating Season 2', () => {
  const result = mergeMappedEpisodes([{ number: 1, episodes: [blank()] }], { isNewSeason: true, episodes: [episode(1), episode(2)] });
  assert.equal(result.length, 1);
  assert.equal(result[0].number, 1);
  assert.equal(result[0].episodes.length, 2);
  assert.equal(result[0].episodes[0].videoId, 'video-1');
});
test('existing broken draft repairs empty Season 1 plus populated Season 2 without losing uploads', () => {
  const episodes = Array.from({ length: 24 }, (_, index) => episode(index + 1));
  const result = normalizeSeriesDraft([{ number: 1, episodes: [blank()] }, { number: 2, episodes }]);
  assert.equal(result.length, 1); assert.equal(result[0].number, 1);
  assert.equal(result[0].episodes.length, 24);
  assert.deepEqual(Array.from(result[0].episodes, (episode) => episode.videoId), episodes.map((episode) => episode.videoId));
  assert.equal(seriesDraftErrors(result).length, 0);
});
test('mapping into an existing season removes blank starter rows and remains retryable', () => {
  const first = mergeMappedEpisodes([{ number: 1, episodes: [blank()] }], { isNewSeason: false, seasonNumber: 1, episodes: [episode(1), episode(2)] });
  const retried = mergeMappedEpisodes(first, { isNewSeason: false, seasonNumber: 1, episodes: [episode(1), episode(2)] });
  assert.equal(retried[0].episodes.length, 2);
  assert.equal(retried[0].episodes[1].number, 2);
});
test('a populated season is preserved when another new season is mapped', () => {
  const result = mergeMappedEpisodes([{ number: 1, episodes: [episode(1)] }], { isNewSeason: true, episodes: [episode(2)] });
  assert.equal(result.length, 2); assert.equal(result[1].number, 2);
});
test('partially completed rows are retained and errors identify the season, episode and missing field', () => {
  const result = normalizeSeriesDraft([{ number: 1, episodes: [{ ...blank(), title: 'Unfinished episode' }] }]);
  assert.equal(result[0].episodes.length, 1);
  assert.match(seriesDraftErrors(result)[0], /Season 1, Episode 1.*completed video upload.*duration/);
});
