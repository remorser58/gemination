import { expect } from "bun:test";

export function expectExclusiveListener(port: number) {
  const result = Bun.spawnSync(["powershell", "-NoProfile", "-Command", [
    "$ErrorActionPreference='Stop'",
    "$s = [Net.Sockets.Socket]::new('InterNetwork','Stream','Tcp')",
    "$s.SetSocketOption('Socket','ReuseAddress',$true)",
    "try { $s.Bind([Net.IPEndPoint]::new([Net.IPAddress]::Loopback," + port + ")); exit 1 } catch [System.Net.Sockets.SocketException] { if ($_.Exception.NativeErrorCode -notin 10013,10048) { throw } } finally { $s.Dispose() }",
  ].join("; ")], { timeout: 10_000, stdout: "pipe", stderr: "pipe" });
  expect(result.exitCode, result.stderr.toString()).toBe(0);
}
