import {
	PlaceholderContext,
	applySmartCase,
	expandPlaceholders,
} from "./placeholders";
import { ReplacioRule } from "./types";

export const SPACE_TRIGGERS = new Set<string>([" ", "\u00a0"]);
export const PUNCTUATION_TRIGGERS = new Set<string>([
	".",
	",",
	";",
	":",
	"!",
	"?",
	")",
	"]",
	"}",
	"\"",
	"'",
	"»",
	"›",
	"…",
]);

export type TriggerKind = "space" | "punctuation" | "tab" | "enter";

export interface RuleMatch {
	rule: ReplacioRule;
	matchedText: string;
	startIndexInLine: number;
}

export interface BuiltExpansion {
	insertText: string;
	cursorOffset: number;
	consumeTrigger: boolean;
	originalWithTrigger: string;
}

const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const OPENING_WRAPPER_CHARS = new Set<string>([
	"(",
	"[",
	"{",
	"\"",
	"'",
	"„",
	"«",
	"‹",
	"“",
	"‘",
	"—",
	"–",
	">",
]);
const URL_TOKEN_START_RE = /(?:https?:\/\/|file:\/\/|mailto:|www\.)\S*$/i;

export function classifyTriggerChar(ch: string): "space" | "punctuation" | null {
	if (SPACE_TRIGGERS.has(ch)) {
		return "space";
	}
	if (PUNCTUATION_TRIGGERS.has(ch)) {
		return "punctuation";
	}
	return null;
}

export function hasValidLeftBoundary(
	lineBeforeTrigger: string,
	_trigger: string
): boolean {
	if (lineBeforeTrigger.length === 0) {
		return true;
	}

	const prevChar = lineBeforeTrigger[lineBeforeTrigger.length - 1];
	if (WORD_CHAR_RE.test(prevChar)) {
		return false;
	}

	// Reject tokens attached inside URLs or paths (e.g. https://site.com/omw)
	const trailingTokenMatch = lineBeforeTrigger.match(/\S+$/);
	if (trailingTokenMatch && URL_TOKEN_START_RE.test(trailingTokenMatch[0])) {
		return false;
	}

	if (/\s/.test(prevChar) || OPENING_WRAPPER_CHARS.has(prevChar)) {
		return true;
	}

	// Also allow list bullets like "- omw" or "* omw" when spaced, already handled by \s;
	// reject direct path/email separators like "foo/omw" or "user@omw" or "foo.omw".
	if (prevChar === "/" || prevChar === "@" || prevChar === ".") {
		return false;
	}

	return true;
}

export function findRuleMatch(
	lineBeforeCursor: string,
	rules: ReplacioRule[]
): RuleMatch | null {
	if (!lineBeforeCursor || rules.length === 0) {
		return null;
	}

	const activeRules = rules
		.filter((r) => r.enabled && r.trigger.length > 0)
		.slice()
		.sort((a, b) => b.trigger.length - a.trigger.length);

	for (const rule of activeRules) {
		const len = rule.trigger.length;
		if (lineBeforeCursor.length < len) {
			continue;
		}
		const start = lineBeforeCursor.length - len;
		const candidate = lineBeforeCursor.slice(start);
		const matches = rule.caseSensitive
			? candidate === rule.trigger
			: candidate.toLowerCase() === rule.trigger.toLowerCase();

		if (!matches) {
			continue;
		}

		const beforeTrigger = lineBeforeCursor.slice(0, start);
		if (!hasValidLeftBoundary(beforeTrigger, rule.trigger)) {
			continue;
		}

		return {
			rule,
			matchedText: candidate,
			startIndexInLine: start,
		};
	}

	return null;
}

export function buildExpansion(
	match: RuleMatch,
	triggerKind: TriggerKind,
	triggerChar: string,
	context: PlaceholderContext = {}
): BuiltExpansion {
	const casedReplacement = applySmartCase(
		match.matchedText,
		match.rule.trigger,
		match.rule.replacement,
		Boolean(match.rule.caseSensitive)
	);
	const expanded = expandPlaceholders(casedReplacement, context);

	let insertText = expanded.text;
	let cursorOffset =
		expanded.hasCursor && expanded.cursorOffset !== null
			? expanded.cursorOffset
			: expanded.text.length;
	let consumeTrigger = false;

	if (triggerKind === "space") {
		if (expanded.hasCursor) {
			// Suppress redundant triggering space when {{cursor}} is used
			consumeTrigger = true;
		} else {
			insertText = expanded.text + triggerChar;
			cursorOffset = insertText.length;
		}
	} else if (triggerKind === "punctuation") {
		insertText = expanded.text + triggerChar;
		cursorOffset =
			expanded.hasCursor && expanded.cursorOffset !== null
				? expanded.cursorOffset
				: insertText.length;
	} else if (triggerKind === "tab") {
		consumeTrigger = true;
	} else if (triggerKind === "enter") {
		// If {{cursor}} is present, keep cursor cleanly at {{cursor}} without adding a trailing newline.
		consumeTrigger = expanded.hasCursor;
	}

	const originalWithTrigger =
		triggerKind === "space" || triggerKind === "punctuation"
			? match.matchedText + triggerChar
			: match.matchedText;

	return {
		insertText,
		cursorOffset,
		consumeTrigger,
		originalWithTrigger,
	};
}

const SINGLE_LOWER_UNICODE_RE = /^\p{Ll}$/u;
const SENTENCE_END_BEFORE_CURSOR_RE = /([.!?])(["'”’»›)\]]*[\s\u00a0]+)$/;

export function shouldAutoCapitalize(
	docBeforeCursor: string,
	typedChar: string
): boolean {
	if (!SINGLE_LOWER_UNICODE_RE.test(typedChar)) {
		return false;
	}
	if (!docBeforeCursor) {
		return false;
	}

	const match = docBeforeCursor.match(SENTENCE_END_BEFORE_CURSOR_RE);
	if (!match || match.index === undefined) {
		return false;
	}

	const punctuationIndex = match.index;
	const punct = match[1];
	const beforePunct = docBeforeCursor.slice(0, punctuationIndex);

	// Skip ellipses like "... "
	if (punct === "." && beforePunct.endsWith(".")) {
		return false;
	}

	// Skip Markdown ordered list prefixes like "1. " or "  2. " at start of line
	if (punct === ".") {
		const lastLineStart = beforePunct.lastIndexOf("\n") + 1;
		const linePrefix = beforePunct.slice(lastLineStart);
		if (/^\s*\d+$/.test(linePrefix)) {
			return false;
		}
	}

	// Skip domain/abbreviation-like endings attached to a scheme or ending without a word before
	if (!/[\p{L}\p{N})”’"'»›\]]$/u.test(beforePunct)) {
		return false;
	}

	return true;
}
