import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { readPieces } from './catalog.mjs';
import { timingTasks } from './timing-checklist.mjs';
import { analysisLabel, measureCount, recordingUrl } from '../src/model.js';
import { hasPlayableEntries } from '../src/player.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const plural = (count, noun) => `${count} ${noun}${count === 1 ? '' : 's'}`;
const parameters = (piece, recording) => new URLSearchParams({ piece: piece.id, recording: recording.id });

/** Use published playback coverage, never drafts stored in one student's browser. */
export function studentTimingTasks(pieces) {
  const { pending, missing } = timingTasks(pieces);
  const initial = [], alternatives = [], unsupported = [];
  for (const task of pending) {
    if (!/^[A-Za-z0-9_-]{11}$/.test(task.recording.youtubeId ?? '')) unsupported.push(task);
    else (hasPlayableEntries(task.piece) ? alternatives : initial).push(task);
  }
  return { initial, alternatives, unsupported, missing };
}

function renderTask({ piece, recording }) {
  const query = escape(parameters(piece, recording));
  const cue = recording.cueStartSeconds;
  const cueLabel = Number.isFinite(cue) && cue > 0
    ? `Starts near ${Math.floor(cue / 60)}:${String(Math.floor(cue % 60)).padStart(2, '0')} · the player jumps there when loaded.`
    : 'Find the first displayed bar before tapping.';
  const kind = analysisLabel(piece) || 'Complete diagram';
  const search = [piece.composer, piece.title, piece.subtitle, piece.key, recording.performer, recording.title].filter(Boolean).join(' ');
  return `<li class="timing-task" data-search="${escape(search)}">
        <div class="task-info">
          <h3>${escape(piece.title)}</h3>
          ${piece.subtitle ? `<p class="task-subtitle">${escape(piece.subtitle)}</p>` : ''}
          <p class="task-meta"><span>${escape(kind)}</span><span>${plural(measureCount(piece), 'bar')} in the diagram</span></p>
          <p class="task-performer">${escape(recording.performer || recording.title)}</p>
          ${recording.scope ? `<p class="task-scope">${escape(recording.scope)}</p>` : ''}
          <p class="task-cue">${escape(cueLabel)}</p>
        </div>
        <div class="task-actions">
          <a class="task-start" href="./timing.html?${query}" aria-label="${escape(`Time ${piece.title} — ${recording.performer || recording.title}`)}">Start timing <span aria-hidden="true">→</span></a>
          <a href="./?${query}">View diagram</a>
          <a href="${escape(recordingUrl(recording, cue))}" target="_blank" rel="noopener noreferrer">Listen to recording ↗</a>
        </div>
      </li>`;
}

function renderGroups(tasks) {
  const groups = new Map();
  for (const task of tasks) {
    const composer = task.piece.composer;
    if (!groups.has(composer)) groups.set(composer, []);
    groups.get(composer).push(task);
  }
  return [...groups].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([composer, items]) => `<section class="composer-group" data-task-group>
      <h2>${escape(composer)} <span class="group-count">${plural(new Set(items.map(item => item.piece.id)).size, 'piece')}</span></h2>
      <ul class="task-list">${items.sort((a, b) => a.piece.id.localeCompare(b.piece.id, 'en', { numeric: true })).map(renderTask).join('\n')}</ul>
    </section>`).join('\n');
}

export function renderTimingPage(pieces) {
  const { initial, alternatives, unsupported, missing } = studentTimingTasks(pieces);
  const count = new Set(initial.map(task => task.piece.id)).size;
  const otherCount = alternatives.length;
  return `<!doctype html>
<!-- Generated from data/pieces by scripts/timing-page.mjs. Edit the generator, not this file. -->
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="description" content="Help time the Structures collection. Choose an untimed fugue or counterpoint piece and tap its barlines while listening.">
  <title>Pieces to time — Structures</title>
  <link rel="icon" href="./favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="./src/styles.css">
  <link rel="stylesheet" href="./src/timing-list.css">
  <script type="module" src="./src/timing-list.js"></script>
</head>
<body class="timing-list-page">
  <a href="#pieces-to-time" class="skip-link">Skip to the pieces</a>
  <header class="site-header">
    <a class="brand" href="./"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span>Structures<span class="brand-note">Help time the collection</span></a>
    <a href="./">Explore the diagrams</a>
  </header>
  <main>
    <div class="contribute-heading">
      <p class="eyebrow">A listening project · MUK Labs</p>
      <h1>Give these pieces a pulse.</h1>
      <p>Help connect the diagrams to their recordings. Choose a fugue or another counterpoint piece, follow the score, and mark the barlines as you listen.</p>
      <p class="pending-count"><strong>${plural(count, 'piece')}</strong> awaiting ${count === 1 ? 'its' : 'their'} first timing${otherCount ? ` <span>· ${plural(otherCount, 'alternative recording')} below</span>` : ''}</p>
    </div>
    <ol class="contribution-steps" aria-label="How to contribute">
      <li><strong>Choose a piece</strong><p>Open its diagram to see the score span and sources. “Start timing” selects the exact piece and recording.</p></li>
      <li><strong>Listen and tap</strong><p>Load the recording. Press <kbd>Space</kbd> at each bar start, then once at the end of the displayed score. Excerpts only need the bars shown.</p></li>
      <li><strong>Send your timing</strong><p>Choose “Finish &amp; review”, then “Download piece JSON”. Send that file to your teacher so it can be added to the collection.</p></li>
    </ol>
    <p class="contribution-note">Drafts save in your browser. Downloading a file or using it in your diagram does not submit it. This list updates after timings are added to the published collection.</p>
    <div class="task-filter" hidden>
      <label for="task-search">Find a piece or performer<input id="task-search" type="search" placeholder="Try Bartók, Shostakovich, Op. 35…" autocomplete="off"></label>
      <p id="filter-count" role="status" aria-live="polite"></p>
    </div>
    <div id="pieces-to-time" tabindex="-1" aria-label="Pieces awaiting their first timing">
      ${initial.length ? renderGroups(initial) : `<p class="empty-list">${missing.length || unsupported.length ? 'No recordings are ready for a first timing. See the sources still needed below.' : 'All available pieces have a playable timing map. Thank you!'}</p>`}
    </div>
    ${otherCount ? `<details id="alternative-recordings" class="alternative-recordings">
      <summary>Other recordings to time <span class="group-count">${otherCount}</span></summary>
      <p>These pieces already have timing for another performance. An additional recording needs its own barline marks.</p>
      ${renderGroups(alternatives)}
    </details>` : ''}
    <p id="no-matches" class="empty-list" hidden>No matching pieces. Try a composer, title or performer.</p>
    ${missing.length || unsupported.length ? `<details class="other-sources"><summary>Pieces awaiting a supported recording</summary><p>The timing tool currently supports YouTube recordings. These need a suitable source before students can tap barlines here.</p><ul>${[...new Map([...missing, ...unsupported.map(task => task.piece)].map(piece => [piece.id, piece])).values()].map(piece => `<li><a href="./?piece=${escape(encodeURIComponent(piece.id))}">${escape(piece.composer)} · ${escape(piece.title)}</a></li>`).join('')}</ul></details>` : ''}
  </main>
  <footer><span>Structures <span aria-hidden="true">/</span> MUK Labs</span><a href="https://github.com/MUK-Labs/structures/blob/main/docs/barline-timing.md">Timing instructions</a><a href="https://github.com/MUK-Labs/structures/blob/main/docs/manual-timing.md">Repository checklist</a></footer>
</body>
</html>
`.replace(/[\t ]+$/gm, '');
}

export async function generateTimingPage() {
  const pieces = (await readPieces()).map(({ piece }) => piece);
  await writeFile(new URL('../manual-timing.html', import.meta.url), renderTimingPage(pieces));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await generateTimingPage();
