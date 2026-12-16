#!/bin/bash
# Advance only to the already-tested merge, using an atomic expected-base lease.
# Branch protection can reject this push; this script never bypasses it.
set -euo pipefail
: "${BASE_BRANCH:?}" "${EXPECTED_BASE:?}" "${EXPECTED_HEAD:?}"
git check-ref-format --branch "$BASE_BRANCH" >/dev/null
git merge-base --is-ancestor "$EXPECTED_BASE" "$EXPECTED_HEAD"
git push "--force-with-lease=refs/heads/$BASE_BRANCH:$EXPECTED_BASE" \
  origin "$EXPECTED_HEAD:refs/heads/$BASE_BRANCH"
