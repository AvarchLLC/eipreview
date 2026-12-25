import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { marked } from "marked";
import { Check, ChevronDown, Copy, Eye, FileDiff, ListTree } from "lucide-react";
import { splitFrontmatter } from "../lib/markdown";
import type { PrFileDiff, RepoKind } from "../lib/types";
import { getAsset } from "../lib/assetRegistry";
import { cn } from "../lib/cn";

marked.setOptions({ gfm: true, breaks: false });

interface Props {
  markdown: string;
  repo?: RepoKind;
  filesChanged?: PrFileDiff[];
}

interface OutlineItem {
  level: 2 | 3;
  text: string;
  id: string;
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_~[\]()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "section";
}

function extractHeadings(body: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const seen = new Map<string, number>();
  let inFence = false;
  for (const line of body.split("\n")) {
    if (/^\s{0,3}(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{2,3})\s+(.+?)\s*$/);
    if (!m) continue;
    const level = m[1].length as 2 | 3;
    const text = m[2].replace(/\s+#+\s*$/, "").trim();
    const base = slugifyHeading(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const id = count === 0 ? base : `${base}-${count}`;
    items.push({ level, text, id });
  }
  return items;
}

export const OutputPane = forwardRef<HTMLDivElement, Props>(function OutputPane(
  { markdown, repo = "eip", filesChanged },
  ref
) {
  const [copied, setCopied] = useState(false);
  const [paneMode, setPaneMode] = useState<"preview" | "diff">("preview");
  const [outlineOpen, setOutlineOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const outlineRef = useRef<HTMLDivElement | null>(null);

  const hasDiff = Boolean(filesChanged && filesChanged.length > 0);

  useEffect(() => {
    if (!hasDiff && paneMode === "diff") setPaneMode("preview");
  }, [hasDiff, paneMode]);

  useEffect(() => {
    if (!outlineOpen) return;
    const onDown = (e: MouseEvent) => {
      if (outlineRef.current && !outlineRef.current.contains(e.target as Node)) {
        setOutlineOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [outlineOpen]);

  const { frontmatter, body } = useMemo(() => splitFrontmatter(markdown), [markdown]);
  const headings = useMemo(() => extractHeadings(body), [body]);
  const rows = useMemo(
    () =>
      frontmatter
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => {
          const i = l.indexOf(":");
          return i === -1 ? [l.trim(), ""] : [l.slice(0, i).trim(), l.slice(i + 1).trim()];
        }),
    [frontmatter]
  );
  const html = useMemo(() => {
    let rawHtml = marked.parse(body) as string;

    // Attach deterministic IDs to <h2> and <h3> elements for Outline navigation
    let headingIdx = 0;
    rawHtml = rawHtml.replace(/<(h[23])([^>]*)>/gi, (full, tag, attrs) => {
      const item = headings[headingIdx++];
      if (!item || /\sid=/i.test(attrs)) return full;
      return `<${tag}${attrs} id="${item.id}">`;
    });

    // Process <img> tags to resolve relative EIP asset paths to local preview or GitHub raw assets
    rawHtml = rawHtml.replace(
      /<img\s+([^>]*?)src=["']([^"']+)["']([^>]*?)>/gi,
      (_full, before, src, after) => {
        // 1. Check in-memory local asset registry (for freshly uploaded preview images)
        const localUrl = getAsset(src);
        if (localUrl) {
          return `<img ${before}src="${localUrl}" data-asset-src="${src}" loading="lazy" ${after}>`;
        }

        // 2. If relative asset path like ../assets/... or assets/..., resolve to GitHub raw repository
        if (src.startsWith("../assets/") || src.startsWith("./assets/") || src.startsWith("assets/")) {
          const cleanPath = src.replace(/^\.\.\//, "").replace(/^\.\//, "");
          const githubRepo = repo === "erc" ? "ERCs" : repo === "rip" ? "RIPs" : "EIPs";
          const remoteUrl = `https://raw.githubusercontent.com/ethereum/${githubRepo}/master/${cleanPath}`;
          return `<img ${before}src="${remoteUrl}" data-asset-src="${src}" onerror="this.onerror=null; this.classList.add('img-fallback');" loading="lazy" ${after}>`;
        }

        return `<img ${before}src="${src}" onerror="this.onerror=null; this.classList.add('img-fallback');" loading="lazy" ${after}>`;
      }
    );

    // Highlight normative RFC 2119 keywords in rendered body (inside paragraphs, list items, table cells)
    return rawHtml.replace(
      /(<p[^>]*>|<li>|<td[^>]*>)(.*?)(<\/p>|<\/li>|<\/td>)/gs,
      (_, openTag, inner, closeTag) => {
        const highlighted = inner.replace(
          /\b(MUST NOT|MUST|REQUIRED|SHALL NOT|SHALL|SHOULD NOT|SHOULD|NOT RECOMMENDED|RECOMMENDED|OPTIONAL|MAY)\b/g,
          (kw: string) =>
            `<mark class="rounded px-1 py-0.5 font-mono text-[11px] font-bold bg-amber-100 dark:bg-amber-950/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700/60 shadow-2xs">${kw}</mark>`
        );
        return `${openTag}${highlighted}${closeTag}`;
      }
    );
  }, [body, repo, headings]);

  const jumpToHeading = (id: string) => {
    setOutlineOpen(false);
    const container = scrollRef.current;
    if (!container) return;
    const target = container.querySelector(`#${CSS.escape(id)}`) as HTMLElement | null;
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  const lineCount = markdown.split("\n").length;

  return (
    <div ref={ref} className="flex h-full flex-col bg-card">
      {/* Pane Toolbar */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-bg px-3 py-2">
        <div className="flex items-center gap-2">
          {hasDiff ? (
            <div className="inline-flex rounded-lg border border-border bg-card p-0.5 shadow-2xs">
              <button
                type="button"
                onClick={() => setPaneMode("preview")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer",
                  paneMode === "preview"
                    ? "bg-fg text-bg shadow-2xs"
                    : "text-muted hover:text-fg"
                )}
              >
                <Eye className="h-3 w-3" />
                <span>Preview</span>
              </button>
              <button
                type="button"
                onClick={() => setPaneMode("diff")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer",
                  paneMode === "diff"
                    ? "bg-fg text-bg shadow-2xs"
                    : "text-muted hover:text-fg"
                )}
              >
                <FileDiff className="h-3 w-3" />
                <span>Diff</span>
                <span className="rounded bg-black/10 dark:bg-white/15 px-1 font-mono text-[10px]">
                  {filesChanged!.length}
                </span>
              </button>
            </div>
          ) : (
            <>
              <Eye className="h-3.5 w-3.5 text-muted" />
              <span className="text-xs font-semibold text-fg">Rendered Preview</span>
              <span className="hidden sm:inline-flex items-center rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-muted shadow-2xs">
                Live Sync
              </span>
            </>
          )}

          {paneMode === "preview" && headings.length > 0 && (
            <div ref={outlineRef} className="relative">
              <button
                type="button"
                onClick={() => setOutlineOpen((o) => !o)}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-xs font-medium text-muted hover:text-fg shadow-2xs transition-colors cursor-pointer"
                title="Jump to section"
              >
                <ListTree className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Outline</span>
                <ChevronDown className={cn("h-3 w-3 transition-transform", outlineOpen && "rotate-180")} />
              </button>
              {outlineOpen && (
                <div className="absolute left-0 top-full z-30 mt-1.5 w-64 max-h-80 overflow-y-auto rounded-xl border border-border bg-card p-1.5 shadow-xl">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                    Proposal Sections
                  </div>
                  {headings.map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => jumpToHeading(h.id)}
                      className={cn(
                        "flex w-full items-center rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer",
                        h.level === 3 ? "pl-5 text-muted" : "font-medium text-fg"
                      )}
                    >
                      <span className="truncate">{h.text}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Stats & Actions */}
        <div className="flex items-center gap-2.5">
          <span className="hidden md:inline font-mono text-[11px] text-muted">
            {lineCount} lines · {markdown.length} chars
          </span>
          <button
            onClick={copy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-fg shadow-xs transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800 active:scale-95 cursor-pointer"
            title="Copy full Markdown draft to clipboard"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5 opacity-70" />}
            <span>{copied ? "Copied" : "Copy Markdown"}</span>
          </button>
        </div>
      </div>

      {/* Pane Content */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto bg-card">
        {paneMode === "diff" && hasDiff ? (
          <div className="mx-auto max-w-4xl space-y-4 p-4 sm:p-6">
            {filesChanged!.map((file) => (
              <div
                key={file.filename}
                className="overflow-hidden rounded-xl border border-border bg-bg shadow-xs"
              >
                <div className="flex items-center justify-between gap-2 border-b border-border bg-zinc-50 dark:bg-zinc-900/70 px-3.5 py-2">
                  <span className="truncate font-mono text-xs font-semibold text-fg">
                    {file.filename}
                  </span>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] font-semibold">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      +{file.additions}
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      -{file.deletions}
                    </span>
                  </div>
                </div>
                {file.patch ? (
                  <pre className="overflow-x-auto p-0 font-mono text-[11.5px] leading-5">
                    {file.patch.split("\n").map((line, idx) => {
                      const isAdd = line.startsWith("+") && !line.startsWith("+++");
                      const isDel = line.startsWith("-") && !line.startsWith("---");
                      const isHunk = line.startsWith("@@");
                      return (
                        <div
                          key={idx}
                          className={cn(
                            "px-3.5 whitespace-pre",
                            isAdd && "bg-emerald-500/12 text-emerald-800 dark:text-emerald-200",
                            isDel && "bg-rose-500/12 text-rose-800 dark:text-rose-200",
                            isHunk && "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 font-semibold py-0.5",
                            !isAdd && !isDel && !isHunk && "text-muted"
                          )}
                        >
                          {line || " "}
                        </div>
                      );
                    })}
                  </pre>
                ) : (
                  <div className="px-3.5 py-4 text-xs text-muted">
                    Binary file or no textual diff available.
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl p-5 sm:p-8">
            {rows.length > 0 && (
              <div className="mb-8 overflow-hidden rounded-xl border border-border shadow-xs">
                <div className="border-b border-border bg-zinc-50 dark:bg-zinc-900 px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Preamble Metadata
                </div>
                <table className="w-full text-xs">
                  <tbody>
                    {rows.map(([k, v], i) => (
                      <tr
                        key={i}
                        className="border-b border-border/60 last:border-0 hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                      >
                        <td className="w-44 bg-zinc-50 dark:bg-zinc-900/40 px-3 py-2 font-mono text-[11px] font-medium text-muted">
                          {k}
                        </td>
                        <td className="px-3 py-2 text-body">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="prose-eip" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        )}
      </div>
    </div>
  );
});
