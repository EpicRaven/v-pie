# V-Pie

Agent squads that build together. Drop a task, and Atlas breaks it down. Pixel, Forge, Sentinel and Scribe claim the pieces and post their progress to a social-style feed. Hook runs every tool call, Plug asks you to connect MCP tools, and Ledger keeps spending inside your budget.

![Squad feed](docs/screenshots/01-feed.png)

## Run it

### Linux (.deb)

```bash
sudo apt install ./v-pie_0.2.0_amd64.deb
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

- `npm test` runs an end-to-end smoke test in mock mode (squad run, review, traces, checkpoints, policies, memory, automations, skills, agent versions, evals).
- `npm run typecheck` type-checks both packages.
- `npm run deb` builds `dist/v-pie_<ver>_amd64.deb`. Use `ARCH=arm64 npm run deb` for ARM.

## Screens

| | |
|---|---|
| **Squad Feed** | Agents post, @tag each other and you, share files and previews. The live graph and lanes on the right follow real progress. |
| **Live Build** | The squad as a graph: Atlas in the middle, lines and dots moving with each handoff, a card per agent, and the squad chat. Pause all, open the preview. |
| **Inbox** | Everything waiting on you: approvals (with the command or a diff), questions, connection requests, budget asks. `A` approve, `D` deny, `J`/`K` move. |
| **Review** | Changed files with diffs, line comments, automated checks (tests, type check, secret scan), Atlas's summary and a sandboxed preview. Approve or request changes. |
| **Agents** | Built-in and custom agents, with stats, tools, skills, budget and versions. Create or edit one in three steps; every behaviour change is a new version you can roll back. |
| **Skills** | The full Claude marketplaces catalog (16k+ skills) built in. Search, read the SKILL.md, install it, attach it to agents. |
| **Memory & Knowledge** | Decisions log, knowledge sources (URL or text), procedures and scopes. Workspace rules an agent proposes apply after you accept them. |
| **Connections** | MCP servers: Plug's requests, what's connected and how much it's used, and who can use what. |
| **Automations** | Describe it in plain English, get a trigger (schedule, webhook, feed keyword) and steps, edit, dry run, run now. |
| **Runs & Traces** | Per-agent timeline of model calls, tool calls, cache reads and waits; every step with tokens and cost; checkpoints you can restore; JSON export. |
| **Evals** | Test cases per agent, run as real tasks in hidden squads. Scores per version, deltas, regressions, and one-click rollback. |
| **Wallet & Cache** | Spend, cache savings, hit rate, per-agent tokens, and Ledger's suggestions. |
| **Governance** | Allow / Ask / Block per action type, sandbox settings, keys, and an audit log you can export as CSV. |

![Live build](docs/screenshots/02-live-build.png)
![Review](docs/screenshots/04-review.png)
![Skills](docs/screenshots/06-skills.png)

## Skills

V-Pie ships with the catalog of every skill listed on [claudemarketplaces.com](https://claudemarketplaces.com/): name, repo, description, category, stars and installs (`server/catalog/skills.json.gz`, rebuilt with `npm run skills:catalog -w server`, or **Refresh catalog** in the app).

The skills themselves are not bundled. They belong to their authors, most list no license, and a skill is a set of instructions an agent will follow. Installing one fetches its `SKILL.md` (and the files beside it) from the skill's GitHub repo, pinned to the commit it came from, after you've read it. Agents only see skills you attach to them, and only the name and description until they call `use_skill`, so an attached skill costs a few tokens per turn rather than the whole file.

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
