import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import {
  downloadShardResults,
  parseShardInputs,
  shardArtifactName,
  shardCacheJob,
  shardLabel,
  uploadShardResults,
} from "./shards.ts";

test("no shard and no merge is a normal run", () => {
  assert.deepEqual(parseShardInputs("", ""), { merge: false });
  assert.deepEqual(parseShardInputs(" ", "false"), { merge: false });
});

test("a shard reads its index and total", () => {
  assert.deepEqual(parseShardInputs(" 2/4 ", "false"), { shard: { index: 2, total: 4 }, merge: false });
});

test("merge_shards true turns on merge mode", () => {
  assert.deepEqual(parseShardInputs("", "TRUE"), { merge: true });
});

test("shard and merge_shards together fail", () => {
  assert.throws(() => parseShardInputs("1/2", "true"), {
    message: "Couldn't start: set `shard` or `merge_shards`, not both.",
  });
});

test("a malformed or out-of-range shard fails, quoting it", () => {
  for (const bad of ["x", "0/2", "3/2", "1/0", "1/2/3", "1.5/2", "-1/2"]) {
    assert.throws(() => parseShardInputs(bad, ""), {
      message: `Couldn't read \`shard\`: set it to \`<index>/<total>\`, like \`1/4\`, not \`${bad}\`.`,
    });
  }
});

const DIGEST = /^[a-z0-9-]+-[0-9a-f]{8}$/;

test("the label drops the shard key, so shard and merge jobs agree", () => {
  const a = shardLabel(JSON.stringify({ os: "ubuntu-latest", shard: 2 }), "");
  assert.equal(a, shardLabel(JSON.stringify({ os: "ubuntu-latest" }), ""));
  assert.match(a, /^ubuntu-latest-[0-9a-f]{8}$/);
});

test("the label ignores key order, at every depth", () => {
  assert.equal(
    shardLabel(JSON.stringify({ a: 1, b: { x: 1, y: 2 } }), ""),
    shardLabel(JSON.stringify({ b: { y: 2, x: 1 }, a: 1 }), "")
  );
});

test("a null, empty, or shard-only matrix with no group gives no label", () => {
  for (const m of ["null", "", "{}", JSON.stringify({ shard: 1 })]) assert.equal(shardLabel(m, ""), "", m);
});

test("the label is an artifact-safe slug, keys sorted, with a digest", () => {
  const label = shardLabel(JSON.stringify({ os: "Windows Latest", node: { v: "24" }, path: "a/b:c" }), "");
  assert.match(label, DIGEST);
  assert.ok(label.startsWith("v-24-windows-latest-a-b-c-"), label);
  assert.match(shardLabel("api-docs null", ""), /^api-docs-null-[0-9a-f]{8}$/);
});

test("matrices that slug alike still get different labels", () => {
  assert.notEqual(shardLabel(JSON.stringify({ suite: "a/b" }), ""), shardLabel(JSON.stringify({ suite: "a-b" }), ""));
});

test("the group separates suites and labels a matrix-less job", () => {
  const a = shardLabel("null", "docs|a.json");
  assert.match(a, /^docs-a-json-[0-9a-f]{8}$/);
  assert.notEqual(a, shardLabel("null", "api|b.json"));
  assert.notEqual(shardLabel(JSON.stringify({ os: "x" }), "g1"), shardLabel(JSON.stringify({ os: "x" }), "g2"));
});

test("a long label keeps a bounded readable part", () => {
  assert.ok(shardLabel("null", "x".repeat(500)).length <= 50 + 9);
});

test("artifact names carry index, total, and the label when there is one", () => {
  assert.equal(shardArtifactName({ index: 1, total: 4 }, ""), "doc-detective-shard-1-of-4");
  assert.equal(shardArtifactName({ index: 2, total: 4 }, "macos"), "doc-detective-shard-2-of-4-macos");
});

function tmp(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "dd-gha-shard-"));
}

test("upload sends the results under the shard's artifact name", async () => {
  const dir = tmp();
  const output = path.join(dir, "out.json");
  fs.writeFileSync(output, "{}");
  let seen: any;
  const name = await uploadShardResults({
    client: {
      uploadArtifact: async (n, files, root) => {
        seen = { n, files, root, content: fs.readFileSync(files[0], "utf8") };
        return {};
      },
    },
    output,
    shard: { index: 1, total: 2 },
    label: "linux",
    dir: path.join(dir, "up"),
  });
  assert.equal(name, "doc-detective-shard-1-of-2-linux");
  assert.equal(seen.n, name);
  assert.equal(path.basename(seen.files[0]), `${name}.json`);
  assert.equal(seen.root, path.join(dir, "up"));
  assert.equal(seen.content, "{}");
});

const artifacts = [
  { id: 1, name: "doc-detective-shard-1-of-2" },
  { id: 2, name: "doc-detective-shard-2-of-2" },
  { id: 3, name: "doc-detective-shard-1-of-2-macos" },
  { id: 4, name: "doc-detective-run" },
];

test("download fetches only this label's shard artifacts, latest attempt, into one folder", async () => {
  const downloaded: [number, string | undefined][] = [];
  let listOptions: any;
  const dir = path.join(tmp(), "merge");
  const count = await downloadShardResults({
    client: {
      listArtifacts: async (options) => {
        listOptions = options;
        return { artifacts };
      },
      downloadArtifact: async (id, options) => {
        downloaded.push([id, options?.path]);
        return {};
      },
    },
    label: "",
    dir,
  });
  assert.equal(count, 2);
  assert.deepEqual(listOptions, { latest: true });
  assert.deepEqual(downloaded, [
    [1, dir],
    [2, dir],
  ]);
  assert.ok(fs.existsSync(dir));
});

test("download matches a label exactly", async () => {
  const ids: number[] = [];
  await downloadShardResults({
    client: {
      listArtifacts: async () => ({ artifacts }),
      downloadArtifact: async (id) => (ids.push(id), {}),
    },
    label: "macos",
    dir: tmp(),
  });
  assert.deepEqual(ids, [3]);
});

test("download with no shard artifacts fails", async () => {
  await assert.rejects(
    downloadShardResults({
      client: { listArtifacts: async () => ({ artifacts: [] }), downloadArtifact: async () => ({}) },
      label: "",
      dir: tmp(),
    }),
    {
      message:
        "Couldn't merge results: no shard results were uploaded in this workflow run. Run the shard jobs with `shard` first.",
    }
  );
});

test("the compare cache's job name is per label, shared by a suite's shards and merge", () => {
  assert.equal(shardCacheJob(""), "sharded");
  assert.equal(shardCacheJob("docs-1a2b3c4d"), "sharded-docs-1a2b3c4d");
});
