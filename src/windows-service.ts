import { dlopen } from "bun:ffi";
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync } from "node:fs";
import { join, resolve } from "node:path";
import { closeWindowsJob, spawnOwned } from "./windows-job.ts";

const kernel = process.platform === "win32" ? dlopen("kernel32.dll", {
  CreateEventW: { args: ["ptr", "i32", "i32", "ptr"], returns: "u64" },
  OpenEventW: { args: ["u32", "i32", "ptr"], returns: "u64" },
  SetEvent: { args: ["u64"], returns: "i32" },
  OpenProcess: { args: ["u32", "i32", "u32"], returns: "u64" },
  WaitForSingleObject: { args: ["u64", "u32"], returns: "u32" },
  WaitForMultipleObjects: { args: ["u32", "ptr", "i32", "u32"], returns: "u32" },
  CloseHandle: { args: ["u64"], returns: "i32" },
  GetLastError: { args: [], returns: "u32" },
}).symbols : undefined;

// Each per-user Startup file controls one supervisor in the interactive session.
// Never act on a PID read from disk: it can already belong to someone else.
function eventName(file: string, event: "ready" | "stop" | "done") {
  const id = createHash("sha256").update(resolve(file).toLowerCase()).digest("hex");
  return Buffer.from("Local\\Gemination-" + id + "-" + event + "\0", "utf16le");
}

const eventModifyState = 2;

export function controlWindowsService(file: string, operation: "status" | "start" | "stop") {
  if (!kernel) throw new Error("Startup control requires Windows");
  const stop = kernel.OpenEventW(eventModifyState, 0, eventName(file, "stop"));
  if (operation === "status" || (operation === "stop" && !stop)) {
    if (stop) kernel.CloseHandle(stop);
    return Boolean(stop);
  }
  const signal = kernel.CreateEventW(null, 1, 0, eventName(file, operation === "start" ? "ready" : "done"));
  try {
    if (!signal) throw new Error("Could not open the Startup service notification");
    if (operation === "start") {
      const root = process.env.SystemRoot ?? process.env.WINDIR;
      if (!root) throw new Error("Cannot locate Windows Script Host without SystemRoot");
      const started = Bun.spawnSync([join(root, "System32", "wscript.exe"), "//B", "//NoLogo", file], {
        stdin: "ignore", stdout: "ignore", stderr: "ignore", timeout: 5_000,
      });
      if (started.exitCode !== 0) throw new Error("Cannot start Gemination. Check that Windows Script Host and VBScript are enabled.");
    } else if (!kernel.SetEvent(stop)) throw new Error("Could not request service shutdown");
    if (kernel.WaitForSingleObject(signal, 6_000) !== 0) {
      throw new Error("Gemination did not acknowledge service " + operation + ". Check the Startup file and service logs.");
    }
    return true;
  } finally {
    if (signal) kernel.CloseHandle(signal);
    if (stop) kernel.CloseHandle(stop);
  }
}

function notify(file: string, type: "ready" | "done") {
  const event = kernel!.OpenEventW(eventModifyState, 0, eventName(file, type));
  if (event) {
    kernel!.SetEvent(event);
    kernel!.CloseHandle(event);
  }
}

async function supervise(file: string, logDir: string, command: string[]) {
  if (!kernel || process.env.GEMINATION_SERVICE_MODE !== "1" || !existsSync(file)) throw new Error("Invalid Windows service launch");
  const stop = kernel.CreateEventW(null, 1, 0, eventName(file, "stop"));
  if (!stop) throw new Error("Could not open the Windows service stop event");
  const alreadyExists = 183;
  if (kernel.GetLastError() === alreadyExists) {
    kernel.CloseHandle(stop);
    return;
  }
  const stdout = openSync(join(logDir, "service.out.log"), "a"), stderr = openSync(join(logDir, "service.err.log"), "a");
  try {
    for (;;) {
      const child = spawnOwned(command, { stdin: "ignore", stdout, stderr, windowsHide: true });
      const synchronize = 0x100000, infinite = 0xffffffff;
      const processHandle = kernel.OpenProcess(synchronize, 0, child.pid);
      if (!processHandle) {
        closeWindowsJob(child);
        throw new Error("Cannot monitor the service process");
      }
      notify(file, "ready");
      const result = kernel.WaitForMultipleObjects(2, new BigUint64Array([stop, processHandle]), 0, infinite);
      kernel.CloseHandle(processHandle);
      if (result !== 1) closeWindowsJob(child);
      const code = await child.exited;
      // Like systemd Restart=on-failure, leave a deliberate exit alone.
      if (result !== 1 || code === 0 || kernel.WaitForSingleObject(stop, 3_000) !== 0x102) return;
    }
  } finally {
    closeSync(stdout);
    closeSync(stderr);
    kernel.CloseHandle(stop);
    notify(file, "done");
  }
}

if (import.meta.main) {
  const [file, logDir, ...command] = process.argv.slice(2);
  await supervise(file, logDir, command);
}
