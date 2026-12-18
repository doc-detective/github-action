import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { buildCliArgs, buildMergeArgs, runCli, selectionArgs, resultsFile } from "./runCli.ts";

function tmpPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-gha-cli-"));
  return path.join(dir, "doc-detective-output.json");
}

const passing = { summary: { specs: { fail: 0, pass: 1 } } };

test("loads results after a non-zero exit, without rejecting", async () => {
  const outputPath = tmpPath();
  const out = await runCli({
    exec: async () => {
      fs.writeFileSync(outputPath, JSON.stringify(passing));
      return 1;
    },
    command: "npx",
    args: [],
    outputPath,
    cwd: ".",
  });
  assert.equal(out.exitCode, 1);
  assert.deepEqual(out.results, passing);
});

test("runs with ignoreReturnCode and the requested working directory", async () => {
  const outputPath = tmpPath();
  let seen: any;
  await runCli({
    exec: async (_command, _args, options) => {
      seen = options;
      fs.writeFileSync(outputPath, "{}");
      return 0;
    },
    command: "npx",
    args: [],
    outputPath,
    cwd: "docs",
  });
  assert.equal(seen.ignoreReturnCode, true);
  assert.equal(seen.cwd, "docs");
});

test("deletes a stale output file, so a crash can't reuse old results", async () => {
  const outputPath = tmpPath();
  fs.writeFileSync(outputPath, JSON.stringify(passing));
  await assert.rejects(
    runCli({
      exec: async () => {
        assert.equal(fs.existsSync(outputPath), false);
        return 2;
      },
      command: "npx",
    args: [],
      outputPath,
      cwd: ".",
    }),
    /exited with code 2.*did not write results/s
  );
});

test("a crash reports the CLI's stdout and stderr, since logs go to stderr", async () => {
  await assert.rejects(
    runCli({
      exec: async (_command, _args, options) => {
        options.listeners.stdout(Buffer.from("from stdout\n"));
        options.listeners.stderr(Buffer.from("from stderr\n"));
        return 1;
      },
      command: "npx",
    args: [],
      outputPath: tmpPath(),
      cwd: ".",
    }),
    /from stdout\nfrom stderr/
  );
});

test("a missing results file fails even when the CLI exits 0", async () => {
  await assert.rejects(
    runCli({
      exec: async () => 0,
      command: "npx",
    args: [],
      outputPath: tmpPath(),
      cwd: ".",
    }),
    /exited with code 0.*did not write results/s
  );
});

test("buildCliArgs keeps each value a single argument, so spaces survive", () => {
  assert.deepEqual(
    buildCliArgs({
      version: "5",
      config: "my config.json",
      input: "my docs",
      outputPath: "/tmp/run dir/out.json",
    }),
    ["doc-detective@5", "--config", "my config.json", "--input", "my docs", "--output", "/tmp/run dir/out.json"]
  );
});

test("buildCliArgs leaves out unset options, and the version for a local CLI", () => {
  assert.deepEqual(
    buildCliArgs({ version: "", config: "", input: "", outputPath: "/tmp/out.json" }),
    ["doc-detective", "--output", "/tmp/out.json"]
  );
});

test("selectionArgs maps the changed and related inputs to their flags", () => {
  assert.deepEqual(selectionArgs("", ""), []);
  assert.deepEqual(selectionArgs("false", "false"), []);
  assert.deepEqual(selectionArgs("true", ""), ["--changed"]);
  assert.deepEqual(selectionArgs(" TRUE ", ""), ["--changed"]);
  assert.deepEqual(selectionArgs("origin/release", ""), ["--changed", "origin/release"]);
  assert.deepEqual(selectionArgs("", "true"), ["--related"]);
  // One argument, so the CLI splits the list itself.
  assert.deepEqual(selectionArgs("", "src/a.ts, docs/my page.md"), ["--related", "src/a.ts,docs/my page.md"]);
  assert.deepEqual(selectionArgs("", " , "), []);
  assert.deepEqual(selectionArgs("false", "true"), ["--related"]);
  assert.deepEqual(selectionArgs("false", "src/a.ts"), ["--related", "src/a.ts"]);
  assert.deepEqual(selectionArgs("true", "src/a.ts"), ["--changed", "--related", "src/a.ts"]);
});

test("buildCliArgs passes the selection flags before --output", () => {
  assert.deepEqual(
    buildCliArgs({ version: "5", config: "", input: "", outputPath: "o.json", selection: ["--changed"] }),
    ["doc-detective@5", "--changed", "--output", "o.json"]
  );
});

test("no version gets --output-dir, so the config's outputDir applies", () => {
  for (const version of ["", "4", "5", "latest"]) {
    const args = buildCliArgs({ version, config: "", input: "", outputPath: "/tmp/out.json" });
    assert.ok(!args.includes("--output-dir"), version);
  }
});

test("a CLI 2 version gets no runTests subcommand", () => {
  assert.ok(
    !buildCliArgs({ version: "2.15.0", config: "", input: "", outputPath: "o" }).includes(
      "runTests"
    )
  );
});

test("runCli hands the arguments to exec untouched", async () => {
  const outputPath = tmpPath();
  let seen: unknown[] = [];
  await runCli({
    exec: async (command, args) => {
      seen = [command, args];
      fs.writeFileSync(outputPath, "{}");
      return 0;
    },
    command: "npx",
    args: ["doc-detective@5", "--input", "my docs"],
    outputPath,
    cwd: ".",
  });
  assert.deepEqual(seen, ["npx", ["doc-detective@5", "--input", "my docs"]]);
});

test("buildCliArgs passes a shard through as --shard", () => {
  assert.deepEqual(
    buildCliArgs({ version: "5", config: "", input: "docs", outputPath: "o", shard: "2/4" }),
    ["doc-detective@5", "--input", "docs", "--shard", "2/4", "--output", "o"]
  );
});

test("buildMergeArgs merges a folder, adding --fail-on only for new", () => {
  assert.deepEqual(buildMergeArgs({ version: "5", folder: "/t/shards dir", outputPath: "/t/o.json", failOn: "any" }), [
    "doc-detective@5",
    "merge",
    "/t/shards dir",
    "--output",
    "/t/o.json",
  ]);
  assert.deepEqual(buildMergeArgs({ version: "", folder: "f", outputPath: "o", failOn: "new" }), [
    "doc-detective",
    "merge",
    "f",
    "--output",
    "o",
    "--fail-on",
    "new",
  ]);
});

test("buildMergeArgs passes the config, which sets merge's reporters and outputDir", () => {
  assert.deepEqual(
    buildMergeArgs({ version: "5", config: "my config.json", folder: "f", outputPath: "o", failOn: "any" }),
    ["doc-detective@5", "merge", "f", "--config", "my config.json", "--output", "o"]
  );
});

test("resultsFile gives each call of the action its own results file under the temp folder", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "dd-gha-"));
  const first = resultsFile(temp);
  const second = resultsFile(temp);
  assert.notEqual(first, second);
  for (const file of [first, second]) {
    assert.equal(path.basename(file), "doc-detective-output.json");
    assert.ok(fs.statSync(path.dirname(file)).isDirectory());
    assert.ok(path.dirname(path.dirname(file)) === temp);
  }
});
