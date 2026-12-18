// Refuse an accidental signing-key change before publishing a release.
import { readFileSync } from "node:fs";
import { verifyCrx } from "../src/lib/crx.js";
const [path, expected] = process.argv.slice(2);
if (!path || !/^[a-p]{32}$/.test(expected || "")) throw new Error("usage: check-release-id.js <crx> <expected extension ID>");
const actual = await verifyCrx(new Uint8Array(readFileSync(path)));
if (actual !== expected) throw new Error(`release identity changed: expected ${expected}, got ${actual}`);
console.log(`Verified release extension ID ${actual}`);
