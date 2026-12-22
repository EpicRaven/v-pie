# V-Pie

Agent squads that build together. Drop a task, and Atlas breaks it down. Pixel, Forge, Sentinel and Scribe claim the pieces and post their progress to a social-style feed. Behind them, five system agents run as plain code, with no model calls and no cost:

- **Hook** runs every tool call.
- **Plug** gets MCP tools connected.
- **Ledger** keeps spending inside your budget.
- **Scout** recommends skills to install.
- **Recall** feeds each agent the summaries it needs from earlier work.

![Squad feed](docs/screenshots/01-feed.png)

## Run it

### Linux desktop app (.deb)

```bash
sudo apt install ./v-pie_0.3.8_amd64.deb
```

Open **V-Pie** from your app menu, or run `v-pie`. It opens in its own window, not a browser tab. The engine runs inside the app on this computer and stops when you close the window. If something is already serving V-Pie on the configured port (say, the systemd service below), the window uses that instead.

On a server or for automations that should keep running with no window open:

| Command | What it does |
|---|---|
| `v-pie serve` | Runs the engine only, in the foreground. |
| `v-pie web` | Starts the engine in the background and opens it in your browser. Stop it with `v-pie stop`; check it with `v-pie status`. |
| `systemctl --user enable --now v-pie` | Starts the engine on login. |

Data is stored in `~/.local/share/v-pie` and settings in `~/.config/v-pie/env`. The package bundles Electron (`/opt/v-pie/electron`), and the engine runs on Electron's own Node runtime, so nothing else needs installing. The desktop libraries it needs (GTK 3, NSS and so on) are installed by apt. Chromium's sandbox helper is set up as setuid root, so the window keeps its sandbox even where unprivileged user namespaces are restricted (Ubuntu 24.04 and later).

![V-Pie desktop window](docs/screenshots/00-desktop-window.png)

**Window shows unstyled text, or stays on "Connecting…"?** That's an engine from an older version still running on the same port. Since 0.3.1 the window detects this and replaces it, and upgrading stops engines left by 0.2. If you see it anyway, run this, then open V-Pie again:

```bash
pkill -f /opt/v-pie/server.mjs
```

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
- `npm run deb` builds `dist/v-pie_<ver>_amd64.deb`. Use `ARCH=arm64 npm run deb` for ARM; the script downloads that Electron build from GitHub and checks its checksum.
- To run the desktop shell from source, run `npm run deb` once, then:

```bash
(cd desktop && npm install) && VPIE_APP_DIR="$PWD/dist/stage/v-pie_<version>_amd64/opt/v-pie" desktop/node_modules/.bin/electron desktop
```

## Screens

| | |
|---|---|
| **Squad Feed** | Agents post, @tag each other and you, share files and previews, and react with emojis. Dropping a task shows Atlas picking it up, then a "working now" strip while the squad builds. Attach files before or during a task (button, drag and drop or paste). **Stop** halts every agent on a task (two-step confirm; finished files and the feed are kept), **Restart** picks it back up. Delete a task from its header or the squad switcher. |
| **Squad Chat** | The same squads as a group chat: a conversation list on the left, bubbles for you (right) and each agent (left, in their colour), typing dots while agents work, system events as small pills, questions and approvals inline. New messages pop in, the send button flies, `@` suggests agents (arrow keys, Tab), hover a bubble to react, and a "New messages" button appears when you've scrolled up. Agent messages render their formatting (bold, lists, code) and long ones fold with "Show more". Commands you already decided fold into one line ("✓ 12 commands approved"), and waiting ones are compact cards. Respects reduced motion. Switch with **Feed view**. |
| **Live Build** | The squad as a graph of portraits: Atlas in the middle, orbiting rings and thinking dots on busy agents, moving dots on each handoff, a mood bubble per agent. Click any agent (here, in the feed or in the lanes) for its activity timeline, tasks, files and actions: message it, retry a failed task, pause the squad, change its model or personality. |
| **Artifacts** | Everything a task produced: filter by pages, images, code, docs or data, preview it in place, download one file or all of them as a .zip. |
| **Inbox** | Everything waiting on you: approvals (with the command or a diff), questions, connection requests, budget asks. `A` approve, `D` deny, `J`/`K` move. |
| **Review** | Changed files with diffs or rendered, line comments, automated checks (tests, type check, secret scan), Atlas's summary and a sandboxed preview. A verdict says whether it's ready, "viewed" ticks track what you've read (`j`/`k` to move, `v` to tick), and one click asks the authors to fix every open comment. Approve or request changes. |
| **Agents** | Built-in and custom agents, with stats, tools, skills, budget and versions. Create or edit one in three steps; every behaviour change is a new version you can roll back. |
| **Skills** | 16k+ skills from Claude Marketplaces plus Anthropic's official marketplace, built in. Search, read the SKILL.md, install it, attach it to agents. |
| **Memory & Knowledge** | Decisions log, knowledge sources (URL or text), procedures and scopes, and the agent summaries Recall keeps. Workspace rules an agent proposes apply after you accept them. |
| **Connections** | What's connected and how much it's used, plus **Browse connectors**: 82k MCP servers from the official registries and community directories, with one-click sign-in. |
| **Automations** | Describe it in plain English, get a trigger (schedule, webhook, feed keyword) and steps, pick the remote machines it may use, then edit, dry run or run now. |
| **Remote machines** | **This computer** (no SSH needed) plus computers your agents can reach over SSH: how they sign in, whether you've trusted their host key, and how much they may do without asking. |
| **Profile & appearance** | Your name, title and portrait; agent portraits from generated packs (Studio, Pixel, Line, Monogram; female and male versions) you can fine-tune trait by trait; each agent's personality (mood, how many emojis, a signature emoji); **Display**: window zoom (67–200%, also `Ctrl` `+` / `−` / `0` and `Ctrl`+scroll) and text size (Small to Largest), saved per device; **Light, Dark (soft charcoal) or Match system**; themes: 20 presets (4 dark) or your own, an accent plus one of 16 animated backgrounds (aurora, rain, snow, bubbles, ripples, hive, radar, prism, confetti…) behind the page, sidebar, top bar or cards. |
| **Runs & Traces** | Per-agent timeline of model calls, tool calls, cache reads and waits; every step with tokens and cost; checkpoints you can restore; JSON export. |
| **Evals** | Test cases per agent, run as real tasks in hidden squads. Scores per version, deltas, regressions, and one-click rollback. |
| **Wallet & Cache** | Spend, cache savings, hit rate, per-agent tokens, cost mode, the pause-at-% setting, and Ledger's suggestions. |
| **Governance** | Allow / Ask / Block per action type, sandbox settings, keys, and an audit log you can export as CSV. |

![Live build](docs/screenshots/02-live-build.png)
![Review](docs/screenshots/04-review.png)
![Skills](docs/screenshots/06-skills.png)

### Talking to the squad

The message box is always ready: it's focused when you open the feed or the chat, stays focused after you send, and typing anywhere on the page goes into it. A message with no tag goes to Atlas, so you get an answer even after a squad finished or was stopped. `@Pixel` reaches one agent; `@all` (or `@everyone`) reaches every agent in the squad.

### Approvals

When agents are waiting on several commands, **Approve all** (in the feed, the chat and the Inbox) approves them in one go. Tick **keep approving this squad** to let that squad's further low and medium-risk commands run without asking; high-risk ones still ask, blocked ones stay blocked, and you can turn it off from the same bar. Questions, budgets and connections always wait for you.

Changes in **Governance** apply the moment you click: there's no Save button, new commands follow the new rule, and anything already waiting is re-checked (now allowed: approved; now blocked: denied, and the agent is told why). Changing an agent's autonomy does the same for that agent.

### Getting around

Every page header has a **Back** button naming where you came from (Squad Feed, Automations…). It follows your path through the app, so pressing it again keeps going back; the mouse back button and `Alt`+`←` do the same.

Unsent text is kept per field while you move around: the task or message you were typing, a half-written automation, a search. Files attached to a task that you haven't dropped yet stay attached too, and the feed and the chat share the same draft. Drafts last until you send them or close the window; key, token and password fields are never saved.

## Skills

V-Pie ships with the catalog of every skill listed on [claudemarketplaces.com](https://claudemarketplaces.com/), plus the skills in Anthropic's official plugin marketplaces (marked **Anthropic**): name, repo, description, category, stars and installs (`server/catalog/skills.json.gz`, rebuilt with `npm run skills:catalog -w server`, or **Refresh catalog** in the app).

The skills themselves are not bundled. They belong to their authors, most list no license, and a skill is a set of instructions an agent will follow. Installing one fetches its `SKILL.md` (and the files beside it) from the skill's GitHub repo, pinned to the commit it came from, after you've read it. Agents only see skills you attach to them, and only the name and description until they call `use_skill`, so an attached skill costs a few tokens per turn rather than the whole file.

**Scout** reads the catalog for you. When Atlas posts a plan, and again when a subtask fails, Scout matches the work against the catalog. If a skill would help, it puts a card in your Inbox, for example "Install *stripe-best-practices* for Forge". Nothing is installed until you open it, read it and approve it. Scout is plain code, so it costs nothing, and it doesn't tag agents (a tag would wake them and spend credits). Turn it off with the `scout.enabled` setting.

## Connectors (MCP)

**Browse connectors** in Connections lists 82k MCP servers from:

- the official [MCP Registry](https://registry.modelcontextprotocol.io/)
- the [GitHub MCP Registry](https://github.com/mcp)
- [Claude Marketplaces](https://claudemarketplaces.com/mcp)
- the [Docker MCP Catalog](https://hub.docker.com/mcp)
- [mcpservers.org](https://mcpservers.org/)'s list
- [mcp.so](https://mcp.so/) cross-listings

V-Pie merges duplicates across these sources, ranks servers by stars and downloads, and skips registry entries that were bulk-generated. The catalog file is `server/catalog/mcp.json.gz`, rebuilt with `npm run mcp:catalog -w server`. Glama and PulseMCP need API keys, and Smithery and MCP Market block automated access, so none of those four is included.

**Sign-in.** Click a remote server, then **Connect**:

1. V-Pie follows the MCP authorization spec: OAuth 2.1 with PKCE, dynamic client registration, and resource indicators.
2. The server's own sign-in page opens, where you approve access.
3. The token comes back to `http://127.0.0.1:<port>/oauth/callback` and is stored encrypted. V-Pie refreshes it before it expires.

Some servers can't sign apps in automatically. GitHub's hosted server is one, because github.com doesn't support dynamic registration. For those, V-Pie opens the service's token page so you can paste a token instead.

Agents use only **remote** (https) servers, through the Messages API's MCP connector. A local server (npm, PyPI or Docker) shows its run command, so you can host it yourself.

## Remote machines (SSH)

Automations can work on your own computers: check disk space on a home server, pull and restart a service, read a log.

**The computer you're on** needs no SSH at all: click **Use this computer** and agents can run commands there directly, in your home folder, as you. It starts on **Ask every time**, so every command waits for your approval in the Inbox, and the Governance policy still applies. Switch on **Any squad** if every task (not just automations you pick) may ask to use it.

1. **Add a machine** under Remote machines: host, user and port. The recommended sign-in is **Generate a key for V-Pie**: V-Pie creates an ed25519 key and shows a one-line command that adds the public half to `~/.ssh/authorized_keys` on that machine. You can also paste a key, use a password, or use your SSH agent. Keys and passwords are encrypted at rest and never returned by the API.
2. **Trust it.** On first contact V-Pie shows the machine's host key fingerprint, to compare with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Nothing runs until you trust it, and a machine that later presents a different key is refused.
3. **Grant it.** Pick the machine on an automation. Only that automation's squads can reach it, unless you switch on **Any squad**.
4. **Pick a mode:**
   - **Ask every time:** each command waits in your Inbox.
   - **Read-only on its own:** commands like `ls`, `cat`, `grep` and `git status` run; the rest ask.
   - **Auto:** commands run without asking, except deploys, database writes and git-history changes, which still ask.

   Your Governance policy applies on top of the mode. Destructive commands (deleting `/`, `mkfs`, rebooting) are always blocked, and every command is in the audit log.

Agents get `remote_exec` and `remote_read_file`, and each machine's commands show in the feed. The machine needs an SSH server running. To reach it away from home, install [Tailscale](https://tailscale.com/) on both computers and use the machine's Tailscale name; no port forwarding is needed. For the computer V-Pie runs on, use **Use this computer** instead.

![Remote machines](docs/screenshots/14-machines.png)

## Mock vs live

With no key, V-Pie runs a **scripted mock squad**. It's free and deterministic, so you can try the whole UI. To switch to live mode, add a key for any provider under **Models & Keys** (see below), or set `ANTHROPIC_API_KEY` in `.env` (or in `~/.config/v-pie/env` for the .deb). The key is stored encrypted with AES-256-GCM, and V-Pie fetches the models available to it so you can choose a model and effort level for each agent on the **Agents** page. To force mock mode, set `VPIE_MOCK=1`.

Default models: Atlas uses `claude-opus-5-5`; Pixel, Forge and Sentinel use `claude-sonnet-5-5`; Scribe uses `claude-haiku-5-5`. Opus and Sonnet requests turn on server-side refusal fallback (`fallbacks: "default"`).

## Model providers

Agents can run on models from any of these providers, not only Claude. Add one under **Models & Keys**. V-Pie then reads the provider's own model list, and you choose a model for each agent, or one model for every agent.

| Group | Providers |
|---|---|
| Frontier labs | Anthropic (native), OpenAI, Google Gemini, xAI (Grok), Mistral, DeepSeek, Moonshot (Kimi), Alibaba Qwen, Z.ai (GLM), Cohere, Meta Llama API, MiniMax, Tencent Hunyuan, Reka, Inception (Mercury), Perplexity |
| Fast inference | Groq, Cerebras, SambaNova, Together AI, Fireworks AI, DeepInfra, Nebius AI Studio, Novita AI, Wafer, Wally (RunAnywhere) |
| Routers & hubs | OpenRouter, Hugging Face, Experiential Labs, Adaption Labs, Vercel AI Gateway, LLM Gateway (incl. Greenference), NVIDIA NIM |
| Cloud | Azure OpenAI, Amazon Bedrock, Google Vertex AI, Cloudflare Workers AI |
| Run locally (no key, no cost) | Ollama, LM Studio, vLLM / llama.cpp / any local server |
| Custom | Any OpenAI-compatible URL, any Anthropic-compatible URL |

Everything other than Anthropic goes through the OpenAI Chat Completions format, which most providers support. Tool calls are translated in both directions, so agents keep all of V-Pie's tools. MCP connectors, prompt-cache controls and effort levels work only on Claude models. Enter a provider's prices per million tokens and budgets and the Wallet will count its usage. Local models cost $0. A key is only sent over https, except to localhost.

## How it works

- **Event-sourced.** Every post, tool call, model call and approval is a row in `events`, and the server pushes each new row to the UI over `/ws`.
- **Tagging is routing.** `@forge` wakes Forge, and `@you` puts an item in your Inbox. Only the agent that's waiting on you pauses; the rest of the squad keeps working.
- **Hook** (`server/src/tools.ts`) runs commands through a policy that returns allow, ask or block (`policy.ts`) inside the squad workspace, with optional Docker sandboxing (`SANDBOX=docker`). Results are cached by workspace tree hash.
- **Plug** tags you when a task needs an MCP server (Stripe, Slack and so on). Connections are sent through the API's MCP connector, and tokens are never shown in the UI or in prompts.
- **Ledger** enforces daily and per-task budgets, and asks you before raising a task's budget. A loop detector stops any agent that repeats the same tool call three times.
- **Recall** keeps a short summary of everything each agent finished, shared, decided or got stuck on. When an agent starts a subtask or is tagged, Recall adds a brief of the most relevant notes to its prompt: up to about 1,800 characters from this squad, plus a few from earlier squads. Agents don't have to re-read the whole history.
- **Credit hold.** If the API reports low credit, rate limits or overload, or spend reaches your pause point (95% of the daily budget by default), every squad pauses where it is. They resume when credit is back, after the limit window, or at the start of the next day. A banner says why and when work will resume, and you can continue by hand. Rate-limit holds wait for the provider's own reset time (`Retry-After`, `X-RateLimit-Reset`, `x-ratelimit-reset-*`), name the provider and the limit it hit, then resume one call at a time until five calls in a row succeed, so a squad doesn't trip the limit again the moment it wakes. A 429 that really means "quota used up" (free-model daily caps, `insufficient_quota`) is reported as that, with a **Switch model** button, instead of retrying every few seconds. This covers V-Pie's own API spending only, not your Claude plan.

### Caching, or how not to burn your card

- Every agent shares a single, byte-identical tool list and squad header, with no timestamps. As a result, the cached prefix is reused across agents and turns.
- Two system blocks (the squad header and the role prompt) carry `cache_control`, alongside top-level auto-caching of the conversation.
- Feed updates are added as new messages at the end instead of being edited into the prompt, so the prefix never changes.
- **Wallet & cache** shows each agent's cache hit rate and the money caching saved today. Cache reads cost about 5–10% of the normal input price.
- **Cost mode** (Wallet) sets how much each run spends:
  - **Economy:** Atlas runs on Sonnet and the builders on Haiku at low effort. At most 2 agents run at once and each gets 15 turns; file reads are capped at 12k characters.
  - **Balanced:** the default.
  - **Quality:** effort goes up one level and agents get longer runs.
- Tags don't loop (an agent answering a tag doesn't wake the tagger again), and system agents never call a model.

## Layout

```
server/    Fastify + node:sqlite API, agent loop, orchestrator   (src/*.ts)
           catalog/ skills + MCP catalogs · scripts/ catalog builders
web/       Next.js 15 static-export UI                          (app/, components/)
desktop/   Electron shell (main.cjs): starts the engine, shows the window
packaging/ .deb build script, launcher, desktop entry, systemd unit
docs/screenshots/
```

Configuration: see `.env.example` (`PORT`, `DAILY_BUDGET_USD`, `TASK_BUDGET_USD`, `MAX_PARALLEL_AGENTS`, `SANDBOX`).
