# Nootles for Claude

Ask Claude for an architecture doc, a flowchart, a UI mockup, a trip plan or a budget, and get back a link to a real, editable Nootles project. No account is needed to open it, edit it or pass it on.

- **Documents** with headings, lists, toggles, code, math, maps, music, albums and video
- **Diagrams and flowcharts**, drawn as editable shapes on the page
- **Canvas boards** for mockups and wide layouts
- **Spreadsheets** with real formulas

When you want to keep it, **Save and share** in Nootles signs you in and moves the project into your account. From then on, Claude publishes straight into your account through the Nootles MCP server, which the skill connects for you.

## Install

In Claude Code:

```
/plugin marketplace add Nootles-AI/claude
/plugin install nootles@nootles
```

Updates come from this repository. Claude Code doesn't auto-update third-party plugins by default: turn it on for the `nootles` marketplace under `/plugin` → **Marketplaces**, or run `claude plugin update nootles@nootles` now and then.

Then ask for something visual, like *"make me an architecture doc for our auth flow, with a diagram"*.

### Without the plugin system

Copy the skill folder into your skills directory:

```bash
git clone https://github.com/Nootles-AI/claude.git
cp -R claude/plugins/nootles/skills/nootles ~/.claude/skills/nootles
```

## What it does on your machine

The skill runs one script, `scripts/publish.mjs` (Node 18 or later, no dependencies). It:

- sends the page Claude wrote to `https://hooks.nootles.com/drafts`, and opens the new draft in your default browser (not over SSH, in CI or with no display; `--no-open` turns it off);
- keeps each draft's edit token in `~/.config/nootles/draft-tokens.json`;
- fetches Nootles' drawing grammar from `https://hooks.nootles.com/drafts/grammar` before drawing;
- to check its own drawings, renders a draft in headless Chrome (Chrome, Chromium, Edge or Brave; Node 22 or later) and saves screenshots to your temp folder, which Claude then reads;
- once you save a draft, stores a key for your account in `~/.config/nootles/mcp-key.json` and runs `claude mcp add` to connect the Nootles MCP server. You can disconnect it at any time in Nootles under **Settings → Agents**.

Drafts nobody saves are deleted after 14 days.

## Updates

This repository is published automatically from the Nootles app's own source, so the skill always matches what the app understands. Changes made here directly are overwritten by the next release.

© Nootles. All rights reserved.
