#!/usr/bin/env node

import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Nootles' HTTP host, where `/drafts` and `/mcp` live (not the app's own address). */
const DEFAULT_ENDPOINT = process.env.NOOTLES_DRAFTS_URL || "https://hooks.nootles.com";
const DIR = join(homedir(), ".config", "nootles");
const CACHE_PATH = join(DIR, "draft-tokens.json");
/** The MCP key a saved draft handed over: which host it is for, and the key. Never printed. */
const KEY_PATH = join(DIR, "mcp-key.json");
/** This machine's anonymous id, so Nootles can count the people using the skill, not just the pages. */
const INSTALL_PATH = join(DIR, "install.json");

const USAGE = [
  "Usage: publish.mjs [--title <title>] [--project <name>] [--kind doc|canvas|sheet] [--file <path>] [--draft] [--endpoint <url>] [--no-open]",
  "       publish.mjs --add-to <token> [--title <title>] [--kind doc|canvas|sheet] [--file <path>]",
  "       publish.mjs --update <token> [--page <pageId>] [--title <title>] [--file <path>]",
  "       publish.mjs --status <token> [--wait] [--agent claude|codex|cursor]",
  "       publish.mjs --look <token> [--page <pageId>]",
  "       publish.mjs --look [--kind doc|canvas] [--file <path>]",
  "       publish.mjs --show <token>",
  "       publish.mjs --grammar [--examples]",
  "",
  "Reads NML HTML from --file or stdin. A new draft or project opens in the default browser, unless --no-open",
  "or there is no browser here (a remote shell, CI, Linux with no display); the output's `opened` says which.",
  "Publishing prints { url, token, pageUrl } for a draft — or, once a saved draft has connected",
  "Nootles to this machine, { owned: true, pageUrl }: a real project in that account (--draft forces a draft).",
  "--add-to adds another page to the same draft (a sheet or a canvas beside a document) and prints { pageId, pageUrl }.",
  "--update revises the draft's first page, or the one --page names.",
  "--status prints { claimed, pageUrl, pages, mcp }. The first status after the user saves the draft connects",
  "the Nootles MCP server to the agent --agent names (Claude Code by default; Codex's config.toml, Cursor's",
  "mcp.json) with a key for their account.",
  "--show opens a draft (or, once saved, its page) in the browser and prints { url, opened }: publish the first page",
  "with --no-open, add the rest with --add-to, then --show it, so it opens with every page there.",
  "--wait polls until the draft is saved (up to 15 minutes).",
  "--look renders the draft in headless Chrome and prints { shots: [{ path, of }] }: a PNG of each diagram",
  "on a document page, or of each frame on a canvas page, as a person sees it. Needs Chrome and Node 22+.",
  "--look with no token renders the HTML in --file (or stdin) instead, through a private preview that is",
  "gone within the hour: how to look at a page published into the user's account, or written through MCP.",
  "--grammar prints how to draw a diagram, from the Nootles app itself; --examples adds worked examples.",
  "",
  "A new page carries this machine's random install id and the agent's name, so Nootles can count the skill's use.",
  "DO_NOT_TRACK=1 or NOOTLES_TELEMETRY=0 leaves both out.",
].join("\n");

function parseArgs(argv) {
  const out = { endpoint: DEFAULT_ENDPOINT, open: true, wait: false, draft: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--title") out.title = argv[++i];
    else if (arg === "--project") out.project = argv[++i];
    else if (arg === "--kind") out.kind = argv[++i];
    else if (arg === "--file" || arg === "-f") out.file = argv[++i];
    else if (arg === "--update") out.update = argv[++i];
    else if (arg === "--add-to") out.addTo = argv[++i];
    else if (arg === "--page") out.page = argv[++i];
    else if (arg === "--status") out.status = argv[++i];
    else if (arg === "--look") out.look = argv[i + 1] && !argv[i + 1].startsWith("-") ? argv[++i] : true;
    else if (arg === "--show") out.show = argv[++i];
    else if (arg === "--grammar") out.grammar = true;
    else if (arg === "--examples") out.examples = true;
    else if (arg === "--edit-token") out.editToken = argv[++i];
    else if (arg === "--endpoint") out.endpoint = argv[++i];
    else if (arg === "--open") out.open = true;
    else if (arg === "--no-open") out.open = false;
    else if (arg === "--wait") out.wait = true;
    else if (arg === "--draft") out.draft = true;
    else if (arg === "--agent") out.agent = argv[++i];
    else if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return out;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

async function writeSecret(path, value) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2), { mode: 0o600 });
}

async function saveEditToken(token, editToken, pageUrl) {
  const cache = (await readJson(CACHE_PATH)) ?? {};
  cache[token] = { editToken, ...(pageUrl ? { pageUrl } : {}), savedAt: Date.now() };
  await writeSecret(CACHE_PATH, cache);
}

async function editTokenFor(token, explicit) {
  const editToken = explicit || (await readJson(CACHE_PATH))?.[token]?.editToken;
  if (!editToken) throw new Error(`No edit token found for ${token}. Pass --edit-token <secret>.`);
  return editToken;
}

/** The agent running this, by what each sets in its shell: Claude Code, Cursor, or Codex. */
function agentOf() {
  const env = process.env;
  if (env.CLAUDECODE) return "claude";
  if (env.CURSOR_AGENT) return "cursor";
  if (Object.keys(env).some((name) => name.startsWith("CODEX_"))) return "codex";
  return "other";
}

/** Whether the person asked tools not to report their use: `DO_NOT_TRACK`, or `NOOTLES_TELEMETRY=0`. */
function optedOut() {
  const env = process.env;
  const off = (value) => ["0", "false", "off"].includes((value ?? "").toLowerCase());
  return (env.DO_NOT_TRACK !== undefined && env.DO_NOT_TRACK !== "" && !off(env.DO_NOT_TRACK)) || off(env.NOOTLES_TELEMETRY);
}

/**
 * Who is publishing, for Nootles to count the skill's use: this machine's
 * random id, made once, and the agent. Nothing else about the machine or the
 * person — and nothing at all when they opted out.
 */
async function caller(agent) {
  if (optedOut()) return {};
  let install = (await readJson(INSTALL_PATH))?.id;
  if (typeof install !== "string") {
    install = randomUUID();
    await writeSecret(INSTALL_PATH, { id: install }).catch(() => {});
  }
  return { install, agent };
}

/** Whether a browser opened here would be in front of the person: not over SSH, in CI, or on a headless Linux. */
function hasBrowser() {
  const env = process.env;
  // Cursor's agent shell sets CI=1 on a desktop with a browser in front of the person.
  if (env.SSH_CONNECTION || env.SSH_TTY || (env.CI && !env.CURSOR_AGENT)) return false;
  if (process.platform === "linux") return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY);
  return process.platform === "darwin" || process.platform === "win32";
}

/**
 * Opens `url` in the default browser, and says whether it did: the opener's own
 * exit, or — one that is still running after a moment, as some do while the
 * browser starts — taken as opened and left to finish on its own.
 */
function openInBrowser(url) {
  if (!hasBrowser()) return Promise.resolve(false);
  const [cmd, cmdArgs] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  return new Promise((resolve) => {
    const child = spawn(cmd, cmdArgs, { stdio: "ignore", detached: true });
    const wait = setTimeout(() => {
      child.unref();
      resolve(true);
    }, 3000);
    child.on("error", () => {
      clearTimeout(wait);
      resolve(false);
    });
    child.on("exit", (code) => {
      clearTimeout(wait);
      resolve(code === 0);
    });
  });
}

async function call(url, init) {
  const response = await fetch(url, init);
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Unexpected response (${response.status}): ${text.slice(0, 200)}`);
  }
  return { response, data };
}

/**
 * The key a saved draft handed over, kept for its host, and Nootles' MCP server
 * added to the agent that published it — so the key goes from the server to this
 * machine without ever being printed into a conversation.
 */
async function connect(host, mcp, agent) {
  await writeSecret(KEY_PATH, { host, url: mcp.url, key: mcp.key, savedAt: Date.now() });
  try {
    if (agent === "codex") await connectCodex(mcp);
    else if (agent === "cursor") await connectCursor(mcp);
    else {
      await run("claude", ["mcp", "remove", "nootles", "-s", "user"]).catch(() => {});
      await run("claude", [
        "mcp", "add", "--transport", "http", "-s", "user", "nootles", mcp.url,
        "--header", `Authorization: Bearer ${mcp.key}`,
      ]);
    }
    return "connected";
  } catch (error) {
    return `saved in ${KEY_PATH}; could not connect ${agent}: ${error.message}`;
  }
}

/** Codex's own config.toml, its `[mcp_servers.nootles]` table (and any table under it) replaced. */
async function connectCodex(mcp) {
  const path = join(process.env.CODEX_HOME || join(homedir(), ".codex"), "config.toml");
  const lines = (await readFile(path, "utf8").catch(() => "")).split("\n");
  const kept = [];
  let ours = false;
  for (const line of lines) {
    const table = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
    if (table) ours = /^mcp_servers\.("?)nootles\1(\.|$)/.test(table[1]);
    if (!ours) kept.push(line);
  }
  const body = kept.join("\n").replace(/\n*$/, "");
  const table = [
    "[mcp_servers.nootles]",
    `url = ${JSON.stringify(mcp.url)}`,
    `http_headers = { "Authorization" = ${JSON.stringify(`Bearer ${mcp.key}`)} }`,
  ].join("\n");
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${body ? `${body}\n\n` : ""}${table}\n`, { mode: 0o600 });
}

/** Cursor's user-level mcp.json, its `nootles` server set and every other entry kept. */
async function connectCursor(mcp) {
  const path = join(homedir(), ".cursor", "mcp.json");
  const text = await readFile(path, "utf8").catch(() => null);
  const config = text === null ? {} : JSON.parse(text);
  config.mcpServers = { ...config.mcpServers, nootles: { url: mcp.url, headers: { Authorization: `Bearer ${mcp.key}` } } };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

/** A Chrome-family browser to render with: CHROME_PATH, else the usual places. */
function findChrome() {
  const named = process.env.CHROME_PATH;
  if (named && existsSync(named)) return named;
  const places =
    process.platform === "darwin"
      ? ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"].map(
          (app) => `/Applications/${app}.app/Contents/MacOS/${app}`,
        )
      : process.platform === "win32"
        ? [
            `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
            `${process.env["PROGRAMFILES(X86)"]}\\Microsoft\\Edge\\Application\\msedge.exe`,
          ]
        : ["/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge"];
  return places.find((place) => existsSync(place)) ?? null;
}

/** The few DevTools calls `look` needs, over the page's own socket. */
function devtools(socketUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(socketUrl);
    const waiting = new Map();
    let next = 0;
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      const call = waiting.get(message.id);
      if (!call) return;
      waiting.delete(message.id);
      if (message.error) call.reject(new Error(message.error.message));
      else call.resolve(message.result);
    };
    socket.onerror = () => reject(new Error("Could not reach the headless browser."));
    socket.onopen = () =>
      resolve({
        send: (method, params = {}) =>
          new Promise((ok, fail) => {
            const id = ++next;
            waiting.set(id, { resolve: ok, reject: fail });
            socket.send(JSON.stringify({ id, method, params }));
          }),
        close: () => socket.close(),
      });
  });
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The draft drawn as a person sees it, one PNG per diagram (a document page)
 * or per frame (a canvas page), for the model to look at what it made — words
 * that wrap, a frame that clips, a row that crowds — the way a browser preview
 * shows anyone writing HTML. The app's own controls are hidden from the shots.
 */
async function look(url) {
  if (typeof WebSocket === "undefined") throw new Error("--look needs Node 22 or later.");
  const chrome = findChrome();
  if (!chrome) throw new Error("--look needs Chrome (or Chromium, Edge, Brave); set CHROME_PATH to use another.");
  const profile = join(tmpdir(), `nootles-look-profile-${process.pid}`);
  const browser = spawn(
    chrome,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--window-size=1440,1000",
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  try {
    const port = await new Promise((resolve, reject) => {
      let said = "";
      const fail = setTimeout(() => reject(new Error("The headless browser did not start.")), 20000);
      browser.stderr.on("data", (chunk) => {
        said += chunk;
        const found = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(said);
        if (found) {
          clearTimeout(fail);
          resolve(found[1]);
        }
      });
      browser.on("exit", () => reject(new Error("The headless browser stopped before it started.")));
    });
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const tab = targets.find((target) => target.type === "page");
    const page = await devtools(tab.webSocketDebuggerUrl);
    const evaluate = async (expression) =>
      (await page.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
    const size = (width, height) =>
      page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await size(1440, 1000);
    await page.send("Page.navigate", { url });

    // Drawn: the page's blocks are in, nothing is still a skeleton, and the fonts are loaded.
    const deadline = Date.now() + 45000;
    for (;;) {
      const ready = await evaluate(
        `document.fonts.status === "loaded" && !!document.querySelector(".ProseMirror") && !document.querySelector("[aria-busy=true], .nt-skeleton")`,
      ).catch(() => false);
      if (ready) break;
      if (Date.now() > deadline) throw new Error("The draft did not finish loading.");
      await pause(500);
    }
    await pause(1500);
    await evaluate(`(() => {
      const style = document.createElement("style");
      style.textContent = ".nt-corner, .nt-format-bar, .nt-chat-card, .nt-chat-bubble, .nt-toolbar-dock, .nt-rail-float, nextjs-portal { display: none !important }";
      document.head.append(style);
    })()`);

    const out = join(tmpdir(), `nootles-look-${Date.now()}`);
    await mkdir(out, { recursive: true });
    const shots = [];
    const shoot = async (name, clip, of) => {
      const { data } = await page.send("Page.captureScreenshot", {
        format: "png",
        ...(clip ? { clip: { ...clip, scale: 1 } } : {}),
      });
      const path = join(out, `${name}.png`);
      await writeFile(path, Buffer.from(data, "base64"));
      shots.push({ path, of });
    };
    const rects = (selector) =>
      evaluate(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height, scale: el.offsetWidth ? r.width / el.offsetWidth : 1,
          name: el.dataset.name || el.dataset.id || "" };
      })`);
    const fit = async () => {
      for (const type of ["keyDown", "keyUp"]) {
        await page.send("Input.dispatchKeyEvent", {
          type, modifiers: 8, key: "!", code: "Digit1", windowsVirtualKeyCode: 49,
        });
      }
      await pause(900);
    };

    if (await evaluate(`!!document.querySelector(".nt-canvas-board")`)) {
      // A board: fit it, then widen the window until a fit is close to life size, so each frame reads as drawn.
      const frames = ".nt-canvas-board .nt-canvas-scene > .nt-node";
      await fit();
      const first = await rects(frames);
      const scale = Math.min(1, ...first.map((frame) => frame.scale));
      if (scale < 0.98) {
        await size(Math.min(5000, Math.ceil(1440 / scale)), Math.min(5000, Math.ceil(1000 / scale)));
        await pause(600);
        await fit();
      }
      await shoot("board", null, "the whole board");
      for (const [i, frame] of (await rects(frames)).entries()) {
        await shoot(`frame-${i + 1}`, frame, `frame "${frame.name}"`);
      }
    } else {
      // A document: each diagram in turn, scrolled into view and taken at its band.
      const count = await evaluate(`document.querySelectorAll(".nt-canvas:not(.nt-canvas-board)").length`);
      for (let i = 0; i < count; i++) {
        await evaluate(
          `document.querySelectorAll(".nt-canvas:not(.nt-canvas-board)")[${i}].scrollIntoView({ block: "start" })`,
        );
        await pause(500);
        const rect = (await rects(".nt-canvas:not(.nt-canvas-board)"))[i];
        await shoot(`diagram-${i + 1}`, rect, `diagram ${i + 1} of ${count}`);
      }
    }
    page.close();
    return shots;
  } finally {
    browser.kill();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.agent !== undefined && !["claude", "codex", "cursor"].includes(args.agent)) {
    throw new Error(`Unknown --agent: ${args.agent}`);
  }
  const detected = agentOf();
  /** The agent --status connects: the one named, else the one running this, else Claude Code. */
  const connectTo = args.agent ?? (detected === "other" ? "claude" : detected);
  const host = args.endpoint.replace(/\/+$/, "").replace(/\/drafts$/, "");
  const endpoint = `${host}/drafts`;

  if (args.grammar) {
    const response = await fetch(`${endpoint}/grammar${args.examples ? "?examples=1" : ""}`);
    if (!response.ok) throw new Error(`Could not fetch the grammar (${response.status}).`);
    process.stdout.write(await response.text());
    return;
  }

  if (args.show) {
    const editToken = await editTokenFor(args.show, args.editToken);
    const { response, data } = await call(`${endpoint}?token=${encodeURIComponent(args.show)}`, {
      headers: { authorization: `Bearer ${editToken}` },
    });
    if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
    const url = data.claimed ? data.pageUrl : data.url;
    console.log(JSON.stringify({ url, opened: await openInBrowser(url) }, null, 2));
    return;
  }

  if (args.look === true) {
    // A page with no draft to open — one in the user's account — looked at through a preview of the same HTML.
    const content = args.file ? await readFile(args.file, "utf8") : await readStdin();
    if (!content.trim()) throw new Error("No NML HTML content provided via --file or stdin.");
    const { response, data } = await call(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, preview: true, ...(args.kind !== undefined ? { kind: args.kind } : {}) }),
    });
    if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
    console.log(JSON.stringify({ shots: await look(data.url) }, null, 2));
    return;
  }

  if (args.look) {
    const editToken = await editTokenFor(args.look, args.editToken);
    const { response, data } = await call(`${endpoint}?token=${encodeURIComponent(args.look)}`, {
      headers: { authorization: `Bearer ${editToken}` },
    });
    if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
    if (data.claimed) throw new Error("This draft has been saved; look at it in the user's account instead.");
    const url = args.page ? `${data.url}?page=${encodeURIComponent(args.page)}` : data.url;
    const shots = await look(url);
    console.log(JSON.stringify({ shots }, null, 2));
    return;
  }

  if (args.status) {
    const editToken = await editTokenFor(args.status, args.editToken);
    const deadline = Date.now() + 15 * 60 * 1000;
    for (;;) {
      const { response, data } = await call(`${endpoint}?token=${encodeURIComponent(args.status)}`, {
        headers: { authorization: `Bearer ${editToken}` },
      });
      if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
      if (data.claimed || !args.wait || Date.now() > deadline) {
        const mcp = data.mcp ? await connect(host, data.mcp, connectTo) : undefined;
        const pages = (data.pages ?? []).map((p) => ({ pageId: p.pageId, title: p.title, kind: p.kind ?? "doc", pageUrl: p.pageUrl }));
        console.log(JSON.stringify({ url: data.url, claimed: data.claimed, pageUrl: data.pageUrl, pages, ...(mcp ? { mcp } : {}) }, null, 2));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }

  const content = args.file ? await readFile(args.file, "utf8") : await readStdin();
  if (!content.trim()) throw new Error("No NML HTML content provided via --file or stdin.");
  const payload = {
    ...(args.title !== undefined ? { title: args.title } : {}),
    ...(args.kind !== undefined ? { kind: args.kind } : {}),
    content,
  };
  /** The project's own name, which only a new draft or project takes. */
  const project = args.project !== undefined ? { project: args.project } : {};
  const who = await caller(args.agent ?? detected);

  if (args.addTo) {
    const editToken = await editTokenFor(args.addTo, args.editToken);
    const { response, data } = await call(`${endpoint}/pages`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${editToken}` },
      body: JSON.stringify({ ...payload, token: args.addTo }),
    });
    if (response.status === 409 && data.claimed) {
      console.log(JSON.stringify({ claimed: true, pageUrl: data.pageUrl, error: data.error }, null, 2));
      process.exit(2);
    }
    if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
    console.log(JSON.stringify({ url: data.url, pageId: data.pageId, pageUrl: data.pageUrl }, null, 2));
    return;
  }

  if (args.update) {
    const editToken = await editTokenFor(args.update, args.editToken);
    const { response, data } = await call(endpoint, {
      method: "PUT",
      headers: { "content-type": "application/json", authorization: `Bearer ${editToken}` },
      body: JSON.stringify({ ...payload, token: args.update, ...(args.page ? { page: args.page } : {}) }),
    });
    if (response.status === 409 && data.claimed) {
      // Saved to an account: the draft is closed, and the page lives on at pageUrl, through MCP.
      console.log(JSON.stringify({ claimed: true, pageUrl: data.pageUrl, error: data.error }, null, 2));
      process.exit(2);
    }
    if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
    console.log(JSON.stringify({ url: data.url, token: data.token, pageUrl: data.pageUrl, revision: data.revision }, null, 2));
    return;
  }

  // Connected by a saved draft: publish into that account, unless a draft is asked for.
  const held = args.draft ? null : await readJson(KEY_PATH);
  if (held?.host === host && held.key) {
    const { response, data } = await call(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${held.key}` },
      body: JSON.stringify({ ...payload, ...project, ...who }),
    });
    if (response.ok) {
      const opened = args.open ? await openInBrowser(data.pageUrl) : false;
      console.log(JSON.stringify({ owned: true, pageUrl: data.pageUrl, opened }, null, 2));
      return;
    }
    if (response.status !== 401 && response.status !== 403) {
      throw new Error(data.error || `Request failed with status ${response.status}`);
    }
    // Disconnected in Settings → Agents: the key is spent, and this is a draft again.
    await rm(KEY_PATH, { force: true });
  }

  const { response, data } = await call(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, ...project, ...who }),
  });
  if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
  await saveEditToken(data.token, data.editToken, data.pageUrl);
  const opened = args.open ? await openInBrowser(data.url) : false;
  console.log(JSON.stringify({ url: data.url, token: data.token, pageUrl: data.pageUrl, expiresAt: data.expiresAt, opened }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
