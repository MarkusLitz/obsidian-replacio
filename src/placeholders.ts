export interface PlaceholderContext {
	now?: Date;
	locale?: string;
	title?: string;
	folder?: string;
}

export interface ExpandedTemplate {
	text: string;
	cursorOffset: number | null;
	hasCursor: boolean;
}

const PLACEHOLDER_TOKEN_SPLIT_RE = /(\{\{[^}]+\}\})/g;
const EXACT_TOKEN_RE = /^\{\{([^}]+)\}\}$/;
const UNICODE_LETTERS_RE = /\p{L}/gu;
const SINGLE_UNICODE_LETTER_RE = /\p{L}/u;

export function applySmartCase(
	typedTrigger: string,
	_ruleTrigger: string,
	replacement: string,
	caseSensitive = false
): string {
	if (caseSensitive) {
		return replacement;
	}
	const letters = typedTrigger.match(UNICODE_LETTERS_RE);
	if (!letters || letters.length === 0) {
		return replacement;
	}
	const joinedLetters = letters.join("");
	const isAllLower = joinedLetters === joinedLetters.toLowerCase();
	if (isAllLower) {
		return replacement;
	}

	const isAllUpper =
		letters.length >= 2 &&
		joinedLetters === joinedLetters.toUpperCase() &&
		joinedLetters !== joinedLetters.toLowerCase();

	const firstLetter = letters[0];
	const isCapitalized =
		firstLetter === firstLetter.toUpperCase() &&
		firstLetter !== firstLetter.toLowerCase();

	if (!isAllUpper && !isCapitalized) {
		return replacement;
	}

	const parts = replacement.split(PLACEHOLDER_TOKEN_SPLIT_RE);
	if (isAllUpper) {
		return parts
			.map((part) => (EXACT_TOKEN_RE.test(part) ? part : part.toUpperCase()))
			.join("");
	}

	// Capitalize only the first Unicode letter in the first non-placeholder segment
	let capitalized = false;
	return parts
		.map((part) => {
			if (capitalized || EXACT_TOKEN_RE.test(part)) {
				return part;
			}
			const match = part.match(SINGLE_UNICODE_LETTER_RE);
			if (!match || match.index === undefined) {
				return part;
			}
			capitalized = true;
			const idx = match.index;
			return part.slice(0, idx) + match[0].toUpperCase() + part.slice(idx + match[0].length);
		})
		.join("");
}

function pad2(n: number): string {
	return String(n).padStart(2, "0");
}

export function formatDateToken(date: Date, format: string): string {
	const fullYear = String(date.getFullYear());
	const shortYear = fullYear.slice(-2);
	const month = pad2(date.getMonth() + 1);
	const day = pad2(date.getDate());
	const hours = pad2(date.getHours());
	const minutes = pad2(date.getMinutes());
	const seconds = pad2(date.getSeconds());

	return format.replace(/YYYY|YY|MM|DD|HH|mm|ss/g, (token) => {
		switch (token) {
			case "YYYY":
				return fullYear;
			case "YY":
				return shortYear;
			case "MM":
				return month;
			case "DD":
				return day;
			case "HH":
				return hours;
			case "mm":
				return minutes;
			case "ss":
				return seconds;
			default:
				return token;
		}
	});
}

function formatLocalizedDate(date: Date, locale?: string): string {
	try {
		return new Intl.DateTimeFormat(locale, {
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
		}).format(date);
	} catch {
		return formatDateToken(date, "YYYY-MM-DD");
	}
}

function formatLocalizedTime(date: Date, locale?: string): string {
	try {
		return new Intl.DateTimeFormat(locale, {
			hour: "2-digit",
			minute: "2-digit",
		}).format(date);
	} catch {
		return formatDateToken(date, "HH:mm");
	}
}

function formatLocalizedDateTime(date: Date, locale?: string): string {
	try {
		return new Intl.DateTimeFormat(locale, {
			year: "numeric",
			month: "2-digit",
			day: "2-digit",
			hour: "2-digit",
			minute: "2-digit",
		}).format(date);
	} catch {
		return formatDateToken(date, "YYYY-MM-DD HH:mm");
	}
}

export function expandPlaceholders(
	template: string,
	context: PlaceholderContext = {}
): ExpandedTemplate {
	const now = context.now ?? new Date();
	const locale = context.locale;
	const parts = template.split(PLACEHOLDER_TOKEN_SPLIT_RE);

	let output = "";
	let cursorOffset: number | null = null;

	for (const part of parts) {
		const tokenMatch = part.match(EXACT_TOKEN_RE);
		if (!tokenMatch) {
			output += part;
			continue;
		}

		const inner = tokenMatch[1].trim();
		if (inner === "cursor") {
			if (cursorOffset === null) {
				cursorOffset = output.length;
			}
			continue;
		}
		if (inner === "date") {
			output += formatLocalizedDate(now, locale);
			continue;
		}
		if (inner === "time") {
			output += formatLocalizedTime(now, locale);
			continue;
		}
		if (inner === "datetime") {
			output += formatLocalizedDateTime(now, locale);
			continue;
		}
		if (inner.startsWith("date:")) {
			output += formatDateToken(now, inner.slice("date:".length));
			continue;
		}
		if (inner.startsWith("time:")) {
			output += formatDateToken(now, inner.slice("time:".length));
			continue;
		}
		if (inner.startsWith("datetime:")) {
			output += formatDateToken(now, inner.slice("datetime:".length));
			continue;
		}
		if (inner === "title") {
			output += context.title ?? "";
			continue;
		}
		if (inner === "folder") {
			output += context.folder ?? "";
			continue;
		}

		// Unknown placeholder stays literal
		output += part;
	}

	return {
		text: output,
		cursorOffset,
		hasCursor: cursorOffset !== null,
	};
}
