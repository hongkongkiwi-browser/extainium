# Build, release and upstream sync

## Pull requests and main

`Test and build` runs on pull requests, pushes to `main`, and manual dispatch.
It runs `npm ci` and the full suite on Node 24. A separate job builds and uploads
`extainium.zip` and `extainium.crx`, retained for 14 days. The package job runs
independently so a test failure does not hide the reviewable package.

The CRX in a CI artifact uses a fresh development key. Its extension ID changes
between builds, so it cannot update a published installation. It has no release
update feed. Use the ZIP with **Load unpacked** for development, and signed
release packages for persistent installations. No signing secret is used in PRs.

## Signed releases

Configure the repository Actions secret `EXTAINIUM_SIGNING_KEY` with the PEM
private key for this fork. Keep that key and a private backup: replacing it
changes the extension ID and breaks updates to existing installations.

For example, upload a key without putting its contents into a command or log:

```sh
gh secret set EXTAINIUM_SIGNING_KEY --repo hongkongkiwi/extainium < /path/to/extainium.pem
```

A fork's newly generated key cannot update copies signed by upstream. To update
an existing fork installation, use the same key that signed that installation.

1. Bump `src/manifest.json` to a version not yet released; merge the change.
2. Open Actions > **Publish signed release** > **Run workflow** on the default branch.
3. Enter that exact version, without `v`.

The workflow refuses an absent signing key or a mismatched version. It calls
`scripts/release.sh`, which runs all tests, builds with this repository's update
URL, and publishes `extainium.crx`, `extainium.zip` and `updates.xml` in `v<version>`.
An existing release tag is refused. Release publication is never triggered by a
PR, a normal push or an upstream sync. The temporary key file is removed on exit.

## Weekly upstream sync

`Sync upstream` runs Mondays at 03:23 UTC (11:23 Hong Kong), and can be run
manually. The workflow is enabled only in `hongkongkiwi/extainium`; change its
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
commit, then merges the PR only if both pass. It checks that the default branch
has not moved during validation and uses `--match-head-commit` when merging.
Branch protection remains in force; the workflow does not bypass reviews or
required checks. If protection blocks the merge, finish the PR manually.

A merge conflict stops the workflow without pushing or changing the default
branch. Failed validation leaves the sync PR open. Resolve conflicts manually,
or fix the failing test before re-running. The branch is reserved for this
workflow and may be replaced on its next run; keep manual work on another branch.
Automated PR events may require approval to run their separate CI, according to
GitHub's token policy. The sync workflow runs its own validation regardless.

The existing delayed-install property test has also failed intermittently on
unchanged upstream. It is not skipped or retried by these workflows; a failure
blocks releases and automatic sync merges.
