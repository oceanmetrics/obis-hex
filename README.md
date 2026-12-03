# obis-hex

> **Frozen since 2026-10-22:** OBIS hex is moving to the [Ocean Metrics Atlas](https://oceanmetrics.io/atlas/)
> (build week 4, 2026-11-20 to 11-26, when this address redirects); bug fixes only. The redirect is active since
> 2026-10-24 (`?noredirect=1` keeps this app): [`docs/redirects.md`](docs/redirects.md).
>
> The parity checklist for the fold-in (every feature and URL key, where it goes, what ticks it):
> [`docs/parity.md`](docs/parity.md).

OBIS biodiversity indicators on H3 hexagons, computed from Parquet in the browser.

Live at <https://oceanmetrics.io/obis-hex/>. This is a serverless replacement for the Shiny app
[app.marinesensitivity.org/h3-db](https://app.marinesensitivity.org/h3-db/): a static Svelte 5 page
on GitHub Pages that reads Parquet straight from object storage (`storage.oceanmetrics.io`) with DuckDB-WASM (one file per view for the
coarse resolutions, only the partitions covering the viewport for the fine ones) and draws the
cells with deck.gl's `H3HexagonLayer`, flat or on a globe. No hexagon geometry is shipped: deck.gl
builds each cell from its H3 index.

## How it runs

"Serverless" here means no server of ours computes a map for the precomputed layers: GitHub Pages
serves the app, the storage host serves the Parquet, and the browser does the rest. Two things are the
exception, both computed on request by the h3t service on the msens VM, behind a Varnish cache: the
**Any taxon (WoRMS)** layer (`aphia:<id>`) and the **species in a hexagon** listed in the Cell pane. The data is built monthly on that VM too (obisindicators
`refresh_obis_h3.sh`, scheduled from erddap-places; the build pipeline and its diagram are in
obisindicators [`data-raw/README.md`](https://github.com/marinebon/obisindicators/blob/main/data-raw/README.md#monthly-obis-h3-refresh-refresh_obis_h3sh)).

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser<br/>(Svelte, DuckDB-WASM, deck.gl)
  participant GH as GitHub Pages<br/>oceanmetrics.io/obis-hex
  participant ST as storage.oceanmetrics.io<br/>obis-h3/ and gazetteer/
  participant C as CARTO<br/>basemap
  participant H as h3tcache (Varnish)<br/>→ h3t on msens
  B->>GH: index.html, JS, CSS, DuckDB wasm (static, from pages.yml)
  B->>ST: obis-h3/latest.json (no-cache, 3 s timeout)
  ST-->>B: base = …/obis-h3/vYYYYMMDD/
  B->>ST: release.json, files.parquet, stats.parquet, taxon_groups.parquet (once per page)
  B->>C: style, vector tiles
  Note over B: planView(): layer × period × res × viewport → one whole file or the parent partitions in view
  B->>ST: GET the Parquet file(s)
  ST-->>B: h3 + indicator columns → DuckDB-WASM → H3HexagonLayer
  Note over B: a pan fetches only new partitions, switching indicator fetches nothing
  opt Place picked (② Place)
    B->>ST: gazetteer/ places_index.parquet, places.pmtiles (outline)
  end
  opt Any taxon (WoRMS): layer aphia:id
    B->>H: taxon?q=, subtree?aphiaid=&res=[&decade=][&bbox=]
    H-->>B: Parquet (Varnish keeps it 7 days) → DuckDB-WASM part_cache
  end
  opt Cell pane open on a hexagon
    B->>H: cell?h3=[&aphiaid=|&eov=|&rank=&taxon=][&decade=]&release=
    H-->>B: JSON species list (records, first/last year), Varnish 7 days
  end
```

| host | what | ours? |
|---|---|---|
| GitHub Pages | the built app (`dist/`), DuckDB-WASM self-hosted (no CDN) | static |
| `storage.oceanmetrics.io` | `obis-h3/` release (Parquet), `gazetteer/` (places index, PMTiles); the storage Worker over R2, CORS `*` with Range; the one base is `src/lib/storage.ts` | static |
| CARTO | basemap style and tiles | third party |
| `h3tcache.marinesensitivity.org` | Varnish → h3t (FastAPI + read-only DuckDB over the OBIS H3 store) on msens; only for `aphia:<id>` and the Cell pane's species list | **server** |
| Google Apps Script | feedback Send (Sheet, mail, GitHub issue), only when configured | third party |

## What it shows

An MBON product built on the [`@marinebon/ui`](https://github.com/marinebon/ui) kit (v0.4.1): the map is
the page, and everything else follows the calcofi.io/explore anatomy (`docs/ui-assessment.md`).

- **Header**: the MBON wordmark, *OBIS hex* and its tagline, **Help ▾** (see "Help, the tour and
  feedback"), the feedback bubble and the theme toggle. The theme is the kit's (stored as
  `mbon-theme`) and drives the CARTO basemap (dark-matter / positron); a link's `t=` still wins.
- **The title sentence is the controls**, in the order dataset → place → method:
  "**Seabirds** (EOV), **all years**, **worldwide**, **~12,400 km² hexagons**: **ES(50)**". The OBIS
  snapshot and the resolution (`res 3 (auto)` or `(fixed)`) are in the footer, not the sentence. Each bold part is a chip whose popover holds the same control as its Controls tab.
  The second line is the colour scale (viridis over p02–p98, the release's for the view or the loaded
  hexagons') and the count, which for ES(50) is the coverage caveat: "9,196 of 26,361 hexagons have
  ≥ 50 records". *Worldwide* means the whole layer is loaded (one file); *in view* means only the
  parent partitions covering the map (or the live layer's bbox), and the count is for those. With a place
  filter the place part reads "in Monterey Bay NMS" (or "in <collection> (every place)"), and viewing places
  the hexagon part reads "per place" (see "Filter and summarize by place").
- **Controls** (the left, the stage's full height, numbered; the Time strip starts to their right):
  ① **Metric**, the dataset step: a taxon and an indicator, which only mean something together (as an
  ERDDAP dataset and its variable), on two sub-tabs. *Taxon*: one picker, filling the pane, of All taxa, the 7 Essential Ocean
  Variables (IOOS definitions, as in `obisindicators::obis_eov_seeds()`), the taxon groups by phylum,
  class and order, and by family once a release has them (from `taxon_groups.parquet`, most records first,
  record counts on a log bar, common names for the groups people look for; the ~5,800 families are listed
  only while searching, so they do not bury the list), and **Any taxon (WoRMS)**: the children of any WoRMS AphiaID,
  computed live by the h3t subtree service (see below; the one layer not in the static release).
  ② **Place**: go to a sea or ocean, or search any of the 14,734 places of the Ocean Metrics gazetteer (sanctuaries, leases, planning areas, lines, undersea features; the place is outlined and credited, see "Place outline"), hexagon size (auto from zoom, the Shiny app's
  mapping capped at 7, or 5 with a decade on a release layer; or pinned), the period, flat or globe.
  ① Metric's *Indicator* sub-tab: ES(50), species richness, Shannon H′, Simpson Σp², records, each with a line of
  meaning; *More options*: ramp domain (whole release / loaded hexagons), fill opacity, basemap labels.
  ③ **Share**: Download PNG (the title, scale, release and link stamped on it), Copy link, *Cite this
  data* (the release citation, then OBIS's own line), and *SQL & timing* (the partition path, bytes, cells, ms,
  partitions fetched/cached, the stats table and the copyable SQL or request URL).
- **Time strip** (bottom): records per decade for the current layer (the sum of `n` over the res-1
  decade files, one query per layer after the map has loaded, ~90–150 KB once); brushing a decade
  selects it, a click returns to all years. Decades exist for all taxa and the EOVs at res ≤ 5, and
  at any res for a WoRMS taxon; taxon groups say so instead.
- **Cell** (right edge): a pill that lights when a hexagon is clicked (the hexagon is outlined in pink, 6 px,
  until another is clicked or the map is clicked off the cells); open it for all five indicators
  and the species recorded there (the top 10 with records and first–last year; expand the pane for all
  of them, a filter, sorting and a CSV; see "Species in a hexagon"). Hovering a hexagon shows the
  indicators too.
- **Footer** (kit): built by Ocean Metrics · OBIS data date · WoRMS version · resolution · version · bytes · ms · source (the release id and the data build date are in About and Cite this data).
- **Phone**: the panes become bottom sheets (Controls folded at first), the footer wraps.
- The URL hash holds the whole view, so any link reproduces it (see "URL" below). Old links to the
  Shiny app open the same view here once Caddy redirects them (see "Legacy URLs").

## URL

`#i=es&l=eov:fish&p=1990&r=auto&o=0.85&t=dark&d=release&g=flat&c=-20,5,1.4` — indicator, layer,
period, resolution, opacity, theme, ramp domain, projection, centre and zoom, in that order. All are
always written except the projection `g`: the map opens on the globe by default (0.5.1), so `g=flat`
is written for the flat map and `g` is left out for the globe (a link without `g` is the globe; an
older `g=flat` link still opens flat). 0.4.0 added layout keys, written only when not at their
default and after the keys above (tested):

| key | value | default |
|---|---|---|
| `k` | Controls tab: `taxon`, `place`, `indicator`, `share` | `taxon` |
| `cc=1` | Controls folded to its pill | open (folded on a phone when the link does not say) |
| `tc=1` | Time strip folded | open |
| `x` | the selected hexagon (H3 index); lights the Cell pill | none |
| `xo=1` | the Cell pane open | folded |
| `b=0` | basemap labels off | on |
| `pl` | the outlined gazetteer place: any id of the gazetteer index, percent-encoded (`NMS:MBNMS`, `GEBCO:1001`, `BOEM:OCS-A%200512`; letters, digits, `: _ - .` and spaces, 1-80 characters; 0.5.2, any id since 0.7.0) | none |
| `pc` | the place's gazetteer collection (`boem_wind_leases`), written only when the id occurs in more than one collection; without it the first collection that has the id opens (0.7.0) | none |
| `f` | the place filter (0.10.0): `f=<collection>` every place of a gazetteer collection, `f=<collection>\|<id>` one place, `f=<collection>\|<id>,<id>,…` a set (sorted, so one spelling; at most 500); `\|` and `,` are not in the id alphabet, so nothing is escaped. A malformed value drops the whole filter | none (everywhere) |
| `v=places` | view as places: one colour and one table row per place of the filter (0.10.0) | hexagons |

No key was renamed, so no alias is needed; with no `t=` the theme is `?theme=`, then the stored kit
choice, then dark (the old default).

Query parameters (before the `#`) are switches, not view state: `?tour=off` (no welcome card, no
tour: screenshots and figures use it), `?tour=on` (replay the tour), `?modal=about|sources|keys` (open
that Help modal), `?theme=`, `?data=` and `?h3t=` (see below), `?legacy=` (see "Legacy URLs").

Not here: custom SQL, year ranges finer than decades, report export.

## Help, the tour and feedback

Modelled on calcofi.io/explore ("Help, the tour and feedback"). Logic in `src/lib/help/` and
`src/lib/feedback/` (tested in `tests/help.test.ts`); components `Welcome`, `Tour`, `Modal`,
`FeedbackDialog`.

- **Welcome card** (*Start here*): on a first visit (localStorage `obis-hex-welcome`), a small card over
  the map with two doors, *Show me seabird diversity* (seabirds EOV, res 3, worldwide) and *Zoom into a
  sanctuary* (class Aves, res 7, Monterey Bay), and three worked questions (hard corals by records;
  sea turtles in the 2010s; ES(50) in the Caribbean). Each is a link to a URL state; the theme and
  layout are kept.
- **Tour**: *Help ▾ → Take the tour*, the `?` key, or `?tour=on`. No library: a ring around one part
  of the page and a card with Skip / Back / Next (Done on the last). Nine stops in the page's order:
  the sentence → ① Metric: taxon → ① Metric: indicator → the legend and the coverage line → ② Place → the
  Time strip → the Cell pill → ③ Share → Help. Keys: ← → (PageUp/PageDown) move, Home/End jump, Esc ends;
  focus sits on Next and returns where it was. A stop on a Controls tab opens that tab (and unfolds
  Controls); the tab and folds are restored when the tour ends. Animated only without
  `prefers-reduced-motion`. The stops' words are `TOUR_STOPS` in `src/lib/help/tour.ts`.
- **Help ▾**: Take the tour · Guide ↗ (<https://marinebon.org/tools/obis-hex/>) · Start here · About
  (what the app is, the OBIS snapshot and release, the obisindicators version, who built it, the
  licence, *Cite this data*) · Data sources and attribution (OBIS with its citation and licence terms,
  WoRMS with its DOI, the IOOS MLDN EOV definitions, CARTO, the software credits; also
  `?modal=sources`) · Keyboard · What defines each EOV? ↗ · Register a product.
- **Keyboard**: `?` tour, `t` theme, `g` globe/flat, `1`–`4` Controls tabs, `+`/`-` zoom, `Esc`
  closes. Never while typing or with Ctrl/Alt/Meta held; only Esc while a dialog or the tour is open.
- **Feedback** (the speech bubble in the header): a note, an optional email ("optional, so we can
  reply; not published"), a picture of the view (the title band and the stage: map, sentence, panes;
  the header and footer are cropped, the map is composited from its own WebGL canvases) with a
  rectangle, arrow and text mark-up in one of three colours (pink by default, yellow, blue:
  `colors.ts`, the one place a canvas colour is written), and a checkbox "include a link to this
  view" (on by default; unticked, the `url` key is absent from the payload).
  - **Send** is the one button, always shown. It is enabled when an endpoint is configured
    (`VITE_FEEDBACK_URL`, set as the repo variable of that name and passed to the build in `pages.yml`,
    or the localStorage key `obis-hex.feedback_url` for a test without a rebuild; `endpoint.ts`), there
    is a note and the email, if given, looks like one (`sendUi()` in `sendState.ts`). `postFeedback.ts`
    POSTs `payload.ts`'s body (`app: "obis-hex"`, kind, text, email only when given, url only when
    ticked, the release id and OBIS snapshot, version, viewport, theme, user agent, the sentence and the
    resolution, the image, and the script's honeypot key `website`, always empty: the dialog has no trap
    input since 0.7.5, because browser autofill filled it) as `text/plain` to the shared Ocean Metrics Apps Script (runbook:
    erddap-places `docs/feedback.md`), which writes a Google Sheet row, mails the recipients and opens a
    GitHub issue labelled with the kind. The email goes to the Sheet and the mail only, never into the
    issue. States: Sending, Sent, or failed.
  - **The GitHub issue is a link, not a button.** One notice line under Send reads "Sending is not set
    up yet; *open a GitHub issue* instead." (no endpoint) or "It could not be sent; *open a GitHub issue*
    instead." (after a failed send). The link opens `github.com/oceanmetrics/obis-hex/issues/new`
    prefilled (title, note, view URL if ticked, sentence, release, app version, viewport, theme; label
    `feedback`) and copies the screenshot to the clipboard to paste in. The body is cut to keep the URL
    under 7,500 characters (the note is trimmed, never the details). The email is never in it. There is
    no Copy report or Download PNG in the dialog (the screenshot is in the payload; the Share tab still
    downloads the map PNG).
  *Register a product* is the same dialog titled "I built something with this" (label `product`). The
  dialog and `html-to-image` load only on click. Tests: `tests/feedback.test.ts`.

## Any taxon (WoRMS): the subtree service

The release precomputes all taxa, the EOVs and phylum/class/order groups. The children of an
arbitrary WoRMS AphiaID (a genus, a family, a species with its subspecies, an infraorder like
Cetacea) cannot be precomputed, so this one layer is served live by the h3t subtree endpoint
(MarineSensitivity/server `h3t/`, `app/subtree.py`, a port of obisindicators' taxon-tree CTE and
indicator SQL over the full OBIS H3 store). The app calls it through its Varnish cache,
`https://h3tcache.marinesensitivity.org/h3t/` (override with `?h3t=https://…/h3t/` on the page URL
or `VITE_H3T_BASE` at build time). Code: `src/lib/aphia/h3t.ts`, `src/components/AphiaSearch.svelte`.

- **The control.** The picker's last row searches WoRMS and is listed whatever is typed (the kit's
  `match: "always"`, 0.9.0): type a name the release does not precompute, such as *Cetacea*, and the one
  row left reads "Search all of WoRMS for “Cetacea”…"; Enter opens the search below with that text.
  Before 0.9.0 typing *Cetacea* filtered the row away and the live layer looked gone. The search box (debounced 250 ms,
  at least 2 letters) over `GET taxon?q=<prefix>&limit=20`, listing name · rank · status · records
  (accepted names first). Choosing a row sets the layer key `aphia:<id>` in the hash
  (`#l=aphia:137092`). The title line and the panel show the WoRMS name and rank from
  `GET taxon/<id>`, with a "▸ in WoRMS" link to marinespecies.org. A synonym is kept as chosen
  (the endpoint resolves it to the accepted subtree) and shown as "synonym → accepted name".
- **Data path.** Below res 6, one request per (AphiaID, res, decade) for the whole globe:
  `GET subtree?aphiaid=<id>&res=<r>[&decade=<d>]`. From res 6 the endpoint needs a bbox, so the
  app sends the viewport plus a 25 % margin, rounded outward to 0.5° (wrapped at the antimeridian;
  `w > e` crosses it) and refetches on `moveend` only when that rounded box changes, so small pans
  reuse the response. The app fetches the Parquet itself (for the status, `X-Rows`, `X-Query-Ms`
  and a 65 s timeout), registers the bytes with DuckDB-WASM and inserts them into the same
  `part_cache` table the parent partitions use, keyed by the request URL (`Engine.loadRemote()`),
  so indicators, ramp, hover, cell panel and stats work unchanged and a revisited view is not
  refetched. The ramp domain comes from the loaded cells (there are no release stats; the
  "release" option is disabled). The footer shows bytes, rows, the server's query time
  (`X-Query-Ms`) and the browser's round trip; the SQL panel shows the request URL instead.
- **Limits** (the service's, see its README "Subtree endpoint"): at most 200,000 cells per
  response (413), a bbox required from res 6 (400), a 60 s query timeout (504), 2 concurrent
  queries. On 413 the app steps down one resolution at a time (back to one global request below
  res 6) and says so ("Over 200,000 cells at res 7 in this view: showing res 5. Zoom in for res
  7."); 413s are remembered for 60 s, as the cache does. Other errors and timeouts are one line in
  the stats panel, never a silent blank map. A health probe (`GET health?t=<now>`, cache-busted)
  at startup greys the option out when the service is down.
- **Timings** (2026-10-08, from the browser, cache misses): Megaptera novaeangliae (137092) res 4
  48.6 KB, 11,645 cells, 2.4 s on the server; Cetacea (2688) res 3 139 KB, 14,973 cells, 1.5 s;
  class Mammalia (1837) res 7 over Monterey Bay 9.3 KB, 531 cells, 2.2 s; Animalia (2) res 5 is
  over the cap, so res 4: 2.3 MB, 180,091 cells, 7.9 s. Repeats come from Varnish (7 days).

## Data layout (v2)

**Which release the app reads.** `https://storage.oceanmetrics.io/obis-h3/latest.json`
is the pointer, written by the monthly refresh (erddap-places `obis-h3.yml`, obisindicators
`data-raw/refresh_obis_h3.sh`; `max-age=300`):
`{"release":"vYYYYMMDD","base":"https://storage.oceanmetrics.io/obis-h3/vYYYYMMDD/","obis_snapshot":"YYYY-MM-DD","built_at":"…"}`.
A `base` (or a `?data=`) that names the retired S3 bucket is read from the storage host instead, same keys
(`rebaseStorageUrl()` in `src/lib/storage.ts`, since 0.11.4).
At startup `resolveDataBase()` (`src/lib/release/release.ts`, async) takes, in order: `?data=`,
`VITE_DATA_BASE` (both synchronous), the `base` of `latest.json` (fetched with `cache: "no-cache"`
and a 3 s timeout, counted while the page is free since 0.11.1; it must be an https URL without credentials), and finally the constant
`PUBLIC_DATA_BASE` (`v20260728`). Any failure of the fetch (404, network error, timeout, bad JSON)
falls back to the constant, so the app never waits on, or breaks because of, the pointer. **A new
release therefore needs no redeploy**: the monthly job writes the new `vYYYYMMDD/` folder, then
`latest.json`, and the next page load (within about five minutes) reads it; the footer shows its
OBIS data date and WoRMS version (About and Cite this data give the release id and the build date). Until the first refresh writes the file the fetch fails (the host answers
404; the browser logs one failed request) and the constant applies. The constant is only a
fallback: bump it when convenient, not for each release. Tests: `tests/release.test.ts`.

Release `v20260728` at
`https://storage.oceanmetrics.io/obis-h3/v20260728/` (written by
`obisindicators::obis_h3_export_parquet()` 0.7.1, then on branch `export-parquet`, merged to `main` 2026-10-12; the storage host allows
GET/HEAD with Range from any origin):

| file | what |
|---|---|
| `release.json` | release, OBIS snapshot, layers with row/file/byte counts and `parent_res`, column docs |
| `files.parquet` | the manifest: `layer, path, url_path, rows, bytes, parent` for every file (HTTP cannot glob) |
| `stats.parquet` | per layer × key × rank × decade × res × variable: min, p02, p50, p98, max, n_cells |
| `taxon_groups.parquet` | `kind, rank, taxon, label, n, n_cells_res1, path, url_path` |
| `all/res=1..5/` | all taxa, one file per res |
| `all/res=6,7/p=<parent>/` | all taxa at res 6 / 7, one file per res-2 / res-3 parent cell |
| `eov/eov=<eov>/res=1..7/` | per EOV; res 6/7 split by parent like `all` when over 50,000 cells |
| `taxon/rank=<rank>/taxon=<taxon>/res=1..7/` | per taxon group; res 6/7 split by base cell (res 0) when over 50,000 cells |
| `decade/all/decade=<d>/res=1..5/` | all taxa by decade (never split) |
| `decade/eov/eov=<eov>/decade=<d>/res=1..5/` | EOV by decade (never split) |

Each partition is one `data_0.parquet` with `h3` (hex string), `cell_id`, `n`, `sp`, `shannon`,
`simpson`, `es`. Whole files run from under 1 MB (res ≤ 3) to 7.6 MB (`all/res=5`); a parent
partition is a few KB to a few hundred KB. Layout v1 had whole res-6/7 files (`all/res=7` was
33 MB); the v2 export (2026-10-07) replaced them in place: 158,475 files, 855 MB.

`files.parquet` `parent` is the partition's parent cell (NULL for a whole file); its H3 resolution
is the parent resolution, so the app needs no layout constants and a release may mix whole and
split resolutions (small EOVs stay whole at res 7). The app also reads `p=` from the path, so a v1
release still loads.

Taxon names are percent-encoded on disk by DuckDB (`taxon=Apicomplexa%20incertae%20sedis`), so the
HTTP URL needs the `%` encoded again (`%2520`). The app never builds either encoding: it indexes
`files.parquet` rows by their decoded partition values and fetches the row's `url_path` as-is
(`src/lib/release/manifest.ts`).

## Viewport loading

For a split resolution (`src/lib/view/viewport.ts`) the app covers the visible bounds with h3-js
`polygonToCells` at the parent resolution (split at the antimeridian, in strips of at most 90°),
adds a ring of one cell (`gridDisk`) so cells that only clip the edge are included (for the taxon
layer's res-0 base-cell parents a ring would mean 7 continent-sized files for a small view, so
coarse parents use H3's "overlapping" containment instead, with no ring), keeps the
parents the manifest has, and loads them into a DuckDB table `part_cache` (one `read_parquet` of
the new files; each file is fetched once and kept, least recently used dropped beyond 512). The
view is a `UNION` of the cached partitions in DuckDB. On `moveend` the cover is recomputed and only
new partitions are fetched. The footer shows `n of N partitions`, their bytes, cells, how many were
fetched for this view and how many are cached.

A view may load at most 64 parents (`MAX_PARENTS`); past that (a pinned res 7 at a low zoom) the app
steps down one resolution at a time, to a whole file at res 5 at worst, and says so in the stats
panel. Measured on the global release, 1512×798 window, auto resolution, Monterey Bay:

| zoom | res | partitions | bytes | cells |
|---|---|---|---|---|
| 9.0 | 7 | 7 of 36,893 | 118 KB | 7,993 |
| 8.3 | 7 | 13 | 156 KB | 10,695 |
| 7.5 | 6 | 7 of 5,799 | 117 KB | 7,911 |
| 7.0 | 6 | 12 | 194 KB | 12,569 |
| 5 (res 7 pinned) | 5 (fallback) | whole file | 7.3 MB | 657,311 |

(v1 loaded the whole 33 MB `all/res=7` or 17 MB `all/res=6` for each of these.) A pan of a third of
the window at zoom 8.3 fetched one new partition. The manifest itself grew to 1.25 MB with the
158k rows; it is read once per page.

## Globe

MapLibre GL 6 has `projection: { type: "globe" }`, and deck.gl 9.4's `MapboxOverlay` (non-interleaved,
as used here) follows it: on a globe projection it swaps its `MapView` for a `_GlobeView`, and
`H3HexagonLayer` switches to its polygon path there (a globe viewport has a `resolution`). Checked
with screenshots at res 1–4, including cells across the antimeridian (Fiji, `c=178,-20`) and the
coastline at zoom 5 (Florida, Cuba, Yucatán): the hexagons sit on the sphere, cull at the limb and
match the basemap. So the globe is a plain URL field (`g=flat` for the flat map; the globe is the default since 0.5.1 and writes no key) with a toggle,
re-applied on every style load (a theme swap replaces the style); no separate MapLibre fill layer
was needed. Cells with no value (ES(50) where n < 50) are transparent, so over the dark basemap's
land they read as near-black, as in the Shiny app.

## Place outline

The **Place** picker lists the whole published [Ocean Metrics
gazetteer](https://storage.oceanmetrics.io/gazetteer/): 14,734 places in 22 collections (NOAA sanctuaries
and monuments, MPA inventory, BOEM leases and planning areas, CalCOFI lines and stations, maritime limits,
cables, GEBCO undersea features ...), as one group per collection in the manifest's order, after a
**Seas & oceans** group of 13 camera presets (world, five oceans, Caribbean, Gulf of Maine, North Sea,
Mediterranean, Great Barrier Reef, Coral Triangle, Benguela; they have no gazetteer feature). One search box
searches both: every word must match a place's name or id (case and accents ignored), ranked exact, prefix,
word prefix, substring (`searchPlaces()` in `src/lib/places/index.ts`). Without a query each group shows
its first 50 places by name and a "… N more, type to search" row, and `boem_wind_planning_rescinded` and
`noaa_submarine_cables` (thousands of near-identical rows) stay hidden until the user types.

Choosing a place outlines it on the map, fits the map to its bounds (`fitBounds`, `maxZoom` 10) and credits
its collection; choosing a sea clears the outline and flies to its camera. The selection is the URL key
`pl=<place_id>` (`AppState.place`), plus `pc=<collection>` (`AppState.placeColl`) only when the id occurs in
more than one collection (three `BOEM:OCS-P 056x` ids are in both `boem_wind_leases` and
`boem_pacific_og_leases`). A pre-0.7.0 link `pl=NMS:MBNMS` still works: the 20 original places are the
`places` collection of the index. The index unwraps the bbox of a polygon that crosses the antimeridian
(37 rows; Papahānaumokuākea is 177.8 to 199.0, centroid 188.0), and MapLibre accepts longitudes beyond 180, so
those are fitted like any place. A bbox that still spans -180..180 (12 rows, mostly GEBCO) cannot be fitted:
it gets its centroid and a zoom from its latitude span. A single point (a station) opens at zoom 8.

- **Where the data is read from**: `<bucket>` below is `https://storage.oceanmetrics.io` (`STORAGE_BASE` in
  `src/lib/storage.ts`, the one place the host is named). The manifest `<bucket>/gazetteer/index/layers.json` (the canonical path;
  `<bucket>/gazetteer/layers.json` is the fallback; per collection: `slug`, `title`, `attribution_html`,
  `license`, `citation`, ... ; its `pmtiles` URL is rebuilt from the manifest's
  `base_direct`, or from the constant `GAZETTEER_BASE` when `base_direct` is absent or unusable, see below) and the index `<bucket>/gazetteer/index/places_index.parquet` (1.1 MB; one row per
  place with `bbox` and centroid). The index is read with the app's DuckDB engine
  (`loadIndex()`: `SELECT place_id, name, ..., bbox.xmin AS xmin ... FROM read_parquet(<url>)`, no
  per-row attribution), the first time the Place panel opens or at once when the hash has `pl=`. The picker,
  the search and the index reader are a lazy chunk (`PlaceGate.svelte` loads `PlacePanel.svelte` and
  `places/index.ts`; 4.1 KB + 4.4 KB raw), so the static path stays under budget. Places are keyed by
  (collection, `place_id`): ids repeat across collections, and 86 contain spaces.
- **Source**: `<bucket>/gazetteer/<collection>/places.pmtiles`, source layer = the collection's slug, feature
  property `place_id`, read by range requests through the `pmtiles` protocol (`pmtiles` 4.5). Since 0.11.4 the
  storage host is used: it answers 206 with `Access-Control-Allow-Origin: *` and exposes `Content-Range`
  (until the storage Worker replaced it, that host answered a 302 without CORS headers, which browsers reject
  before following, so the app read the S3 bucket's own URL). The outline map adds a collection's source the
  first time one of its places is chosen and keeps it; switching collection only changes the filters.
- **Why a second map.** deck.gl draws the hexagons on its own canvas above every MapLibre layer, and an
  interleaved deck does not run on MapLibre 6 (deck 9.4 reads `map.transform`, gone in 6, and throws on
  every frame). An outline layer on the main map therefore sat under the 85% opaque hexagons and was
  barely visible. `createOutlineMap()` (`src/lib/map/map.ts`) stacks a second, transparent MapLibre map
  (no basemap, `pointer-events: none`) above deck, follows the main camera (centre, zoom, bearing, pitch,
  padding) on every `move` and `resize`, and per collection draws a 2.5 px line over a 5 px casing for
  polygons and lines, and a circle for points (filters
  `["all", ["==", ["get", "place_id"], <id>], ["!=", ["geometry-type"], "Point"]]` and `"=="` for points).
  Its style never changes, so a basemap swap needs nothing re-added; the theme only recolours the layers
  (white on dark, the kit's `--facet-place` navy on light) and the projection (globe or flat) is mirrored.
  `.map` is `isolation: isolate` so the outline and deck stay below the Controls and Cell panes. The PNG
  export draws the outline canvas too.
- **Labels above the hexagons (0.7.5).** For the same reason the basemap's labels sat under the hexagons.
  `createLabelMap()` stacks one more transparent map, made first so it sits between deck and the outline,
  styled with the basemap's symbol layers only (`labelStyle()`, which also sets their visibility and the
  projection in the style, so a theme swap keeps both); the main map loads the basemap without them
  (`splitStyle(style, "base")` through `setStyle`'s `transformStyle`). Both overlays share
  `createStackedMap()` for the camera follow. The PNG export draws map, deck, labels, outline.
  Deck's hover tooltip is lifted above both (0.8.2): the top-left control corner holding deck has
  `z-index: auto`, and deck's widget container `.fill` is at 5.
- **Attribution**: the main map's attribution control carries OBIS, the basemap and, for the selected place,
  `Places: <attribution_html of its collection>` (`creditsFor()`; links open in a new tab, a link already
  credited elsewhere stays plain text). MapLibre has no setter for a custom attribution, so the control is
  replaced when the credited collection changes. Help → Data sources lists the gazetteer, with the selected
  collection's citation and licence from the manifest.
- **`base_direct`** is `https://storage.oceanmetrics.io/gazetteer/` today (2026-12-03). Older manifests named
  the S3 bucket: `https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/gazetteer/`, and before that
  `https://oceanmetrics.io-public.s3.amazonaws.com/gazetteer/`. `directBase()` (`places/urls.ts`) reads either
  from the storage host (`rebaseStorageUrl()`, same keys; `tests/places.test.ts` keeps such a manifest as its
  fixture). Any other `base_direct` is used only when it is https and not a virtual-hosted S3 URL whose
  bucket name has a dot (the S3 wildcard certificate does not cover it, so a browser refuses it; `curl`: "no
  alternative certificate subject name"); otherwise the constant `GAZETTEER_BASE` applies.
- **Known limits**: the 12 bboxes that still span -180..180 are placed by their centroid, which is only the
  average of the two halves of a split geometry.

## Filter and summarize by place (0.10.0)

The Place tab's **only hexagons in** (everywhere · this place · all of its collection) and **view as**
(hexagons · places) follow CalCOFI explore's Area filter and Regions lens, on H3, with three roles kept
apart: the outline (`pl=`) says where to look, the filter (`f=`) which hexagons count, the view (`v=`) how they
are shown.

- **Membership, not geometry.** The gazetteer publishes, per polygon collection, which H3 cells of res 1–7
  each place covers and the share of each cell's area inside it (places repo, `scripts/build_h3_membership.py`;
  layout in its README, "H3 membership"): `<collection>/h3/membership.json`, res 1–5 one file each, res 6–7
  split by the same res-2 / res-3 parents as the release, and `h3/parents.parquet` (which parents hold each
  place). `layers.json` advertises it as the row's `h3` only while it was built from the published
  `places.parquet`; points and lines have none (the filter then says so and shows every hexagon). A cell is
  listed when ≥ 1% of it is inside the place or it holds ≥ 1% of the place (Ben, 2026-10-14: "intersected and
  area-weighted ... keep anything over 1%").
- **Filtering** (`src/lib/places/membership.ts`, the lazy places chunk) reads the membership files the view
  needs through the engine (`SELECT filename AS url, place_id, h3, share ... read_parquet([...], filename =
  true)`, every value through `lit()`), each file once (`MemberCache`): the one file at res 1–5; at res 6–7 the
  parent files in view (the data plan's own parents, else `coverCells()` of the view) and, for chosen places,
  the parents that hold them. `filterPartition()` keeps the loaded cells a chosen place covers (a cell's share
  over several places is their sum, capped at 1), so the ramp, view stats, coverage line and Cell pane all
  follow. While the membership loads nothing is drawn rather than the unfiltered view; a view too wide for
  the parents at res 6–7 says "zoom in". The filter's places are outlined thinly under the selected place's
  outline (`setAreas()` on the outline map).
- **Viewing places** (`v=places`): the hexagons are hidden and each place of the filter is filled with its
  value on the outline map (`fill-color` a `match` on `place_id`, viridis over the places' own min–max), the
  sentence reads "… in National Marine Sanctuaries (every place), per place (from ~253 km² hexagons,
  area-weighted): ES(50) (mean of the hexagons)", and the Place tab lists one row per place (`placeSummary()`):
  hexagons with data, **records = Σ n × share** (records add up, so this is the place's own, area-weighted),
  and for the other indicators **the share-weighted mean of the hexagons' values**, sortable, with a CSV
  (`summaryCsv()`). A row's box takes the place out of (or puts it back into) the filter's set; its name
  outlines the place and fits the map.
- **The science caveat.** ES(50), richness, Shannon and Simpson do not add up across hexagons: the mean of a
  sanctuary's hexagon ES(50) values is not the sanctuary's ES(50). The table, its CSV header
  (`es_mean_of_hexagons`), the legend and the sentence say so. A place's own indices need its species counts
  pooled over its cells, which is the obisindicators per-place layer (pooled, area-weighted species counts per
  place × layer × decade, built in the monthly refresh); until a release carries it, every per-place value
  other than records is a statistic of the hexagons.
- **At res 6–7** only the parent partitions in view are loaded, so a place larger than the view is
  summarized over its loaded hexagons; zoom out (res 5 and coarser are whole files) for whole places.

## Species in a hexagon (0.11.0)

Which species make up a hexagon's records and richness ([#5](https://github.com/oceanmetrics/obis-hex/issues/5)).
Opening the Cell pane on a selected hexagon asks the h3t service's cell endpoint (MarineSensitivity/server
`h3t/app/cell.py`; its README, "Cell endpoint") for the species in that cell, filtered as the map is:

`GET https://h3tcache.marinesensitivity.org/h3t/cell?h3=<hex>[&aphiaid=<id> | &eov=<eov> | &rank=<rank>&taxon=<name>][&decade=<yyy0>]&release=<release id>`

- **Same numbers as the hexagon.** The endpoint reads the store the release is exported from (`occ_h3`, which
  keeps only records with a species), with each layer's own filter: none for all taxa, the store's `eov` table
  for an EOV, the rank column for a taxon group, the WoRMS subtree for `aphia:<id>`, `date_year` for a decade.
  So the list sums to the cell's records (`n`) and counts its richness (`sp`). Checked on the global store
  (`obis_h3_global_v20260728`) for the 5 busiest cells of every layer and resolution
  (`h3t/tests/test_cell_store.py`): every list equal. If the service runs another release than the one the
  map reads (the store swap on the VM is a separate step from publishing `latest.json`), the totals can differ
  and the pane says which release each is from (`totalsNote()`).
- **What a row holds.** The species (its WoRMS species-rank AphiaID, linked to marinespecies.org), class and
  family, records, share of the hexagon's records, and the first and last **year** with a record (the store
  keeps years, not dates; "—" when none of a species' records has a year). Most records first.
- **In the pane.** A line "54 species · 4,885 records", the top 10, and "All 54 species ▸", which expands the
  pane over the map: a filter (every word must match the name, class, family, order or phylum), sorting by
  any column, the first 500 rows (the CSV has all), and **CSV**
  (`obis-hex_species_<h3>_<layer>_<period>_<release>.csv`). Esc restores the pane.
- **Requests.** Only while the Cell pane is open on a hexagon (the hexagon is already in the URL, `x=` and
  `xo=1`, so a link opens the same list). Parameters in a fixed order, `release=` last so each release gets
  fresh cache entries; the module keeps the last 32 lists. The map never waits on it. When the service is
  down or the request fails, one line says so and links the OBIS API checklist for the hexagon's polygon
  (live OBIS, so its counts differ from the release's). Code: `src/lib/cell/species.ts` and
  `src/components/CellSpecies.svelte`, a lazy chunk loaded on first use (3.3 + 2.0 KB gzip, not in the entry).
- **Timings** (the endpoint on the Mac mini, global store): 11–42 ms per cell for the release layers, ~165 ms
  for an AphiaID (the taxon tree walk). The largest list, a res-1 cell in the North Sea (`81197ffffffffff`),
  is 8,814 species, 1.76 MB of JSON, 252 KB gzipped.

## Legacy URLs

`app.marinesensitivity.org/h3-db/?<bookmark>` is meant to 302 to
`https://oceanmetrics.io/obis-hex/?legacy=<bookmark>` (Caddy block and the full mapping table in
[docs/redirect.md](docs/redirect.md)). On load the app maps the Shiny bookmark
(`src/lib/state/legacy.ts`) to its hash state, shows a one-line notice when the old view could only
be approximated (custom SQL, a family/genus/species filter, a year range that is not one decade,
several AphiaIDs at once), and removes `?legacy=` from the address bar. "Children of AphiaID"
bookmarks map exactly to the live `aphia:<id>` layer.

## Figures

`npm run figures` reproduces paper 2's app figures from three URL states with Playwright (Chromium
on SwiftShader, 1512×798) and writes `figures/figA_*.png`:

| file | view |
|---|---|
| `figA_app_alltaxa_globe_dark.png` | all taxa, ES(50), res 1, dark basemap, globe |
| `figA_app_seagrasses_globe.png` | seagrasses EOV, ES(50), res 1, light basemap, globe |
| `figA_app_seagrasses_caribbean.png` | seagrasses EOV, ES(50), res 4, the Caribbean, ② Place open (`k=place`) |

Since 0.4.0 each figure shows the MBON layout: the title sentence, the Controls pane, the Time strip
and the footer; the script waits on `.shell[data-ready="1"]` (which now also waits for the ramp's
release stats) and logs the sentence (`.view-title`).

It opens the deployed app by default; `OBIS_HEX_URL=http://localhost:5173/obis-hex/ npm run figures`
uses a local server. The URL states are in `scripts/figures.mjs`. Playwright is pinned to 1.63.0
(the Chromium build the other Ocean Metrics repos already have); a fresh machine needs
`npx playwright install chromium` once.

## Develop

```sh
npm install
npm run dev          # http://localhost:5173/obis-hex/ against the published release
npm run dev:local    # serves a local release at /obis-hex/local-data/ (default ~/data/obis-h3-demo/demo,
                     # override with OBIS_H3_LOCAL=/path/to/release)
npm test             # vitest
npm run check        # svelte-check
npm run build && npm run size-budget
npm run figures      # paper figures (Playwright), see "Figures"
node scripts/shoot.mjs   # the UI assessment states at phone/laptop/projector → docs/ui-assessment/after/
                         # (welcome_* and tour-stop-1_* are the first-visit card and the tour's first stop)
```

A page URL can also point at another release with `?data=https://…/` (https or a same-origin path), which skips `latest.json`.

To build the local demo release (layout v2) from the South Atlantic demo store, in R with
obisindicators 0.7.1 or later (`main`):

```r
devtools::load_all("~/Github/marinebon/obisindicators")
con <- obis_store_connect(path = "~/data/obis/obis_h3_satlantic_v20260728.duckdb")
obis_h3_export_parquet(con, "~/data/obis-h3-demo", "demo", res_decade = 1:5)
```

The demo store has no EOV table and an empty taxon table, so only `all` and `decade_all` have
data there; the app disables the layers a release lacks. `tests/fixtures/release/` is a 100 KB
subset of it (including three res-7 parent partitions), so the engine tests also run in CI.

## Size budget

`npm run size-budget` (copied from MarineSensitivity/atlas) gzips everything `index.html` loads
through static imports and fails if it exceeds the budget or if DuckDB-WASM leaks into that graph.
Measured at 0.3.0 (2026-10-08):

| | gzip | budget |
|---|---|---|
| static critical path (MapLibre 6.10, deck.gl 9.4, h3-js, Svelte, app, CSS) | 601.6 KB (0.3.0) → 631.2 KB (0.4.0) → 637.5 KB (0.5.0) → 637.6 KB (0.5.1) → 646.8 KB (0.5.2) → 647.7 KB (0.6.0) → 647.7 KB (0.6.1) → 648.1 KB (0.7.0) → 648.3 KB (0.7.1, 651.1 KB measured in CI) → 649.8 KB (0.8.1) → 652.8 KB (0.10.0) → 653.6 KB (0.11.0) → 653.7 KB (0.11.2) → 654.5 KB (0.11.3) | 660 KB (650 until 0.7.1) |
| runtime worker (MapLibre's) | 140.2 KB | 150 KB |
| fonts and images (the kit's nine woff2 faces and the MBON wordmark; 0.4.0) | 538.1 KB raw | 600 KB |
| DuckDB-WASM (lazy: JS chunk 45 KB, wasm ~7.8 MB) | not counted | must stay lazy |
| feedback dialog (with the 0.6.0 endpoint, payload and colour code) + html-to-image (lazy, 0.5.0) | 4.9 KB (5.3 KB at 0.6.0, before Copy report and Download PNG went) + 5.3 KB, not counted | must stay lazy |
| the Cell pane's species list (`CellSpecies` + `lib/cell/species`, lazy, 0.11.0) | 3.3 KB + 2.0 KB, not counted | stays lazy (`tests/species.test.ts`) |

The atlas budget is 450 KB; deck.gl and h3-js add roughly 300 KB, hence 650 KB here, raised to 660 KB at 0.7.2 because GitHub Actions' gzip measures the entry about 3 KB larger than a local build (651.1 vs 648.3 KB at 0.7.1) and the gazetteer picker had left under 2 KB of headroom; the next real growth should come out of the entry, not the budget. The viewport
code (`polygonToCells`, `gridDisk`) uses the h3-js already in the bundle for deck.gl, so 0.2.0 (viewport loading,
globe toggle, legacy links) added 4 KB and 0.3.0 (the WoRMS taxon search and subtree loader) another
4 KB; the budget is unchanged. 0.4.0 (the MBON layout on `@marinebon/ui`) added 23.6 KB of JS and
6.5 KB of CSS (gzip), within the 650 KB budget. The kit's self-hosted fonts and wordmark are in the
static graph as assets; they are already compressed, never parsed as script and fetched per face on
use, so they got their own 600 KB budget (`FONT_IMAGE_BUDGET_BYTES`) instead of a raise of the code
budget. 0.5.2 (the place outline) added 9.2 KB, almost all of it `pmtiles` and its `fflate`; 3.2 KB of headroom remained. 0.6.0 (the async `latest.json` resolver, the `@marinebon/ui` 0.3.0 bump; the feedback code is lazy) added 0.9 KB, leaving 2.3 KB; the budget is unchanged. 0.7.0 (the gazetteer picker) added 0.4 KB to the entry (leaving 1.9 KB): the picker, search and index reader are the lazy `PlacePanel` and `places` chunks (2.0 + 2.2 KB gzip, not counted), reached from `PlaceGate`; keeping them out of the entry saved the 1.4 KB that put it at 649.5 KB when they were static. 0.5.0 (welcome card, tour, Help modals, feedback bubble) added 6.3 KB; the feedback dialog and
`html-to-image` are a dynamic `import()`, and `fontEmbedCSS` (an html-to-image identifier) is a
forbidden marker in the static graph, like DuckDB's bundle names. 0.11.0 (the species in a hexagon) added 0.8 KB to the entry; static, it was 4.1 KB, so the list, its table and its fetch are a lazy chunk.

## Versions

- **0.11.4** (2026-12-03): nothing is read from the S3 bucket any more. Every object is also on
  `https://storage.oceanmetrics.io` (the storage Worker over R2: 200/206 with CORS and Range), and the bucket will be
  made read-only and then deleted. `src/lib/storage.ts` is the one place that names the host (`STORAGE_BASE`):
  `latest.json`, the fallback release `v20260728` and the gazetteer (manifest, index, PMTiles, place × H3
  membership) are built from it. A URL the app READS that still names the bucket, path-style or virtual-hosted (the
  `base` of an old `latest.json`, the `base_direct` of an old gazetteer manifest, a shared link's `?data=`), is moved
  to the storage host with the same key (`rebaseStorageUrl()`); the published files name the storage host already.
  `tests/storage.test.ts` fails when any executed file (`src/`, `scripts/`, `public/`, the workflow, the root
  configs) names the S3 host or the bucket, with a two-entry allow-list (the rebase's own pattern; `directBase()`'s
  rule against a foreign dotted virtual-hosted S3 base).
- **0.11.3** (2026-10-22): frozen, with a "moving to" banner. A one-line `Notice` (kind `info`, dismissible for the
  session, sessionStorage key `om-freeze-dismissed`) opens the page: "OBIS hex is frozen. Its layers move to the
  OceanMetrics Atlas in build week 4 (2026-11-20 to 11-26), when this address redirects.", with the link "Open in the
  Atlas ↗". The link is `redirectFor(formatHash(st)).url` (`src/lib/redirect.ts`, the map written in
  `docs/redirects.md`, one test per rule): a layer goes to `/atlas/?c=obis_h3` with `l i p r c` carried (not exact
  until build week 4), an outlined place with no layer to `/places/p/<id>` (exact). **Nothing is activated**: no 404
  page, no JavaScript redirect, no DNS. The banner is the first child of the flex column and the stage gives up its
  height; on a phone it is a tight band. About carries the freeze line; bug fixes only from here. Critical path
  653.7 -> 654.5 KB gzip (budget 660 KB, not raised).
- **0.11.2** (2026-10-15): the selected hexagon is outlined in bright pink (6 px; the feedback marks' `#ff2d95`,
  which no viridis cell has), so the hexagon the Cell pane and its species list describe is plain on the map.
  The outline is its own unpickable layer above the cells (`selectedLayer()`, `src/lib/map/hexLayer.ts`), so
  hover and clicks still reach the cell beneath; it follows `x=`, so a shared link and the PNG show it too.

- **0.11.1** (2026-10-15): startup timeouts count only time the page was free to read the answer
  (`patientTimeout()`, `src/lib/timer.ts`), for `latest.json` (3 s), `release.json` (10 s) and the h3t health
  probe (8 s). A timer that fires late, because a long task held the page (MapLibre and deck.gl building the
  map; seconds on a slow device or with software WebGL), re-arms for 200 ms instead of aborting, so a response
  already waiting in the queue is read. Found taking the 0.11.0 screenshots in headless Chromium: `latest.json`
  answered in 0.36 s, the page was busy for 17.6 s, the 3 s timer won, and the app read the fallback release
  (v20260728, not v20261012) and saw the h3t service as down, which hid the species list. The species request
  no longer waits on the health probe at all: a failed request says so itself.

- **0.11.0** (2026-10-15): the species in a hexagon ([#5](https://github.com/oceanmetrics/obis-hex/issues/5)).
  The Cell pane lists the species behind the selected hexagon's records, from the h3t service's new cell
  endpoint: records and first–last year per species, the top 10 in the pane, all of them (filter, sort, CSV)
  with the pane expanded. The list adds up to the hexagon's records and richness; a note says when the service
  runs another release. When the service is down, the pane links the OBIS checklist instead. See "Species in a
  hexagon". Entry 653.6 KB gzip of 660 KB (+0.8 KB; the list and its table are a lazy chunk, 5.3 KB gzip).

- **0.10.1** (2026-10-14): the gazetteer manifest (`layers.json`) and each `membership.json` are fetched with
  `cache: "no-cache"`. The bucket sent them without `Cache-Control`, so a browser that had loaded the morning's
  manifest kept it heuristically for about an hour after the membership went live and the place filter said
  "no hexagon membership". The bucket's `layers.json` now carries `Cache-Control: no-cache` too.

- **0.10.0** (2026-10-14): filter and summarize by gazetteer place. The Place tab adds **only hexagons in**
  (everywhere · this place · all of its collection) and **view as** (hexagons · places); new URL keys `f=` (a
  collection, one place or a set) and `v=places`. The filter keeps the hexagons a place covers, from the
  gazetteer's new place × H3 membership (the share of each cell inside, ≥ 1%); viewing places fills each place
  with its value and lists one row per place (hexagons, records summed area-weighted, the area-weighted mean of
  the hexagons' values, labelled as such) with a CSV. The title sentence says "in <place>" for the filter and
  "per place" for the view. See "Filter and summarize by place". Entry 652.8 KB gzip of 660 KB (+3.0 KB; the
  membership code and the table are in the lazy places chunk).

- **0.9.1** (2026-10-12): the footer dates the two sources, `OBIS 2026-10-11 · WoRMS 2026-10-01`: the OBIS data date (`obis_snapshot`, from obisindicators 0.7.3 the newest object in OBIS's `occurrence/`, not the day the refresh ran) and the WoRMS ChecklistBank version (`worms_version`). The data build date and the release id, which repeated the run date, are left to About, Data sources and Cite this data; those, and the citation, now say "OBIS data as of" and name the WoRMS version.
- **0.9.0** (2026-10-12): `@marinebon/ui` 0.4.1. The WoRMS search row in the taxon picker is listed whatever is typed and says what it will search for ("Search all of WoRMS for “Cetacea”…"); choosing it opens the WoRMS search with the typed text (regression test in `tests/taxa.test.ts`). Families (`rank=family`, from obisindicators 0.7.2 releases) are a fourth taxon group, listed only while searching (at most 50, "keep typing" past that), except the family on the map; common names added for 18 families people look for (Delphinidae — dolphins, Cheloniidae — sea turtles, …). The README gained "How it runs" (the request diagram and the hosts) and points to obisindicators for the build pipeline diagram.

- **0.8.2** (2026-10-09): the hover tooltip draws above the basemap labels. Since 0.7.5 the labels' stacked map (z-index 3) sat above MapLibre's top-left control corner (z-index 2), which holds deck's canvas and its tooltip, so place names showed through the tooltip. The corner now has `z-index: auto` (no stacking context of its own) and deck's tooltip container is lifted to 5; the canvas stays under the labels. The map's centre (and the globe) now sits in the middle of the part of the map the panes leave open: the camera padding (`mapPadding()`, `src/lib/view/padding.ts`) adds the Controls pane's width on its side to the Time strip's height, so with the Controls open the globe no longer hides its left side behind them and leaves a gap on the right; folding them eases it back to the middle. The `c=` centre is unchanged, so links open on the same place. A pane dragged into the right half pads the right instead; an expanded pane, or one that would leave the map less than 40% of the stage, pads no side. The paper figures, which show the Controls, were re-run.

- **0.8.1** (2026-10-09): `@marinebon/ui` 0.4.0. The full-height Controls, the Time strip beside them, and the taxon list that fills the pane now come from the kit (`Controls fill`, `Picker fill`, `.mbon-fill`), which erddap-places uses as well. The app's own `stripLeft()` (`src/lib/view/layout.ts`), its pane measuring and its CSS overrides are gone. The layout is unchanged: checked at 1400×850, 1100×650 and phone width, and with the Controls folded, shortened and expanded. Entry 649.8 KB gzip of 660 KB.

- **0.8.0** (2026-10-09): the Controls have three tabs: ① **Metric** (sub-tabs *Taxon* and *Indicator*: the taxon and the indicator are one dataset step), ② **Place** (was *Place & scale*), ③ **Share**; keys 1–3. `k=` keeps its values (`k=indicator` opens the Indicator sub-tab; Metric reopens on the sub-tab last shown). The title chips take their tab's colour: the indicator is dataset purple, the period and hexagon size place navy. The Controls run the stage's full height and the Time strip starts to their right (`stripLeft()`, `src/lib/view/layout.ts`; it spans the stage again when the Controls are folded, shortened above it or dragged right), and the taxon list fills the pane at any height: it kept 16rem in a taller or expanded pane ([#2](https://github.com/oceanmetrics/obis-hex/issues/2)).

- **0.7.5** (2026-10-09): the basemap's labels draw above the hexagons, on a third, transparent MapLibre map stacked between deck and the place outline (`createLabelMap()`; the main map's style keeps every layer but the symbol layers, `splitStyle()`); `b=0` hides them as before and the PNG export includes them. The map opens over North America (`c=-103.7,33.2,2.57`, res 2) instead of the whole world, which stays the "Whole world" preset ([#1](https://github.com/oceanmetrics/obis-hex/issues/1)). The feedback dialog has no hidden honeypot input: Chrome autofill still filled the renamed `xq_note_check` trap (0.7.4) together with the email, and the script dropped a person's feedback as spam; the payload sends `website: ""`.

- **0.7.4** (2026-10-09): the honeypot input is no longer named `website` (Chrome autofill filled it with the email and the script dropped the send as a bot behind a "Sent"); a `skipped` receipt is a failure with the issue fallback.
- **0.7.3** (2026-10-09): the feedback dialog says "Sent" only on the Apps Script's JSON receipt; any other 200 (Google's HTML error or sign-in page) is a failure with the *open a GitHub issue* fallback. The first live deployment said "Sent" on such pages while nothing arrived.
- **0.7.2** (2026-10-08): entry size budget 650 → 660 KB; CI gzip measures ~3 KB more than a local build and 0.7.1 failed the budget there (651.1 KB). No code change.
- **0.7.1**: follows the republished gazetteer. The index bbox and centroid are unwrapped for polygons that
  cross the antimeridian (37 rows), so `cameraFor()` fits them with `fitBounds` (Papahānaumokuākea opens
  centred on 188.0, fully in view) and its hand-set camera is gone; the centroid-plus-zoom camera remains
  for the 12 bboxes that still span -180..180. `calcofi_stations` tiles now keep all 113 points from z3, so
  a single point opens at zoom 8 instead of 10. The manifest is read from `index/layers.json` (fallback
  `layers.json`) and PMTiles URLs are rewritten with `base_direct` when a browser can use it (it cannot
  today: dotted bucket name, bad certificate; see "Place outline"). Entry 648.3 KB gzip of 650 KB (`directBase()` is in the always-loaded `urls.ts`).
- **0.7.0**: the Place & scale picker lists the whole Ocean Metrics gazetteer (14,734 places in 22
  collections, from `layers.json` and `places_index.parquet`) instead of 20 presets, after a "Seas &
  oceans" group of the 13 camera presets. A chosen place fits the map to its bounds, is outlined from its
  collection's PMTiles (lines and points too) and credited from the manifest. `pl=` takes any gazetteer id
  (spaces percent-encoded) and `pc=<collection>` is written when an id is in more than one collection.
  Old `pl=NMS:...` links still open. The picker and index code are a lazy chunk (entry 647.7 to 648.1 KB
  gzip of 650 KB). See "Place outline".
- **0.6.1**: the title sentence loses its two qualifiers: "(OBIS 2026-07-28)" after the years and
  "(res N, auto)" after the hexagons; it reads "All taxa, all years, worldwide, ~610,000 km² hexagons:
  ES(50)". The footer carries both (`OBIS 2026-07-28 · data 2026-10-07 · release v20260728 · res 1
  (auto) · v0.6.1`; `res N (fixed)` when the resolution is pinned), and so do the PNG stamp and the
  feedback report. The feedback dialog has one primary button, Send, always shown (disabled without an
  endpoint); *Open a GitHub issue* becomes an inline link in a notice under it, shown when sending is not
  set up or has failed; *Copy report* and *Download PNG* are gone. Entry unchanged at 647.7 KB gzip of
  650 KB; the lazy dialog chunk shrinks from 5.3 to 4.9 KB.
- **0.6.0**: `@marinebon/ui` 0.3.0 (the title sentence is the kit's size, 22 px, 28 px large, so
  the app's own override is gone; chips render at 0.9em; the selected Controls tab is semibold with
  an accent ring). Feedback goes to the shared Ocean Metrics endpoint when `VITE_FEEDBACK_URL` is set:
  optional email (Sheet and mail only), "include a link to this view", three mark colours, Send with
  sending/sent/failed states; the GitHub issue, Copy report and Download PNG remain the fallback. The
  data release is read from `obis-h3/latest.json` (fallback `v20260728`), so a monthly release needs no
  redeploy; `resolveDataBase()` is now async (see "Data layout"). Entry 647.7 KB gzip of 650 KB.
- **0.5.2**: the selected sanctuary is outlined on the map from the Ocean Metrics gazetteer (PMTiles),
  and the map fits to it. New URL key `pl=<place_id>` (`AppState.place`); 17 more place presets (all
  18 NOAA sanctuaries and monuments, Tortugas, Pitcairn EEZ); new dependency `pmtiles`. See "Place outline".
- **0.5.1**: the map opens on the globe (`proj` default `globe`; `g=flat` is the only value written,
  see "URL"). The footer, About, Data sources and "Cite this data" state the data build date, the
  UTC day of `release.json` `built_at` (`OBIS 2026-07-28 · data 2026-10-07 · release v20260728 ·
  v0.5.1`), left out when the release has no `built_at`. `dataDateText()` in `src/lib/export/cite.ts`.

## Deploy

`.github/workflows/pages.yml` runs typecheck, svelte-check, tests, build and the size budget on every
push and pull request, and on `main` deploys the same `dist/` to GitHub Pages (Actions source). Vite's
`base` is `/obis-hex/`, served under the org's custom domain at <https://oceanmetrics.io/obis-hex/>.

## Pinned versions

`@duckdb/duckdb-wasm` 1.32.0 exactly (the atlas's spike S1: 1.33 dev builds are broken), deck.gl
9.4.0 (`@deck.gl/core`, `layers`, `geo-layers`, `mapbox`), `h3-js` 4.4.0, `maplibre-gl` ^6.10.0
(5.x has an unpatched critical XSS advisory), Svelte ^5.57, Vite ^8.3, vitest ^5, `playwright`
1.63.0 (dev, figures only), `pmtiles` ^4.5.0 (the gazetteer outline), `html-to-image` 1.11.13 exactly (the feedback screenshot; the same
version MarineSensitivity/atlas and CalCOFI explore use).

## License

MIT, Ocean Metrics LLC. Data: [OBIS](https://obis.org), snapshot 2026-07-28.
