#!/usr/bin/env node

import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Nootles' HTTP host, where `/drafts` and `/mcp` live (not the app's own address). */
const DEFAULT_ENDPOINT = process.env.NOOTLES_DRAFTS_URL || "https://hooks.nootles.com";
const DIR = join(homedir(), ".config", "nootles");
const CACHE_PATH = join(DIR, "draft-tokens.json");
/** The MCP key a saved draft handed over: which host it is for, and the key. Never printed. */
const KEY_PATH = join(DIR, "mcp-key.json");

const USAGE = [
  "Usage: publish.mjs [--title <title>] [--kind doc|canvas|sheet] [--file <path>] [--draft] [--endpoint <url>] [--open]",
  "       publish.mjs --add-to <token> [--title <title>] [--kind doc|canvas|sheet] [--file <path>]",
  "       publish.mjs --update <token> [--page <pageId>] [--title <title>] [--file <path>]",
  "       publish.mjs --status <token> [--wait]",
  "",
  "Reads NML HTML from --file or stdin.",
  "Publishing prints { url, token, pageUrl } for a draft — or, once a saved draft has connected",
  "Nootles to this machine, { owned: true, pageUrl }: a real project in that account (--draft forces a draft).",
  "--add-to adds another page to the same draft (a sheet or a canvas beside a document) and prints { pageId, pageUrl }.",
  "--update revises the draft's first page, or the one --page names.",
  "--status prints { claimed, pageUrl, pages, mcp }. The first status after the user saves the draft connects",
  "the Nootles MCP server to Claude Code (`claude mcp add`, user scope) with a key for their account.",
  "--wait polls until the draft is saved (up to 15 minutes).",
].join("\n");

function parseArgs(argv) {
  const out = { endpoint: DEFAULT_ENDPOINT, open: false, wait: false, draft: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--title") out.title = argv[++i];
    else if (arg === "--kind") out.kind = argv[++i];
    else if (arg === "--file" || arg === "-f") out.file = argv[++i];
    else if (arg === "--update") out.update = argv[++i];
    else if (arg === "--add-to") out.addTo = argv[++i];
    else if (arg === "--page") out.page = argv[++i];
    else if (arg === "--status") out.status = argv[++i];
    else if (arg === "--edit-token") out.editToken = argv[++i];
    else if (arg === "--endpoint") out.endpoint = argv[++i];
    else if (arg === "--open") out.open = true;
    else if (arg === "--wait") out.wait = true;
    else if (arg === "--draft") out.draft = true;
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

function openInBrowser(url) {
  const cmd =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : ["xdg-open", [url]];
  execFile(cmd[0], cmd[1], () => {});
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
 * added to Claude Code with it — so the key goes from the server to this machine
 * without ever being printed into a conversation.
 */
async function connect(host, mcp) {
  await writeSecret(KEY_PATH, { host, url: mcp.url, key: mcp.key, savedAt: Date.now() });
  try {
    await run("claude", ["mcp", "remove", "nootles", "-s", "user"]).catch(() => {});
    await run("claude", [
      "mcp", "add", "--transport", "http", "-s", "user", "nootles", mcp.url,
      "--header", `Authorization: Bearer ${mcp.key}`,
    ]);
    return "connected";
  } catch {
    return `saved in ${KEY_PATH}; the claude CLI was not found to connect it`;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const host = args.endpoint.replace(/\/+$/, "").replace(/\/drafts$/, "");
  const endpoint = `${host}/drafts`;

  if (args.status) {
    const editToken = await editTokenFor(args.status, args.editToken);
    const deadline = Date.now() + 15 * 60 * 1000;
    for (;;) {
      const { response, data } = await call(`${endpoint}?token=${encodeURIComponent(args.status)}`, {
        headers: { authorization: `Bearer ${editToken}` },
      });
      if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
      if (data.claimed || !args.wait || Date.now() > deadline) {
        const mcp = data.mcp ? await connect(host, data.mcp) : undefined;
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
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      if (args.open) openInBrowser(data.pageUrl);
      console.log(JSON.stringify({ owned: true, pageUrl: data.pageUrl }, null, 2));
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
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(data.error || `Request failed with status ${response.status}`);
  await saveEditToken(data.token, data.editToken, data.pageUrl);
  if (args.open) openInBrowser(data.url);
  console.log(JSON.stringify({ url: data.url, token: data.token, pageUrl: data.pageUrl, expiresAt: data.expiresAt }, null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
