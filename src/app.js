import { validatePiece, themeColor, analysisLabel, qPerBar, measureCount, measureAtIndex, formatPosition, formatTime, safeUrl, recordingUrl } from './model.js';
import { SegmentPlayer, getClipBounds, canPlayEntry, hasPlayableEntries, playbackStatus } from './player.js';
import { loadTimingOverrides, hasTimingOverride } from './timing-storage.js';
import { normalizeStructure, encodeStructures, readStructureUrl } from './structure-url.js';
import { entryRole, entryTransformations } from './transformations.js?v=entry-roles';

const $ = id => document.getElementById(id);
const state = { catalog: [], pieces: [], cache: new Map(), localIds: new Set(), selected: null, recordingId: null, zoom: 1, hiddenThemes: new Map(), player: null, playing: false, loadToken: 0, compareToken: 0, present: false, shareError: null };
const node = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
const status = (message = '', error = false) => { $('app-status').textContent = message; $('app-status').classList.toggle('error', error); };
function selectedRecording() { return state.selected?.piece.recordings.find(r => r.id === state.recordingId) || state.selected?.piece.recordings[0] || null; }
function labelTheme(theme) { return theme.label || theme.id; }
function shortTheme(theme) { return theme.shortLabel || ({subject:'S', 'subject-2':'S2','subject-3':'S3','countersubject-1':'CS1','countersubject-2':'CS2','countersubject-3':'CS3'})[theme.id] || theme.label || theme.id; }
function previewImage(theme, className = '') {
  if (typeof theme.previewSvg !== 'string' || !/<svg[\s>]/.test(theme.previewSvg)) return null;
  const img = node('img', className);
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(theme.previewSvg)}`;
  img.alt = `${labelTheme(theme)} — ${theme.previewCaption || 'notation of the first occurrence'}`;
  return img;
}
function entryLabel(piece, entry, {role, form}) {
  const theme = piece.themes.find(t => t.id === entry.theme), voice = piece.voices.find(v => v.id === entry.voice);
  const labels = [...new Set([labelTheme(theme), voice.label])].join(', ');
  const details = [entry.variant];
  if ((role || form) && entry.label && entry.label !== entry.variant && entry.label !== theme.label) details.push(entry.label);
  if (role && !details.some(text => text?.toLowerCase().includes(role.name.toLowerCase()))) details.push(role.name);
  return [labels, `${formatPosition(piece, entry.start)} to ${formatPosition(piece, entry.end)}`, ...details].filter(Boolean).join(', ');
}
function entryKey(annotations) {
  const roles = new Map(), forms = new Map();
  for (const { role, form } of annotations) {
    if (role) roles.set(role.code, role);
    if (form) forms.set(form.code, form);
  }
  if (!roles.size && !forms.size) return null;
  const key = node('div', 'transformation-key');
  function add(code, text, style = 'transformation-code') {
    const item = node('span');
    item.append(node('span', style, code), node('span', '', text));
    key.append(item);
  }
  for (const code of ['D', 'C']) {
    if (roles.has(code)) add(code, roles.get(code).name, 'role-code');
  }
  for (const form of forms.values()) {
    add(form.code, form.gloss ? `${form.name} (${form.gloss})` : form.name);
  }
  if (annotations.some(({role, form}) => role?.tentative || form?.tentative)) add('?', 'Tentative');
  return key;
}
function appendEntryLabel(button, theme, {role, form}) {
  const label = node('span', 'entry-label', shortTheme(theme));
  if (!role && !form) {
    if (label.textContent.length === 1) button.classList.add('single-letter');
    button.append(label);
    return;
  }
  button.classList.add('annotated');
  const caption = node('span', 'entry-caption');
  if (role) {
    caption.classList.add('has-role');
    if (role.code === 'D' && !role.tentative && label.textContent.length === 1) caption.classList.add('short-dux');
    if (role.tentative) caption.classList.add('tentative-role');
    const identity = node('span', 'entry-identity');
    const suffix = role.tentative ? '?' : '';
    identity.append(label, node('span', 'role-code', role.code + suffix), node('span', 'role-name', role.name + suffix));
    caption.append(identity);
  } else caption.append(label);
  if (form) {
    caption.classList.add('has-form');
    const suffix = form.tentative ? '?' : '';
    if (form.code.length === 1) caption.classList.add('brief');
    caption.append(node('span', 'transformation-code', form.code + suffix));
    if (!form.combined) caption.append(node('span', 'transformation-name', form.name + suffix));
  }
  button.append(caption);
}
function getPlayer() {
  if (state.player) return state.player;
  state.player = new SegmentPlayer({
    container: $('youtube-player'),
    onStatus: ({message, type}) => { $('player-status').textContent = message; $('player-status').className = `player-status ${type || ''}`; },
    onTime: ({beat}) => {
      document.querySelectorAll('.playhead').forEach(el => {
        const piece = state.pieces.find(p => p.id === el.dataset.piece);
        if (!piece || piece.id !== state.selected?.piece.id || !Number.isFinite(beat)) { el.hidden = true; return; }
        const labelWidth = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--label-width')) || 84;
        el.style.left = `calc(${labelWidth}px + (100% - ${labelWidth}px) * ${Math.max(0, Math.min(1, beat / piece.totalBeats))})`;
        el.hidden = false;
      });
    },
    onState: value => { state.playing = value === 'playing'; $('pause').disabled = !['playing','loading'].includes(value); if (value === 'ended') $('play-entry').textContent = 'Replay entry'; }
  });
  return state.player;
}
function stopPlayer() {
  state.player?.stop(); state.playing = false;
  $('pause').disabled = true;
  document.querySelectorAll('.playhead').forEach(el => el.hidden = true);
}
async function playSelected() {
  if (!state.selected) return;
  const recording = selectedRecording();
  if (!recording || !canPlayEntry(recording, state.selected.entry)) { refreshRecording(); return; }
  hideTooltip();
  $('play-entry').textContent = 'Replay entry';
  try { await getPlayer().play(recording, state.selected.entry, {loop:$('loop').checked}); }
  catch (error) { $('player-status').textContent = error.message || 'The recording could not be started.'; }
}
function selectEntry(piece, entry, play = false, update = true) {
  if (state.selected?.piece.id !== piece.id) { stopPlayer(); state.recordingId = (piece.recordings.find(r => canPlayEntry(r, entry)) || piece.recordings[0])?.id || null; }
  else if (state.selected?.entry.id !== entry.id) stopPlayer();
  state.selected = {piece, entry};
  const theme = piece.themes.find(t => t.id === entry.theme), voice = piece.voices.find(v => v.id === entry.voice);
  document.querySelectorAll('.entry').forEach(button => { const yes = button.dataset.piece === piece.id && button.dataset.entry === entry.id; button.classList.toggle('selected', yes); button.setAttribute('aria-pressed', String(yes)); });
  $('detail-title').textContent = [...new Set([labelTheme(theme), voice.label])].join(' · ');
  $('detail-position').textContent = `${formatPosition(piece, entry.start)} – ${formatPosition(piece, entry.end)}${entry.key ? ` · ${entry.key}` : ''}${entry.variant ? ` · ${entry.variant}` : ''}`;
  $('detail-preview').replaceChildren();
  const img = previewImage(theme);
  if (img) $('detail-preview').append(img);
  else $('detail-preview').append(node('span','preview-missing','No notation preview is included for this theme.'));
  const musicalNote = /^(End includes|Source endpoint|Source end|The source end)/i.test(entry.notes || '') ? '' : entry.notes;
  $('detail-note').textContent = [theme.previewCaption, musicalNote].filter(Boolean).join(' ');
  $('play-entry').textContent = 'Play entry';
  $('player-status').textContent = '';
  const recordingSelect = $('recording-select');
  recordingSelect.replaceChildren();
  for (const recording of piece.recordings) { const option = node('option','',recording.title); option.value = recording.id; recordingSelect.append(option); }
  recordingSelect.value = state.recordingId || '';
  recordingSelect.disabled = !piece.recordings.length;
  refreshRecording();
  if (update) updateUrl();
  if (play) void playSelected();
}
function refreshRecording() {
  const recording = selectedRecording();
  let bounds = null;
  try { bounds = recording && state.selected ? getClipBounds(recording, state.selected.entry) : null; } catch {}
  $('play-entry').disabled = !bounds;
  $('clip-time').textContent = bounds ? `${formatTime(bounds.startSeconds)} – ${formatTime(bounds.endSeconds)}` : '';
  $('alignment-note').textContent = hasTimingOverride(state.selected?.piece, recording) ? 'Estimated timing · saved in this browser' : recording?.alignment?.status === 'source-aligned' ? 'Source-aligned · interpolated between anchors' : recording?.alignment?.status === 'estimated' ? 'Estimated timing' : recording ? 'Manual timing needed' : 'No recording linked';
  const url = recordingUrl(recording, bounds?.startSeconds);
  const link = $('youtube-link');
  link.hidden = !url;
  link.textContent = recording?.youtubeId ? 'Open on YouTube' : 'Open recording';
  if (url) link.href = url;
  else link.removeAttribute('href');
  const timingLink = $('timing-link');
  timingLink.hidden = !recording || state.localIds.has(state.selected?.piece.id);
  if (!timingLink.hidden) {
    const timingUrl = new URL('./timing.html', location.href);
    timingUrl.searchParams.set('piece', state.selected.piece.id);
    timingUrl.searchParams.set('recording', recording.id);
    timingLink.href = timingUrl.href;
  } else timingLink.removeAttribute('href');
  // Untimed sources are links only: do not imply that a video can be loaded
  // or that a click on the diagram will play a synchronized excerpt.
  $('youtube-player').hidden = !bounds;
  $('loop').disabled = !bounds;
  const listeningNote = document.querySelector('.listening-note');
  if (listeningNote) listeningNote.hidden = !bounds;
  if (!bounds) $('player-status').textContent = !recording
    ? 'Analysis only: no recording is linked to this piece yet.'
    : recording.alignment.status === 'unavailable'
      ? 'Manual timing needed. Open the recording to listen; entry playback is not synchronized yet.'
      : 'This entry extends beyond the available recording alignment. Open the recording to listen.';
}
function showTooltip(button, piece, entry) {
  const tooltip = $('theme-tooltip'), theme = piece.themes.find(t => t.id === entry.theme);
  tooltip.replaceChildren(node('strong','',labelTheme(theme)), node('p','',`${formatPosition(piece, entry.start)} · ${piece.voices.find(v => v.id === entry.voice).label}`));
  const img = previewImage(theme);
  if (img) tooltip.append(img);
  const variant = [entry.label !== theme.label ? entry.label : '', entry.variant].filter(Boolean)
    .filter((label, index, labels) => labels.findIndex(value => value.toLowerCase() === label.toLowerCase()) === index);
  if (variant.length) tooltip.append(node('p','',variant.join(' · ')));
  tooltip.append(node('p','preview-caption',theme.previewCaption || 'First occurrence; later entries may differ.'));
  tooltip.hidden = false;
  const rect = button.getBoundingClientRect();
  const box = tooltip.getBoundingClientRect();
  tooltip.style.left = `${Math.min(Math.max(12, rect.left + rect.width/2 - box.width/2), innerWidth - box.width - 12)}px`;
  tooltip.style.top = `${rect.top >= box.height + 15 ? rect.top-box.height-10 : Math.min(rect.bottom+10, innerHeight-box.height-12)}px`;
  button.setAttribute('aria-describedby', 'theme-tooltip');
}
function hideTooltip() { $('theme-tooltip').hidden = true; document.querySelectorAll('[aria-describedby="theme-tooltip"]').forEach(el=>el.removeAttribute('aria-describedby')); }
function keyboardEntry(event, piece, entry) {
  const voiceIndex = piece.voices.findIndex(v => v.id === entry.voice);
  const visible = piece.entries.filter(e => !state.hiddenThemes.get(piece.id)?.has(e.theme));
  let target;
  if (['ArrowLeft','ArrowRight'].includes(event.key)) {
    const entries = visible.filter(e=>e.voice===entry.voice).sort((a,b)=>a.start-b.start);
    const index = entries.findIndex(e=>e.id===entry.id);
    target = entries[index+(event.key==='ArrowLeft' ? -1 : 1)];
  } else if (['ArrowUp','ArrowDown'].includes(event.key)) {
    const voice = piece.voices[voiceIndex+(event.key==='ArrowUp' ? -1 : 1)];
    if (voice) target = visible.filter(e=>e.voice===voice.id).sort((a,b)=>Math.abs(a.start-entry.start)-Math.abs(b.start-entry.start))[0];
  } else return;
  event.preventDefault();
  if (target) document.querySelector(`.entry[data-piece="${CSS.escape(piece.id)}"][data-entry="${CSS.escape(target.id)}"]`)?.focus();
}
function tickStep(piece) { const count=measureCount(piece); const width=$('diagrams').clientWidth*state.zoom; const target=Math.max(3, Math.floor((width-84)/65)); return [1,2,4,5,8,10,16,20,25,32,50].find(s=>count/s<=target) || Math.ceil(count/target); }
function renderPiece(piece, index) {
  const card = node('section','piece-card'); card.dataset.piece = piece.id;
  const head=node('div','piece-head'), titleGroup=node('div');
  titleGroup.append(node('p','composer-line',piece.composer), node('h1','',piece.title));
  const meta=node('div','piece-meta');
  const coverage=additionalAnalysisLabel(piece), subtitle=String(piece.subtitle||'');
  const countedBars=piece.measures?.filter(m=>m.number>0&&!m.sourceDontCount).length;
  const extraBars=piece.measures?.filter(m=>m.number===0||m.sourceDontCount).map(m=>m.label?.toLowerCase()||(m.number===0?'pickup':'unnumbered bar'))||[];
  const barSummary=extraBars.length?`${countedBars} bars + ${extraBars.join(' + ')}`:`${measureCount(piece)} bars`;
  const rowCount = piece.analysis?.coverage === 'formal-outline' ? `${piece.voices.length} thematic ${piece.voices.length === 1 ? 'row' : 'rows'}` : `${piece.voices.length} ${piece.voices.length === 1 ? 'voice' : 'voices'}`;
  [subtitle, piece.form, rowCount, barSummary, coverage, playbackLabel(playbackStatus(piece))].filter(Boolean).forEach(v=>meta.append(node('span','',v)));
  titleGroup.append(meta); head.append(titleGroup);
  if(index){const remove=node('button','remove-compare','Remove');remove.type='button';remove.addEventListener('click',()=>removeComparison(piece.id));head.append(remove);}
  card.append(head);
  const legend=node('div','legend');
  for(const [i,theme] of piece.themes.entries()){
    const button=node('button');button.type='button';button.style.setProperty('--theme-color',themeColor(theme,i));button.setAttribute('aria-pressed',String(!state.hiddenThemes.get(piece.id)?.has(theme.id)));button.setAttribute('aria-label',`Show ${labelTheme(theme)}`);
    const short=shortTheme(theme), label=labelTheme(theme);
    button.append(node('span','legend-swatch'),node('span','',short===label?label:`${short} · ${label}`));
    button.addEventListener('click',()=>{const hidden=state.hiddenThemes.get(piece.id)||new Set();if(hidden.has(theme.id))hidden.delete(theme.id);else hidden.add(theme.id);state.hiddenThemes.set(piece.id,hidden);hideTooltip();renderDiagrams();});
    legend.append(button);
  }
  legend.append(node('span','legend-hint',hasPlayableEntries(piece)?'Hover to inspect · click to listen':'Hover or focus to inspect'));card.append(legend);
  const annotations = new Map(piece.entries.map(entry => [entry, {
    role: entryRole(entry), form: entryTransformations(entry)
  }]));
  const visible = piece.entries.filter(entry => !state.hiddenThemes.get(piece.id)?.has(entry.theme));
  const key = entryKey(visible.map(entry => annotations.get(entry)));
  if (key) legend.append(key);
  const scroll=node('div','timeline-scroll'), timeline=node('div','timeline');timeline.style.setProperty('--timeline-width',`${state.zoom*100}%`);
  const axis=node('div','axis-row');axis.append(node('div','axis-label','Bar'));
  const axisTrack=node('div','axis-track'), step=tickStep(piece), bars=measureCount(piece);
  const ticks=[];for(let m=1;m<=bars;m+=step)ticks.push(m);if(bars-ticks.at(-1)>step*.65)ticks.push(bars);
  ticks.forEach(m=>{const measure=measureAtIndex(piece,m-1);const t=node('span','axis-tick',measure.label||String(measure.number));t.style.left=`${measure.start/piece.totalBeats*100}%`;axisTrack.append(t);});axis.append(axisTrack);timeline.append(axis);
  for(const voice of piece.voices){
    const row=node('div','voice-row');row.append(node('div','voice-label',voice.label));
    const track=node('div','voice-track');track.style.setProperty('--grid-size',`${qPerBar(piece)*step/piece.totalBeats*100}%`);
    if(piece.measures){track.style.background='none';for(const m of ticks){const line=node('span','measure-grid');line.style.left=`${measureAtIndex(piece,m-1).start/piece.totalBeats*100}%`;track.append(line);}}
    const voiceEntries=piece.entries.filter(e=>e.voice===voice.id).sort((a,b)=>a.start-b.start||a.end-b.end), laneEnds=[], lanes=new Map();
    for(const e of voiceEntries){let lane=laneEnds.findIndex(end=>end<=e.start+1e-7);if(lane===-1)lane=laneEnds.length;laneEnds[lane]=e.end;lanes.set(e.id,lane);}
    if(laneEnds.length>1){row.style.minHeight=track.style.minHeight=`${laneEnds.length*38+24}px`;}
    for(const entry of voiceEntries){
      const theme=piece.themes.find(t=>t.id===entry.theme), themeIndex=piece.themes.indexOf(theme);
      const button=node('button','entry');button.type='button';button.dataset.piece=piece.id;button.dataset.entry=entry.id;
      button.style.left=`${entry.start/piece.totalBeats*100}%`;button.style.width=`${(entry.end-entry.start)/piece.totalBeats*100}%`;button.style.setProperty('--theme-color',themeColor(theme,themeIndex));
      if(laneEnds.length>1)button.style.top=`${12+lanes.get(entry.id)*38}px`;
      button.setAttribute('aria-label',entryLabel(piece,entry,annotations.get(entry)));button.setAttribute('aria-pressed',String(state.selected?.piece.id===piece.id&&state.selected?.entry.id===entry.id));
      if(button.getAttribute('aria-pressed')==='true')button.classList.add('selected');
      if(state.hiddenThemes.get(piece.id)?.has(theme.id))button.classList.add('theme-hidden');
      if(/inc|fragment|partial/i.test(`${entry.variant||''} ${entry.label||''}`))button.classList.add('fragment');
      if((entry.end-entry.start)/piece.totalBeats*($('diagrams').clientWidth-84)*state.zoom<22)button.classList.add('short');
      appendEntryLabel(button, theme, annotations.get(entry));
      button.addEventListener('click',()=>selectEntry(piece,entry,true));
      button.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')showTooltip(button,piece,entry);});button.addEventListener('pointerleave',hideTooltip);
      button.addEventListener('focus',()=>showTooltip(button,piece,entry));button.addEventListener('blur',hideTooltip);button.addEventListener('keydown',event=>keyboardEntry(event,piece,entry));
      track.append(button);
    }
    row.append(track);timeline.append(row);
  }
  if($('section-toggle').checked&&(piece.sections||[]).length){
    for(const type of [...new Set(piece.sections.map(s=>s.type||'structure'))]){
      const row=node('div','section-row');row.append(node('div','section-label',type==='pedal'?'Pedal':'Form'));const track=node('div','section-track');
      const laneEnds=[];
      for(const section of piece.sections.filter(s=>(s.type||'structure')===type).sort((a,b)=>a.start-b.start)){let lane=laneEnds.findIndex(end=>end<=section.start);if(lane<0)lane=laneEnds.length;laneEnds[lane]=section.end;const mark=node('div','section',section.label);mark.style.top=`${lane*27}px`;mark.style.left=`${section.start/piece.totalBeats*100}%`;mark.style.width=`${(section.end-section.start)/piece.totalBeats*100}%`;mark.setAttribute('title',`${section.label}: ${formatPosition(piece,section.start)} – ${formatPosition(piece,section.end)}`);track.append(mark);}
      track.style.height=`${laneEnds.length*27}px`;row.append(track);timeline.append(row);
    }
  }
  const playhead=node('div','playhead');playhead.dataset.piece=piece.id;playhead.hidden=true;timeline.append(playhead);scroll.append(timeline);scroll.addEventListener('scroll',hideTooltip,{passive:true});card.append(scroll);
  card.append(node('p','diagram-note',state.pieces.length>1?'Each diagram fits its displayed score span; widths show relative duration.':piece.analysis?.coverage==='formal-outline'?'Rows follow thematic families. Blocks show formal regions, which may contain several statements or transformations.':piece.analysis?.coverage==='selected-entries'?'Only selected entries are shown; unmarked passages have not been classified.':piece.analysis?.coverage==='exposition'?'This diagram covers the exposition excerpt only.':'Unmarked stretches may contain free counterpoint or thematic fragments.'));
  return card;
}
function renderDiagrams(){
  hideTooltip();document.body.classList.toggle('comparison-mode',state.pieces.length>1);
  $('diagrams').replaceChildren(...state.pieces.map(renderPiece));renderSources();
}
function renderSources(){
  const content=$('sources-content');content.replaceChildren();
  for(const piece of state.pieces){
    content.append(node('p','source-heading',`${piece.composer} · ${piece.title}`));
    if(piece.analysis)content.append(node('p','',piece.analysis.description));
    if(piece.notes)content.append(node('p','',Array.isArray(piece.notes)?piece.notes.join(' '):piece.notes));
    const list=node('ul');
    for(const source of piece.sources){const item=node('li');const url=safeUrl(source.url);if(url){const a=node('a','',source.title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';item.append(a);}else item.append(document.createTextNode(source.title));if(source.author)item.append(document.createTextNode(` — ${source.author}`));if(source.license)item.append(document.createTextNode(` (${source.license})`));list.append(item);}content.append(list);
    for(const recording of piece.recordings){if(recording.alignment?.description)content.append(node('p','',`${recording.title}: ${recording.alignment.description}`));}
    const download=node('button','quiet','Download piece JSON');download.type='button';download.addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(piece,null,2)],{type:'application/json'}));const a=node('a');a.href=url;a.download=`${piece.id}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});content.append(download);
  }
  content.append(node('p','','Each piece identifies its analytical source or score-derived method and coverage. Selected-entry maps do not claim a complete thematic inventory. Thematic-form maps follow formal regions rather than individual voice entries. The notation preview shows the cited theme excerpt; it does not automatically change to match the clicked entry’s transposition or transformation. YouTube clips play the whole texture, with timing interpolated between the source’s synchronization anchors.'));
}
function additionalAnalysisLabel(piece){
  const label=analysisLabel(piece), text=`${piece.title} ${piece.subtitle||''}`.toLowerCase();
  if(piece.analysis?.coverage==='exposition'&&text.includes('exposition'))return '';
  if(piece.analysis?.coverage==='selected-entries'&&text.includes('selected'))return '';
  if(piece.analysis?.coverage==='formal-outline'&&text.includes('thematic form'))return '';
  return label;
}
function playbackLabel(value){return value==='manual-timing'?'Manual timing needed':value==='analysis-only'?'Analysis only':'';}
function catalogLabel(item){const coverage=additionalAnalysisLabel(item);return `${item.composer.replace('Johann Sebastian ','J. S. ')} · ${item.title}${item.subtitle?` · ${item.subtitle}`:''}${coverage?` · ${coverage}`:''}${playbackLabel(item.playback)?` · ${playbackLabel(item.playback)}`:''}`;}
function fillSelects(){
  $('piece-select').replaceChildren(...state.catalog.map(item=>{const o=node('option','',catalogLabel(item));o.value=item.id;return o;}));
  $('piece-select').value=state.pieces[0]?.id||'';
  $('compare-select').replaceChildren(node('option','','Choose another piece'));$('compare-select').firstElementChild.value='';
  for(const item of state.catalog.filter(c=>!state.pieces.some(p=>p.id===c.id))){const o=node('option','',catalogLabel(item));o.value=item.id;$('compare-select').append(o);}
  $('add-compare').disabled=state.pieces.length>=3;
}
async function loadPiece(id){
  if(state.cache.has(id))return state.cache.get(id);
  const item=state.catalog.find(c=>c.id===id);if(!item)throw new Error(`Piece “${id}” is not in this collection.`);
  const response=await fetch(new URL(item.file,document.baseURI));if(!response.ok)throw new Error(`Could not load ${item.title}.`);
  const piece=loadTimingOverrides(validatePiece(await response.json()));
  item.playback=playbackStatus(piece);state.cache.set(id,piece);return piece;
}
async function switchPiece(id){
  const token=++state.loadToken;stopPlayer();status('Loading the piece…');
  try{const piece=await loadPiece(id);if(token!==state.loadToken)return;state.pieces=[piece];state.selected=null;renderDiagrams();fillSelects();if(piece.entries.length)selectEntry(piece,piece.entries[0],false,false);updateUrl();status();document.title=`${piece.title} — Structures`;}
  catch(error){if(token===state.loadToken)status(error.message,true);}
}
async function addComparison(){const id=$('compare-select').value;if(!id||state.pieces.length>=3)return;const loadToken=state.loadToken,compareToken=state.compareToken;try{status('Loading comparison…');const piece=await loadPiece(id);if(loadToken!==state.loadToken||compareToken!==state.compareToken||$('compare-controls').hidden)return;if(state.pieces.some(p=>p.id===id)||state.pieces.length>=3){status();return;}state.pieces.push(piece);renderDiagrams();fillSelects();updateUrl();status();}catch(error){if(loadToken===state.loadToken&&compareToken===state.compareToken)status(error.message,true);}}
function removeComparison(id){if(state.selected?.piece.id===id){stopPlayer();state.selected=null;selectEntry(state.pieces[0],state.pieces[0].entries[0],false,false);}state.pieces=state.pieces.filter(p=>p.id!==id);renderDiagrams();fillSelects();updateUrl();}
function toggleComparison(show){if(!show){state.compareToken++;status();}$('compare-controls').hidden=!show;$('compare-toggle').setAttribute('aria-pressed',String(show));if(!show&&state.pieces.length>1){stopPlayer();state.pieces=state.pieces.slice(0,1);if(state.selected?.piece.id!==state.pieces[0].id)selectEntry(state.pieces[0],state.pieces[0].entries[0],false,false);renderDiagrams();fillSelects();updateUrl();}}
function setPresentation(value){
  const wasPresent=state.present;
  state.present=value;
  hideTooltip();
  document.body.classList.toggle('presentation',value);
  $('present-toggle').setAttribute('aria-pressed',String(value));
  $('present-toggle').textContent=value?'Exit presentation':'Presentation';
  // Keep the mounted iframe and its timing callbacks alive while excluding
  // off-slide controls from keyboard navigation and assistive technology.
  const listeningPanel=document.querySelector('.listening-panel');
  listeningPanel.inert=value;
  if(value)listeningPanel.setAttribute('aria-hidden','true');
  else listeningPanel.removeAttribute('aria-hidden');
  if(value){
    $('diagrams').tabIndex=-1;
    $('diagrams').focus({preventScroll:true});
  }else if(wasPresent){
    $('present-toggle').focus({preventScroll:true});
  }
  updateUrl();
}
// Keep custom data AND its identifying view state in the fragment. The fragment
// is never part of a request to the static host; public links keep their old form.
function updateUrl(){
  if(!state.pieces.length)return null;
  const url=new URL(location.href), params=new URLSearchParams();
  url.search='';url.hash='';state.shareError=null;
  params.set('piece',state.pieces[0].id);
  if(state.pieces.length>1)params.set('compare',state.pieces.slice(1).map(p=>encodeURIComponent(p.id)).join(','));
  if(state.selected){params.set('entry',state.selected.entry.id);if(state.selected.piece.id!==state.pieces[0].id)params.set('entryPiece',state.selected.piece.id);}
  if(state.recordingId)params.set('recording',state.recordingId);
  if(state.present)params.set('view','slides');
  const custom=state.pieces.filter(piece=>state.localIds.has(piece.id));
  try{
    if(custom.length){params.set('structure',encodeStructures(custom));url.hash=params.toString();}
    else url.search=params.toString();
    history.replaceState(null,'',url);
    return url;
  }catch(error){
    // Large local files still render, but must not leave a misleading share URL.
    state.shareError=error.message;
    history.replaceState(null,'',url);
    return null;
  }
}
function registerLocalPiece(input,{reservedIds=new Set(),replaceExisting=true}={}){
  let id=input.id;
  if(state.catalog.some(item=>item.id===id)&&(!state.localIds.has(id)||!replaceExisting)){
    const base=`local-${id.slice(0,110)}`;id=base;let suffix=2;
    while(state.catalog.some(item=>item.id===id)||reservedIds.has(id))id=`${base}-${suffix++}`;
  }
  const piece={...input,id};
  state.cache.set(id,piece);state.localIds.add(id);
  const item={id,title:piece.title,composer:piece.composer,subtitle:piece.subtitle,form:piece.form,analysis:piece.analysis,playback:playbackStatus(piece),file:''};
  const index=state.catalog.findIndex(item=>item.id===id);
  if(index<0)state.catalog.push(item);else state.catalog[index]=item;
  return piece;
}
const structureExample={
  title:'Double-fugue study',composer:'Private study',totalBeats:16,meter:{beats:4,unit:4},
  voices:[{id:'s',label:'Soprano'},{id:'a',label:'Alto'},{id:'t',label:'Tenor'},{id:'b',label:'Bass'}],
  themes:[{id:'A',label:'Theme A'},{id:'B',label:'Theme B'}],
  entries:[{voice:'s',theme:'A',start:0.5,end:8.5,label:'Dux A'},{voice:'a',theme:'B',start:0.5,end:8.5,label:'Comes B'}]
};
function openStructureEditor(){
  const current=state.pieces[0];
  $('structure-json').value=JSON.stringify(current&&state.localIds.has(current.id)?current:structureExample,null,2);
  $('structure-status').textContent='';
  $('structure-dialog').showModal();
  $('structure-json').focus();
}
$('piece-select').addEventListener('change',event=>void switchPiece(event.target.value));
$('compare-toggle').addEventListener('click',()=>toggleComparison($('compare-controls').hidden));
$('add-compare').addEventListener('click',()=>void addComparison());
$('present-toggle').addEventListener('click',()=>setPresentation(!state.present));
$('zoom').addEventListener('change',event=>{state.zoom=Number(event.target.value);renderDiagrams();});
$('section-toggle').addEventListener('change',renderDiagrams);
$('recording-select').addEventListener('change',event=>{stopPlayer();state.recordingId=event.target.value;$('player-status').textContent='';refreshRecording();updateUrl();});
$('play-entry').addEventListener('click',()=>void playSelected());$('pause').addEventListener('click',()=>state.player?.pause());
$('loop').addEventListener('change',event=>state.player?.setLoop(event.target.checked));
$('share').addEventListener('click',async()=>{
  const url=updateUrl();
  if(!url){status(state.shareError||'Open a structure before copying its link.',true);return;}
  const custom=state.pieces.some(piece=>state.localIds.has(piece.id));
  const localTiming=state.pieces.some(piece=>!state.localIds.has(piece.id)&&piece.recordings.some(recording=>hasTimingOverride(piece,recording)));
  const note=(custom?' The structure is in the link; anyone with it can read it.':'')+(localTiming?' Your local timing for published pieces is not included; export the timed piece JSON to share it.':'');
  try{await navigator.clipboard.writeText(url.href);status(`Link copied.${note}`);}
  catch{status(`Copy this page’s address to share the current view.${note}`);}
});
$('structure-open').addEventListener('click',openStructureEditor);
$('structure-close').addEventListener('click',()=>$('structure-dialog').close());
$('structure-form').addEventListener('submit',async event=>{
  event.preventDefault();
  try{
    const input=normalizeStructure(JSON.parse($('structure-json').value));
    // Check shareability before changing the current diagram.
    encodeStructures([input]);
    const piece=registerLocalPiece(input);
    await switchPiece(piece.id);
    $('structure-dialog').close();
    status('Structure opened. Copy link to keep or share it; nothing is uploaded.');
  }catch(error){$('structure-status').textContent=error.message;}
});
$('skip-diagrams').addEventListener('click',event=>{
  event.preventDefault();$('diagrams').tabIndex=-1;$('diagrams').focus();
});
$('about-open').addEventListener('click',()=>$('about-dialog').showModal());$('about-close').addEventListener('click',()=>$('about-dialog').close());
$('about-dialog').addEventListener('click',event=>{if(event.target===$('about-dialog')){const r=event.target.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)event.target.close();}});
$('import-open').addEventListener('click',()=>$('import-file').click());
$('import-file').addEventListener('change',async event=>{
  const file=event.target.files[0];if(!file)return;
  try{
    if(file.size>15*1024*1024)throw new Error('Choose a piece JSON smaller than 15 MB.');
    const piece=registerLocalPiece(validatePiece(JSON.parse(await file.text())));
    await switchPiece(piece.id);
    status(state.shareError?`Opened locally. ${state.shareError}`:'Opened locally. Copy link to share this piece without adding it to the collection.');
  }
  catch(error){status(error.message,true);}finally{event.target.value='';}
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'){hideTooltip();if(!$('about-dialog').open&&!$('structure-dialog').open&&state.present)setPresentation(false);return;}
  if(event.code==='Space'&&!event.repeat&&!$('about-dialog').open&&!$('structure-dialog').open&&(event.target.closest('.entry')||!event.target.closest('button,input,select,textarea,a'))){event.preventDefault();if(state.playing||state.player?.state==='loading')state.player?.pause();else if(!$('play-entry').disabled)void playSelected();}
});
window.addEventListener('scroll',hideTooltip,{passive:true});
window.addEventListener('pagehide',()=>{state.player?.destroy();state.player=null;state.playing=false;});
let resizeTimer;window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{if(state.pieces.length)renderDiagrams();},180);});
async function init(){
  const token=++state.loadToken;state.compareToken++;
  try{
    const {pieces:custom,params}=readStructureUrl(new URL(location.href));
    // Normalize query-supplied data before any further navigation or sharing.
    if(custom.length&&new URLSearchParams(location.search).has('structure')){
      const privateUrl=new URL(location.href);privateUrl.search='';privateUrl.hash=params.toString();history.replaceState(null,'',privateUrl);
    }
    let catalog=[],catalogError='';
    try{
      const response=await fetch('./data/index.json');
      if(!response.ok)throw new Error('The collection could not be loaded.');
      catalog=await response.json();
      if(!Array.isArray(catalog)||!catalog.length)throw new Error('No pieces are available yet.');
    }catch(error){if(!custom.length)throw error;catalog=[];catalogError=' The published collection is unavailable; your linked structure is still shown.';}
    if(token!==state.loadToken)return;
    stopPlayer();state.catalog=catalog;state.cache=new Map();state.localIds=new Set();state.hiddenThemes=new Map();state.selected=null;state.recordingId=null;
    const reservedIds=new Set(custom.map(piece=>piece.id));
    const aliases=new Map(custom.map(piece=>[piece.id,registerLocalPiece(piece,{reservedIds,replaceExisting:false}).id]));
    const mapped=id=>aliases.get(id)||id;
    const requested=mapped(params.get('piece'));
    const first=state.catalog.some(c=>c.id===requested)?requested:(custom.length?aliases.get(custom[0].id):(state.catalog.find(c=>c.id==='bwv847')?.id||state.catalog[0].id));
    const ids=[...new Set([first,...(params.get('compare')||'').split(',').map(id=>decodeURIComponent(id)).map(mapped).filter(id=>id!==first&&state.catalog.some(c=>c.id===id))])].slice(0,3);
    const pieces=await Promise.all(ids.map(loadPiece));
    if(token!==state.loadToken)return;
    state.pieces=pieces;fillSelects();renderDiagrams();toggleComparison(state.pieces.length>1);
    const selectedPiece=state.pieces.find(p=>p.id===mapped(params.get('entryPiece')))||state.pieces[0];
    const entry=selectedPiece.entries.find(e=>e.id===params.get('entry'))||selectedPiece.entries[0];if(entry)selectEntry(selectedPiece,entry,false,false);
    const requestedRecording=params.get('recording');
    if(selectedPiece.recordings.some(recording=>recording.id===requestedRecording)){state.recordingId=requestedRecording;$('recording-select').value=requestedRecording;refreshRecording();}
    setPresentation(params.get('view')==='slides');
    document.title=`${state.pieces[0].title} — Structures`;
    status(custom.length?`Loaded from the link. Nothing is added to the published collection.${catalogError}`:requested&&requested!==first?'That piece is not in this collection. Showing the default piece.':'');
  }catch(error){
    if(token!==state.loadToken)return;
    stopPlayer();state.pieces=[];state.selected=null;state.recordingId=null;
    state.catalog=[];state.cache=new Map();state.localIds=new Set();state.hiddenThemes=new Map();
    $('diagrams').replaceChildren();$('sources-content').replaceChildren();$('detail-preview').replaceChildren();
    $('detail-title').textContent='No entry selected';
    $('detail-position').textContent='Open a piece or enter a structure to continue.';
    for(const id of ['detail-note','clip-time','player-status','alignment-note'])$(id).textContent='';
    $('play-entry').disabled=true;$('loop').disabled=true;$('youtube-player').hidden=true;
    $('recording-select').replaceChildren();$('recording-select').disabled=true;
    for(const id of ['youtube-link','timing-link']){$(id).hidden=true;$(id).removeAttribute('href');}
    toggleComparison(false);fillSelects();setPresentation(false);document.title='Structures';
    status(error.message,true);$('piece-select').replaceChildren(node('option','','Could not load this view'));
  }
}
window.addEventListener('hashchange',()=>void init());
void init();
