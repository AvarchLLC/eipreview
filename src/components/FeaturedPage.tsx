import { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Github,
  Globe,
  Moon,
  Sparkles,
  Sun,
} from "lucide-react";
import featuredData from "../data/featured.json";
import type { RepoKind, TabMode } from "../lib/types";
import { cn } from "../lib/cn";

export interface FeaturedEntry {
  id: string;
  name: string;
  url: string;
  category: string;
  description: string;
  logo?: string;
  featured?: boolean;
  addedAt?: string;
}

interface Props {
  onNavigate: (
    destination: { page?: "landing" | "featured" | "editor"; tab?: TabMode; repo?: RepoKind; query?: string },
    event?: React.MouseEvent
  ) => void;
  theme: "light" | "dark";
  onToggleTheme: (event?: React.MouseEvent) => void;
}

function FeaturedLogo() {
  return (
    <div className="flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform duration-300">
      <svg viewBox="0 0 32 32" className="h-8 w-8 sm:h-9 sm:w-9 drop-shadow-xs" fill="none" aria-hidden>
        <path
          d="M16 2L6 18.5L16 23.5L26 18.5L16 2Z"
          className="fill-zinc-900 dark:fill-zinc-100 transition-colors"
        />
        <path
          d="M6 18.5L16 30L26 18.5L16 23.5L6 18.5Z"
          className="fill-zinc-500 dark:fill-zinc-400 transition-colors"
        />
      </svg>
    </div>
  );
}

export function FeaturedPage({ onNavigate, theme, onToggleTheme }: Props) {
  const entries = useMemo(() => {
    const raw = (featuredData.entries ?? []) as FeaturedEntry[];
    return [...raw].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  }, []);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of entries) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([name, count]) => ({ name, count }));
  }, [entries]);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const filtered = useMemo(() => {
    if (selectedCategory === "all") return entries;
    return entries.filter((e) => e.category === selectedCategory);
  }, [entries, selectedCategory]);

  return (
    <div className="min-h-screen flex flex-col bg-bg text-body selection:bg-zinc-200 selection:text-zinc-900 dark:selection:bg-zinc-800 dark:selection:text-zinc-100">
      {/* Top Navbar (exact match to AboutPage) */}
      <header className="sticky top-0 z-30 border-b border-border bg-bg/95 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-[1400px] items-center justify-between px-4 py-3 sm:px-6">
          <div
            onClick={(e) => onNavigate({ page: "landing" }, e)}
            className="flex items-center gap-2.5 cursor-pointer group"
            title="EIP Review"
          >
            <FeaturedLogo />
            <div className="flex items-baseline gap-1 select-none">
              <span className="text-[18px] font-black tracking-[-0.04em] text-fg">EIP</span>
              <span className="text-[18px] font-light tracking-[-0.02em] text-zinc-500 dark:text-zinc-400">
                Review
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <nav className="hidden md:flex items-center gap-1 text-xs font-medium text-muted mr-2">
              <button
                onClick={(e) => onNavigate({ page: "editor", tab: "new" }, e)}
                className="px-2.5 py-1.5 rounded-md hover:text-fg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Authoring (/new)
              </button>
              <button
                onClick={(e) => onNavigate({ page: "editor", tab: "pr" }, e)}
                className="px-2.5 py-1.5 rounded-md hover:text-fg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Review PR (/review)
              </button>
              <button
                onClick={(e) => onNavigate({ page: "editor", tab: "import" }, e)}
                className="px-2.5 py-1.5 rounded-md hover:text-fg hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Import (/import)
              </button>
              <span className="px-2.5 py-1.5 rounded-md text-fg bg-zinc-100 dark:bg-zinc-800 font-semibold">
                Featured
              </span>
            </nav>

            <a
              href="https://github.com/AvarchLLC/eipreview"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-fg shadow-2xs hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
            >
              <Github className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">GitHub</span>
            </a>

            <button
              onClick={(e) => onToggleTheme(e)}
              title="Toggle theme"
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-border bg-card text-muted hover:text-fg hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors shadow-2xs cursor-pointer"
            >
              {theme === "dark" ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              onClick={(e) => onNavigate({ page: "editor", tab: "new" }, e)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-900 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 border border-zinc-800 dark:border-zinc-200 px-3.5 py-1.5 text-xs font-semibold shadow-xs transition-all active:scale-[0.97] cursor-pointer"
            >
              <span>Open Workspace</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-[1200px] px-4 py-12 sm:px-6 sm:py-16 space-y-10">
        {/* Hero */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-border pb-8">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted shadow-2xs">
              <Sparkles className="h-3 w-3 text-fg" />
              <span>Ecosystem &amp; Mentions</span>
            </div>

            <h1 className="text-3xl sm:text-4xl font-black tracking-[-0.03em] text-fg leading-[1.15]">
              Where EIP Review is featured
            </h1>

            <p className="text-sm sm:text-base text-muted leading-relaxed">
              Platforms, ecosystem directories, publications, and Ethereum community tools where{" "}
              <strong className="text-fg font-semibold">EIP Review</strong> is featured or integrated.
            </p>
          </div>

          <button
            onClick={(e) => onNavigate({ page: "editor", tab: "new" }, e)}
            className="inline-flex shrink-0 items-center gap-2 self-start md:self-auto rounded-xl bg-zinc-950 hover:bg-zinc-900 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 border border-zinc-800 dark:border-zinc-200 px-4 py-2.5 text-xs font-semibold shadow-xs transition-all cursor-pointer"
          >
            <span>Open Workspace</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </section>

        {/* Category Filter Pills (shown when >1 category exists) */}
        {categories.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setSelectedCategory("all")}
              className={cn(
                "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                selectedCategory === "all"
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950 font-semibold"
                  : "border-border bg-card text-muted hover:text-fg"
              )}
            >
              All ({entries.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.name}
                onClick={() => setSelectedCategory(cat.name)}
                className={cn(
                  "rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer",
                  selectedCategory === cat.name
                    ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-950 font-semibold"
                    : "border-border bg-card text-muted hover:text-fg"
                )}
              >
                {cat.name} ({cat.count})
              </button>
            ))}
          </div>
        )}

        {/* Clean Solid Bento Grid */}
        <section>
          {filtered.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-12 text-center text-sm text-muted">
              No featured entries in this category yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-6">
              {filtered.map((entry, idx) => {
                const isSpotlight = Boolean(entry.featured) && idx === 0;
                const isWide = !isSpotlight && Boolean(entry.featured);

                return (
                  <a
                    key={entry.id}
                    href={entry.url}
                    target="_blank"
                    rel="noreferrer"
                    className={cn(
                      "group flex flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card shadow-xs transition-all duration-200 hover:border-zinc-400 dark:hover:border-zinc-600 hover:shadow-md",
                      isSpotlight
                        ? "sm:col-span-6 lg:col-span-4"
                        : isWide
                        ? "sm:col-span-6 md:col-span-3"
                        : "sm:col-span-3 lg:col-span-2"
                    )}
                  >
                    {isSpotlight ? (
                      <div className="flex h-full flex-col justify-between gap-6 p-5 sm:p-6 md:flex-row md:items-center">
                        {/* Solid crisp logo tile */}
                        <div className="flex h-32 w-full shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white px-6 py-4 md:h-36 md:w-60">
                          {entry.logo ? (
                            <img
                              src={entry.logo}
                              alt={entry.name}
                              loading="lazy"
                              className="max-h-12 w-auto max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <div className="flex items-center gap-2 text-zinc-900">
                              <Globe className="h-5 w-5 text-zinc-700" />
                              <span className="text-lg font-bold tracking-tight">{entry.name}</span>
                            </div>
                          )}
                        </div>

                        {/* Clean editorial copy */}
                        <div className="flex flex-1 flex-col justify-between gap-2.5">
                          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
                            <span>{entry.category}</span>
                          </div>

                          <div>
                            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-fg">
                              {entry.name}
                            </h2>
                            <p className="mt-1 text-xs sm:text-sm text-muted leading-relaxed">
                              {entry.description}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 text-xs font-semibold text-fg pt-1">
                            <span>Visit {entry.name}</span>
                            <ArrowUpRight className="h-3.5 w-3.5 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        {/* Compact Bento Tile */}
                        <div className="p-4 pb-0">
                          <div className="flex h-28 items-center justify-center rounded-xl border border-zinc-200 bg-white px-5 py-4">
                            {entry.logo ? (
                              <img
                                src={entry.logo}
                                alt={entry.name}
                                loading="lazy"
                                className="max-h-11 w-auto max-w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                              />
                            ) : (
                              <div className="flex items-center gap-2 text-zinc-900">
                                <Globe className="h-5 w-5 text-zinc-700" />
                                <span className="text-base font-bold tracking-tight">{entry.name}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-end justify-between gap-3 p-4 pt-3">
                          <div className="min-w-0 space-y-0.5">
                            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-muted">
                              {entry.category}
                            </p>
                            <p className="truncate text-sm font-bold text-fg">
                              {entry.name}
                            </p>
                            <p className="line-clamp-1 text-xs text-muted">
                              {entry.description}
                            </p>
                          </div>
                          <ArrowUpRight className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-fg" />
                        </div>
                      </>
                    )}
                  </a>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-bg/80 py-6 px-4 sm:px-6">
        <div className="mx-auto flex w-full max-w-[1400px] flex-wrap items-center justify-between gap-4 text-xs text-muted">
          <div className="flex items-center gap-2">
            <FeaturedLogo />
            <span className="font-semibold text-fg">EIP Review</span>
            <span>·</span>
            <span className="text-indigo-600 dark:text-indigo-400 font-medium">Open Source</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            <button
              onClick={(e) => onNavigate({ page: "editor", tab: "new" }, e)}
              className="text-muted hover:text-fg transition-colors cursor-pointer"
            >
              Launch Workspace
            </button>
            <span className="text-muted/40">·</span>
            <a
              href="https://github.com/AvarchLLC/eipreview"
              target="_blank"
              rel="noreferrer"
              className="text-muted hover:text-fg transition-colors"
            >
              GitHub Repository
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
