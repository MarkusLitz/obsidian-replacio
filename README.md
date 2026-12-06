# Replacio for Obsidian

100% local, zero-dependency text expansion and snippet engine for Obsidian (Desktop & Android), built natively on CodeMirror 6.

![Replacio for Obsidian — Live Text Expansion & Settings](docs/screenshot.png)

## Features

- **100% user-defined rules:** Ships with zero pre-installed dictionaries.
- **Word-ending triggers:** Automatically expands on `Space`, `Tab` (consumes Tab), `Enter` (pre-expands before newline/list continuation), and punctuation (`. , ; : ! ? ) ] } " ' » › …`).
- **Smart word boundaries & Smart-Case:**
  - `omw` → `On my way!`
  - `Btw` → `By the way`
  - `OMW` → `ON MY WAY!` (while keeping `{{...}}` placeholders intact)
  - Supports wrapped/symbol triggers such as `(mfg)`, `(c)`, `;mail`.
- **Dynamic placeholders:**
  - `{{cursor}}` (positions cursor and suppresses redundant triggering space)
  - `{{date}}`, `{{time}}`, `{{datetime}}` and custom formats (`{{date:DD.MM.YYYY}}`, `{{datetime:YYYY-MM-DD HH:mm}}`) using `YYYY`, `YY`, `MM`, `DD`, `HH`, `mm`, `ss`
  - `{{title}}` (active note title) and `{{folder}}` (active note folder)
- **Undo & editor integration:**
  - Instant single-tap `Backspace` undo (including mobile `beforeinput` support), toggleable in settings
  - Preserves native `Ctrl+Z` / `Cmd+Z` undo stack
- **Optional auto-capitalization:** Off by default, with option to disable on mobile devices.
- **Markdown context protection & excluded folders:** Automatically skips YAML frontmatter, fenced code blocks, inline code, links/URLs, wikilinks, math blocks, and user-defined excluded folders.
- **Device-local activation toggle:** Enable or disable Replacio per device (*Active on this device* / *Auf diesem Gerät aktiv*, off by default) via Settings, Statusbar, or Command Palette — stored locally per device/vault and never synced through `data.json`.
- **Import & Export (4 formats):** JSON (Replacio backup & flat maps), CSV (RFC-4180), macOS `.plist`, and AutoHotkey `.ahk` (single-line & multiline continuation sections) with merge/replace modes.

## Development

```bash
npm install
npm test
npm run build
```
