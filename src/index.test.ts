import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Runs the action on a pull request against a fake GitHub API, and returns the comments it posts. */
async function runAction(inputs: Record<string, string>) {
  const posted: string[] = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      if (req.url?.endsWith("/graphql")) {
        const comments = { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } };
        res.end(JSON.stringify({ data: { repository: { pullRequest: { comments } } } }));
        return;
      }
      posted.push(JSON.parse(body).body);
      res.statusCode = 201;
      res.end(JSON.stringify({ id: 1, html_url: "https://example.test/comment" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "action-"));
  try {
    const event = path.join(dir, "event.json");
    fs.writeFileSync(event, JSON.stringify({ pull_request: { number: 7, head: { sha: "abc" } } }));
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      GITHUB_API_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      GITHUB_GRAPHQL_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/graphql`,
      GITHUB_EVENT_NAME: "pull_request",
      GITHUB_EVENT_PATH: event,
      GITHUB_REPOSITORY: "octo/docs",
      GITHUB_JOB: "docs",
      GITHUB_OUTPUT: "",
      INPUT_TOKEN: "test",
      INPUT_WORKING_DIRECTORY: dir,
    };
    for (const [name, value] of Object.entries(inputs)) env[`INPUT_${name.toUpperCase()}`] = value;
    const child = spawn(process.execPath, [fileURLToPath(new URL("./index.ts", import.meta.url))], { env });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const code = await new Promise((resolve) => child.on("close", resolve));
    return { code, output, posted };
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("an invalid input fails the action and posts a no-results comment", async () => {
  const { code, output, posted } = await runAction({ fail_on: "sometimes" });
  assert.equal(code, 1, output);
  assert.match(output, /::error::.*fail_on/);
  assert.equal(posted.length, 1, output);
  assert.match(posted[0], /no results for this commit/);
});

test("an invalid input in a shard job posts no comment", async () => {
  const { code, output, posted } = await runAction({ shard: "5/4" });
  assert.equal(code, 1, output);
  assert.match(output, /::error::.*shard/);
  assert.deepEqual(posted, []);
});
