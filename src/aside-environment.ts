import { isAbsolute, join } from "node:path";
import { z } from "zod";

export const asideBinding = z.object({
  GEMINATION_ASIDE_BIN: z.string().refine(isAbsolute),
  GEMINATION_ASIDE_PROFILE: z.string().min(1).max(128).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/),
  GEMINATION_GOOGLE_ACCOUNT: z.email().transform((email) => email.toLowerCase()),
  GEMINATION_ASIDE_MODE_ID: z.string().regex(/^[a-f0-9]{16}$/).optional(),
});

export function resolveAsideExecutable(
  override: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const options = { PATH: env.PATH ?? env.Path };
  if (override !== undefined) return Bun.which(override, options);
  const found = Bun.which("aside", options);
  if (found || process.platform !== "win32") return found;
  const dir = env.ASIDE_CLI_INSTALL_DIR?.trim() || (env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Aside", "CLI"));
  return dir && isAbsolute(dir) ? Bun.which(join(dir, "aside.exe")) : null;
}

const browserOsEnv = [
  "PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS",
  "USERPROFILE", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "APPDATA", "LOCALAPPDATA",
  "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "XDG_CONFIG_HOME", "XDG_DATA_HOME",
  "XDG_CACHE_HOME", "XDG_STATE_HOME", "XDG_RUNTIME_DIR", "DISPLAY", "WAYLAND_DISPLAY",
  "XAUTHORITY", "DBUS_SESSION_BUS_ADDRESS",
] as const;

export function selectEnvironment(names: readonly string[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of names) {
    const value = process.env[name];
    if (value) env[name] = value;
  }
  return env;
}

export function browserEnvironment(): Record<string, string> {
  return selectEnvironment(browserOsEnv);
}
