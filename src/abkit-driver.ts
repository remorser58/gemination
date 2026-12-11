import { AbkitHost } from "./abkit-host.ts";
import { abkitBinding, abkitDataDirectory, type AbkitTarget } from "./abkit-settings.ts";
import { AbkitTab } from "./abkit-tab.ts";
import { driverMain, pageFailure, type ReplOptions } from "./page-driver.ts";
import { checkedProfile, HostedPageSession } from "./page-session.ts";

// One ABHost per request on the shared data dir, with tabs in the account's
// named profile. Accounts of one pool may run hosts on the same data dir at
// once; each profile keeps its website data in a folder of its own.
export class AbkitSession extends HostedPageSession<AbkitTab> {
  private host?: AbkitHost;
  constructor(private readonly target: AbkitTarget, email: string, modeId?: string) {
    super(email, modeId);
  }
  async connect({ signal }: ReplOptions) {
    const dataDir = checkedProfile(() => abkitDataDirectory(this.target.dataDir));
    this.host = await AbkitHost.launch({ executable: this.target.executable, dataDir }, signal);
  }
  protected createTab() {
    if (!this.host) throw pageFailure();
    return AbkitTab.create(this.host, this.target.profile, { email: this.email, refusal: this.refusal });
  }
  protected async shutdown() { await this.host?.close(); }
}

if (import.meta.main) await driverMain(() => {
  const env = abkitBinding.parse(process.env);
  return new AbkitSession({ executable: env.GEMINATION_ABKIT_BIN, dataDir: env.GEMINATION_ABKIT_DATA_DIR, profile: env.GEMINATION_ABKIT_PROFILE },
    env.GEMINATION_GOOGLE_ACCOUNT, env.GEMINATION_ASIDE_MODE_ID);
});
