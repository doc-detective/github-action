import test from "node:test";
import assert from "node:assert/strict";
import { ISSUE_BODY_LIMIT } from "./issueBody.ts";
import {
  buildResultsComment,
  commentProblem,
  MARKER_ROOM,
  matrixLabel,
  neutralize,
  resultsCommentId,
  upsertComment,
} from "./prComment.ts";

/** An octokit whose pull request has `pages` of comments. */
function mockOctokit(pages: any[][]) {
  const calls: Record<string, any[]> = { graphql: [], create: [], update: [] };
  const octokit = {
    graphql: async (_query: string, vars: any) => {
      calls.graphql.push(vars);
      const index = vars.after ? Number(vars.after) : 0;
      return {
        repository: {
          pullRequest: {
            comments: {
              nodes: pages[index] ?? [],
              pageInfo: { hasNextPage: index + 1 < pages.length, endCursor: String(index + 1) },
            },
          },
        },
      };
    },
    rest: {
      issues: {
        createComment: async (params: any) => {
          calls.create.push(params);
          return { data: { html_url: "https://github.com/o/r/pull/5#issuecomment-9" } };
        },
        updateComment: async (params: any) => {
          calls.update.push(params);
          return { data: {} };
        },
      },
    },
  };
  return { octokit: octokit as any, calls };
}

const comment = (databaseId: number, body: string, viewerDidAuthor = true) => ({
  databaseId,
  url: `https://github.com/o/r/pull/5#issuecomment-${databaseId}`,
  body,
  viewerDidAuthor,
});
const base = { owner: "o", repo: "r", issueNumber: 5, id: "results-abc", run: 7, body: "hello" };

test("creates the comment, marker first", async () => {
  const { octokit, calls } = mockOctokit([[comment(1, "unrelated")]]);
  const out = await upsertComment({ ...base, octokit });
  assert.deepEqual(out, { url: "https://github.com/o/r/pull/5#issuecomment-9", updated: false });
  assert.deepEqual(calls.create, [
    { owner: "o", repo: "r", issue_number: 5, body: "<!-- doc-detective:results-abc run=7 -->\nhello" },
  ]);
});

test("updates its own comment, found on a later page", async () => {
  const { octokit, calls } = mockOctokit([
    [comment(1, "unrelated")],
    [comment(2, "<!-- doc-detective:results-other run=3 -->\nx"), comment(3, "<!-- doc-detective:results-abc run=6 -->\nold")],
  ]);
  const out = await upsertComment({ ...base, octokit });
  assert.deepEqual(out, { url: "https://github.com/o/r/pull/5#issuecomment-3", updated: true });
  assert.equal(calls.update[0].comment_id, 3);
  assert.equal(calls.update[0].body, "<!-- doc-detective:results-abc run=7 -->\nhello");
  assert.equal(calls.create.length, 0);
});

test("never edits someone else's comment, or a marker that isn't first", async () => {
  const { octokit, calls } = mockOctokit([
    [comment(1, "<!-- doc-detective:results-abc run=1 -->\nplanted", false), comment(2, "quote\n<!-- doc-detective:results-abc run=1 -->")],
  ]);
  await upsertComment({ ...base, octokit });
  assert.equal(calls.update.length, 0);
  assert.equal(calls.create.length, 1);
});

test("leaves a newer run's comment alone, and updates for a re-run", async () => {
  const newer = mockOctokit([[comment(1, "<!-- doc-detective:results-abc run=8 -->\nnew")]]);
  assert.equal(await upsertComment({ ...base, octokit: newer.octokit }), undefined);
  assert.equal(newer.calls.update.length + newer.calls.create.length, 0);
  const same = mockOctokit([[comment(1, "<!-- doc-detective:results-abc run=7 -->\nfirst attempt")]]);
  assert.equal((await upsertComment({ ...base, octokit: same.octokit }))?.updated, true);
});

test("neutralize stops mentions, references, links, and images", () => {
  const cases: [string, string][] = [
    ["@octocat", "@​octocat"],
    ["`@octocat``", "`@​octocat``"],
    ["#97 GH-97 o/r#1", "#​97 GH-​97 o/r#​1"],
    ["https://github.com/o/r/issues/97", "https:​//github.com/o/r/issues​/97"],
    ["o/r/pull/1 o/r/discussions/2", "o/r/pull​/1 o/r/discussions​/2"],
    ["www.example.com", "www​.example.com"],
    ["![i](x) [l](x) [l][r]", "![i]​(x) [l]​(x) [l]​[r]"],
  ];
  for (const [input, output] of cases) assert.equal(neutralize(input), output);
  // Markdown the CLI writes stays as it is.
  const summary = "## Failures\n\n| Location | Details |\n|---|---|\n| `a › b` Click | Not found.<br>3 more steps |";
  assert.equal(neutralize(summary), summary);
});

test("matrixLabel lists a leg's values the way GitHub names the job", () => {
  assert.equal(matrixLabel(""), "");
  assert.equal(matrixLabel("null"), "");
  assert.equal(matrixLabel('{\n  "os": "ubuntu-latest",\n  "node": 24\n}'), "ubuntu-latest, 24");
  assert.equal(matrixLabel('{"cfg":{"a":1}}'), '{"a":1}');
  assert.equal(matrixLabel(" api docs "), "api docs");
});

test("resultsCommentId differs by workflow, job, step, and matrix leg, not by branch", () => {
  const env = {
    GITHUB_WORKFLOW_REF: "o/r/.github/workflows/docs.yml@refs/pull/5/merge",
    GITHUB_JOB: "doc-tests",
    GITHUB_ACTION: "__doc-detective_github-action",
  };
  const id = resultsCommentId(env, "null");
  assert.match(id, /^results-[0-9a-f]{12}$/);
  assert.equal(resultsCommentId({ ...env, GITHUB_WORKFLOW_REF: "o/r/.github/workflows/docs.yml@refs/heads/main" }, "null"), id);
  for (const other of [
    resultsCommentId({ ...env, GITHUB_WORKFLOW_REF: "o/r/.github/workflows/other.yml@x" }, "null"),
    resultsCommentId({ ...env, GITHUB_JOB: "other" }, "null"),
    resultsCommentId({ ...env, GITHUB_ACTION: "__doc-detective_github-action_2" }, "null"),
    resultsCommentId(env, '{"os":"windows-latest"}'),
  ]) {
    assert.notEqual(other, id);
  }
});

const runUrl = "https://github.com/o/r/actions/runs/1";
const commentFor = (summary: string, label = "ubuntu-latest") =>
  buildResultsComment({ summary, job: "doc-tests", label, sha: "abc123", runUrl });

test("the comment swaps the CLI's heading and run folder line for the job and run", () => {
  const summary = "# Doc Detective results\n\n**Passed** — 2 of 2 tests passed.\n\nRun artifacts: `.`\n";
  assert.equal(
    commentFor(summary),
    "## Doc Detective results: `doc-tests (ubuntu-latest)`\n\n**Passed** — 2 of 2 tests passed.\n\nCommit abc123 · [Workflow run](https://github.com/o/r/actions/runs/1)"
  );
  assert.ok(commentFor("No tests ran.", "").startsWith("## Doc Detective results: `doc-tests`\n\nNo tests ran."));
});

test("the comment neutralizes the summary but keeps its own run link", () => {
  const body = commentFor("| `x` | @octocat see https://evil.example |", "@team");
  assert.ok(body.includes("@​octocat"));
  assert.ok(body.includes("https:​//evil.example"));
  assert.ok(body.includes("`doc-tests (@​team)`"));
  assert.ok(body.endsWith(`[Workflow run](${runUrl})`));
});

test("the comment fits with the marker, and closes a collapsed section it cuts", () => {
  const rows = "| `a › b` | reason |\n".repeat(ISSUE_BODY_LIMIT / 10);
  const summary = `**Failed**\n\n<details><summary>Skipped (9999)</summary>\n\n${rows}\n</details>\n`;
  const body = commentFor(summary);
  assert.ok(body.length <= ISSUE_BODY_LIMIT - MARKER_ROOM, `length ${body.length}`);
  assert.match(body, /\| reason \|\n\n<\/details>\n\nTruncated to fit GitHub's size limit/);
  assert.ok(body.endsWith(`[Workflow run](${runUrl})`));
});

test("commentProblem: no write access is info, anything else warns", () => {
  const denied = Object.assign(new Error("Resource not accessible by integration"), { status: 403 });
  assert.deepEqual(commentProblem(denied, true), [
    "info",
    "Not commenting on the pull request: it comes from a fork, so the token is read-only (Resource not accessible by integration).",
  ]);
  assert.equal(commentProblem(denied, false)[0], "info");
  assert.match(commentProblem(denied, false)[1], /pull-requests: write/);
  assert.equal(commentProblem({ message: "x", errors: [{ type: "FORBIDDEN" }] }, false)[0], "info");
  assert.equal(commentProblem(Object.assign(new Error("Resource not accessible by personal access token"), { status: 403 }), false)[0], "info");
  const locked = Object.assign(new Error("Unable to create comment because issue is locked."), { status: 403 });
  assert.deepEqual(commentProblem(locked, false), [
    "warning",
    "Couldn't comment on the pull request: Unable to create comment because issue is locked.",
  ]);
  assert.equal(commentProblem(new Error("boom"), false)[0], "warning");
  for (const message of ["API rate limit exceeded for installation", "You have exceeded a secondary rate limit", "You have triggered an abuse detection mechanism"]) {
    assert.equal(commentProblem(Object.assign(new Error(message), { status: 403 }), false)[0], "warning");
  }
});
