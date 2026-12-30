import { dlopen, FFIType } from "bun:ffi";
import { existsSync, readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { closeWindowsJob, fitsEncodedWindowsJob } from "./windows-job.ts";

// macOS SDK <sys/resource.h>
const IOPOL_TYPE_VFS_MATERIALIZE_DATALESS_FILES = 3;
const IOPOL_SCOPE_PROCESS = 0;
const IOPOL_MATERIALIZE_DATALESS_FILES_ON = 2;

export function allowDatalessMaterialization(
  platform: SupportedPlatform = process.platform,
): boolean {
  if (platform !== "darwin") return false;
  try {
    const libc = dlopen("/usr/lib/libSystem.B.dylib", {
      setiopolicy_np: {
        args: [FFIType.i32, FFIType.i32, FFIType.i32],
        returns: FFIType.i32,
      },
    });
    return (
      libc.symbols.setiopolicy_np(
        IOPOL_TYPE_VFS_MATERIALIZE_DATALESS_FILES,
        IOPOL_SCOPE_PROCESS,
        IOPOL_MATERIALIZE_DATALESS_FILES_ON,
      ) === 0
    );
  } catch {
    return false;
  }
}

export type SupportedPlatform = "darwin" | "win32" | "linux" | string;

// cmd reads a batch file in the active console encoding, including literal install paths.
export function windowsBunScript(bun: string, entry: string, marker?: string): string {
  const quote = (path: string) => '"' + path.replaceAll("%", "%%") + '"';
  return [
    "@echo off",
    "setlocal DisableDelayedExpansion",
    'set "INITIAL_CP="',
    ...(marker ? ["rem " + marker] : []),
    ...(/[^\x00-\x7f]/.test(bun + entry) ? [
      'for /f "tokens=2 delims=:" %%p in (\'chcp\') do set "INITIAL_CP=%%p"',
      'for /f %%p in (\'powershell.exe -NoProfile -Command "[Text.Encoding]::UTF8.CodePage"\') do chcp %%p >nul',
    ] : []),
    quote(bun) + " run " + (isAbsolute(entry) ? quote(entry) : '"%~dp0' + entry + '"') + " %*",
    'set "RESULT=%ERRORLEVEL%"',
    "if defined INITIAL_CP chcp %INITIAL_CP% >nul",
    "exit /b %RESULT%",
    "",
  ].join("\r\n");
}

export interface PlatformUiMeta {
  platform: SupportedPlatform;
  folderPickerLabel: string;
  keepAwakeLabel: string;
  serviceTitle: string;
  tailscaleInstallHint: string;
  cloudflaredInstallHint: string;
}

export function windowsProgramDirs(env: NodeJS.ProcessEnv): string[] {
  return [...new Set([env.ProgramFiles ?? env.PROGRAMFILES, env["ProgramFiles(x86)"] ?? env["PROGRAMFILES(X86)"], env.ProgramW6432 ?? env.PROGRAMW6432]
    .filter((dir): dir is string => Boolean(dir && isAbsolute(dir))))];
}

// Browser ownership checks must run the system copy even with a restricted PATH.
export function systemPowerShell(): string | null {
  const root = process.env.SystemRoot ?? process.env.WINDIR;
  if (!root || !isAbsolute(root)) return null;
  const base = join(root, "System32", "WindowsPowerShell");
  if (!existsSync(base)) return null;
  for (const dir of readdirSync(base, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const binary = join(base, dir.name, "powershell.exe");
    if (existsSync(binary)) return binary;
  }
  return null;
}

export function getWindowsPowerShellBinary(): string | null {
  return Bun.which("powershell") ?? Bun.which("pwsh") ?? systemPowerShell();
}

export function resolveShellCommand(
  command: string,
  platform: SupportedPlatform = process.platform,
  childEnv?: NodeJS.ProcessEnv,
): string[] {
  if (platform === "win32") {
    const shell = Bun.which("pwsh") ?? getWindowsPowerShellBinary();
    if (shell) {
      // Windows PowerShell otherwise uses the console code page for redirected output.
      const encoding = "[Console]::OutputEncoding = $OutputEncoding = [Text.UTF8Encoding]::new($false)";
      const args = [shell, "-NoProfile", "-NonInteractive", "-OutputFormat", "Text"];
      const encoded = (body: string) => [...args, "-EncodedCommand", Buffer.from(encoding + "\n" + body, "utf16le").toString("base64")];
      const argv = encoded(command);
      if (fitsEncodedWindowsJob(argv)) return argv;
      if (!childEnv) return [...args, "-Command", encoding + ";", command];

      // Both the Bun job launcher and PowerShell need a short command line.
      // Use the per-spawn environment, leaving stdin available to the command.
      const key = "GEMINATION_SCRIPT_" + crypto.randomUUID().replaceAll("-", "");
      childEnv[key] = command;
      return encoded(`$${key} = [ScriptBlock]::Create($env:${key})\n$env:${key} = $null\n. $${key}`);
    }
    const comspec = process.env.ComSpec?.trim() || "cmd.exe";
    return [comspec, "/d", "/s", "/c", command];
  }

  // Non-login shells on purpose: `-l` sources the user's profile chain
  // (`/etc/zprofile` -> `~/.zprofile`), and a profile entry that shells out
  // (a `brew shellenv`, a version-manager hook) blocks forever when the
  // command's cwd is a FileProvider/iCloud-managed tree. Because
  // run_command/start_process inherit `buildSanitizedChildEnv()`, PATH is
  // already forwarded from the server, so nothing is gained by re-sourcing
  // the profile per invocation.
  const candidates = [process.env.SHELL?.trim(), "/bin/zsh", "/bin/bash", "/bin/sh"];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) {
      return [candidate, "-c", command];
    }
  }
  return ["/bin/sh", "-c", command];
}

export function getGitNullHooksPath(platform: SupportedPlatform = process.platform): string {
  return platform === "win32" ? "NUL" : "/dev/null";
}

export function getTunnelInstallHint(
  kind: "tailscale" | "cloudflared",
  platform: SupportedPlatform = process.platform,
): string {
  if (kind === "tailscale") {
    switch (platform) {
      case "darwin":
        return "brew install --cask tailscale";
      case "win32":
        return "winget install Tailscale.Tailscale";
      default:
        return "curl -fsSL https://tailscale.com/install.sh | sh";
    }
  }

  switch (platform) {
    case "darwin":
      return "brew install cloudflared";
    case "win32":
      return "winget install Cloudflare.cloudflared";
    default:
      return "cloudflared 패키지 설치 (developers.cloudflare.com)";
  }
}

export function tryCopyToClipboard(
  text: string,
  platform: SupportedPlatform = process.platform,
): boolean {
  const input = Buffer.from(text, "utf8");
  const trySpawn = (cmd: string[]): boolean => {
    try {
      const res = Bun.spawnSync(cmd, { stdin: input, stdout: "ignore", stderr: "ignore" });
      return res.exitCode === 0;
    } catch {
      return false;
    }
  };

  if (platform === "darwin") {
    return trySpawn(["pbcopy"]);
  }

  if (platform === "win32") {
    const clipBin = Bun.which("clip") ?? "clip";
    return trySpawn([clipBin]);
  }

  if (Bun.which("wl-copy") && trySpawn(["wl-copy"])) return true;
  if (Bun.which("xclip") && trySpawn(["xclip", "-selection", "clipboard"])) return true;
  if (Bun.which("xsel") && trySpawn(["xsel", "--clipboard", "--input"])) return true;
  return false;
}

export function killProcessGracefully(
  proc: { pid?: number; kill: (sig?: number | NodeJS.Signals) => void },
  force = false,
  platform: SupportedPlatform = process.platform,
  options?: { processGroup?: boolean },
): void {
  if (platform === "win32") {
    if (closeWindowsJob(proc)) return;
    if (typeof proc.pid === "number" && proc.pid > 0) {
      try {
        Bun.spawnSync(["taskkill", "/PID", String(proc.pid), "/T", "/F"], {
          stdout: "ignore",
          stderr: "ignore",
        });
      } catch {
        // Ignore taskkill error and fall back to proc.kill().
      }
    }
    try {
      proc.kill();
    } catch {
      // Ignore already exited.
    }
    return;
  }

  const signal: NodeJS.Signals = force ? "SIGKILL" : "SIGTERM";
  if (options?.processGroup && typeof proc.pid === "number" && proc.pid > 0) {
    try {
      process.kill(-proc.pid, signal);
      return;
    } catch {
      // Fall back to direct process signal if group leader already exited or EPERM.
    }
  }

  try {
    proc.kill(signal);
  } catch {
    // Ignore already exited.
  }
}

export function getPlatformUiMeta(
  platform: SupportedPlatform = process.platform,
): PlatformUiMeta {
  const folderPickerLabel =
    platform === "darwin"
      ? "Finder에서 폴더 선택"
      : platform === "win32"
        ? "Windows 탐색기에서 폴더 선택"
        : "폴더 선택 창 열기";

  const keepAwakeLabel =
    platform === "darwin"
      ? "유휴 잠자기 방지 (caffeinate)"
      : platform === "win32"
        ? "유휴 잠자기 방지 (Windows)"
        : "유휴 잠자기 방지 (systemd-inhibit)";

  const serviceTitle =
    platform === "darwin"
      ? "macOS 백그라운드 상시 실행 (LaunchAgent)"
      : platform === "win32"
        ? "Windows 로그인 시 백그라운드 자동 시작 (Startup)"
        : "Linux 백그라운드 상시 실행 (systemd --user)";

  return {
    platform,
    folderPickerLabel,
    keepAwakeLabel,
    serviceTitle,
    tailscaleInstallHint: getTunnelInstallHint("tailscale", platform),
    cloudflaredInstallHint: getTunnelInstallHint("cloudflared", platform),
  };
}
