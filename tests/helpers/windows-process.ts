import { expect } from "bun:test";

export function expectProcessStopped(pid: number) {
  expect(pid).toBeGreaterThan(0);
  const check = Bun.spawnSync(["powershell", "-NoProfile", "-Command", [
    "$ErrorActionPreference = 'Stop'",
    "try { $p = [Diagnostics.Process]::GetProcessById(" + pid + ") } catch [ArgumentException] { exit 0 }",
    "if (!$p.WaitForExit(2000)) { exit 1 }",
  ].join("; ")], { timeout: 10_000, stdout: "pipe", stderr: "pipe" });
  expect(check.exitCode, check.stderr.toString()).toBe(0);
}
