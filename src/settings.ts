import { App, Notice, PluginSettingTab, Setting, setIcon } from "obsidian";
import { exportRulesByFormat } from "./formats";
import { ReplacioStrings, getStrings, resolveUiLanguage } from "./i18n";
import type ReplacioPlugin from "./main";
import {
	ImportRulesModal,
	collectExistingGroups,
	renderPlaceholderChipsBar,
} from "./modals";
import {
	ExchangeFormat,
	ReplacioRule,
	UiLanguage,
	findDuplicateRule,
	generateRuleId,
	normalizeExcludedFolders,
} from "./types";

interface RuleDraft {
	id: string | null;
	trigger: string;
	replacement: string;
	group: string;
	enabled: boolean;
	caseSensitive: boolean;
}

export class ReplacioSettingTab extends PluginSettingTab {
	private static readonly PAGE_SIZE = 50;

	private readonly plugin: ReplacioPlugin;
	private searchQuery = "";
	private selectedGroup = "__all__";
	private currentPage = 0;
	private editingDraft: RuleDraft | null = null;
	private rulesListEl: HTMLElement | null = null;
	private groupFilterEl: HTMLSelectElement | null = null;
	private summaryBadgeEl: HTMLElement | null = null;
	private stateBadgeEl: HTMLElement | null = null;
	private searchTimer: number | null = null;
	private excludedFoldersTimer: number | null = null;
	private pendingExcludedFoldersValue: string | null = null;

	constructor(app: App, plugin: ReplacioPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): Array<{
		id: string;
		name: string;
		description: string;
	}> {
		const s = getStrings(resolveUiLanguage(this.plugin.settings.language));
		return [
			{
				id: "deviceEnabled",
				name: s.settingDeviceEnabledName,
				description: s.settingDeviceEnabledDesc,
			},
			{
				id: "language",
				name: s.settingLanguageName,
				description: s.settingLanguageDesc,
			},
			{
				id: "backspaceUndo",
				name: s.settingBackspaceUndoName,
				description: s.settingBackspaceUndoDesc,
			},
			{
				id: "protectMarkdownContext",
				name: s.settingProtectMarkdownName,
				description: s.settingProtectMarkdownDesc,
			},
			{
				id: "autoCapitalize",
				name: s.settingAutoCapName,
				description: s.settingAutoCapDesc,
			},
			{
				id: "disableAutoCapitalizeOnMobile",
				name: s.settingAutoCapMobileOffName,
				description: s.settingAutoCapMobileOffDesc,
			},
			{
				id: "excludedFolders",
				name: s.settingExcludedFoldersName,
				description: s.settingExcludedFoldersDesc,
			},
		];
	}

	hide(): void {
		if (this.searchTimer !== null) {
			window.clearTimeout(this.searchTimer);
			this.searchTimer = null;
		}
		if (this.excludedFoldersTimer !== null) {
			window.clearTimeout(this.excludedFoldersTimer);
			this.excludedFoldersTimer = null;
			if (this.pendingExcludedFoldersValue !== null) {
				this.plugin.settings.excludedFolders = normalizeExcludedFolders(
					this.pendingExcludedFoldersValue.split(/[,\n]/)
				);
				this.pendingExcludedFoldersValue = null;
				void this.plugin.saveSettings();
				this.plugin.updateStatusBar();
			}
		}
		this.editingDraft = null;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.addClass("replacio-settings");

		const s = getStrings(resolveUiLanguage(this.plugin.settings.language));

		// Summary badges
		const headerEl = containerEl.createDiv({ cls: "replacio-settings-header" });
		const badgesEl = headerEl.createDiv({ cls: "replacio-header-badges" });
		this.stateBadgeEl = badgesEl.createSpan({
			cls: "replacio-state-pill is-paused is-hidden",
		});
		this.summaryBadgeEl = badgesEl.createSpan({ cls: "replacio-summary-pill" });
		this.updateStateBadge(s);
		this.updateSummaryBadge(s);

		// --- 1. General ---
		new Setting(containerEl).setName(s.settingsGeneralHeading).setHeading();

		new Setting(containerEl)
			.setName(s.settingDeviceEnabledName)
			.setDesc(s.settingDeviceEnabledDesc)
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.isDeviceEnabled())
					.onChange((val) => {
						this.plugin.setDeviceEnabled(val);
						this.updateStateBadge(s);
					});
			});

		new Setting(containerEl)
			.setName(s.settingLanguageName)
			.setDesc(s.settingLanguageDesc)
			.addDropdown((dd) => {
				dd.addOption("auto", s.languageAuto)
					.addOption("de", s.languageDe)
					.addOption("en", s.languageEn)
					.setValue(this.plugin.settings.language)
					.onChange(async (val) => {
						this.plugin.settings.language = val as UiLanguage;
						await this.plugin.saveSettings();
						this.plugin.updateStatusBar();
						this.display();
					});
			});

		// --- 2. Behavior & Protection ---
		new Setting(containerEl).setName(s.settingsBehaviorHeading).setHeading();

		new Setting(containerEl)
			.setName(s.settingBackspaceUndoName)
			.setDesc(s.settingBackspaceUndoDesc)
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.backspaceUndo)
					.onChange(async (val) => {
						this.plugin.settings.backspaceUndo = val;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(s.settingProtectMarkdownName)
			.setDesc(s.settingProtectMarkdownDesc)
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.protectMarkdownContext)
					.onChange(async (val) => {
						this.plugin.settings.protectMarkdownContext = val;
						await this.plugin.saveSettings();
					});
			});

		new Setting(containerEl)
			.setName(s.settingAutoCapName)
			.setDesc(s.settingAutoCapDesc)
			.addToggle((toggle) => {
				toggle
					.setValue(this.plugin.settings.autoCapitalize)
					.onChange(async (val) => {
						this.plugin.settings.autoCapitalize = val;
						await this.plugin.saveSettings();
						this.display();
					});
			});

		if (this.plugin.settings.autoCapitalize) {
			new Setting(containerEl)
				.setName(s.settingAutoCapMobileOffName)
				.setDesc(s.settingAutoCapMobileOffDesc)
				.addToggle((toggle) => {
					toggle
						.setValue(this.plugin.settings.disableAutoCapitalizeOnMobile)
						.onChange(async (val) => {
							this.plugin.settings.disableAutoCapitalizeOnMobile = val;
							await this.plugin.saveSettings();
						});
				});
		}

		new Setting(containerEl)
			.setName(s.settingExcludedFoldersName)
			.setDesc(s.settingExcludedFoldersDesc)
			.addText((text) => {
				text
					.setPlaceholder(s.settingExcludedFoldersPlaceholder)
					.setValue(this.plugin.settings.excludedFolders.join(", "))
					.onChange((val) => {
						this.pendingExcludedFoldersValue = val;
						if (this.excludedFoldersTimer !== null) {
							window.clearTimeout(this.excludedFoldersTimer);
						}
						this.excludedFoldersTimer = window.setTimeout(() => {
							this.excludedFoldersTimer = null;
							const raw = this.pendingExcludedFoldersValue ?? "";
							this.pendingExcludedFoldersValue = null;
							this.plugin.settings.excludedFolders =
								normalizeExcludedFolders(raw.split(/[,\n]/));
							void (async () => {
								await this.plugin.saveSettings();
								this.plugin.updateStatusBar();
							})();
						}, 300);
					});
			});

		// --- 3. Rules & Snippets ---
		new Setting(containerEl).setName(s.settingsRulesHeading).setHeading();

		const toolbarEl = containerEl.createDiv({ cls: "replacio-rules-toolbar" });

		const searchInput = toolbarEl.createEl("input", {
			type: "search",
			cls: "replacio-search-input",
			placeholder: s.searchPlaceholder,
		});
		searchInput.value = this.searchQuery;
		searchInput.addEventListener("input", () => {
			this.searchQuery = searchInput.value;
			if (this.searchTimer !== null) {
				window.clearTimeout(this.searchTimer);
			}
			this.searchTimer = window.setTimeout(() => {
				this.searchTimer = null;
				this.currentPage = 0;
				this.renderRulesList();
			}, 120);
		});

		this.groupFilterEl = toolbarEl.createEl("select", {
			cls: "dropdown replacio-group-filter",
		});
		this.populateGroupFilter(s);
		this.groupFilterEl.addEventListener("change", () => {
			this.selectedGroup = this.groupFilterEl?.value ?? "__all__";
			this.currentPage = 0;
			this.renderRulesList();
		});

		const addBtn = toolbarEl.createEl("button", {
			type: "button",
			cls: "mod-cta replacio-add-btn",
			text: s.addRuleButton,
		});
		addBtn.addEventListener("click", () => {
			this.editingDraft = {
				id: null,
				trigger: "",
				replacement: "",
				group:
					this.selectedGroup !== "__all__" &&
					this.selectedGroup !== "__ungrouped__"
						? this.selectedGroup
						: "",
				enabled: true,
				caseSensitive: false,
			};
			this.renderRulesList();
		});

		this.rulesListEl = containerEl.createDiv({ cls: "replacio-rules-list" });
		this.renderRulesList();

		// --- 4. Import & Export ---
		new Setting(containerEl).setName(s.settingsImportExportHeading).setHeading();

		new Setting(containerEl)
			.setName(s.settingImportName)
			.setDesc(s.settingImportDesc)
			.addButton((btn) => {
				btn.setButtonText(s.importButton).onClick(() => {
					new ImportRulesModal(this.app, this.plugin, () => {
						this.populateGroupFilter(s);
						this.updateSummaryBadge(s);
						this.renderRulesList();
					}).open();
				});
			});

		const exportSetting = new Setting(containerEl)
			.setName(s.settingExportName)
			.setDesc(s.settingExportDesc);

		const exportFormats: Array<{ format: ExchangeFormat; label: string }> = [
			{ format: "json", label: s.exportJsonButton },
			{ format: "csv", label: s.exportCsvButton },
			{ format: "plist", label: s.exportPlistButton },
			{ format: "ahk", label: s.exportAhkButton },
		];

		for (const item of exportFormats) {
			exportSetting.addButton((btn) => {
				btn.setButtonText(item.label).onClick(() => {
					this.triggerExport(item.format, item.label, s);
				});
			});
		}
	}

	private updateStateBadge(s: ReplacioStrings): void {
		if (!this.stateBadgeEl) {
			return;
		}
		if (!this.plugin.isDeviceEnabled()) {
			this.stateBadgeEl.setText(s.settingsStateDeviceOff);
			this.stateBadgeEl.removeClass("is-hidden");
			return;
		}
		this.stateBadgeEl.addClass("is-hidden");
	}

	private updateSummaryBadge(s: ReplacioStrings): void {
		if (!this.summaryBadgeEl) {
			return;
		}
		const total = this.plugin.settings.rules.length;
		const active = this.plugin.getRuleIndex().activeCount;
		this.summaryBadgeEl.setText(s.settingsSummary(active, total));
	}

	private populateGroupFilter(s: ReplacioStrings): void {
		const select = this.groupFilterEl;
		if (!select) {
			return;
		}
		const current = this.selectedGroup;
		select.empty();
		select.createEl("option", { value: "__all__", text: s.allGroupsOption });

		const hasUngrouped = this.plugin.settings.rules.some((r) => !r.group.trim());
		if (hasUngrouped) {
			select.createEl("option", {
				value: "__ungrouped__",
				text: s.ungroupedLabel,
			});
		}

		const groups = collectExistingGroups(this.plugin.settings.rules);
		for (const g of groups) {
			select.createEl("option", { value: g, text: g });
		}

		const hasCurrent = Array.from(select.options).some(
			(opt) => opt.value === current
		);
		select.value = hasCurrent ? current : "__all__";
		this.selectedGroup = select.value;
	}

	private renderRulesList(): void {
		const container = this.rulesListEl;
		if (!container) {
			return;
		}
		container.empty();

		const s = getStrings(resolveUiLanguage(this.plugin.settings.language));

		// New rule draft card at top
		if (this.editingDraft && this.editingDraft.id === null) {
			this.renderRuleEditorCard(container, this.editingDraft, s);
		}

		const allRules = this.plugin.settings.rules;
		if (allRules.length === 0 && !this.editingDraft) {
			const emptyCard = container.createDiv({ cls: "replacio-empty-state" });
			emptyCard.createDiv({
				cls: "replacio-empty-title",
				text: s.noRulesTitle,
			});
			emptyCard.createDiv({
				cls: "replacio-empty-desc",
				text: s.noRulesDesc,
			});
			return;
		}

		const query = this.searchQuery.trim().toLowerCase();
		const filtered = allRules.filter((rule) => {
			if (this.selectedGroup === "__ungrouped__" && rule.group.trim() !== "") {
				return false;
			}
			if (
				this.selectedGroup !== "__all__" &&
				this.selectedGroup !== "__ungrouped__" &&
				rule.group.trim() !== this.selectedGroup
			) {
				return false;
			}
			if (!query) {
				return true;
			}
			return (
				rule.trigger.toLowerCase().includes(query) ||
				rule.replacement.toLowerCase().includes(query) ||
				rule.group.toLowerCase().includes(query)
			);
		});

		if (filtered.length === 0 && allRules.length > 0) {
			container.createDiv({
				cls: "replacio-empty-filtered",
				text: s.noFilteredRules,
			});
			return;
		}

		const pageSize = ReplacioSettingTab.PAGE_SIZE;
		const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
		if (this.currentPage >= totalPages) {
			this.currentPage = totalPages - 1;
		}
		if (this.currentPage < 0) {
			this.currentPage = 0;
		}

		const pageStart = this.currentPage * pageSize;
		const pageEnd = Math.min(filtered.length, pageStart + pageSize);
		const pageItems = filtered.slice(pageStart, pageEnd);

		const offscreen = createDiv();

		if (filtered.length > pageSize) {
			this.renderPaginationBar(
				offscreen,
				filtered.length,
				pageStart,
				pageEnd,
				totalPages,
				s
			);
		}

		for (const rule of pageItems) {
			if (this.editingDraft && this.editingDraft.id === rule.id) {
				this.renderRuleEditorCard(offscreen, this.editingDraft, s);
				continue;
			}
			this.renderRuleRow(offscreen, rule, s);
		}

		if (filtered.length > pageSize) {
			this.renderPaginationBar(
				offscreen,
				filtered.length,
				pageStart,
				pageEnd,
				totalPages,
				s
			);
		}

		const frag = createFragment();
		while (offscreen.firstChild) {
			frag.appendChild(offscreen.firstChild);
		}
		container.appendChild(frag);
	}

	private renderPaginationBar(
		parentEl: HTMLElement,
		totalFiltered: number,
		pageStart: number,
		pageEnd: number,
		totalPages: number,
		s: ReplacioStrings
	): void {
		const bar = parentEl.createDiv({ cls: "replacio-pagination" });
		bar.createSpan({
			cls: "replacio-pagination-info",
			text: s.paginationRange(pageStart + 1, pageEnd, totalFiltered),
		});

		const controls = bar.createDiv({ cls: "replacio-pagination-controls" });
		const goToPage = (nextPage: number) => {
			if (nextPage === this.currentPage) {
				return;
			}
			this.currentPage = Math.max(0, Math.min(totalPages - 1, nextPage));
			this.renderRulesList();
		};

		const firstBtn = controls.createEl("button", {
			type: "button",
			cls: "replacio-page-btn",
			text: "«",
			attr: { title: s.paginationFirst, "aria-label": s.paginationFirst },
		});
		firstBtn.disabled = this.currentPage === 0;
		firstBtn.addEventListener("click", () => goToPage(0));

		const prevBtn = controls.createEl("button", {
			type: "button",
			cls: "replacio-page-btn",
			text: "‹",
			attr: { title: s.paginationPrev, "aria-label": s.paginationPrev },
		});
		prevBtn.disabled = this.currentPage === 0;
		prevBtn.addEventListener("click", () => goToPage(this.currentPage - 1));

		controls.createSpan({
			cls: "replacio-pagination-page",
			text: s.paginationPage(this.currentPage + 1, totalPages),
		});

		const nextBtn = controls.createEl("button", {
			type: "button",
			cls: "replacio-page-btn",
			text: "›",
			attr: { title: s.paginationNext, "aria-label": s.paginationNext },
		});
		nextBtn.disabled = this.currentPage >= totalPages - 1;
		nextBtn.addEventListener("click", () => goToPage(this.currentPage + 1));

		const lastBtn = controls.createEl("button", {
			type: "button",
			cls: "replacio-page-btn",
			text: "»",
			attr: { title: s.paginationLast, "aria-label": s.paginationLast },
		});
		lastBtn.disabled = this.currentPage >= totalPages - 1;
		lastBtn.addEventListener("click", () => goToPage(totalPages - 1));
	}

	private renderRuleRow(
		container: HTMLElement,
		rule: ReplacioRule,
		s: ReplacioStrings
	): void {
		const row = container.createDiv({
			cls: `replacio-rule-row${rule.enabled ? "" : " is-disabled"}`,
		});

		const toggleEl = row.createEl("input", {
			type: "checkbox",
			cls: "replacio-rule-toggle",
		});
		toggleEl.checked = rule.enabled;
		toggleEl.addEventListener("change", () => {
			rule.enabled = toggleEl.checked;
			row.toggleClass("is-disabled", !rule.enabled);
			void (async () => {
				await this.plugin.saveSettings();
				this.plugin.updateStatusBar();
				this.updateSummaryBadge(s);
			})();
		});

		const bodyEl = row.createDiv({ cls: "replacio-rule-body" });
		const topLine = bodyEl.createDiv({ cls: "replacio-rule-top" });

		topLine.createSpan({
			cls: "replacio-trigger-badge",
			text: rule.trigger,
		});

		if (rule.caseSensitive) {
			topLine.createSpan({
				cls: "replacio-case-badge",
				text: s.ruleCaseSensitiveBadge,
				attr: { title: s.ruleCaseSensitiveTitle },
			});
		}

		if (rule.group.trim()) {
			topLine.createSpan({
				cls: "replacio-group-pill",
				text: rule.group.trim(),
			});
		}

		const previewText = rule.replacement.replace(/\r?\n/g, " ↵ ");
		bodyEl.createDiv({
			cls: "replacio-replacement-preview",
			text: previewText,
			attr: { title: rule.replacement },
		});

		const actionsEl = row.createDiv({ cls: "replacio-rule-actions" });

		const editBtn = actionsEl.createEl("button", {
			type: "button",
			cls: "clickable-icon",
			attr: { "aria-label": s.ruleEditTooltip, title: s.ruleEditTooltip },
		});
		setIcon(editBtn, "pencil");
		editBtn.addEventListener("click", () => {
			this.editingDraft = {
				id: rule.id,
				trigger: rule.trigger,
				replacement: rule.replacement,
				group: rule.group,
				enabled: rule.enabled,
				caseSensitive: Boolean(rule.caseSensitive),
			};
			this.renderRulesList();
		});

		const deleteBtn = actionsEl.createEl("button", {
			type: "button",
			cls: "clickable-icon replacio-delete-btn",
			attr: { "aria-label": s.ruleDeleteTooltip, title: s.ruleDeleteTooltip },
		});
		setIcon(deleteBtn, "trash-2");
		deleteBtn.addEventListener("click", () => {
			this.plugin.settings.rules = this.plugin.settings.rules.filter(
				(r) => r.id !== rule.id
			);
			void (async () => {
				await this.plugin.saveSettings();
				this.plugin.updateStatusBar();
				this.populateGroupFilter(s);
				this.updateSummaryBadge(s);
				this.renderRulesList();
				new Notice(s.noticeRuleDeleted(rule.trigger));
			})();
		});
	}

	private renderRuleEditorCard(
		container: HTMLElement,
		draft: RuleDraft,
		s: ReplacioStrings
	): void {
		const card = container.createDiv({ cls: "replacio-editor-card" });

		const twoCol = card.createDiv({ cls: "replacio-two-col" });

		const triggerField = twoCol.createDiv({ cls: "replacio-field" });
		triggerField.createEl("label", {
			text: s.fieldTriggerLabel,
			cls: "replacio-label",
		});
		const triggerInput = triggerField.createEl("input", {
			type: "text",
			cls: "replacio-input replacio-mono",
			placeholder: s.fieldTriggerPlaceholder,
		});
		triggerInput.value = draft.trigger;

		const groupField = twoCol.createDiv({ cls: "replacio-field" });
		groupField.createEl("label", {
			text: s.fieldGroupLabel,
			cls: "replacio-label",
		});
		const datalistId = `replacio-inline-groups-${Date.now().toString(36)}`;
		const groupInput = groupField.createEl("input", {
			type: "text",
			cls: "replacio-input",
			placeholder: s.fieldGroupPlaceholder,
			attr: { list: datalistId },
		});
		groupInput.value = draft.group;
		const datalist = groupField.createEl("datalist", {
			attr: { id: datalistId },
		});
		for (const g of collectExistingGroups(this.plugin.settings.rules)) {
			datalist.createEl("option", { value: g });
		}

		const warningEl = card.createDiv({ cls: "replacio-warning is-hidden" });
		const errorEl = card.createDiv({ cls: "replacio-error is-hidden" });

		const replField = card.createDiv({ cls: "replacio-field" });
		replField.createEl("label", {
			text: s.fieldReplacementLabel,
			cls: "replacio-label",
		});
		const replTextarea = replField.createEl("textarea", {
			cls: "replacio-textarea",
			placeholder: s.fieldReplacementPlaceholder,
			attr: { rows: "3" },
		});
		replTextarea.value = draft.replacement;

		renderPlaceholderChipsBar(card, s.placeholderChipsLabel, replTextarea);

		const caseRow = card.createEl("label", { cls: "replacio-checkbox-row" });
		const caseCheckbox = caseRow.createEl("input", { type: "checkbox" });
		caseCheckbox.checked = draft.caseSensitive;
		caseRow.createSpan({ text: s.fieldCaseSensitiveLabel });

		const syncDraftAndCheckDup = () => {
			draft.trigger = triggerInput.value;
			draft.replacement = replTextarea.value;
			draft.group = groupInput.value;
			draft.caseSensitive = caseCheckbox.checked;

			const trimmed = draft.trigger.trim();
			const dup = findDuplicateRule(
				this.plugin.settings.rules,
				trimmed,
				draft.caseSensitive,
				draft.id ?? undefined
			);
			if (dup) {
				warningEl.setText(s.duplicateWarning(dup.trigger));
				warningEl.removeClass("is-hidden");
			} else {
				warningEl.addClass("is-hidden");
			}
			if (trimmed) {
				errorEl.addClass("is-hidden");
			}
		};

		triggerInput.addEventListener("input", syncDraftAndCheckDup);
		replTextarea.addEventListener("input", syncDraftAndCheckDup);
		groupInput.addEventListener("input", syncDraftAndCheckDup);
		caseCheckbox.addEventListener("change", syncDraftAndCheckDup);
		syncDraftAndCheckDup();

		const actions = card.createDiv({ cls: "replacio-editor-actions" });
		const cancelBtn = actions.createEl("button", {
			type: "button",
			text: s.cancelButton,
		});
		cancelBtn.addEventListener("click", () => {
			this.editingDraft = null;
			this.renderRulesList();
		});

		const saveBtn = actions.createEl("button", {
			type: "button",
			cls: "mod-cta",
			text: s.saveButton,
		});
		saveBtn.addEventListener("click", () => {
			const trimmedTrigger = triggerInput.value.trim();
			if (!trimmedTrigger) {
				errorEl.setText(s.triggerRequiredError);
				errorEl.removeClass("is-hidden");
				triggerInput.focus();
				return;
			}

			if (draft.id === null) {
				const created: ReplacioRule = {
					id: generateRuleId(),
					trigger: trimmedTrigger,
					replacement: replTextarea.value,
					group: groupInput.value.trim(),
					enabled: true,
				};
				if (caseCheckbox.checked) {
					created.caseSensitive = true;
				}
				this.plugin.settings.rules.unshift(created);
			} else {
				const existing = this.plugin.settings.rules.find(
					(r) => r.id === draft.id
				);
				if (existing) {
					existing.trigger = trimmedTrigger;
					existing.replacement = replTextarea.value;
					existing.group = groupInput.value.trim();
					if (caseCheckbox.checked) {
						existing.caseSensitive = true;
					} else {
						delete existing.caseSensitive;
					}
				}
			}

			this.editingDraft = null;
			void (async () => {
				await this.plugin.saveSettings();
				this.plugin.updateStatusBar();
				this.populateGroupFilter(s);
				this.updateSummaryBadge(s);
				this.renderRulesList();
				new Notice(s.noticeRuleSaved(trimmedTrigger));
			})();
		});

		window.setTimeout(() => triggerInput.focus(), 10);
	}

	private triggerExport(
		format: ExchangeFormat,
		formatLabel: string,
		s: ReplacioStrings
	): void {
		const rules = this.plugin.settings.rules;
		if (rules.length === 0) {
			new Notice(s.noticeNothingToExport);
			return;
		}
		const payload = exportRulesByFormat(format, rules);
		const blob = new Blob([payload.content], { type: payload.mimeType });
		const url = URL.createObjectURL(blob);
		const anchor = this.containerEl.createEl("a", {
			attr: {
				href: url,
				download: `replacio-rules.${payload.extension}`,
			},
		});
		anchor.click();
		anchor.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 1000);
		new Notice(s.noticeExportSuccess(rules.length, formatLabel));
	}
}
