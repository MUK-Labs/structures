// Read the analysis supplied by the author. A theme name or a prose note
// about a different entry is not evidence that this block is transformed.
const transformations = [
  { code: 'K', name: 'Krebs', gloss: 'retrograde', pattern: /\b(?:krebs|retrograde|retrograd|retr)\b/i },
  { code: 'U', name: 'Umkehrung', gloss: 'inversion', pattern: /\b(?:umkehrung|inversion|inverted|inv)\b/i },
  { code: 'Aug', combined: '+', name: 'Augmentation', pattern: /\b(?:augmentation|augmented|augmentiert|aug)\b/i },
  { code: 'Dim', combined: '−', name: 'Diminution', pattern: /\b(?:diminution|diminished|diminuiert|dim)\b/i },
];

export function entryTransformations(entry) {
  const text = [entry.variant, entry.label].filter(Boolean).join(' ')
    .replace(/_/g, ' ')
    .replace(/\b(?:krebsumkehrung|umkehrungskrebs|retrogradeinversion)\b/gi, 'Krebs Umkehrung')
    .replace(/\b(?:augmented|diminished|aug|dim)\.?\s+(?:unison|second|third|fourth|fifth|sixth|seventh|octave|triad|chord|\d+(?:st|nd|rd|th)?)\b/gi, '');
  const forms = transformations.filter(form => form.pattern.test(text));
  if (!forms.length) return null;
  const tentative = /\?|\b(?:possible|possibly|tentative|probable|probably|uncertain)\b/i.test(text);
  if (forms.length === 1) {
    const { code, name, gloss } = forms[0];
    return { code, name, gloss, tentative };
  }
  // Keep combined marks short enough for a single line on small blocks.
  const code = forms.map(form => form.combined || form.code).join('');
  const name = forms.map(form => form.name).join(' + ');
  return { code, name, tentative, combined: true };
}
