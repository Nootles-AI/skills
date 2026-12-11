# Nootles for Claude Code, Codex and Cursor

Ask your coding agent for an architecture doc, a flowchart, a UI mockup, a trip plan or a budget, and get back a link to a real, editable Nootles project. No account is needed to open it, edit it or pass it on.

- **Documents** with headings, lists, toggles, code, math, maps, music, albums and video
- **Diagrams and flowcharts**, drawn as editable shapes on the page
- **Canvas boards** for mockups and wide layouts
- **Spreadsheets** with real formulas

When you want to keep it, **Save and share** in Nootles signs you in and moves the project into your account. To let the agent keep editing it there, the skill adds the Nootles MCP server to your agent; you sign in to it, and Nootles asks you whether to allow it.

## Install

### Claude Code

```
/plugin marketplace add Nootles-AI/skills
/plugin install nootles@nootles
```

Updates come from this repository. Claude Code doesn't auto-update third-party plugins by default: turn it on for the `nootles` marketplace under `/plugin` → **Marketplaces**, or run `claude plugin update nootles@nootles` now and then.

Then ask for something visual, like *"make me an architecture doc for our auth flow, with a diagram"*.

### Codex

```bash
npx skills add Nootles-AI/skills --skill nootles -g -a codex -y
```

This puts the skill in `~/.agents/skills/nootles`, where Codex finds it. Start a new session, check it's listed under `/skills`, then ask for something visual. Codex's sandbox keeps commands off the network by default, so it asks before the skill's script reaches Nootles; allow it.

### Cursor

```bash
npx skills add Nootles-AI/skills --skill nootles -g -a cursor -y
```

Cursor reads skills from `~/.agents/skills` too. Skills run in Agent mode: start a new Agent chat and ask for something visual. Run `npx skills update` now and then for updates.

### Without an installer

Copy the skill folder into your agent's skills directory: `~/.claude/skills` for Claude Code (use `plugins/nootles/skills/nootles`), `~/.agents/skills` for Codex, `~/.cursor/skills` for Cursor (use `skills/nootles` for both):

```bash
git clone --depth 1 https://github.com/Nootles-AI/skills.git /tmp/nootles-skill
mkdir -p ~/.agents/skills && cp -R /tmp/nootles-skill/skills/nootles ~/.agents/skills/nootles
```

## What it does on your machine

The skill runs one script, `scripts/publish.mjs` (Node 18 or later, no dependencies). It:

- sends the page the agent wrote to `https://hooks.nootles.com/drafts`, and opens the new draft in your default browser (not over SSH, in CI or with no display; `--no-open` turns it off);
- keeps each draft's edit token in `~/.config/nootles/draft-tokens.json`;
- fetches Nootles' drawing grammar from `https://hooks.nootles.com/drafts/grammar` before drawing;
- to check its own drawings, renders a draft in headless Chrome (Chrome, Chromium, Edge or Brave; Node 22 or later) and saves screenshots to your temp folder, which the agent then reads;
- once you save a draft, adds the Nootles MCP server to your agent, with no key: `claude mcp add` in Claude Code, `[mcp_servers.nootles]` in `~/.codex/config.toml` in Codex, `mcpServers.nootles` in `~/.cursor/mcp.json` in Cursor. It reaches your account only after you sign in to it and allow it on Nootles' own page, and you can disconnect it at any time under **Settings → Agents**. It never holds a key to your account itself: an entry that an older version set up with a key is replaced, and `~/.config/nootles/mcp-key.json` is deleted.

Drafts nobody saves are deleted after 14 days.

### Usage counts

So Nootles can count how many people use the skill, each new page it publishes carries a random id made once for your machine (kept in `~/.config/nootles/install.json`) and the agent's name (Claude Code, Codex or Cursor). Nothing else about you or your machine is sent. Set `DO_NOT_TRACK=1` or `NOOTLES_TELEMETRY=0` to leave both out. A draft opened in the browser is measured as the Nootles app measures any visit, session replay included.

## Updates

This repository is published automatically from the Nootles app's own source, so the skill always matches what the app understands. Changes made here directly are overwritten by the next release.

© Nootles. All rights reserved.
