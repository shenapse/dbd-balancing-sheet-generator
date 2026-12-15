# Sheet metadata

Every PNG the tool writes carries a JSON document that says what the sheet shows and which tool
and assets drew it. Programs can use it to check a sheet without reading its pixels: for
example, to find a perk sheet that no longer matches the allow-list it was made from.

```bash
dbd-sheet inspect output/The-Trapper-killer-perks.png

# via Docker (no assets are needed)
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" \
  ghcr.io/shenapse/dbd-balancing-sheet-generator:main \
  inspect output/The-Trapper-killer-perks.png
```

`inspect` prints a JSON array with one `{ "file": <path as given>, "metadata": {...} }` entry per
argument. It exits 2 if a file cannot be read, is not a PNG, or carries no metadata (sheets made
before metadata was added).

## Storage

The JSON is stored uncompressed, in UTF-8, in an `iTXt` chunk with the keyword `dbd-sheet`,
right after the PNG's `IHDR` chunk. Any PNG library that reads text chunks can get it, for
example Python's Pillow (`Image.open(path).text["dbd-sheet"]`).
Image viewers ignore the chunk.

## What it contains, and what it does not

The metadata describes **only the sheet and the generator**:

- the sheet: its kind, the killer and balancing label it is drawn for, and the entities it shows;
- the generator: the tool build and the dbd-assets commit it drew from.

It knows **nothing about the input files**: no file names, paths or hashes of the YAML. It also
takes nothing from the environment it ran in: no directories, user names, host names or
environment variables. The same input, tool build and assets give the same metadata, wherever
the tool runs (apart from `generated`).

Spotting a stale sheet is therefore up to the consumer: compare your own input with `content`.
Use the slugs for that, not the display names. Your YAML may use aliases (`DS`) or former
names, and dbd-assets (`assets.repository` at `assets.ref`) maps them to slugs. When `content`
differs although the input did not change, compare `assets.ref`: with `default: allow`, newer
game data can add perks to a sheet by itself.

## Schema `dbd-sheet/v1`

```json
{
  "schema": "dbd-sheet/v1",
  "tool": {
    "name": "balancing-sheet-generator",
    "version": "1.2.0",
    "repository": "https://github.com/shenapse/dbd-balancing-sheet-generator",
    "revision": "f0d824e…"
  },
  "assets": {
    "repository": "https://github.com/shenapse/dbd-assets",
    "ref": "89d5b11f…"
  },
  "kind": "killer-perks",
  "iconsOnly": false,
  "generated": "2026-12-12T09:07:04Z",
  "killer": { "slug": "the-trapper", "name": "The Trapper" },
  "balancing": "DBD Arena",
  "content": { … }
}
```

| Field | Meaning |
|---|---|
| `schema` | Always `dbd-sheet/v1` for this layout. |
| `tool.version` | Release version of the tool (`package.json`'s version outside release builds). |
| `tool.revision` | Git commit the tool was built from; `null` outside image builds. With `repository` it names the exact code. |
| `assets.repository` | Public URL of the dbd-assets repository. User names, passwords and query strings are removed. `null` for a local checkout: its path is never recorded. |
| `assets.ref` | dbd-assets commit SHA; `null` if unknown. |
| `kind` | `killer-perks`, `survivor-perks`, `killer-addons`, `items`, `killer-builds`, `survivor-builds` or `killer-map`. |
| `iconsOnly` | `true` for the `--icons-only` variant. |
| `generated` | When the tool ran: ISO 8601 UTC, whole seconds (honours `SOURCE_DATE_EPOCH`). |
| `killer` | The killer the sheet is for; `null` only on a survivor build sheet without one. |
| `balancing` | The balancing label; `''` when there is none. |
| `content` | What the sheet shows; depends on `kind` (below). |

A sheet and its icons-only variant share every field except `iconsOnly` and `content`. An
icons-only sheet's `content` lists only what it draws: icons-only perk and item sheets have no
`limits`.

Every entity is a **ref**: `{ "slug": "...", "name": "..." }`. The slug is dbd-assets' stable
identifier; the name is its canonical English name. Lists are in the order the sheet draws them.
Limit `scope` values are `survivor`, `duo`, `team` and `build`.

### `killer-perks`, `survivor-perks`

```json
"content": {
  "perks": [{ "slug": "agitation", "name": "Agitation" }, …],
  "limits": {
    "duplicate": [{ "scope": "team", "max": 1, "perks": null }],
    "pick":      [{ "scope": "build", "max": 2, "perks": [ref, …] }],
    "combo":     [{ "scope": "build", "perks": [ref, ref] }]
  }
}
```

- `perks`: the allowed perks, in grid order.
- `duplicate`: each listed perk may be brought by at most `max` members of `scope`. `perks: null`
  means every perk.
- `pick`: `scope` may bring at most `max` perks of `perks` in total.
- `combo`: `perks` may not all be brought together within `scope`.

### `killer-addons`

```json
"content": {
  "addons": [{ "slug": "the-trapper/padded-jaws", "name": "Padded Jaws", "rarity": "Common" }, …]
}
```

The allowed add-ons, by rarity (`Common` … `Ultra Rare`) and then by name, as the sheet groups
them.

### `items`

```json
"content": {
  "items": [
    {
      "type": { "slug": "flashlight", "name": "Flashlight" },
      "variants": [{ "slug": "flashlight/sport-flashlight", "name": "Sport Flashlight" }],
      "addons": [{ "slug": "flashlight/battery", "name": "Battery" }, …]
    }
  ],
  "limits": {
    "duplicate": [{ "scope": "team", "max": 2, "items": null }],
    "pick":      [{ "scope": "duo", "max": 1, "items": [ref, …] }]
  }
}
```

- `items`: item types with at least one allowed item, in sheet order, each with its allowed items
  (`variants`) and add-ons.
- `limits` work like the perk limits, over items.

### `killer-builds`, `survivor-builds`

```json
"content": {
  "title": null,
  "rows": [
    {
      "perks": [ref, ref, null, ref],
      "offering": ref,
      "item": null,
      "addons": [ref, null]
    }
  ],
  "violations": [
    { "rule": "combo-ban", "message": "…", "row": 2, "slots": ["perk:1", "perk:3"] }
  ]
}
```

- `title`: the custom header title, or `null` when the sheet shows the default header.
- `rows`: one per build, top to bottom. `perks` always has 4 slots and `addons` 2; empty slots
  are `null`. `item` is always `null` on killer sheets.
- `violations`: the rule violations the sheet marks, in the same shape as the `--json` summary
  (`row` and slot numbers are 1-based). `null` when the sheet was made without `--rules`; `[]`
  when rules were checked and nothing was broken.

### `killer-map`

```json
"content": {
  "map": { "slug": "dead-dawg-saloon", "name": "Dead Dawg Saloon" },
  "transparent": false
}
```

- `map`: the map drawn next to `killer`.
- `transparent`: `true` when the sheet background was left transparent (`--transparent`).

`iconsOnly` is always `false`, and `balancing` is always `''` (the sheet shows no label).

## Compatibility

Within `dbd-sheet/v1` fields are only added, never removed, renamed or changed in meaning, so
ignore fields you do not know. An incompatible change gets a new `schema` value.
