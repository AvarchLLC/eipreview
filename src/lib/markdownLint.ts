import type { ValidationMessage } from "./types";

/**
 * Client-side implementation of the `ethereum/EIPs` & `ethereum/ERCs`
 * `config/.markdownlint.yaml` ruleset (markdownlint-cli2).
 *
 * Runs against the proposal body (after YAML frontmatter) while tracking
 * fenced code blocks so code examples are never misparsed as headings or lists.
 */
export function lintMarkdownBody(
  fullMarkdown: string,
  body: string,
  bodyStartLine: number
): ValidationMessage[] {
  const messages: ValidationMessage[] = [];
  // Normalize CRLF to LF for line checks
  const normalizedBody = body.replace(/\r\n/g, "\n");
  const lines = normalizedBody.split("\n");

  const pushError = (rule: string, msg: string, bodyLineIndex: number) => {
    messages.push({
      level: "error",
      category: "ci",
      section: "Markdown Lint",
      field: rule,
      line: bodyStartLine + bodyLineIndex,
      message: `${rule}: ${msg}`,
    });
  };

  // MD047: File should end with a single trailing newline
  const normalizedFull = fullMarkdown.replace(/\r\n/g, "\n");
  if (!normalizedFull.endsWith("\n")) {
    messages.push({
      level: "error",
      category: "ci",
      section: "Markdown Lint",
      field: "MD047",
      line: bodyStartLine + Math.max(0, lines.length - 1),
      message: "MD047: File must end with a single trailing newline",
    });
  } else if (normalizedFull.endsWith("\n\n")) {
    messages.push({
      level: "error",
      category: "ci",
      section: "Markdown Lint",
      field: "MD047",
      line: bodyStartLine + Math.max(0, lines.length - 1),
      message: "MD047: File has multiple trailing newlines (expected a single trailing newline)",
    });
  }

  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;
  let firstFenceStyle: string | null = null;
  let firstUlMarker: string | null = null;
  let firstHrStyle: string | null = null;
  let firstEmStyle: string | null = null;
  let firstStrongStyle: string | null = null;

  let prevHeadingLevel = 0;
  const siblingStack: Array<{ level: number; seen: Set<string> }> = [];
  const headingSlugs = new Set<string>();
  const linkFragments: Array<{ slug: string; lineIdx: number }> = [];
  const refDefinitions = new Map<string, number>();
  const refUsages: Array<{ label: string; lineIdx: number }> = [];

  const isListLine = (s: string) =>
    /^\s*(?:[-*+]|\d+[.)])\s+/.test(s);

  const isFenceLine = (s: string) => {
    const m = s.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    return m ? { char: m[1][0], len: m[1].length, info: m[2] } : null;
  };

  const slugify = (text: string) =>
    text
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, "")
      .replace(/\s+/g, "-");

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    // Handle fenced code blocks (MD031, MD048)
    const fence = isFenceLine(rawLine);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence.char;
        fenceLen = fence.len;

        if (!firstFenceStyle) {
          firstFenceStyle = fence.char;
        } else if (firstFenceStyle !== fence.char) {
          pushError("MD048", `Code fence style should be consistent (expected "${firstFenceStyle.repeat(3)}")`, i);
        }

        // MD031: blank line before opening fence (unless first non-empty line)
        if (i > 0 && lines[i - 1].trim() !== "") {
          pushError("MD031", "Fenced code blocks should be surrounded by blank lines (missing blank line above)", i);
        }
      } else if (fence.char === fenceChar && fence.len >= fenceLen && fence.info.trim() === "") {
        inFence = false;
        fenceChar = "";
        fenceLen = 0;

        // MD031: blank line after closing fence
        if (i + 1 < lines.length && lines[i + 1].trim() !== "") {
          pushError("MD031", "Fenced code blocks should be surrounded by blank lines (missing blank line below)", i);
        }
      }
      continue;
    }

    if (inFence) continue;

    // Collect reference definitions [label]: url (MD053)
    const refDefMatch = rawLine.match(/^\s{0,3}\[([^\]]+)\]:\s+\S+/);
    if (refDefMatch) {
      refDefinitions.set(refDefMatch[1].toLowerCase(), i);
    }

    // MD028: Blank line inside blockquote
    if (
      trimmed === "" &&
      i > 0 &&
      i + 1 < lines.length &&
      /^\s*>/.test(lines[i - 1]) &&
      /^\s*>/.test(lines[i + 1])
    ) {
      pushError("MD028", "Blank line inside blockquote (use `>` on blank lines to keep quote continuous)", i);
    }

    // MD003: Setext headings (=== or --- directly under non-empty text)
    if (
      i > 0 &&
      /^\s{0,3}(=+|-+)\s*$/.test(rawLine) &&
      lines[i - 1].trim() !== "" &&
      !/^\s{0,3}([-*_])\s*(\1\s*){2,}$/.test(lines[i - 1]) &&
      !isListLine(lines[i - 1]) &&
      !/^#{1,6}/.test(lines[i - 1].trim())
    ) {
      // Distinguish Setext `---` from thematic break (HR has blank line above)
      pushError("MD003", 'Heading style must be ATX (`# Heading`), not Setext underline', i);
    }

    // MD035: Horizontal rule consistency
    const hrMatch = rawLine.match(/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/);
    if (hrMatch && (i === 0 || lines[i - 1].trim() === "")) {
      const style = trimmed;
      if (!firstHrStyle) firstHrStyle = style;
      else if (firstHrStyle !== style) {
        pushError("MD035", `Horizontal rule style should be consistent (expected "${firstHrStyle}")`, i);
      }
    }

    // ATX Headings: MD001, MD018, MD019, MD022, MD023, MD024, MD025
    const leadingSpaceHeading = rawLine.match(/^(\s+)(#{1,6})(?:\s+(.*))?$/);
    if (leadingSpaceHeading && !isListLine(rawLine)) {
      pushError("MD023", "Headings must start at the beginning of the line", i);
    }

    const atxNoSpace = rawLine.match(/^(#{1,6})([^\s#].*)$/);
    if (atxNoSpace) {
      pushError("MD018", `Missing space after "${atxNoSpace[1]}" in heading`, i);
    }

    const atxMultiSpace = rawLine.match(/^(#{1,6})([ \t]{2,})(.*)$/);
    if (atxMultiSpace) {
      pushError("MD019", `Multiple spaces after "${atxMultiSpace[1]}" in heading (expected 1 space)`, i);
    }

    const headingMatch = rawLine.match(/^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim();
      headingSlugs.add(slugify(text));

      // MD025: No H1 headings in proposal body (title is in frontmatter)
      if (level === 1) {
        pushError("MD025", `Top-level \`# ${text}\` heading is not allowed; proposal title is in frontmatter (start sections at \`##\`)`, i);
      }

      // MD001: Heading increment
      if (prevHeadingLevel > 0 && level > prevHeadingLevel + 1) {
        pushError("MD001", `Heading level jumped from h${prevHeadingLevel} to h${level} (\`${headingMatch[1]} ${text}\`)`, i);
      }
      prevHeadingLevel = level;

      // MD024: Duplicate sibling headings
      while (siblingStack.length > 0 && siblingStack[siblingStack.length - 1].level > level) {
        siblingStack.pop();
      }
      if (siblingStack.length === 0 || siblingStack[siblingStack.length - 1].level < level) {
        siblingStack.push({ level, seen: new Set([text.toLowerCase()]) });
      } else {
        const current = siblingStack[siblingStack.length - 1];
        if (current.seen.has(text.toLowerCase())) {
          pushError("MD024", `Duplicate sibling heading "${text}"`, i);
        }
        current.seen.add(text.toLowerCase());
      }

      // MD022: Blanks around headings
      if (i > 0 && lines[i - 1].trim() !== "") {
        pushError("MD022", `Headings should be surrounded by blank lines (expected blank line above "${rawLine.trim()}")`, i);
      }
      if (i + 1 < lines.length && lines[i + 1].trim() !== "") {
        pushError("MD022", `Headings should be surrounded by blank lines (expected blank line below "${rawLine.trim()}")`, i);
      }
    }

    // Lists: MD004, MD030, MD032
    const ulMatch = rawLine.match(/^(\s*)([-*+])([ \t]+)(.*)$/);
    const olMatch = rawLine.match(/^(\s*)(\d+[.)])([ \t]+)(.*)$/);
    if (ulMatch) {
      const marker = ulMatch[2];
      if (!firstUlMarker) firstUlMarker = marker;
      else if (firstUlMarker !== marker) {
        pushError("MD004", `Unordered list style should be consistent (expected "${firstUlMarker}", got "${marker}")`, i);
      }
      if (ulMatch[3].length !== 1) {
        pushError("MD030", `Expected 1 space after list marker "${marker}", got ${ulMatch[3].length}`, i);
      }
    } else if (olMatch) {
      if (olMatch[3].length !== 1) {
        pushError("MD030", `Expected 1 space after list marker "${olMatch[2]}", got ${olMatch[3].length}`, i);
      }
    }

    if (isListLine(rawLine)) {
      const prevIsListOrBlank =
        i === 0 ||
        lines[i - 1].trim() === "" ||
        isListLine(lines[i - 1]) ||
        /^\s{2,}/.test(lines[i - 1]); // continuation line
      if (!prevIsListOrBlank) {
        pushError("MD032", "Lists should be surrounded by blank lines (expected blank line above)", i);
      }
      if (i + 1 < lines.length) {
        const next = lines[i + 1];
        const nextIsListOrBlank =
          next.trim() === "" ||
          isListLine(next) ||
          /^\s{2,}/.test(next);
        if (!nextIsListOrBlank) {
          pushError("MD032", "Lists should be surrounded by blank lines (expected blank line below)", i);
        }
      }
    }

    // Inline checks (strip inline code spans before HTML/emphasis/link checks where appropriate)
    // MD038: Spaces inside inline code spans
    const codeSpanRe = /`([^`]+)`/g;
    let csMatch: RegExpExecArray | null;
    while ((csMatch = codeSpanRe.exec(rawLine)) !== null) {
      const inner = csMatch[1];
      if (inner.trim().length > 0 && (/^\s/.test(inner) || /\s$/.test(inner))) {
        // Allow single leading/trailing space only when inner starts/ends with backtick
        if (!inner.startsWith("`") && !inner.endsWith("`")) {
          pushError("MD038", `Spaces inside inline code span: \`${csMatch[0]}\``, i);
        }
      }
    }

    const lineWithoutCode = rawLine.replace(/`[^`]*`/g, "");

    // MD011: Reversed link syntax (text)[url]
    if (/\([^)]+\)\[[^\]]+\]/.test(lineWithoutCode)) {
      pushError("MD011", "Reversed link syntax `(text)[url]`; use `[text](url)`", i);
    }

    // MD042: Empty links [text]() or [text](#)
    if (/\[[^\]]*\]\(\s*#?\s*\)/.test(lineWithoutCode)) {
      pushError("MD042", "Empty link target `[]()`", i);
    }

    // MD033: Inline HTML (ignore HTML comments <!-- --> which eipw flags separately)
    const lineWithoutComments = lineWithoutCode.replace(/<!--[\s\S]*?-->/g, "");
    const htmlMatch = lineWithoutComments.match(/<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?>/);
    if (htmlMatch && !/^https?:/.test(htmlMatch[1])) {
      pushError("MD033", `Inline HTML (\`<${htmlMatch[1]}>\`) is not allowed; use standard Markdown`, i);
    }

    // MD051: Link fragments (#section)
    const fragRe = /\[[^\]]+\]\(#([^)]+)\)/g;
    let fMatch: RegExpExecArray | null;
    while ((fMatch = fragRe.exec(lineWithoutCode)) !== null) {
      linkFragments.push({ slug: fMatch[1].toLowerCase(), lineIdx: i });
    }

    // MD052 / MD053: Reference links [text][ref]
    const refUseRe = /\[[^\]]+\]\[([^\]]+)\]/g;
    let ruMatch: RegExpExecArray | null;
    while ((ruMatch = refUseRe.exec(lineWithoutCode)) !== null) {
      refUsages.push({ label: ruMatch[1].toLowerCase(), lineIdx: i });
    }

    // MD050: Strong style consistency (** vs __)
    const strongStar = /\*\*[^*\s][^*]*\*\*/.test(lineWithoutCode);
    const strongUnder = /__[^_\s][^_]*__/.test(lineWithoutCode);
    if (strongStar) {
      if (!firstStrongStyle) firstStrongStyle = "**";
      else if (firstStrongStyle !== "**") {
        pushError("MD050", 'Strong emphasis style should be consistent (expected `__`)', i);
      }
    }
    if (strongUnder) {
      if (!firstStrongStyle) firstStrongStyle = "__";
      else if (firstStrongStyle !== "__") {
        pushError("MD050", 'Strong emphasis style should be consistent (expected `**`)', i);
      }
    }

    // MD049: Emphasis style consistency (* vs _)
    const lineWithoutStrong = lineWithoutCode.replace(/\*\*[^*]*\*\*|__[^_]*__/g, "");
    const emStar = /(?:^|[^*])\*[^*\s][^*]*\*(?:[^*]|$)/.test(lineWithoutStrong);
    const emUnder = /(?:^|[^_\w])_[^_\s][^_]*_(?:[^_\w]|$)/.test(lineWithoutStrong);
    if (emStar) {
      if (!firstEmStyle) firstEmStyle = "*";
      else if (firstEmStyle !== "*") {
        pushError("MD049", "Emphasis style should be consistent (expected `_`)", i);
      }
    }
    if (emUnder) {
      if (!firstEmStyle) firstEmStyle = "_";
      else if (firstEmStyle !== "_") {
        pushError("MD049", "Emphasis style should be consistent (expected `*`)", i);
      }
    }
  }

  // Post-pass: MD051 (link fragments)
  for (const frag of linkFragments) {
    if (!headingSlugs.has(frag.slug)) {
      pushError("MD051", `Link fragment "#${frag.slug}" does not match any heading in the document`, frag.lineIdx);
    }
  }

  // Post-pass: MD052 (undefined reference links) & MD053 (unused definitions)
  const usedLabels = new Set<string>();
  for (const use of refUsages) {
    usedLabels.add(use.label);
    if (!refDefinitions.has(use.label)) {
      pushError("MD052", `Reference link "[${use.label}]" has no matching definition`, use.lineIdx);
    }
  }
  for (const [label, lineIdx] of refDefinitions) {
    if (!usedLabels.has(label)) {
      pushError("MD053", `Reference link definition "[${label}]:" is unused`, lineIdx);
    }
  }

  return messages;
}

/**
 * Deterministic auto-fixer for common markdownlint & formatting CI errors:
 * - MD018 / MD019 / MD023: Normalize ATX heading spacing and leading indent
 * - MD022: Ensure blank lines above and below headings
 * - MD031: Ensure blank lines above and below fenced code blocks
 * - MD032: Ensure blank lines above and below lists
 * - MD038: Trim spaces inside inline code spans
 * - Smart quotes: Convert curly quotes (“ ” ‘ ’) to straight quotes outside code
 * - Proposal refs: Unwrap backticked EIP/ERC refs & hyphenate eip1559 -> EIP-1559
 * - RFC 2119/8174: Auto-link bare RFC 2119 / RFC 8174 references
 * - MD047: Ensure a single trailing newline
 */
const AUTO_FIXABLE_CODES = new Set([
  "MD018",
  "MD019",
  "MD022",
  "MD023",
  "MD031",
  "MD032",
  "MD038",
  "MD047",
]);

/** Whether a validation finding can be automatically fixed by fixMarkdownFormatting(). */
export function isAutoFixableMessage(m: ValidationMessage): boolean {
  if (m.field && AUTO_FIXABLE_CODES.has(m.field)) return true;
  if (m.message.includes("Smart/curly quotes")) return true;
  if (m.message.includes("must not be wrapped in backticks")) return true;
  if (m.message.includes("with a hyphen, not")) return true;
  if (m.message.includes("missing markdown links to https://www.rfc-editor.org/rfc/rfc2119")) return true;
  return false;
}

export function fixMarkdownFormatting(fullMarkdown: string): string {
  const normalized = fullMarkdown.replace(/\r\n/g, "\n");
  const fmMatch = normalized.match(/^(---\n[\s\S]*?\n---\n?)/);
  const frontmatter = fmMatch ? fmMatch[1] : "";
  const body = fmMatch ? normalized.slice(frontmatter.length) : normalized;

  const lines = body.split("\n");
  const out: string[] = [];
  let inFence = false;
  let fenceChar = "";
  let fenceLen = 0;

  const isListLine = (s: string) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(s);
  const isFenceLine = (s: string) => {
    const m = s.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    return m ? { char: m[1][0], len: m[1].length, info: m[2] } : null;
  };
  const pushBlankIfNeeded = () => {
    if (out.length > 0 && out[out.length - 1].trim() !== "") {
      out.push("");
    }
  };

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Track fenced code blocks
    const fence = isFenceLine(line);
    if (fence) {
      if (!inFence) {
        pushBlankIfNeeded();
        out.push(line);
        inFence = true;
        fenceChar = fence.char;
        fenceLen = fence.len;
      } else if (fence.char === fenceChar && fence.len >= fenceLen && fence.info.trim() === "") {
        out.push(line);
        inFence = false;
        fenceChar = "";
        fenceLen = 0;
        if (i + 1 < lines.length && lines[i + 1].trim() !== "") {
          out.push("");
        }
      } else {
        out.push(line);
      }
      continue;
    }

    if (inFence) {
      out.push(line);
      continue;
    }

    // MD038 + backticked proposal refs + smart quotes + un-hyphenated proposal refs + RFC links
    const parts = line.split(/(`[^`]*`)/g);
    line = parts
      .map((part) => {
        if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
          const inner = part.slice(1, -1);
          const backtickRef = inner.trim().match(/^(eip|erc)-(\d+)$/i);
          if (backtickRef) {
            return `${backtickRef[1].toUpperCase()}-${backtickRef[2]}`;
          }
          if (inner.trim().length > 0 && !inner.startsWith("`") && !inner.endsWith("`")) {
            return `\`${inner.trim()}\``;
          }
          return part;
        }
        return part
          .split(/(https?:\/\/\S+|\[[^\]]+\]\([^)]+\))/g)
          .map((seg) => {
            if (/^(?:https?:\/\/|\[)/.test(seg)) return seg;
            return seg
              .replace(/[\u201C\u201D]/g, '"')
              .replace(/[\u2018\u2019]/g, "'")
              .replace(/\b(eip|erc)\s*(\d+)\b/gi, (_, p: string, n: string) => `${p.toUpperCase()}-${n}`)
              .replace(/\bRFC\s*2119\b/g, "[RFC 2119](https://www.rfc-editor.org/rfc/rfc2119)")
              .replace(/\bRFC\s*8174\b/g, "[RFC 8174](https://www.rfc-editor.org/rfc/rfc8174)");
          })
          .join("");
      })
      .join("");

    // MD023 / MD018 / MD019: Normalize ATX headings
    const headingMatch = line.match(/^\s*(#{1,6})[ \t]*(.*)$/);
    if (headingMatch && !isListLine(line)) {
      const hashes = headingMatch[1];
      const text = headingMatch[2].trim();
      line = text ? `${hashes} ${text}` : line;
      pushBlankIfNeeded();
      out.push(line);
      if (i + 1 < lines.length && lines[i + 1].trim() !== "") {
        out.push("");
      }
      continue;
    }

    // MD032: Blank lines around lists
    if (isListLine(line)) {
      const prev = out.length > 0 ? out[out.length - 1] : "";
      if (out.length > 0 && prev.trim() !== "" && !isListLine(prev) && !/^\s{2,}/.test(prev)) {
        out.push("");
      }
      out.push(line);
      if (i + 1 < lines.length) {
        const next = lines[i + 1];
        if (next.trim() !== "" && !isListLine(next) && !/^\s{2,}/.test(next)) {
          out.push("");
        }
      }
      continue;
    }

    out.push(line);
  }

  // Recombine frontmatter + body and ensure single trailing newline (MD047)
  const fmClean = frontmatter ? (frontmatter.endsWith("\n") ? frontmatter : `${frontmatter}\n`) : "";
  const bodyClean = out.join("\n").replace(/^\n+/, "\n").replace(/\n+$/, "");
  if (!fmClean) {
    return bodyClean ? `${bodyClean}\n` : "";
  }
  return bodyClean ? `${fmClean}${bodyClean.startsWith("\n") ? "" : "\n"}${bodyClean}\n` : fmClean;
}
