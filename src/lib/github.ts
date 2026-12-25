import type { ImportedPr, PrCommit, PrFileDiff, RepoKind } from "./types";

// All requests go straight to GitHub from the browser. raw.githubusercontent.com
// and api.github.com both send permissive CORS headers, so no backend is needed.
// Unauthenticated api.github.com is rate-limited (60/hr per IP); raw has no limit.

const REPO_NAME: Record<RepoKind, string> = {
  eip: "ethereum/EIPs",
  erc: "ethereum/ERCs",
  rip: "ethereum/RIPs",
};

const RAW_PATH: Record<RepoKind, (n: string) => string> = {
  eip: (n) => `EIPS/eip-${n}.md`,
  erc: (n) => `ERCS/erc-${n}.md`,
  rip: (n) => `RIPS/rip-${n}.md`,
};

const PROPOSAL_FILE_RE = /^(EIPS\/eip-|ERCS\/erc-|RIPS\/rip-)[a-zA-Z0-9_-]+\.md$/i;

/** Fetch a published proposal's Markdown by number. Tries ERC fallback for EIP. */
export async function fetchProposal(
  repo: RepoKind,
  num: string
): Promise<{ repo: RepoKind; markdown: string; filename: string }> {
  const order: RepoKind[] = repo === "eip" ? ["eip", "erc"] : [repo];
  for (const r of order) {
    const path = RAW_PATH[r](num);
    const res = await fetch(`https://raw.githubusercontent.com/${REPO_NAME[r]}/master/${path}`);
    if (res.ok) {
      return { repo: r, markdown: await res.text(), filename: path };
    }
  }
  throw new Error(`Could not find ${repo.toUpperCase()}-${num}`);
}

interface PrFile {
  filename: string;
  additions?: number;
  deletions?: number;
  patch?: string;
}

/** Parse a unified git diff string into per-file diffs with +/- line counts. */
function parseUnifiedDiff(diffText: string): PrFileDiff[] {
  const chunks = diffText.split(/^diff --git /m).filter((c) => c.trim());
  const result: PrFileDiff[] = [];

  for (const chunk of chunks) {
    const plusMatch = chunk.match(/^\+\+\+ b\/(.+)$/m);
    const headerMatch = chunk.match(/^a\/.+? b\/(.+)$/m);
    const filename = (plusMatch?.[1] ?? headerMatch?.[1] ?? "").trim();
    if (!filename || filename === "/dev/null") continue;

    const hunkIdx = chunk.indexOf("@@");
    const patch = hunkIdx !== -1 ? chunk.slice(hunkIdx).trimEnd() : "";
    let additions = 0;
    let deletions = 0;
    if (patch) {
      for (const line of patch.split("\n")) {
        if (line.startsWith("+") && !line.startsWith("+++")) additions++;
        else if (line.startsWith("-") && !line.startsWith("---")) deletions++;
      }
    }
    result.push({ filename, additions, deletions, patch });
  }
  return result;
}

interface RawPrMeta {
  title: string;
  author: string;
  url: string;
  state: "open" | "closed" | "merged" | "draft";
  headSha: string;
  headRef?: string;
}

/** Import a pull request's proposal file, fully client-side with resilient fallback. */
export async function importPr(
  repo: RepoKind,
  pr: string,
  commitSha?: string
): Promise<ImportedPr & { markdown: string }> {
  const target = REPO_NAME[repo];
  const headers: HeadersInit = { Accept: "application/vnd.github+json" };

  const isLocal =
    typeof window !== "undefined" &&
    (window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1" ||
      window.location.hostname === "0.0.0.0");

  let meta: RawPrMeta | null = null;

  // 1. Stage 1: Try EIPsInsight ORPC github.getPRDetail (Uses authenticated GITHUB_TOKEN on backend, zero IP rate limit)
  try {
    const eipsInsightUrl = isLocal
      ? "/rpc/github/getPRDetail"
      : "https://eipsinsight.com/rpc/github/getPRDetail";

    const orpcRes = await fetch(eipsInsightUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        json: {
          repo: target,
          number: Number(pr),
        },
      }),
    });

    if (orpcRes.ok) {
      const data = await orpcRes.json();
      const p = data?.json;
      if (p && p.head?.sha) {
        meta = {
          title: p.title || `PR #${pr}`,
          author: p.author?.login || "unknown",
          url: p.externalUrl || `https://github.com/${target}/pull/${pr}`,
          state: p.mergedAt ? "merged" : p.state === "closed" ? "closed" : p.draft ? "draft" : "open",
          headSha: p.head.sha,
          headRef: p.head.ref,
        };
      }
    }
  } catch (err) {
    console.info("EIPsInsight PR detail lookup skipped, falling back to direct GitHub API:", err);
  }

  // 2. Stage 2: Fallback to GitHub REST API if EIPsInsight didn't return PR metadata
  if (!meta) {
    const prRes = await fetch(`https://api.github.com/repos/${target}/pulls/${pr}`, { headers });
    if (prRes.status === 404) throw new Error(`PR #${pr} not found in ${target}`);
    if (prRes.status === 403) {
      throw new Error("GitHub rate limit reached, try again in a few minutes");
    }
    if (!prRes.ok) throw new Error(`Could not load PR #${pr}`);
    const prData = await prRes.json();
    if (!prData.head?.sha) throw new Error(`Could not determine commit hash for PR #${pr}`);

    meta = {
      title: prData.title || `PR #${pr}`,
      author: prData.user?.login || "unknown",
      url: prData.html_url || `https://github.com/${target}/pull/${pr}`,
      state: prData.merged_at
        ? "merged"
        : prData.state === "closed"
        ? "closed"
        : prData.draft
        ? "draft"
        : "open",
      headSha: prData.head.sha,
      headRef: prData.head.ref,
    };
  }

  // 3. Stage 3: Determine which proposal files are changed in this PR
  const proposalFiles: string[] = [];
  let filesChanged: PrFileDiff[] = [];

  // Strategy A: Fetch PR diff (No API rate limits)
  const diffUrl = isLocal
    ? `/gh-diff/raw/${target}/pull/${pr}.diff`
    : `https://patch-diff.githubusercontent.com/raw/${target}/pull/${pr}.diff`;

  try {
    const diffRes = await fetch(diffUrl);
    if (diffRes.ok) {
      const diffText = await diffRes.text();
      filesChanged = parseUnifiedDiff(diffText);
      for (const f of filesChanged) {
        if (PROPOSAL_FILE_RE.test(f.filename) || (f.filename.endsWith(".md") && !f.filename.includes(".github"))) {
          if (!proposalFiles.includes(f.filename)) proposalFiles.push(f.filename);
        }
      }
    }
  } catch (err) {
    console.info("PR diff inspection skipped:", err);
  }

  // Strategy A2: Try EIPsInsight authenticated import-pr endpoint (CORS-enabled, zero IP rate limit)
  if (proposalFiles.length === 0) {
    try {
      const importUrl = `https://eipsinsight.com/api/eip-builder/import-pr?repo=${encodeURIComponent(repo)}&pr=${encodeURIComponent(pr)}`;
      const importRes = await fetch(importUrl);
      if (importRes.ok) {
        const importData = await importRes.json();
        if (
          importData?.filename &&
          (!importData?.repo || String(importData.repo).toLowerCase() === target.toLowerCase())
        ) {
          proposalFiles.push(String(importData.filename));
        }
      }
    } catch {
      // Continue to Strategy B
    }
  }

  // Strategy B: Try GitHub API /files endpoint if diff/import didn't find files
  if (proposalFiles.length === 0) {
    try {
      const filesRes = await fetch(`https://api.github.com/repos/${target}/pulls/${pr}/files?per_page=100`, { headers });
      if (filesRes.ok) {
        const files: PrFile[] = await filesRes.json();
        if (filesChanged.length === 0) {
          filesChanged = files.map((f) => ({
            filename: f.filename,
            additions: f.additions ?? 0,
            deletions: f.deletions ?? 0,
            patch: f.patch ?? "",
          }));
        }
        for (const f of files) {
          if (PROPOSAL_FILE_RE.test(f.filename) || f.filename.endsWith(".md")) {
            if (!proposalFiles.includes(f.filename)) proposalFiles.push(f.filename);
          }
        }
      }
    } catch {
      // Ignore API errors/rate limits and continue to Strategy C
    }
  }

  // Strategy C: Infer file from proposal title or branch ref
  if (proposalFiles.length === 0 && meta.title) {
    const titleMatch =
      meta.title.match(/(?:EIP|ERC|RIP)[ -]?([0-9]+)/i) ||
      (meta.headRef ? meta.headRef.match(/([0-9]{3,5})/) : null);

    if (titleMatch) {
      const inferredNum = titleMatch[1];
      const inferredPath = RAW_PATH[repo](inferredNum);
      proposalFiles.push(inferredPath);
    }
  }

  // Strategy D: Probe common placeholder filenames (0000 / 9999) for new proposals without a number in title
  if (proposalFiles.length === 0 && meta.headSha) {
    for (const placeholder of ["0000", "9999"]) {
      const placeholderPath = RAW_PATH[repo](placeholder);
      try {
        const probeRes = await fetch(`https://raw.githubusercontent.com/${target}/${commitSha?.trim() || meta.headSha}/${placeholderPath}`, { method: "HEAD" });
        if (probeRes.ok) {
          proposalFiles.push(placeholderPath);
          break;
        }
      } catch {
        // ignore
      }
    }
  }

  const primary = proposalFiles.find((f) => PROPOSAL_FILE_RE.test(f)) ?? proposalFiles[0];
  if (!primary || !meta.headSha) {
    throw new Error(`No EIP/ERC/RIP Markdown file found in PR #${pr}`);
  }

  const targetSha = commitSha?.trim() || meta.headSha;

  // 4. Stage 4: Fetch raw proposal markdown content (raw.githubusercontent.com is not rate limited)
  const rawRes = await fetch(`https://raw.githubusercontent.com/${target}/${targetSha}/${primary}`);
  if (!rawRes.ok) {
    throw new Error(`Could not fetch proposal content for ${primary} at commit ${targetSha.slice(0, 7)}`);
  }
  const markdown = await rawRes.text();

  return {
    repo: target,
    prNumber: Number(pr),
    prTitle: meta.title,
    prAuthor: meta.author,
    prUrl: meta.url,
    prState: meta.state,
    filename: primary,
    proposalFiles: proposalFiles.length > 1 ? proposalFiles : undefined,
    filesChanged: filesChanged.length > 0 ? filesChanged : undefined,
    headSha: meta.headSha,
    commitSha: targetSha,
    markdown,
  };
}

/** Fetch the list of commits for a PR (best-effort; returns [] if rate-limited). */
export async function fetchPrCommits(repo: RepoKind, pr: string | number): Promise<PrCommit[]> {
  const target = REPO_NAME[repo];
  try {
    const res = await fetch(`https://api.github.com/repos/${target}/pulls/${pr}/commits?per_page=100`, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .map((c: any) => ({
        sha: String(c.sha || ""),
        message: String(c.commit?.message || "").split("\n")[0].trim() || "(no message)",
        author: c.author?.login || c.commit?.author?.name || "unknown",
        date: c.commit?.author?.date || "",
      }))
      .filter((c) => Boolean(c.sha))
      .reverse(); // newest first
  } catch {
    return [];
  }
}

/** Fetch a proposal file at a specific commit SHA via raw.githubusercontent.com (no rate limit). */
export async function fetchPrFileAtCommit(
  repo: RepoKind,
  commitSha: string,
  filename: string
): Promise<string> {
  const target = REPO_NAME[repo];
  const res = await fetch(`https://raw.githubusercontent.com/${target}/${commitSha}/${filename}`);
  if (!res.ok) {
    throw new Error(`Could not load ${filename} at commit ${commitSha.slice(0, 7)}`);
  }
  return res.text();
}

/** Which repo a PR path belongs to, for picking the rule set. */
export function repoFromFilename(filename: string): RepoKind {
  if (/^ERCS\//i.test(filename)) return "erc";
  if (/^RIPS\//i.test(filename)) return "rip";
  return "eip";
}
