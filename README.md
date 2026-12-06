# Replacio for Obsidian

100% local, zero-dependency text expansion and snippet engine for Obsidian (Desktop & Android), built natively on CodeMirror 6.

![Replacio for Obsidian — Live Text Expansion & Settings](docs/screenshot.png)

## Features

- **100% user-defined rules:** Ships with zero pre-installed dictionaries — manage only your own rules or import existing lists.
- **Word-ending triggers:** Automatically expands on `Space`, `Tab` (consumes Tab), `Enter` (pre-expands before newline or list continuation), and punctuation (`. , ; : ! ? ) ] } " ' » › …`).
- **Smart word boundaries & Smart-Case:**
  - `omw` → `On my way!` (preserves rule casing)
  - `Btw` → `By the way` (capitalizes first letter)
  - `OMW` → `ON MY WAY!` (uppercases text while keeping `{{...}}` placeholders intact)
  - Supports wrapped/symbol triggers such as `(mfg)`, `(c)`, and `;mail`.
- **Undo & editor compatibility:**
  - Single-tap `Backspace` immediately after an expansion restores the original typed trigger (including mobile `beforeinput` support; toggleable in settings).
  - Preserves native `Ctrl+Z` / `Cmd+Z` undo stack via two-step CodeMirror transactions.
- **Optional auto-capitalization:** Off by default, with an option to disable on mobile devices where keyboards handle sentence casing natively.
- **Markdown context protection & excluded folders:** Automatically skips YAML frontmatter, fenced code blocks, inline code, URLs, Markdown links, wikilinks, math blocks, and user-defined excluded folders.
- **Device-local activation toggle:** **Active on this device** defaults to **OFF** on every new device (opt-in per device) and is stored locally per device/vault — never synced via `data.json`, Obsidian Sync, or Git.
- **Built for large rule sets:** O(1) compiled trigger index and paginated Settings UI (50 rules per page) keep editing and configuration fast even with thousands of rules.
- **Bilingual UI:** Automatically adapts to English or German (`auto`, `en`, `de`).

## Getting Started

1. Install and enable **Replacio** in Obsidian.
2. **Enable on this device:** **Active on this device** defaults to **OFF** on new devices so synced vaults never unexpectedly alter typing on another machine. Turn it **ON** via:
   - **Settings → Replacio → Active on this device**
   - Clicking the **Statusbar pill** (`Replacio: OFF` → `Replacio · N`) on Desktop
   - Command Palette: **Replacio: Enable / disable on this device**
3. Add rules in **Settings → Replacio**, via **Quick-Add**, or by selecting text in any note and choosing **Create Replacio rule** from the editor context menu.

## Dynamic Placeholders

| Placeholder | Description | Example |
|---|---|---|
| `{{cursor}}` | Places cursor at this position and suppresses a redundant triggering space | `Dear {{cursor}},` |
| `{{date}}` | Localized current date | `06.12.2026` / `12/06/2026` |
| `{{time}}` | Localized current time | `14:30` |
| `{{datetime}}` | Localized current date and time | `06.12.2026, 14:30` |
| `{{date:FORMAT}}` / `{{time:FORMAT}}` / `{{datetime:FORMAT}}` | Custom format using `YYYY`, `YY`, `MM`, `DD`, `HH`, `mm`, `ss` | `{{date:YYYY-MM-DD}}` |
| `{{title}}` | Active note title (without `.md`) | `Meeting Notes` |
| `{{folder}}` | Active note folder path | `Projects` |

## Import & Export

Replacio supports importing and exporting across **4 formats**, with options to **Merge (keep existing)**, **Merge (overwrite existing)**, or **Replace all**:

- **JSON** (Replacio backup format and flat `{"trigger": "replacement"}` maps)
- **CSV** (RFC-4180 compliant, multiline fields, automatic `,` / `;` delimiter detection)
- **macOS Text Replacements (`.plist`)**
- **AutoHotkey Hotstrings (`.ahk`)** (single-line, `:C:` case-sensitive, and multiline continuation sections)

## Installation

### Obsidian Community Plugins (recommended once listed)
1. Open **Settings → Community plugins → Browse**.
2. Search for **Replacio**, install, and enable it.

### BRAT (Beta / Pre-listing)
1. Install the **BRAT** plugin in Obsidian.
2. Add beta plugin: `https://github.com/MarkusLitz/obsidian-replacio`.
3. Enable **Replacio** in **Community plugins**.

### Manual Installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest GitHub Release](https://github.com/MarkusLitz/obsidian-replacio/releases/latest).
2. Place them into `<your-vault>/.obsidian/plugins/replacio/`.
3. Reload Obsidian and enable **Replacio** under **Community plugins**.

## Privacy & Security

- **100% local:** Zero external servers, zero telemetry, zero network requests.
- **No clipboard access:** Does not read or monitor your system clipboard.
- **Zero runtime dependencies:** Self-contained bundle compatible with Obsidian Desktop and Mobile (`isDesktopOnly: false`).

## Development

```bash
npm install
npm test
npm run build
```

## License

MIT © 2026 [Markus Litz](https://github.com/MarkusLitz)
