import {
	Annotation,
	Extension,
	Prec,
	StateEffect,
	StateField,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { isReplacioEffectivelyEnabled } from "./deviceState";
import { getLocaleTag, resolveUiLanguage } from "./i18n";
import { isFolderExcluded, isProtectedCmPosition } from "./markdownContext";
import {
	CompiledRuleIndex,
	buildExpansion,
	classifyTriggerChar,
	findRuleMatchIndexed,
	shouldAutoCapitalize,
} from "./matcher";
import { ReplacioSettings } from "./types";

export interface ActiveFileContext {
	path: string | null;
	title: string;
	folder: string;
}

export interface ReplacioExtensionHost {
	getSettings(): ReplacioSettings;
	getRuleIndex(): CompiledRuleIndex;
	getActiveFileContext(): ActiveFileContext;
	isDeviceEnabled(): boolean;
	isMobile(): boolean;
}

interface LastReplacioAction {
	from: number;
	to: number;
	originalText: string;
	cursorAfter: number;
	kind: "expand" | "autocap";
}

const setReplacioUndoEffect = StateEffect.define<LastReplacioAction | null>();
const replacioAnnotation = Annotation.define<string>();

const replacioUndoField = StateField.define<LastReplacioAction | null>({
	create() {
		return null;
	},
	update(value, tr) {
		for (const effect of tr.effects) {
			if (effect.is(setReplacioUndoEffect)) {
				return effect.value;
			}
		}
		if (tr.docChanged || tr.selection) {
			return null;
		}
		return value;
	},
});

function canRunInView(
	host: ReplacioExtensionHost,
	settings: ReplacioSettings,
	fileCtx: ActiveFileContext
): boolean {
	if (!isReplacioEffectivelyEnabled(settings.enabled, host.isDeviceEnabled())) {
		return false;
	}
	if (isFolderExcluded(fileCtx.path, settings.excludedFolders)) {
		return false;
	}
	return true;
}

function isProtectedAt(
	view: EditorView,
	pos: number,
	settings: ReplacioSettings
): boolean {
	if (!settings.protectMarkdownContext) {
		return false;
	}
	return isProtectedCmPosition(view.state.doc, pos);
}

function tryBackspaceUndo(
	view: EditorView,
	host: ReplacioExtensionHost
): boolean {
	const settings = host.getSettings();
	if (!isReplacioEffectivelyEnabled(settings.enabled, host.isDeviceEnabled())) {
		return false;
	}
	if (!settings.backspaceUndo) {
		return false;
	}
	const sel = view.state.selection;
	if (sel.ranges.length > 1 || !sel.main.empty) {
		return false;
	}
	const last = view.state.field(replacioUndoField, false);
	if (!last) {
		return false;
	}
	if (sel.main.head !== last.cursorAfter) {
		return false;
	}
	if (last.from < 0 || last.to > view.state.doc.length || last.from > last.to) {
		return false;
	}

	view.dispatch({
		changes: {
			from: last.from,
			to: last.to,
			insert: last.originalText,
		},
		selection: {
			anchor: last.from + last.originalText.length,
		},
		effects: setReplacioUndoEffect.of(null),
		userEvent: "replacio.undo",
		annotations: replacioAnnotation.of("undo"),
	});
	return true;
}

function getLocaleForHost(settings: ReplacioSettings): string {
	return getLocaleTag(resolveUiLanguage(settings.language));
}

export function createReplacioEditorExtension(
	host: ReplacioExtensionHost
): Extension {
	const inputExt = EditorView.inputHandler.of((view, from, to, text) => {
		if (view.composing || !text || view.state.selection.ranges.length > 1) {
			return false;
		}

		const settings = host.getSettings();
		const fileCtx = host.getActiveFileContext();
		if (!canRunInView(host, settings, fileCtx)) {
			return false;
		}

		const lastChar = text[text.length - 1];
		const triggerKind = classifyTriggerChar(lastChar);

		// Case A: Word-ending trigger (space or punctuation)
		if (triggerKind !== null && (from === to || text.length > 1)) {
			const ruleIndex = host.getRuleIndex();
			if (ruleIndex.lengthsDesc.length > 0) {
				const line = view.state.doc.lineAt(from);
				const beforeInDoc = view.state.doc.sliceString(line.from, from);
				const prefixInText = text.slice(0, -1);
				const virtualBefore = beforeInDoc + prefixInText;

				const match = findRuleMatchIndexed(virtualBefore, ruleIndex);
				if (match && !isProtectedAt(view, from, settings)) {
					const locale = getLocaleForHost(settings);
					const expansion = buildExpansion(match, triggerKind, lastChar, {
						locale,
						title: fileCtx.title,
						folder: fileCtx.folder,
					});

					// Transaction 1: record native typed input so Ctrl/Cmd+Z can revert expansion cleanly
					view.dispatch({
						changes: { from, to, insert: text },
						selection: { anchor: from + text.length },
						userEvent: "input.type",
					});

					const replaceFrom = line.from + match.startIndexInLine;
					const replaceTo = from + text.length;
					const newCursor = replaceFrom + expansion.cursorOffset;

					// Transaction 2: apply expansion + store Backspace-undo metadata
					view.dispatch({
						changes: {
							from: replaceFrom,
							to: replaceTo,
							insert: expansion.insertText,
						},
						selection: { anchor: newCursor },
						effects: setReplacioUndoEffect.of({
							from: replaceFrom,
							to: replaceFrom + expansion.insertText.length,
							originalText: expansion.originalWithTrigger,
							cursorAfter: newCursor,
							kind: "expand",
						}),
						userEvent: "replacio.expand",
						annotations: replacioAnnotation.of("expand"),
					});
					return true;
				}
			}
		}

		// Case B: Optional sentence-start auto-capitalization
		if (
			settings.autoCapitalize &&
			!(settings.disableAutoCapitalizeOnMobile && host.isMobile()) &&
			from === to &&
			text.length === 1
		) {
			const docBefore = view.state.doc.sliceString(
				Math.max(0, from - 200),
				from
			);
			if (
				shouldAutoCapitalize(docBefore, text) &&
				!isProtectedAt(view, from, settings)
			) {
				const locale = getLocaleForHost(settings);
				const upper = text.toLocaleUpperCase(locale);
				if (upper !== text) {
					view.dispatch({
						changes: { from, to, insert: text },
						selection: { anchor: from + text.length },
						userEvent: "input.type",
					});

					const newCursor = from + upper.length;
					view.dispatch({
						changes: {
							from,
							to: from + text.length,
							insert: upper,
						},
						selection: { anchor: newCursor },
						effects: setReplacioUndoEffect.of({
							from,
							to: newCursor,
							originalText: text,
							cursorAfter: newCursor,
							kind: "autocap",
						}),
						userEvent: "replacio.autocap",
						annotations: replacioAnnotation.of("autocap"),
					});
					return true;
				}
			}
		}

		return false;
	});

	const tryKeyTrigger = (
		view: EditorView,
		triggerKind: "tab" | "enter",
		triggerChar: string
	): boolean => {
		if (view.composing) {
			return false;
		}
		const sel = view.state.selection;
		if (sel.ranges.length > 1 || !sel.main.empty) {
			return false;
		}
		const settings = host.getSettings();
		const fileCtx = host.getActiveFileContext();
		if (!canRunInView(host, settings, fileCtx)) {
			return false;
		}
		const ruleIndex = host.getRuleIndex();
		if (ruleIndex.lengthsDesc.length === 0) {
			return false;
		}

		const head = sel.main.head;
		const line = view.state.doc.lineAt(head);
		const beforeInLine = view.state.doc.sliceString(line.from, head);
		const match = findRuleMatchIndexed(beforeInLine, ruleIndex);
		if (!match || isProtectedAt(view, head, settings)) {
			return false;
		}

		const expansion = buildExpansion(match, triggerKind, triggerChar, {
			locale: getLocaleForHost(settings),
			title: fileCtx.title,
			folder: fileCtx.folder,
		});

		const replaceFrom = line.from + match.startIndexInLine;
		const newCursor = replaceFrom + expansion.cursorOffset;

		view.dispatch({
			changes: {
				from: replaceFrom,
				to: head,
				insert: expansion.insertText,
			},
			selection: { anchor: newCursor },
			effects: setReplacioUndoEffect.of({
				from: replaceFrom,
				to: replaceFrom + expansion.insertText.length,
				originalText: expansion.originalWithTrigger,
				cursorAfter: newCursor,
				kind: "expand",
			}),
			userEvent: "replacio.expand",
			annotations: replacioAnnotation.of("expand"),
		});

		// For Tab: always consume Tab (true).
		// For Enter: consume Enter only when {{cursor}} is present; otherwise let Obsidian handle newline.
		return triggerKind === "tab" ? true : expansion.consumeTrigger;
	};

	const keymapExt = Prec.high(
		keymap.of([
			{
				key: "Backspace",
				run: (view) => tryBackspaceUndo(view, host),
			},
			{
				key: "Tab",
				run: (view) => tryKeyTrigger(view, "tab", "\t"),
			},
			{
				key: "Enter",
				run: (view) => tryKeyTrigger(view, "enter", "\n"),
			},
		])
	);

	// Mobile / Android IME fallback: handle deleteContentBackward when no hardware Backspace keydown fires
	const domEventsExt = EditorView.domEventHandlers({
		beforeinput(event, view) {
			if (event.inputType === "deleteContentBackward") {
				if (tryBackspaceUndo(view, host)) {
					event.preventDefault();
					return true;
				}
			}
			return false;
		},
	});

	return [replacioUndoField, inputExt, keymapExt, domEventsExt];
}
