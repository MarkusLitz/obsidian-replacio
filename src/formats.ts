import {
	ExchangeFormat,
	ImportMode,
	ReplacioRule,
	generateRuleId,
} from "./types";

export interface ReplacioJsonBackup {
	version: number;
	exportedAt: string;
	rules: Array<{
		id?: string;
		trigger: string;
		replacement: string;
		group?: string;
		enabled?: boolean;
		caseSensitive?: boolean;
	}>;
}

export interface MergeImportResult {
	rules: ReplacioRule[];
	added: number;
	updated: number;
	skipped: number;
}

export interface ExportFilePayload {
	content: string;
	extension: string;
	mimeType: string;
}

// ============================================================================
// 1. JSON
// ============================================================================

export function exportToJson(rules: ReplacioRule[]): string {
	const payload: ReplacioJsonBackup = {
		version: 1,
		exportedAt: new Date().toISOString(),
		rules: rules.map((r) => {
			const entry: ReplacioJsonBackup["rules"][number] = {
				id: r.id,
				trigger: r.trigger,
				replacement: r.replacement,
				group: r.group,
				enabled: r.enabled,
			};
			if (r.caseSensitive) {
				entry.caseSensitive = true;
			}
			return entry;
		}),
	};
	return JSON.stringify(payload, null, 2);
}

function ruleFromObject(raw: unknown): ReplacioRule | null {
	if (!raw || typeof raw !== "object") {
		return null;
	}
	const obj = raw as Record<string, unknown>;
	const triggerRaw =
		typeof obj.trigger === "string"
			? obj.trigger
			: typeof obj.shortcut === "string"
				? obj.shortcut
				: typeof obj.from === "string"
					? obj.from
					: "";
	const replacementRaw =
		typeof obj.replacement === "string"
			? obj.replacement
			: typeof obj.phrase === "string"
				? obj.phrase
				: typeof obj.expansion === "string"
					? obj.expansion
					: typeof obj.to === "string"
						? obj.to
						: null;

	const trigger = triggerRaw.trim();
	if (!trigger || replacementRaw === null) {
		return null;
	}

	const group =
		typeof obj.group === "string"
			? obj.group.trim()
			: typeof obj.tag === "string"
				? obj.tag.trim()
				: typeof obj.category === "string"
					? obj.category.trim()
					: "";

	const rule: ReplacioRule = {
		id: typeof obj.id === "string" && obj.id.trim() ? obj.id.trim() : generateRuleId(),
		trigger,
		replacement: replacementRaw,
		group,
		enabled: obj.enabled !== false,
	};
	if (obj.caseSensitive === true) {
		rule.caseSensitive = true;
	}
	return rule;
}

export function parseJsonImport(text: string): ReplacioRule[] {
	const parsed = JSON.parse(text) as unknown;
	const rules: ReplacioRule[] = [];

	if (Array.isArray(parsed)) {
		for (const item of parsed) {
			const r = ruleFromObject(item);
			if (r) {
				rules.push(r);
			}
		}
		return rules;
	}

	if (parsed && typeof parsed === "object") {
		const obj = parsed as Record<string, unknown>;
		if (Array.isArray(obj.rules)) {
			for (const item of obj.rules) {
				const r = ruleFromObject(item);
				if (r) {
					rules.push(r);
				}
			}
			return rules;
		}

		// Flat object map: { "omw": "On my way!" }
		for (const [key, val] of Object.entries(obj)) {
			const trigger = key.trim();
			if (trigger && typeof val === "string") {
				rules.push({
					id: generateRuleId(),
					trigger,
					replacement: val,
					group: "",
					enabled: true,
				});
			}
		}
		return rules;
	}

	throw new Error("Invalid JSON structure");
}

// ============================================================================
// 2. CSV (RFC-4180)
// ============================================================================

function escapeCsvCell(value: string): string {
	if (/[",\r\n;]/.test(value)) {
		return `"${value.replace(/"/g, "\"\"")}"`;
	}
	return value;
}

export function exportToCsv(rules: ReplacioRule[]): string {
	const rows: string[] = ["trigger,replacement,group,enabled,caseSensitive"];
	for (const r of rules) {
		rows.push(
			[
				escapeCsvCell(r.trigger),
				escapeCsvCell(r.replacement),
				escapeCsvCell(r.group),
				r.enabled ? "true" : "false",
				r.caseSensitive ? "true" : "false",
			].join(",")
		);
	}
	return rows.join("\r\n");
}

function detectCsvDelimiter(text: string): "," | ";" {
	// Inspect first non-quoted line outside quotes
	let inQuotes = false;
	let commas = 0;
	let semicolons = 0;

	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (ch === "\"") {
			if (inQuotes && text[i + 1] === "\"") {
				i++;
			} else {
				inQuotes = !inQuotes;
			}
		} else if (!inQuotes) {
			if (ch === "\n" || ch === "\r") {
				break;
			}
			if (ch === ",") {
				commas++;
			} else if (ch === ";") {
				semicolons++;
			}
		}
	}

	return semicolons > commas ? ";" : ",";
}

function parseCsvRows(text: string, delimiter: string): string[][] {
	const cleaned = text.replace(/^\uFEFF/, "");
	const rows: string[][] = [];
	let currentRow: string[] = [];
	let currentCell = "";
	let inQuotes = false;
	let atCellStart = true;

	for (let i = 0; i < cleaned.length; i++) {
		const ch = cleaned[i];

		if (inQuotes) {
			if (ch === "\"") {
				if (cleaned[i + 1] === "\"") {
					currentCell += "\"";
					i++;
				} else {
					inQuotes = false;
				}
			} else {
				currentCell += ch;
			}
			atCellStart = false;
			continue;
		}

		if (atCellStart && ch === "\"") {
			inQuotes = true;
			atCellStart = false;
			continue;
		}

		if (ch === delimiter) {
			currentRow.push(currentCell);
			currentCell = "";
			atCellStart = true;
			continue;
		}

		if (ch === "\r" || ch === "\n") {
			if (ch === "\r" && cleaned[i + 1] === "\n") {
				i++;
			}
			currentRow.push(currentCell);
			if (currentRow.length > 1 || currentRow[0] !== "") {
				rows.push(currentRow);
			}
			currentRow = [];
			currentCell = "";
			atCellStart = true;
			continue;
		}

		currentCell += ch;
		atCellStart = false;
	}

	if (currentCell.length > 0 || currentRow.length > 0) {
		currentRow.push(currentCell);
		if (currentRow.length > 1 || currentRow[0] !== "") {
			rows.push(currentRow);
		}
	}

	return rows;
}

function parseBoolFlag(raw: string | undefined, fallback: boolean): boolean {
	if (raw === undefined) {
		return fallback;
	}
	const val = raw.trim().toLowerCase();
	if (val === "" ) {
		return fallback;
	}
	if (val === "false" || val === "0" || val === "no" || val === "nein") {
		return false;
	}
	if (val === "true" || val === "1" || val === "yes" || val === "ja") {
		return true;
	}
	return fallback;
}

export function parseCsvImport(text: string): ReplacioRule[] {
	if (!text.trim()) {
		return [];
	}
	const delimiter = detectCsvDelimiter(text);
	const rows = parseCsvRows(text, delimiter);
	if (rows.length === 0) {
		return [];
	}

	let startIdx = 0;
	const firstCol = (rows[0][0] ?? "").trim().toLowerCase();
	const secondCol = (rows[0][1] ?? "").trim().toLowerCase();
	if (
		(firstCol === "trigger" ||
			firstCol === "shortcut" ||
			firstCol === "kürzel" ||
			firstCol === "kuerzel") &&
		(secondCol === "replacement" ||
			secondCol === "phrase" ||
			secondCol === "ersetzung" ||
			secondCol === "expansion")
	) {
		startIdx = 1;
	}

	const rules: ReplacioRule[] = [];
	for (let i = startIdx; i < rows.length; i++) {
		const row = rows[i];
		const trigger = (row[0] ?? "").trim();
		const replacement = row[1] ?? "";
		if (!trigger) {
			continue;
		}
		const group = (row[2] ?? "").trim();
		const enabled = parseBoolFlag(row[3], true);
		const caseSensitive = parseBoolFlag(row[4], false);

		const rule: ReplacioRule = {
			id: generateRuleId(),
			trigger,
			replacement,
			group,
			enabled,
		};
		if (caseSensitive) {
			rule.caseSensitive = true;
		}
		rules.push(rule);
	}

	return rules;
}

// ============================================================================
// 3. macOS Text Replacements (.plist)
// ============================================================================

function escapeXml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&apos;");
}

function unescapeXml(value: string): string {
	return value
		.replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
			String.fromCodePoint(parseInt(hex, 16))
		)
		.replace(/&#(\d+);/g, (_m, dec: string) =>
			String.fromCodePoint(parseInt(dec, 10))
		)
		.replace(/&apos;/g, "'")
		.replace(/&quot;/g, "\"")
		.replace(/&gt;/g, ">")
		.replace(/&lt;/g, "<")
		.replace(/&amp;/g, "&");
}

export function exportToPlist(rules: ReplacioRule[]): string {
	const items = rules
		.map(
			(r) =>
				`\t<dict>\n` +
				`\t\t<key>phrase</key>\n` +
				`\t\t<string>${escapeXml(r.replacement)}</string>\n` +
				`\t\t<key>shortcut</key>\n` +
				`\t\t<string>${escapeXml(r.trigger)}</string>\n` +
				`\t</dict>`
		)
		.join("\n");

	return [
		`<?xml version="1.0" encoding="UTF-8"?>`,
		`<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">`,
		`<plist version="1.0">`,
		`<array>`,
		items,
		`</array>`,
		`</plist>`,
	]
		.filter((line) => line !== "")
		.join("\n");
}

export function parsePlistImport(text: string): ReplacioRule[] {
	const rules: ReplacioRule[] = [];
	const dictRe = /<dict\b[^>]*>([\s\S]*?)<\/dict>/gi;
	const pairRe = /<key>([\s\S]*?)<\/key>\s*<string>([\s\S]*?)<\/string>/gi;

	let dictMatch: RegExpExecArray | null;
	while ((dictMatch = dictRe.exec(text)) !== null) {
		const block = dictMatch[1];
		let shortcut = "";
		let phrase: string | null = null;

		pairRe.lastIndex = 0;
		let pairMatch: RegExpExecArray | null;
		while ((pairMatch = pairRe.exec(block)) !== null) {
			const key = unescapeXml(pairMatch[1]).trim().toLowerCase();
			const val = unescapeXml(pairMatch[2]);
			if (key === "shortcut" || key === "trigger") {
				shortcut = val.trim();
			} else if (key === "phrase" || key === "replacement") {
				phrase = val;
			}
		}

		if (shortcut && phrase !== null) {
			rules.push({
				id: generateRuleId(),
				trigger: shortcut,
				replacement: phrase,
				group: "",
				enabled: true,
			});
		}
	}

	return rules;
}

// ============================================================================
// 4. AutoHotkey Hotstrings (.ahk)
// ============================================================================

function escapeAhkSingleLine(text: string): string {
	return text
		.replace(/`/g, "``")
		.replace(/\t/g, "`t");
}

function unescapeAhkText(text: string): string {
	return text.replace(/`([`nrt,;%])/gi, (_match, ch: string) => {
		switch (ch.toLowerCase()) {
			case "`":
				return "`";
			case "n":
				return "\n";
			case "r":
				return "";
			case "t":
				return "\t";
			default:
				return ch;
		}
	});
}

function hasAhkCaseSensitiveOption(opts: string): boolean {
	// Detect "C" or "c" not followed by "0" or "1" (C1 means do not conform to typed case, C0 is default)
	return /(?:^|[^a-zA-Z0-9])c(?![01])/i.test(opts);
}

export function exportToAhk(rules: ReplacioRule[]): string {
	const lines: string[] = [
		"; Replacio AutoHotkey Hotstrings Export",
		"; Encoding: UTF-8",
		"",
	];

	for (const r of rules) {
		const opts = r.caseSensitive ? "C" : "";
		const normalizedReplacement = r.replacement.replace(/\r\n/g, "\n");
		if (normalizedReplacement.includes("\n")) {
			lines.push(`:${opts}:${r.trigger}::`);
			lines.push("(");
			lines.push(normalizedReplacement);
			lines.push(")");
		} else {
			lines.push(`:${opts}:${r.trigger}::${escapeAhkSingleLine(normalizedReplacement)}`);
		}
	}

	return lines.join("\n");
}

export function parseAhkImport(text: string): ReplacioRule[] {
	const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
	const rules: ReplacioRule[] = [];

	for (let i = 0; i < lines.length; i++) {
		const rawLine = lines[i];
		const trimmed = rawLine.trim();
		if (!trimmed || trimmed.startsWith(";")) {
			continue;
		}

		// Match :options:trigger::replacement
		const match = rawLine.match(/^\s*:([^:]*):(.+?)::(.*)$/);
		if (!match) {
			continue;
		}

		const opts = match[1];
		const trigger = match[2].trim();
		const rest = match[3];
		if (!trigger) {
			continue;
		}

		const caseSensitive = hasAhkCaseSensitiveOption(opts);
		let replacement = rest;

		// Check for AHK continuation section: next non-empty line starts with "("
		if (rest.trim() === "" || rest.trim().startsWith(";")) {
			let nextIdx = i + 1;
			while (nextIdx < lines.length && lines[nextIdx].trim() === "") {
				nextIdx++;
			}
			if (nextIdx < lines.length && lines[nextIdx].trim().startsWith("(")) {
				const bodyLines: string[] = [];
				let endIdx = nextIdx + 1;
				while (endIdx < lines.length) {
					if (lines[endIdx].trim() === ")") {
						break;
					}
					bodyLines.push(lines[endIdx]);
					endIdx++;
				}
				replacement = bodyLines.join("\n");
				i = endIdx;
			}
		} else {
			replacement = unescapeAhkText(rest);
		}

		const rule: ReplacioRule = {
			id: generateRuleId(),
			trigger,
			replacement,
			group: "",
			enabled: true,
		};
		if (caseSensitive) {
			rule.caseSensitive = true;
		}
		rules.push(rule);
	}

	return rules;
}

// ============================================================================
// Auto-detection, Dispatch & Merging
// ============================================================================

export function detectExchangeFormat(
	filename: string,
	content: string
): ExchangeFormat {
	const lowerName = filename.trim().toLowerCase();
	if (lowerName.endsWith(".json")) {
		return "json";
	}
	if (lowerName.endsWith(".csv")) {
		return "csv";
	}
	if (lowerName.endsWith(".plist")) {
		return "plist";
	}
	if (lowerName.endsWith(".ahk")) {
		return "ahk";
	}

	const trimmed = content.trim();
	if (trimmed.startsWith("<") && /<plist\b|<dict\b/i.test(trimmed)) {
		return "plist";
	}
	if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
		return "json";
	}
	if (/^\s*:[^:]*:.+?::/m.test(trimmed)) {
		return "ahk";
	}
	return "csv";
}

export function parseRulesByFormat(
	format: ExchangeFormat,
	content: string
): ReplacioRule[] {
	switch (format) {
		case "json":
			return parseJsonImport(content);
		case "csv":
			return parseCsvImport(content);
		case "plist":
			return parsePlistImport(content);
		case "ahk":
			return parseAhkImport(content);
	}
}

export function exportRulesByFormat(
	format: ExchangeFormat,
	rules: ReplacioRule[]
): ExportFilePayload {
	switch (format) {
		case "json":
			return {
				content: exportToJson(rules),
				extension: "json",
				mimeType: "application/json;charset=utf-8",
			};
		case "csv":
			return {
				content: exportToCsv(rules),
				extension: "csv",
				mimeType: "text/csv;charset=utf-8",
			};
		case "plist":
			return {
				content: exportToPlist(rules),
				extension: "plist",
				mimeType: "application/xml;charset=utf-8",
			};
		case "ahk":
			return {
				content: exportToAhk(rules),
				extension: "ahk",
				mimeType: "text/plain;charset=utf-8",
			};
	}
}

function getRuleMergeKey(rule: ReplacioRule): string {
	return rule.caseSensitive
		? `exact:${rule.trigger}`
		: `ci:${rule.trigger.toLowerCase()}`;
}

export function mergeImportedRules(
	existing: ReplacioRule[],
	incoming: ReplacioRule[],
	mode: ImportMode
): MergeImportResult {
	if (mode === "replace") {
		const deduped: ReplacioRule[] = [];
		const seen = new Set<string>();
		let skipped = 0;

		for (const item of incoming) {
			const key = getRuleMergeKey(item);
			if (seen.has(key)) {
				skipped++;
				continue;
			}
			seen.add(key);
			deduped.push({ ...item, id: item.id || generateRuleId() });
		}

		return {
			rules: deduped,
			added: deduped.length,
			updated: 0,
			skipped,
		};
	}

	const result = existing.map((r) => ({ ...r }));
	const indexByExactKey = new Map<string, number>();
	const indexByLowerTrigger = new Map<string, number>();

	result.forEach((r, idx) => {
		indexByExactKey.set(getRuleMergeKey(r), idx);
		indexByLowerTrigger.set(r.trigger.toLowerCase(), idx);
	});

	let added = 0;
	let updated = 0;
	let skipped = 0;

	for (const item of incoming) {
		const exactIdx = indexByExactKey.get(getRuleMergeKey(item));
		const existingIdx =
			exactIdx !== undefined
				? exactIdx
				: !item.caseSensitive
					? indexByLowerTrigger.get(item.trigger.toLowerCase())
					: undefined;

		if (existingIdx !== undefined) {
			if (mode === "merge-overwrite") {
				const prev = result[existingIdx];
				const nextRule: ReplacioRule = {
					...item,
					id: prev.id,
				};
				result[existingIdx] = nextRule;
				updated++;
			} else {
				skipped++;
			}
			continue;
		}

		const created: ReplacioRule = {
			...item,
			id: item.id || generateRuleId(),
		};
		const newIdx = result.length;
		result.push(created);
		indexByExactKey.set(getRuleMergeKey(created), newIdx);
		if (!indexByLowerTrigger.has(created.trigger.toLowerCase())) {
			indexByLowerTrigger.set(created.trigger.toLowerCase(), newIdx);
		}
		added++;
	}

	return { rules: result, added, updated, skipped };
}
