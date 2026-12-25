# Doc Detective as a GitHub Action

:octocat: The official GitHub Action for [Doc Detective](https://github.com/doc-detective/doc-detective). Keep your docs accurate with ease.

## Usage

Create a YAML file in your `.github/workflows` directory with the following content:

```yaml
name: doc-detective
on: [pull_request]

jobs:
  doc-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - uses: doc-detective/github-action@v2
```

Doc Detective 5.2.1 and later need Node.js 24.22.1 or later on the 24 line, or Node.js 26.12.1 or later. They don't support Node.js 25 or Node.js 26.0 through 26.12.0. `npx` runs Doc Detective on the job's Node.js, so set that up with `actions/setup-node`, using `node-version: 24` or `node-version: 26`. On a runner with an older 24 or 26 release cached, such as a self-hosted one, `actions/setup-node` can use that release instead, so set `node-version: ^24.22.1` or `node-version: ^26.12.1` there. When `version` is `latest`, or a version or range that can install 5, and the job's Node.js is outside that range, the action fails before it runs Doc Detective. An exact `version` from 5.0.0 through 5.2.0 takes any Node.js from 24.15.0.

The action outputs the results of the command as a JSON-formatted string that you can use this in subsequent steps in the same job. See [`results`](#results).

**Note:** On Linux runners, Chrome and Firefox contexts run headless when there's no display. Doc Detective records headless Chrome, but not headless Firefox. To run headed or record Firefox, install Xvfb, or use a macOS or Windows runner.

## Comment on pull requests

On a pull request, the action posts the run's results as a comment, and each later run updates that comment instead of adding another. To turn this on, give the job `pull-requests: write`:

```yaml
name: doc-detective
on: [pull_request]

jobs:
  doc-tests:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - uses: doc-detective/github-action@v2
```

The comment holds the summary Doc Detective writes to the run folder, `testResults.md`: the verdict, the counts, the failures, and collapsed lists of warnings and skips. When the run compared its results with an earlier run, failures are marked `[new]` or `[already failing]`, as [`compare_to`](#compare_to-default-previous) describes. Below the summary are the commit the run tested and a link to the workflow run. If the run wrote no summary, the comment says how the run ended instead. That happens when no tests ran, or when your config's `reporters` leaves out `runFolder`. A run that doesn't finish replaces the comment with a line that says so.

Without `pull-requests: write`, the action logs that it didn't comment, and the run continues. The default `GITHUB_TOKEN` is read-only in most repositories, and on pull requests from forks it always is, so those pull requests get no comment. The comment never fails the job: any other error, such as a locked pull request, logs a warning.

- **Events.** The action comments on events that carry a pull request, such as `pull_request`. On other events, such as `push` or `schedule`, it skips the comment.
- **One comment per job.** Each job, matrix leg, and step that runs the action gets its own comment, headed with the job's ID and the leg's matrix values. Later runs update the same comment, and a run older than the one that last updated it leaves the comment alone. Renaming the job, the step's `id`, or a matrix value starts a new comment, and the old one stays. One reusable workflow called twice from the same workflow shares one comment between its two calls. To give each call its own comment, set the action's [`matrix`](#matrix-default--tojsonmatrix-) input to a different value in each.
- **Size.** GitHub limits a comment to 65,536 characters. A longer summary is cut to fit, after its last whole line, with a note that links to the workflow run. The summary lists failures first, so warnings and skips are the first to go.
- **Mentions and links.** Text from your tests and docs, such as a failure's reason, can't mention people, reference issues, or add links or images. The action puts a zero-width space after the `@` of a mention, the `#` of an issue number, and the `:` of a URL, among others. The text looks the same, but a copy of it holds that invisible character.
- **Secrets.** The summary comes from Doc Detective's masked output, so environment variable values show as `***NAME***`. GitHub masks secrets in logs but not in comments. A value Doc Detective doesn't treat as a secret, such as one listed in `publicVariables`, appears as it is. See [Keep secrets out of logs, reports, and captures](https://docs.doc-detective.com/docs/ci/secrets).

Workflows that already give the job `pull-requests: write` on `pull_request` events, for example for [`create_pr_on_change`](#create_pr_on_change-default-false), get the comment too.

## Run only the tests a pull request affects

A pull request that edits one page doesn't need to re-run every spec. Set [`changed`](#changed) to `true`, and Doc Detective runs only the specs the pull request's changes reach. Needs Doc Detective 5.18.0 or later.

```yaml
name: doc-detective
on: [pull_request]

jobs:
  doc-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0 # So the pull request's base branch is in the clone.
      - uses: doc-detective/github-action@v2
        with:
          changed: true
```

A spec runs when a file it reads changed, such as its spec file, the page that holds its inline tests, or a `before` or `loadVariables` file. It also runs when its page cites source lines that changed, through a [manni](https://hawkeyexl.github.io/manni/) citation. A spec whose page cites nothing runs every time, so `changed` gets faster as your pages gain citations. A changed config file or `beforeAll` spec runs every spec. So does a clone without the base branch, with a warning that names the fix. When the change reaches no spec, nothing runs and the step passes. A run that selects only some specs isn't saved for the next comparison, so it doesn't replace the full run's results. See [Run only the tests a pull request affects](https://docs.doc-detective.com/docs/ci/github-action#run-only-the-tests-a-pull-request-affects) for every rule.

Keep a full run on your default branch: a procedure that depends on code its page doesn't cite won't run when that code changes.

## Split a run across machines

A large doc set runs faster split into shards, each on its own runner, with the results merged into one report. Needs Doc Detective 5.14.0 or later.

Call the reusable workflow, which plans the shards, runs them, and merges the results:

```yaml
name: doc-detective
on: [pull_request]

jobs:
  doc-tests:
    permissions:
      contents: read
      pull-requests: write
    uses: doc-detective/github-action/.github/workflows/sharded.yml@v2
    secrets: inherit
    with:
      input: docs
```

Its inputs:

| Input | Default | Effect |
|---|---|---|
| `input` | `.` | Passed to the action's [`input`](#input). |
| `config` | | Passed to the action's [`config`](#config). |
| `version` | `5` | Passed to the action's [`version`](#version-default-5). |
| `shards` | `auto` | How many shards: a whole number, or `auto` for one shard per 10 specs, up to `max_shards`. |
| `max_shards` | `8` | The most shards `auto` picks. |
| `group` | | Names this suite, so two calls in one workflow run keep their shards and comparison results apart. Defaults to the `input` and `config` values, so calls with different inputs are already apart. |
| `setup` | | A shell command each shard runs before its tests, such as `npm ci`. |
| `android` | `auto` | Passed to each shard as the action's `android` input. |
| `runs_on` | `ubuntu-latest` | The runner for every job. |
| `create_issue_on_fail` | `false` | Passed to the action's [`create_issue_on_fail`](#create_issue_on_fail-default-false). |
| `fail_on` | `any` | Passed to the action's [`fail_on`](#fail_on-default-any). |
| `compare_to` | `previous` | Passed to the action's [`compare_to`](#compare_to-default-previous). |

It outputs `results`, `comparison`, and `issue_url`, as the action does. A called workflow can only use the permissions its caller grants, so give the calling job `contents: read` and `pull-requests: write` (for the results comment), plus `issues: write` when `create_issue_on_fail` is `true`. `setup` runs as written: set it to a literal, trusted command, never to an expression that includes user-controlled data. Secrets passed with `secrets: inherit` aren't exposed to the tests as environment variables. For specs that need secrets, use the building blocks below and set `env:` on the job. On a re-run, a shard that fails before it uploads leaves its previous attempt's results in place, and the merge uses them. That's true whether you re-run the whole workflow or only its failed jobs, so check that every shard job passed before you trust a merged result from a re-run. Give each call its own `group` when one workflow calls `sharded.yml` more than once, so each gets its own results comment.

To shard inside your own workflow, for example alongside an OS matrix, use the action's building blocks. Each shard job sets [`shard`](#shard) and uploads its results as an artifact. A merge job sets [`merge_shards`](#merge_shards-default-false), downloads them, and reports once: outputs, pull request comment, issue, and results for the next comparison. A merge job pairs with the shard jobs whose matrix, without `shard`, and [`shard_group`](#shard_group) match its own, so here each OS gets its own merge. To shard two suites in one workflow, give each suite's jobs their own `shard_group`:

```yaml
jobs:
  shard:
    runs-on: ${{ matrix.os }}
    strategy:
      fail-fast: false
      matrix:
        os: [ubuntu-latest, windows-latest]
        shard: [1, 2, 3]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - uses: doc-detective/github-action@v2
        with:
          input: docs
          shard: ${{ matrix.shard }}/3
  merge:
    if: always()
    needs: shard
    runs-on: ${{ matrix.os }}
    permissions:
      contents: read
      pull-requests: write
    strategy:
      matrix:
        os: [ubuntu-latest, windows-latest]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - uses: doc-detective/github-action@v2
        with:
          input: docs
          merge_shards: true
```

- **Same inputs.** Give the merge job the same `config`, `input`, and `working_directory` as its shards, on the same OS, so the next run's shards find its results to compare with.
- **Hooks.** `beforeAll` and `afterAll` in your config run once per shard, not once per run.
- **Missing shards.** If a shard job fails before it uploads its results, the merge fails and names what's missing.
- **Changed files.** Shard and merge jobs skip [`create_pr_on_change`](#create_pr_on_change-default-false).

## Upgrade from v1

`@v2` runs Doc Detective 5, which needs Node.js 24.22.1 or later on the 24 line, or Node.js 26.12.1 or later. Add `actions/setup-node` with `node-version: ^24.22.1` or `node-version: ^26.12.1` before the action, as in [Usage](#usage). `@v2` also makes these breaking changes:

- `exit_on_fail` defaults to `true`, so a failing test now fails the job. Set it to `false` to keep the old behavior.
- `version` defaults to `5`.
- The default [`issue_body`](#issue_body) holds the run's Markdown summary (`$SUMMARY`) instead of the results JSON. To keep the JSON, set `issue_body` to `A Doc Detective run ($RUN_URL) failed with the following results:$RESULTS`.
- [`create_issue_on_fail`](#create_issue_on_fail) updates the open issue with the same title and first label instead of opening a new issue on every failing run.
- [`create_pr_on_change`](#create_pr_on_change) force-pushes one branch, `doc-detective-changes` by default, and updates its open pull request instead of opening a new branch and pull request on every run. The pull request targets `GITHUB_BASE_REF`, else `GITHUB_REF_NAME`, instead of the checked-out branch. Its `git` commands run in [`working_directory`](#working_directory).
- Doc Detective's run folder and reports go under the `outputDir` in your config, instead of the runner's temp directory. The action keeps them out of git. See [Run files](#run-files).
- The `ios` input is gone. See [Speed up iOS tests](#speed-up-ios-tests).
- The undocumented `issueUrl` output is gone. Use [`issue_url`](#issue_url).
- `integrations` is renamed [`issue_mentions`](#issue_mentions), and `prompt` is renamed [`issue_prompt`](#issue_prompt). The old names still work and log a deprecation warning. Setting both the old and the new name fails the job.
- CLI 2's `runTests` subcommand is no longer added for `2.x` versions.

## Inputs

You can customize the action with the following optional inputs.

To add an input, edit your workflow file to include the `with` key to the `uses` block. For example:

```yaml
- uses: doc-detective/github-action@v2
  with:
    version: 5
```

### `version` (default: `5`)

Specify the version of Doc Detective to use. This can be a specific version number, range, or NPM tag.

`@v2` of this action expects Doc Detective 5, which exits non-zero when a test fails. If you set an older version, a failing test exits 0, so the job stays green and the action logs a warning. Use `doc-detective/github-action@v1` for Doc Detective 4.

Set `version` to an empty string (`""`) to run whatever `doc-detective` already resolves in the working directory, such as a local build exposed with `npm link`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    version: 5.0.0
```

### `working_directory` (default: `.`)

The working directory for the action, relative to the root of the repository. The default, `.`, is the repository root. The action runs Doc Detective and its `git` commands here, and resolves `config` and `input` against it. A directory inside a different checkout, such as a second repository checked out to a subfolder, gets its pull request from that checkout.

```yaml
- uses: doc-detective/github-action@v2
  with:
    working_directory: path/to/your/directory
```

### `config`

The path to the configuration file. Relative to `working_directory`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    config: path/to/your/config.json
```

### `input`

Path to the input file or directory, or a glob pattern such as `docs/**/*.md`. Overrides the `input` field in the config file. Relative to `working_directory`. To leave files out, set [`ignore`](https://docs.doc-detective.com/reference/schemas/config) in the config file.

```yaml
- uses: doc-detective/github-action@v2
  with:
    input: path/to/your/tests
```

```yaml
- uses: doc-detective/github-action@v2
  with:
    input: "docs/**/*.md"
```

### `changed`

Run only the specs affected by files changed since a git base. `"true"` compares against the pull request's target branch. Any other value names the base, like `origin/release`. Outside a pull request, always name the base: `actions/checkout` may not record the remote's default branch, and then `"true"` sees only uncommitted changes and can skip specs that your commits affect. A spec is affected when a file it reads changed, or when its page cites source lines that changed. See [Run only the tests a pull request affects](#run-only-the-tests-a-pull-request-affects). A value here overrides `changed` in the config file. Empty or `"false"` passes nothing, so a `changed` setting in the config file still applies. Needs Doc Detective 5.18.0 or later.

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: doc-detective/github-action@v2
  with:
    changed: true
```

### `related`

Run only the specs affected by these files, as a comma-separated list relative to `working_directory`, as if they had changed. `"true"` finds the changed files as `changed: true` does, so use it only on pull requests. Combines with `changed`. A value here overrides `related` in the config file. Empty or `"false"` passes nothing, so a `related` setting in the config file still applies. Needs Doc Detective 5.18.0 or later.

```yaml
- uses: doc-detective/github-action@v2
  with:
    related: src/routes/users.ts,docs/install.md
```

### `cache` (default: `true`)

Cache the `doc-detective` package that `npx` installs, and the runtime and browsers Doc Detective installs on first use, so later runs restore them from the [Actions cache](https://docs.github.com/actions/using-workflows/caching-dependencies-to-speed-up-workflows) instead of downloading them. The first run in a repository installs everything and saves it. On macOS runs that test iOS, the action also caches the WebDriverAgent build. See [Speed up iOS tests](#speed-up-ios-tests).

Each run restores the newest cache for its OS, CPU architecture, and Node.js major version, preferring one saved by the same Doc Detective version. After the run, the action saves a new entry only if the run installed or updated something, such as a new Doc Detective version or a browser Doc Detective updated. Doc Detective 5.3.0 and later update outdated cached browsers. For earlier versions, the cache also rotates weekly, so cached browsers stay at most a week behind. While caching is on, the action resolves `version` to an exact version, like `5.2.1`, and runs that version.

The action caches the `doc-detective` package in `npx`'s package folder, `_npx` in the npm cache, leaving out anything else your job ran with `npx`. It also caches the `runtime`, `browsers`, and `chromedriver-mobile` folders and `installed.json` in Doc Detective's cache folder, without the Android SDK, the Java runtime, or Android emulators. WebDriverAgent builds, in the `ios/wda` folder, go in a cache entry of their own. The action finds the cache folder the way Doc Detective does: `DOC_DETECTIVE_CACHE_DIR` from the environment or a `.env` file in `working_directory`, then `cacheDir` in `DOC_DETECTIVE_CONFIG`, then `cacheDir` in your config file, then the default. It doesn't read a `cacheDir` from your user-level config or from a config at a URL. If `cacheDir` is set only there, also set `DOC_DETECTIVE_CACHE_DIR` to that folder, so the action caches the folder Doc Detective uses. It skips caching when `version` is empty. A cache miss or a failed restore or save logs a message, and the run continues.

Set `cache` to `false` to install everything on every run.

```yaml
- uses: doc-detective/github-action@v2
  with:
    cache: false
```

### `android` (default: `auto`)

Enable Android emulator support on Linux runners by granting KVM access (the emulator needs hardware acceleration). `auto` scans your specs and only sets up KVM when an `android` platform is present, looking in [the same files as the iOS check](#speed-up-ios-tests); `true` always sets it up; `false` never does. No effect on macOS/Windows runners. Doc Detective bootstraps the SDK, emulator, system image, AVD, and driver itself at test time.

```yaml
- uses: doc-detective/github-action@v2
  with:
    android: auto
```

### Speed up iOS tests

An iOS test drives the simulator through WebDriverAgent, which has to be built for the runner's Xcode version. With Doc Detective 5.6.0 or later, the first iOS test on a runner builds it, and the action's [`cache`](#cache-default-true) saves that build. Later runs restore it instead of building it. On GitHub-hosted macOS runners, the build takes two to three minutes, and a restore takes a few seconds. The workflow needs no extra steps:

```yaml
jobs:
  doc-tests:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - uses: doc-detective/github-action@v2
```

The action caches the build when all of these are true:

- The job runs on macOS.
- `cache` is on, and `version` isn't empty.
- A spec or config in `input`, `config`, or `working_directory` sets `ios` as a `platform` or `platforms` value.

The action looks for that value in JSON, YAML, Markdown, and MDX files, up to six folders below each of `input`, `config`, and `working_directory`. It skips subfolders named `node_modules`, `.git`, and `.github`, unless `input`, `config`, or `working_directory` points straight into one. It also skips symbolic links inside those folders. `android: auto` looks in the same files. For specs that sit deeper, in a skipped folder, or behind a symbolic link, point `input` at them, or set `android: true` for Android. `input` replaces the `input` in your config file, so Doc Detective then tests only what `input` names.

The build has its own cache entry, about 70 MB, separate from the runtime and browsers. After the first save, the action saves the entry again only when a run builds WebDriverAgent, such as after an Xcode or driver update. The job log says what happened:

- `Restored the WebDriverAgent build from the cache (<key>).`
- `No cached WebDriverAgent build, so this run builds and caches it.`
- `Cached the WebDriverAgent build (<key>).`

A failed restore or save logs a warning, and the run continues.

#### Earlier Doc Detective versions, or `cache: false`

Doc Detective versions before 5.6.0 build WebDriverAgent into the cache folder only when you run `doc-detective install ios`. To keep that build between runs, cache the whole Doc Detective cache folder yourself, and build before the action. That folder already holds the runtime and browsers, so turn off the action's `cache` to avoid storing them twice:

```yaml
jobs:
  doc-tests:
    runs-on: macos-latest
    env:
      DOC_DETECTIVE_CACHE_DIR: ${{ github.workspace }}/.dd-cache
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      # A cache hit on an exact key never saves again, so the key changes on
      # every run, and restore-keys picks the newest earlier entry.
      - uses: actions/cache@v4
        with:
          path: .dd-cache
          key: dd-cache-${{ runner.os }}-${{ github.run_id }}
          restore-keys: |
            dd-cache-${{ runner.os }}-
      - run: npx doc-detective@5.5.0 install ios --yes
      - uses: doc-detective/github-action@v2
        with:
          version: 5.5.0
          cache: false
```

With Doc Detective 5.6.0 or later and `cache: false`, leave out the `install ios` step, because the first iOS test builds WebDriverAgent into the same folder.

Without a cached build, iOS tests still work. Each run then builds WebDriverAgent during its first iOS test.

### `create_pr_on_change` (default: `false`)

Open or update a pull request if any files in the repo change, such as if screenshots or command results get updated. Commits, branches, and pull requests are created with the credentials of the workflow run that triggered the action.

The action commits the changes to [`pr_branch`](#pr_branch) and force-pushes it. If that branch already has an open pull request, the action updates its title and body. Otherwise it opens one, with [`pr_labels`](#pr_labels), [`pr_assignees`](#pr_assignees), and [`pr_reviewers`](#pr_reviewers). Those three apply only when the pull request opens. The pull request targets the base branch of the pull request that triggered the run (`GITHUB_BASE_REF`), or else the branch that triggered it (`GITHUB_REF_NAME`).

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
```

You need to manually allow GitHub Actions to create pull requests for your repo. From your repository, go to **Settings** > **Actions** > **General** and select **Allow GitHub Actions to create and approve pull requests**. Despite the setting name, Doc Detective will never approve pull requests. If your repo belongs to an organization, an organization owner must allow this setting.

This input also requires the workflow or job to have `write` access for the`contents` scope to create a branch and `write` access for the `pull-requests` scope to create a pull request. You can set the necessary permissions in the workflow file like this:

```yaml
name: doc-detective
on:
  schedule:
    - cron: '0 0 * * *'

jobs:
  doc-tests:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: write

    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - uses: doc-detective/github-action@v2
        with:
          create_pr_on_change: true
```

### `pr_branch` (default: `doc-detective-changes`)

The branch for the pull request. Each run resets it to the checked-out commit plus that run's changes, and force-pushes it, so one pull request carries the latest changes. Don't commit to this branch by hand, because the next run overwrites it. Only valid if `create_pr_on_change` is `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
    pr_branch: docs-screenshots
```

### `pr_paths`

Comma-separated list of paths to commit to the pull request, relative to [`working_directory`](#working_directory). Only changes under these paths open a pull request, and other changes stay out of it. Only valid if `create_pr_on_change` is `true`.

By default, the pull request includes every changed file in the checkout. That includes screenshots Doc Detective captured, which can show unreleased UI or customer data. Review what your tests capture before you turn on `create_pr_on_change`, or set `pr_paths` to the folders you mean to update.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
    pr_paths: docs/images,docs/snippets
```

### `pr_title` (default: `Doc Detective Changes`)

The title of the created pull request. Only valid if `create_pr_on_change` is `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
    pr_title: Doc Detective found changes
```

### `pr_body`

The body of the created pull request. `$RUN_URL` inserts the URL of the workflow run that created the pull request. Only valid if `create_pr_on_change` is `true`.

The default body is:

```text
A Doc Detective run ($RUN_URL) updated files.

DISCLAIMER: This pull request doesn't reflect whether Doc Detective tests passed or failed, only that files in the repository changed. Review the changes to make sure they're accurate.
```

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
    pr_body: |
      Doc Detective updated files in run $RUN_URL.

      Review the changes before you merge.
```

### `pr_labels` (default: `doc-detective`)

Comma-separated list of labels to apply to the pull request. Only valid if `create_pr_on_change` is `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
    pr_labels: doc-detective,for-review
```

### `pr_assignees`

Comma-separated list of GitHub usernames to assign to the pull request. Only valid if `create_pr_on_change` is `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
    pr_assignees: octocat,monalisa
```

### `pr_reviewers`

Comma-separated list of GitHub usernames to request a review from. Only valid if `create_pr_on_change` is `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_pr_on_change: true
    pr_reviewers: octocat,monalisa
```

### `exit_on_fail` (default: `true`)

Fail the job if one or more tests fails. Set it to `false` to keep the job green when a test fails.

| Doc Detective exit code | Meaning | Job |
|---|---|---|
| `0` | Tests passed | Passes |
| `1` | A spec failed | Fails, unless `exit_on_fail` is `false` |
| `2` | Nothing valid was tested, or Doc Detective couldn't proceed | Always fails |

Any other exit code, or a run that doesn't write a results file, also fails the job. The results output, issue, and pull request steps run first whenever Doc Detective writes results.

If your config sets `exitOnFail: false`, Doc Detective exits `0` when a test fails. The job stays green, and the action logs a warning.

Unlike the CLI's `exitOnFail: false`, this never turns exit `2` (nothing tested) green.

```yaml
- uses: doc-detective/github-action@v2
  with:
    exit_on_fail: false
```

### `compare_to` (default: `previous`)

What to compare this run's results with. Doc Detective marks each failure `[new]` or `[already failing]` and lists the tests that are fixed, in the results, the `comparison` output, and the `$SUMMARY` of any issue the action files.

| Value | Compares with |
|---|---|
| `previous` | The last results of this job, restored from the Actions cache |
| A path | A results JSON file or a run folder, relative to `working_directory` |
| `false` | Nothing. Comparison is off |

With `previous`, the action caches each run's results under a key for the OS, the job, the `config`, `input`, and `working_directory` inputs, and the branch. On `pull_request` events, the branch is the base branch, so a pull request compares with the last run on the branch it merges into. Runs on `pull_request` events don't save their results, because GitHub scopes their cache entries to the pull request. The first run of a job has nothing to compare with, and neither does a run whose cache entry GitHub evicted (after 7 days without use, or when the repository's cache passes its size limit). Matrix legs with identical inputs on the same OS share a key, so each compares with whichever of them saved last.

Needs Doc Detective 5.9.0 or later. When `version` resolves to an older version, the action skips the comparison and logs a warning.

```yaml
- uses: doc-detective/github-action@v2
  with:
    compare_to: previous
```

### `fail_on` (default: `any`)

Which failures fail the run.

| Value | Fails the run when |
|---|---|
| `any` | Any test fails |
| `new` | A test fails that wasn't already failing in the compared run. With nothing to compare with, every failure counts |

`new` needs a comparison, so setting it with `compare_to: false` fails the action. `exit_on_fail: false` still keeps the job green whatever this is set to. Needs Doc Detective 5.9.0 or later. When `version` resolves to an older version, the action ignores `fail_on: new` and logs a warning.

```yaml
- uses: doc-detective/github-action@v2
  with:
    fail_on: new
```

### `shard`

Runs one slice of the specs, as `<index>/<total>`, like `1/4`, and uploads the results as the artifact `doc-detective-shard-<index>-of-<total>`, followed by a label made from the job's matrix values other than `shard` and from [`shard_group`](#shard_group). A shard job doesn't comment on the pull request, open an issue or pull request, or save results for the next comparison: the [`merge_shards`](#merge_shards-default-false) job does. Can't be set with `merge_shards`. Needs Doc Detective 5.14.0 or later. See [Split a run across machines](#split-a-run-across-machines).

```yaml
- uses: doc-detective/github-action@v2
  with:
    shard: ${{ matrix.shard }}/3
```

### `merge_shards` (default: `false`)

Merges the results the [`shard`](#shard) jobs of this workflow run uploaded, instead of running tests, then reports them like a run: outputs, pull request comment, issue on failure, and results for the next comparison. Pairs with the shard jobs whose matrix, without `shard`, and [`shard_group`](#shard_group) match this job's. With no shard results, the step fails. Can't be set with `shard`. Needs Doc Detective 5.14.0 or later. See [Split a run across machines](#split-a-run-across-machines).

```yaml
- uses: doc-detective/github-action@v2
  with:
    merge_shards: true
```

### `shard_group`

Names a sharded suite, so two suites sharded in one workflow run keep their results, and their results for the next comparison, apart. Set the same value on a suite's [`shard`](#shard) and [`merge_shards`](#merge_shards-default-false) jobs. Needs Doc Detective 5.14.0 or later.

```yaml
- uses: doc-detective/github-action@v2
  with:
    shard: ${{ matrix.shard }}/3
    shard_group: api-docs
```

### `create_issue_on_fail` (default: `false`)

File a GitHub issue if one or more tests fails.

If an open issue already has the same [`issue_title`](#issue_title) and the first label in [`issue_labels`](#issue_labels), the action replaces that issue's body with the latest run instead of opening another issue. A failing scheduled run keeps one issue current. Close the issue once it's fixed, and the next failure opens a new one. With no `issue_labels`, the title alone has to match.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
```

This input requires the workflow or job to have `write` access for the `issues` scope. You can set the necessary permissions in the workflow file like this:

```yaml
name: doc-detective
on: [pull_request]

jobs:
  doc-tests:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      issues: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 26
      - uses: doc-detective/github-action@v2
        with:
          create_issue_on_fail: true
```

### `issue_title` (default: `Doc Detective Failure`)

The title of the created GitHub issue. Only valid if `create_issue_on_fail` is set to `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
    issue_title: Doc Detective found issues in the documentation
```

<a id="issue_body"></a>

### `issue_body`

The body of the created GitHub issue. Only valid if `create_issue_on_fail` is set to `true`. The action replaces these tokens:

| Token | Replaced with |
|---|---|
| `$SUMMARY` | The Markdown summary Doc Detective wrote to the run folder, `testResults.md`. If the run has no summary, a line that points to the workflow run |
| `$RESULTS` | The results object, as JSON |
| `$RUN_URL` | The URL of the workflow run that created the issue |
| `$PROMPT` | The [`issue_prompt`](#issue_prompt) text |

The default body is:

```text
A Doc Detective run ($RUN_URL) failed:

$SUMMARY
```

GitHub limits issue bodies to 65,536 characters. If the body would be longer, `$SUMMARY` and `$RESULTS` get cut to fit, and a note links to the workflow run. If `issue_body` and `issue_prompt` leave no room for them, the action logs an error and doesn't create the issue.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
    issue_body: |
      Doc Detective found issues in the documentation. Review and fix the issues.

      Results:
      $RESULTS
```

### `issue_labels` (default: `doc-detective`)

Comma-separated list of labels to apply to the GitHub issue. Only valid if `create_issue_on_fail` is set to `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
    issue_labels: doc-detective,documentation
```

### `issue_assignees`

Comma-separated list of GitHub usernames to assign to the GitHub issue. Only valid if `create_issue_on_fail` is set to `true`.
  
```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
    issue_assignees: octocat,monalisa
```

### `issue_mentions`

Comma-separated list of tools to mention in the created GitHub issue. Each one gets a mention or command, with [`issue_prompt`](#issue_prompt) where the tool takes one, in a collapsible "AI issue mentions" section appended to the issue body. Only valid if `create_issue_on_fail` is set to `true`.

Supported values: `doc-sentinel`, `promptless`, `dosu`, `claude`, `opencode`, `copilot`, `cursor`. The action ignores other values with a warning.

`copilot` assigns the issue to Copilot instead of adding a mention.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
    issue_mentions: claude,copilot
```

<a id="issue_prompt"></a>

### `issue_prompt` (default: `Investigate potential causes of the failures reported in this Doc Detective test output and suggest fixes.`)

The text that follows each mention from [`issue_mentions`](#issue_mentions). For example, if `issue_mentions` is `claude`, the issue includes `@claude <issue_prompt>`. `$PROMPT` inserts it in [`issue_body`](#issue_body). Only valid if `create_issue_on_fail` is set to `true`.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
    issue_mentions: claude
    issue_prompt: Investigate the Doc Detective test failures and suggest fixes for the documentation.
```

### `integrations`

Deprecated: use [`issue_mentions`](#issue_mentions). The action still reads it and logs a warning. Setting both fails the job.

### `prompt`

Deprecated: use [`issue_prompt`](#issue_prompt). The action still reads it and logs a warning. Setting both fails the job.

### `token` (default: `${{ github.token }}`)

The GitHub token the action creates issues, pull requests, and pull request comments with. Defaults to the token already available to the GitHub Action workflow. Only set this if you want to override the default token.

```yaml
- uses: doc-detective/github-action@v2
  with:
    create_issue_on_fail: true
    token: ${{ secrets.MY_GITHUB_TOKEN }}
```

### `matrix` (default: `${{ toJSON(matrix) }}`)

Set by the action, so each matrix leg gets its own [pull request comment](#comment-on-pull-requests). Leave it unset. The one exception: when a workflow calls the same reusable workflow twice, set it to a different value in each call, so each call gets its own comment. Keep `${{ toJSON(matrix) }}` in the value, so a matrix inside the reusable workflow still gives each leg its own comment.

```yaml
- uses: doc-detective/github-action@v2
  with:
    matrix: api-docs ${{ toJSON(matrix) }}
```

## Run files

The action writes the results file, which sets the [`results`](#results) output, to the runner's temp directory (`RUNNER_TEMP`).

Doc Detective writes the rest under the `outputDir` in your config, which defaults to the working directory. That's the run folder, `.doc-detective/runs/<runId>/`, with the run's summary and automatic screenshots, and reports such as `junit.xml` and `doc-detective-summary.md`. A `screenshot` step saves where the step says, so it compares against the image in your repository, and an updated image reaches the `create_pr_on_change` pull request.

To keep run artifacts out of `git status` and pull requests, the action adds these patterns to the checkout's `.git/info/exclude`, which git reads but never commits: `.doc-detective/`, `junit.xml`, `cucumber.json`, `doc-detective-summary.md`, and `testResults-*`. The patterns cover only untracked files. A report you already commit to your repository still shows as changed, and `create_pr_on_change` commits the new version. Outside a git checkout, the action skips this step.

To keep the run folder after the job, upload it in a later step:

```yaml
- uses: actions/upload-artifact@v4
  if: always()
  with:
    name: doc-detective-run
    path: .doc-detective/runs/
```

## Outputs

The action sets the following outputs:

### `results`

JSON-formatted results of the command. This can be used in subsequent steps in the same job.

```yaml
- uses: doc-detective/github-action@v2
  id: doc-detective
- run: echo "${{ steps.doc-detective.outputs.results }}"
```

### `results_path`

Absolute path of the results JSON file. Doc Detective names it in the results, so it's the same file that sets [`results`](#results). Each run of the action writes its own file, so a later run in the job doesn't overwrite it. Use it to upload or process the results in a later step.

```yaml
- uses: doc-detective/github-action@v2
  id: doc-detective
- uses: actions/upload-artifact@v4
  if: always() && steps.doc-detective.outputs.results_path != ''
  with:
    name: doc-detective-results
    path: ${{ steps.doc-detective.outputs.results_path }}
```

### `summary_path`

Absolute path of the Markdown summary Doc Detective wrote to the run folder, `testResults.md`. Empty when it wrote no summary, such as when `reporters` in your config leaves out `runFolder` and automatic screenshots and recordings are off.

```yaml
- uses: doc-detective/github-action@v2
  id: doc-detective
- if: always() && steps.doc-detective.outputs.summary_path != ''
  shell: bash
  env:
    SUMMARY_PATH: ${{ steps.doc-detective.outputs.summary_path }}
  run: cat "$SUMMARY_PATH" >> "$GITHUB_STEP_SUMMARY"
```

In a `shard` job, both name that shard's files. In a `merge_shards` job, they name the merged results and summary. With an older Doc Detective, which doesn't name its files in the results, `results_path` is the file the action passes to `--output`, and `summary_path` is `testResults.md` in the run folder when it's there.

### `comparison`

JSON-formatted comparison with the earlier run: the run compared against (`previous`, with its `runId`, `startedAt`, `docDetectiveVersion`, and `path`) and the count of `new`, `existing` (already failing), and `fixed` failures (`summary`). Empty when the run wasn't compared.

```yaml
- uses: doc-detective/github-action@v2
  id: doc-detective
- run: |
    echo "New failures: ${{ fromJSON(steps.doc-detective.outputs.comparison).summary.new }}"
  if: steps.doc-detective.outputs.comparison != ''
```

### `comment_url`

URL of the created or updated pull request comment with the run's results. Only set on events that carry a pull request, when the token can write to pull requests. See [Comment on pull requests](#comment-on-pull-requests).

```yaml
- uses: doc-detective/github-action@v2
  id: doc-detective
- run: echo "${{ steps.doc-detective.outputs.comment_url }}"
```

### `pull_request_url`

URL of the created or updated pull request. Only set if `create_pr_on_change` is `true`.

```yaml
- uses: doc-detective/github-action@v2
  id: doc-detective
  with:
    create_pr_on_change: true
- run: echo "${{ steps.doc-detective.outputs.pull_request_url }}"
```

### `issue_url`

URL of the created or updated GitHub issue. Only set if `create_issue_on_fail` is `true`.

```yaml
- uses: doc-detective/github-action@v2
  id: doc-detective
  with:
    create_issue_on_fail: true
- run: echo "${{ steps.doc-detective.outputs.issue_url }}"
```

## Contributing

The rules for reviewing a pull request are in [REVIEW.md](REVIEW.md). A pull request that touches a path in [.github/CODEOWNERS](.github/CODEOWNERS) needs a maintainer's approval. Any other pull request from a maintainer can merge on the Claude review's approval. Every pull request needs the `all-checks` check to pass.

## Releases

Releases are cut automatically. When a pull request with a `feat:` or `fix:` commit merges to `main`, the release workflow tags a new version and publishes a GitHub release with generated notes. The `latest` tag moves to the newest release. Each major tag, such as `v2`, moves to the newest release in its major version.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/). The commit type decides whether a release is cut and which version it gets. A `!` after the type or a `BREAKING CHANGE:` footer cuts a major version, but only while a maintainer has the `ALLOW_MAJOR_RELEASE` repository variable set to `true`. Without it, the release workflow fails and releases nothing.
