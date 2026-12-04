# Claude Wrapped: Hermes edition

A fork of [nateherkai/claude-wrapped](https://github.com/nateherkai/claude-wrapped) for people who use **Claude Code and [Hermes Agent](https://github.com/NousResearch/hermes-agent)**.

The original turns your Claude Code history into a Spotify Wrapped style story. This fork also reads your Hermes history, so the year covers both agents: **Side A** is Claude Code, **Side B** is Hermes, and **The Mix** puts them together. Each side gets its own numbers, and there are combined totals at the end.

## What the Hermes edition adds

- **Combined year.** A calendar colored by which agent you used each day, total hours with the overlap counted once, a two-color activity clock, combined genres, receipts, API-price value, and one personality for both.
- **Side A: Claude Code.** Top model, projects, toolbox, skills and connectors. These are the same numbers the original computes.
- **Side B: Hermes.** Which channels you talk to it on (desktop, Telegram, CLI...), voice notes and files you sent, scheduled cron runs and the hours they worked without you, subagents, top model, most-used skills, and how many skills you taught it.
- **Head to head.** Prompts, hours, active days, tool calls, words, tokens and value for each agent.
- **Share card with both sides.** Add `?redact=1` to the page URL to replace skill names with tool-call counts before you post it.
- **Russian receipts and genres.** Please, thanks, swearing, "you're wrong", "wow", and the use-case genres are matched in Russian as well as English. The scoring is shared, so this also applies to Claude Code.

If no Hermes history is found, or you pass `--no-hermes`, you get the original Claude-only Wrapped.

## Install

```
git clone https://github.com/whychesslove/claude-wrapped ~/.claude/skills/claude-wrapped
```

You need Node 18 or newer. Reading Hermes uses the built-in `node:sqlite` (Node 22.5+), or the `sqlite3` command-line tool on older Node.

## Run

In Claude Code, type `/claude-wrapped`. To run it without Claude:

```
node ~/.claude/skills/claude-wrapped/scripts/wrapped.mjs
```

Options added by the fork:

- `--hermes <dir>` sets where Hermes lives. The default is `$HERMES_HOME`, then `~/.hermes`. The default profile and every profile under `profiles/*/state.db` are read.
- `--no-hermes` builds the original Claude-only story.

When Hermes is found, the files are named `~/claude-wrapped/claude-hermes-wrapped-<year>.html` and `.json`, so a Claude-only Wrapped you made earlier is not overwritten.

## How Hermes is counted

- The scan reads `state.db` **read-only**. Nothing is uploaded or modified.
- **Your prompts** are user messages in your own sessions. Messages Hermes writes itself are left out: cron deliveries, background-task and delegation notices, model-switch notes, failed-turn notes, and compaction summaries. Auto-loaded skill preambles are removed and counted as a skill play. Telegram voice notes, mid-turn steers and attached files are counted separately.
- **Your hours** are wall-clock time in your own sessions, with gaps over 10 minutes cut, the same way Claude Code time is counted. Cron jobs and subagents count as time the agent worked, not as your time.
- **Tokens and models** come from Hermes's per-model usage log (chats, cron, subagents, background reviews). Older Hermes versions fall back to per-session totals. Non-Claude and local models are listed but priced at $0.
- The page shows your first Hermes prompt and your cron job names. The share card shows only numbers, model names, skill names (none with `?redact=1`) and the top genre.

## Credits

Built on [Claude Wrapped](https://github.com/nateherkai/claude-wrapped) by [@nateherkai](https://github.com/nateherkai), presented by AIS. The story player, music engine and share-card design are theirs; the Hermes reader, duo story and share card are new in this fork. MIT license, like the original. The AIS logo in `assets/` is a trademark of AI Automation Society and isn't covered by the license.

This is an unofficial fan project, not affiliated with Anthropic, Nous Research or Spotify.

---

## Original README

Your year with Claude, told like Spotify Wrapped. Type `/claude-wrapped` in Claude Code, and it turns the history already on your computer into a story: your hours, top model, most-played skills, your biggest day, the receipts, and your Claude personality, with its own music and a share card at the end.

Presented by AIS. An unofficial fan project, not affiliated with Anthropic or Spotify.

![Claude Wrapped slides: cover, hours, top model, receipts, personality, and the share card](docs/hero.jpg)

## What you'll get

Up to 23 full-screen slides you tap through like a story, with a soundtrack that builds as the reveals get bigger. These screenshots use sample data from a made-up user, so yours will show your own numbers.

| | | | |
|:---:|:---:|:---:|:---:|
| <img src="docs/cover.jpg" width="180" alt="Cover slide"> | <img src="docs/first-prompt.jpg" width="180" alt="Your first prompt of the year"> | <img src="docs/days.jpg" width="180" alt="Days active as twelve calendars"> | <img src="docs/hours.jpg" width="180" alt="Hours with Claude"> |
| Cover | First prompt | Days active | Hours (after a quiz) |
| <img src="docs/top-model.jpg" width="180" alt="Top model reveal"> | <img src="docs/skills.jpg" width="180" alt="Most-played skills"> | <img src="docs/receipts.jpg" width="180" alt="The receipts"> | <img src="docs/personality.jpg" width="180" alt="Claude personality"> |
| Top model | Top skills | The receipts | Your personality |

Along the way it also covers your top projects, Claude's toolbox, your genres, languages, your Claude clock, your biggest day, what your year would have cost at API prices, and roughly where you rank.

At the end you get a 1080x1920 share card in four colors. It leaves out your prompts and project names, so it's safe to post.

| | | | |
|:---:|:---:|:---:|:---:|
| <img src="docs/card-1.jpg" width="180" alt="Share card, orange"> | <img src="docs/card-2.jpg" width="180" alt="Share card, purple"> | <img src="docs/card-3.jpg" width="180" alt="Share card, dark"> | <img src="docs/card-4.jpg" width="180" alt="Share card, pink"> |

## Install

You need [Claude Code](https://claude.com/claude-code) and Node 18 or newer (`node --version`; get it at [nodejs.org](https://nodejs.org)).

**Easiest:** open Claude Code and paste this:

```
Install the skill from https://github.com/nateherkai/claude-wrapped into my ~/.claude/skills/claude-wrapped folder
```

**Or do it yourself:**

Mac or Linux:

```bash
git clone https://github.com/nateherkai/claude-wrapped ~/.claude/skills/claude-wrapped
```

Windows (PowerShell):

```powershell
git clone https://github.com/nateherkai/claude-wrapped "$env:USERPROFILE\.claude\skills\claude-wrapped"
```

## Run

Start a new Claude Code chat and type:

```
/claude-wrapped
```

Claude scans your history, builds the page, and opens it in your browser. Turn the sound on and tap through. At the end, pick a color and save your card.

You can also run it without Claude:

```bash
node ~/.claude/skills/claude-wrapped/scripts/wrapped.mjs
```

Options: `--year 2025`, `--name Alex`, `--chat <export zip>`, `--out <folder>`, `--no-open`.

The page is saved to `~/claude-wrapped/claude-wrapped-<year>.html`. It's one file, so you can open it again any time.

## Use the Claude app too?

Your Claude Code history is on your computer, but your Claude app chats live on claude.ai. To add them:

1. On claude.ai or Claude Desktop, go to Settings > Privacy and click "Export data". It can't be done from the phone apps.
2. Anthropic emails you a download link. Download the zip right away, because the link expires after 24 hours.
3. Run `/claude-wrapped` and tell Claude where the zip is, for example "use my export at ~/Downloads/data-2026-12-01.zip".

You don't need to unzip it. On Team and Enterprise plans an owner may need to allow exports first. If you only use the Claude app, you still run this from Claude Code.

The export format isn't published, so if your export reads as zero chats, the script prints what it found. Please open an issue with that output (not your chats).

## Privacy

Everything runs on your computer and nothing is uploaded. The page shows your first prompt of the year, your project folder names, and your longest chat's title. The share card leaves all of those out, so it's safe to post.

## Want a full year next time?

Claude Code deletes sessions older than 30 days by default. To keep a whole year, add this to `~/.claude/settings.json`:

```json
{ "cleanupPeriodDays": 400 }
```

## License

MIT. The AIS logo in `assets/` is a trademark of AI Automation Society and isn't covered by the license.
