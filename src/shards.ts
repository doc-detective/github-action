import crypto from "crypto";
import fs from "fs";
import path from "path";
import { matrixLabel } from "./prComment.ts";

export type Shard = { index: number; total: number };

/** `shard` (`<index>/<total>`) and `merge_shards`. At most one of them. */
export function parseShardInputs(shard: string, mergeShards: string): { shard?: Shard; merge: boolean } {
  const value = shard.trim();
  const merge = mergeShards.trim().toLowerCase() === "true";
  if (value && merge) throw new Error("Couldn't start: set `shard` or `merge_shards`, not both.");
  if (!value) return { merge };
  const m = value.match(/^(\d+)\/(\d+)$/);
  const index = Number(m?.[1]);
  const total = Number(m?.[2]);
  if (!m || index < 1 || index > total) {
    throw new Error(`Couldn't read \`shard\`: set it to \`<index>/<total>\`, like \`1/4\`, not \`${value}\`.`);
  }
  return { shard: { index, total }, merge };
}

/** A value with object keys sorted at every depth, so equal matrices stringify alike. */
const canonical = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical((v as Record<string, unknown>)[k])]))
      : v;

/**
 * The `matrix` input without its `shard` key, plus `shard_group`, as a readable
 * slug and a digest, so a shard job and the merge job, whose matrix has no
 * `shard`, pair up, and matrices that slug alike don't. Empty for no matrix and
 * no group.
 */
export function shardLabel(matrix: string, group: string): string {
  let value: unknown = matrix.trim();
  try {
    value = JSON.parse(matrix);
  } catch {
    // Not JSON: a custom `matrix` value, used as is.
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const { shard: _shard, ...rest } = value as Record<string, unknown>;
    value = Object.keys(rest).length ? canonical(rest) : null;
  }
  if ((value === null || value === "") && !group) return "";
  const readable = [value === null ? "" : matrixLabel(JSON.stringify(value)), group]
    .join(" ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 50)
    .replace(/^-+|-+$/g, "");
  const digest = crypto.createHash("sha256").update(JSON.stringify([value, group])).digest("hex").slice(0, 8);
  return readable ? `${readable}-${digest}` : digest;
}

/** The job name in the compare-cache key: one per suite, shared by its shards and their merge. */
export function shardCacheJob(label: string): string {
  return label ? `sharded-${label}` : "sharded";
}

export function shardArtifactName(shard: Shard, label: string): string {
  return `doc-detective-shard-${shard.index}-of-${shard.total}${label ? `-${label}` : ""}`;
}

type Uploader = { uploadArtifact: (name: string, files: string[], root: string) => Promise<unknown> };
type Downloader = {
  listArtifacts: (options: { latest: boolean }) => Promise<{ artifacts: { id: number; name: string }[] }>;
  downloadArtifact: (id: number, options: { path: string }) => Promise<unknown>;
};

/** Upload this shard's results file, named for the shard, so merged files don't collide. Returns the artifact name. */
export async function uploadShardResults({
  client,
  output,
  shard,
  label,
  dir,
}: {
  client: Uploader;
  output: string;
  shard: Shard;
  label: string;
  dir: string;
}): Promise<string> {
  const name = shardArtifactName(shard, label);
  const file = path.join(dir, `${name}.json`);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(output, file);
  await client.uploadArtifact(name, [file], dir);
  return name;
}

/** Download this run's shard results for `label` into `dir`. Returns how many. None fails. */
export async function downloadShardResults({
  client,
  label,
  dir,
}: {
  client: Downloader;
  label: string;
  dir: string;
}): Promise<number> {
  // Matches any total. Two shard sets with one label but different totals
  // would both download; `doc-detective merge` then refuses the mix.
  const pattern = new RegExp(`^doc-detective-shard-\\d+-of-\\d+${label ? `-${label}` : ""}$`);
  // `latest` keeps only the newest of each name, so a re-run shard replaces its earlier upload.
  const { artifacts } = await client.listArtifacts({ latest: true });
  const matches = artifacts.filter((a) => pattern.test(a.name));
  if (matches.length === 0) {
    throw new Error(
      "Couldn't merge results: no shard results were uploaded in this workflow run. Run the shard jobs with `shard` first."
    );
  }
  fs.mkdirSync(dir, { recursive: true });
  for (const a of matches) await client.downloadArtifact(a.id, { path: dir });
  return matches.length;
}
