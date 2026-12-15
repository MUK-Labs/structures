// Read the analysis supplied by the author. A theme name or a prose note
// about a different entry is not evidence that this block is transformed.
const transformations = [
  { code: 'K', name: 'Krebs', gloss: 'retrograde', pattern: /\b(?:krebs|retrograde|retrograd|retr)\b/i },
  { code: 'U', name: 'Umkehrung', gloss: 'inversion', pattern: /\b(?:umkehrung|inversion|inverted|inv)\b/i },
  { code: 'Aug', combined: '+', name: 'Augmentation', pattern: /\b(?:augmentation|augmented|augmentiert|aug)\b/i },
  { code: 'Dim', combined: '−', name: 'Diminution', pattern: /\b(?:diminution|diminished|diminuiert|dim)\b/i },
];

// Keep uncertainty local, e.g. "Dux · augmentation?" has a definite role.
function descriptions(entry) {
  return [entry.variant, entry.label].filter(Boolean)
    .flatMap(value => String(value).replace(/_/g, ' ').split(/[,;·|]/));
}
const uncertain = /\?|\b(?:candidate|inferred|possible|possibly|tentative|probable|probably|provisional|uncertain)\b/i;

export function entryRole(entry) {
  const parts = descriptions(entry);
  const dux = parts.filter(text => /\bdux\b/i.test(text));
  // "Comes" can also be a verb. Avoid prose and generic subject/answer labels.
  const comes = parts.filter(text =>
    /\b(?:comes|answer)\b/i.test(text) &&
    !/\bcomes\s+(?:back|after|before|from|to|next|again)\b|\bsubject\s*(?:\/|and|or)\s*answer\b/i.test(text));
  if ((!dux.length && !comes.length) || (dux.length && comes.length)) return null;
  const [code, name, matches] = dux.length ? ['D', 'Dux', dux] : ['C', 'Comes', comes];
  return { code, name, tentative: matches.some(text => uncertain.test(text)) };
}

export function entryTransformations(entry) {
  const parts = descriptions(entry).map(part => part
    .replace(/\b(?:krebsumkehrung|umkehrungskrebs|retrogradeinversion)\b/gi, 'Krebs Umkehrung')
    .replace(/\b(?:augmented|diminished|aug|dim)\.?\s+(?:unison|second|third|fourth|fifth|sixth|seventh|octave|triad|chord|\d+(?:st|nd|rd|th)?)\b/gi, ''));
  const forms = transformations.filter(form => parts.some(part => form.pattern.test(part)));
  if (!forms.length) return null;
  const tentative = parts.some(part => uncertain.test(part) && forms.some(form => form.pattern.test(part)));
  if (forms.length === 1) {
    const { code, name, gloss } = forms[0];
    return { code, name, gloss, tentative };
  }
  // Keep combined marks short enough for a single line on small blocks.
  const code = forms.map(form => form.combined || form.code).join('');
  const name = forms.map(form => form.name).join(' + ');
  return { code, name, tentative, combined: true };
}
