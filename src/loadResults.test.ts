import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { loadResults, reportPaths } from "./loadResults.ts";

function tmpOutput(contents?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dd-gha-"));
  const outputPath = path.join(dir, "doc-detective-output.json");
  if (contents !== undefined) fs.writeFileSync(outputPath, contents);
  return outputPath;
}

test("loads results from the --output file, ignoring trailing stdout lines", () => {
  const results = { summary: { specs: { fail: 0, pass: 1 } } };
  const outputPath = tmpOutput(JSON.stringify(results));
  const runDir = path.join(path.dirname(outputPath), "run-x");

  // Reproduce the multi-line CLI output that broke the old stdout parser: the
  // JSON "results at" line is followed by an HTML "report at" line, so
  // `split("results at ").pop()` captured "<json>\n\nSee per-run HTML report
  // at <html>" instead of a path. See doc-detective#346.
  const stdout = [
    `See detailed results at ${outputPath}`,
    `See per-run results at ${path.join(runDir, "testResults.json")}`,
    `See per-run HTML report at ${path.join(runDir, "testResults.html")}`,
  ].join("\n\n");

  assert.deepEqual(loadResults(outputPath, stdout), results);
});

test("throws a clear error when the output file is missing", () => {
  const outputPath = tmpOutput(); // file not written
  assert.throws(
    () => loadResults(outputPath, "some stdout"),
    /did not write results/
  );
});

test("throws a clear error when the output file isn't valid JSON", () => {
  const outputPath = tmpOutput("{ not json");
  assert.throws(() => loadResults(outputPath), /Failed to parse/);
});

test("throws when no output path is provided", () => {
  assert.throws(() => loadResults(""), /No output path/);
});

test("reportPaths reads results_path and summary_path from the CLI's `files`", () => {
  const results = { runDir: "/run", files: { output: "/tmp/out.json", runResults: "/run/testResults.json", runSummary: "/run/testResults.md" } };
  assert.deepEqual(reportPaths(results, "/tmp/other.json"), { results: "/tmp/out.json", summary: "/run/testResults.md" });
});

test("reportPaths leaves summary_path empty when the CLI wrote no summary", () => {
  assert.deepEqual(reportPaths({ files: { output: "/tmp/out.json" } }, "/tmp/out.json"), { results: "/tmp/out.json", summary: "" });
});

test("reportPaths falls back, for a CLI without `files`, to --output and the run folder's testResults.md", () => {
  const outputPath = tmpOutput("{}");
  const runDir = path.join(path.dirname(outputPath), "run");
  assert.deepEqual(reportPaths({ runDir }, outputPath), { results: outputPath, summary: "" });
  fs.mkdirSync(runDir);
  fs.writeFileSync(path.join(runDir, "testResults.md"), "# Results");
  assert.deepEqual(reportPaths({ runDir }, outputPath), { results: outputPath, summary: path.join(runDir, "testResults.md") });
});
