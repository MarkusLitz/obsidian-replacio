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
	replacementText: string;
	insertText: string;
	cursorOffset: number;
	consumeTrigger: boolean;
	hasCursor: boolean;
	normalizedTriggerChar: string;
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

export interface CompiledRuleIndex {
	activeCount: number;
	maxTriggerLength: number;
	lengthsDesc: number[];
	exactByLength: Map<number, Map<string, ReplacioRule>>;
	ciByLength: Map<number, Map<string, ReplacioRule>>;
}

export function compileRuleIndex(rules: ReplacioRule[]): CompiledRuleIndex {
	const exactByLength = new Map<number, Map<string, ReplacioRule>>();
	const ciByLength = new Map<number, Map<string, ReplacioRule>>();
	const lengthSet = new Set<number>();
	let activeCount = 0;
	let maxTriggerLength = 0;

	for (const rule of rules) {
		if (!rule.enabled) {
			continue;
		}
		activeCount++;
		const len = rule.trigger.length;
		if (len === 0) {
			continue;
		}
		lengthSet.add(len);
		if (len > maxTriggerLength) {
			maxTriggerLength = len;
		}

		if (rule.caseSensitive) {
			let bucket = exactByLength.get(len);
			if (!bucket) {
				bucket = new Map<string, ReplacioRule>();
				exactByLength.set(len, bucket);
			}
			if (!bucket.has(rule.trigger)) {
				bucket.set(rule.trigger, rule);
			}
		} else {
			const lower = rule.trigger.toLowerCase();
			let bucket = ciByLength.get(len);
			if (!bucket) {
				bucket = new Map<string, ReplacioRule>();
				ciByLength.set(len, bucket);
			}
			if (!bucket.has(lower)) {
				bucket.set(lower, rule);
			}
		}
	}

	const lengthsDesc = Array.from(lengthSet).sort((a, b) => b - a);
	return {
		activeCount,
		maxTriggerLength,
		lengthsDesc,
		exactByLength,
		ciByLength,
	};
}

export function findRuleMatchIndexed(
	lineBeforeCursor: string,
	index: CompiledRuleIndex
): RuleMatch | null {
	if (!lineBeforeCursor || index.lengthsDesc.length === 0) {
		return null;
	}

	const lineLen = lineBeforeCursor.length;
	for (const len of index.lengthsDesc) {
		if (len > lineLen) {
			continue;
		}
		const start = lineLen - len;
		const candidate = lineBeforeCursor.slice(start);

		const exactRule = index.exactByLength.get(len)?.get(candidate);
		const matchedRule =
			exactRule ??
			index.ciByLength.get(len)?.get(candidate.toLowerCase());

		if (!matchedRule) {
			continue;
		}

		const beforeTrigger = lineBeforeCursor.slice(0, start);
		if (!hasValidLeftBoundary(beforeTrigger, matchedRule.trigger)) {
			continue;
		}

		return {
			rule: matchedRule,
			matchedText: candidate,
			startIndexInLine: start,
		};
	}

	return null;
}

export function findRuleMatch(
	lineBeforeCursor: string,
	rules: ReplacioRule[]
): RuleMatch | null {
	if (!lineBeforeCursor || rules.length === 0) {
		return null;
	}
	return findRuleMatchIndexed(lineBeforeCursor, compileRuleIndex(rules));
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

	const normalizedTriggerChar = triggerKind === "space" ? " " : triggerChar;
	const replacementText = expanded.text;
	const hasCursor = expanded.hasCursor;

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
			insertText = expanded.text + normalizedTriggerChar;
			cursorOffset = insertText.length;
		}
	} else if (triggerKind === "punctuation") {
		insertText = expanded.text + normalizedTriggerChar;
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
			? match.matchedText + normalizedTriggerChar
			: match.matchedText;

	return {
		replacementText,
		insertText,
		cursorOffset,
		consumeTrigger,
		hasCursor,
		normalizedTriggerChar,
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
