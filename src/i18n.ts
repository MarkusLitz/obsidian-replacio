import * as obsidian from "obsidian";
import { UiLanguage } from "./types";

export type ResolvedLanguage = "de" | "en";

export function resolveUiLanguage(setting: UiLanguage): ResolvedLanguage {
	if (setting === "de" || setting === "en") {
		return setting;
	}
	try {
		const getLang = (obsidian as { getLanguage?: () => string }).getLanguage;
		const lang = typeof getLang === "function" ? getLang() : "";
		if (lang) {
			return lang.toLowerCase().startsWith("de") ? "de" : "en";
		}
		const momentLang = (obsidian as { moment?: { locale?: () => string } }).moment?.locale?.();
		if (momentLang) {
			return momentLang.toLowerCase().startsWith("de") ? "de" : "en";
		}
		const navLang =
			typeof navigator !== "undefined" ? navigator.language?.toLowerCase() ?? "" : "";
		if (navLang.startsWith("de")) {
			return "de";
		}
	} catch {
		// Ignore when running outside Obsidian runtime (e.g. unit tests)
	}
	return "en";
}

export function getLocaleTag(lang: ResolvedLanguage): string {
	return lang === "de" ? "de-DE" : "en-US";
}

export interface ReplacioStrings {
	pluginName: string;
	statusActiveTooltip: string;
	statusPausedTooltip: string;
	statusDevicePausedTooltip: string;
	statusExcludedTooltip: string;
	statusOffLabel: string;
	statusDeviceOffLabel: string;
	noticePaused: string;
	noticeResumed: string;
	noticeDevicePaused: string;
	noticeDeviceResumed: string;
	noticeRuleSaved: (trigger: string) => string;
	noticeRuleDeleted: (trigger: string) => string;
	noticeImportResult: (added: number, updated: number, skipped: number) => string;
	noticeNothingToExport: string;
	noticeExportSuccess: (count: number, format: string) => string;

	cmdToggleDeviceEnabled: string;
	cmdToggleEnabled: string;
	cmdQuickAdd: string;
	cmdAddFromSelection: string;
	cmdImportRules: string;
	menuCreateRule: string;

	settingsSummary: (active: number, total: number) => string;
	settingsStateDeviceOff: string;
	settingsStateGlobalOff: string;
	settingsGeneralHeading: string;
	settingDeviceEnabledName: string;
	settingDeviceEnabledDesc: string;
	settingEnabledName: string;
	settingEnabledDesc: string;
	settingLanguageName: string;
	settingLanguageDesc: string;
	languageAuto: string;
	languageDe: string;
	languageEn: string;

	settingsBehaviorHeading: string;
	settingBackspaceUndoName: string;
	settingBackspaceUndoDesc: string;
	settingProtectMarkdownName: string;
	settingProtectMarkdownDesc: string;
	settingAutoCapName: string;
	settingAutoCapDesc: string;
	settingAutoCapMobileOffName: string;
	settingAutoCapMobileOffDesc: string;
	settingExcludedFoldersName: string;
	settingExcludedFoldersDesc: string;
	settingExcludedFoldersPlaceholder: string;

	settingsRulesHeading: string;
	searchPlaceholder: string;
	allGroupsOption: string;
	ungroupedLabel: string;
	addRuleButton: string;
	noRulesTitle: string;
	noRulesDesc: string;
	noFilteredRules: string;
	ruleCaseSensitiveBadge: string;
	ruleCaseSensitiveTitle: string;
	ruleEditTooltip: string;
	ruleDeleteTooltip: string;

	fieldTriggerLabel: string;
	fieldTriggerPlaceholder: string;
	fieldReplacementLabel: string;
	fieldReplacementPlaceholder: string;
	fieldGroupLabel: string;
	fieldGroupPlaceholder: string;
	fieldCaseSensitiveLabel: string;
	placeholderChipsLabel: string;
	duplicateWarning: (existingTrigger: string) => string;
	triggerRequiredError: string;
	saveButton: string;
	cancelButton: string;

	settingsImportExportHeading: string;
	settingImportName: string;
	settingImportDesc: string;
	importButton: string;
	settingExportName: string;
	settingExportDesc: string;
	exportJsonButton: string;
	exportCsvButton: string;
	exportPlistButton: string;
	exportAhkButton: string;

	quickAddTitle: string;
	importModalTitle: string;
	importFileLabel: string;
	importPasteLabel: string;
	importPastePlaceholder: string;
	importFormatLabel: string;
	importFormatAuto: (detected: string) => string;
	importModeLabel: string;
	importModeMergeKeep: string;
	importModeMergeOverwrite: string;
	importModeReplace: string;
	importPreviewCount: (count: number) => string;
	importPreviewEmpty: string;
	importParseError: (msg: string) => string;
	importConfirmButton: string;

	paginationRange: (start: number, end: number, total: number) => string;
	paginationPage: (page: number, totalPages: number) => string;
	paginationFirst: string;
	paginationPrev: string;
	paginationNext: string;
	paginationLast: string;
}

const DE_STRINGS: ReplacioStrings = {
	pluginName: "Replacio",
	statusActiveTooltip: "Replacio aktiv – klicken zum Deaktivieren auf diesem Gerät",
	statusPausedTooltip: "Replacio global pausiert (alle Geräte) – klicken zum Fortsetzen",
	statusDevicePausedTooltip: "Replacio auf diesem Gerät deaktiviert – klicken zum Aktivieren",
	statusExcludedTooltip: "Replacio in diesem Ordner deaktiviert – klicken zum Umschalten",
	statusOffLabel: "OFF",
	statusDeviceOffLabel: "OFF (Gerät)",
	noticePaused: "Replacio global pausiert (alle Geräte).",
	noticeResumed: "Replacio global aktiv (alle Geräte).",
	noticeDevicePaused: "Replacio auf diesem Gerät deaktiviert.",
	noticeDeviceResumed: "Replacio auf diesem Gerät aktiviert.",
	noticeRuleSaved: (trigger) => `Regel „${trigger}“ gespeichert.`,
	noticeRuleDeleted: (trigger) => `Regel „${trigger}“ gelöscht.`,
	noticeImportResult: (added, updated, skipped) =>
		`Import abgeschlossen: ${added} hinzugefügt, ${updated} aktualisiert, ${skipped} übersprungen.`,
	noticeNothingToExport: "Keine Regeln zum Exportieren vorhanden.",
	noticeExportSuccess: (count, format) => `${count} Regeln als ${format} exportiert.`,

	cmdToggleDeviceEnabled: "Auf diesem Gerät aktivieren / deaktivieren",
	cmdToggleEnabled: "Global pausieren / fortsetzen (alle Geräte)",
	cmdQuickAdd: "Neue Regel hinzufügen (Quick-Add)",
	cmdAddFromSelection: "Markierten Text als Replacio-Regel anlegen",
	cmdImportRules: "Regeln importieren (JSON / CSV / plist / AHK)",
	menuCreateRule: "Als Replacio-Regel anlegen",

	settingsSummary: (active, total) => `${active} von ${total} Regeln aktiv`,
	settingsStateDeviceOff: "Auf diesem Gerät aus",
	settingsStateGlobalOff: "Global pausiert",
	settingsGeneralHeading: "Allgemein",
	settingDeviceEnabledName: "Auf diesem Gerät aktiv",
	settingDeviceEnabledDesc:
		"Gilt nur lokal für dieses Gerät und wird nicht über Obsidian Sync oder Git synchronisiert.",
	settingEnabledName: "Global aktiv (alle Geräte)",
	settingEnabledDesc:
		"Hauptschalter für alle Textersetzungen – wird in data.json gespeichert und über alle Geräte synchronisiert.",
	settingLanguageName: "Sprache / Language",
	settingLanguageDesc: "Automatisch anhand der Obsidian-Sprache oder fest wählen.",
	languageAuto: "Automatisch (Obsidian)",
	languageDe: "Deutsch",
	languageEn: "English",

	settingsBehaviorHeading: "Verhalten & Schutz",
	settingBackspaceUndoName: "Direktes Backspace-Undo",
	settingBackspaceUndoDesc:
		"Ein einzelner Druck auf Backspace unmittelbar nach einer Ersetzung stellt das ursprüngliche Kürzel wieder her.",
	settingProtectMarkdownName: "Markdown-Kontextschutz",
	settingProtectMarkdownDesc:
		"Keine Ersetzungen in Codeblöcken, Inline-Code, YAML-Frontmatter, Links/URLs, Wikilinks und Math-Blöcken.",
	settingAutoCapName: "Auto-Kapitalisierung",
	settingAutoCapDesc:
		"Schreibt den ersten Buchstaben nach Satzende (. ! ? + Leerzeichen/Zeilenumbruch) automatisch groß.",
	settingAutoCapMobileOffName: "Auto-Kapitalisierung auf Mobile deaktivieren",
	settingAutoCapMobileOffDesc:
		"Empfohlen für Android/iOS, da mobile Tastaturen den Satzanfang bereits selbst großschreiben.",
	settingExcludedFoldersName: "Ausgeschlossene Ordner",
	settingExcludedFoldersDesc:
		"Kommagetrennte Ordnerpfade im Vault, in denen Replacio nicht aktiv ist (z. B. Templates, Archiv).",
	settingExcludedFoldersPlaceholder: "Templates, Archiv",

	settingsRulesHeading: "Regeln & Snippets",
	searchPlaceholder: "Regeln durchsuchen (Kürzel, Text, Gruppe)…",
	allGroupsOption: "Alle Gruppen",
	ungroupedLabel: "Ohne Gruppe",
	addRuleButton: "+ Neue Regel",
	noRulesTitle: "Noch keine Regeln definiert",
	noRulesDesc:
		"Replacio enthält keine vorinstallierten Wörterbücher. Lege oben deine erste Regel an oder importiere bestehende Listen.",
	noFilteredRules: "Keine Regeln für diesen Filter gefunden.",
	ruleCaseSensitiveBadge: "Aa",
	ruleCaseSensitiveTitle: "Exakte Groß-/Kleinschreibung (Smart-Case aus)",
	ruleEditTooltip: "Regel bearbeiten",
	ruleDeleteTooltip: "Regel löschen",

	fieldTriggerLabel: "Kürzel",
	fieldTriggerPlaceholder: "z. B. omw, (mfg), ;mail",
	fieldReplacementLabel: "Ersetzung / Snippet",
	fieldReplacementPlaceholder: "Mehrzeiliger Text oder Platzhalter wie {{cursor}} und {{date:DD.MM.YYYY}}",
	fieldGroupLabel: "Gruppe / Tag",
	fieldGroupPlaceholder: "z. B. E-Mail, Alltag, Datum",
	fieldCaseSensitiveLabel: "Exakte Groß-/Kleinschreibung (Smart-Case deaktivieren)",
	placeholderChipsLabel: "Platzhalter einfügen:",
	duplicateWarning: (existingTrigger) =>
		`Hinweis: Es existiert bereits eine Regel mit dem Kürzel „${existingTrigger}“.`,
	triggerRequiredError: "Bitte ein Kürzel eingeben.",
	saveButton: "Speichern",
	cancelButton: "Abbrechen",

	settingsImportExportHeading: "Import & Export",
	settingImportName: "Regeln importieren",
	settingImportDesc:
		"Unterstützt Replacio-JSON, flache JSON-Maps, CSV (RFC-4180), macOS Textersetzungen (.plist) und AutoHotkey Hotstrings (.ahk).",
	importButton: "Importieren…",
	settingExportName: "Regeln exportieren",
	settingExportDesc: "Exportiert alle aktuell gespeicherten Regeln als Datei.",
	exportJsonButton: "JSON",
	exportCsvButton: "CSV",
	exportPlistButton: "macOS .plist",
	exportAhkButton: "AutoHotkey .ahk",

	quickAddTitle: "Neue Replacio-Regel",
	importModalTitle: "Replacio-Regeln importieren",
	importFileLabel: "Datei auswählen (.json, .csv, .plist, .ahk)",
	importPasteLabel: "Oder Inhalt direkt einfügen",
	importPastePlaceholder: "JSON, CSV, .plist XML oder .ahk Hotstrings hier einfügen…",
	importFormatLabel: "Format",
	importFormatAuto: (detected) => `Automatisch (${detected})`,
	importModeLabel: "Import-Modus",
	importModeMergeKeep: "Zusammenführen – bestehende behalten",
	importModeMergeOverwrite: "Zusammenführen – bestehende überschreiben",
	importModeReplace: "Alle bestehenden Regeln ersetzen",
	importPreviewCount: (count) => `${count} gültige Regel(n) erkannt`,
	importPreviewEmpty: "Noch keine gültigen Regeln erkannt.",
	importParseError: (msg) => `Fehler beim Parsen: ${msg}`,
	importConfirmButton: "Regeln importieren",

	paginationRange: (start, end, total) => `Zeige ${start}–${end} von ${total}`,
	paginationPage: (page, totalPages) => `Seite ${page} / ${totalPages}`,
	paginationFirst: "Erste Seite",
	paginationPrev: "Vorherige Seite",
	paginationNext: "Nächste Seite",
	paginationLast: "Letzte Seite",
};

const EN_STRINGS: ReplacioStrings = {
	pluginName: "Replacio",
	statusActiveTooltip: "Replacio active – click to disable on this device",
	statusPausedTooltip: "Replacio paused globally (all devices) – click to resume",
	statusDevicePausedTooltip: "Replacio disabled on this device – click to enable",
	statusExcludedTooltip: "Replacio disabled in this folder – click to toggle",
	statusOffLabel: "OFF",
	statusDeviceOffLabel: "OFF (Device)",
	noticePaused: "Replacio paused globally (all devices).",
	noticeResumed: "Replacio active globally (all devices).",
	noticeDevicePaused: "Replacio disabled on this device.",
	noticeDeviceResumed: "Replacio enabled on this device.",
	noticeRuleSaved: (trigger) => `Rule "${trigger}" saved.`,
	noticeRuleDeleted: (trigger) => `Rule "${trigger}" deleted.`,
	noticeImportResult: (added, updated, skipped) =>
		`Import complete: ${added} added, ${updated} updated, ${skipped} skipped.`,
	noticeNothingToExport: "No rules to export.",
	noticeExportSuccess: (count, format) => `Exported ${count} rule(s) as ${format}.`,

	cmdToggleDeviceEnabled: "Enable / disable on this device",
	cmdToggleEnabled: "Pause / resume globally (all devices)",
	cmdQuickAdd: "Add new rule (Quick-Add)",
	cmdAddFromSelection: "Create Replacio rule from selection",
	cmdImportRules: "Import rules (JSON / CSV / plist / AHK)",
	menuCreateRule: "Create Replacio rule",

	settingsSummary: (active, total) => `${active} of ${total} rules active`,
	settingsStateDeviceOff: "Off on this device",
	settingsStateGlobalOff: "Paused globally",
	settingsGeneralHeading: "General",
	settingDeviceEnabledName: "Active on this device",
	settingDeviceEnabledDesc:
		"Applies only to this device locally and is never synced via Obsidian Sync or Git.",
	settingEnabledName: "Globally active (all devices)",
	settingEnabledDesc:
		"Master switch for all text expansions – saved in data.json and synced across all devices.",
	settingLanguageName: "Language / Sprache",
	settingLanguageDesc: "Automatically match Obsidian's language or pick a fixed language.",
	languageAuto: "Automatic (Obsidian)",
	languageDe: "Deutsch",
	languageEn: "English",

	settingsBehaviorHeading: "Behavior & protection",
	settingBackspaceUndoName: "Direct Backspace undo",
	settingBackspaceUndoDesc:
		"Pressing Backspace immediately after an expansion restores the original typed trigger.",
	settingProtectMarkdownName: "Markdown context protection",
	settingProtectMarkdownDesc:
		"Skip expansion inside code blocks, inline code, YAML frontmatter, links/URLs, wikilinks, and math blocks.",
	settingAutoCapName: "Auto-capitalization",
	settingAutoCapDesc:
		"Automatically capitalize the first letter after sentence-ending punctuation (. ! ? + space/newline).",
	settingAutoCapMobileOffName: "Disable auto-capitalization on mobile",
	settingAutoCapMobileOffDesc:
		"Recommended on Android/iOS because mobile keyboards already capitalize sentence starts.",
	settingExcludedFoldersName: "Excluded folders",
	settingExcludedFoldersDesc:
		"Comma-separated vault folder paths where Replacio stays inactive (e.g. Templates, Archive).",
	settingExcludedFoldersPlaceholder: "Templates, Archive",

	settingsRulesHeading: "Rules & snippets",
	searchPlaceholder: "Search rules (trigger, replacement, group)…",
	allGroupsOption: "All groups",
	ungroupedLabel: "Ungrouped",
	addRuleButton: "+ Add rule",
	noRulesTitle: "No rules defined yet",
	noRulesDesc:
		"Replacio ships with zero built-in dictionaries. Add your first rule above or import an existing list.",
	noFilteredRules: "No rules match the current filter.",
	ruleCaseSensitiveBadge: "Aa",
	ruleCaseSensitiveTitle: "Exact case matching (Smart-Case disabled)",
	ruleEditTooltip: "Edit rule",
	ruleDeleteTooltip: "Delete rule",

	fieldTriggerLabel: "Trigger",
	fieldTriggerPlaceholder: "e.g. omw, (ty), ;mail",
	fieldReplacementLabel: "Replacement / snippet",
	fieldReplacementPlaceholder: "Multiline text or placeholders like {{cursor}} and {{date:YYYY-MM-DD}}",
	fieldGroupLabel: "Group / tag",
	fieldGroupPlaceholder: "e.g. Email, General, Dates",
	fieldCaseSensitiveLabel: "Exact case matching (disable Smart-Case)",
	placeholderChipsLabel: "Insert placeholder:",
	duplicateWarning: (existingTrigger) =>
		`Warning: A rule with trigger "${existingTrigger}" already exists.`,
	triggerRequiredError: "Please enter a trigger.",
	saveButton: "Save",
	cancelButton: "Cancel",

	settingsImportExportHeading: "Import & export",
	settingImportName: "Import rules",
	settingImportDesc:
		"Supports Replacio JSON, flat JSON maps, CSV (RFC-4180), macOS text replacements (.plist), and AutoHotkey hotstrings (.ahk).",
	importButton: "Import…",
	settingExportName: "Export rules",
	settingExportDesc: "Export all currently saved rules to a file.",
	exportJsonButton: "JSON",
	exportCsvButton: "CSV",
	exportPlistButton: "macOS .plist",
	exportAhkButton: "AutoHotkey .ahk",

	quickAddTitle: "New Replacio rule",
	importModalTitle: "Import Replacio rules",
	importFileLabel: "Choose file (.json, .csv, .plist, .ahk)",
	importPasteLabel: "Or paste content directly",
	importPastePlaceholder: "Paste JSON, CSV, .plist XML, or .ahk hotstrings here…",
	importFormatLabel: "Format",
	importFormatAuto: (detected) => `Auto-detect (${detected})`,
	importModeLabel: "Import mode",
	importModeMergeKeep: "Merge – keep existing",
	importModeMergeOverwrite: "Merge – overwrite existing",
	importModeReplace: "Replace all existing rules",
	importPreviewCount: (count) => `${count} valid rule(s) detected`,
	importPreviewEmpty: "No valid rules detected yet.",
	importParseError: (msg) => `Parse error: ${msg}`,
	importConfirmButton: "Import rules",

	paginationRange: (start, end, total) => `Showing ${start}–${end} of ${total}`,
	paginationPage: (page, totalPages) => `Page ${page} / ${totalPages}`,
	paginationFirst: "First page",
	paginationPrev: "Previous page",
	paginationNext: "Next page",
	paginationLast: "Last page",
};

export function getStrings(lang: ResolvedLanguage): ReplacioStrings {
	return lang === "de" ? DE_STRINGS : EN_STRINGS;
}
