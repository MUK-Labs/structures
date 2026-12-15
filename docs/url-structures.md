# Custom structures by link

A custom diagram can live entirely in a URL. It does not need a file in the public repository, a recording, or a notation preview.

## Enter and share a structure

1. Open the viewer and choose **Enter structure…**.
2. Replace the example JSON with your structure and apply it. You can also use **Open piece…** to load an existing piece JSON from your computer.
3. Select an entry, add comparisons or enter Presentation as needed, then choose **Copy link**.
4. Open that link in another browser to reconstruct the view.

Up to three diagrams can be displayed together. A shared comparison includes the data for every displayed custom diagram and references any published pieces by ID. The selected entry, recording and presentation mode are retained. Switching to a published piece removes unused custom data from the address.

The viewer validates the structure before displaying it. Invalid or oversized input produces an error rather than a partially loaded diagram. **Download piece JSON** under **Analysis, sources & timing** remains available for keeping a separate file.

## Minimal two-subject example

This invented example shows simultaneous Dux A and Comes B, followed by a second pair. It is a format demonstration, not an analysis of a composition.

```json
{
  "title": "Two-subject study",
  "totalBeats": 16,
  "voices": [
    { "id": "s", "label": "Soprano" },
    { "id": "a", "label": "Alto" },
    { "id": "t", "label": "Tenor" },
    { "id": "b", "label": "Bass" }
  ],
  "themes": [
    { "id": "A", "label": "Theme A", "color": "#3263b9" },
    { "id": "B", "label": "Theme B", "color": "#ba5c38" }
  ],
  "entries": [
    { "voice": "s", "theme": "A", "start": 0.5, "end": 6.5, "variant": "Dux" },
    { "voice": "t", "theme": "B", "start": 0.5, "end": 4.5, "variant": "Comes" },
    { "voice": "a", "theme": "A", "start": 8.5, "end": 14.5, "variant": "Comes" },
    { "voice": "b", "theme": "B", "start": 8.5, "end": 12.5, "variant": "Dux" }
  ]
}
```

Entries refer to voice and theme IDs. Colors group thematic material. Use `variant` to distinguish Dux, Comes, transformations and fragments of the same theme.

### Dux and Comes

Put `Dux` or `Comes` in the entry’s `variant` or `label`. The viewer also recognises `Answer` as Comes. Outlined labels show the role, with D and C on shorter blocks. Theme colours and durations stay the same. The key stays visible in presentation mode.

| Example variant | On a compact block |
| --- | --- |
| `Dux` | D |
| `Comes, altered` | C |
| `Partial Comes head (inferred)` | C? with stripes |
| `Dux · augmentation?` | D and Aug? |

Use a comma or middle dot to qualify the role and transformation independently. Keep an unclassified entry’s role blank. The viewer does not infer a role from the theme, pitch, voice, position or notes.

### Transformation labels

The viewer reads transformation names from each entry’s `variant` and `label`. It shows them directly on the block and adds a key for the visible themes, including in presentation mode. Older links work without changes.

| Example variant | Compact mark | Meaning |
| --- | --- | --- |
| `Krebs` or `retrograde` | K | Reverse order |
| `Umkehrung` or `inverted` | U | Reverse interval directions |
| `augmentation` or `augmented` | Aug | Longer durations |
| `diminution` or `diminished` | Dim | Shorter durations |
| `Krebsumkehrung` or `retrograde inversion` | KU | Retrograde inversion |
| `inversion and augmentation` | U+ | Inversion in augmentation |
| `partial diminution?` | Dim? | Tentative reading of a fragment |

Use `?` for a tentative reading and `partial` or `fragment` for stripes. Combined marks use + for augmentation and − for diminution. Wide blocks spell out individual transformations. The viewer uses the supplied analysis and leaves free-text `notes` out of the labels.

### Score positions

`start`, `end` and `totalBeats` use **zero-based quarter-note units**, independently of meter. Endpoints are exclusive: `end` is the release of the final included note, including ties, rather than its attack.

In 4/4, `0` is m. 1 beat 1, `0.5` is m. 1 beat 1&, `4` is m. 2 beat 1, and `8.5` is m. 3 beat 1&. In 6/8, a complete bar occupies three quarter-note units. All entries must have `0 <= start < end <= totalBeats`.

Provide `meter: {"beats": 6, "unit": 8}` for 6/8. For pickups, excerpts retaining original measure numbers, or meter changes, use the full schema's `measures` array described in the [authoring guide](../README.md#adding-a-piece).

### Compact-input defaults

A compact structure requires `title`, `totalBeats`, `voices`, `themes` and `entries`. Omitted fields receive these defaults:

| Field | Default |
| --- | --- |
| `schemaVersion` | `1` |
| `id` | `"custom-structure"` |
| `composer` | `"Custom structure"` |
| `meter` | `{"beats": 4, "unit": 4}` |
| `sources`, `recordings`, `sections` | Empty arrays |
| Voice or theme `label` | Its `id` |
| Entry `id` | `entry-1`, `entry-2`, and so on |

Explicit values are validated rather than replaced with defaults. Each voice, theme and entry ID must be unique within its array. Supply distinct piece IDs when constructing a multi-piece payload yourself.

The full piece schema is also accepted, including `analysis`, `notes`, source citations, optional SVG previews, sections and recordings. Omitting previews keeps a diagram link shorter. Custom pieces do not inherit timing overrides saved for public pieces with the same original ID.

## Construct a URL in code

For a single structure, put percent-encoded JSON in the fragment:

```js
const structure = {
  title: 'Two simultaneous subjects',
  totalBeats: 8,
  voices: [{id: 'upper'}, {id: 'lower'}],
  themes: [{id: 'A'}, {id: 'B'}],
  entries: [
    {voice: 'upper', theme: 'A', start: 0.5, end: 6.5, variant: 'Dux'},
    {voice: 'lower', theme: 'B', start: 0.5, end: 4.5, variant: 'Comes'},
  ],
};
const url = new URL('https://muk-labs.github.io/structures/');
url.hash = `structure=${encodeURIComponent(JSON.stringify(structure))}&view=slides`;
console.log(url.href);
```

The viewer converts this to its canonical encoded form. **Copy link** generates `#structure=v1.<payload>`, where `<payload>` is unpadded base64url of UTF-8 JSON with this envelope:

```js
{ version: 1, pieces: [piece] } // One to three normalized piece objects.
```

Use the module's `encodeStructures(pieces)` helper if generating canonical links from application code. `decodeStructures(value)` accepts either the canonical value or a raw single-structure JSON string.

Custom-view parameters such as `piece`, `compare`, `entry`, `entryPiece`, `recording` and `view=slides` are kept alongside `structure` in the fragment. Existing published-piece links using query parameters continue to work. A custom diagram's entry IDs are available in its downloaded JSON; specify `entry=entry-2`, for example, to select the second entry of the compact example.

For compatibility, the loader also accepts `?structure=…`, but **prefer `#structure=…`**: query parameters reach the host with the initial page request, even though the app subsequently moves the custom view into the fragment. Fragment parameters take precedence over query parameters for view settings. Repeated `structure` parameters, including one in both places, are rejected.

## Limits and privacy

The normalized JSON payload is limited to **32 KiB of UTF-8**, shared across all embedded pieces before base64 encoding. Base64 makes the resulting address longer, and messaging tools may impose their own URL limits. Large SVG previews can exceed the limit; remove optional previews or share a JSON file instead. The app does not silently truncate the structure.

There are also bounded counts for voices, themes, entries, sections, recordings and measures so a malformed URL cannot request an unbounded diagram. An encoded payload may contain at most three pieces. A structure must fit within 4,096 displayed measures.

Custom data is read in the browser, without an upload or a write to the public collection. The app does not save it to local storage. **The link contains the data, not an access token:** anyone who has it can read the structure, and encoding is not encryption. It may remain in browser history, bookmarks, synced history, or messages where you share it. Include only the names and notes you want the link to carry.
