import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import * as model from '../src/model.js';
import * as playback from '../src/player.js';
import * as timingStorage from '../src/timing-storage.js';
import * as structureUrl from '../src/structure-url.js';
import * as forms from '../src/transformations.js';

// Run the actual application handlers with a small DOM and a controllable
// player. Only ES-module imports are replaced; no handler logic is duplicated.
const app = (await readFile(new URL('../src/app.js', import.meta.url), 'utf8'))
  .replace(/^import .*;\n/gm, '');

function environment({ recordings, analysis, initialize = false, catalogUnavailable = false, url = 'https://structures.example/?piece=test-fugue' } = {}) {
  const elements = new Map(), listeners = new Map(), players = [], requests = [], copies = [], windowListeners = new Map();
  const document = {};
  class Element {
    constructor(tag = 'div', parent = null, classes = []) {
      this.tagName = tag; this.parent = parent;
      this.classes = new Set(classes); this.attributes = new Map(); this.listeners = new Map();
      this.style = {setProperty(name,value){this[name]=value;}}; this.dataset = {}; this.disabled = false; this.open = false;
      this.children = []; this.clientWidth = 1000;
      this.classList = {
        toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name),
        contains: name => this.classes.has(name),
        add: name => this.classes.add(name),
      };
    }
    get firstElementChild() { return this.children[0]; }
    append(...nodes) { nodes.forEach(node => { node.parent=this; this.children.push(node); }); }
    replaceChildren(...nodes) { this.children=[]; this.append(...nodes); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    setAttribute(name, value) { this.attributes.set(name, value); }
    getAttribute(name) { return this.attributes.get(name); }
    removeAttribute(name) { this.attributes.delete(name); }
    closest(selector) {
      if (selector.split(',').some(part => part.startsWith('.') ? this.classes.has(part.slice(1)) : this.tagName === part)) return this;
      return this.parent?.closest(selector) || null;
    }
    focus() { document.activeElement = this; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const element = id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  };
  const panel = new Element(), playhead = new Element();
  playhead.dataset.piece = 'test-fugue';
  Object.assign(document, {
    body: new Element('body'), documentElement: new Element('html'),
    getElementById: element,
    createElement: tag => new Element(tag),
    createTextNode: text => ({textContent:text}),
    querySelector: selector => selector === '.listening-panel' ? panel : null,
    querySelectorAll: selector => selector === '.playhead' ? [playhead] : [],
    addEventListener: (name, callback) => listeners.set(name, callback),
  });
  class Player {
    constructor(options) { this.options = options; this.loads = []; this.pauses = 0; this.stops = 0; this.destroyed = false; players.push(this); }
    emit(state) { this.state = state; this.options.onState(state); }
    async play(recording, entry) { this.loads.push({ recording, entry }); this.emit('loading'); }
    pause() { this.pauses++; this.emit('paused'); }
    stop() { this.stops++; this.emit('paused'); }
    destroy() { this.destroyed = true; }
  }
  const location = new URL(url);
  document.baseURI = location.href;
  const piece = {
    schemaVersion:1, sources:[], id: 'test-fugue', title:'Test fugue', composer:'Composer', totalBeats: 16, meter:{beats:4,unit:4},
    voices:[{id:'upper',label:'Upper'}], themes:[{id:'subject',label:'Subject'}],
    entries: [{ id: 's1', start: 0, end: 4, voice:'upper',theme:'subject' }],
    recordings: [{ id: 'performance', title:'Performance', youtubeId: 'abcdefghijk', alignment: {
      status: 'source-aligned', anchors: [{ beat: 0, seconds: 0 }, { beat: 16, seconds: 20 }],
    } }],
  };
  if (recordings !== undefined) piece.recordings = recordings;
  if (analysis !== undefined) piece.analysis = analysis;
  const sandbox = vm.createContext({
    ...model, ...playback, ...timingStorage, ...structureUrl, ...forms, SegmentPlayer: Player, document,
    window: { addEventListener(name, callback) { windowListeners.set(name, callback); } }, location,
    navigator: {clipboard: {writeText: async text => { copies.push(text); }}},
    history: { replaceState: (_state, _unused, url) => { location.href = url.href; } },
    URL, URLSearchParams, setTimeout, clearTimeout,
    getComputedStyle: () => ({ getPropertyValue: () => '84px' }),
    // Initialization deliberately remains pending: this fixture exercises the
    // registered controls independently of catalog fetching and chart rendering.
    fetch: initialize ? async resource => { requests.push(String(resource)); return {ok:!catalogUnavailable,json:async()=>String(resource).includes('index.json')?[{id:piece.id,title:piece.title,composer:piece.composer,file:'data/pieces/test-fugue.json'}]:piece}; } : () => new Promise(() => {}), fixture: piece,
  });
  vm.runInContext(initialize ? app.replace('void init();', 'globalThis.initialization = init();') : app, sandbox, { filename: 'src/app.js' });
  if(!initialize)vm.runInContext('state.pieces = [fixture]; state.selected = { piece: fixture, entry: fixture.entries[0] };', sandbox);
  const entry = new Element('button', null, ['entry']);
  function key(target = entry, overrides = {}) {
    const event = { key: ' ', code: 'Space', repeat: false, target,
      defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...overrides };
    listeners.get('keydown')(event);
    return event;
  }
  return { Element, document, element, panel, playhead, players, location, entry, key, requests, copies, windowListeners, initialization:sandbox.initialization,
    run: code => vm.runInContext(code, sandbox),
    share: () => element('share').listeners.get('click')(),
    importData: input => element('import-file').listeners.get('change')({target:{files:[{size:JSON.stringify(input).length,text:async()=>JSON.stringify(input)}],value:''}}),
    presentation: () => element('present-toggle').listeners.get('click')(),
    select: () => vm.runInContext('selectEntry(fixture, fixture.entries[0], true, false)', sandbox),
    render: () => vm.runInContext('renderPiece(fixture, 0)', sandbox),
    importPiece: () => {
      piece.analysis={kind:'editorial',coverage:'exposition',description:'A documented opening excerpt.'};
      return element('import-file').listeners.get('change')({target:{files:[{size:10,text:async()=>JSON.stringify(piece)}],value:''}});
    },
  };
}

test('Space on a focused graph entry pauses playback without triggering a second clip', () => {
  const env = environment();
  env.key();
  const player = env.players[0];
  player.emit('playing');
  const event = env.key(new env.Element('span', env.entry));
  assert.equal(event.defaultPrevented, true, 'suppress native button activation on keyup');
  assert.equal(player.pauses, 1);
  assert.equal(player.loads.length, 1);
  env.key();
  assert.equal(player.loads.length, 2, 'Space can replay the selected clip after pausing');
});

test('Space also cancels loading and key repeats do not start or pause another request', () => {
  const env = environment();
  env.key();
  const player = env.players[0];
  assert.equal(player.state, 'loading');
  env.key(env.entry, { repeat: true });
  assert.equal(player.pauses, 0);
  assert.equal(player.loads.length, 1);
  assert.equal(env.key().defaultPrevented, true);
  assert.equal(player.pauses, 1);
  assert.equal(player.loads.length, 1);
});

test('Space preserves native form/button behavior and ignores an open dialog', () => {
  const env = environment();
  for (const tag of ['button', 'input', 'select', 'textarea', 'a']) {
    assert.equal(env.key(new env.Element(tag)).defaultPrevented, false, tag);
  }
  env.element('about-dialog').open = true;
  assert.equal(env.key().defaultPrevented, false);
  assert.equal(env.players.length, 0);
  env.element('about-dialog').open = false;
  env.element('play-entry').disabled = true;
  env.key();
  assert.equal(env.players.length, 0, 'analysis-only entries do not request playback');
});

test('Escape restores the full controls and focus without interrupting synchronized playback', () => {
  const env = environment();
  env.presentation();
  assert.equal(env.document.body.classList.contains('presentation'), true);
  assert.equal(env.panel.inert, true);
  assert.equal(env.panel.attributes.get('aria-hidden'), 'true');
  assert.equal(env.location.searchParams.get('view'), 'slides');
  env.key();
  const player = env.players[0];
  player.emit('playing');
  player.options.onTime({ beat: 2 });
  const priorPosition = env.playhead.style.left;
  env.key(env.entry, { key: 'Escape', code: 'Escape' });
  assert.equal(env.document.body.classList.contains('presentation'), false);
  assert.equal(env.panel.inert, false);
  assert.equal(env.panel.attributes.has('aria-hidden'), false);
  assert.equal(env.document.activeElement, env.element('present-toggle'));
  assert.equal(env.location.searchParams.has('view'), false);
  assert.equal(player.state, 'playing');
  assert.equal(player.pauses + player.stops, 0);
  assert.equal(player.destroyed, false);
  assert.equal(env.players.length, 1);
  player.options.onTime({ beat: 3 });
  assert.notEqual(env.playhead.style.left, priorPosition);
  assert.equal(env.playhead.hidden, false);
});

test('Escape dismissing a modal does not also leave presentation', () => {
  const env = environment();
  env.presentation();
  env.element('about-dialog').open = true;
  env.key(env.entry, { key: 'Escape', code: 'Escape' });
  assert.equal(env.document.body.classList.contains('presentation'), true);
  assert.equal(env.panel.inert, true);
});


test('untimed source links stay usable while graph clicks do not initialize playback', () => {
  for (const source of [
    {youtubeId:'abcdefghijk'},
    {url:'https://example.org/concert?movement=1#player'},
  ]) {
    const env=environment({recordings:[{id:'untimed',title:'Performance',...source,alignment:{status:'unavailable',anchors:[]}}]});
    env.select();
    assert.equal(env.element('play-entry').disabled,true);
    assert.equal(env.element('youtube-player').hidden,true);
    assert.equal(env.element('loop').disabled,true);
    assert.equal(env.element('alignment-note').textContent,'Manual timing needed');
    assert.match(env.element('player-status').textContent,/Manual timing needed/);
    assert.equal(env.element('youtube-link').hidden,false);
    assert.equal(env.element('youtube-link').href,source.youtubeId?'https://www.youtube.com/watch?v=abcdefghijk':source.url);
    assert.equal(env.element('youtube-link').textContent,source.youtubeId?'Open on YouTube':'Open recording');
    env.key();
    assert.equal(env.players.length,0,'neither graph selection nor Space requests an iframe');
    const nodes=[];const walk=node=>{nodes.push(node);(node.children||[]).forEach(walk);};walk(env.render());
    assert.equal(nodes.find(node=>node.className==='legend-hint').textContent,'Hover or focus to inspect');
    assert.ok(nodes.some(node=>node.textContent==='Manual timing needed'));
  }
});

test('aligned recording selection retains bounded playback and the YouTube timestamp link', () => {
  const env=environment();
  env.select();
  assert.equal(env.element('play-entry').disabled,false);
  assert.equal(env.element('youtube-player').hidden,false);
  assert.equal(env.element('youtube-link').href,'https://www.youtube.com/watch?v=abcdefghijk&t=0s');
  assert.equal(env.element('youtube-link').textContent,'Open on YouTube');
  assert.equal(env.players.length,1);
  assert.equal(env.players[0].loads.length,1);
});


test('local JSON imports preserve untimed playback and analytical coverage in the selector', async () => {
  const env=environment({recordings:[{id:'untimed',title:'Performance',url:'https://example.org/recording',alignment:{status:'unavailable',anchors:[]}}]});
  await env.importPiece();
  assert.equal(env.element('app-status').classList.contains('error'),false);
  const label=env.element('piece-select').firstElementChild.textContent;
  assert.match(label,/Exposition excerpt/);
  assert.match(label,/Manual timing needed/);
  assert.equal(env.element('play-entry').disabled,true);
  assert.equal(env.element('timing-link').hidden,true,'a local import must not open a different repository piece in the timing tool');
});

test('formal outlines identify thematic rows and keep untimed blocks inspectable', () => {
  const env=environment({
    analysis:{kind:'editorial',coverage:'formal-outline',description:'Composer-defined thematic regions.'},
    recordings:[{id:'untimed',title:'Performance',youtubeId:'abcdefghijk',alignment:{status:'unavailable',anchors:[]}}],
  });
  const nodes=[];
  const walk=node=>{nodes.push(node);(node.children||[]).forEach(walk);};
  walk(env.render());
  assert.ok(nodes.some(node=>node.textContent==='Thematic form'));
  assert.ok(nodes.some(node=>node.textContent==='1 thematic row'));
  assert.ok(!nodes.some(node=>node.textContent==='1 voice'));
  assert.match(nodes.find(node=>node.className==='diagram-note').textContent,/Blocks show formal regions/);
  assert.ok(nodes.some(node=>node.className==='entry'));
  env.select();
  assert.equal(env.element('play-entry').disabled,true);
  assert.equal(env.players.length,0);
});


test('timing-page links and shared URLs retain the selected recording', async () => {
  const recordings = [
    {id:'first',title:'First recording',youtubeId:'abcdefghijk',alignment:{status:'unavailable',anchors:[]}},
    {id:'second',title:'Second recording',youtubeId:'lmnopqrstuv',alignment:{status:'unavailable',anchors:[]}},
  ];
  const env = environment({recordings,initialize:true,url:'https://structures.example/?piece=test-fugue&recording=second'});
  await env.initialization;
  assert.equal(env.element('app-status').classList.contains('error'),false);
  assert.equal(env.element('recording-select').value,'second');
  assert.equal(env.element('timing-link').hidden,false);
  const link = new URL(env.element('timing-link').href);
  assert.equal(link.pathname,'/timing.html');
  assert.equal(link.searchParams.get('piece'),'test-fugue');
  assert.equal(link.searchParams.get('recording'),'second');
  env.element('recording-select').listeners.get('change')({target:{value:'first'}});
  assert.equal(env.location.searchParams.get('recording'),'first');
  assert.equal(new URL(env.element('timing-link').href).searchParams.get('recording'),'first');
});


// Synthetic structures only: these exercise private URL loading without adding
// a student's composition to the repository or published collection.
function customStructure(overrides={}) {
  return structureUrl.normalizeStructure({
    title:'Étude ♯ — 二重',composer:'Private study',totalBeats:16,
    voices:[{id:'upper',label:'Upper'},{id:'lower',label:'Lower'}],
    themes:[{id:'A',label:'Theme A'},{id:'B',label:'Theme B'}],
    entries:[{id:'a',voice:'upper',theme:'A',start:0.5,end:6.5,variant:'Dux'},
      {id:'b',voice:'lower',theme:'B',start:0.5,end:4.5,variant:'Comes'}],
    ...overrides,
  });
}
function structureLink(piece, state={}) {
  const url=new URL('https://structures.example/');
  url.hash=new URLSearchParams({structure:structureUrl.encodeStructures([piece]),...state}).toString();
  return url.href;
}

const find = (root, cls) => [
  ...(root.className === cls ? [root] : []),
  ...(root.children || []).flatMap(child => find(child, cls)),
];

test('slides show transformations on the blocks and the key follows visible themes', async () => {
  const piece = customStructure();
  piece.entries[0].variant = 'Partial retrograde?';
  piece.entries[1].label = 'Answer · augmentation';
  const env = environment({initialize:true, url:structureLink(piece, {view:'slides'})});
  await env.initialization;
  const diagram = env.element('diagrams');
  const [a,b] = find(diagram, 'entry');
  assert.equal(find(a, 'transformation-code')[0].textContent, 'K?');
  assert.equal(find(a, 'transformation-name')[0].textContent, 'Krebs?');
  assert.equal(a.classList.contains('fragment'), true);
  assert.equal(find(b, 'transformation-code')[0].textContent, 'Aug');
  assert.equal(find(b, 'role-code')[0].textContent, 'C');
  assert.equal(find(b, 'role-name')[0].textContent, 'Comes');
  assert.match(b.getAttribute('aria-label'), /Comes, Answer · augmentation/);
  const keyCodes = () => find(diagram, 'transformation-key').flatMap(key =>
    find(key, 'transformation-code').map(code => code.textContent));
  assert.deepEqual(keyCodes(), ['K', 'Aug', '?']);
  find(diagram, 'legend')[0].children[0].listeners.get('click')();
  assert.deepEqual(keyCodes(), ['Aug']);
  find(diagram, 'legend')[0].children[1].listeners.get('click')();
  assert.equal(find(diagram, 'transformation-key').length, 0);
  await env.share();
  assert.deepEqual(structureUrl.readStructureUrl(env.copies[0]).pieces[0].entries, piece.entries);
});

test('role-only slides keep subject identity, uncertainty, correct widths and a filterable key', async () => {
  const piece = customStructure();
  piece.entries[1].variant = 'Partial Comes?';
  const env = environment({initialize:true, url:structureLink(piece, {view:'slides'})});
  await env.initialization;
  const diagram = env.element('diagrams');
  const [a,b] = find(diagram, 'entry');
  assert.equal(find(a, 'role-name')[0].textContent, 'Dux');
  assert.equal(find(b, 'role-code')[0].textContent, 'C?');
  assert.equal(find(b, 'role-name')[0].textContent, 'Comes?');
  assert.equal(find(a, 'entry-label')[0].textContent, 'Theme A');
  assert.equal(b.classList.contains('fragment'), true);
  assert.equal(b.style.width, '25%');
  const codes = () => find(diagram, 'transformation-key').flatMap(key =>
    find(key, 'role-code').map(code => code.textContent));
  assert.deepEqual(codes(), ['D', 'C']);
  find(diagram, 'legend')[0].children[1].listeners.get('click')();
  assert.deepEqual(codes(), ['D']);
  assert.equal(find(diagram, 'transformation-code').length, 0);
});

test('a fragment structure loads Unicode and simultaneous fractional entries without requesting a piece file',async()=>{
  const piece=customStructure();
  const env=environment({initialize:true,url:structureLink(piece,{entry:'b',view:'slides'})});
  await env.initialization;
  assert.equal(env.element('app-status').classList.contains('error'),false);
  assert.equal(env.run('state.pieces[0].title'),piece.title);
  assert.equal(env.run('state.pieces[0].entries[0].start'),0.5);
  assert.equal(env.run('state.pieces[0].entries[1].start'),0.5);
  assert.equal(env.run('state.selected.entry.id'),'b');
  assert.equal(env.document.body.classList.contains('presentation'),true);
  assert.deepEqual(env.requests,['./data/index.json']);
  assert.equal(env.location.search,'','custom identifiers also stay out of query parameters');
  assert.equal(env.element('timing-link').hidden,true);
  await env.share();
  assert.equal(structureUrl.readStructureUrl(new URL(env.copies[0])).pieces[0].title,piece.title);
});

test('a valid custom link still displays when the public catalog cannot be loaded',async()=>{
  const env=environment({initialize:true,catalogUnavailable:true,url:structureLink(customStructure())});
  await env.initialization;
  assert.equal(env.run('state.pieces.length'),1);
  assert.match(env.element('app-status').textContent,/collection is unavailable/);
  assert.equal(env.element('app-status').classList.contains('error'),false);
});

test('malformed structure links report an error instead of loading an unrelated default',async()=>{
  for(const payload of ['v9.aaaa','v1.bad!','{"title":"incomplete"}']){
    const env=environment({initialize:true,url:`https://structures.example/#structure=${encodeURIComponent(payload)}`});
    await env.initialization;
    assert.equal(env.element('app-status').classList.contains('error'),true);
    assert.equal(env.run('state.pieces.length'),0);
    assert.equal(env.requests.length,0);
  }
});

test('custom IDs colliding with catalog IDs are isolated and cannot replace published data',async()=>{
  const piece=customStructure({id:'test-fugue'});
  const env=environment({initialize:true,url:structureLink(piece,{piece:'test-fugue',entry:'b'})});
  await env.initialization;
  assert.equal(env.run('state.pieces[0].id'),'local-test-fugue');
  assert.equal(env.run('state.selected.entry.id'),'b');
  assert.equal(env.run('state.catalog.find(item=>item.id==="test-fugue").file'),'data/pieces/test-fugue.json');
  await env.run('switchPiece("test-fugue")');
  assert.equal(env.run('state.pieces[0].title'),'Test fugue');
  assert.equal(env.location.hash,'');
  assert.equal(env.location.searchParams.get('piece'),'test-fugue');
});

test('Copy link round-trips imported plus published comparison and selected comparison entry',async()=>{
  const env=environment({initialize:true});await env.initialization;
  await env.importData(customStructure());
  await env.run('switchPiece("test-fugue")');
  env.element('compare-toggle').listeners.get('click')();
  env.element('compare-select').value='custom-structure';
  await env.element('add-compare').listeners.get('click')();
  // The actual event uses void; await the pending load and its render.
  await new Promise(resolve=>setImmediate(resolve));
  env.run('selectEntry(state.pieces[1],state.pieces[1].entries[1],false)');
  env.presentation();await env.share();
  const restored=environment({initialize:true,url:env.copies[0]});await restored.initialization;
  assert.equal(restored.run('state.pieces.length'),2);
  assert.equal(restored.run('state.pieces[0].id'),'test-fugue');
  assert.equal(restored.run('state.pieces[1].id'),'custom-structure');
  assert.equal(restored.run('state.selected.entry.id'),'b');
  assert.equal(restored.run('state.selected.piece.id'),'custom-structure');
  assert.equal(restored.document.body.classList.contains('presentation'),true);
  assert.equal(restored.location.search,'');
});

test('removing a custom comparison prunes its data from the link',async()=>{
  const piece=customStructure();
  const env=environment({initialize:true,url:structureLink(piece,{piece:'test-fugue',compare:piece.id})});
  await env.initialization;
  env.run('removeComparison("custom-structure")');
  assert.equal(env.location.hash,'');
  assert.equal(env.location.searchParams.get('piece'),'test-fugue');
});

test('large local files remain viewable but sharing never truncates them or copies a misleading link',async()=>{
  const env=environment({initialize:true});await env.initialization;
  const piece=customStructure();piece.notes='x'.repeat(40000);
  await env.importData(piece);
  assert.equal(env.run('state.pieces[0].title'),piece.title);
  await env.share();
  assert.equal(env.copies.length,0);
  assert.equal(env.element('app-status').classList.contains('error'),true);
  assert.match(env.element('app-status').textContent,/32 KiB|too long|exceeds/);
  assert.equal(env.location.hash,'');
  assert.equal(env.location.search,'');
});

test('query input moves to the fragment and raw compact JSON gets usable defaults',async()=>{
  const compact={title:'Custom diagram',totalBeats:4,voices:[{id:'v'}],themes:[{id:'s'}],entries:[{voice:'v',theme:'s',start:0.5,end:3}]};
  const env=environment({initialize:true,url:`https://structures.example/?structure=${encodeURIComponent(JSON.stringify(compact))}&view=slides`});
  await env.initialization;
  assert.equal(env.location.search,'');
  assert.equal(env.run('state.selected.entry.id'),'entry-1');
  assert.equal(env.run('state.pieces[0].voices[0].label'),'v');
  assert.equal(env.document.body.classList.contains('presentation'),true);
  assert.match(env.location.hash,/structure=v1/);
});

test('the structure editor validates before replacing the current view and ignores playback shortcuts',async()=>{
  const env=environment({initialize:true});await env.initialization;
  env.element('structure-open').listeners.get('click')();
  assert.equal(env.element('structure-dialog').open,true);
  assert.equal(env.key().defaultPrevented,false);
  env.element('structure-json').value='{"bad":true}';
  await env.element('structure-form').listeners.get('submit')({preventDefault(){}});
  assert.ok(env.element('structure-status').textContent);
  assert.equal(env.run('state.pieces[0].id'),'test-fugue');
  env.element('structure-json').value=JSON.stringify(customStructure());
  await env.element('structure-form').listeners.get('submit')({preventDefault(){}});
  assert.equal(env.element('structure-dialog').open,false);
  assert.equal(env.run('state.pieces[0].id'),'custom-structure');
});

test('skip navigation preserves the embedded data and focuses the diagram',async()=>{
  const env=environment({initialize:true,url:structureLink(customStructure())});await env.initialization;
  const before=env.location.href;let prevented=false;
  env.element('skip-diagrams').listeners.get('click')({preventDefault(){prevented=true;}});
  assert.equal(prevented,true);
  assert.equal(env.location.href,before);
  assert.equal(env.document.activeElement,env.element('diagrams'));
});

test('hash navigation loads the newly supplied structure',async()=>{
  const env=environment({initialize:true});await env.initialization;
  env.location.href=structureLink(customStructure());
  env.windowListeners.get('hashchange')();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(env.run('state.pieces[0].id'),'custom-structure');
});


test('a broken link reached from slides makes the error visible',async()=>{
  const env=environment({initialize:true,url:structureLink(customStructure(),{view:'slides'})});await env.initialization;
  env.location.hash='structure=v7.invalid';
  env.windowListeners.get('hashchange')();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(env.document.body.classList.contains('presentation'),false);
  assert.equal(env.element('app-status').classList.contains('error'),true);
  assert.equal(env.run('state.pieces.length'),0);
});


test('collision aliases cannot overwrite another structure carried by the same link',async()=>{
  const first=customStructure({id:'test-fugue',title:'First custom'});
  const second=customStructure({id:'local-test-fugue',title:'Second custom'});
  const url=new URL('https://structures.example/');
  url.hash=new URLSearchParams({structure:structureUrl.encodeStructures([first,second]),piece:first.id,compare:second.id}).toString();
  const env=environment({initialize:true,url:url.href});await env.initialization;
  assert.equal(env.run('state.pieces.length'),2);
  assert.equal(env.run('state.pieces[0].title'),'First custom');
  assert.equal(env.run('state.pieces[1].title'),'Second custom');
  assert.notEqual(env.run('state.pieces[0].id'),env.run('state.pieces[1].id'));
  await env.share();
  const restored=environment({initialize:true,url:env.copies[0]});await restored.initialization;
  assert.equal(restored.run('state.pieces[0].title'),'First custom');
  assert.equal(restored.run('state.pieces[1].title'),'Second custom');
});


test('invalid navigation clears the previous structure details and source downloads',async()=>{
  const env=environment({initialize:true,url:structureLink(customStructure({notes:'Private analysis'}))});await env.initialization;
  assert.ok(env.element('sources-content').children.length);
  env.location.hash='structure=v7.invalid';env.windowListeners.get('hashchange')();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(env.element('sources-content').children.length,0);
  assert.equal(env.element('detail-preview').children.length,0);
  assert.equal(env.element('detail-title').textContent,'No entry selected');
  assert.equal(env.element('detail-note').textContent,'');
  assert.equal(env.element('play-entry').disabled,true);
  assert.equal(env.element('timing-link').hidden,true);
  assert.equal(env.element('youtube-link').hidden,true);
  assert.equal(env.run('state.cache.size'),0);
});


test('comparison identifiers containing commas and percent signs survive sharing',async()=>{
  const env=environment({initialize:true});await env.initialization;
  await env.importData(customStructure({id:'study,one%二'}));
  await env.run('switchPiece("test-fugue")');
  env.element('compare-toggle').listeners.get('click')();env.element('compare-select').value='study,one%二';
  env.element('add-compare').listeners.get('click')();await new Promise(resolve=>setImmediate(resolve));
  await env.share();
  const restored=environment({initialize:true,url:env.copies[0]});await restored.initialization;
  assert.equal(restored.run('state.pieces.length'),2);
  assert.equal(restored.run('state.pieces[1].id'),'study,one%二');
});
