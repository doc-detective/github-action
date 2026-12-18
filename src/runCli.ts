import fs from "fs";
import path from "path";
import { loadResults } from "./loadResults.ts";

type Exec = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    ignoreReturnCode: boolean;
    listeners: {
      stdout: (data: Buffer) => void;
      stderr: (data: Buffer) => void;
    };
  }
) => Promise<number>;

/**
 * The `changed` and `related` inputs as CLI flags. "true" passes the flag bare,
 * so the CLI finds the pull request's changes; "" and "false" leave it off. A
 * `related` list stays one comma-separated argument, which the CLI splits.
 */
export function selectionArgs(changed: string, related: string): string[] {
  const args: string[] = [];
  const ref = changed.trim();
  if (ref.toLowerCase() === "true") args.push("--changed");
  else if (ref && ref.toLowerCase() !== "false") args.push("--changed", ref);
  const files = related.trim();
  if (files.toLowerCase() === "true") args.push("--related");
  else if (files && files.toLowerCase() !== "false") {
    const list = files.split(",").map((s) => s.trim()).filter(Boolean);
    if (list.length > 0) args.push("--related", list.join(","));
  }
  return args;
}

/**
 * The `npx` arguments, as an array so paths with spaces stay one argument. An
 * empty `version` means whatever doc-detective already resolves from the working
 * directory, such as a local build exposed with `npm link`. Pinning any
 * `doc-detective@<tag>` makes npx ignore that build.
 */
export function buildCliArgs({
  version,
  config,
  input,
  outputPath,
  shard,
  selection = [],
}: {
  version: string;
  config: string;
  input: string;
  outputPath: string;
  shard?: string;
  selection?: string[];
}): string[] {
  return [
    cliPackage(version),
    ...(config ? ["--config", config] : []),
    ...(input ? ["--input", input] : []),
    ...(shard ? ["--shard", shard] : []),
    ...selection,
    "--output",
    outputPath,
    // No `--output-dir`: the config's `outputDir` places the run folder and
    // reports, so `screenshot` baselines compare across runs. The action keeps
    // them out of git through `info/exclude` instead.
  ];
}

/** `doc-detective merge` over a folder of shard results. `--fail-on` only when `new`, as for a run. */
export function buildMergeArgs({
  version,
  config,
  folder,
  outputPath,
  failOn,
}: {
  version: string;
  config?: string;
  folder: string;
  outputPath: string;
  failOn: "any" | "new";
}): string[] {
  return [
    cliPackage(version),
    "merge",
    folder,
    // After `merge`: the subcommand only reads the flags that follow it.
    ...(config ? ["--config", config] : []),
    "--output",
    outputPath,
    ...(failOn === "new" ? ["--fail-on", "new"] : []),
  ];
}

/**
 * A results file of this call's own, in a new folder under `temp`, so a second
 * call of the action in the job can't overwrite the file `results_path` names.
 */
export function resultsFile(temp: string): string {
  return path.join(fs.mkdtempSync(path.join(temp, "doc-detective-output-")), "doc-detective-output.json");
}

const cliPackage = (version: string) => (version ? `doc-detective@${version}` : "doc-detective");

/**
 * Run the CLI and read its results, whatever it exits with. The caller decides
 * what the exit code means, after the results, issue, and PR steps have run.
 *
 * The output file is deleted first, so a crashed run can't pass off an earlier
 * run's results as its own. A missing or unreadable file throws: the run crashed.
 */
export async function runCli({
  exec,
  command,
  args,
  outputPath,
  cwd,
}: {
  exec: Exec;
  command: string;
  args: string[];
  outputPath: string;
  cwd: string;
}): Promise<{ exitCode: number; results: any }> {
  fs.rmSync(outputPath, { force: true });

  // CLI 5 logs to stderr, so a crash's diagnostics are there, not on stdout.
  let cliOutput = "";
  const capture = (data: Buffer) => {
    cliOutput += data.toString();
  };
  const exitCode = await exec(command, args, {
    cwd,
    ignoreReturnCode: true,
    listeners: { stdout: capture, stderr: capture },
  });

  try {
    return { exitCode, results: loadResults(outputPath, cliOutput) };
  } catch (error) {
    throw new Error(
      `Doc Detective exited with code ${exitCode}. ${(error as Error).message}`
    );
  }
}
