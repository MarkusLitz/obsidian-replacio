import { Editor, Notice, Platform, Plugin } from "obsidian";
import {
	AppStorageLike,
	loadDeviceEnabled,
	saveDeviceEnabled,
} from "./deviceState";
import {
	ActiveFileContext,
	createReplacioEditorExtension,
} from "./editorExtension";
import { getStrings, resolveUiLanguage } from "./i18n";
import { isFolderExcluded } from "./markdownContext";
import { CompiledRuleIndex, compileRuleIndex } from "./matcher";
import { ImportRulesModal, QuickAddRuleModal } from "./modals";
import { ReplacioSettingTab } from "./settings";
import { DEFAULT_SETTINGS, ReplacioSettings, normalizeSettings } from "./types";

export default class ReplacioPlugin extends Plugin {
	settings: ReplacioSettings = {
		...DEFAULT_SETTINGS,
		excludedFolders: [],
		rules: [],
	};
	private ruleIndex: CompiledRuleIndex = compileRuleIndex([]);
	private deviceEnabled = true;
	private statusBarEl: HTMLElement | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();
		this.deviceEnabled = loadDeviceEnabled(
			this.app as unknown as AppStorageLike
		);

		this.registerEditorExtension(
			createReplacioEditorExtension({
				getSettings: () => this.settings,
				getRuleIndex: () => this.ruleIndex,
				getActiveFileContext: () => this.getActiveFileContext(),
				isDeviceEnabled: () => this.deviceEnabled,
				isMobile: () => Platform.isMobile,
			})
		);

		this.statusBarEl = this.addStatusBarItem();
		this.statusBarEl.addClass("replacio-status-pill");
		this.registerDomEvent(this.statusBarEl, "click", () => {
			if (this.deviceEnabled && !this.settings.enabled) {
				void this.toggleEnabled();
			} else {
				this.toggleDeviceEnabled();
			}
		});
		this.updateStatusBar();

		this.registerEvent(
			this.app.workspace.on("active-leaf-change", () => {
				this.updateStatusBar();
			})
		);

		this.registerCommands();

		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor) => {
				const selection = editor.getSelection();
				if (!selection || !selection.trim()) {
					return;
				}
				const s = getStrings(resolveUiLanguage(this.settings.language));
				menu.addItem((item) => {
					item
						.setTitle(s.menuCreateRule)
						.setIcon("text-cursor-input")
						.onClick(() => {
							new QuickAddRuleModal(this.app, this, {
								initialReplacement: selection,
							}).open();
						});
				});
			})
		);

		this.addSettingTab(new ReplacioSettingTab(this.app, this));
	}

	onunload(): void {
		this.statusBarEl = null;
	}

	getRuleIndex(): CompiledRuleIndex {
		return this.ruleIndex;
	}

	rebuildRuleIndex(): void {
		this.ruleIndex = compileRuleIndex(this.settings.rules);
	}

	async loadSettings(): Promise<void> {
		const raw = await this.loadData();
		this.settings = normalizeSettings(raw);
		this.rebuildRuleIndex();
	}

	async saveSettings(): Promise<void> {
		this.rebuildRuleIndex();
		await this.saveData(this.settings);
	}

	getActiveFileContext(): ActiveFileContext {
		const file = this.app.workspace.getActiveFile();
		if (!file) {
			return { path: null, title: "", folder: "" };
		}
		const folder =
			file.parent && file.parent.path !== "/" ? file.parent.path : "";
		return {
			path: file.path,
			title: file.basename,
			folder,
		};
	}

	isDeviceEnabled(): boolean {
		return this.deviceEnabled;
	}

	setDeviceEnabled(enabled: boolean): void {
		this.deviceEnabled = enabled;
		saveDeviceEnabled(enabled, this.app as unknown as AppStorageLike);
		this.updateStatusBar();
	}

	toggleDeviceEnabled(): void {
		this.setDeviceEnabled(!this.deviceEnabled);
		const s = getStrings(resolveUiLanguage(this.settings.language));
		new Notice(
			this.deviceEnabled ? s.noticeDeviceResumed : s.noticeDevicePaused
		);
	}

	updateStatusBar(): void {
		if (!this.statusBarEl) {
			return;
		}
		const s = getStrings(resolveUiLanguage(this.settings.language));
		const activeCount = this.ruleIndex.activeCount;
		const fileCtx = this.getActiveFileContext();
		const excluded = isFolderExcluded(
			fileCtx.path,
			this.settings.excludedFolders
		);

		this.statusBarEl.removeClass("is-paused");
		this.statusBarEl.removeClass("is-muted");

		if (!this.deviceEnabled) {
			this.statusBarEl.setText(`Replacio: ${s.statusDeviceOffLabel}`);
			this.statusBarEl.addClass("is-paused");
			this.statusBarEl.setAttribute(
				"aria-label",
				s.statusDevicePausedTooltip
			);
			this.statusBarEl.setAttribute("title", s.statusDevicePausedTooltip);
			return;
		}

		if (!this.settings.enabled) {
			this.statusBarEl.setText(`Replacio: ${s.statusOffLabel}`);
			this.statusBarEl.addClass("is-paused");
			this.statusBarEl.setAttribute("aria-label", s.statusPausedTooltip);
			this.statusBarEl.setAttribute("title", s.statusPausedTooltip);
			return;
		}

		if (excluded) {
			this.statusBarEl.setText("Replacio · –");
			this.statusBarEl.addClass("is-muted");
			this.statusBarEl.setAttribute("aria-label", s.statusExcludedTooltip);
			this.statusBarEl.setAttribute("title", s.statusExcludedTooltip);
			return;
		}

		this.statusBarEl.setText(`Replacio · ${activeCount}`);
		this.statusBarEl.setAttribute("aria-label", s.statusActiveTooltip);
		this.statusBarEl.setAttribute("title", s.statusActiveTooltip);
	}

	private async toggleEnabled(): Promise<void> {
		this.settings.enabled = !this.settings.enabled;
		await this.saveSettings();
		this.updateStatusBar();
		const s = getStrings(resolveUiLanguage(this.settings.language));
		new Notice(this.settings.enabled ? s.noticeResumed : s.noticePaused);
	}

	private registerCommands(): void {
		const s = getStrings(resolveUiLanguage(this.settings.language));

		this.addCommand({
			id: "replacio-toggle-device-enabled",
			name: s.cmdToggleDeviceEnabled,
			callback: () => {
				this.toggleDeviceEnabled();
			},
		});

		this.addCommand({
			id: "replacio-toggle-enabled",
			name: s.cmdToggleEnabled,
			callback: () => {
				void this.toggleEnabled();
			},
		});

		this.addCommand({
			id: "replacio-quick-add",
			name: s.cmdQuickAdd,
			callback: () => {
				new QuickAddRuleModal(this.app, this).open();
			},
		});

		this.addCommand({
			id: "replacio-add-selection",
			name: s.cmdAddFromSelection,
			editorCheckCallback: (checking: boolean, editor: Editor) => {
				const selection = editor.getSelection();
				if (!selection || !selection.trim()) {
					return false;
				}
				if (!checking) {
					new QuickAddRuleModal(this.app, this, {
						initialReplacement: selection,
					}).open();
				}
				return true;
			},
		});

		this.addCommand({
			id: "replacio-import-rules",
			name: s.cmdImportRules,
			callback: () => {
				new ImportRulesModal(this.app, this).open();
			},
		});
	}
}
