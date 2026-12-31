import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { atomicWriteFile, defaultConfig } from "../src/config.ts";
import { startGeminationHttpServer } from "../src/http-server.ts";
import { OAuthServer } from "../src/oauth.ts";
import { ProcessManager } from "../src/process-manager.ts";
import { parseProviderPool, prepareProviderPool } from "../src/provider-pool.ts";
import { writeAgyRelayPluginBundle } from "../src/provider-relay.ts";
import { AuditLogger } from "../src/security.ts";
import { getBackgroundServiceStatus, installBackgroundService, uninstallBackgroundService } from "../src/service.ts";
import { makeMockCli, removeMockCliDir } from "./helpers/mock-cli.ts";
import { dlopen } from "bun:ffi";
import { startKeepAwake } from "../src/power.ts";
import { resolveMemoryWriter } from "../src/memory-capture.ts";
import { expectExclusiveListener } from "./helpers/windows-socket.ts";
import { expectProcessStopped } from "./helpers/windows-process.ts";

if (process.platform === "win32") describe("native Windows", () => {
  let root: string;
  const repo = join(import.meta.dir, "..");
  const cmd = process.env.ComSpec!;
  beforeEach(() => { root = realpathSync.native(mkdtempSync(join(tmpdir(), "gemination 작업 !folder!-"))); });
  afterEach(() => removeMockCliDir(root));

  function run(argv: string[], env: Record<string, string> = {}, cwd = root, input?: string) {
    const result = Bun.spawnSync(argv, {
      cwd, env: { ...process.env, ...env }, timeout: 15_000,
      stdin: input ? Buffer.from(input) : "ignore", stdout: "pipe", stderr: "pipe",
    });
    if (result.exitCode !== 0) throw new Error(`Exit ${result.exitCode}: ${result.stderr} ${result.stdout}`);
    return result.stdout.toString().trim();
  }

  test.each(["cmd", "powershell", "pwsh"])("installed aliases run in %s and uninstall together", shell => {
    const bin = join(root, "bin");
    const cli = [process.execPath, "run", join(repo, "src", "cli.ts"), "install-cli", "--bin-dir", bin, "--json"];
    const installed = JSON.parse(run(cli));
    const path = [bin, process.env.PATH].join(delimiter);
    for (const name of ["gemi", "gemination"]) {
      const args = shell === "cmd" ? [cmd, "/d", "/c"] : [shell, "-NoProfile", "-NonInteractive", "-Command"];
      const output = run([...args, name + " ask --help"], { PATH: path });
      expect(output).toContain("--json");
    }
    expect(JSON.parse(run([...cli, "--uninstall"])).files).toEqual(installed.files);
    for (const path of installed.files) expect(existsSync(path)).toBe(false);
  });

  test.each(["Start-Gemination.bat", "Start-Gemination-UI.bat"])("%s preserves the checkout and argument", file => {
    mkdirSync(join(root, "node_modules"));
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, file), readFileSync(join(repo, file)));
    writeFileSync(join(root, "src", "cli.ts"), 'console.log(JSON.stringify(process.argv.slice(2)))');
    writeFileSync(join(root, "invoke.cmd"), '@' + file + ' "%ARG%"\r\n');
    const output = run([cmd, "/d", "/c", "invoke.cmd"], { ARG: root, folder: "changed" });
    expect(JSON.parse(output)).toEqual([file.includes("-UI") ? "gui" : "up", root]);
  });

  test.each([false, true])("Aside discovery without PATH in the pool and image tools, custom=%s", async custom => {
    const install = custom ? join(root, "user cli") : join(root, "Aside", "CLI");
    mkdirSync(install, { recursive: true });
    const binary = join(install, "aside.exe");
    writeFileSync(binary, "");
    const env = { LOCALAPPDATA: root, PATH: root, ASIDE_CLI_INSTALL_DIR: custom ? install : "" };
    const pool = await parseProviderPool(JSON.stringify({ version: 1, id: "work", accounts: [
      { id: "a", email: "a@example.test", asideProfile: "one" },
    ] }));
    expect(prepareProviderPool(pool, root, {}, env).members[0]?.binding.GEMINATION_ASIDE_BIN).toBe(binary);
    const script = 'import { findAsideBinary } from "./src/chat-image-aside.ts"; console.log(findAsideBinary())';
    expect(run([process.execPath, "-e", script], { ...env, GEMINATION_ASIDE_BIN: "" }, repo)).toBe(binary);
  });

  test("relay hook runs from its manifest with cmd and no POSIX shell", () => {
    writeAgyRelayPluginBundle(root, { projectRoot: repo, configDir: root, port: defaultConfig().port, bunPath: process.execPath });
    const manifest = JSON.parse(readFileSync(join(root, "hooks.json"), "utf8"));
    const { command } = manifest["gemination-relay-invocation"].PreInvocation[0];
    const result = run([cmd, "/d", "/c", command], { PLUGIN_ROOT: root }, root, JSON.stringify({ lastUserInput: "/gemini-web hello" }));
    expect(JSON.parse(result).injectSteps[0].systemMessage).toBeDefined();
  });

  test("a private config does not inherit a shared parent's read access", () => {
    run(["icacls", root, "/grant", "*S-1-1-0:(OI)(CI)(RX)"]);
    const file = join(root, "config", "state.json");
    atomicWriteFile(file, "{}");
    for (const path of [join(root, "config"), file]) {
      const sids = run(["powershell", "-NoProfile", "-Command",
        "$ErrorActionPreference='Stop'; $acl = if ([IO.Directory]::Exists($env:TARGET)) { [IO.Directory]::GetAccessControl($env:TARGET) } else { [IO.File]::GetAccessControl($env:TARGET) }; $acl.GetAccessRules($true,$true,[System.Security.Principal.SecurityIdentifier]) | ForEach-Object { $_.IdentityReference.Value }"], { TARGET: path });
      expect(sids).not.toBe("");
      expect(sids.split(/\r?\n/)).not.toContain("S-1-1-0");
    }
  });

  test("an atomic private write refuses a junction", () => {
    const outside = join(root, "outside");
    mkdirSync(outside);
    const link = join(root, "alias");
    symlinkSync(outside, link, "junction");
    expect(() => atomicWriteFile(join(link, "state.json"), "{}")).toThrow();
    expect(existsSync(join(outside, "state.json"))).toBe(false);
    expect(() => atomicWriteFile(join(link, "new", "state.json"), "{}")).toThrow();
    expect(existsSync(join(outside, "new"))).toBe(false);
  });

  test("long Unicode state paths survive a second atomic write", () => {
    const file = join(root, "설정".repeat(50), "사용자".repeat(40), "state.json");
    atomicWriteFile(file, "first");
    atomicWriteFile(file, "second");
    expect(readFileSync(file, "utf8")).toBe("second");
  });

  test("a forcibly closed owner leaves no background shell running", async () => {
    const marker = join(root, "leader.json");
    const ready = Promise.withResolvers<void>();
    const watcher = watch(root, () => { if (existsSync(marker)) ready.resolve(); });
    const deadline = setTimeout(() => ready.reject(new Error("Managed command failed to start")), 8_000);
    const program = [
      'import { ProcessManager } from "./src/process-manager.ts";',
      'new ProcessManager().start("bun worker.ts", process.env.TARGET);',
      'setTimeout(() => process.exit(1), 20000);',
    ].join("\n");
    writeFileSync(join(root, "worker.ts"), [
      'import { writeFileSync, renameSync } from "node:fs";',
      'writeFileSync("pid", String(process.pid)); renameSync("pid", "leader.json");',
      'setTimeout(() => process.exit(0), 30000);',
    ].join("\n"));
    const host = Bun.spawn([process.execPath, "-e", program], { cwd: repo, env: { ...process.env, TARGET: root } });
    try {
      await ready.promise;
    } finally {
      watcher.close();
      clearTimeout(deadline);
      host.kill();
      await host.exited;
    }
    expectProcessStopped(Number(readFileSync(marker, "utf8")));
  });

  test("rotation builds into a target relative to the caller", () => {
    const target = "output directory";
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, "crates", "rotation-core"), { recursive: true });
    writeFileSync(join(root, "src", "rotation-client.ts"), readFileSync(join(repo, "src", "rotation-client.ts")));
    makeMockCli(root, "cargo", [
      'import { mkdirSync, writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      'const dest = join(process.env.CARGO_TARGET_DIR, "release");',
      'mkdirSync(dest, { recursive: true });',
      'writeFileSync(join(dest, "rotation-core.exe"), "fixture");',
    ].join("\n"));
    const script = 'import { buildRotationCore } from "./src/rotation-client.ts"; console.log(buildRotationCore())';
    const installed = run([process.execPath, "-e", script], { CARGO_TARGET_DIR: target, PATH: root });
    expect(readFileSync(installed, "utf8")).toBe("fixture");
    expect(existsSync(join(root, target, "release", "rotation-core.exe"))).toBe(true);
  });

  test("sleep inhibition applies to the serving thread and releases cleanly", () => {
    const kernel = dlopen("kernel32.dll", { SetThreadExecutionState: { args: ["u32"], returns: "u32" } });
    const continuous = 0x80000000, required = 1;
    const check = kernel.symbols.SetThreadExecutionState;
    const before = check(continuous);
    const awake = startKeepAwake(true);
    try {
      expect(awake.active).toBe(true);
      expect(check(continuous | required) & required).toBe(required);
      awake.stop();
      expect(check(continuous) & required).toBe(0);
    } finally {
      awake.stop();
      check(before);
      kernel.close();
    }
  });

  test("memory writer discovery agrees with the native user profile", () => {
    const home = join(root, "profile");
    const dir = join(home, ".local", "bin");
    mkdirSync(dir, { recursive: true });
    const binary = join(dir, "omation-memory.exe");
    writeFileSync(binary, "");
    expect(resolveMemoryWriter({ HOME: root, USERPROFILE: home }).path).toBe(binary);
    expect(resolveMemoryWriter({ HOME: home, USERPROFILE: home, OMATION_MEMORY_WRITER: "off" })).toEqual({});
  });

  test.each(["powershell", "pwsh"])("%s shell returns UTF-8 for quoted paths", binary => {
    const script = [
      'import { resolveShellCommand } from "./src/platform.ts";',
      'const cmd = resolveShellCommand(\'Write-Output ("한글 " + $env:TARGET)\');',
      'const result = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "inherit" });',
      'console.log(JSON.stringify([cmd[0], result.exitCode, result.stdout.toString().trim()]));',
    ].join("\n");
    const path = Bun.which(binary)!;
    const output = run([process.execPath, "-e", script], { PATH: dirname(path), TARGET: root }, repo);
    expect(JSON.parse(output)).toEqual([path, 0, "한글 " + root]);
  });

  test("managed shells preserve Unicode output and terminate descendants after the leader exits", async () => {
    const manager = new ProcessManager();
    // The timer bounds an orphan's lifetime if the process-tree assertion fails.
    writeFileSync(join(root, "hold.ts"), 'setTimeout(() => process.exit(0), 20_000)');
    const command = [
      "$p = Start-Process -FilePath (Get-Command bun).Source -ArgumentList 'hold.ts' -NoNewWindow -PassThru",
      "Write-Output ('테스트 ' + $p.Id)",
    ].join("; ");
    const started = manager.start(command, root);
    try {
      const result = await manager.wait(started.id, { timeoutMs: 10_000 });
      expect(result.info.exitCode).toBe(0);
      expect(result.stdoutChunk.trim()).toMatch(/^테스트 \d+$/);
      const id = Number(result.stdoutChunk.trim().split(" ")[1]);
      expectProcessStopped(id);
    } finally { manager.stopAll(); }
  });

  test("MCP and Studio listeners exclude a second socket requesting address reuse", async () => {
    const config = { ...defaultConfig(), port: 0, roots: [root] };
    const server = startGeminationHttpServer({ config, configDir: root, oauth: new OAuthServer(root, config),
      audit: new AuditLogger(root), processManager: new ProcessManager() });
    try {
      for (const url of [server.studioBaseUrl, server.localBaseUrl]) {
        expectExclusiveListener(Number(new URL(url).port));
      }
    } finally { await server.stop(); }
  });

  test("Startup honors no-load, recovers a crash, and stops the owned service on uninstall", async () => {
    const opts = { configDir: join(root, "config"), serviceDir: join(root, "Startup"), projectRoot: root,
      port: defaultConfig().port, tunnelMode: "none" as const };
    mkdirSync(join(root, "src"));
    const ready = join(root, "ready");
    writeFileSync(join(root, "src", "cli.ts"), [
      'import { existsSync, writeFileSync } from "node:fs";',
      'if (!existsSync("crashed")) { writeFileSync("crashed", ""); process.exit(1); }',
      'writeFileSync("ready", JSON.stringify({ pid: process.pid, argv: process.argv.slice(2) }));',
      'setTimeout(() => process.exit(0), 30_000);',
    ].join("\n"));
    const passive = installBackgroundService({ ...opts, skipServiceControl: true });
    expect(passive.loaded).toBe(false);
    const launched = Promise.withResolvers<void>();
    const watcher = watch(root, () => { if (existsSync(ready)) launched.resolve(); });
    // A deadline bounds the external process. Only the file notification signals success.
    const timeout = setTimeout(() => launched.reject(new Error("No restart after startup crash")), 15_000);
    try {
      const installed = installBackgroundService(opts);
      expect(installed.loaded).toBe(true);
      await launched.promise;
      const child = JSON.parse(readFileSync(ready, "utf8"));
      expect(child.argv).toContain(opts.configDir);
      expect(getBackgroundServiceStatus(opts)).toMatchObject({ installed: true, checked: true, loaded: true });
      expect(uninstallBackgroundService(opts).removed).toBe(true);
      expect(getBackgroundServiceStatus(opts).loaded).toBe(false);
      expectProcessStopped(child.pid);
    } finally {
      clearTimeout(timeout);
      watcher.close();
      uninstallBackgroundService(opts);
    }
  });
});
