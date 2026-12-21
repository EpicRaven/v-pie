// V-Pie desktop shell for Linux.
// Starts the local V-Pie server (the same server.mjs the CLI runs) with Electron's own Node runtime,
// then shows the app in a native window. Nothing is opened in a browser.
"use strict";
const { app, BrowserWindow, Menu, shell, dialog, nativeImage, session } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

app.setName("V-Pie");
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

// ---------- paths (same folders the `v-pie` CLI and systemd service use) ----------
const home = os.homedir();
const DATA = path.join(process.env.XDG_DATA_HOME || path.join(home, ".local/share"), "v-pie");
const CONF = path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "v-pie");
// Installed layout: /opt/v-pie/electron/resources/app/main.cjs → server at /opt/v-pie/server.mjs.
// Dev layout: repo/desktop/main.cjs → set VPIE_APP_DIR to a staged /opt/v-pie folder.
const APP_DIR = process.env.VPIE_APP_DIR || path.resolve(__dirname, "../../..");
const SERVER = path.join(APP_DIR, "server.mjs");
const ICON = [path.join(__dirname, "icon.png"), "/usr/share/icons/hicolor/512x512/apps/v-pie.png"].find((f) => fs.existsSync(f));

const DEFAULT_ENV = `# V-Pie settings. Prefer adding API keys in the app: Models & Keys.
PORT=4747
DAILY_BUDGET_USD=20
TASK_BUDGET_USD=2
MAX_PARALLEL_AGENTS=4
SANDBOX=local
`;
function readEnvFile() {
  fs.mkdirSync(CONF, { recursive: true });
  const f = path.join(CONF, "env");
  if (!fs.existsSync(f)) fs.writeFileSync(f, DEFAULT_ENV, { mode: 0o600 });
  const out = {};
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  return out;
}

// ---------- server ----------
let server = null; // child process we started (null when we attached to a running one)
let base = null;

/** The engine on that port: null if none, else its version ("" for engines older than 0.3.1, which didn't report one). */
async function engineAt(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(800) });
    const j = await r.json();
    return j && j.ok === true && typeof j.mode === "string" ? String(j.version ?? "") : null;
  } catch { return null; }
}
const health = async (port) => (await engineAt(port)) !== null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** An engine from another version can't serve this version's UI. Stop it if we know how: the background
 *  engine `v-pie web` started (pid file), or the systemd user service (restarting it runs the new code). */
async function replaceStaleEngine(port, found) {
  const pidf = path.join(DATA, "v-pie.pid");
  try {
    const pid = Number(fs.readFileSync(pidf, "utf8").trim());
    const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8"); // never signal a pid that's been reused by something else
    if (pid > 1 && cmd.includes("/opt/v-pie/server.mjs")) { process.kill(pid, "SIGTERM"); fs.rmSync(pidf, { force: true }); }
  } catch { /* no background engine of ours */ }
  for (let i = 0; i < 30 && (await engineAt(port)) !== null; i++) await sleep(100);
  if ((await engineAt(port)) === null) return "stopped";
  const { spawnSync } = require("node:child_process");
  const active = spawnSync("systemctl", ["--user", "is-active", "--quiet", "v-pie"]).status === 0;
  if (active) {
    spawnSync("systemctl", ["--user", "restart", "v-pie"]);
    for (let i = 0; i < 100; i++) { if ((await engineAt(port)) === app.getVersion()) return "restarted"; await sleep(100); }
  }
  throw new Error(`Another V-Pie engine (${found || "an older version"}) is running on port ${port} and couldn't be stopped. ` +
    `Stop it and open V-Pie again:\n\n  pkill -f /opt/v-pie/server.mjs`);
}
const portFree = (port) => new Promise((res) => {
  const s = net.createServer().once("error", () => res(false)).once("listening", () => s.close(() => res(true)));
  s.listen(port, "127.0.0.1");
});
const anyPort = () => new Promise((res) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); }); });

async function startServer() {
  const env = readEnvFile();
  const wanted = Number(env.PORT || 4747);
  // Already running (systemd user service or `v-pie serve`)? Use it, so automations keep one home,
  // but only if it's this version: an older engine serves the old UI and breaks the window.
  const found = await engineAt(wanted);
  if (found === app.getVersion()) return `http://127.0.0.1:${wanted}`;
  if (found !== null && (await replaceStaleEngine(wanted, found)) === "restarted") return `http://127.0.0.1:${wanted}`;
  const port = (await portFree(wanted)) ? wanted : await anyPort();
  fs.mkdirSync(DATA, { recursive: true });
  const log = fs.openSync(path.join(DATA, "server.log"), "a");
  server = spawn(process.execPath, [SERVER], {
    env: { ...process.env, ...env, ...proxyEnv(), PORT: String(port), HOST: "127.0.0.1", ELECTRON_RUN_AS_NODE: "1", NODE_NO_WARNINGS: "1",
      DB_PATH: path.join(DATA, "vpie.db"), WORKSPACES_DIR: path.join(DATA, "workspaces"), WEB_DIR: path.join(APP_DIR, "web") },
    stdio: ["ignore", log, log],
  });
  server.on("exit", (code) => {
    const crashed = server && !quitting;
    server = null;
    if (crashed) {
      dialog.showErrorBox("V-Pie stopped", `The V-Pie engine exited (code ${code}). Details are in ${path.join(DATA, "server.log")}.`);
      app.quit();
    }
  });
  for (let i = 0; i < 150; i++) { if (await health(port)) return `http://127.0.0.1:${port}`; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`The V-Pie engine did not start. See ${path.join(DATA, "server.log")}.`);
}

// ---------- windows ----------
let win = null;
const isLocal = (url) => base && url.startsWith(base + "/");

function harden(contents) {
  // App pages stay in the app; anything else opens in your default browser.
  contents.on("will-navigate", (e, url) => { if (!isLocal(url)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  contents.setWindowOpenHandler(({ url }) => {
    if (isLocal(url)) return { action: "allow", overrideBrowserWindowOptions: { width: 1100, height: 800, autoHideMenuBar: true, icon: ICON,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } };
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
}

/** Node's fetch ignores HTTP(S)_PROXY unless told to. Honour a system proxy, but never for this machine (local models). */
function proxyEnv() {
  const e = process.env;
  if (!(e.HTTPS_PROXY || e.https_proxy || e.HTTP_PROXY || e.http_proxy)) return {};
  const local = "localhost,127.0.0.1,::1";
  const np = e.NO_PROXY || e.no_proxy;
  return { NODE_USE_ENV_PROXY: "1", NO_PROXY: np ? `${np},${local}` : local };
}

const LOADING = `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><body style="margin:0;height:100vh;display:grid;place-items:center;
  font:14px system-ui,sans-serif;color:#71717A;background:#FAFAFA;-webkit-app-region:drag"><div style="text-align:center"><svg width="56" height="56" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="16" fill="#EEF0FF"/><path d="M32 14a18 18 0 1 0 18 18H32z" fill="#4F46E5"/></svg>
  <div style="margin-top:14px">Starting V-Pie…</div></div></body></html>`)}`;

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640, title: "V-Pie", icon: ICON, show: false,
    backgroundColor: "#FAFAFA", autoHideMenuBar: true,
    // No stock (dark GTK) title bar: the app's own white top bar is the title bar, with light window buttons drawn over its right end.
    titleBarStyle: "hidden", titleBarOverlay: { color: "#FFFFFF", symbolColor: "#52525B", height: 58 },
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true },
  });
  harden(win.webContents);
  win.webContents.setUserAgent(`${win.webContents.getUserAgent()} VPieDesktop/${app.getVersion()}`);
  // Follow the app's light/dark setting: the page sets <meta name="theme-color"> to its top bar colour.
  win.webContents.on("did-change-theme-color", (_e, color) => {
    const c = typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : "#FFFFFF";
    const dark = parseInt(c.slice(1, 3), 16) + parseInt(c.slice(3, 5), 16) + parseInt(c.slice(5, 7), 16) < 384;
    try { win.setTitleBarOverlay({ color: c, symbolColor: dark ? "#B3B3BD" : "#52525B", height: 58 }); win.setBackgroundColor(dark ? "#15171C" : "#FAFAFA"); } catch {}
  });
  win.once("ready-to-show", () => win.show());
  win.on("closed", () => { win = null; });
  win.loadURL(LOADING);
  return win;
}

function zoom(dir) {
  if (!win) return;
  win.webContents.executeJavaScript(`window.__vpieZoom ? (window.__vpieZoom(${dir}), true) : false`).then((ok) => {
    if (!ok) win.webContents.setZoomLevel(dir === 0 ? 0 : win.webContents.getZoomLevel() + dir * 0.5); // loading screen
  }).catch(() => {});
}

function buildMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "V-Pie", submenu: [
      { label: "Open data folder", click: () => shell.openPath(DATA) },
      { label: "Open settings file", click: () => shell.openPath(path.join(CONF, "env")) },
      { label: "Show engine log", click: () => shell.openPath(path.join(DATA, "server.log")) },
      { type: "separator" }, { role: "quit" } ] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "View", submenu: [{ role: "reload" }, { type: "separator" }, // Zoom goes through the app's own Display setting so the menu, Ctrl +/−/0 and Settings agree.
      { label: "Actual size", accelerator: "CmdOrCtrl+0", click: () => zoom(0) },
      { label: "Zoom in", accelerator: "CmdOrCtrl+=", click: () => zoom(1) },
      { label: "Zoom in ", accelerator: "CmdOrCtrl+Plus", visible: false, click: () => zoom(1) },
      { label: "Zoom out", accelerator: "CmdOrCtrl+-", click: () => zoom(-1) },
      { type: "separator" }, { role: "togglefullscreen" }, { role: "toggleDevTools" }] },
    { label: "Help", submenu: [{ label: "About V-Pie", click: () => dialog.showMessageBox({ type: "info", title: "About V-Pie",
      message: `V-Pie ${app.getVersion()}`, detail: `Agent squads that build together.\nEngine: ${base ?? "not running"}\nData: ${DATA}` }) }] },
  ]));
}

let quitting = false;
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("before-quit", () => { quitting = true; if (server) server.kill("SIGTERM"); });
app.on("window-all-closed", () => app.quit());

app.whenReady().then(async () => {
  // The app never needs camera, mic, location or similar; only notifications and clipboard writes.
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(["notifications", "clipboard-sanitized-write"].includes(perm)));
  buildMenu();
  createWindow();
  try {
    base = await startServer();
    await win?.loadURL(base + "/");
  } catch (e) {
    dialog.showErrorBox("V-Pie couldn't start", String(e && e.message || e));
    app.quit();
  }
});
