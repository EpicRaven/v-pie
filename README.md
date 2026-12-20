# V-Pie

Agent squads that build together. Drop a task, and Atlas breaks it down. Pixel, Forge, Sentinel and Scribe claim the pieces and post their progress to a social-style feed. Hook runs every tool call, Plug asks you to connect MCP tools, and Ledger keeps spending inside your budget.

![feed](docs/screenshots/01-feed-and-flow.png)

## Run it

### Linux (.deb)

```bash
sudo apt install ./v-pie_0.1.0_amd64.deb
```

```bash
v-pie
```

Running `v-pie` starts the server on port 4747 and opens your browser. You can also launch **V-Pie** from the app menu. Other commands: `v-pie serve` runs it in the foreground, plus `v-pie status` and `v-pie stop`. To start it on login:

```bash
systemctl --user enable --now v-pie
```

Data is stored in `~/.local/share/v-pie` and settings in `~/.config/v-pie/env`. Node is bundled, so the only dependency is `curl`.

### From source

```bash
npm install
```

```bash
npm run dev
```

This serves the API on port 4000 and the web UI on port 3000. Other scripts:

- `npm test` runs an end-to-end smoke test in mock mode.
- `npm run typecheck` type-checks both packages.
- `npm run deb` builds `dist/v-pie_<ver>_amd64.deb`. Use `ARCH=arm64 npm run deb` for ARM.

## Mock vs live

With no key, V-Pie runs a **scripted mock squad**. It's free and deterministic, so you can try the whole UI. To switch to live mode, add an Anthropic API key under **Models & keys**, or set `ANTHROPIC_API_KEY` in `.env` (or in `~/.config/v-pie/env` for the .deb). The key is stored encrypted with AES-256-GCM, and V-Pie fetches the models available to it so you can choose a model and effort level for each agent on the **Agents** page. To force mock mode, set `VPIE_MOCK=1`.

Default models: Atlas uses `claude-opus-5-5`; Pixel, Forge and Sentinel use `claude-sonnet-5-5`; Scribe uses `claude-haiku-5-5`. Opus and Sonnet requests turn on server-side refusal fallback (`fallbacks: "default"`).

## How it works

- **Event-sourced.** Every post, tool call, model call and approval is a row in `events`, and the server pushes each new row to the UI over `/ws`.
- **Tagging is routing.** `@forge` wakes Forge, and `@you` puts an item in your Inbox. Only the agent that's waiting on you pauses; the rest of the squad keeps working.
- **Hook** (`server/src/tools.ts`) runs commands through a policy that returns allow, ask or block (`policy.ts`) inside the squad workspace, with optional Docker sandboxing (`SANDBOX=docker`). Results are cached by workspace tree hash.
- **Plug** tags you when a task needs an MCP server (Stripe, Slack and so on). Connections are sent through the API's MCP connector, and tokens are never shown in the UI or in prompts.
- **Ledger** enforces daily and per-task budgets, and asks you before raising a task's budget. A loop detector stops any agent that repeats the same tool call three times.

### Caching, or how not to burn your card

- Every agent shares a single, byte-identical tool list and squad header, with no timestamps. As a result, the cached prefix is reused across agents and turns.
- Two system blocks (the squad header and the role prompt) carry `cache_control`, alongside top-level auto-caching of the conversation.
- Feed updates are added as new messages at the end instead of being edited into the prompt, so the prefix never changes.
- **Wallet & cache** shows each agent's cache hit rate and the money caching saved today. Cache reads cost about 5–10% of the normal input price.

## Layout

```
server/   Fastify + node:sqlite API, agent loop, orchestrator   (src/*.ts)
web/      Next.js 15 static-export UI                          (app/, components/)
packaging/ .deb build script, launcher, desktop entry, systemd unit
docs/screenshots/
```

Configuration: see `.env.example` (`PORT`, `DAILY_BUDGET_USD`, `TASK_BUDGET_USD`, `MAX_PARALLEL_AGENTS`, `SANDBOX`).
