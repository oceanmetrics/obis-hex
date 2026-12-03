// where the published gazetteer lives. Kept apart from index.ts so the map (always loaded) can build a
// PMTiles URL without pulling in the picker's code, which loads with the Place panel.

import { STORAGE_BASE, rebaseStorageUrl } from "../storage";

/** the published gazetteer, read from the storage host (200/206 with CORS and Range since the storage
 * Worker replaced the 302; README, "Place outline") */
export const GAZETTEER_BASE = `${STORAGE_BASE}gazetteer/`;
/** the manifest's canonical path, with `<base>layers.json` as the fallback */
export const INDEX_LAYERS_URL = `${GAZETTEER_BASE}index/layers.json`;
export const LAYERS_URL = `${GAZETTEER_BASE}layers.json`;
export const INDEX_URL = `${GAZETTEER_BASE}index/places_index.parquet`;

/** the map's own credit for the occurrence data; a gazetteer credit never repeats its links */
export const OBIS_CREDIT = '<a href="https://obis.org" target="_blank" rel="noopener">OBIS</a>';

/** the base the manifest's `base_direct` names, when a browser can use it, else GAZETTEER_BASE.
 * A `base_direct` on the retired Ocean Metrics S3 bucket (a manifest written before the storage cutover,
 * path-style or virtual-hosted) is read from the storage host instead: same keys (`rebaseStorageUrl`).
 * Any other `base_direct` must be https and must not be a virtual-hosted S3 URL with a dot in the bucket
 * name (`https://my.bucket.s3.<region>...`): the S3 wildcard certificate does not cover it, so the
 * browser refuses the connection. */
export function directBase(manifest: unknown): string {
  const raw = (manifest as { base_direct?: unknown })?.base_direct;
  if (typeof raw !== "string") return GAZETTEER_BASE;
  const b = rebaseStorageUrl(raw);
  let u: URL;
  try {
    u = new URL(b);
  } catch {
    return GAZETTEER_BASE;
  }
  if (u.protocol !== "https:") return GAZETTEER_BASE;
  const bucket = /^(.+)\.s3[.-][a-z0-9-]*\.?amazonaws\.com$/.exec(u.hostname)?.[1];
  if (bucket?.includes(".")) return GAZETTEER_BASE;
  return b.endsWith("/") ? b : `${b}/`;
}

/** a collection's PMTiles (source layer == slug) under `base` */
export const pmtilesUrl = (slug: string, base: string = GAZETTEER_BASE) => `${base}${slug}/places.pmtiles`;
