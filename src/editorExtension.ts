import {
	Annotation,
	Extension,
	Prec,
	StateEffect,
	StateField,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { getLocaleTag, resolveUiLanguage } from "./i18n";
import { isFolderExcluded, isProtectedCmPosition } from "./markdownContext";
import {
	BuiltExpansion,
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
	if (!host.isDeviceEnabled()) {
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
	if (!host.isDeviceEnabled()) {
		return false;
	}
	const settings = host.getSettings();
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

interface PendingExpansion {
	replaceFrom: number;
	triggerPos: number;
	matchedText: string;
	rawTriggerChar: string;
	expansion: BuiltExpansion;
}

interface PendingComposingEntry {
	pending: PendingExpansion;
	timerId: ReturnType<typeof globalThis.setTimeout> | null;
}

const pendingComposingByView = new WeakMap<EditorView, PendingComposingEntry>();

function clearPendingComposing(view: EditorView): void {
	const existing = pendingComposingByView.get(view);
	if (!existing) {
		return;
	}
	if (existing.timerId !== null) {
		globalThis.clearTimeout(existing.timerId);
	}
	pendingComposingByView.delete(view);
}

function applyPendingExpansion(
	view: EditorView,
	host: ReplacioExtensionHost,
	pending: PendingExpansion
): void {
	if (!host.isDeviceEnabled() || view.composing) {
		return;
	}
	const doc = view.state.doc;
	if (
		pending.replaceFrom < 0 ||
		pending.triggerPos < pending.replaceFrom ||
		pending.triggerPos + 1 > doc.length
	) {
		return;
	}
	if (doc.sliceString(pending.replaceFrom, pending.triggerPos) !== pending.matchedText) {
		return;
	}
	if (
		doc.sliceString(pending.triggerPos, pending.triggerPos + 1) !==
		pending.rawTriggerChar
	) {
		return;
	}

	const sel = view.state.selection;
	const cursorRightAfterTrigger =
		sel.ranges.length === 1 &&
		sel.main.empty &&
		sel.main.head === pending.triggerPos + 1;

	const { expansion } = pending;

	try {
		if (expansion.consumeTrigger) {
			if (!cursorRightAfterTrigger) {
				return;
			}
			const newCursor = pending.replaceFrom + expansion.cursorOffset;
			const undoTo = pending.replaceFrom + expansion.replacementText.length;
			view.dispatch({
				changes: {
					from: pending.replaceFrom,
					to: pending.triggerPos + 1,
					insert: expansion.replacementText,
				},
				selection: { anchor: newCursor },
				effects: setReplacioUndoEffect.of({
					from: pending.replaceFrom,
					to: undoTo,
					originalText: expansion.originalWithTrigger,
					cursorAfter: newCursor,
					kind: "expand",
				}),
				scrollIntoView: true,
				userEvent: "replacio.expand",
				annotations: replacioAnnotation.of("expand"),
			});
			return;
		}

		if (pending.rawTriggerChar === expansion.normalizedTriggerChar) {
			if (!expansion.hasCursor && expansion.replacementText === pending.matchedText) {
				return;
			}
			const changes = {
				from: pending.replaceFrom,
				to: pending.triggerPos,
				insert: expansion.replacementText,
			};
			if (cursorRightAfterTrigger) {
				const newCursor = expansion.hasCursor
					? pending.replaceFrom + expansion.cursorOffset
					: pending.replaceFrom + expansion.replacementText.length + 1;
				const undoTo = pending.replaceFrom + expansion.replacementText.length + 1;
				view.dispatch({
					changes,
					selection: { anchor: newCursor },
					effects: setReplacioUndoEffect.of({
						from: pending.replaceFrom,
						to: undoTo,
						originalText: expansion.originalWithTrigger,
						cursorAfter: newCursor,
						kind: "expand",
					}),
					scrollIntoView: true,
					userEvent: "replacio.expand",
					annotations: replacioAnnotation.of("expand"),
				});
			} else if (!expansion.hasCursor) {
				view.dispatch({
					changes,
					userEvent: "replacio.expand",
					annotations: replacioAnnotation.of("expand"),
				});
			}
			return;
		}

		// Non-normalized trigger (e.g. NBSP "\u00a0" -> ASCII space " ")
		const insertWithTrigger =
			expansion.replacementText + expansion.normalizedTriggerChar;
		const changes = {
			from: pending.replaceFrom,
			to: pending.triggerPos + 1,
			insert: insertWithTrigger,
		};
		if (cursorRightAfterTrigger) {
			const newCursor = expansion.hasCursor
				? pending.replaceFrom + expansion.cursorOffset
				: pending.replaceFrom + expansion.replacementText.length + 1;
			const undoTo = pending.replaceFrom + expansion.replacementText.length + 1;
			view.dispatch({
				changes,
				selection: { anchor: newCursor },
				effects: setReplacioUndoEffect.of({
					from: pending.replaceFrom,
					to: undoTo,
					originalText: expansion.originalWithTrigger,
					cursorAfter: newCursor,
					kind: "expand",
				}),
				scrollIntoView: true,
				userEvent: "replacio.expand",
				annotations: replacioAnnotation.of("expand"),
			});
		} else if (!expansion.hasCursor) {
			view.dispatch({
				changes,
				userEvent: "replacio.expand",
				annotations: replacioAnnotation.of("expand"),
			});
		}
	} catch {
		// View may have been destroyed before the microtask ran
	}
}

function flushPendingComposing(
	view: EditorView,
	host: ReplacioExtensionHost
): void {
	const entry = pendingComposingByView.get(view);
	if (!entry || view.composing) {
		return;
	}
	clearPendingComposing(view);
	queueMicrotask(() => {
		applyPendingExpansion(view, host, entry.pending);
	});
}

export function createReplacioEditorExtension(
	host: ReplacioExtensionHost
): Extension {
	const updateExt = Prec.high(
		EditorView.updateListener.of((update) => {
			if (!update.docChanged) {
				if (!update.view.composing && pendingComposingByView.has(update.view)) {
					flushPendingComposing(update.view, host);
				}
				return;
			}

			clearPendingComposing(update.view);

			if (update.transactions.some((tr) => tr.annotation(replacioAnnotation))) {
				return;
			}

			const sel = update.state.selection;
			if (sel.ranges.length > 1 || !sel.main.empty) {
				return;
			}

			const settings = host.getSettings();
			const fileCtx = host.getActiveFileContext();
			if (!canRunInView(host, settings, fileCtx)) {
				return;
			}

			let changeCount = 0;
			let changedFromA = -1;
			let changedToA = -1;
			let changedFromB = -1;
			let changedToB = -1;
			let insertedText = "";

			for (const tr of update.transactions) {
				if (!tr.isUserEvent("input.type") || !tr.docChanged) {
					continue;
				}
				let trChanges = 0;
				let fA = -1;
				let tA = -1;
				let fB = -1;
				let tB = -1;
				let ins = "";
				tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
					trChanges++;
					fA = fromA;
					tA = toA;
					fB = fromB;
					tB = toB;
					ins = inserted.toString();
				});
				if (trChanges === 1 && ins.length > 0 && sel.main.head === tB) {
					changeCount = 1;
					changedFromA = fA;
					changedToA = tA;
					changedFromB = fB;
					changedToB = tB;
					insertedText = ins;
				}
			}

			if (changeCount !== 1 || !insertedText) {
				return;
			}

			const lastChar = insertedText[insertedText.length - 1];
			const triggerKind = classifyTriggerChar(lastChar);

			// Case A: Word-ending trigger (space or punctuation)
			if (
				triggerKind !== null &&
				(changedFromA === changedToA || insertedText.length > 1)
			) {
				const ruleIndex = host.getRuleIndex();
				if (ruleIndex.lengthsDesc.length > 0) {
					const triggerPos = changedToB - 1;
					const line = update.state.doc.lineAt(triggerPos);
					const beforeTrigger = update.state.doc.sliceString(
						line.from,
						triggerPos
					);
					const match = findRuleMatchIndexed(beforeTrigger, ruleIndex);
					if (match && !isProtectedAt(update.view, triggerPos, settings)) {
						const locale = getLocaleForHost(settings);
						const expansion = buildExpansion(match, triggerKind, lastChar, {
							locale,
							title: fileCtx.title,
							folder: fileCtx.folder,
						});
						const pending: PendingExpansion = {
							replaceFrom: line.from + match.startIndexInLine,
							triggerPos,
							matchedText: match.matchedText,
							rawTriggerChar: lastChar,
							expansion,
						};

						if (update.view.composing) {
							const timerId = globalThis.setTimeout(() => {
								flushPendingComposing(update.view, host);
							}, 30);
							pendingComposingByView.set(update.view, { pending, timerId });
							queueMicrotask(() => {
								flushPendingComposing(update.view, host);
							});
						} else {
							queueMicrotask(() => {
								applyPendingExpansion(update.view, host, pending);
							});
						}
						return;
					}
				}
			}

			// Case B: Optional sentence-start auto-capitalization
			if (
				!update.view.composing &&
				settings.autoCapitalize &&
				!(settings.disableAutoCapitalizeOnMobile && host.isMobile()) &&
				changedFromA === changedToA &&
				insertedText.length === 1 &&
				triggerKind === null
			) {
				const docBefore = update.state.doc.sliceString(
					Math.max(0, changedFromB - 200),
					changedFromB
				);
				if (
					shouldAutoCapitalize(docBefore, insertedText) &&
					!isProtectedAt(update.view, changedFromB, settings)
				) {
					const locale = getLocaleForHost(settings);
					const upper = insertedText.toLocaleUpperCase(locale);
					if (upper !== insertedText) {
						const charPos = changedFromB;
						const originalChar = insertedText;
						queueMicrotask(() => {
							if (!host.isDeviceEnabled() || update.view.composing) {
								return;
							}
							if (
								charPos < 0 ||
								charPos + 1 > update.view.state.doc.length ||
								update.view.state.doc.sliceString(charPos, charPos + 1) !==
									originalChar
							) {
								return;
							}
							try {
								const newCursor = charPos + upper.length;
								update.view.dispatch({
									changes: {
										from: charPos,
										to: charPos + 1,
										insert: upper,
									},
									selection: { anchor: newCursor },
									effects: setReplacioUndoEffect.of({
										from: charPos,
										to: newCursor,
										originalText: originalChar,
										cursorAfter: newCursor,
										kind: "autocap",
									}),
									scrollIntoView: true,
									userEvent: "replacio.autocap",
									annotations: replacioAnnotation.of("autocap"),
								});
							} catch {
								// View may have been destroyed before the microtask ran
							}
						});
					}
				}
			}
		})
	);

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
		compositionend(_event, view) {
			flushPendingComposing(view, host);
			return false;
		},
	});

	return [replacioUndoField, updateExt, keymapExt, domEventsExt];
}
