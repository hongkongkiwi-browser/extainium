#!/bin/bash
# Called by the scheduled workflow; never writes directly to the default branch.
set -euo pipefail
: "${UPSTREAM_REPOSITORY:?}" "${UPSTREAM_BRANCH:?}" "${BASE_BRANCH:?}" "${GITHUB_REPOSITORY:?}" "${GITHUB_OUTPUT:?}"
if [[ ! "$UPSTREAM_REPOSITORY" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]; then
  echo 'Invalid upstream repository' >&2
  exit 1
fi
git check-ref-format --branch "$UPSTREAM_BRANCH" >/dev/null
git config user.name 'github-actions[bot]'
git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git remote add upstream "https://github.com/$UPSTREAM_REPOSITORY.git"
git fetch --no-tags upstream "refs/heads/$UPSTREAM_BRANCH"
upstream_head="$(git rev-parse FETCH_HEAD)"
if git merge-base --is-ancestor "$upstream_head" HEAD; then
  echo 'changed=false' >> "$GITHUB_OUTPUT"
  echo 'The default branch already contains upstream.'
  exit 0
fi
base_head="$(git rev-parse HEAD)"
branch='automation/upstream-sync'
git switch --force-create "$branch"
if ! git merge --no-ff --no-edit "$upstream_head"; then
  git merge --abort
  echo 'Upstream conflicts with downstream changes. Resolve manually; the default branch was not changed.' >&2
  exit 1
fi
head="$(git rev-parse HEAD)"
# Only this automation-owned branch may be replaced. The lease prevents
# overwriting an unexpected concurrent update to it.
git push --force-with-lease origin "HEAD:refs/heads/$branch"
number="$(gh pr list --repo "$GITHUB_REPOSITORY" --base "$BASE_BRANCH" --head "$branch" --state open --json number --jq '.[0].number // empty')"
body="Merge $UPSTREAM_REPOSITORY at $upstream_head while preserving downstream commits. The sync workflow tests this exact merge commit before merging the PR. Test failures leave this PR open."
if [ -z "$number" ]; then
  gh pr create --repo "$GITHUB_REPOSITORY" --base "$BASE_BRANCH" --head "$branch" \
    --title 'Sync upstream changes' --body "$body"
  number="$(gh pr list --repo "$GITHUB_REPOSITORY" --base "$BASE_BRANCH" --head "$branch" --state open --json number --jq '.[0].number // empty')"
else
  gh pr edit "$number" --repo "$GITHUB_REPOSITORY" --body "$body"
fi
[[ "$number" =~ ^[0-9]+$ ]] || { echo 'Sync PR not found after creation' >&2; exit 1; }
{
  echo 'changed=true'
  echo "head=$head"
  echo "base=$base_head"
  echo "number=$number"
} >> "$GITHUB_OUTPUT"
