export function normalizeFolderPath(folderPath: string): string {
	return folderPath
		.replace(/\\/g, "/")
		.replace(/^\/+|\/+$/g, "")
		.trim();
}

export function isFolderExcluded(
	filePath: string | null | undefined,
	excludedFolders: string[]
): boolean {
	if (!filePath || excludedFolders.length === 0) {
		return false;
	}
	const normalizedFile = filePath.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
	if (!normalizedFile) {
		return false;
	}
	for (const rawFolder of excludedFolders) {
		const folder = normalizeFolderPath(rawFolder).toLowerCase();
		if (!folder) {
			continue;
		}
		if (normalizedFile === folder || normalizedFile.startsWith(`${folder}/`)) {
			return true;
		}
	}
	return false;
}

function isEscaped(line: string, index: number): boolean {
	let backslashes = 0;
	for (let i = index - 1; i >= 0 && line[i] === "\\"; i--) {
		backslashes++;
	}
	return backslashes % 2 === 1;
}

function isInsideInlineCode(line: string, col: number): boolean {
	let i = 0;
	let openTicks = 0;
	let openEnd = -1;

	while (i < line.length) {
		if (line[i] === "`" && !isEscaped(line, i)) {
			let runLen = 1;
			while (i + runLen < line.length && line[i + runLen] === "`") {
				runLen++;
			}
			const runStart = i;
			const runEnd = i + runLen;

			if (openTicks === 0) {
				openTicks = runLen;
				openEnd = runEnd;
			} else if (runLen === openTicks) {
				if (col >= openEnd && col <= runStart) {
					return true;
				}
				if (col >= runStart && col <= runEnd) {
					return true;
				}
				openTicks = 0;
				openEnd = -1;
			}
			i = runEnd;
			continue;
		}
		i++;
	}

	// Unclosed inline code span: protect text typed after opening backticks
	if (openTicks > 0 && col >= openEnd) {
		return true;
	}
	return false;
}

function isInsideInlineOrSingleLineMath(line: string, col: number): boolean {
	// Check single-line display math $$ ... $$ first
	let i = 0;
	let openDisplayStart = -1;
	while (i < line.length) {
		if (line[i] === "$" && line[i + 1] === "$" && !isEscaped(line, i)) {
			if (openDisplayStart === -1) {
				openDisplayStart = i;
			} else {
				const closeEnd = i + 2;
				if (col >= openDisplayStart && col <= closeEnd) {
					return true;
				}
				openDisplayStart = -1;
			}
			i += 2;
			continue;
		}
		i++;
	}
	if (openDisplayStart !== -1 && col >= openDisplayStart) {
		return true;
	}

	// Check inline math $...$ (ignoring $$ and \$ and currency like "$100 and $200")
	i = 0;
	let openInlineStart = -1;
	while (i < line.length) {
		if (line[i] === "$" && !isEscaped(line, i)) {
			if (line[i + 1] === "$") {
				i += 2;
				continue;
			}
			if (openInlineStart === -1) {
				const nextChar = line[i + 1];
				// Inline math opening $ cannot be followed by whitespace
				if (nextChar !== undefined && !/\s/.test(nextChar)) {
					openInlineStart = i;
				}
			} else {
				const prevChar = line[i - 1];
				// Inline math closing $ cannot be preceded by whitespace
				if (prevChar !== undefined && !/\s/.test(prevChar)) {
					const closeEnd = i + 1;
					if (col > openInlineStart && col <= closeEnd) {
						return true;
					}
					openInlineStart = -1;
				} else {
					// Previous $ was probably currency; treat this as potential new start
					const nextChar = line[i + 1];
					openInlineStart = nextChar !== undefined && !/\s/.test(nextChar) ? i : -1;
				}
			}
		}
		i++;
	}

	return false;
}

function isInsideUrlOrLink(line: string, col: number): boolean {
	// Raw URLs: https://..., http://..., file://..., mailto:..., www....
	const urlRe = /(?:https?:\/\/|file:\/\/|mailto:|www\.)[^\s<>()[\]]+/gi;
	let m: RegExpExecArray | null;
	while ((m = urlRe.exec(line)) !== null) {
		const start = m.index;
		const end = start + m[0].length;
		if (col >= start && col <= end) {
			return true;
		}
	}

	// Wikilinks [[...]] (closed or currently being typed)
	let searchFrom = 0;
	while (searchFrom < line.length) {
		const openIdx = line.indexOf("[[", searchFrom);
		if (openIdx === -1) {
			break;
		}
		const closeIdx = line.indexOf("]]", openIdx + 2);
		if (closeIdx === -1) {
			if (col >= openIdx + 2) {
				return true;
			}
			break;
		}
		if (col >= openIdx + 2 && col <= closeIdx) {
			return true;
		}
		searchFrom = closeIdx + 2;
	}

	// Markdown link destinations ](...)
	searchFrom = 0;
	while (searchFrom < line.length) {
		const openIdx = line.indexOf("](", searchFrom);
		if (openIdx === -1) {
			break;
		}
		let depth = 1;
		let pos = openIdx + 2;
		let foundClose = -1;
		while (pos < line.length) {
			if (line[pos] === "(" && !isEscaped(line, pos)) {
				depth++;
			} else if (line[pos] === ")" && !isEscaped(line, pos)) {
				depth--;
				if (depth === 0) {
					foundClose = pos;
					break;
				}
			}
			pos++;
		}
		if (foundClose === -1) {
			if (col >= openIdx + 2) {
				return true;
			}
			break;
		}
		if (col >= openIdx + 2 && col <= foundClose) {
			return true;
		}
		searchFrom = foundClose + 1;
	}

	return false;
}

export interface CmDocLike {
	lines: number;
	length?: number;
	lineAt(pos: number): { number: number; from: number; text: string };
	line(n: number): { text: string };
}

function isProtectedLinePosition(
	getLine: (zeroBasedIdx: number) => string,
	targetLineIdx: number,
	targetCol: number
): boolean {
	// Scan structural block states from line 0 up to targetLineIdx
	let inFrontmatter = false;
	let frontmatterClosed = false;
	let fenceChar: "`" | "~" | null = null;
	let fenceLen = 0;
	let inDisplayMath = false;
	let targetLineText = "";

	for (let i = 0; i <= targetLineIdx; i++) {
		const line = getLine(i);
		if (i === targetLineIdx) {
			targetLineText = line;
		}
		const trimmed = line.trim();

		// 1. YAML Frontmatter (only valid starting on line 0)
		if (i === 0 && trimmed === "---") {
			inFrontmatter = true;
			if (i === targetLineIdx) {
				return true;
			}
			continue;
		}
		if (inFrontmatter && !frontmatterClosed) {
			if (i === targetLineIdx) {
				return true;
			}
			if (trimmed === "---" || trimmed === "...") {
				inFrontmatter = false;
				frontmatterClosed = true;
			}
			continue;
		}

		// 2. Fenced Code Blocks (``` or ~~~)
		if (!inDisplayMath) {
			const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
			if (fenceMatch) {
				const seq = fenceMatch[1];
				const ch = seq[0] as "`" | "~";
				if (fenceChar === null) {
					fenceChar = ch;
					fenceLen = seq.length;
					if (i === targetLineIdx) {
						return true;
					}
					continue;
				} else if (
					ch === fenceChar &&
					seq.length >= fenceLen &&
					trimmed.slice(seq.length).trim() === ""
				) {
					if (i === targetLineIdx) {
						return true;
					}
					fenceChar = null;
					fenceLen = 0;
					continue;
				}
			}
		}

		if (fenceChar !== null) {
			if (i === targetLineIdx) {
				return true;
			}
			continue;
		}

		// 3. Multi-line Display Math Blocks ($$ on its own line or opening $$)
		if (trimmed === "$$") {
			if (!inDisplayMath) {
				inDisplayMath = true;
				if (i === targetLineIdx) {
					return true;
				}
				continue;
			} else {
				if (i === targetLineIdx) {
					return true;
				}
				inDisplayMath = false;
				continue;
			}
		} else if (!inDisplayMath && trimmed.startsWith("$$") && !trimmed.slice(2).includes("$$")) {
			inDisplayMath = true;
			if (i === targetLineIdx) {
				return true;
			}
			continue;
		} else if (inDisplayMath && trimmed.endsWith("$$")) {
			if (i === targetLineIdx) {
				return true;
			}
			inDisplayMath = false;
			continue;
		}

		if (inDisplayMath && i === targetLineIdx) {
			return true;
		}
	}

	if (isInsideInlineCode(targetLineText, targetCol)) {
		return true;
	}
	if (isInsideInlineOrSingleLineMath(targetLineText, targetCol)) {
		return true;
	}
	if (isInsideUrlOrLink(targetLineText, targetCol)) {
		return true;
	}

	return false;
}

export function isProtectedCmPosition(doc: CmDocLike, pos: number): boolean {
	const maxLen = typeof doc.length === "number" ? doc.length : pos;
	const clamped = Math.max(0, Math.min(pos, maxLen));
	const line = doc.lineAt(clamped);
	const targetLineIdx = Math.max(0, line.number - 1);
	const targetCol = Math.max(0, Math.min(line.text.length, clamped - line.from));
	return isProtectedLinePosition(
		(zeroBasedIdx) =>
			zeroBasedIdx === targetLineIdx ? line.text : doc.line(zeroBasedIdx + 1).text,
		targetLineIdx,
		targetCol
	);
}

export function isProtectedMarkdownPosition(docText: string, offset: number): boolean {
	const clampedOffset = Math.max(0, Math.min(offset, docText.length));
	const lines = docText.split(/\r?\n/);

	let targetLineIdx = 0;
	let targetCol = 0;

	// Locate line index and column offset
	let running = 0;
	for (let i = 0; i < lines.length; i++) {
		const lineLen = lines[i].length;
		const lineEnd = running + lineLen;
		if (clampedOffset <= lineEnd || i === lines.length - 1) {
			targetLineIdx = i;
			targetCol = Math.max(0, Math.min(lineLen, clampedOffset - running));
			break;
		}
		// Advance past line ending (\r\n or \n)
		const nlLen = docText[lineEnd] === "\r" && docText[lineEnd + 1] === "\n" ? 2 : 1;
		running = lineEnd + nlLen;
	}

	return isProtectedLinePosition(
		(zeroBasedIdx) => lines[zeroBasedIdx] ?? "",
		targetLineIdx,
		targetCol
	);
}
