# Killer/map sheets (`dbd-sheet maps`)

Reads a YAML file listing killer/map pairs and writes one PNG per pair: the killer's portrait
on the left and the map's artwork on the right. The sheet carries no text and no decoration.

```bash
dbd-sheet maps examples/input/map-pairs.yaml --out output

# via Docker
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" \
  ghcr.io/shenapse/dbd-balancing-sheet-generator:main \
  maps examples/input/map-pairs.yaml --out /work/output --json
```

![The Lich on Dead Dawg Saloon](../examples/sheets/The-Lich-Dead-Dawg-Saloon-map.png)

## CLI

```
dbd-sheet maps <pairs.yaml...>
     [--out <dir>]        Output directory (default: ./output)
     [--transparent]      Transparent killer background (see below)
     [--json]             Print a JSON summary on stdout
```

`--columns` and `--icons-only` are rejected (exit 2).

## YAML schema

```yaml
pairs:                  # At least one. One sheet per entry, in file order.
  - { killer: The Lich, map: Dead Dawg Saloon }
  - killer: Blight      # killer name or alias
    map: CT1            # map name, alias or abbreviation
```

- `killer` resolves like everywhere else (see the README's "Name resolution").
- `map` is matched against the dbd-assets map names and `data/aliases/maps.json`
  (`CT1`, `RPD`, `Lery`, ...). Each Coal Tower variant (`Coal Tower 1`, `Coal Tower 2`) is a
  separate map.
- Other keys are rejected, at the top level and in each pair, so a typo cannot go unnoticed.
  That includes `balancing:`: the sheet shows no label, and its metadata records only what the
  sheet shows (`balancing` is always `''`).
- A pair listed twice in one file is an error, even if the names are written differently.

Examples: [`examples/input/map-pairs.yaml`](../examples/input/map-pairs.yaml),
[`test/fixtures/maps/`](../test/fixtures/maps).

## Layout

The sheet is **1080 x 360** (1:3), and nothing else is drawn on it:

| Area | Box | Content |
|------|-----|---------|
| Portrait | 360 x 360 at x = 0 | Square crop of the killer portrait: the top of the art, shifted for killers listed in `src/assets/portrait-offsets.ts`. Transparent parts show the sheet background (`#100f16`), or stay transparent with `--transparent`. |
| Map | 840 x 360 at x = 240 | Map artwork scaled to cover the box and cropped around its centre. For the 16:9 screenshots, that cuts about 12% from the top and 12% from the bottom. The leftmost 120 px lie under the portrait. |

The two areas meet at x = 360 without a hard edge. They are crossfaded over the band
x = 240 to 480, with a smoothstep (ease-in-out) ramp:

- the map fades in from fully transparent at x = 240 to fully opaque at x = 480;
- the portrait fades out over its last 120 px, from fully opaque at x = 240 to fully
  transparent at x = 360.

So at the seam the portrait is gone and the map is at half strength over the background. There
is no border or margin. A missing image is drawn as a grey placeholder, faded the same way, and
reported as a warning.

### Transparent background (`--transparent`)

With `--transparent` the sheet background is not painted, so the area around the killer is
transparent in the PNG (alpha 0) and the sheet can be laid over any backdrop. The killer art
keeps its own alpha: a figure drawn semi-transparent in dbd-assets stays semi-transparent. The
map artwork is opaque from x = 480 onwards; in the crossfade band its faded part is
semi-transparent too, so the backdrop shows through there. Size, layout and placeholders are
unchanged.

The flag replaces the opaque sheet rather than adding to it; run twice to get both.

## Output

`<Killer>-<Map>-map.png`, with spaces and other punctuation turned into `-` and apostrophes
removed: `The-Lich-Dead-Dawg-Saloon-map.png`, `The-Trapper-Wreckers-Yard-map.png`.
With `--transparent` the name ends in `-map-transparent.png`
(`The-Lich-Dead-Dawg-Saloon-map-transparent.png`), so both variants can share one `--out`.

The embedded metadata has `kind: "killer-map"`; see [metadata.md](metadata.md#killer-map).
