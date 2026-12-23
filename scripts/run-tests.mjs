// Compile the TypeScript checks with the project's tsc and run them in Node.
// No extra test framework or dependency is needed.
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const out = join(root, ".test-build");
rmSync(out, { recursive: true, force: true });

const npx = process.platform === "win32" ? "npx.cmd" : "npx";
const tscArgs = [
  "tsc",
  "tests/run.ts",
  "--ignoreConfig",
  "--outDir",
  ".test-build",
  "--module",
  "commonjs",
  "--target",
  "es2020",
  "--skipLibCheck",
  "--strict",
];

try {
  execFileSync(npx, tscArgs, { stdio: "inherit", cwd: root });
  execFileSync(process.execPath, [".test-build/tests/run.js"], {
    stdio: "inherit",
    cwd: root,
  });
} finally {
  rmSync(out, { recursive: true, force: true });
}
