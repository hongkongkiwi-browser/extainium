# Build, release and upstream sync

## Pull requests and main

`Test and build` runs on pull requests, pushes to `main`, and manual dispatch.
It runs `npm ci` and the full suite on Node 24. A separate job builds and uploads
`extainium.zip` and `extainium.crx`, retained for 14 days. The package job runs
independently so a test failure does not hide the reviewable package.

The CRX in a CI artifact uses a fresh development key. Its extension ID changes
between builds, so it cannot update a published installation. It has no release
update feed. Extract the ZIP, then select that directory with **Load unpacked** for development. Use signed
release packages for persistent installations. No signing secret is used in PRs.

## Signed releases

Configure the repository Actions secret `EXTAINIUM_SIGNING_KEY` with the PEM
private key for this fork. Keep that key and a private backup: replacing it
changes the extension ID and breaks updates to existing installations.

For example, upload a key without putting its contents into a command or log:

```sh
gh secret set EXTAINIUM_SIGNING_KEY --repo hongkongkiwi-browser/extainium < /path/to/extainium.pem
```

A fork's newly generated key cannot update copies signed by upstream. To update
an existing fork installation, use the same key that signed that installation.

1. Bump `src/manifest.json` to a version not yet released; merge the change.
2. Open Actions > **Publish signed release** > **Run workflow** on the default branch.
3. Enter that exact version, without `v`.

Set the repository variable `EXTAINIUM_EXTENSION_ID` to the extension ID derived
from that signing key, for example:

```sh
gh variable set EXTAINIUM_EXTENSION_ID --repo hongkongkiwi-browser/extainium --body nlaahohpfonfnmgeddgccjkhlajfllgc
```

The workflow refuses a missing key, a mismatched version
or a CRX whose verified signing identity differs from that variable. Tests and
npm dependencies run in a separate read-only job with no signing secret. The
signing job installs no dependencies; its write token is exposed only to the
publication step, after the key file is removed. It builds with this repository's
update URL and publishes `extainium.crx`, `extainium.zip` and `updates.xml` in `v<version>`.
An existing GitHub release or Git tag is refused. Release publication is never triggered by a
PR, a normal push or an upstream sync. The temporary key file is removed on exit.

## Weekly upstream sync

`Sync upstream` runs Mondays at 03:23 UTC (11:23 Hong Kong), and can be run
manually. The workflow is enabled only in `hongkongkiwi-browser/extainium`; change its
repository guard if adopting it in another fork.

Enable GitHub Actions for the fork. In Settings > Actions > General > Workflow
permissions, enable **Allow GitHub Actions to create and approve pull requests**.
The workflow grants only the jobs that push or merge `contents: write` and
`pull-requests: write`; tests run separately with read-only access.

Optional repository variables:

| Variable | Default |
| --- | --- |
| `UPSTREAM_REPOSITORY` | `edxeth/extainium` |
| `UPSTREAM_BRANCH` | `main` |

The workflow checks out the fork's default branch and merges upstream into
`automation/upstream-sync`, preserving downstream commits. If upstream is
already included, it exits without opening a PR. Otherwise it opens or updates a
sync PR, runs the full tests and a development package build on that exact
commit, then advances the default branch to that exact tested merge commit if both
pass. The push uses an explicit expected-base lease, so GitHub atomically refuses
it if the default branch moved. The workflow never creates a new untested merge
commit. GitHub recognizes the PR as merged when its head is included in the
default branch. This uses a git push rather than the PR merge API. Branch
protection remains in force; if it requires merging through a PR or rejects
forced updates, the workflow leaves the PR for manual merging. No protection
bypass or administrative token is used.

A merge conflict stops the workflow without pushing or changing the default
branch. Failed validation leaves the sync PR open. Resolve conflicts manually,
or fix the failing test before re-running. The branch is reserved for this
workflow and may be replaced on its next run; keep manual work on another branch.
Automated PR events may require approval to run their separate CI, according to
GitHub's token policy. The sync workflow runs its own validation regardless.

The existing delayed-install property test has also failed intermittently on
unchanged upstream. It is not skipped or retried by these workflows; a failure
blocks releases and automatic sync merges.
