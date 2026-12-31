import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import esbuild from "esbuild";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "replacio-test-"));
const obsidianStubFile = path.join(tmpDir, "obsidian-stub.ts");
const entryFile = path.join(tmpDir, "bundle-entry.ts");
const outFile = path.join(tmpDir, "bundle.mjs");

fs.writeFileSync(
	obsidianStubFile,
	`
let mockLanguage = "en";
export function __setMockLanguage(lang: string): void { mockLanguage = lang; }
export function getLanguage(): string { return mockLanguage; }
export const moment = { locale: () => mockLanguage };
`
);

const projectRoot = process.cwd();
fs.writeFileSync(
	entryFile,
	`
export * from ${JSON.stringify(path.join(projectRoot, "src/types.ts"))};
export * from ${JSON.stringify(path.join(projectRoot, "src/deviceState.ts"))};
export * from ${JSON.stringify(path.join(projectRoot, "src/i18n.ts"))};
export * from ${JSON.stringify(path.join(projectRoot, "src/placeholders.ts"))};
export * from ${JSON.stringify(path.join(projectRoot, "src/markdownContext.ts"))};
export * from ${JSON.stringify(path.join(projectRoot, "src/matcher.ts"))};
export * from ${JSON.stringify(path.join(projectRoot, "src/formats.ts"))};
export * from ${JSON.stringify(path.join(projectRoot, "src/editorExtension.ts"))};
export { EditorState } from "@codemirror/state";
export { EditorView, keymap } from "@codemirror/view";
export { __setMockLanguage } from "obsidian";
`
);

await esbuild.build({
	entryPoints: [entryFile],
	bundle: true,
	format: "esm",
	platform: "node",
	target: "es2021",
	outfile: outFile,
	nodePaths: [path.join(projectRoot, "node_modules")],
	alias: {
		obsidian: obsidianStubFile,
	},
});

const mod = await import(outFile);

test.after(() => {
	fs.rmSync(tmpDir, { recursive: true, force: true });
});

const sampleRules = [
	{
		id: "1",
		trigger: "omw",
		replacement: "On my way!",
		group: "General",
		enabled: true,
	},
	{
		id: "2",
		trigger: "btw",
		replacement: "by the way",
		group: "General",
		enabled: true,
	},
	{
		id: "3",
		trigger: "(mfg)",
		replacement: "Mit freundlichen Grüßen\n{{cursor}}",
		group: "Email",
		enabled: true,
	},
	{
		id: "4",
		trigger: "(c)",
		replacement: "©",
		group: "Symbols",
		enabled: true,
	},
	{
		id: "5",
		trigger: ";mail",
		replacement: "markus@example.com",
		group: "Email",
		enabled: true,
	},
	{
		id: "6",
		trigger: ";mailwork",
		replacement: "markus.litz@company.example",
		group: "Email",
		enabled: true,
	},
	{
		id: "7",
		trigger: "ID",
		replacement: "Id-{{date:YYYY-MM-DD}}",
		group: "Exact",
		enabled: true,
		caseSensitive: true,
	},
	{
		id: "8",
		trigger: "off",
		replacement: "disabled rule",
		group: "",
		enabled: false,
	},
];

test("matching engine enforces word boundaries, symbols, longest match, and enabled flag", () => {
	assert.equal(mod.findRuleMatch("omw", sampleRules)?.rule.id, "1");
	assert.equal(mod.findRuleMatch("I am omw", sampleRules)?.rule.id, "1");
	assert.equal(mod.findRuleMatch("fomw", sampleRules), null);
	assert.equal(mod.findRuleMatch("https://example.com/omw", sampleRules), null);
	assert.equal(mod.findRuleMatch("user@omw", sampleRules), null);

	// Symbol and wrapped triggers
	assert.equal(mod.findRuleMatch("Text (mfg)", sampleRules)?.rule.id, "3");
	assert.equal(mod.findRuleMatch("(c)", sampleRules)?.rule.id, "4");
	assert.equal(mod.findRuleMatch(";mail", sampleRules)?.rule.id, "5");
	assert.equal(mod.findRuleMatch("Email: ;mail", sampleRules)?.rule.id, "5");

	// Longest match wins
	assert.equal(mod.findRuleMatch(";mailwork", sampleRules)?.rule.id, "6");

	// Disabled rule ignored
	assert.equal(mod.findRuleMatch("off", sampleRules), null);

	// Case-sensitive rule requires exact match
	assert.equal(mod.findRuleMatch("id", sampleRules), null);
	assert.equal(mod.findRuleMatch("ID", sampleRules)?.rule.id, "7");
});

test("Smart-Case transforms output while preserving placeholder tokens and respecting caseSensitive", () => {
	assert.equal(mod.applySmartCase("omw", "omw", "On my way!", false), "On my way!");
	assert.equal(mod.applySmartCase("Btw", "btw", "by the way", false), "By the way");
	assert.equal(mod.applySmartCase("OMW", "omw", "On my way!", false), "ON MY WAY!");

	// Placeholders remain untouched even when trigger is ALL CAPS
	assert.equal(
		mod.applySmartCase("SIG", "sig", "Best {{cursor}} on {{date:DD.MM.YYYY}}", false),
		"BEST {{cursor}} ON {{date:DD.MM.YYYY}}"
	);

	// Case-sensitive rule preserves exact replacement
	assert.equal(
		mod.applySmartCase("ID", "ID", "Id-{{date:YYYY-MM-DD}}", true),
		"Id-{{date:YYYY-MM-DD}}"
	);
});

test("placeholders expand date, time, datetime, custom formats, title, folder, and cursor", () => {
	const fixed = new Date(2026, 11, 6, 9, 5, 7); // 2026-12-06 09:05:07
	const res = mod.expandPlaceholders(
		"Note {{title}} in {{folder}} on {{date:DD.MM.YYYY}} at {{time:HH:mm:ss}} ({{datetime:YY-MM-DD HH:mm}}) -> {{cursor}}end",
		{ now: fixed, locale: "de-DE", title: "Meeting", folder: "Work/Projects" }
	);

	assert.equal(res.hasCursor, true);
	assert.equal(
		res.text,
		"Note Meeting in Work/Projects on 06.12.2026 at 09:05:07 (26-12-06 09:05) -> end"
	);
	assert.equal(res.cursorOffset, res.text.length - 3);

	const localized = mod.expandPlaceholders("{{date}} | {{time}} | {{datetime}}", {
		now: fixed,
		locale: "de-DE",
	});
	assert.ok(localized.text.includes("06.12.2026"));
	assert.equal(localized.hasCursor, false);
	assert.equal(localized.cursorOffset, null);
});

test("buildExpansion handles space suppression with {{cursor}}, punctuation, Tab, and Enter", () => {
	const fixed = new Date(2026, 11, 6, 14, 30, 0);
	const mfgMatch = mod.findRuleMatch("(mfg)", sampleRules);
	assert.ok(mfgMatch);

	// Space trigger is suppressed when {{cursor}} is present
	const spaceExp = mod.buildExpansion(mfgMatch, "space", " ", { now: fixed });
	assert.equal(spaceExp.insertText, "Mit freundlichen Grüßen\n");
	assert.equal(spaceExp.consumeTrigger, true);
	assert.equal(spaceExp.cursorOffset, "Mit freundlichen Grüßen\n".length);
	assert.equal(spaceExp.originalWithTrigger, "(mfg) ");

	// Punctuation keeps punctuation after text, cursor stays at {{cursor}}
	const punctExp = mod.buildExpansion(mfgMatch, "punctuation", ",", { now: fixed });
	assert.equal(punctExp.insertText, "Mit freundlichen Grüßen\n,");
	assert.equal(punctExp.cursorOffset, "Mit freundlichen Grüßen\n".length);

	// Tab is always consumed
	const omwMatch = mod.findRuleMatch("omw", sampleRules);
	assert.ok(omwMatch);
	const tabExp = mod.buildExpansion(omwMatch, "tab", "\t", { now: fixed });
	assert.equal(tabExp.insertText, "On my way!");
	assert.equal(tabExp.consumeTrigger, true);

	// Enter without {{cursor}} does not consume Enter (lets Obsidian insert newline)
	const enterNoCursor = mod.buildExpansion(omwMatch, "enter", "\n", { now: fixed });
	assert.equal(enterNoCursor.consumeTrigger, false);
	// Enter with {{cursor}} consumes Enter so cursor stays at {{cursor}}
	const enterWithCursor = mod.buildExpansion(mfgMatch, "enter", "\n", { now: fixed });
	assert.equal(enterWithCursor.consumeTrigger, true);

	// Space expansion normalizes NBSP to ASCII space and exposes replacementText
	const fuerRules = [
		{ id: "f1", trigger: "fuer", replacement: "für", group: "", enabled: true },
	];
	const fuerMatch = mod.findRuleMatch("fuer", fuerRules);
	assert.ok(fuerMatch);
	const fuerSpace = mod.buildExpansion(fuerMatch, "space", " ", { now: fixed });
	assert.equal(fuerSpace.replacementText, "für");
	assert.equal(fuerSpace.insertText, "für ");
	assert.equal(fuerSpace.normalizedTriggerChar, " ");
	assert.equal(fuerSpace.hasCursor, false);
	assert.equal(fuerSpace.consumeTrigger, false);
	assert.equal(fuerSpace.cursorOffset, 4);
	assert.equal(fuerSpace.originalWithTrigger, "fuer ");

	const fuerNbsp = mod.buildExpansion(fuerMatch, "space", "\u00a0", { now: fixed });
	assert.equal(fuerNbsp.replacementText, "für");
	assert.equal(fuerNbsp.insertText, "für ");
	assert.equal(fuerNbsp.normalizedTriggerChar, " ");
	assert.equal(fuerNbsp.originalWithTrigger, "fuer ");
});

test("auto-capitalization triggers after sentence end and skips ordered lists and ellipses", () => {
	assert.equal(mod.shouldAutoCapitalize("Hallo Welt. ", "d"), true);
	assert.equal(mod.shouldAutoCapitalize("Wirklich! ", "j"), true);
	assert.equal(mod.shouldAutoCapitalize("Warum?\n", "w"), true);
	assert.equal(mod.shouldAutoCapitalize('Er sagte "Hallo." ', "d"), true);
	assert.equal(mod.shouldAutoCapitalize("Hallo ", "w"), false);
	assert.equal(mod.shouldAutoCapitalize("1. ", "e"), false);
	assert.equal(mod.shouldAutoCapitalize("  2. ", "z"), false);
	assert.equal(mod.shouldAutoCapitalize("Hmm... ", "n"), false);
	assert.equal(mod.shouldAutoCapitalize("Hallo. ", "D"), false);
});

test("markdown context protection covers frontmatter, code, links, URLs, wikilinks, and math", () => {
	const doc = [
		"---",
		"title: omw",
		"---",
		"",
		"Normal omw text here.",
		"Inline `omw` code and $x + omw$ math, plus $100 and $200 price.",
		"Link [click](https://example.com/omw) and [[omw]] wikilink.",
		"Raw https://example.org/path/omw URL.",
		"",
		"```ts",
		"const x = 'omw';",
		"```",
		"",
		"$$",
		"a = omw",
		"$$",
	].join("\n");

	const idxOf = (needle) => doc.indexOf(needle) + needle.length;

	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("title: omw")), true);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("Normal omw")), false);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("Inline `omw")), true);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("$x + omw")), true);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("$100 and $200 price")), false);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("https://example.com/omw")), true);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("[[omw")), true);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("Raw https://example.org/path/omw")), true);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("const x = 'omw")), true);
	assert.equal(mod.isProtectedMarkdownPosition(doc, idxOf("a = omw")), true);

	assert.equal(mod.isFolderExcluded("Templates/Daily.md", ["Templates", "Archiv/2025"]), true);
	assert.equal(mod.isFolderExcluded("Archiv/2025/Note.md", ["Templates", "Archiv/2025"]), true);
	assert.equal(mod.isFolderExcluded("Notes/Daily.md", ["Templates", "Archiv/2025"]), false);
});

test("import and export round-trips work across JSON, CSV, macOS .plist, and AutoHotkey .ahk", () => {
	const rules = [
		{
			id: "r1",
			trigger: "omw",
			replacement: "On my way!",
			group: "Chat",
			enabled: true,
		},
		{
			id: "r2",
			trigger: "sig",
			replacement: "Line 1, \"quoted\";\nLine 2 & <tag>",
			group: "Mail",
			enabled: false,
			caseSensitive: true,
		},
	];

	// 1. JSON backup + flat map
	const jsonOut = mod.exportToJson(rules);
	assert.equal(mod.detectExchangeFormat("backup.json", jsonOut), "json");
	const jsonBack = mod.parseJsonImport(jsonOut);
	assert.equal(jsonBack.length, 2);
	assert.equal(jsonBack[1].replacement, "Line 1, \"quoted\";\nLine 2 & <tag>");
	assert.equal(jsonBack[1].enabled, false);
	assert.equal(jsonBack[1].caseSensitive, true);

	const flatJson = mod.parseJsonImport('{"ty": "Thank you!", "brb": "Be right back"}');
	assert.equal(flatJson.length, 2);
	assert.equal(flatJson[0].trigger, "ty");
	assert.equal(flatJson[0].replacement, "Thank you!");

	// 2. CSV (RFC-4180 + semicolon auto-detect)
	const csvOut = mod.exportToCsv(rules);
	assert.equal(mod.detectExchangeFormat("rules.csv", csvOut), "csv");
	const csvBack = mod.parseCsvImport(csvOut);
	assert.equal(csvBack.length, 2);
	assert.equal(csvBack[1].replacement, "Line 1, \"quoted\";\nLine 2 & <tag>");
	assert.equal(csvBack[1].group, "Mail");
	assert.equal(csvBack[1].enabled, false);
	assert.equal(csvBack[1].caseSensitive, true);

	const semiCsv = mod.parseCsvImport('kürzel;ersetzung;gruppe\n"mfg";"Mit freundlichen Grüßen";"Brief"');
	assert.equal(semiCsv.length, 1);
	assert.equal(semiCsv[0].trigger, "mfg");
	assert.equal(semiCsv[0].group, "Brief");

	// 3. macOS .plist
	const plistOut = mod.exportToPlist(rules);
	assert.equal(mod.detectExchangeFormat("Text Substitutions.plist", plistOut), "plist");
	const plistBack = mod.parsePlistImport(plistOut);
	assert.equal(plistBack.length, 2);
	assert.equal(plistBack[0].trigger, "omw");
	assert.equal(plistBack[1].replacement, "Line 1, \"quoted\";\nLine 2 & <tag>");

	// 4. AutoHotkey .ahk (single-line + continuation section + :C:)
	const ahkOut = mod.exportToAhk(rules);
	assert.equal(mod.detectExchangeFormat("hotstrings.ahk", ahkOut), "ahk");
	const ahkBack = mod.parseAhkImport(ahkOut);
	assert.equal(ahkBack.length, 2);
	assert.equal(ahkBack[0].trigger, "omw");
	assert.equal(ahkBack[0].replacement, "On my way!");
	assert.equal(ahkBack[1].trigger, "sig");
	assert.equal(ahkBack[1].caseSensitive, true);
	assert.equal(ahkBack[1].replacement, "Line 1, \"quoted\";\nLine 2 & <tag>");

	const ahkEscaped = mod.parseAhkImport("::bt::literal ``n and newline`nhere`tand literal ``t");
	assert.equal(ahkEscaped[0].replacement, "literal `n and newline\nhere\tand literal `t");
});

test("mergeImportedRules handles merge-keep, merge-overwrite, and replace modes", () => {
	const existing = [
		{ id: "e1", trigger: "omw", replacement: "Old", group: "G1", enabled: true },
		{ id: "e2", trigger: "ty", replacement: "Thanks", group: "G1", enabled: true },
	];
	const incoming = [
		{ id: "i1", trigger: "OMW", replacement: "New", group: "G2", enabled: true },
		{ id: "i2", trigger: "brb", replacement: "Be right back", group: "G2", enabled: true },
	];

	const keep = mod.mergeImportedRules(existing, incoming, "merge-keep");
	assert.equal(keep.added, 1);
	assert.equal(keep.updated, 0);
	assert.equal(keep.skipped, 1);
	assert.equal(keep.rules.find((r) => r.id === "e1")?.replacement, "Old");

	const overwrite = mod.mergeImportedRules(existing, incoming, "merge-overwrite");
	assert.equal(overwrite.added, 1);
	assert.equal(overwrite.updated, 1);
	assert.equal(overwrite.skipped, 0);
	assert.equal(overwrite.rules.find((r) => r.id === "e1")?.replacement, "New");

	const replaced = mod.mergeImportedRules(existing, incoming, "replace");
	assert.equal(replaced.rules.length, 2);
	assert.equal(replaced.added, 2);
});

test("i18n and settings normalization work reliably", () => {
	mod.__setMockLanguage("de-CH");
	assert.equal(mod.resolveUiLanguage("auto"), "de");
	assert.equal(mod.resolveUiLanguage("en"), "en");

	mod.__setMockLanguage("en-US");
	assert.equal(mod.resolveUiLanguage("auto"), "en");
	assert.equal(mod.resolveUiLanguage("de"), "de");

	const normalized = mod.normalizeSettings({
		enabled: false,
		language: "de",
		excludedFolders: ["/Templates/", "Templates", "Archiv\\2025"],
		rules: [{ trigger: " omw ", replacement: "On my way!" }, { trigger: "" }],
	});
	assert.equal("enabled" in normalized, false);
	assert.equal(normalized.language, "de");
	assert.deepEqual(normalized.excludedFolders, ["Templates", "Archiv/2025"]);
	assert.equal(normalized.rules.length, 1);
	assert.equal(normalized.rules[0].trigger, "omw");
	assert.equal(normalized.rules[0].enabled, true);
});

test("CompiledRuleIndex matches identically to findRuleMatch and scales to 5,000 rules quickly", () => {
	const index = mod.compileRuleIndex(sampleRules);
	assert.equal(index.activeCount, 7);

	const probes = [
		"omw",
		"I am omw",
		"fomw",
		"https://example.com/omw",
		"Text (mfg)",
		"(c)",
		";mail",
		";mailwork",
		"off",
		"id",
		"ID",
	];
	for (const probe of probes) {
		assert.deepEqual(
			mod.findRuleMatchIndexed(probe, index),
			mod.findRuleMatch(probe, sampleRules)
		);
	}

	const bulkRules = [];
	for (let i = 0; i < 5000; i++) {
		bulkRules.push({
			id: `b_${i}`,
			trigger: `abbr_${i}`,
			replacement: `Expanded value ${i}`,
			group: i % 5 === 0 ? "Work" : "",
			enabled: i !== 4999,
		});
	}

	const t0 = performance.now();
	const bulkIndex = mod.compileRuleIndex(bulkRules);
	const compileMs = performance.now() - t0;
	assert.equal(bulkIndex.activeCount, 4999);
	assert.ok(compileMs < 100, `compileRuleIndex took ${compileMs.toFixed(2)}ms`);

	const t1 = performance.now();
	for (let i = 0; i < 1000; i++) {
		const hit = mod.findRuleMatchIndexed("hello abbr_4321", bulkIndex);
		assert.equal(hit?.rule.id, "b_4321");
		const miss = mod.findRuleMatchIndexed("hello ordinary_word", bulkIndex);
		assert.equal(miss, null);
	}
	const lookupMs = performance.now() - t1;
	assert.ok(lookupMs < 100, `1,000 indexed lookups took ${lookupMs.toFixed(2)}ms`);
	assert.equal(mod.findRuleMatchIndexed("abbr_4999", bulkIndex), null);
});

test("isProtectedCmPosition matches isProtectedMarkdownPosition without full-doc split", () => {
	const lines = [
		"---",
		"title: omw",
		"---",
		"Normal omw text.",
		"Inline `omw` and [[omw]]",
		"```js",
		"omw",
		"```",
	];
	const docText = lines.join("\n");
	const lineStarts = [];
	let pos = 0;
	for (const line of lines) {
		lineStarts.push(pos);
		pos += line.length + 1;
	}

	const mockDoc = {
		lines: lines.length,
		length: docText.length,
		line(n) {
			return { text: lines[n - 1] };
		},
		lineAt(p) {
			let idx = 0;
			for (let i = 0; i < lines.length; i++) {
				if (p >= lineStarts[i]) {
					idx = i;
				}
			}
			return {
				number: idx + 1,
				from: lineStarts[idx],
				text: lines[idx],
			};
		},
	};

	for (let offset = 0; offset <= docText.length; offset++) {
		assert.equal(
			mod.isProtectedCmPosition(mockDoc, offset),
			mod.isProtectedMarkdownPosition(docText, offset),
			`Mismatch at offset ${offset}`
		);
	}
});

test("deviceState stores device-local enabled state with vault scope isolation and safe fallbacks", () => {
	const createMemoryStorage = () => {
		const map = new Map();
		return {
			map,
			getItem: (k) => (map.has(k) ? map.get(k) : null),
			setItem: (k, v) => {
				map.set(k, v);
			},
		};
	};

	// 1. Mocked Obsidian app.loadLocalStorage / app.saveLocalStorage (default is false)
	const appStore = new Map();
	const appA = {
		appId: "vault-alpha",
		loadLocalStorage: (k) => (appStore.has(k) ? appStore.get(k) : null),
		saveLocalStorage: (k, v) => {
			appStore.set(k, v);
		},
	};
	assert.equal(mod.loadDeviceEnabled(appA), false);
	mod.saveDeviceEnabled(true, appA);
	assert.equal(mod.loadDeviceEnabled(appA), true);
	mod.saveDeviceEnabled(false, appA);
	assert.equal(mod.loadDeviceEnabled(appA), false);

	// 2. Fallback localStorage with vault scope isolation
	const mem = createMemoryStorage();
	const fallbackApp1 = { appId: "app-one" };
	const fallbackApp2 = { vault: { getName: () => "SecondVault" } };
	assert.equal(mod.loadDeviceEnabled(fallbackApp1, mem), false);
	assert.equal(mod.loadDeviceEnabled(fallbackApp2, mem), false);

	mod.saveDeviceEnabled(true, fallbackApp1, mem);
	assert.equal(mod.loadDeviceEnabled(fallbackApp1, mem), true);
	assert.equal(mod.loadDeviceEnabled(fallbackApp2, mem), false);
	assert.equal(
		mem.getItem("replacio:app-one:device-enabled"),
		"true"
	);
	assert.equal(
		mod.getFallbackStorageKey(fallbackApp2),
		"replacio:SecondVault:device-enabled"
	);

	// 3. Invalid values & throwing storage fall back safely to false
	mem.setItem("replacio:app-one:device-enabled", "corrupted-value");
	assert.equal(mod.loadDeviceEnabled(fallbackApp1, mem), false);

	const throwingApp = {
		loadLocalStorage: () => {
			throw new Error("storage blocked");
		},
		saveLocalStorage: () => {
			throw new Error("quota exceeded");
		},
	};
	const throwingFallback = {
		getItem: () => {
			throw new Error("denied");
		},
		setItem: () => {
			throw new Error("denied");
		},
	};
	assert.doesNotThrow(() => mod.saveDeviceEnabled(true, throwingApp, throwingFallback));
	assert.equal(mod.loadDeviceEnabled(throwingApp, throwingFallback), false);
});

async function flushMicrotasks(rounds = 4) {
	for (let i = 0; i < rounds; i++) {
		await new Promise((resolve) => queueMicrotask(resolve));
	}
}

function createMockView(initialDoc, host, initialCursor = initialDoc.length) {
	const dispatched = [];
	const capturedEventHandlers = [];
	const origDomEventHandlers = mod.EditorView.domEventHandlers;
	let ext;
	mod.EditorView.domEventHandlers = (handlers) => {
		capturedEventHandlers.push(handlers);
		return origDomEventHandlers(handlers);
	};
	try {
		ext = mod.createReplacioEditorExtension(host);
	} finally {
		mod.EditorView.domEventHandlers = origDomEventHandlers;
	}
	let state = mod.EditorState.create({
		doc: initialDoc,
		selection: { anchor: initialCursor },
		extensions: [ext],
	});

	const notifyListeners = (startState, transactions) => {
		const docChanged = transactions.some((tr) => tr.docChanged);
		const update = {
			view,
			state,
			startState,
			transactions,
			docChanged,
			selectionSet: transactions.some((tr) => tr.selection !== undefined),
		};
		const listeners = state.facet(mod.EditorView.updateListener);
		for (const listener of listeners) {
			listener(update);
		}
	};

	const view = {
		composing: false,
		get state() {
			return state;
		},
		dispatch(...specs) {
			const startState = state;
			const trs = specs.map((spec) =>
				spec && typeof spec === "object" && "startState" in spec
					? spec
					: state.update(spec)
			);
			const lastTr = trs[trs.length - 1];
			state = lastTr.state;
			for (const tr of trs) {
				const changes = [];
				tr.changes.iterChanges((fromA, toA, fromB, toB, inserted) => {
					changes.push({ fromA, toA, fromB, toB, inserted: inserted.toString() });
				});
				dispatched.push({
					changes,
					userEvent: tr.isUserEvent("replacio.expand")
						? "replacio.expand"
						: tr.isUserEvent("replacio.undo")
							? "replacio.undo"
							: tr.isUserEvent("replacio.autocap")
								? "replacio.autocap"
								: tr.isUserEvent("input.paste")
									? "input.paste"
									: tr.isUserEvent("input.type")
										? "input.type"
										: null,
					doc: state.doc.toString(),
					head: state.selection.main.head,
				});
			}
			notifyListeners(startState, trs);
		},
		type(text, userEvent = "input.type") {
			const sel = state.selection.main;
			view.dispatch({
				changes: { from: sel.from, to: sel.to, insert: text },
				selection: { anchor: sel.from + text.length },
				userEvent,
			});
		},
		pressKey(key) {
			const groups = state.facet(mod.keymap);
			for (const group of groups) {
				for (const binding of group) {
					if (binding.key === key && binding.run) {
						if (binding.run(view)) {
							return true;
						}
					}
				}
			}
			return false;
		},
		fireCompositionEnd() {
			view.composing = false;
			for (const map of capturedEventHandlers) {
				if (typeof map.compositionend === "function") {
					map.compositionend({}, view);
				}
			}
		},
		dispatched,
	};

	return view;
}

function createTestHost(rules, overrides = {}) {
	const settings = {
		language: "de",
		backspaceUndo: true,
		autoCapitalize: false,
		disableAutoCapitalizeOnMobile: true,
		protectMarkdownContext: true,
		excludedFolders: [],
		rules,
		...overrides.settings,
	};
	const ruleIndex = mod.compileRuleIndex(rules);
	return {
		getSettings: () => settings,
		getRuleIndex: () => ruleIndex,
		getActiveFileContext: () => ({ path: "note.md", title: "Note", folder: "" }),
		isDeviceEnabled: () => overrides.deviceEnabled ?? true,
		isMobile: () => overrides.mobile ?? false,
	};
}

const editorRules = [
	{ id: "r_fuer", trigger: "fuer", replacement: "für", group: "", enabled: true },
	{ id: "r_mfg", trigger: "(mfg)", replacement: "Mit freundlichen Grüßen\n{{cursor}}", group: "", enabled: true },
	{ id: "r_omw", trigger: "omw", replacement: "On my way!", group: "", enabled: true },
];

test("editorExtension preserves trailing space via trigger-only replacement", async () => {
	const view = createMockView("", createTestHost(editorRules));

	for (const ch of ["f", "u", "e", "r", " "]) {
		view.type(ch);
	}
	await flushMicrotasks();

	assert.equal(view.state.doc.toString(), "für ");
	assert.equal(view.state.selection.main.head, 4);

	const expandTr = view.dispatched.find((d) => d.userEvent === "replacio.expand");
	assert.ok(expandTr);
	assert.deepEqual(expandTr.changes, [
		{ fromA: 0, toA: 4, fromB: 0, toB: 3, inserted: "für" },
	]);

	for (const ch of ["m", "i", "c", "h"]) {
		view.type(ch);
	}
	await flushMicrotasks();
	assert.equal(view.state.doc.toString(), "für mich");
	assert.equal(view.state.selection.main.head, 8);
});

test("editorExtension normalizes NBSP space trigger to ASCII space", async () => {
	const view = createMockView("fuer", createTestHost(editorRules));
	view.type("\u00a0");
	await flushMicrotasks();

	const doc = view.state.doc.toString();
	assert.equal(doc, "für ");
	assert.equal(doc.charCodeAt(3), 32);
	assert.equal(view.state.selection.main.head, 4);
});

test("editorExtension preserves punctuation without rewriting it", async () => {
	const view = createMockView("fuer", createTestHost(editorRules));
	view.type(",");
	await flushMicrotasks();

	assert.equal(view.state.doc.toString(), "für,");
	assert.equal(view.state.selection.main.head, 4);

	const expandTr = view.dispatched.find((d) => d.userEvent === "replacio.expand");
	assert.ok(expandTr);
	assert.deepEqual(expandTr.changes, [
		{ fromA: 0, toA: 4, fromB: 0, toB: 3, inserted: "für" },
	]);
});

test("editorExtension suppresses redundant space when {{cursor}} is present", async () => {
	const view = createMockView("(mfg)", createTestHost(editorRules));
	view.type(" ");
	await flushMicrotasks();

	assert.equal(view.state.doc.toString(), "Mit freundlichen Grüßen\n");
	assert.equal(view.state.selection.main.head, 24);
});

test("editorExtension Backspace-undo restores original trigger and space", async () => {
	const view1 = createMockView("fuer", createTestHost(editorRules));
	view1.type(" ");
	await flushMicrotasks();
	assert.equal(view1.state.doc.toString(), "für ");

	assert.equal(view1.pressKey("Backspace"), true);
	assert.equal(view1.state.doc.toString(), "fuer ");
	assert.equal(view1.state.selection.main.head, 5);

	const view2 = createMockView("(mfg)", createTestHost(editorRules));
	view2.type(" ");
	await flushMicrotasks();
	assert.equal(view2.state.doc.toString(), "Mit freundlichen Grüßen\n");

	assert.equal(view2.pressKey("Backspace"), true);
	assert.equal(view2.state.doc.toString(), "(mfg) ");
	assert.equal(view2.state.selection.main.head, 6);
});

test("editorExtension defers Gboard composing space expansion until compositionend", async () => {
	const view = createMockView("", createTestHost(editorRules));
	view.composing = true;
	view.type("fuer ", "input.type.compose");
	await flushMicrotasks();

	// Must not expand while still composing
	assert.equal(view.state.doc.toString(), "fuer ");

	view.fireCompositionEnd();
	await flushMicrotasks();

	assert.equal(view.state.doc.toString(), "für ");
	assert.equal(view.state.selection.main.head, 4);
});

test("editorExtension handles fast type-ahead before microtask runs", async () => {
	const view = createMockView("fuer", createTestHost(editorRules));
	view.type(" ");
	view.type("m");
	await flushMicrotasks();

	assert.equal(view.state.doc.toString(), "für m");
	assert.equal(view.state.selection.main.head, 5);
});

test("editorExtension auto-capitalization works and supports Backspace-undo", async () => {
	const view = createMockView(
		"Hallo. ",
		createTestHost(editorRules, { settings: { autoCapitalize: true } })
	);
	view.type("d");
	await flushMicrotasks();

	assert.equal(view.state.doc.toString(), "Hallo. D");
	assert.equal(view.state.selection.main.head, 8);

	assert.equal(view.pressKey("Backspace"), true);
	assert.equal(view.state.doc.toString(), "Hallo. d");
	assert.equal(view.state.selection.main.head, 8);
});

test("editorExtension Tab and Enter triggers work as expected", () => {
	const viewTab = createMockView("omw", createTestHost(editorRules));
	assert.equal(viewTab.pressKey("Tab"), true);
	assert.equal(viewTab.state.doc.toString(), "On my way!");
	assert.equal(viewTab.state.selection.main.head, 10);

	const viewEnterNoCursor = createMockView("omw", createTestHost(editorRules));
	assert.equal(viewEnterNoCursor.pressKey("Enter"), false);
	assert.equal(viewEnterNoCursor.state.doc.toString(), "On my way!");

	const viewEnterCursor = createMockView("(mfg)", createTestHost(editorRules));
	assert.equal(viewEnterCursor.pressKey("Enter"), true);
	assert.equal(viewEnterCursor.state.doc.toString(), "Mit freundlichen Grüßen\n");
	assert.equal(viewEnterCursor.state.selection.main.head, 24);
});

test("editorExtension ignores input when device-disabled or pasted", async () => {
	const disabledView = createMockView(
		"fuer",
		createTestHost(editorRules, { deviceEnabled: false })
	);
	disabledView.type(" ");
	await flushMicrotasks();
	assert.equal(disabledView.state.doc.toString(), "fuer ");

	const pasteView = createMockView("", createTestHost(editorRules));
	pasteView.type("fuer ", "input.paste");
	await flushMicrotasks();
	assert.equal(pasteView.state.doc.toString(), "fuer ");
});
