import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, BookOpen, ExternalLink, GitCommitHorizontal, Github, GitPullRequest, Heart, Info, Loader2, Moon, Sun, X } from "lucide-react";
import { Toolbar } from "./components/Toolbar";
import { Editor } from "./components/Editor";
import { OutputPane } from "./components/OutputPane";
import { ValidationDialog } from "./components/ValidationDialog";
import { GuideDialog } from "./components/GuideDialog";
import { CreatePrModal } from "./components/CreatePrModal";
import { ShareDraftModal } from "./components/ShareDraftModal";
import { ResetDraftModal } from "./components/ResetDraftModal";
import { PrExplorer } from "./components/PrExplorer";
import { AboutPage } from "./components/AboutPage";
import { FeaturedPage } from "./components/FeaturedPage";
import { useTheme } from "./hooks/useTheme";
import { EMPTY_PROPOSAL, generateMarkdown, parseMarkdown } from "./lib/markdown";
import { validateProposal } from "./lib/validation";
import { fixMarkdownFormatting, isAutoFixableMessage } from "./lib/markdownLint";
import { fetchPrCommits, fetchPrFileAtCommit, fetchProposal, importPr, repoFromFilename } from "./lib/github";
import { parseCurrentRoute, buildRouteUrl, parsePrInput } from "./lib/routes";
import {
  loadDraft,
  saveDraft,
  clearDraft,
  backupDraft,
  restoreBackupDraft,
  hasBackupDraft,
  isProposalEmpty,
} from "./lib/draftStorage";
import { decompressDraft } from "./lib/draftShare";
import type {
  ImportedPr,
  PrCommit,
  ProposalData,
  ProposalField,
  RepoKind,
  TabMode,
  ValidationMessage,
  ViewMode,
} from "./lib/types";
import { cn } from "./lib/cn";

function normalizeKey(field?: string, section?: string): string | null {
  const parts = [field, section].filter(Boolean).join(" ").toLowerCase();

  // 1. Body sections
  if (parts.includes("backwards") || parts.includes("compatibility")) return "backwardsCompatibility";
  if (parts.includes("motivation")) return "motivation";
  if (parts.includes("rationale")) return "rationale";
  if (parts.includes("test")) return "testCases";
  if (parts.includes("reference") || parts.includes("implementation")) return "referenceImplementation";
  if (parts.includes("security")) return "securityConsiderations";
  if (parts.includes("abstract")) return "abstract";
  if (
    parts.includes("specification") ||
    parts.includes("rfc 2119") ||
    parts.includes("rfc2119") ||
    parts.includes("rfc 8174")
  ) {
    return "specification";
  }
  if (parts.includes("copyright") || parts.includes("license") || parts.includes("cc0")) return "abstract";

  // 2. Preamble fields
  if (parts.includes("title")) return "title";
  if (parts.includes("description")) return "description";
  if (parts.includes("author")) return "author";
  if (parts.includes("discussion")) return "discussionsTo";
  if (parts.includes("status")) return "status";
  if (parts.includes("deadline") || parts.includes("last-call") || parts.includes("lastcall")) return "lastCallDeadline";
  if (parts.includes("type")) return "type";
  if (parts.includes("category")) return "category";
  if (parts.includes("created")) return "created";
  if (parts.includes("require")) return "requires";
  if (parts.includes("withdrawal")) return "withdrawalReason";
  if (parts.includes("eip") || parts.includes("number") || parts.includes("preamble") || parts.includes("order")) return "eip";

  return null;
}

export default function App() {
  const { theme, toggle } = useTheme();

  // URL and routing state
  const initialRoute = useMemo(() => parseCurrentRoute(), []);
  const [page, setPage] = useState<"landing" | "featured" | "editor">(initialRoute.page);
  const [tab, setTab] = useState<TabMode>(initialRoute.tab);
  const [repo, setRepo] = useState<RepoKind>(initialRoute.repo);
  const [view, setView] = useState<ViewMode>("split");

  // Crash recovery / Auto-save initialization
  const initialDraft = useMemo(() => {
    if (typeof window !== "undefined" && initialRoute.page === "editor" && initialRoute.tab === "new") {
      const saved = loadDraft(initialRoute.repo);
      if (saved && !isProposalEmpty(saved.data, saved.markdown)) {
        return saved;
      }
    }
    return null;
  }, [initialRoute]);

  const [data, setData] = useState<ProposalData>(() => initialDraft?.data || { ...EMPTY_PROPOSAL });
  const [markdown, setMarkdown] = useState<string>(
    () => initialDraft?.markdown || generateMarkdown(EMPTY_PROPOSAL)
  );
  const [lastEdited, setLastEdited] = useState<"form" | "code">(initialDraft?.lastEdited || "form");

  const [draftSaveStatus, setDraftSaveStatus] = useState<"idle" | "saving" | "saved">(
    initialDraft ? "saved" : "idle"
  );
  const [lastSavedTime, setLastSavedTime] = useState<number | null>(initialDraft?.savedAt || null);

  const [messages, setMessages] = useState<ValidationMessage[]>([]);
  const [validated, setValidated] = useState(false);
  const [validating, setValidating] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const [showCreatePr, setShowCreatePr] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [highlightTarget, setHighlightTarget] = useState<string | null>(null);

  const [toastMessage, setToastMessage] = useState<{
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  // Check if current proposal draft is completely empty
  const isDraftEmpty = useMemo(() => {
    return (
      !data.title?.trim() &&
      !data.description?.trim() &&
      !data.author?.trim() &&
      !data.abstract?.trim() &&
      !data.specification?.trim()
    );
  }, [data]);

  const [importQuery, setImportQuery] = useState(initialRoute.query || "");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importedPr, setImportedPr] = useState<ImportedPr | null>(null);
  const [prCommits, setPrCommits] = useState<PrCommit[]>([]);
  const [switchingCommit, setSwitchingCommit] = useState(false);

  const [isMobile, setIsMobile] = useState(false);

  // Mobile detection: split pane collapses to one column on smaller screens.
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // Two-way sync between form data and Markdown.
  useEffect(() => {
    if (lastEdited === "form") setMarkdown(generateMarkdown(data));
  }, [data, lastEdited]);
  useEffect(() => {
    if (lastEdited === "code") setData((d) => ({ ...d, ...parseMarkdown(markdown) }));
  }, [markdown, lastEdited]);

  // Continuous Auto-Save for Drafts (/new mode)
  useEffect(() => {
    if (tab !== "new") return;

    if (isDraftEmpty) {
      clearDraft(repo);
      setDraftSaveStatus("idle");
      return;
    }

    setDraftSaveStatus("saving");
    const timer = setTimeout(() => {
      const saved = saveDraft(repo, data, markdown, lastEdited);
      if (saved) {
        setDraftSaveStatus("saved");
        setLastSavedTime(Date.now());
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [tab, repo, data, markdown, lastEdited, isDraftEmpty]);

  // Real-time debounced validation as the user edits
  useEffect(() => {
    if (tab === "pr" && !importedPr) return;
    if (isDraftEmpty) {
      setMessages([]);
      setValidated(false);
      return;
    }

    const timer = window.setTimeout(() => {
      const filename = tab === "pr" ? importedPr?.filename : undefined;
      const prAuthor = tab === "pr" ? importedPr?.prAuthor : undefined;
      const proposalFiles = tab === "pr" ? importedPr?.proposalFiles : undefined;
      const result = validateProposal(markdown, { repo, filename, prAuthor, proposalFiles });
      setMessages(result.messages);
      setValidated(result.messages.every((m) => m.level !== "error"));
    }, 250);

    return () => window.clearTimeout(timer);
  }, [markdown, repo, tab, importedPr, isDraftEmpty]);

  // Power-user keyboard shortcuts (⌘K search, ⌘⇧V / ⌘↵ validate, Esc close modals)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showValidation) setShowValidation(false);
        else if (showGuide) setShowGuide(false);
        else if (showCreatePr) setShowCreatePr(false);
        else if (showShareModal) setShowShareModal(false);
        else if (showResetModal) setShowResetModal(false);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const lower = e.key.toLowerCase();
      if (lower === "k") {
        const input = document.querySelector<HTMLInputElement>('[data-eipreview-search="true"]');
        if (input) {
          e.preventDefault();
          input.focus();
          input.select();
        }
        return;
      }
      if ((e.shiftKey && lower === "v") || e.key === "Enter") {
        if (!(tab === "pr" && !importedPr) && !isDraftEmpty) {
          e.preventDefault();
          validate();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showValidation, showGuide, showCreatePr, showShareModal, showResetModal, tab, importedPr, isDraftEmpty]);

  // Auto-dismiss toast notification after 7s
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 7000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Detect and decompress shared draft from URL hash (#draft=...)
  useEffect(() => {
    const handleHash = async () => {
      if (typeof window === "undefined") return;
      const hash = window.location.hash;
      if (!hash.includes("draft=")) return;

      const param = hash.slice(hash.indexOf("draft="));
      const shared = await decompressDraft(param);
      if (shared) {
        // Backup current draft if it had content
        if (!isDraftEmpty) {
          backupDraft(shared.r);
        }

        setPage("editor");
        setTab("new");
        setRepo(shared.r);
        setMarkdown(shared.m);
        const parsed = { ...EMPTY_PROPOSAL, ...parseMarkdown(shared.m) };
        setData(parsed);
        setLastEdited(shared.e || "code");
        saveDraft(shared.r, parsed, shared.m, shared.e || "code");
        setDraftSaveStatus("saved");
        setLastSavedTime(Date.now());

        // Remove #draft=... from address bar so refresh maintains edits
        window.history.replaceState(null, "", `/new${shared.r !== "eip" ? `?repo=${shared.r}` : ""}`);

        const hasBackup = hasBackupDraft(shared.r);
        setToastMessage({
          text: `Loaded shared ${shared.r.toUpperCase()} proposal draft! (Auto-saved locally)`,
          actionLabel: hasBackup ? "Restore previous draft" : undefined,
          onAction: hasBackup
            ? () => {
                const restored = restoreBackupDraft(shared.r);
                if (restored) {
                  setData(restored.data);
                  setMarkdown(restored.markdown);
                  setLastEdited(restored.lastEdited);
                  setToastMessage({ text: "Restored previous local draft." });
                }
              }
            : undefined,
        });
      }
    };

    handleHash();
    window.addEventListener("hashchange", handleHash);
    return () => window.removeEventListener("hashchange", handleHash);
  }, [isDraftEmpty]);

  const clearValidation = useCallback(() => {
    setValidated(false);
    setMessages([]);
    setShowValidation(false);
  }, []);

  const handleField = useCallback((key: ProposalField, value: string) => {
    setLastEdited("form");
    setData((prev) => ({ ...prev, [key]: value }));
    setValidated(false);
  }, []);

  // Confirm Reset Draft to Blank
  const handleConfirmReset = useCallback(() => {
    backupDraft(repo);
    clearDraft(repo);
    setData({ ...EMPTY_PROPOSAL });
    setMarkdown(generateMarkdown(EMPTY_PROPOSAL));
    setLastEdited("form");
    clearValidation();
    setDraftSaveStatus("idle");
    setToastMessage({
      text: `Reset ${repo.toUpperCase()} draft to template.`,
      actionLabel: "Undo",
      onAction: () => {
        const restored = restoreBackupDraft(repo);
        if (restored) {
          setData(restored.data);
          setMarkdown(restored.markdown);
          setLastEdited(restored.lastEdited);
          setToastMessage({ text: "Draft restored from backup." });
        }
      },
    });
  }, [repo, clearValidation]);

  // Core Import Logic (with optional parameter overrides for deep links & URL changes)
  const doImport = useCallback(
    async (
      overrideQuery?: string,
      overrideTab?: TabMode,
      overrideRepo?: RepoKind,
      overrideCommit?: string
    ) => {
      let activeTab = overrideTab || tab;
      let activeRepo = overrideRepo || repo;
      const raw = overrideQuery !== undefined ? overrideQuery : importQuery;

      let q = "";
      let targetCommit = overrideCommit;
      const looksLikePrUrl = /github\.com\/ethereum\/.*\/pull\/|\/review\/|\/pr\//i.test(raw);
      if (activeTab === "pr" || looksLikePrUrl) {
        const parsed = parsePrInput(raw);
        if (parsed.prNumber) {
          if (looksLikePrUrl && activeTab !== "pr") {
            activeTab = "pr";
            setTab("pr");
          }
          q = parsed.prNumber;
          if (parsed.repo && !overrideRepo) activeRepo = parsed.repo;
          if (parsed.commitSha && !targetCommit) targetCommit = parsed.commitSha;
          if (overrideQuery === undefined && raw.trim() !== q) {
            setImportQuery(q);
          }
        }
      } else {
        q = raw.replace(/[^0-9]/g, "");
      }

      if (!q) {
        setImportError(activeTab === "pr" ? "Enter a PR # or GitHub PR URL" : "Enter a number");
        return;
      }
      setImporting(true);
      setImportError(null);
      try {
        if (activeTab === "pr") {
          const pr = await importPr(activeRepo, q, targetCommit);
          setMarkdown(pr.markdown);
          setData({ ...EMPTY_PROPOSAL, ...parseMarkdown(pr.markdown) });
          setLastEdited("code");
          const r = repoFromFilename(pr.filename);
          setRepo(r);
          setImportedPr(pr);
          setPrCommits([]);
          // Canonical URL for PR review (preserving ?commit= if viewing a specific commit)
          const nextUrl = buildRouteUrl({
            page: "editor",
            tab: "pr",
            repo: r,
            query: q,
            commit:
              targetCommit && targetCommit !== pr.headSha
                ? targetCommit
                : undefined,
          });
          window.history.replaceState(null, "", nextUrl);
          // Best-effort fetch of commit history for commit switcher
          fetchPrCommits(r, q).then((commits) => {
            setPrCommits(commits);
          });
        } else {
          const r = await fetchProposal(activeRepo, q);
          setMarkdown(r.markdown);
          setData({ ...EMPTY_PROPOSAL, ...parseMarkdown(r.markdown) });
          setLastEdited("code");
          setRepo(r.repo);
          setImportedPr(null);
          setPrCommits([]);
          // Canonical URL for proposal import (e.g. /eip/1559)
          window.history.replaceState(null, "", `/${r.repo}/${q}`);
        }
        setValidated(false);
        setMessages([]);
      } catch (err) {
        setImportError(err instanceof Error ? err.message : "Import failed");
      } finally {
        setImporting(false);
      }
    },
    [importQuery, tab, repo]
  );

  // Switch active commit in an imported PR
  const handleSelectCommit = useCallback(
    async (sha: string) => {
      if (!importedPr || sha === importedPr.commitSha) return;
      setSwitchingCommit(true);
      setImportError(null);
      try {
        const md = await fetchPrFileAtCommit(repo, sha, importedPr.filename);
        setMarkdown(md);
        setData({ ...EMPTY_PROPOSAL, ...parseMarkdown(md) });
        setLastEdited("code");
        const updatedPr: ImportedPr = { ...importedPr, commitSha: sha };
        setImportedPr(updatedPr);

        const nextUrl = buildRouteUrl({
          page: "editor",
          tab: "pr",
          repo,
          query: String(importedPr.prNumber),
          commit: sha !== importedPr.headSha ? sha : undefined,
        });
        window.history.replaceState(null, "", nextUrl);

        if (validated || showValidation) {
          const result = validateProposal(md, {
            repo,
            filename: importedPr.filename,
            prAuthor: importedPr.prAuthor,
            proposalFiles: importedPr.proposalFiles,
          });
          setMessages(result.messages);
          setValidated(result.messages.every((m) => m.level !== "error"));
        } else {
          setValidated(false);
          setMessages([]);
        }
        setToastMessage({ text: `Switched to commit ${sha.slice(0, 7)}` });
      } catch (err) {
        setImportError(err instanceof Error ? err.message : "Failed to switch commit");
      } finally {
        setSwitchingCommit(false);
      }
    },
    [importedPr, repo, validated, showValidation]
  );

  // Tab switching from Toolbar with canonical URL updates
  const handleTabChange = useCallback(
    (newTab: TabMode) => {
      setTab(newTab);
      setImportError(null);
      clearValidation();
      if (newTab === "new") {
        const saved = loadDraft(repo);
        if (saved && !isProposalEmpty(saved.data, saved.markdown)) {
          setData(saved.data);
          setMarkdown(saved.markdown);
          setLastEdited(saved.lastEdited);
          setDraftSaveStatus("saved");
          setLastSavedTime(saved.savedAt);
        } else {
          setData({ ...EMPTY_PROPOSAL });
          setMarkdown(generateMarkdown(EMPTY_PROPOSAL));
          setLastEdited("form");
          setDraftSaveStatus("idle");
        }
        setImportedPr(null);
        setImportQuery("");
        const url = repo !== "eip" ? `/new?repo=${repo}` : "/new";
        window.history.pushState(null, "", url);
      } else if (newTab === "pr") {
        const url = importQuery && /^\d+$/.test(importQuery) ? `/review/${importQuery}` : "/review";
        window.history.pushState(null, "", url);
      } else if (newTab === "import") {
        const url = importQuery && /^\d+$/.test(importQuery) ? `/${repo}/${importQuery}` : "/import";
        window.history.pushState(null, "", url);
      }
    },
    [repo, importQuery, clearValidation]
  );

  // Repo switching from Toolbar with canonical URL updates
  const handleRepoChange = useCallback(
    (newRepo: RepoKind) => {
      setRepo(newRepo);
      clearValidation();
      if (tab === "new") {
        const saved = loadDraft(newRepo);
        if (saved && !isProposalEmpty(saved.data, saved.markdown)) {
          setData(saved.data);
          setMarkdown(saved.markdown);
          setLastEdited(saved.lastEdited);
          setDraftSaveStatus("saved");
          setLastSavedTime(saved.savedAt);
        } else {
          setData({ ...EMPTY_PROPOSAL });
          setMarkdown(generateMarkdown(EMPTY_PROPOSAL));
          setLastEdited("form");
          setDraftSaveStatus("idle");
        }
        const url = newRepo !== "eip" ? `/new?repo=${newRepo}` : "/new";
        window.history.pushState(null, "", url);
      } else if (tab === "import" && importQuery && /^\d+$/.test(importQuery)) {
        window.history.pushState(null, "", `/${newRepo}/${importQuery}`);
      }
    },
    [tab, importQuery, clearValidation]
  );

  // Auto-fetch if initial URL contained an ID (e.g. /eip/1559 or /review/12660?commit=abc)
  useEffect(() => {
    if (initialRoute.page === "editor" && initialRoute.query) {
      doImport(initialRoute.query, initialRoute.tab, initialRoute.repo, initialRoute.commit);
    }
  }, []);

  // Popstate / Hashchange listener for Browser Back & Forward buttons
  useEffect(() => {
    const onPop = () => {
      const parsed = parseCurrentRoute();
      setPage(parsed.page);
      setTab(parsed.tab);
      setRepo(parsed.repo);
      if (parsed.query) {
        setImportQuery(parsed.query);
        if (parsed.page === "editor") {
          doImport(parsed.query, parsed.tab, parsed.repo);
        }
      } else {
        setImportQuery("");
        if (parsed.tab === "pr") {
          setImportedPr(null);
        }
      }
    };
    window.addEventListener("popstate", onPop);
    window.addEventListener("hashchange", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("hashchange", onPop);
    };
  }, [doImport]);

  // Unified Navigation with circular view transitions
  const navigateTo = useCallback(
    (
      destination: { page: "landing" | "featured" | "editor"; tab?: TabMode; repo?: RepoKind; query?: string },
      event?: React.MouseEvent | MouseEvent
    ) => {
      const targetPage = destination.page;
      const targetTab = destination.tab || "new";
      const targetRepo = destination.repo || repo;
      const targetQuery = destination.query !== undefined ? destination.query : "";

      const targetUrl = buildRouteUrl({
        page: targetPage,
        tab: targetTab,
        repo: targetRepo,
        query: targetQuery,
      });

      const applyState = () => {
        setPage(targetPage);
        setTab(targetTab);
        setRepo(targetRepo);
        setImportQuery(targetQuery);
        if (targetTab === "new") {
          const saved = loadDraft(targetRepo);
          if (saved && !isProposalEmpty(saved.data, saved.markdown)) {
            setData(saved.data);
            setMarkdown(saved.markdown);
            setLastEdited(saved.lastEdited);
            setDraftSaveStatus("saved");
            setLastSavedTime(saved.savedAt);
          } else {
            setData({ ...EMPTY_PROPOSAL });
            setMarkdown(generateMarkdown(EMPTY_PROPOSAL));
            setLastEdited("form");
            setDraftSaveStatus("idle");
          }
          setImportedPr(null);
        }
        clearValidation();
        window.history.pushState(null, "", targetUrl);
        if (targetPage === "editor" && targetQuery) {
          doImport(targetQuery, targetTab, targetRepo);
        }
      };

      const supportsViewTransition =
        typeof document !== "undefined" &&
        "startViewTransition" in document &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (!supportsViewTransition) {
        applyState();
        return;
      }

      const x = event?.clientX ?? window.innerWidth / 2;
      const y = event?.clientY ?? window.innerHeight / 2;
      const endRadius = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );

      const transition = (document as unknown as {
        startViewTransition: (cb: () => void) => { ready: Promise<void> };
      }).startViewTransition(() => {
        applyState();
      });

      transition.ready.then(() => {
        const clipPath = [
          `circle(0px at ${x}px ${y}px)`,
          `circle(${endRadius}px at ${x}px ${y}px)`,
        ];
        document.documentElement.animate(
          { clipPath },
          {
            duration: 400,
            easing: "cubic-bezier(0.2, 0, 0, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      });
    },
    [repo, clearValidation, doImport]
  );

  const validate = useCallback(() => {
    if (isDraftEmpty) return;
    setValidating(true);
    setShowValidation(true);
    const filename = tab === "pr" ? importedPr?.filename : undefined;
    const prAuthor = tab === "pr" ? importedPr?.prAuthor : undefined;
    const proposalFiles = tab === "pr" ? importedPr?.proposalFiles : undefined;
    window.setTimeout(() => {
      const result = validateProposal(markdown, { repo, filename, prAuthor, proposalFiles });
      setMessages(result.messages);
      setValidated(result.messages.every((m) => m.level !== "error"));
      setValidating(false);
    }, 120);
  }, [markdown, repo, tab, importedPr, isDraftEmpty]);

  const handleAutoFix = useCallback(() => {
    const fixed = fixMarkdownFormatting(markdown);
    setLastEdited("code");
    setMarkdown(fixed);
    const filename = tab === "pr" ? importedPr?.filename : undefined;
    const prAuthor = tab === "pr" ? importedPr?.prAuthor : undefined;
    const proposalFiles = tab === "pr" ? importedPr?.proposalFiles : undefined;
    const result = validateProposal(fixed, { repo, filename, prAuthor, proposalFiles });
    setMessages(result.messages);
    setValidated(result.messages.every((m) => m.level !== "error"));
    setToastMessage({ text: "Auto-fixed Markdown formatting & smart quotes." });
  }, [markdown, repo, tab, importedPr]);

  const download = useCallback(() => {
    if (isDraftEmpty) return;
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const num = data.eip && /^\d+$/.test(data.eip) ? data.eip : "draft";
    a.href = url;
    a.download = `${repo}-${num}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }, [markdown, repo, data.eip, isDraftEmpty]);

  // Synchronized jump: scrolls and focuses the left editor field/section
  const handleJump = useCallback(
    (item: ValidationMessage) => {
      setShowValidation(false);

      // If user is currently in Preview-only view, ensure Editor is visible
      if (view === "preview") {
        setView("split");
      }

      // Identify and highlight target on the LEFT (Editor pane)
      const target = normalizeKey(item.field, item.section);
      if (target) {
        setHighlightTarget(target);
        window.setTimeout(() => setHighlightTarget(null), 3500);
      }
    },
    [view]
  );

  const issuesByField = useMemo(() => {
    const map: Record<string, ValidationMessage[]> = {};
    for (const msg of messages) {
      // Map normalized key directly (e.g. "specification", "title")
      const norm = normalizeKey(msg.field, msg.section);
      if (norm) {
        (map[norm] ??= []).push(msg);
      }
      for (const key of [msg.field, msg.section]) {
        if (!key) continue;
        const k = key.toLowerCase();
        (map[k] ??= []).push(msg);
      }
    }
    return map;
  }, [messages]);

  const effectiveView: ViewMode = isMobile && view === "split" ? "edit" : view;
  const showEdit = effectiveView === "edit" || effectiveView === "split";
  const showOutput = effectiveView === "preview" || effectiveView === "split";
  const issueCount = messages.length;

  // Render the About Landing Page if on / or /about
  if (page === "landing") {
    return (
      <AboutPage
        onNavigate={(dest, e) => navigateTo({ page: dest.page ?? "editor", ...dest }, e)}
        theme={theme}
        onToggleTheme={toggle}
      />
    );
  }

  // Render the Featured Page if on /featured
  if (page === "featured") {
    return (
      <FeaturedPage
        onNavigate={(dest, e) => navigateTo({ page: dest.page ?? "editor", ...dest }, e)}
        theme={theme}
        onToggleTheme={toggle}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-bg text-body">
      {/* Top Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur-md">
        <div className="mx-auto w-full max-w-[1600px] px-3.5 py-2.5 sm:px-6">
          {/* Brand Row */}
          <div className="mb-2.5 flex items-center justify-between">
            <div
              onClick={(e) => navigateTo({ page: "landing" }, e)}
              className="flex items-center gap-2.5 cursor-pointer group"
              title="Return to Landing Page"
            >
              <Logo />
              <div className="flex items-baseline gap-1 select-none">
                <span className="text-[18px] font-black tracking-[-0.04em] text-fg">
                  EIP
                </span>
                <span className="text-[18px] font-light tracking-[-0.02em] text-zinc-500 dark:text-zinc-400">
                  Review
                </span>
              </div>
            </div>

            {/* Quick Action Links */}
            <div className="flex items-center gap-2 text-xs">
              <a
                href="https://github.com/AvarchLLC/eipreview"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted hover:text-fg hover:border-fg/30 transition-colors shadow-2xs"
                title="View repository on GitHub"
              >
                <Github className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">GitHub</span>
              </a>

              <button
                onClick={() => setShowGuide(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-fg shadow-2xs hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5 text-indigo-500" />
                <span>Guide</span>
              </button>

              <button
                onClick={(e) => navigateTo({ page: "landing" }, e)}
                title="Landing Page & Architecture"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-muted hover:text-fg hover:border-fg/30 transition-colors shadow-2xs cursor-pointer"
              >
                <Info className="h-3.5 w-3.5 opacity-70" />
                <span className="hidden sm:inline">About</span>
              </button>

              {/* Theme Toggle in Header */}
              <button
                onClick={(e) => toggle(e)}
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-card text-muted hover:text-fg hover:border-fg/30 transition-colors shadow-2xs cursor-pointer"
              >
                {theme === "dark" ? <Sun className="h-3.5 w-3.5 text-amber-400" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>

          {/* Action Toolbar */}
          <Toolbar
            tab={tab}
            setTab={handleTabChange}
            repo={repo}
            setRepo={handleRepoChange}
            view={view}
            setView={setView}
            isMobile={isMobile}
            importQuery={importQuery}
            setImportQuery={setImportQuery}
            importing={importing}
            importError={importError}
            onImport={() => doImport()}
            onValidate={validate}
            onDownload={download}
            onCreatePr={() => setShowCreatePr(true)}
            onShareDraft={() => setShowShareModal(true)}
            onResetDraft={() => setShowResetModal(true)}
            draftSaveStatus={draftSaveStatus}
            lastSavedTime={lastSavedTime}
            hasActivePr={Boolean(importedPr)}
            onBackToPrList={() => {
              setImportedPr(null);
              setImportQuery("");
              clearValidation();
              window.history.pushState(null, "", "/review");
            }}
            validating={validating}
            validated={validated}
            issueCount={issueCount}
            fixableCount={messages.filter(isAutoFixableMessage).length}
            onAutoFix={handleAutoFix}
            onShowIssues={() => setShowValidation(true)}
            isDraftEmpty={isDraftEmpty}
          />
        </div>
      </header>

      {/* Main Workspace Area / PR Explorer */}
      <main className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col overflow-hidden px-0">
        {tab === "pr" && !importedPr ? (
          <PrExplorer
            repo={repo}
            onSelectRepo={handleRepoChange}
            onSelectPr={(num, repoOverride, commitSha) =>
              doImport(String(num), "pr", repoOverride || repo, commitSha)
            }
            loadingPrNumber={importing && importQuery ? Number(importQuery) : null}
          />
        ) : (
          <div className={cn("flex min-h-[calc(100vh-145px)] flex-1", effectiveView === "split" ? "flex-row" : "flex-col")}>
            {showEdit && (
              <div
                className={cn(
                  "p-4 sm:p-6 overflow-y-auto bg-card",
                  effectiveView === "split" ? "w-1/2 border-r border-border" : "w-full"
                )}
              >
                {importedPr && (
                  <PrBanner
                    pr={importedPr}
                    commits={prCommits}
                    switchingCommit={switchingCommit}
                    onSelectCommit={handleSelectCommit}
                    onBackToPrList={() => {
                      setImportedPr(null);
                      setPrCommits([]);
                      setImportQuery("");
                      clearValidation();
                      window.history.pushState(null, "", "/review");
                    }}
                  />
                )}
                <Editor
                  data={data}
                  repo={repo}
                  onChange={handleField}
                  issuesByField={issuesByField}
                  highlightTarget={highlightTarget}
                />
              </div>
            )}
            {showOutput && (
              <div className={cn("bg-card", effectiveView === "split" ? "w-1/2" : "w-full")}>
                <OutputPane markdown={markdown} repo={repo} filesChanged={importedPr?.filesChanged} />
              </div>
            )}
          </div>
        )}
      </main>

      {/* Beautiful, Designed, NON-STICKY Footer */}
      <footer className="border-t border-border bg-bg/70 transition-colors">
        <div className="mx-auto w-full max-w-[1600px] px-4 py-8 sm:px-6">
          {/* Top Grid */}
          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 md:grid-cols-4 pb-8 border-b border-border/60">
            {/* Brand Column */}
            <div className="space-y-3 md:col-span-1">
              <div
                onClick={(e) => navigateTo({ page: "landing" }, e)}
                className="flex items-center gap-2 cursor-pointer"
              >
                <Logo />
                <div className="flex items-baseline gap-1 select-none">
                  <span className="text-[16px] font-black tracking-[-0.04em] text-fg">EIP</span>
                  <span className="text-[16px] font-light tracking-[-0.02em] text-zinc-500 dark:text-zinc-400">Review</span>
                </div>
              </div>
              <p className="text-xs text-muted leading-relaxed">
                A browser-based IDE for authoring, linting, and reviewing Ethereum Improvement Proposals, ERC standards, and RIPs.
              </p>
              <div className="pt-1">
                <a
                  href="https://eipsinsight.com"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-fg transition-colors group"
                >
                  <span>Built with</span>
                  <Heart className="h-3 w-3 text-rose-500 fill-rose-500 group-hover:scale-110 transition-transform" />
                  <span>by</span>
                  <span className="font-semibold text-fg underline decoration-indigo-400 underline-offset-2">
                    EIPsInsight
                  </span>
                </a>
              </div>
            </div>

            {/* Specifications Links */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-3">Specifications</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <a href="https://eips.ethereum.org/EIPS/eip-1" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    EIP-1 Specification <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
                <li>
                  <a href="https://github.com/ethereum/EIPs/blob/master/CONTRIBUTING.md" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    EIP Contributing Guide <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
                <li>
                  <a href="https://github.com/ethereum/EIPs" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    EIPs Repository <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
                <li>
                  <a href="https://github.com/ethereum/ERCs" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    ERCs Repository <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
                <li>
                  <a href="https://github.com/ethereum/RIPs" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    RIPs Repository <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
              </ul>
            </div>

            {/* Community Links */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-3">Community & Governance</p>
              <ul className="space-y-2 text-xs">
                <li>
                  <a href="https://ethereum-magicians.org" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    Ethereum Magicians <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
                <li>
                  <a href="https://ethresear.ch" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    ethresear.ch <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
                <li>
                  <a href="https://eipsinsight.com" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    EIPsInsight Analytics <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
                <li>
                  <a href="https://ethereum.org" target="_blank" rel="noreferrer" className="text-muted hover:text-fg transition-colors inline-flex items-center gap-1">
                    Ethereum.org <ExternalLink className="h-2.5 w-2.5 opacity-40" />
                  </a>
                </li>
              </ul>
            </div>

            {/* Tooling & Standards */}
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted mb-3">CI Checks Coverage</p>
              <ul className="space-y-2 text-xs">
                <li className="flex items-center gap-1.5 text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>EIP Walidator (eipw)</span>
                </li>
                <li className="flex items-center gap-1.5 text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>Markdown Linter</span>
                </li>
                <li className="flex items-center gap-1.5 text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>Link Check (URLs)</span>
                </li>
                <li className="flex items-center gap-1.5 text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>CodeSpell Linter</span>
                </li>
                <li className="flex items-center gap-1.5 text-muted">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
                  <span>HTMLProofer Build</span>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom Bar */}
          <div className="pt-4 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
            <div className="flex items-center gap-2 text-[11px]">
              <span>© 2026 EIP Review</span>
              <span className="text-muted/40">·</span>
              <span className="text-indigo-600 dark:text-indigo-400 font-medium">Open Source</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px]">
              <button
                onClick={(e) => navigateTo({ page: "editor", tab: "new" }, e)}
                className="text-muted hover:text-fg transition-colors cursor-pointer"
              >
                Launch Workspace
              </button>
              <span className="text-muted/40">·</span>
              <button
                onClick={(e) => navigateTo({ page: "featured" }, e)}
                className="text-muted hover:text-fg transition-colors cursor-pointer"
              >
                Featured
              </button>
              <span className="text-muted/40">·</span>
              <a
                href="https://github.com/ethereum/EIPs/blob/master/CONTRIBUTING.md"
                target="_blank"
                rel="noreferrer"
                className="hover:text-fg transition-colors"
              >
                CONTRIBUTING.md
              </a>
              <span className="text-muted/40">·</span>
              <a
                href="https://github.com/AvarchLLC/eipreview"
                target="_blank"
                rel="noreferrer"
                className="hover:text-fg transition-colors"
              >
                GitHub Repository
              </a>
              <span className="text-muted/40">·</span>
              <a
                href="https://eips.ethereum.org/EIPS/eip-1"
                target="_blank"
                rel="noreferrer"
                className="hover:text-fg transition-colors"
              >
                EIP-1 Spec
              </a>
            </div>
          </div>
        </div>
      </footer>

      {/* Dialog Modals */}
      {showValidation && (
        <ValidationDialog
          messages={messages}
          repo={repo}
          context={tab === "pr" && importedPr ? `PR #${importedPr.prNumber}` : ""}
          prNumber={tab === "pr" && importedPr ? importedPr.prNumber : undefined}
          filename={tab === "pr" && importedPr ? importedPr.filename : undefined}
          eipNumber={data.eip}
          onJump={handleJump}
          onAutoFix={handleAutoFix}
          onClose={() => setShowValidation(false)}
          onOpenGuide={() => {
            setShowValidation(false);
            setShowGuide(true);
          }}
        />
      )}
      {showGuide && <GuideDialog onClose={() => setShowGuide(false)} />}

      {showCreatePr && (
        <CreatePrModal
          isOpen={showCreatePr}
          onClose={() => setShowCreatePr(false)}
          markdown={markdown}
          repo={repo}
          eipNumber={data.eip}
          tab={tab}
          importedPr={importedPr}
          validationMessages={messages}
        />
      )}

      {showShareModal && (
        <ShareDraftModal
          repo={repo}
          data={data}
          markdown={markdown}
          lastEdited={lastEdited}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {showResetModal && (
        <ResetDraftModal
          repo={repo}
          onConfirm={handleConfirmReset}
          onClose={() => setShowResetModal(false)}
        />
      )}

      {/* Toast Notification Banner (Auto-save / Shared Draft / Recovery) */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 rounded-xl border border-zinc-700/60 dark:border-zinc-700 bg-zinc-900/95 dark:bg-zinc-900/95 text-white px-4 py-2.5 shadow-2xl backdrop-blur-md animate-in fade-in slide-in-from-bottom-2 duration-200 max-w-[90vw]">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
          <span className="text-xs font-medium">{toastMessage.text}</span>
          {toastMessage.actionLabel && toastMessage.onAction && (
            <button
              onClick={() => {
                toastMessage.onAction?.();
                setToastMessage(null);
              }}
              className="rounded-lg bg-zinc-800 hover:bg-zinc-700 text-indigo-400 hover:text-indigo-300 text-xs font-semibold px-2.5 py-1 border border-zinc-700 transition-colors cursor-pointer shrink-0"
            >
              {toastMessage.actionLabel}
            </button>
          )}
          <button
            onClick={() => setToastMessage(null)}
            className="rounded-md p-1 text-zinc-400 hover:text-white transition-colors cursor-pointer ml-1"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Clean Ethereum Diamond Emblem Logo (matching the favicon design) */
function Logo() {
  return (
    <div className="flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-300">
      <svg viewBox="0 0 32 32" className="h-8 w-8 sm:h-9 sm:w-9 drop-shadow-xs" fill="none" aria-hidden>
        {/* Top facet */}
        <path
          d="M16 2L6 18.5L16 23.5L26 18.5L16 2Z"
          className="fill-zinc-900 dark:fill-zinc-100 transition-colors"
        />
        {/* Bottom facet */}
        <path
          d="M6 18.5L16 30L26 18.5L16 23.5L6 18.5Z"
          className="fill-zinc-500 dark:fill-zinc-400 transition-colors"
        />
      </svg>
    </div>
  );
}

function PrBanner({
  pr,
  commits,
  switchingCommit,
  onSelectCommit,
  onBackToPrList,
}: {
  pr: ImportedPr;
  commits: PrCommit[];
  switchingCommit?: boolean;
  onSelectCommit?: (sha: string) => void;
  onBackToPrList?: () => void;
}) {
  const tone =
    pr.prState === "merged"
      ? "text-indigo-700 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40"
      : pr.prState === "closed"
      ? "text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40"
      : pr.prState === "draft"
      ? "text-muted border-border bg-card"
      : "text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40";

  const activeSha = pr.commitSha || pr.headSha;
  const isHistorical = Boolean(activeSha && pr.headSha && activeSha !== pr.headSha);

  return (
    <div className="mb-4 rounded-xl border border-border bg-card p-3.5 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <GitPullRequest className="h-4 w-4 text-violet-500" />
          <a
            href={pr.prUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-fg hover:underline"
          >
            PR #{pr.prNumber}
            <ExternalLink className="h-3 w-3 opacity-50" />
          </a>
          <span className={cn("rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide", tone)}>
            {pr.prState}
          </span>
          <span className="font-mono text-[11px] text-muted">{pr.filename}</span>
          {isHistorical && (
            <span className="rounded-md border border-amber-300 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
              Historical Commit
            </span>
          )}
        </div>

        {onBackToPrList && (
          <button
            onClick={onBackToPrList}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-zinc-50 dark:bg-zinc-800/60 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-medium text-fg px-2.5 py-1 transition-colors shadow-2xs cursor-pointer"
          >
            <ArrowLeft className="h-3 w-3" />
            <span>Back to All PRs</span>
          </button>
        )}
      </div>

      {pr.prTitle && <p className="mt-1.5 text-xs text-body font-medium">{pr.prTitle}</p>}

      {commits.length > 0 && onSelectCommit && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted">
            {switchingCommit ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-500" />
            ) : (
              <GitCommitHorizontal className="h-3.5 w-3.5 text-violet-500" />
            )}
            <span>Commit:</span>
          </span>
          <select
            value={activeSha || ""}
            disabled={switchingCommit}
            onChange={(e) => onSelectCommit(e.target.value)}
            aria-label="Select PR commit"
            className="max-w-full sm:max-w-md rounded-lg border border-border bg-bg px-2.5 py-1 text-[11px] font-mono text-fg outline-none focus:border-violet-500/60 cursor-pointer disabled:opacity-50"
          >
            {commits.map((c) => {
              const isHead = c.sha === pr.headSha;
              const shortMsg = c.message.length > 52 ? `${c.message.slice(0, 52)}…` : c.message;
              return (
                <option key={c.sha} value={c.sha}>
                  {c.sha.slice(0, 7)} — {shortMsg}{isHead ? " (latest)" : ""}
                </option>
              );
            })}
          </select>
        </div>
      )}

      {pr.proposalFiles && pr.proposalFiles.length > 1 && (
        <p className="mt-1.5 text-[11px] text-muted">
          Reviewing {pr.filename.split("/").pop()} ({pr.proposalFiles.length} files in PR).
        </p>
      )}
    </div>
  );
}
