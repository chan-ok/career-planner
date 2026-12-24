import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("npm installation skips dependency scripts and every install hook has a decision", () => {
  const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const { allowScripts } = JSON.parse(readFileSync("package.json", "utf8"));
  const npmrc = readFileSync(".npmrc", "utf8");
  assert.match(npmrc, /^ignore-scripts=true$/m);
  assert.match(npmrc, /^strict-allow-scripts=true$/m);
  for (const [path, entry] of Object.entries(packages)) {
    if (!entry.hasInstallScript) continue;
    const name = entry.name ?? path.split("node_modules/").at(-1);
    assert.equal(allowScripts[name], false, `Review the install script for ${name}@${entry.version}`);
  }
});
