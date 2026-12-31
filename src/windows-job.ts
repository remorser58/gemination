import { dlopen } from "bun:ffi";

// The launcher joins the job before starting the requested program. Assigning a
// PID after spawn leaves time for a short-lived command to detach a descendant.
const kernel = process.platform === "win32" ? dlopen("kernel32.dll", {
  CreateJobObjectW: { args: ["ptr", "ptr"], returns: "u64" },
  OpenJobObjectW: { args: ["u32", "i32", "ptr"], returns: "u64" },
  SetInformationJobObject: { args: ["u64", "u32", "ptr", "u32"], returns: "i32" },
  GetCurrentProcess: { args: [], returns: "u64" },
  AssignProcessToJobObject: { args: ["u64", "u64"], returns: "i32" },
  CloseHandle: { args: ["u64"], returns: "i32" },
}).symbols : undefined;

const jobs = new WeakMap<object, bigint>();
const launcher = [process.execPath, "--no-env-file", import.meta.path];
const jobPrefix = "Local\\Gemination-";

// CreateProcessW counts UTF-16 units including separators and the trailing NUL.
// The launcher paths and Base64 command have no embedded quotes. Allow a pair
// around each argument, including the job name ending in a UUID.
export function fitsEncodedWindowsJob(command: readonly string[]): boolean {
  const jobNameLength = jobPrefix.length + 36;
  return [...launcher, ...command].reduce((size, arg) => size + arg.length + 3, jobNameLength + 3) <= 32_767;
}

export function closeWindowsJob(child: object) {
  const job = jobs.get(child);
  if (!job) return false;
  jobs.delete(child);
  kernel!.CloseHandle(job);
  return true;
}

export function spawnOwned<
  const In extends Bun.SpawnOptions.Writable = "ignore",
  const Out extends Bun.SpawnOptions.Readable = "pipe",
  const Err extends Bun.SpawnOptions.Readable = "inherit",
>(command: string[], options: Bun.SpawnOptions.SpawnOptions<In, Out, Err>) {
  if (!kernel) return Bun.spawn(command, options);
  const name = jobPrefix + crypto.randomUUID();
  const job = kernel.CreateJobObjectW(null, Buffer.from(name + "\0", "utf16le"));
  if (!job) throw new Error("Windows could not create an isolated process job");
  try {
    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION on 64-bit Windows, LimitFlags at offset 16.
    const limits = new Uint32Array(144 / 4);
    const extendedLimitInformation = 9, killOnJobClose = 0x2000;
    limits[4] = killOnJobClose;
    if (!kernel.SetInformationJobObject(job, extendedLimitInformation, limits, limits.byteLength)) {
      throw new Error("Windows could not enforce process tree cleanup");
    }
    const child = Bun.spawn([...launcher, name, ...command], options);
    jobs.set(child, job);
    const release = () => closeWindowsJob(child);
    void child.exited.then(release, release);
    return child;
  } catch (error) {
    kernel.CloseHandle(job);
    throw error;
  }
}

if (import.meta.main && kernel) {
  const [name, ...command] = process.argv.slice(2);
  const assignProcess = 1;
  const job = kernel.OpenJobObjectW(assignProcess, 0, Buffer.from(name + "\0", "utf16le"));
  if (!job || !kernel.AssignProcessToJobObject(job, kernel.GetCurrentProcess())) {
    throw new Error("Cannot run without a Windows job owned by the parent process");
  }
  // Only the owner should hold a handle, including when the owner crashes.
  kernel.CloseHandle(job);
  const child = Bun.spawn(command, { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  process.exitCode = await child.exited;
}
