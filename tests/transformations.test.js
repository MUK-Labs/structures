import test from 'node:test';
import assert from 'node:assert/strict';
import { entryTransformations } from '../src/transformations.js';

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
