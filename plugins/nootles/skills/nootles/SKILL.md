---
name: nootles
description: Generate rich, interactive ephemeral Nootles documents, diagrams, canvas boards, and spreadsheets without requiring an account. Use when the user wants a visual architecture doc, system diagram, flowchart, UI mockup, interactive canvas, structured spec, trip or event plan, or spreadsheet they can open, edit, and optionally save or share in Nootles.
---

# Nootles Artifact Skill

Publish an interactive, editable Nootles project and hand the user a link. It opens as a
one-page project in the full Nootles workspace, with no account needed to read or edit: whoever
has the link edits the same live page. The user signs in only when they choose to **Save**,
**Share**, or ask the **Nootles assistant**, and the project becomes theirs.

A Nootles page is not a Markdown file. It mixes prose, live diagrams, app mockups, maps, music,
video, photo albums, toggles, checklists, code, math and spreadsheets, all in one editable surface.
Use that range. A page that is only headings and bullets wastes the medium.

## Publishing

1. Write the page body as **NML HTML** (grammar below).
2. Pipe it into `${CLAUDE_SKILL_DIR}/scripts/publish.mjs` (the script beside this file), or write it to a temporary file and pass `--file`:

```bash
node "${CLAUDE_SKILL_DIR}/scripts/publish.mjs" --title "Auth Architecture" --kind doc <<'EOF'
<p>How a request is authenticated, from the browser to the services behind the gateway.</p>
<h2>The flow</h2>
<nt-diagram style="min-height: 200px">…</nt-diagram>
EOF
```

3. The script prints `{ "url", "token", "pageUrl", "expiresAt" }` and remembers the draft's edit
   token on this machine. (Once a saved draft has connected this machine, it prints
   `{ "owned": true, "pageUrl" }` instead; see "Once connected".)
4. Give the user the `url`. To revise the same draft, publish the whole body again with
   `--update <token>`. Only what you changed since your last publish lands: anything the user
   edited in the meantime stays, and a tab they have open shows the revision as it arrives.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/publish.mjs" --update <token> --title "Auth Architecture" --file /tmp/draft.html
```

`--kind` is `doc` (default), `canvas` (the page is one infinite board), or `sheet` (a spreadsheet).
An unsaved draft lasts 14 days from its last publish.

### More than one page

A draft is a project, and it can hold more pages. Add one when the work genuinely splits:
- a **sheet** for numbers that compute (the budget behind a plan, a comparison table with
  formulas);
- a **canvas** for a large diagram or a set of app screens that wants an infinite board;
- a second **document** for a separate concern (an appendix, a runbook, meeting notes).

Keep them in the same draft only when they belong to the same project. Something unrelated is a
new draft. Don't split one coherent page just to have more pages.

```bash
node "${CLAUDE_SKILL_DIR}/scripts/publish.mjs" --add-to <token> --kind sheet --title "Budget" --file /tmp/budget.html
```

It prints `{ "pageId", "pageUrl" }`. The new page appears in the user's open tab, and once a draft
has more than one page its sidebar opens to show them. Revise any page with
`--update <token> --page <pageId>` (without `--page`, `--update` revises the first page).
`--status <token>` lists every page, including any the user added.

### After the user saves it

When the user saves the draft (**Save and share**, or asking the Nootles assistant), it becomes a
project in their own account: the same page, at the same `pageUrl`. The save also gives the Claude
that published it a connection to that account.

1. Run `node "${CLAUDE_SKILL_DIR}/scripts/publish.mjs" --status <token> --wait`. It waits until the draft is saved, then
   connects the **Nootles MCP server** to Claude Code by itself (`claude mcp add`, user scope) with a
   key for the account. The key goes from Nootles to this machine without being printed. The output
   says `"mcp": "connected"`.
2. The `nootles` MCP tools load in the next session, or right away through `/mcp`. If they don't
   appear, ask the user to run `/mcp`.
3. Keep editing the saved page with `read_doc` and `edit_doc`, passing the `pageUrl` as `doc`. An MCP
   edit arrives as a proposal the user keeps or discards in Nootles; say so when you make one.
   `--update` on a saved draft answers `"claimed": true` and changes nothing.

### Once connected

From then on, `publish.mjs` publishes **straight into the user's account**: the same command and
the same HTML, but the output is `{ "owned": true, "pageUrl" }`, a real project with no draft to
save. Give the user the `pageUrl`. Revise it through MCP (`read_doc`, `edit_doc`), not `--update`.
It counts against their plan's project limit; if that's reached, say so. `--draft` publishes a draft
anyway. If the user disconnects Claude in Settings → Agents, `publish.mjs` notices and goes back to
drafts.

### The title is `--title`, never the body

The page title is drawn from `--title`, above the body. **Do not start the body with an `<h1>`
that repeats it**, or the reader sees the title twice. Open with a sentence or two that says what
the page is, then use `<h2>` for sections and `<h3>` below them. Use `<h1>` only for a top-level
part of a very long page.

## Make it visual

Reach for a picture wherever one explains better than words:

- **Flowcharts** for processes, decisions, user journeys and state machines.
- **Architecture and system diagrams** for services, data flow and dependencies.
- **UI mockups** for screens, components and onboarding flows: real-looking app screens built
  with flex layouts, not grey boxes.
- **Timelines, org charts, comparisons, mind maps and sketches**. Anything with a shape.

A good page usually has at least one diagram. Make each one look designed: aligned, evenly
spaced, consistently styled and legible at a glance. Never draw with ASCII characters.

## Show what Nootles can hold, where it fits

Nootles has blocks most tools don't. Use them when the content calls for them, and don't force
them in:

| When the page involves… | Use |
| --- | --- |
| places: a trip, an offsite, venues, an office move | `<nt-location>` place cards with a live map |
| music: a playlist, a launch party, a mood or reference track | `<audio>` (a Spotify, Apple Music or SoundCloud player) |
| a talk, a demo, a tutorial or reference video | `<video>` (a YouTube or Vimeo player) |
| photos: mood boards, inspiration, a product gallery | `<nt-album>` (a photo grid) or a single `<img>` |
| details the reader may skip: FAQs, appendices, open questions | `<details>` toggles |
| tasks, checklists, trackers | a checklist, or `<nt-check>` boxes in a table |
| numbers that compute: budgets, estimates, forecasts | a sheet (`--kind sheet`) with live formulas |
| formulas, code | `<nt-math-block>`, `<nt-code-block>` |

A trip plan with place cards on a map and a playlist for the drive, or a design brief with a
mood-board album and a mockup, shows off what a static doc cannot.

**Every URL and coordinate must be real.** You have no catalogue of track ids, video ids, photo
URLs or coordinates, so a value written from memory is almost always a page that doesn't exist,
and it shows up broken in front of the reader. Look each one up (web search, or a page you can
fetch) and copy it exactly as found. If you can't verify one, leave that block out rather than
guess.

## Document grammar (`--kind doc`)

You may omit `<nt-document>`; bare blocks are wrapped for you. These are the only blocks: any
other element (`<aside>`, `<figure>`, `<dl>`, a callout `<div>`) is discarded, and so is text that
isn't inside one of them.

```html
<p>Prose with <strong>bold</strong>, <em>italic</em>, <u>underline</u>, <s>struck</s>,
  <code>inline code</code>, <a href="https://example.com">a link</a> and <nt-math>E = mc^2</nt-math>.</p>
<h2>Section</h2>
<h3>Subsection</h3>
<ul><li>Bullets</li></ul>
<ol><li>Steps</li></ol>
<ul data-kind="check"><li>To do</li><li checked="true">Done</li></ul>
<blockquote>One line of quoted text.</blockquote>
<hr>
<details><summary>A toggle</summary><p>Folded content: any blocks.</p></details>
<table>
  <tr><th>Task</th><th>Owner</th><th>Done</th></tr>
  <tr><td>Draft</td><td>Sam</td><td><nt-check checked="true"></nt-check></td></tr>
</table>
<nt-code-block language="typescript">const token = await getToken();</nt-code-block>
<nt-math-block><nt-math-line>\sum_{i=1}^{n} x_i</nt-math-line></nt-math-block>
```

- A `<blockquote>` or a `<summary>` holds one line of inline text.
- A to-do list is `<ul data-kind="check">`, with `checked="true"` on each finished item. Inside
  a table cell or a sentence, a box to tick is `<nt-check></nt-check>` (`<nt-check checked="true"></nt-check>` when ticked).
  Never use ☐ or ☑ characters: they look right and never tick.
- A table cell holds inline text, or one `<p>` per line.
- In inline `<code>` and `<nt-math>`, write `<` as `&lt;` and `&` as `&amp;`. Code blocks need no
  escaping.

### Media and places

Each is a block of its own, never inside a `<p>`.

```html
<img src="https://…/photo.jpg" alt="What it shows">

<nt-album cols="3">
  <img src="https://…/one.jpg">
  <img src="https://…/two.jpg">
  <img src="https://…/three.jpg">
</nt-album>

<audio src="https://open.spotify.com/track/…" title="Song — Artist"></audio>

<video src="https://www.youtube.com/watch?v=…" title="Talk title — Speaker"></video>

<nt-location name="Ferry Building" address="1 Ferry Building, San Francisco, CA" at="37.7955,-122.3937">
  <note>Why this place, in your own words.</note>
</nt-location>
```

- `<audio>`: a track's page on Spotify, Apple Music or SoundCloud, or a direct audio file URL.
  Always say in `title` what is playing.
- `<video>`: a YouTube or Vimeo page, or a direct video file URL.
- `<nt-location>`: `at` is `latitude,longitude`. The card draws a map there, beside the name,
  the address and your note. Write a card per place, with a line of prose between cards saying
  why each is there.
- `<nt-album>`: two or more direct image URLs, in a grid of `cols` columns.

## Diagrams

A diagram is plain HTML and CSS, laid out by the browser exactly as a web page is, and every
part of it stays an editable shape: selectable, restylable and draggable.

- On a document page, the root is `<nt-diagram style="min-height: 320px">`: a band 720px wide,
  in the text's column. Keep every box between left 0 and 720px. Nothing is wide: a drawing that
  reaches past 720px is scaled down, words and all, until it fits. Leave 24px above the first box.
- On a canvas page (`--kind canvas`), the root is `<nt-board>`: an infinite board with no width
  or height. Place frames anywhere, 100px apart.

### Elements

- `<div>`: every box: a rectangle, a card, a group, a frame, a row of things.
- `<img src="…" style="…; object-fit: cover">`: a picture.
- `<svg>`: a drawn shape or an icon (see Drawing).
- `<nt-edge data-id="e1" from="a" to="b">label</nt-edge>`: a connector between two boxes,
  routed and re-routed automatically. Write edges after the boxes, and join only ids that exist.
  `data-from-side` and `data-to-side` (`top`, `right`, `bottom`, `left`) pin which side it uses.

Every element carries a unique `data-id`. All appearance is inline `style`: no classes, no
scripts, no `<style>` except for `@keyframes`.

### Placement and layout

- A box placed freely states `position: absolute; left; top; width; height` in px from its
  parent (or from the root).
- A box with `display: flex` or `display: grid` lays out its own children: they state no
  position, only a size if they need one. Use `gap`, `padding`, `align-items`,
  `justify-content`, `flex: 1 0 0` (fill), `grid-template-columns` and the rest as in CSS.
- Use flex or grid whenever things are evenly spaced: rows, columns, cards, an app's screen.
  Use `left`/`top` where the arrangement is the meaning, as in a flowchart.
- `<div data-frame data-name="Home" style="…; overflow: hidden">` marks a place rather than a
  shape: a phone screen, an artboard, a slide.
- `data-name` names a box in the layers panel. Name frames and anything important.

### Words belong to the box

A box's words are its own content: `<div data-id="s1" style="…">Order received</div>`. Centre
them with `display: flex; align-items: center; justify-content: center`. Never lay a box of words
over an empty box. Inside a box, use `b`, `i`, `u`, `span style`, `p`, `ul`/`li`, `br`.
Typography is CSS: `font-family` (any Google font loads by name), `font-size`, `font-weight`,
`line-height`, `letter-spacing`, `text-transform`.

### Shapes a box can't be

```html
<div data-id="o1" data-shape="ellipse" style="…">Start</div>
<div data-id="d1" data-shape="polygon" data-sides="4" style="…">In stock?</div>
```

A 4-sided polygon is the diamond for a flowchart's decisions, 3 sides is a triangle and 6 a
hexagon. Paint them with `background` and `border` like any box. There are also
`data-shape="star" data-points="5"` and `data-shape="arc" data-start="0" data-sweep="270" data-inner="0.6"`
(a pie or a donut).

### Drawing

Reach for a box first. Draw with an inline `<svg>` what boxes can't be: a curve, an icon, a
logo, a silhouette, a chart line. Use one svg per thing you can name, placed like a box and
drawn in its viewBox:

```html
<svg data-id="p1" viewBox="0 0 80 30" style="position: absolute; left: 120px; top: 70px; width: 80px; height: 30px; fill: none; stroke: #2b2b28; stroke-width: 2; stroke-linecap: round"><path d="M 0 30 C 20 -10 60 -10 80 30"/></svg>
```

An arrow that points at something (rather than joining two boxes) is an svg with no height and
`data-end-cap="line-arrow"`, turned with `transform: rotate(…)`. An svg holds no words: put a
caption in a box beside it.

### Effects and motion

`box-shadow`, `filter: blur()`, `backdrop-filter: blur()`, gradients in `background`, and
`border-radius` all work as in CSS. Animate with ordinary `@keyframes` in a `<style>` and an
`animation` on each moving shape, inside a frame. It plays in the editor.

### The look

What the user asked for wins. If they name a brand, a product or dark mode, build that, and put
the surface colour on the root. Otherwise, work neutral, flat and quiet:

- Neutral box: `background: #f2f2f0; border: 1px solid #d8d8d4; border-radius: 10px; color: #2b2b28; font-size: 13px`.
- Surfaces are `#ffffff`, lines `#d8d8d4`, text `#2b2b28`.
- Labels are 12–13px. Headings in a mockup can be larger.
- A label stays on one line unless you mean it to wrap. Give its box room: at least
  0.62 × font-size × the label's characters, plus its horizontal padding, plus 24px. At 13px that is
  about 8px a character: "Backorder and notify" (20 characters) needs a box 184px wide or more. When
  a label would be longer than its box can be, shorten the label, not the box.
- Give each diagram one accent colour at most, used for meaning (the happy path, the new
  service), not decoration.
- Align to a grid, keep spacing consistent (8px steps), keep 40px between unrelated things,
  and size boxes to their words.

### Example: a flowchart

```html
<nt-diagram style="min-height: 330px">
  <div data-id="start" data-shape="ellipse" style="position: absolute; left: 270px; top: 24px; width: 180px; height: 44px; background: #2b2b28; color: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 500">Order placed</div>
  <div data-id="check" data-shape="polygon" data-sides="4" style="position: absolute; left: 290px; top: 104px; width: 140px; height: 84px; background: #ffffff; border: 1px solid #d8d8d4; display: flex; align-items: center; justify-content: center; font-size: 13px; color: #2b2b28">In stock?</div>
  <div data-id="ship" style="position: absolute; left: 80px; top: 236px; width: 180px; height: 52px; background: #e8f1ea; border: 1px solid #b9d3bf; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 13px; color: #2b2b28">Ship today</div>
  <div data-id="back" style="position: absolute; left: 460px; top: 236px; width: 200px; height: 52px; background: #f2f2f0; border: 1px solid #d8d8d4; border-radius: 10px; display: flex; align-items: center; justify-content: center; font-size: 13px; color: #2b2b28">Backorder and notify</div>
  <nt-edge data-id="e1" from="start" to="check"></nt-edge>
  <nt-edge data-id="e2" from="check" to="ship" data-from-side="left" data-to-side="top">Yes</nt-edge>
  <nt-edge data-id="e3" from="check" to="back" data-from-side="right" data-to-side="top">No</nt-edge>
</nt-diagram>
```

### Example: an app mockup

A phone screen is a frame laid out with flex, so its contents stay aligned when edited:

```html
<nt-diagram style="min-height: 560px">
  <div data-id="phone" data-frame data-name="Home" style="position: absolute; left: 200px; top: 24px; width: 320px; height: 520px; background: #ffffff; border: 1px solid #d8d8d4; border-radius: 28px; overflow: hidden; display: flex; flex-direction: column; gap: 16px; padding: 28px 20px; box-shadow: 0 12px 32px rgba(0,0,0,0.08)">
    <div data-id="greet" data-name="Greeting" style="font-size: 22px; font-weight: 600; color: #2b2b28">Good morning, Ada</div>
    <div data-id="card" data-name="Balance card" style="height: 120px; border-radius: 16px; background: linear-gradient(135deg, #2b2b28 0%, #4a4a44 100%); color: #ffffff; display: flex; flex-direction: column; justify-content: space-between; padding: 18px">
      <div data-id="cardLabel" style="font-size: 12px; opacity: 0.7">Balance</div>
      <div data-id="cardValue" style="font-size: 28px; font-weight: 600">$4,280.00</div>
    </div>
    <div data-id="row" data-name="Actions" style="display: flex; gap: 12px">
      <div data-id="send" style="flex: 1 0 0; height: 44px; border-radius: 12px; background: #f2f2f0; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 500; color: #2b2b28">Send</div>
      <div data-id="request" style="flex: 1 0 0; height: 44px; border-radius: 12px; background: #f2f2f0; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 500; color: #2b2b28">Request</div>
    </div>
    <div data-id="recentTitle" style="margin-top: 8px; font-size: 13px; font-weight: 600; color: #2b2b28">Recent</div>
    <div data-id="list" data-name="Transactions" style="display: flex; flex-direction: column">
      <div data-id="tx1" style="display: flex; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid #ececea; font-size: 13px; color: #2b2b28"><span>Coffee Lab</span><span>−$4.50</span></div>
      <div data-id="tx2" style="display: flex; justify-content: space-between; padding: 12px 0; border-bottom: 1px solid #ececea; font-size: 13px; color: #2b2b28"><span>Salary</span><span>+$3,200.00</span></div>
      <div data-id="tx3" style="display: flex; justify-content: space-between; padding: 12px 0; font-size: 13px; color: #2b2b28"><span>Metro card</span><span>−$30.00</span></div>
    </div>
  </div>
</nt-diagram>
```

On a canvas page, put several screens side by side on the `<nt-board>`, 100px apart, each a
`data-frame` with `data-name`, so the whole flow reads left to right.

## Spreadsheets (`--kind sheet`)

Each tab is a `<table sheet="Tab Name">` holding literal inputs or Excel-style A1 formulas:

```html
<table sheet="Budget">
  <tr><th>Item</th><th>Monthly</th><th>Annual</th></tr>
  <tr><td>Hosting</td><td>120</td><td>=B2*12</td></tr>
  <tr><td>Database</td><td>85</td><td>=B3*12</td></tr>
  <tr><td>Total</td><td>=SUM(B2:B3)</td><td>=SUM(C2:C3)</td></tr>
</table>
```

## Configuration

The script publishes to `https://hooks.nootles.com` (Nootles' HTTP host). Set `NOOTLES_DRAFTS_URL`,
or pass `--endpoint <url>`, for another deployment, such as `http://127.0.0.1:<port>` for a local
backend.
