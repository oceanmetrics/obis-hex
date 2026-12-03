import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { STORAGE_BASE, STORAGE_HOST, rebaseStorageUrl } from "../src/lib/storage";
import { LATEST_URL, PUBLIC_DATA_BASE } from "../src/lib/release/release";
import { GAZETTEER_BASE, INDEX_LAYERS_URL, INDEX_URL, LAYERS_URL, pmtilesUrl } from "../src/lib/places/urls";
import { sources } from "../src/lib/help/sources";

describe("the storage host", () => {
  it("is the one base of every URL the app builds", () => {
    expect(STORAGE_HOST).toBe("https://storage.oceanmetrics.io");
    expect(STORAGE_BASE).toBe("https://storage.oceanmetrics.io/");
    for (const u of [LATEST_URL, PUBLIC_DATA_BASE, GAZETTEER_BASE, INDEX_LAYERS_URL, LAYERS_URL, INDEX_URL, pmtilesUrl("places")])
      expect(u.startsWith(STORAGE_BASE), u).toBe(true);
    expect(sources({ year: "2026" }).find((s) => s.name === "Ocean Metrics gazetteer")?.href).toBe(GAZETTEER_BASE);
  });
});

describe("rebaseStorageUrl: a URL that names the retired S3 bucket is read from the storage host", () => {
  const cases: [string, string][] = [
    // path-style, with and without the region; the key is kept byte for byte (the double-encoded taxon key)
    [
      "https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/obis-h3/v20260728/taxon/rank=class/taxon=Apicomplexa%2520incertae%2520sedis/res=1/data_0.parquet",
      "https://storage.oceanmetrics.io/obis-h3/v20260728/taxon/rank=class/taxon=Apicomplexa%2520incertae%2520sedis/res=1/data_0.parquet",
    ],
    ["https://s3.amazonaws.com/oceanmetrics.io-public/obis-h3/latest.json", "https://storage.oceanmetrics.io/obis-h3/latest.json"],
    ["https://s3-us-east-1.amazonaws.com/oceanmetrics.io-public/gazetteer/", "https://storage.oceanmetrics.io/gazetteer/"],
    // virtual-hosted, with and without the region
    ["https://oceanmetrics.io-public.s3.amazonaws.com/gazetteer/places/places.pmtiles", "https://storage.oceanmetrics.io/gazetteer/places/places.pmtiles"],
    ["https://oceanmetrics.io-public.s3.us-east-1.amazonaws.com/gazetteer/layers.json?x=1#f", "https://storage.oceanmetrics.io/gazetteer/layers.json?x=1#f"],
    // http, upper case, the bare bucket root
    ["http://S3.US-EAST-1.AMAZONAWS.COM/oceanmetrics.io-public/obis-h3/", "https://storage.oceanmetrics.io/obis-h3/"],
    ["https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public", "https://storage.oceanmetrics.io"],
  ];
  it.each(cases)("%s", (from, to) => expect(rebaseStorageUrl(from)).toBe(to));

  it("leaves everything else unchanged", () => {
    for (const u of [
      "https://storage.oceanmetrics.io/obis-h3/v20261101/",
      "https://s3.us-east-1.amazonaws.com/other-bucket/obis-h3/", // another bucket
      "https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public-2/x", // a longer bucket name
      "https://mybucket.s3.amazonaws.com/gz/",
      "https://example.org/?u=https://s3.us-east-1.amazonaws.com/oceanmetrics.io-public/x", // not at the start
      "/obis-hex/local-data/",
      "all/res=1/data_0.parquet",
      "not a url",
      "",
    ])
      expect(rebaseStorageUrl(u)).toBe(u);
  });
  it("is idempotent", () => {
    for (const [from] of cases) expect(rebaseStorageUrl(rebaseStorageUrl(from))).toBe(rebaseStorageUrl(from));
  });
});

// ---- the guard: no executed code names the S3 host or the bucket ----
// The S3 bucket `oceanmetrics.io-public` is read-only and will be deleted; every object is on the storage host.
// Executed code is what the page ships or CI runs: src/, scripts/, public/, the workflows, index.html and the
// root configs. Tests, fixtures, docs/, README/AGENTS/CLAUDE and figures are not scanned (they may show an old URL).
const ROOT = join(__dirname, "..");
const SCANNED_DIRS = ["src", "scripts", "public", ".github"];
const SCANNED_FILES = ["index.html", "package.json", "vite.config.ts", "vitest.config.ts", "svelte.config.js", "tsconfig.json"];
const TEXT = /\.(ts|js|mjs|cjs|svelte|html|css|json|ya?ml|sh|txt|svg|md)$/;
const S3_NAME = /amazonaws|oceanmetrics\.io-public|\bs3:\/\//i;

/** the only lines that may name S3: `file` (posix path from the repo root), the lines it covers, and why */
const ALLOW: { file: string; line: RegExp; reason: string }[] = [
  {
    file: "src/lib/storage.ts",
    line: /^const RETIRED_(BUCKET|HOST) = /,
    reason:
      "rebaseStorageUrl() must recognise the retired bucket's URLs to move them to the storage host (old latest.json, old manifests, old ?data= links); nothing is fetched from them",
  },
  {
    file: "src/lib/places/urls.ts",
    line: /const bucket = \/\^\(\.\+\)\\\.s3\[\.-\]/,
    reason:
      "directBase() refuses a FOREIGN manifest's virtual-hosted S3 base whose bucket name has a dot (bad certificate); the pattern names the S3 domain, not our bucket, and makes no request",
  },
];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** every line of executed code that names S3: `{ file, n, text }` */
function s3Lines(): { file: string; n: number; text: string }[] {
  const files = [...SCANNED_DIRS.flatMap((d) => walk(join(ROOT, d))), ...SCANNED_FILES.map((f) => join(ROOT, f))].filter((f) => TEXT.test(f));
  return files.flatMap((f) =>
    readFileSync(f, "utf8")
      .split("\n")
      .map((text, i) => ({ file: relative(ROOT, f).split("\\").join("/"), n: i + 1, text }))
      .filter((l) => S3_NAME.test(l.text)),
  );
}

describe("no executed code names the S3 host or the bucket", () => {
  const hits = s3Lines();
  const allowed = (l: { file: string; text: string }) => ALLOW.some((a) => a.file === l.file && a.line.test(l.text));

  it("scans the code the page ships (a sanity check of the walk)", () => {
    const files = SCANNED_DIRS.flatMap((d) => walk(join(ROOT, d))).map((f) => relative(ROOT, f));
    for (const f of ["src/App.svelte", "src/lib/release/release.ts", "src/lib/places/urls.ts", "scripts/figures.mjs", ".github/workflows/pages.yml"])
      expect(files).toContain(f);
    expect(S3_NAME.test("https://s3.us-east-1.amazonaws.com/x")).toBe(true);
    expect(S3_NAME.test("s3://oceanmetrics.io-public/x")).toBe(true);
    expect(S3_NAME.test("https://storage.oceanmetrics.io/x")).toBe(false);
  });
  it("outside the allow-list: none", () => {
    expect(hits.filter((l) => !allowed(l)).map((l) => `${l.file}:${l.n}: ${l.text.trim()}`)).toEqual([]);
  });
  it("every allow-list entry has a reason and is still needed", () => {
    for (const a of ALLOW) {
      expect(a.reason.length).toBeGreaterThan(20);
      expect(hits.some((l) => l.file === a.file && a.line.test(l.text)), `${a.file} ${a.line}`).toBe(true);
    }
  });
});
