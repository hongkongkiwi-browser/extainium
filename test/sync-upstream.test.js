// Exercise real git history and pushes, with only GitHub's PR API stubbed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/sync-upstream.sh", import.meta.url));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "extainium-sync-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const upstream = join(root, "upstream");
  const fork = join(root, "fork.git");
  const work = join(root, "work");
  const bin = join(root, "bin");
  mkdirSync(upstream); mkdirSync(bin);
  const git = (cwd, ...args) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const identity = (cwd) => {
    git(cwd, "config", "user.name", "Sync test");
    git(cwd, "config", "user.email", "sync@example.test");
  };
  const commit = (cwd, name, content) => {
    writeFileSync(join(cwd, name), content);
    git(cwd, "add", name); git(cwd, "commit", "-m", content);
    return git(cwd, "rev-parse", "HEAD");
  };
  git(upstream, "init", "-b", "main"); identity(upstream);
  commit(upstream, "shared.txt", "base");
  git(root, "clone", "--bare", upstream, fork);
  git(root, "clone", fork, work); identity(work);
  const base = commit(work, "downstream.txt", "downstream feature");
  git(work, "push", "origin", "main");
  writeFileSync(join(bin, "gh"), '#!/bin/sh\nif [ "$1 $2" = "pr list" ]; then echo 7; elif [ "$1 $2" = "pr edit" ]; then exit 0; else exit 99; fi\n', { mode: 0o755 });
  const output = join(root, "output");
  writeFileSync(output, "");
  const run = () => spawnSync("bash", [script], {
    cwd: work, encoding: "utf8",
    env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`,
      UPSTREAM_REPOSITORY: "example/upstream", UPSTREAM_BRANCH: "main", BASE_BRANCH: "main",
      GITHUB_REPOSITORY: "example/fork", GITHUB_OUTPUT: output,
      GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.file://${upstream}.insteadOf`,
      GIT_CONFIG_VALUE_0: "https://github.com/example/upstream.git",
    },
  });
  return { upstream, fork, work, output, git, commit, base, run };
}

test("upstream sync preserves downstream history and pushes only its integration branch", (t) => {
  const f = fixture(t);
  const upstreamHead = f.commit(f.upstream, "upstream.txt", "upstream feature");
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.git(f.fork, "rev-parse", "main"), f.base, "default branch stays unchanged until validation");
  const merge = f.git(f.fork, "rev-parse", "automation/upstream-sync");
  assert.equal(f.git(f.fork, "show", `${merge}:downstream.txt`), "downstream feature");
  assert.equal(f.git(f.fork, "show", `${merge}:upstream.txt`), "upstream feature");
  assert.equal(f.git(f.fork, "rev-parse", `${merge}^2`), upstreamHead);
  assert.match(readFileSync(f.output, "utf8"), new RegExp(`changed=true\nhead=${merge}\nbase=${f.base}\nnumber=7\n`));
});

test("no upstream changes produces no PR or branch push", (t) => {
  const f = fixture(t);
  const result = f.run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(f.output, "utf8"), "changed=false\n");
  assert.equal(f.git(f.fork, "branch", "--list", "automation/upstream-sync"), "");
});

test("a merge conflict fails without changing the fork's branches", (t) => {
  const f = fixture(t);
  f.commit(f.work, "shared.txt", "downstream edit");
  f.git(f.work, "push", "origin", "main");
  const base = f.git(f.fork, "rev-parse", "main");
  f.commit(f.upstream, "shared.txt", "upstream edit");
  const result = f.run();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Upstream conflicts/);
  assert.equal(f.git(f.fork, "rev-parse", "main"), base);
  assert.equal(f.git(f.fork, "branch", "--list", "automation/upstream-sync"), "");
  assert.equal(readFileSync(f.output, "utf8"), "");
});

const mergeScript = fileURLToPath(new URL("../scripts/merge-upstream.sh", import.meta.url));
function finalize(f, head) {
  return spawnSync("bash", [mergeScript], {
    cwd: f.work, encoding: "utf8",
    env: { ...process.env, BASE_BRANCH: "main", EXPECTED_BASE: f.base, EXPECTED_HEAD: head },
  });
}

test("finalization advances main to exactly the tested merge commit", (t) => {
  const f = fixture(t);
  f.commit(f.upstream, "upstream.txt", "upstream feature");
  assert.equal(f.run().status, 0);
  const tested = f.git(f.work, "rev-parse", "HEAD");
  const result = finalize(f, tested);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(f.git(f.fork, "rev-parse", "main"), tested);
});

test("finalization atomically rejects a concurrent default-branch update", (t) => {
  const f = fixture(t);
  f.commit(f.upstream, "upstream.txt", "upstream feature");
  assert.equal(f.run().status, 0);
  const tested = f.git(f.work, "rev-parse", "HEAD");
  f.git(f.work, "switch", "main");
  const concurrent = f.commit(f.work, "concurrent.txt", "concurrent update");
  f.git(f.work, "push", "origin", "main");
  const result = finalize(f, tested);
  assert.notEqual(result.status, 0);
  assert.equal(f.git(f.fork, "rev-parse", "main"), concurrent);
});
