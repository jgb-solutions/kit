# Mac stamp

Checks that all passed on the developer's Mac aren't run a second time in CI. `run.ts` runs them on the Mac and marks the commit with a GitHub status, `mac/checks`. This action tells the workflow whether to trust it.

**Any doubt runs everything.** The answer is "stamped" only when all of these hold:

- the switch (`enabled`) is exactly `on`, and the run is a pull request, or one merge pushed to the branch;
- the newest `mac/checks` status is a success, set by the one account named in the repo's config, for exactly these files (the git tree);
- the pull request contains the branch's current tip, or the merge changed nothing in the stamped files;
- no changed file is sensitive: sign-in, accounts, security, limits, payments, the database, packages, the image, `.github/`, the test settings, plus the repo's own list.

Scheduled and manual runs are never stamped. An error, a missing field or 300 changed files also run everything.

A pull request can't loosen the rules: the workflow pins this folder to a commit, the config is read from the branch, and a change under `.github/` is never stamped.

## In a repo

1. Add `.github/mac-stamp.json`. Its commands are the ones CI runs; keep the two lists equal with a test.

   ```json
   {
     "account": "your-github-login",
     "steps": [
       { "label": "install", "command": ["bun", "ci"] },
       { "label": "lint", "command": ["bun", "run", "lint"] },
       { "label": "unit tests", "command": ["bun", "run", "test"], "tests": "bun" },
       { "label": "browser tests", "command": ["bun", "run", "test:e2e"], "cwd": "apps/web", "tests": "playwright", "timeoutMinutes": 25 }
     ],
     "neverStamp": [{ "category": "jobs", "pattern": "(^|/)jobs/" }],
     "requiredEnv": ["REDIS_URL"]
   }
   ```

   `tests` counts the results: `bun` reads `bun test`'s summary, `playwright` its JSON report (the run adds `--retries=0`). `requiredEnv` names what the tests need from the machine.

2. Ask in the workflow, and skip only on `== 'true'`. Pin a full commit id, never a branch or tag:

   ```yaml
   mac-stamp:
     runs-on: ubuntu-latest
     permissions: { contents: read, statuses: read }
     outputs:
       stamped: ${{ steps.stamp.outputs.stamped }}
     steps:
       - id: stamp
         uses: jgb-solutions/kit/.github/actions/mac-stamp@<commit>
         with:
           enabled: ${{ vars.MAC_STAMP }}
   ```

   A job that needs it runs even when it failed: `if: ${{ !cancelled() }}`.

3. Run everything on the branch every night (`schedule`), stamped or not.

**To end it,** set the repo variable `MAC_STAMP` to anything but `on`, or delete it.

## On the Mac

```bash
MAC_STAMP_SLOT=/path/to/queue-script bun /path/to/kit/.github/actions/mac-stamp/run.ts --dry
```

`MAC_STAMP_SLOT` is the machine's queue for heavy jobs, called as `<script> "<label>" <command…>`; `none` means there is none. The run needs `gh`, signed in to the configured account, and `ggshield` or `gitleaks`.

It checks a clean copy of the commit, so nothing uncommitted can help a test pass. It refuses to stamp when a step fails, a browser test passes only on a second try, a tracked file changed, or over 2% fewer tests ran than for the last stamped commit. Otherwise it stamps the commit and pushes the branch. `--dry` does all the checks and pushes nothing.
