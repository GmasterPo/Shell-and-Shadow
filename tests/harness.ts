/** Tiny dependency-free check harness used by the compiled test runner. */

export let passed = 0;
export let failed = 0;

export function check(name: string, cond: boolean, detail = ""): void {
  if (cond) {
    passed += 1;
  } else {
    failed += 1;
    console.log("FAIL:", name, detail);
  }
}

export function approx(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

export function section(name: string): void {
  console.log(`\n[${name}]`);
}

export function report(): void {
  console.log(`\nchecks: ${passed} passed, ${failed} failed`);
  if (failed > 0) throw new Error("checks failed");
}
