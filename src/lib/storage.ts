// where the public Ocean Metrics bucket is read: the ONE place that names its host. Every reader builds its
// URL from STORAGE_BASE (release.ts, places/urls.ts, help/sources.ts) and passes a URL it READ (a `base` in
// latest.json, a `base_direct` in the gazetteer manifest, `?data=`) through rebaseStorageUrl(), so no request
// goes to the retired S3 bucket (0.11.4; tests/storage.test.ts fails when any other source file names it).
// Always loaded and dependency-free: the same rule as @oceanmetrics/catalog/storage, without the package.

/** the public host: the storage Worker over R2 (200/206 with CORS and Range on every prefix) */
export const STORAGE_HOST = "https://storage.oceanmetrics.io";
/** the bucket root, ending in "/": `${STORAGE_BASE}obis-h3/latest.json` */
export const STORAGE_BASE = `${STORAGE_HOST}/`;

/** the bucket's name on S3, where every key was read until 0.11.4. It is named here ONLY to recognise old
 * URLs (published files, shared links); nothing is fetched from it. */
const RETIRED_BUCKET = "oceanmetrics.io-public";
const RETIRED_HOST = "s3[.-](?:[a-z0-9-]+\\.)?amazonaws\\.com";
const BUCKET_RE = RETIRED_BUCKET.replace(/[.]/g, "\\.");
/** the bucket root in its S3 spellings: path-style (`<s3 host>/<bucket>`, with or without the region) and
 * virtual-hosted (`<bucket>.<s3 host>`), http or https */
const RETIRED_ROOT = new RegExp(`^https?://(?:${RETIRED_HOST}/${BUCKET_RE}|${BUCKET_RE}\\.${RETIRED_HOST})(?=[/?#]|$)`, "i");

/**
 * `url` on the storage host when it names the retired S3 bucket, else `url` unchanged (another host, another
 * bucket, a path, not a URL). The key, query and fragment are kept byte for byte: a taxon key's `%2520` is
 * never re-encoded (manifest.ts).
 */
export function rebaseStorageUrl(url: string): string {
  return url.replace(RETIRED_ROOT, STORAGE_HOST);
}
