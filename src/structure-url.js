import { validatePiece, measureCount, qPerBar } from './model.js';

// Keep links suitable for a classroom diagram, not a score-file transport.
export const MAX_STRUCTURE_BYTES = 32 * 1024;
const MAX_ENCODED_LENGTH = Math.ceil(MAX_STRUCTURE_BYTES * 4 / 3);
const LIMITS = { voices: 32, themes: 32, entries: 512, measures: 4096, sections: 256, sources: 64, recordings: 16 };
const encoder = new TextEncoder();
const fail = message => { throw new Error(`Invalid structure: ${message}`); };
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function boundedJson(value) {
  let json;
  try { json = JSON.stringify(value); } catch { fail('use JSON data without circular references.'); }
  if (typeof json !== 'string') fail('expected a JSON object.');
  if (encoder.encode(json).length > MAX_STRUCTURE_BYTES) fail('link data exceeds 32 KiB. Shorten it or use Open piece instead.');
  return json;
}
function textFields(object, fields, label, maximum = 4096) {
  for (const field of fields) {
    if (object[field] === undefined) continue;
    if (typeof object[field] !== 'string') fail(`${label}.${field} must be text.`);
    if (object[field].length > maximum) fail(`${label}.${field} is too long.`);
  }
}
function validMeter(meter, label) {
  if (!isObject(meter) || !Number.isFinite(meter.beats) || meter.beats <= 0 || meter.beats > 64 || ![1, 2, 4, 8, 16, 32].includes(meter.unit)) fail(`${label} needs a valid meter with at most 64 beats.`);
}

/** Fill authoring conveniences without changing the supplied object. */
export function normalizeStructure(input) {
  if (!isObject(input)) fail('expected a piece object.');
  // Clone JSON data, also rejecting nonserializable/oversized input early.
  const piece = JSON.parse(boundedJson(input));
  if (!isObject(piece)) fail('expected a piece object.');
  const defaults = { schemaVersion: 1, id: 'custom-structure', composer: 'Custom structure', meter: { beats: 4, unit: 4 }, sources: [], recordings: [], sections: [] };
  for (const [field, value] of Object.entries(defaults)) if (piece[field] === undefined) piece[field] = value;
  for (const [field, limit] of Object.entries(LIMITS)) {
    if (field === 'measures' && piece[field] === undefined) continue;
    if (!Array.isArray(piece[field])) fail(`${field} must be an array.`);
    if (piece[field].length > limit) fail(`${field} may contain at most ${limit} items.`);
    if (piece[field].some(item => !isObject(item))) fail(`${field} must contain objects.`);
  }
  for (const field of ['voices', 'themes']) {
    for (const item of piece[field]) if (item.label === undefined) item.label = item.id;
  }
  for (const [index, entry] of piece.entries.entries()) if (entry.id === undefined) entry.id = `entry-${index + 1}`;
  textFields(piece, ['id'], 'piece', 128);
  textFields(piece, ['title', 'composer', 'subtitle', 'form', 'key'], 'piece', 512);
  for (const field of ['voices', 'themes', 'entries', 'sources', 'recordings', 'sections']) {
    for (const item of piece[field]) textFields(item, ['id'], field, 128);
  }
  for (const voice of piece.voices) textFields(voice, ['label'], 'voice', 512);
  for (const theme of piece.themes) {
    textFields(theme, ['label', 'shortLabel', 'color'], 'theme', 512);
    textFields(theme, ['previewCaption'], 'theme');
    textFields(theme, ['previewSvg'], 'theme', MAX_STRUCTURE_BYTES);
  }
  for (const entry of piece.entries) {
    textFields(entry, ['voice', 'theme'], 'entry', 128);
    textFields(entry, ['label', 'variant', 'key', 'notes'], 'entry');
    if (entry.sourceIds !== undefined && (!Array.isArray(entry.sourceIds) || entry.sourceIds.length > LIMITS.sources || entry.sourceIds.some(id => typeof id !== 'string'))) fail('entry.sourceIds must be an array of source IDs.');
  }
  for (const source of piece.sources) textFields(source, ['title', 'author', 'license', 'url'], 'source');
  for (const section of piece.sections) textFields(section, ['label', 'type'], 'section');
  for (const recording of piece.recordings) {
    textFields(recording, ['title'], 'recording');
    if (isObject(recording.alignment)) {
      textFields(recording.alignment, ['description'], 'alignment');
      if (Array.isArray(recording.alignment.anchors) && recording.alignment.anchors.length > 4096) fail('a recording may contain at most 4096 timing anchors.');
    }
  }
  validMeter(piece.meter, 'piece');
  for (const measure of piece.measures || []) {
    validMeter(measure.meter, 'measure');
    textFields(measure, ['label'], 'measure', 512);
  }
  validatePiece(piece);
  const count = measureCount(piece);
  if (!Number.isFinite(qPerBar(piece)) || !Number.isFinite(count) || count > LIMITS.measures || piece.totalBeats > 1048576) fail('a URL structure may span at most 4096 measures.');
  boundedJson(piece);
  return piece;
}

function normalizePieces(pieces) {
  if (!Array.isArray(pieces) || pieces.length < 1 || pieces.length > 3) fail('a link must contain one to three pieces.');
  const normalized = pieces.map(normalizeStructure);
  if (new Set(normalized.map(piece => piece.id)).size !== normalized.length) fail('pieces in a link must have different IDs.');
  return normalized;
}
function base64Url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Create a portable, Unicode-safe payload. This is encoding, not encryption. */
export function encodeStructures(pieces) {
  const envelope = { version: 1, pieces: normalizePieces(pieces) };
  return `v1.${base64Url(encoder.encode(boundedJson(envelope)))}`;
}

/** Read a versioned payload, or a single compact JSON piece for hand-authored URLs. */
export function decodeStructures(value) {
  if (typeof value !== 'string' || !value.trim()) fail('the structure parameter is empty.');
  const trimmed = value.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    if (encoder.encode(trimmed).length > MAX_STRUCTURE_BYTES) fail('link data exceeds 32 KiB.');
    let input;
    try { input = JSON.parse(trimmed); } catch { fail('the structure parameter is not valid JSON.'); }
    const pieces = [normalizeStructure(input)];
    boundedJson({ version: 1, pieces });
    return pieces;
  }
  const version = /^v(\d+)\./.exec(trimmed);
  if (version && version[1] !== '1') fail(`unsupported link version v${version[1]}.`);
  if (!version) fail('expected a v1 link payload or a JSON piece.');
  const encoded = trimmed.slice(version[0].length);
  if (encoded.length > MAX_ENCODED_LENGTH) fail('link data exceeds 32 KiB.');
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) fail('the link payload is not valid base64url.');
  let bytes;
  try { bytes = Uint8Array.from(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0)); }
  catch { fail('the link payload is not valid base64url.'); }
  if (bytes.length > MAX_STRUCTURE_BYTES) fail('link data exceeds 32 KiB.');
  if (base64Url(bytes) !== encoded) fail('the link payload is not valid base64url.');
  let json;
  try { json = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { fail('the link payload is not valid UTF-8.'); }
  let envelope;
  try { envelope = JSON.parse(json); } catch { fail('the link payload is not valid JSON.'); }
  if (!isObject(envelope) || envelope.version !== 1) fail('unsupported or missing envelope version.');
  const pieces = normalizePieces(envelope.pieces);
  // Defaults also count toward the limit, making successful reads re-shareable.
  boundedJson({ version: 1, pieces });
  return pieces;
}

/** Merge query/fragment view parameters; fragments take precedence. No URL mutation. */
export function readStructureUrl(value) {
  const url = new URL(value);
  const query = new URLSearchParams(url.search);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const structures = [...query.getAll('structure'), ...fragment.getAll('structure')];
  if (structures.length > 1) fail('use only one structure parameter.');
  const params = new URLSearchParams(query);
  for (const [key, val] of fragment) params.set(key, val);
  return { pieces: structures.length ? decodeStructures(structures[0]) : [], params };
}
