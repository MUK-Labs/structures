import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_STRUCTURE_BYTES, normalizeStructure, encodeStructures, decodeStructures, readStructureUrl } from '../src/structure-url.js';

const compact = overrides => ({
  title: 'Two-theme sketch', totalBeats: 16,
  voices: [{ id: 'upper' }, { id: 'lower' }],
  themes: [{ id: 'a', label: 'Theme A' }, { id: 'b', label: 'Theme B' }],
  entries: [
    { voice: 'upper', theme: 'a', start: 0.5, end: 8 },
    { voice: 'lower', theme: 'b', start: 0.5, end: 7.5 },
  ],
  ...overrides,
});
const encodedEnvelope = value => `v1.${Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')}`;

test('compact structures gain defaults without changing the authoring input', () => {
  const input = compact();
  const result = normalizeStructure(input);
  assert.equal(result.schemaVersion, 1);
  assert.equal(result.id, 'custom-structure');
  assert.equal(result.composer, 'Custom structure');
  assert.deepEqual(result.meter, { beats: 4, unit: 4 });
  assert.deepEqual(result.sources, []);
  assert.deepEqual(result.recordings, []);
  assert.deepEqual(result.sections, []);
  assert.equal(result.voices[0].label, 'upper');
  assert.deepEqual(result.entries.map(entry => entry.id), ['entry-1', 'entry-2']);
  assert.equal(input.voices[0].label, undefined);
  assert.equal(input.entries[0].id, undefined);
  assert.equal(input.id, undefined);
});

test('Unicode text and optional analytical fields survive a complete link round trip', () => {
  const piece = normalizeStructure(compact({
    id: 'unicode-example', title: 'Überlagerung — 主题 🎼', composer: 'Álvaro',
    analysis: { kind: 'editorial', coverage: 'selected-entries', description: 'Provisional entries; fragments remain marked.' },
    notes: ['A & B begin together.', 'Later entries: 日本語.'],
  }));
  piece.themes[0].previewSvg = '<svg xmlns="http://www.w3.org/2000/svg"><text>♯</text></svg>';
  piece.entries[1].variant = 'fragment';
  const encoded = encodeStructures([piece]);
  assert.match(encoded, /^v1\.[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeStructures(encoded), [piece]);
});

test('comparison payloads preserve up to three distinct structures', () => {
  const pieces = [1, 2, 3].map(number => compact({ id: `example-${number}` }));
  assert.deepEqual(decodeStructures(encodeStructures(pieces)), pieces.map(normalizeStructure));
  assert.throws(() => encodeStructures([]), /one to three/);
  assert.throws(() => encodeStructures([...pieces, compact({ id: 'example-4' })]), /one to three/);
  assert.throws(() => encodeStructures([compact(), compact()]), /different IDs/);
  assert.throws(() => decodeStructures(encodedEnvelope({ version: 1, pieces: [compact(), compact()] })), /different IDs/);
});

test('raw compact JSON is supported as a hand-authored structure parameter', () => {
  assert.deepEqual(decodeStructures(` \n${JSON.stringify(compact())}\n`), [normalizeStructure(compact())]);
  assert.throws(() => decodeStructures(JSON.stringify([compact()])), /piece object/);
  assert.throws(() => decodeStructures('{broken'), /not valid JSON/);
});

test('URL fragment state wins over query state without mutating the input URL', () => {
  const url = new URL('https://structures.example/?piece=published&view=normal&recording=performance');
  url.hash = new URLSearchParams({ structure: encodeStructures([compact()]), piece: 'custom-structure', entry: 'entry-2', view: 'slides' }).toString();
  const before = url.href;
  const { pieces, params } = readStructureUrl(url);
  assert.deepEqual(pieces, [normalizeStructure(compact())]);
  assert.equal(params.get('piece'), 'custom-structure');
  assert.equal(params.get('entry'), 'entry-2');
  assert.equal(params.get('view'), 'slides');
  assert.equal(params.get('recording'), 'performance');
  assert.equal(url.href, before);
  assert.equal(url.searchParams.has('structure'), false);
});

test('query input and ordinary catalog links remain supported', () => {
  const query = new URL('https://structures.example/');
  query.searchParams.set('structure', JSON.stringify(compact()));
  assert.equal(readStructureUrl(query).pieces[0].title, 'Two-theme sketch');
  const ordinary = readStructureUrl('https://structures.example/?piece=published&compare=other#diagrams');
  assert.deepEqual(ordinary.pieces, []);
  assert.equal(ordinary.params.get('piece'), 'published');
  assert.equal(ordinary.params.get('compare'), 'other');
});

test('duplicate and empty structure parameters produce explicit errors', () => {
  for (const suffix of ['?structure=x&structure=y', '#structure=x&structure=y', '?structure=x#structure=y']) {
    assert.throws(() => readStructureUrl(`https://structures.example/${suffix}`), /only one structure/);
  }
  assert.throws(() => readStructureUrl('https://structures.example/#structure='), /empty/);
});

test('invalid payload formats, versions, JSON and UTF-8 are rejected', () => {
  for (const value of ['', ' ', null, undefined]) assert.throws(() => decodeStructures(value), /empty/);
  assert.throws(() => decodeStructures('v2.abc'), /unsupported link version/);
  assert.throws(() => decodeStructures('abc'), /expected a v1/);
  for (const value of ['v1.', 'v1.=', 'v1.abc+', 'v1.a', 'v1.Zh']) {
    assert.throws(() => decodeStructures(value), /base64url/, value);
  }
  assert.throws(() => decodeStructures(`v1.${Buffer.from([255]).toString('base64url')}`), /UTF-8/);
  assert.throws(() => decodeStructures(`v1.${Buffer.from('not JSON').toString('base64url')}`), /not valid JSON/);
  assert.throws(() => decodeStructures(encodedEnvelope({ version: 2, pieces: [compact()] })), /envelope version/);
  assert.throws(() => decodeStructures(encodedEnvelope({ pieces: [compact()] })), /envelope version/);
  assert.throws(() => decodeStructures(encodedEnvelope({ version: 1, pieces: [] })), /one to three/);
});

test('the byte budget includes Unicode and the complete normalized envelope', () => {
  const piece = normalizeStructure(compact({ notes: '' }));
  const overhead = Buffer.byteLength(JSON.stringify({ version: 1, pieces: [piece] }));
  piece.notes = 'x'.repeat(MAX_STRUCTURE_BYTES - overhead);
  const value = encodeStructures([piece]);
  assert.equal(Buffer.from(value.slice(3), 'base64url').length, MAX_STRUCTURE_BYTES);
  assert.equal(decodeStructures(value)[0].notes, piece.notes);
  assert.throws(() => encodeStructures([{ ...piece, notes: `${piece.notes}x` }]), /32 KiB/);
  assert.throws(() => decodeStructures(JSON.stringify(compact({ notes: '🎼'.repeat(MAX_STRUCTURE_BYTES / 4) }))), /32 KiB/);
  assert.throws(() => decodeStructures(`v1.${'A'.repeat(Math.ceil(MAX_STRUCTURE_BYTES * 4 / 3) + 1)}`), /32 KiB/);
});

test('render resource limits reject extreme measures and entity counts', () => {
  assert.throws(() => normalizeStructure(compact({ totalBeats: 4097 * 4 })), /4096 measures/);
  assert.throws(() => normalizeStructure(compact({ meter: { beats: 1e-300, unit: 4 } })), /4096 measures/);
  assert.throws(() => normalizeStructure(compact({ meter: { beats: 65, unit: 4 } })), /valid meter/);
  assert.throws(() => normalizeStructure(compact({ voices: Array.from({ length: 33 }, (_, n) => ({ id: `v${n}` })) })), /voices may contain at most 32/);
  assert.throws(() => normalizeStructure(compact({ entries: Array.from({ length: 513 }, () => ({})) })), /entries may contain at most 512/);
});

test('malformed explicit fields are rejected rather than replaced by defaults', () => {
  for (const field of ['title', 'id', 'composer', 'meter', 'sources', 'recordings', 'sections']) {
    assert.throws(() => normalizeStructure(compact({ [field]: null })), Error, field);
  }
  assert.throws(() => normalizeStructure(compact({ schemaVersion: 2 })), /schemaVersion/);
  assert.throws(() => normalizeStructure(compact({ entries: [{ voice: 'absent', theme: 'a', start: 0, end: 4 }] })), /unknown voice/);
  assert.throws(() => normalizeStructure(compact({ entries: [{ voice: 'upper', theme: 'a', start: 3, end: 2 }] })), /boundaries/);
  for (const field of ['label', 'variant', 'notes']) {
    const piece = compact();
    piece.entries[0][field] = { unexpected: true };
    assert.throws(() => normalizeStructure(piece), /must be text/, field);
  }
  assert.throws(() => normalizeStructure(compact({ themes: [{ id: 'a', shortLabel: [] }] })), /must be text/);
  const cyclic = compact(); cyclic.self = cyclic;
  assert.throws(() => normalizeStructure(cyclic), /circular/);
});

test('explicit meter maps and source/recording metadata retain their schema behavior', () => {
  const piece = compact({
    totalBeats: 7,
    measures: [
      { number: 0, start: 0, end: 3, meter: { beats: 3, unit: 4 }, label: 'Pickup' },
      { number: 1, start: 3, end: 7, meter: { beats: 4, unit: 4 } },
    ],
    entries: [{ id: 'a1', voice: 'upper', theme: 'a', start: 0.5, end: 7 }],
    sources: [{ id: 'editor', title: 'An analytical source', url: 'https://example.org/' }],
    recordings: [{ id: 'example-performance', title: 'Performance', youtubeId: 'abcdefghijk', alignment: { status: 'unavailable', anchors: [] } }],
  });
  assert.deepEqual(decodeStructures(encodeStructures([piece])), [normalizeStructure(piece)]);
  piece.recordings[0].alignment.description = false;
  assert.throws(() => normalizeStructure(piece), /must be text/);
});
