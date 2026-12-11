import { AsyncLocalStorage } from "node:async_hooks";
import { createContext, Script } from "node:vm";
import { z } from "zod";
import type { Refusal } from "./cdp-tab.ts";
import { BrowserDriverError, failureFrom, pageFailure, type BrowserSession, type ReplOptions } from "./page-driver.ts";
import { ProviderError } from "./provider-release.ts";

// Exit status for a refused profile; the gateway answers 503 browser_profile_refused.
const profileRefusedExit = 78;
// The page program's own confirmation of Google's refusal, such as a
// challenge in the document that no tab address shows.
const programSorry = z.object({ googleSorry: z.literal(true) });

// Each refusal names its remedy when the gateway starts. A request reports one
// code, and no browser starts.
export function checkedProfile(claim: () => string): string {
  try {
    return claim();
  } catch (error) {
    if (error instanceof ProviderError) throw new BrowserDriverError("browser_profile_refused", profileRefusedExit);
    throw error;
  }
}

export interface PageTab {
  navigate(url: string): Promise<void>;
  snapshot(): Promise<unknown>;
  close(): Promise<void>;
}

// A browser that Gemination starts itself, with one dedicated profile. The
// shared program runs on the host, not in the web page. Only its explicit
// document functions cross the private channel to the browser. Page consoles,
// dialogs and target data cannot produce host protocol frames. Pending
// cancel/finish calls get separate output buffers, even when their promises
// overlap.
export abstract class HostedPageSession<Tab extends PageTab> implements BrowserSession {
  readonly dedicatedProfile = true;
  protected readonly refusal: Refusal = {};
  private readonly output = new AsyncLocalStorage<string[]>();
  private readonly realm = createContext({ URL, setTimeout, clearTimeout, Error,
    console: { log: (line: string) => this.output.getStore()?.push(line) },
    openTab: async (url: string) => {
      if (this.refusal.reason) throw pageFailure(this.refusal.reason);
      const tab = await this.createTab();
      await tab.navigate(url);
      return tab;
    },
    closeTab: (tab: Tab) => tab.close(), snapshot: (tab: Tab) => tab.snapshot(),
  });
  constructor(readonly email: string, readonly modeId?: string) {}
  abstract connect(options: ReplOptions): Promise<void>;
  // A new tab of the connected browser; refuses before connect.
  protected abstract createTab(): Promise<Tab>;
  protected abstract shutdown(): Promise<void>;
  // A refusal that a tab latched ends the session. Google's refusal outranks a
  // sign-in screen, as in the tabs: only google_sorry starts the shared
  // network cooldown.
  private throwIfRefused() {
    const { reason } = this.refusal;
    if (reason) throw pageFailure(programSorry.safeParse(this.realm.gemination).success ? "google_sorry" : reason);
  }
  async repl(code: string, { signal }: ReplOptions): Promise<string[]> {
    signal.throwIfAborted();
    const stop = Promise.withResolvers<never>();
    const abort = () => stop.reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    const lines: string[] = [];
    try {
      const script = new Script(`(async () => {\n${code}\n})()`, { filename: "gemination-page-session" });
      await Promise.race([this.output.run(lines, () => script.runInContext(this.realm)), stop.promise]);
      this.throwIfRefused();
      return lines;
    } catch (error) {
      this.throwIfRefused();
      signal.throwIfAborted();
      if (error instanceof BrowserDriverError) throw error;
      throw pageFailure(error instanceof Error ? error.message : undefined, failureFrom("repl", error));
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }
  async close() {
    try { await this.shutdown(); }
    finally { this.throwIfRefused(); }
  }
}
