import { App, Modal, Notice } from "obsidian";
import {
	detectExchangeFormat,
	mergeImportedRules,
	parseRulesByFormat,
} from "./formats";
import { ReplacioStrings, getStrings, resolveUiLanguage } from "./i18n";
import {
	ExchangeFormat,
	ImportMode,
	ReplacioRule,
	findDuplicateRule,
	generateRuleId,
} from "./types";
import type ReplacioPlugin from "./main";

export const PLACEHOLDER_CHIPS = [
	"{{cursor}}",
	"{{date}}",
	"{{time}}",
	"{{datetime}}",
	"{{date:DD.MM.YYYY}}",
	"{{title}}",
	"{{folder}}",
];

export function insertTextAtTextareaCursor(
	textarea: HTMLTextAreaElement,
	snippet: string
): void {
	const start = textarea.selectionStart ?? textarea.value.length;
	const end = textarea.selectionEnd ?? textarea.value.length;
	const before = textarea.value.slice(0, start);
	const after = textarea.value.slice(end);
	textarea.value = before + snippet + after;
	const nextPos = start + snippet.length;
	textarea.focus();
	textarea.setSelectionRange(nextPos, nextPos);
	textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

export function renderPlaceholderChipsBar(
	containerEl: HTMLElement,
	label: string,
	textarea: HTMLTextAreaElement
): void {
	const row = containerEl.createDiv({ cls: "replacio-chips-row" });
	row.createSpan({ cls: "replacio-chips-label", text: label });
	for (const chip of PLACEHOLDER_CHIPS) {
		const btn = row.createEl("button", {
			type: "button",
			cls: "replacio-token-chip",
			text: chip,
		});
		btn.addEventListener("click", (evt) => {
			evt.preventDefault();
			insertTextAtTextareaCursor(textarea, chip);
		});
	}
}

export function collectExistingGroups(rules: ReplacioRule[]): string[] {
	const set = new Set<string>();
	for (const r of rules) {
		const g = r.group.trim();
		if (g) {
			set.add(g);
		}
	}
	return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export interface QuickAddModalOptions {
	initialTrigger?: string;
	initialReplacement?: string;
	onSaved?: () => void;
}

export class QuickAddRuleModal extends Modal {
	private readonly plugin: ReplacioPlugin;
	private readonly options: QuickAddModalOptions;

	constructor(
		app: App,
		plugin: ReplacioPlugin,
		options: QuickAddModalOptions = {}
	) {
		super(app);
		this.plugin = plugin;
		this.options = options;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("replacio-modal");

		const s = getStrings(resolveUiLanguage(this.plugin.settings.language));
		this.titleEl.setText(s.quickAddTitle);

		const form = contentEl.createDiv({ cls: "replacio-form" });

		// Trigger
		const triggerGroup = form.createDiv({ cls: "replacio-field" });
		triggerGroup.createEl("label", {
			text: s.fieldTriggerLabel,
			cls: "replacio-label",
		});
		const triggerInput = triggerGroup.createEl("input", {
			type: "text",
			cls: "replacio-input replacio-mono",
			placeholder: s.fieldTriggerPlaceholder,
		});
		triggerInput.value = this.options.initialTrigger ?? "";

		const warningEl = form.createDiv({ cls: "replacio-warning is-hidden" });
		const errorEl = form.createDiv({ cls: "replacio-error is-hidden" });

		// Replacement
		const replGroup = form.createDiv({ cls: "replacio-field" });
		replGroup.createEl("label", {
			text: s.fieldReplacementLabel,
			cls: "replacio-label",
		});
		const replTextarea = replGroup.createEl("textarea", {
			cls: "replacio-textarea",
			placeholder: s.fieldReplacementPlaceholder,
			attr: { rows: "4" },
		});
		replTextarea.value = this.options.initialReplacement ?? "";

		renderPlaceholderChipsBar(form, s.placeholderChipsLabel, replTextarea);

		// Group with datalist
		const groupField = form.createDiv({ cls: "replacio-field" });
		groupField.createEl("label", {
			text: s.fieldGroupLabel,
			cls: "replacio-label",
		});
		const datalistId = `replacio-groups-${Date.now().toString(36)}`;
		const groupInput = groupField.createEl("input", {
			type: "text",
			cls: "replacio-input",
			placeholder: s.fieldGroupPlaceholder,
			attr: { list: datalistId },
		});
		const datalist = groupField.createEl("datalist", {
			attr: { id: datalistId },
		});
		for (const g of collectExistingGroups(this.plugin.settings.rules)) {
			datalist.createEl("option", { value: g });
		}

		// Case-sensitive checkbox
		const checkRow = form.createEl("label", { cls: "replacio-checkbox-row" });
		const caseCheckbox = checkRow.createEl("input", { type: "checkbox" });
		checkRow.createSpan({ text: s.fieldCaseSensitiveLabel });

		const updateDuplicateWarning = () => {
			const val = triggerInput.value.trim();
			const dup = findDuplicateRule(
				this.plugin.settings.rules,
				val,
				caseCheckbox.checked
			);
			if (dup) {
				warningEl.setText(s.duplicateWarning(dup.trigger));
				warningEl.removeClass("is-hidden");
			} else {
				warningEl.addClass("is-hidden");
			}
			if (val) {
				errorEl.addClass("is-hidden");
			}
		};

		triggerInput.addEventListener("input", updateDuplicateWarning);
		caseCheckbox.addEventListener("change", updateDuplicateWarning);
		updateDuplicateWarning();

		// Buttons
		const actions = contentEl.createDiv({ cls: "replacio-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			type: "button",
			text: s.cancelButton,
		});
		cancelBtn.addEventListener("click", () => this.close());

		const saveBtn = actions.createEl("button", {
			type: "button",
			cls: "mod-cta",
			text: s.saveButton,
		});

		const submit = async () => {
			const trigger = triggerInput.value.trim();
			if (!trigger) {
				errorEl.setText(s.triggerRequiredError);
				errorEl.removeClass("is-hidden");
				triggerInput.focus();
				return;
			}

			const newRule: ReplacioRule = {
				id: generateRuleId(),
				trigger,
				replacement: replTextarea.value,
				group: groupInput.value.trim(),
				enabled: true,
			};
			if (caseCheckbox.checked) {
				newRule.caseSensitive = true;
			}

			this.plugin.settings.rules.unshift(newRule);
			await this.plugin.saveSettings();
			this.plugin.updateStatusBar();
			new Notice(s.noticeRuleSaved(newRule.trigger));
			this.options.onSaved?.();
			this.close();
		};

		saveBtn.addEventListener("click", () => {
			void submit();
		});
		contentEl.addEventListener("keydown", (evt) => {
			if ((evt.ctrlKey || evt.metaKey) && evt.key === "Enter") {
				evt.preventDefault();
				void submit();
			}
		});

		window.setTimeout(() => triggerInput.focus(), 10);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

export class ImportRulesModal extends Modal {
	private readonly plugin: ReplacioPlugin;
	private readonly onImported?: () => void;

	constructor(app: App, plugin: ReplacioPlugin, onImported?: () => void) {
		super(app);
		this.plugin = plugin;
		this.onImported = onImported;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass("replacio-modal");

		const s: ReplacioStrings = getStrings(
			resolveUiLanguage(this.plugin.settings.language)
		);
		this.titleEl.setText(s.importModalTitle);

		const form = contentEl.createDiv({ cls: "replacio-form" });

		// File input
		const fileField = form.createDiv({ cls: "replacio-field" });
		fileField.createEl("label", {
			text: s.importFileLabel,
			cls: "replacio-label",
		});
		const fileInput = fileField.createEl("input", {
			type: "file",
			cls: "replacio-file-input",
			attr: { accept: ".json,.csv,.plist,.ahk,.txt" },
		});

		// Paste textarea
		const pasteField = form.createDiv({ cls: "replacio-field" });
		pasteField.createEl("label", {
			text: s.importPasteLabel,
			cls: "replacio-label",
		});
		const contentTextarea = pasteField.createEl("textarea", {
			cls: "replacio-textarea replacio-mono",
			placeholder: s.importPastePlaceholder,
			attr: { rows: "7" },
		});

		// Format & Mode selectors
		const controlsRow = form.createDiv({ cls: "replacio-two-col" });

		const formatField = controlsRow.createDiv({ cls: "replacio-field" });
		formatField.createEl("label", {
			text: s.importFormatLabel,
			cls: "replacio-label",
		});
		const formatSelect = formatField.createEl("select", {
			cls: "dropdown",
		});
		const autoOption = formatSelect.createEl("option", {
			value: "auto",
			text: s.importFormatAuto("JSON"),
		});
		formatSelect.createEl("option", { value: "json", text: "JSON" });
		formatSelect.createEl("option", { value: "csv", text: "CSV (RFC-4180)" });
		formatSelect.createEl("option", { value: "plist", text: "macOS .plist" });
		formatSelect.createEl("option", {
			value: "ahk",
			text: "AutoHotkey .ahk",
		});

		const modeField = controlsRow.createDiv({ cls: "replacio-field" });
		modeField.createEl("label", {
			text: s.importModeLabel,
			cls: "replacio-label",
		});
		const modeSelect = modeField.createEl("select", { cls: "dropdown" });
		modeSelect.createEl("option", {
			value: "merge-keep",
			text: s.importModeMergeKeep,
		});
		modeSelect.createEl("option", {
			value: "merge-overwrite",
			text: s.importModeMergeOverwrite,
		});
		modeSelect.createEl("option", {
			value: "replace",
			text: s.importModeReplace,
		});

		const previewEl = form.createDiv({
			cls: "replacio-import-preview",
			text: s.importPreviewEmpty,
		});

		const actions = contentEl.createDiv({ cls: "replacio-modal-actions" });
		const cancelBtn = actions.createEl("button", {
			type: "button",
			text: s.cancelButton,
		});
		cancelBtn.addEventListener("click", () => this.close());

		const importBtn = actions.createEl("button", {
			type: "button",
			cls: "mod-cta",
			text: s.importConfirmButton,
		});
		importBtn.disabled = true;

		let selectedFilename = "";
		let parsedRules: ReplacioRule[] = [];

		const formatLabel = (fmt: ExchangeFormat): string => {
			switch (fmt) {
				case "json":
					return "JSON";
				case "csv":
					return "CSV";
				case "plist":
					return "macOS .plist";
				case "ahk":
					return "AutoHotkey .ahk";
			}
		};

		const refreshPreview = () => {
			const raw = contentTextarea.value;
			const detected = detectExchangeFormat(selectedFilename, raw);
			autoOption.text = s.importFormatAuto(formatLabel(detected));

			if (!raw.trim()) {
				parsedRules = [];
				previewEl.removeClass("is-error");
				previewEl.setText(s.importPreviewEmpty);
				importBtn.disabled = true;
				return;
			}

			const targetFormat: ExchangeFormat =
				formatSelect.value === "auto"
					? detected
					: (formatSelect.value as ExchangeFormat);

			try {
				parsedRules = parseRulesByFormat(targetFormat, raw);
				previewEl.removeClass("is-error");
				if (parsedRules.length > 0) {
					previewEl.setText(s.importPreviewCount(parsedRules.length));
					importBtn.disabled = false;
				} else {
					previewEl.setText(s.importPreviewEmpty);
					importBtn.disabled = true;
				}
			} catch (err) {
				parsedRules = [];
				previewEl.addClass("is-error");
				const msg = err instanceof Error ? err.message : String(err);
				previewEl.setText(s.importParseError(msg));
				importBtn.disabled = true;
			}
		};

		fileInput.addEventListener("change", () => {
			const file = fileInput.files?.[0];
			if (!file) {
				return;
			}
			void (async () => {
				selectedFilename = file.name;
				contentTextarea.value = await file.text();
				formatSelect.value = "auto";
				refreshPreview();
			})();
		});

		contentTextarea.addEventListener("input", () => {
			refreshPreview();
		});
		formatSelect.addEventListener("change", () => {
			refreshPreview();
		});

		importBtn.addEventListener("click", () => {
			if (parsedRules.length === 0) {
				return;
			}
			void (async () => {
				const mode = modeSelect.value as ImportMode;
				const merged = mergeImportedRules(
					this.plugin.settings.rules,
					parsedRules,
					mode
				);
				this.plugin.settings.rules = merged.rules;
				await this.plugin.saveSettings();
				this.plugin.updateStatusBar();
				new Notice(
					s.noticeImportResult(merged.added, merged.updated, merged.skipped)
				);
				this.onImported?.();
				this.close();
			})();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
