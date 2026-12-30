import { dlopen } from "bun:ffi";
import { killProcessGracefully } from "./platform.ts";

// SetThreadExecutionState is a thread property shared by every controller on the Bun thread.
let windowsInhibitors = 0;
let restoreWindowsPower: (() => void) | undefined;

export type KeepAwakeBackend = "caffeinate" | "windows-power" | "systemd-inhibit" | "none";

export interface KeepAwakeHandle {
  active: boolean;
  backend: KeepAwakeBackend;
  stop: () => void;
}

export interface KeepAwakeController {
  isActive: () => boolean;
  getBackend: () => KeepAwakeBackend;
  setEnabled: (enabled: boolean) => boolean;
  stop: () => void;
}

/**
 * Prevents idle system sleep while Gemination is serving MCP requests:
 * - macOS: `caffeinate -i -w <pid>`
 * - Windows: thread-scoped `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)`
 * - Linux: `systemd-inhibit` idle inhibitor
 */
export function startKeepAwake(
  enabled: boolean,
  platform: string = process.platform,
): KeepAwakeHandle {
  if (
    !enabled
    || process.env.GEMINATION_NO_CAFFEINATE === "1"
    || process.env.GEMINATION_NO_KEEP_AWAKE === "1"
  ) {
    return { active: false, backend: "none", stop: () => {} };
  }

  if (platform === "darwin") {
    const caffeinateBin = Bun.which("caffeinate");
    if (!caffeinateBin) {
      return { active: false, backend: "none", stop: () => {} };
    }
    try {
      const proc = Bun.spawn([caffeinateBin, "-i", "-w", String(process.pid)], {
        stdin: "ignore",
        stdout: "ignore",
        stderr: "ignore",
      });
      let stopped = false;
      return {
        active: true,
        backend: "caffeinate",
        stop: () => {
          if (stopped) return;
          stopped = true;
          killProcessGracefully(proc, false, platform);
        },
      };
    } catch {
      return { active: false, backend: "none", stop: () => {} };
    }
  }

  if (platform === "win32") {
    const continuous = 0x80000000, systemRequired = 1;
    if (!windowsInhibitors) {
      const kernel = dlopen("kernel32.dll", { SetThreadExecutionState: { args: ["u32"], returns: "u32" } });
      const previous = kernel.symbols.SetThreadExecutionState(continuous | systemRequired);
      if (!previous) {
        kernel.close();
        return { active: false, backend: "none", stop: () => {} };
      }
      restoreWindowsPower = () => {
        kernel.symbols.SetThreadExecutionState(continuous | previous);
        kernel.close();
      };
    }
    windowsInhibitors++;
    let stopped = false;
    return {
      active: true,
      backend: "windows-power",
      stop: () => {
        if (stopped) return;
        stopped = true;
        if (--windowsInhibitors === 0) {
          restoreWindowsPower!();
          restoreWindowsPower = undefined;
        }
      },
    };
  }

  const inhibitBin = Bun.which("systemd-inhibit");
  if (!inhibitBin) {
    return { active: false, backend: "none", stop: () => {} };
  }
  try {
    const proc = Bun.spawn(
      [
        inhibitBin,
        "--what=idle",
        "--who=Gemination",
        "--why=Serving MCP requests",
        "--mode=block",
        "cat",
      ],
      {
        stdin: "pipe",
        stdout: "ignore",
        stderr: "ignore",
      },
    );
    let stopped = false;
    return {
      active: true,
      backend: "systemd-inhibit",
      stop: () => {
        if (stopped) return;
        stopped = true;
        try {
          proc.stdin?.end();
        } catch {
          // Ignore.
        }
        killProcessGracefully(proc, false, platform);
      },
    };
  } catch {
    return { active: false, backend: "none", stop: () => {} };
  }
}

export function createKeepAwakeController(
  initialEnabled: boolean,
  platform: string = process.platform,
): KeepAwakeController {
  let handle = startKeepAwake(initialEnabled, platform);

  return {
    isActive: () => handle.active,
    getBackend: () => handle.backend,
    setEnabled: (enabled: boolean) => {
      if (enabled && handle.active) return true;
      if (!enabled && !handle.active) return false;
      handle.stop();
      handle = startKeepAwake(enabled, platform);
      return handle.active;
    },
    stop: () => {
      handle.stop();
      handle = { active: false, backend: "none", stop: () => {} };
    },
  };
}
