import { CdpPipe, type ChromiumLaunch } from "./cdp-pipe.ts";
import { ChromiumTab } from "./cdp-tab.ts";
import { chromiumBinding, dedicatedDirectory } from "./chromium-settings.ts";
import { driverMain, pageFailure, type ReplOptions } from "./page-driver.ts";
import { checkedProfile, HostedPageSession } from "./page-session.ts";
import { browserProxyFromEnv } from "./browser-proxy.ts";

// The profile a session checks and opens. ego lite opens only a profile that
// 'provider login' prepared.
export type ChromiumProfile = ChromiumLaunch & { readonly requireOwned: boolean };

export class ChromiumSession extends HostedPageSession<ChromiumTab> {
  private pipe?: CdpPipe;
  constructor(private readonly profile: ChromiumProfile, email: string, modeId?: string) {
    super(email, modeId);
  }
  // The check runs within the driver's deadline: on Windows it reads every
  // entry of the profile.
  async connect({ signal }: ReplOptions) {
    const { profileDir, executable, requireOwned } = this.profile;
    this.pipe = await CdpPipe.launch({ ...this.profile, profileDir: checkedProfile(() => dedicatedDirectory(profileDir, executable, { requireOwned })) }, signal);
  }
  protected createTab() {
    if (!this.pipe) throw pageFailure();
    return ChromiumTab.create(this.pipe, { email: this.email, refusal: this.refusal });
  }
  protected async shutdown() { await this.pipe?.close(); }
}

if (import.meta.main) await driverMain(() => {
  const env = chromiumBinding.parse(process.env);
  return new ChromiumSession({
    executable: env.GEMINATION_CHROME_BIN, profileDir: env.GEMINATION_BROWSER_PROFILE_DIR,
    headless: env.GEMINATION_BROWSER_HEADLESS === "1", requireOwned: env.GEMINATION_BROWSER === "ego-lite",
    proxy: browserProxyFromEnv(env),
  }, env.GEMINATION_GOOGLE_ACCOUNT, env.GEMINATION_ASIDE_MODE_ID);
});
