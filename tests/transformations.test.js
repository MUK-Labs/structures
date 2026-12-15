import test from 'node:test';
import assert from 'node:assert/strict';
import { entryRole, entryTransformations } from '../src/transformations.js';

test('explicit roles work in existing variants and labels, including provisional answers', () => {
  for (const [entry, code, name, tentative] of [
    [{label:'Dux A'}, 'D', 'Dux', false],
    [{variant:'comes · altered continuation'}, 'C', 'Comes', false],
    [{label:'Answer · diminished tail'}, 'C', 'Comes', false],
    [{variant:'Partial answer tail'}, 'C', 'Comes', false],
    [{variant:'Dux candidate'}, 'D', 'Dux', true],
    [{variant:'Partial Comes head (inferred)'}, 'C', 'Comes', true],
    [{label:'Comes?'}, 'C', 'Comes', true],
  ]) assert.deepEqual(entryRole(entry), {code, name, tentative});
  for (const label of ['S','A','C','D','Subject / answer','Subject and answer','Dux or Comes',
    'theme comes back','Comesque','tonic level','sequential motive']) {
    assert.equal(entryRole({label, notes:'The Dux returns later.'}), null, label);
  }
});

test('role and transformation can be qualified independently on one entry', () => {
  const first = {variant:'Dux · augmentation?'};
  assert.equal(entryRole(first).tentative, false);
  assert.equal(entryTransformations(first).tentative, true);
  const second = {label:'Comes candidate', variant:'Umkehrung'};
  assert.equal(entryRole(second).tentative, true);
  assert.equal(entryTransformations(second).tentative, false);
});

test('German, English and existing catalog annotations use the same transformation codes', () => {
  for (const [expected, variants] of [
    ['K', ['Krebs', 'Retrograde']],
    ['U', ['Umkehrung', 'inversion', 'inverted, partial', 'S-inv', 'INV.']],
    ['Aug', ['Augmentation', 'free augmentation', 'augmented', 'S-aug']],
    ['Dim', ['Diminution', 'diminished tail', 'dim.']],
    ['KU', ['Krebsumkehrung', 'retrograde inversion', 'inverted retrograde']],
    ['U+', ['inversion and augmentation', 'Augmented Umkehrung']],
    ['K−', ['retrograde in diminution']],
  ]) {
    for (const variant of variants) assert.equal(entryTransformations({variant}).code, expected, variant);
  }
  assert.equal(entryTransformations({label:'Inversion', variant:'inverted'}).code, 'U');
  assert.equal(entryTransformations({label:'Krebs?', variant:'inverted'}).code, 'KU');
  for (const variant of ['possible diminution', 'partial diminution?', 'Krebs?']) {
    assert.equal(entryTransformations({variant}).tentative, true);
  }
});

test('ordinary entries, interval descriptions and discussion in notes stay unmarked', () => {
  for (const variant of [undefined, 'R', 'Dux', 'Comes', 'shorter', 'diminished fifth', 'augmented 2nd',
    'invented', 'inversional symmetry', 'Augusta', 'diminished seventh chord']) {
    assert.equal(entryTransformations({variant, label:'Subject', notes:'Later appears in inversion'}), null);
  }
});
