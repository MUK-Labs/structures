import test from 'node:test';
import assert from 'node:assert/strict';
import { readPieces } from '../scripts/catalog.mjs';
import { renderTimingPage, studentTimingTasks } from '../scripts/timing-page.mjs';

const recording = (id, status = 'unavailable', end = 8) => ({
  id, title: 'A performance', performer: 'A pianist', youtubeId: 'abcdefghijk',
  alignment: { status, anchors: status === 'unavailable' ? [] : [{ beat: 0, seconds: 2 }, { beat: end, seconds: 10 }] },
});
const piece = (id, recordings = []) => ({
  id, composer: 'A composer', title: `Fugue ${id}`, totalBeats: 8, meter: { beats: 4, unit: 4 },
  entries: [{ id: 'a', start: 0, end: 4 }, { id: 'b', start: 4, end: 8 }], recordings,
});

test('student tasks distinguish first timing, alternatives, unsupported sources and existing partial maps', () => {
  const first = piece('first', [recording('one'), recording('two')]);
  const alternative = piece('alternative', [recording('timed', 'estimated'), recording('other')]);
  const partial = piece('partial', [recording('partial', 'source-aligned', 4)]);
  const unavailable = piece('unchecked', [{ ...recording('unchecked', 'estimated'), alignment: { status: 'unavailable', anchors: [{ beat: 0, seconds: 2 }, { beat: 8, seconds: 10 }] } }]);
  const external = piece('external', [{ id: 'audio', title: 'External audio', url: 'https://example.com/audio', alignment: { status: 'unavailable', anchors: [] } }]);
  const result = studentTimingTasks([first, alternative, partial, unavailable, external, piece('missing')]);
  assert.deepEqual(result.initial.map(task => task.recording.id), ['one', 'two', 'unchecked']);
  assert.deepEqual(result.alternatives.map(task => task.recording.id), ['other']);
  assert.deepEqual(result.unsupported.map(task => task.piece.id), ['external']);
  assert.deepEqual(result.missing.map(item => item.id), ['missing']);
  const html = renderTimingPage([first, alternative]);
  assert.match(html, /<strong>1 piece<\/strong> awaiting its first timing/);
  assert.equal((html.match(/class="task-start"/g) || []).length, 3);
});

test('publishing a usable map removes a piece from the initial student list', () => {
  const item = piece('new', [recording('one')]);
  assert.equal(studentTimingTasks([item]).initial.length, 1);
  item.recordings[0] = recording('one', 'estimated');
  const html = renderTimingPage([item]);
  assert.equal(studentTimingTasks([item]).initial.length, 0);
  assert.doesNotMatch(html, /class="task-start"/);
  assert.match(html, /All available pieces have a playable timing map/);
});

test('HTML safely preserves text and exact piece/recording deep links', () => {
  const source = recording('rec & /?');
  source.cueStartSeconds = 193;
  source.scope = 'Opening excerpt <not the whole cycle> & final bar';
  const item = piece('piece & /?', [source]);
  item.title = '<script>alert("title")</script>';
  const html = renderTimingPage([item]);
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(&quot;title&quot;\)&lt;\/script&gt;/);
  assert.match(html, /Opening excerpt &lt;not the whole cycle&gt; &amp; final bar/);
  const href = html.match(/class="task-start" href="([^"]+)"/)[1].replaceAll('&amp;', '&');
  const url = new URL(href, 'https://example.com/structures/manual-timing.html');
  assert.equal(url.pathname, '/structures/timing.html');
  assert.equal(url.searchParams.get('piece'), item.id);
  assert.equal(url.searchParams.get('recording'), source.id);
  assert.match(html, /Starts near 3:13/);
  assert.match(html, /watch\?v=abcdefghijk&amp;t=193s/);
});

test('unsupported and missing sources cannot send students into an unusable timing session', () => {
  const item = piece('external', [{ id: 'audio', title: 'Audio', url: 'https://example.com/audio', alignment: { status: 'unavailable', anchors: [] } }]);
  const html = renderTimingPage([item, piece('missing')]);
  assert.doesNotMatch(html, /class="task-start"/);
  assert.match(html, /Pieces awaiting a supported recording/);
});

test('every student timing link in the real collection selects its untimed recording', async () => {
  const pieces = (await readPieces()).map(({ piece }) => piece);
  const tasks = studentTimingTasks(pieces);
  const html = renderTimingPage(pieces);
  const links = [...html.matchAll(/class="task-start" href="([^"]+)"/g)].map(match => new URL(match[1].replaceAll('&amp;', '&'), 'https://example.com/structures/'));
  const expected = [...tasks.initial, ...tasks.alternatives].map(({ piece, recording }) => `${piece.id}/${recording.id}`).sort();
  assert.deepEqual(links.map(url => `${url.searchParams.get('piece')}/${url.searchParams.get('recording')}`).sort(), expected);
  assert.ok(links.every(url => url.pathname === '/structures/timing.html'));
  assert.ok(!expected.includes('shostakovich-op87-04/sacco-op87-04-youtube'));
});
