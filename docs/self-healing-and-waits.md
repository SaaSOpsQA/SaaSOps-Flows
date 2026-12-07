# Self-Healing Locators & Condition-Based Waits

This framework has **no fixed waits** and uses **self-healing locators**. This
document explains both so you can extend them.

## 1. No fixed waits

`page.waitForTimeout(n)` is banned. Instead use the condition-based helpers on
`BasePage` (available in every page object) or `SmartWait` directly.

| Old (fixed)                         | New (condition-based)                         |
| ----------------------------------- | --------------------------------------------- |
| `await page.waitForTimeout(3000)`   | `await this.waitDomSettled(quietMs, maxMs)`   |
| sleep after an action               | `await this.settle()` (network idle + DOM)    |
| poll loop with sleep                | `await this.waitUntil(() => predicate(), ms)` |
| wait for element                    | `await this.waitVisible(loc) / waitClickable` |
| wait for element gone               | `await this.waitHidden(loc)`                  |
| long async job (install/sync/snap)  | `await this.waitUntil(cond, bigTimeout, poll)`|

In the spec, after opening a node use `await xmt.settleNow()` (public settle).
`clickFlowNodeSetup` already settles internally, so no extra sleep is needed.

Long-running operations (agent install, snapshot creation, cloud sync) use
**polling** via `waitUntil` / `waitForNodeStatus` with large timeouts — they
resolve the moment the condition is met, never after a fixed delay.

The ONLY remaining `waitForTimeout` calls are two tiny mouse-gesture timings
(150ms / 80ms) inside `mouseClickCard` — these pace a physical down/up gesture,
not a business delay, and must stay.

## 2. Self-healing locators

A self-healing locator is resolved from an **ordered list of candidate
strategies**. Index 0 is the primary; the rest are fallbacks. If the primary no
longer matches a visible element, the engine tries the fallbacks. The first one
that works is **persisted** to `reports/healed-locators.json` and promoted to
primary for future runs — so a broken locator repairs itself.

### Defining a self-healing locator in a page object

```ts
// 1. Declare an ordered candidate list (primary first).
private readonly signInCandidates: HealCandidate[] = [
  { by: 'css', value: '#loginForm\\:loginButton' },   // primary
  { by: 'role', value: 'button', name: 'Sign In' },   // fallback
  { by: 'text', value: 'Sign In' },                   // fallback
  { by: 'css', value: 'button[type="submit"]' },      // fallback
];

// 2. Expose a lazy accessor that resolves at ACTION time.
private signInButton(): Promise<Locator> {
  return this.healLocator('login.signIn', this.signInCandidates);
}

// 3. Use it (note the extra await to resolve the locator):
await this.clickElement(await this.signInButton(), 'Sign In');
```

The first argument to `heal`/`healLocator` (`'login.signIn'`) is a **stable
logical key** — it's how the healed strategy is stored and reused across runs.
Keep it unique and descriptive.

### Candidate strategy types (`HealCandidate`)

| `by`          | Example                                            |
| ------------- | -------------------------------------------------- |
| `css`         | `{ by: 'css', value: 'button.primary' }`           |
| `xpath`       | `{ by: 'xpath', value: '//button[@id="x"]' }`      |
| `text`        | `{ by: 'text', value: 'Sign In', exact: true }`    |
| `role`        | `{ by: 'role', value: 'button', name: 'Sign In' }` |
| `placeholder` | `{ by: 'placeholder', value: 'Enter username' }`   |
| `label`       | `{ by: 'label', value: 'Username' }`               |
| `testid`      | `{ by: 'testid', value: 'login-btn' }`             |
| `altText`     | `{ by: 'altText', value: 'logo' }`                 |
| `title`       | `{ by: 'title', value: 'Close' }`                  |

### Where it's already wired

- `login.page.ts` — username, password, Sign In, forgot-password, error banner.
- `xmt-flow.page.ts` — SaaS Operations menu, Create Profile, group/application
  name inputs, Create Application Profile button.

Add more candidate lists for any locator you want to make resilient. Prefer
listing 3–5 strategies that target the element in genuinely different ways
(id/css, role, text, placeholder/testid) so a UI change rarely breaks all of
them at once.

### The healed store

`reports/healed-locators.json` records each key that healed, the working
strategy, and a timestamp. Delete an entry to force re-resolution from the
original primary. The file is safe to commit if you want healed selectors
shared, or gitignore it to keep healing per-environment.

## 3. MCP-backed auto-healing (last resort)

When **every** pre-defined `HealCandidate` for a key fails (the element genuinely
moved or its attributes changed and none of your fallbacks match), the engine
escalates to the **MCP auto-healer** (`utils/mcp-healer.ts`) instead of just
throwing. The healer finds a brand-new selector from the LIVE page and, if it
resolves to a visible element, persists it as the key's new primary — so the
flow repairs a locator it has never seen before.

### How it works

1. `SelfHealingLocator.resolve(...)` tries the saved + static candidates.
2. If all fail, it calls `McpHealer.heal(root, intent)`.
3. The healer captures a compact snapshot of all interactable elements on the
   live page (role, accessible name, text, placeholder, test-id, a stable CSS
   path).
4. It picks the best match for the element's intent:
   - **MCP mode** (`MCP_HEAL=1`): sends the snapshot + intent to a configured
     MCP server over JSON-RPC/stdio and uses the selector it returns.
   - **Heuristic mode** (default): scores candidates in-process by role/name/
     text/token similarity — works fully offline, no MCP server needed.
5. The chosen selector is verified against the live DOM, then persisted to
   `reports/healed-locators.json`.

### Giving the healer an intent

Pass an optional `intent` (4th/5th arg) so the healer knows what it's looking
for. The better the intent, the better the match:

```ts
await this.healLocator(
  'login.signIn',
  this.signInCandidates,
  undefined,        // root (defaults to this.page)
  8000,             // timeout
  { role: 'button', name: 'Sign In', description: 'Login submit button' },
);
```

If you omit `intent`, the healer falls back to the logical `key` tokens
(e.g. `login.signIn` → "login", "signIn").

### Enabling MCP mode

Heuristic healing is ON by default (no config). To route healing through an MCP
server, set env vars when running:

| Env var          | Purpose                                      | Example                     |
| ---------------- | -------------------------------------------- | --------------------------- |
| `MCP_HEAL`       | enable MCP-backed healing                    | `1`                         |
| `MCP_HEAL_CMD`   | command to launch the MCP server             | `npx`                       |
| `MCP_HEAL_ARGS`  | comma-separated args for the server          | `-y,@your/heal-mcp@latest`  |
| `MCP_HEAL_TOOL`  | MCP tool name to call                        | `heal_locator`              |

Convenience script: `npm run test:xmt:heal` (sets `MCP_HEAL=1`).

The MCP tool is called as `tools/call` with arguments
`{ intent, candidates }` and must return a JSON selector in its text content:

```json
{ "by": "role", "value": "button", "name": "Sign In", "confidence": 0.95 }
```

Supported `by` values: `css`, `xpath`, `role`, `text`, `placeholder`, `testid`.

### Kiro / dev-time MCP

`.kiro/settings/mcp.json` registers the **Playwright MCP** server
(`@playwright/mcp`) so you can inspect the live DOM (`browser_snapshot`) while
building/repairing locators. Reconnect it from Kiro's MCP Server view after
editing the config. This is for interactive use; the runtime healer above is
what repairs locators during an actual test run.

### Safety

- The healer only runs as a LAST RESORT, so normal runs pay zero cost.
- A healed selector is used only after it's verified to resolve to a visible
  element — a bad suggestion is discarded, not clicked blindly.
- All healed selectors are logged (`✓ MCP-HEALED "key" via mcp/heuristic: ...`)
  and written to `reports/healed-locators.json` for review.
