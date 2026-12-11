import type { RepoKind, TabMode } from "./types";

export interface ParsedRoute {
  page: "landing" | "featured" | "editor";
  tab: TabMode;
  repo: RepoKind;
  query?: string;
  commit?: string;
}

/**
 * Parses the current window URL (pathname, search parameters, or hash)
 * into a typed route state.
 */
export function parseCurrentRoute(): ParsedRoute {
  if (typeof window === "undefined") {
    return { page: "landing", tab: "new", repo: "eip" };
  }

  // Normalize path; handle hash fallback (#/review/12660 or #/eip/1559)
  let path = window.location.pathname.toLowerCase().replace(/\/+$/, "") || "/";
  if (path === "/" && window.location.hash.startsWith("#/")) {
    path = window.location.hash.slice(1).toLowerCase().replace(/\/+$/, "") || "/";
  }

  const searchParams = new URLSearchParams(window.location.search);
  const repoParam = (searchParams.get("repo")?.toLowerCase() || "") as RepoKind;
  const initialRepo: RepoKind = repoParam === "erc" || repoParam === "rip" ? repoParam : "eip";
  const commitParam = searchParams.get("commit")?.trim() || undefined;

  // 1. Landing / About Page
  if (path === "/" || path === "" || path === "/about") {
    return { page: "landing", tab: "new", repo: initialRepo };
  }

  // 1b. Featured Page (/featured)
  if (path === "/featured") {
    return { page: "featured", tab: "new", repo: initialRepo };
  }

  // 2. New Proposal (/new, /new/eip, /new/erc, /new/rip)
  if (path === "/new" || path.startsWith("/new/")) {
    const subRepo = path.split("/")[2] as RepoKind;
    const r: RepoKind = subRepo === "erc" || subRepo === "rip" ? subRepo : initialRepo;
    return { page: "editor", tab: "new", repo: r };
  }

  // 3. Review Pull Request (/review, /review/:id, /pr, /pr/:id)
  if (
    path === "/review" ||
    path.startsWith("/review/") ||
    path === "/pr" ||
    path.startsWith("/pr/")
  ) {
    const parts = path.split("/").filter(Boolean);
    const id = parts[1] && /^\d+$/.test(parts[1]) ? parts[1] : undefined;
    return { page: "editor", tab: "pr", repo: initialRepo, query: id, commit: commitParam };
  }

  // 4. Direct EIP import (/eip/:id)
  if (path.startsWith("/eip/")) {
    const id = path.split("/")[2]?.replace(/[^0-9]/g, "");
    return { page: "editor", tab: "import", repo: "eip", query: id || undefined };
  }

  // 5. Direct ERC import (/erc/:id)
  if (path.startsWith("/erc/")) {
    const id = path.split("/")[2]?.replace(/[^0-9]/g, "");
    return { page: "editor", tab: "import", repo: "erc", query: id || undefined };
  }

  // 6. Direct RIP import (/rip/:id)
  if (path.startsWith("/rip/")) {
    const id = path.split("/")[2]?.replace(/[^0-9]/g, "");
    return { page: "editor", tab: "import", repo: "rip", query: id || undefined };
  }

  // 7. General Import (/import, /import/:id)
  if (path === "/import" || path.startsWith("/import/")) {
    const parts = path.split("/").filter(Boolean);
    const id = parts[1] && /^\d+$/.test(parts[1]) ? parts[1] : undefined;
    return { page: "editor", tab: "import", repo: initialRepo, query: id };
  }

  // Default fallback to landing
  return { page: "landing", tab: "new", repo: "eip" };
}

/**
 * Builds the canonical pathname for a given application state.
 */
export function buildRouteUrl(state: {
  page: "landing" | "featured" | "editor";
  tab: TabMode;
  repo: RepoKind;
  query?: string;
  commit?: string;
}): string {
  if (state.page === "landing") return "/";
  if (state.page === "featured") return "/featured";

  if (state.tab === "new") {
    return state.repo !== "eip" ? `/new?repo=${state.repo}` : "/new";
  }

  if (state.tab === "pr") {
    if (state.query && /^\d+$/.test(state.query.trim())) {
      const base = `/review/${state.query.trim()}`;
      return state.commit ? `${base}?commit=${encodeURIComponent(state.commit)}` : base;
    }
    return "/review";
  }

  if (state.tab === "import") {
    if (state.query && /^\d+$/.test(state.query.trim())) {
      return `/${state.repo}/${state.query.trim()}`;
    }
    return "/import";
  }

  return "/new";
}

export interface ParsedPrInput {
  prNumber?: string;
  repo?: RepoKind;
  commitSha?: string;
}

/**
 * Parses a raw PR search input: plain number (`12770`, `#12770`),
 * GitHub PR/commit URL (`github.com/ethereum/ERCs/pull/1962/commits/<sha>`),
 * or an eipreview.com URL (`/review/1962?commit=<sha>`).
 */
export function parsePrInput(raw: string): ParsedPrInput {
  const trimmed = raw.trim();
  if (!trimmed) return {};

  // 1. GitHub PR URL (with optional /commits/<sha> or /changes/<sha>)
  const ghMatch = trimmed.match(
    /github\.com\/ethereum\/(eips|ercs|rips)\/pull\/(\d+)(?:\/(?:commits|changes)\/([0-9a-f]{7,40}))?/i
  );
  if (ghMatch) {
    const r = ghMatch[1].toLowerCase();
    const repo: RepoKind = r === "ercs" ? "erc" : r === "rips" ? "rip" : "eip";
    return {
      repo,
      prNumber: ghMatch[2],
      commitSha: ghMatch[3] || undefined,
    };
  }

  // 2. eipreview.com / relative review URL
  const reviewMatch = trimmed.match(/(?:\/review|\/pr)\/(\d+)(?:[/?#].*)?$/i);
  if (reviewMatch) {
    let repo: RepoKind | undefined;
    let commitSha: string | undefined;
    const qIdx = trimmed.indexOf("?");
    if (qIdx !== -1) {
      const sp = new URLSearchParams(trimmed.slice(qIdx));
      const rp = sp.get("repo")?.toLowerCase();
      if (rp === "eip" || rp === "erc" || rp === "rip") repo = rp;
      const cm = sp.get("commit")?.trim();
      if (cm && /^[0-9a-f]{7,40}$/i.test(cm)) commitSha = cm;
    }
    return {
      repo,
      prNumber: reviewMatch[1],
      commitSha,
    };
  }

  // 3. Plain number (e.g. "12770" or "#12770")
  const numMatch = trimmed.match(/^#?(\d+)$/);
  if (numMatch) {
    return { prNumber: numMatch[1] };
  }

  return {};
}
