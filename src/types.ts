export type UiLanguage = "auto" | "de" | "en";
export type ImportMode = "merge-keep" | "merge-overwrite" | "replace";
export type ExchangeFormat = "json" | "csv" | "plist" | "ahk";

export interface ReplacioRule {
	id: string;
	trigger: string;
	replacement: string;
	group: string;
	enabled: boolean;
	caseSensitive?: boolean;
}

export interface ReplacioSettings {
	enabled: boolean;
	language: UiLanguage;
	backspaceUndo: boolean;
	autoCapitalize: boolean;
	disableAutoCapitalizeOnMobile: boolean;
	protectMarkdownContext: boolean;
	excludedFolders: string[];
	rules: ReplacioRule[];
}

export const DEFAULT_SETTINGS: ReplacioSettings = {
	enabled: true,
	language: "auto",
	backspaceUndo: true,
	autoCapitalize: false,
	disableAutoCapitalizeOnMobile: true,
	protectMarkdownContext: true,
	excludedFolders: [],
	rules: [],
};

let idCounter = 0;

export function generateRuleId(): string {
	idCounter = (idCounter + 1) % 1_000_000;
	return `r_${Date.now().toString(36)}_${idCounter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeRule(raw: unknown): ReplacioRule | null {
	if (!raw || typeof raw !== "object") {
		return null;
	}
	const obj = raw as Record<string, unknown>;
	const trigger = typeof obj.trigger === "string" ? obj.trigger.trim() : "";
	const replacement = typeof obj.replacement === "string" ? obj.replacement : "";
	if (!trigger) {
		return null;
	}
	const id = typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : generateRuleId();
	const group = typeof obj.group === "string" ? obj.group.trim() : "";
	const enabled = obj.enabled !== false;
	const caseSensitive = obj.caseSensitive === true ? true : undefined;

	const rule: ReplacioRule = {
		id,
		trigger,
		replacement,
		group,
		enabled,
	};
	if (caseSensitive) {
		rule.caseSensitive = true;
	}
	return rule;
}

export function normalizeExcludedFolders(raw: unknown): string[] {
	if (!Array.isArray(raw)) {
		return [];
	}
	const seen = new Set<string>();
	const result: string[] = [];
	for (const entry of raw) {
		if (typeof entry !== "string") {
			continue;
		}
		const cleaned = entry
			.replace(/\\/g, "/")
			.replace(/^\/+|\/+$/g, "")
			.trim();
		if (!cleaned) {
			continue;
		}
		const key = cleaned.toLowerCase();
		if (seen.has(key)) {
			continue;
		}
		seen.add(key);
		result.push(cleaned);
	}
	return result;
}

export function normalizeSettings(raw: unknown): ReplacioSettings {
	if (!raw || typeof raw !== "object") {
		return {
			...DEFAULT_SETTINGS,
			excludedFolders: [],
			rules: [],
		};
	}
	const obj = raw as Record<string, unknown>;
	const language: UiLanguage =
		obj.language === "de" || obj.language === "en" || obj.language === "auto"
			? obj.language
			: "auto";

	const rules: ReplacioRule[] = [];
	if (Array.isArray(obj.rules)) {
		for (const item of obj.rules) {
			const normalized = normalizeRule(item);
			if (normalized) {
				rules.push(normalized);
			}
		}
	}

	return {
		enabled: obj.enabled !== false,
		language,
		backspaceUndo: obj.backspaceUndo !== false,
		autoCapitalize: obj.autoCapitalize === true,
		disableAutoCapitalizeOnMobile: obj.disableAutoCapitalizeOnMobile !== false,
		protectMarkdownContext: obj.protectMarkdownContext !== false,
		excludedFolders: normalizeExcludedFolders(obj.excludedFolders),
		rules,
	};
}

export function findDuplicateRule(
	rules: ReplacioRule[],
	trigger: string,
	caseSensitive: boolean,
	excludeId?: string
): ReplacioRule | null {
	const trimmed = trigger.trim();
	if (!trimmed) {
		return null;
	}
	const lower = trimmed.toLowerCase();
	for (const rule of rules) {
		if (excludeId && rule.id === excludeId) {
			continue;
		}
		const existing = rule.trigger.trim();
		if (!existing) {
			continue;
		}
		if (caseSensitive && rule.caseSensitive) {
			if (existing === trimmed) {
				return rule;
			}
		} else if (existing.toLowerCase() === lower) {
			return rule;
		}
	}
	return null;
}
