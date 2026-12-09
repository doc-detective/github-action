import crypto from "crypto";
import type { getOctokit } from "@actions/github";
import { buildIssueBody, ISSUE_BODY_LIMIT } from "./issueBody.ts";

type Octokit = ReturnType<typeof getOctokit>;
type Env = Record<string, string | undefined>;

/** Room kept for the marker that `upsertComment` puts first. */
export const MARKER_ROOM = 100;

const marker = (id: string, run: number) => `<!-- doc-detective:${id} run=${run} -->`;
const MARKER = /^<!-- doc-detective:(\S+) run=(\d+) -->/;

/**
 * Text from tests and docs, made inert: a zero-width space keeps `@name` from
 * pinging anyone, `#1`, `GH-1`, and `/issues/1` from cross-referencing an issue,
 * and URLs, `](`, and `][` from becoming links or images. It applies inside code
 * spans too, since stray backticks in the text can end a span early. The CLI
 * already escapes `<`, `&`, `\`, `|`, and newlines in its summary.
 */
export function neutralize(markdown: string): string {
  return markdown.replace(
    /@(?=[\w-])|#(?=\d)|\bGH-(?=\d)|:(?=\/\/)|\bwww(?=\.)|\](?=[([])|\/(?:issues|pull|discussions)(?=\/\d)/gi,
    "$&​"
  );
}

type Comment = { databaseId: number; url: string; body: string; viewerDidAuthor: boolean };
type Page = {
  repository: {
    pullRequest: { comments: { nodes: Comment[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } | null;
  };
};

/**
 * Create or update the token's own comment `id` on a pull request: one that
 * starts with this comment's marker and that the token's user wrote, so nobody
 * else's comment gets edited. When the comment comes from a newer `run`, leave
 * it alone and return `undefined`.
 */
export async function upsertComment({
  octokit,
  owner,
  repo,
  issueNumber,
  id,
  run,
  body,
}: {
  octokit: Octokit;
  owner: string;
  repo: string;
  issueNumber: number;
  /** Which comment: `[\w-]+`, unique among this action's comments on the pull request. */
  id: string;
  /** Monotonic per comment, such as `GITHUB_RUN_NUMBER`. */
  run: number;
  body: string;
}): Promise<{ url: string; updated: boolean } | undefined> {
  let existing: Comment | undefined;
  let after: string | null = null;
  do {
    const page: Page = await octokit.graphql(
      `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
        repository(owner: $owner, name: $repo) {
          pullRequest(number: $number) {
            comments(first: 100, after: $after) {
              nodes { databaseId url body viewerDidAuthor }
              pageInfo { hasNextPage endCursor }
            }
          }
        }
      }`,
      { owner, repo, number: issueNumber, after }
    );
    const comments = page.repository.pullRequest?.comments;
    existing = comments?.nodes.find((c) => c.viewerDidAuthor && c.body.match(MARKER)?.[1] === id);
    after = comments?.pageInfo.hasNextPage ? comments.pageInfo.endCursor : null;
  } while (!existing && after);

  // ponytail: two runs that both find no comment create two, and later runs update only the first.
  // Rare (both must finish their first run within seconds); a lock would need a second API.
  const text = `${marker(id, run)}\n${body}`;
  if (existing) {
    if (Number(existing.body.match(MARKER)![2]) > run) return undefined;
    await octokit.rest.issues.updateComment({ owner, repo, comment_id: existing.databaseId, body: text });
    return { url: existing.url, updated: true };
  }
  const { data } = await octokit.rest.issues.createComment({ owner, repo, issue_number: issueNumber, body: text });
  return { url: data.html_url, updated: false };
}

/** A matrix leg's values from `toJSON(matrix)`, as GitHub lists them in a job's name. */
export function matrixLabel(matrix: string): string {
  try {
    const value = JSON.parse(matrix);
    if (value === null || typeof value !== "object") return value === null ? "" : String(value);
    return Object.values(value)
      .map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v)))
      .join(", ");
  } catch {
    return matrix.trim();
  }
}

/**
 * The results comment for this workflow, job, step, and matrix leg. Inputs stay
 * out, so a pull request whose `input` lists its changed files keeps one comment.
 */
export function resultsCommentId(env: Env, matrix: string): string {
  const workflow = (env.GITHUB_WORKFLOW_REF ?? "").replace(/@.*$/, "");
  const key = JSON.stringify([workflow, env.GITHUB_JOB, env.GITHUB_ACTION, matrix]);
  return `results-${crypto.createHash("sha256").update(key).digest("hex").slice(0, 12)}`;
}

/** Text in an inline code span. A backtick would end the span, so it becomes `'`. */
const codeSpan = (text: string) => `\`${text.replace(/`/g, "'").replace(/\s+/g, " ").trim()}\``;

/**
 * The results comment: the run's summary, made inert, under a heading that names
 * the job and matrix leg, with the commit and run below. Cut to fit GitHub's
 * limit, leaving room for the marker.
 */
export function buildResultsComment({
  summary,
  job,
  label,
  sha,
  runUrl,
}: {
  summary: string;
  job: string;
  label: string;
  sha: string;
  runUrl: string;
}): string {
  const name = label ? `${job} (${label})` : job;
  const trimmed = summary
    // The heading names the job instead.
    .replace(/^# Doc Detective results\s*\n/, "")
    // A path in the run folder means nothing on GitHub.
    .replace(/\n*^Run artifacts: .*$/m, "")
    .trim();
  return buildIssueBody({
    prefix: `## Doc Detective results: ${neutralize(codeSpan(name.slice(0, 200)))}\n\n`,
    template: "$SUMMARY",
    summary: neutralize(trimmed),
    results: "",
    runUrl,
    prompt: "",
    suffix: `\n\n${sha ? `Commit ${sha} · ` : ""}[Workflow run](${runUrl})`,
    limit: ISSUE_BODY_LIMIT - MARKER_ROOM,
  });
}

/**
 * What to log when commenting failed. A token without write access, as on a
 * fork's pull request, is how comments stay off, so that's info, not a warning.
 */
export function commentProblem(error: unknown, fork: boolean): ["info" | "warning", string] {
  const e = error as { status?: number; message?: string; errors?: { type?: string }[] };
  const reason = String(e?.message ?? error).replace(/\.?\s*$/, "");
  // GitHub's wording when a token lacks a permission. Other 403s, such as rate limits
  // or a locked pull request, warn.
  const forbidden =
    (e?.status === 403 && /Resource not accessible by/i.test(reason)) || e?.errors?.some((x) => x.type === "FORBIDDEN");
  if (!forbidden) return ["warning", `Couldn't comment on the pull request: ${reason}.`];
  return [
    "info",
    fork
      ? `Not commenting on the pull request: it comes from a fork, so the token is read-only (${reason}).`
      : `Not commenting on the pull request: the token can't write to pull requests. To get a comment, give the job \`pull-requests: write\` (${reason}).`,
  ];
}
