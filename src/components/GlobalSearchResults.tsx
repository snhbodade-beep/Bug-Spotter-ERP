import React, { useMemo, useState, useEffect } from "react";
import {
  ArrowRight,
  Bell,
  Clock,
  Coins,
  Download,
  FileSpreadsheet,
  Layers,
  Search,
  TrendingDown,
  Users,
  X,
  Compass
} from "lucide-react";
import { ExportModuleId } from "../types";
import {
  GlobalSearchCategory,
  GlobalSearchItem,
  GlobalSearchResultBundle
} from "../utils/globalSearch";

interface GlobalSearchResultsProps {
  results: GlobalSearchResultBundle;
  onClearSearch: () => void;
  onSelectQuerySuggestion: (q: string) => void;
  onNavigateToTab: (tabId: string) => void;
  canExportModule?: (mod: ExportModuleId) => boolean;
  onExportMatches?: (mod: ExportModuleId, ids: string[], title: string) => void;
}

const CATEGORY_ORDER: Array<{ id: GlobalSearchCategory; label: string; icon: React.ComponentType<any> }> = [
  { id: "modules", label: "ERP Modules", icon: Compass },
  { id: "students", label: "Students", icon: Users },
  { id: "payments", label: "Fee Payments", icon: Coins },
  { id: "installments", label: "Installments", icon: Clock },
  { id: "courses", label: "Courses & Syllabus", icon: Layers },
  { id: "batches", label: "Batches", icon: Layers },
  { id: "expenses", label: "Expenses", icon: TrendingDown },
  { id: "notifications", label: "Activity & Alerts", icon: Bell },
  { id: "users", label: "Users", icon: Users },
  { id: "audit_logs", label: "Audit Logs", icon: FileSpreadsheet }
];

function HighlightText({ text, query }: { text: string; query: string }) {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!text || tokens.length === 0) return <>{text}</>;

  const regex = new RegExp(`(${tokens.join("|")})`, "ig");
  const parts = text.split(regex);
  return (
    <>
      {parts.map((part, idx) =>
        tokens.some((t) => new RegExp(`^${t}$`, "i").test(part)) ? (
          <mark
            key={idx}
            className="bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] rounded-xs px-0.5 font-semibold"
          >
            {part}
          </mark>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

const QUICK_SEARCH_EXAMPLES = ["Abhishek", "MERN", "Pending", "Rent", "REC-2026", "Overdue"];

export default function GlobalSearchResults({
  results,
  onClearSearch,
  onSelectQuerySuggestion,
  onNavigateToTab,
  canExportModule,
  onExportMatches
}: GlobalSearchResultsProps) {
  const [activeCategory, setActiveCategory] = useState<GlobalSearchCategory | "all">("all");

  useEffect(() => {
    setActiveCategory("all");
  }, [results.query]);

  const populatedCategories = useMemo(
    () => CATEGORY_ORDER.filter((cat) => results.countsByCategory[cat.id] > 0),
    [results.countsByCategory]
  );

  const visibleItems = useMemo(() => {
    if (activeCategory === "all") return results.items;
    return results.items.filter((item) => item.category === activeCategory);
  }, [results.items, activeCategory]);

  const groupedSections = useMemo(() => {
    const cats =
      activeCategory === "all"
        ? populatedCategories
        : populatedCategories.filter((c) => c.id === activeCategory);

    return cats.map((cat) => {
      const catItems = visibleItems.filter((i) => i.category === cat.id);
      const exportable = catItems.find((i) => i.exportModule && i.rawId);
      const exportMod = exportable?.exportModule;
      const exportIds = catItems.map((i) => i.rawId).filter((v): v is string => Boolean(v));
      return {
        ...cat,
        items: catItems,
        exportMod,
        exportIds
      };
    });
  }, [activeCategory, populatedCategories, visibleItems]);

  return (
    <div id="global-search-results" className="space-y-5 max-w-6xl mx-auto">
      {/* Top Search Results Header */}
      <div className="erp-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
            <Search className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-erp-ink">
              Search results for &ldquo;{results.query}&rdquo;
            </h2>
            <p className="text-xs text-erp-muted tabular-nums mt-0.5">
              {results.totalCount} {results.totalCount === 1 ? "match" : "matches"} found across{" "}
              {populatedCategories.length} {populatedCategories.length === 1 ? "section" : "sections"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClearSearch}
          className="erp-btn-secondary px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <X className="w-3.5 h-3.5" />
          Clear search
        </button>
      </div>

      {/* Category Filter Tabs */}
      {populatedCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-[var(--erp-bg-subtle)] rounded-[12px] border border-erp-border">
          <button
            type="button"
            onClick={() => setActiveCategory("all")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              activeCategory === "all"
                ? "erp-sidebar-active"
                : "text-erp-muted hover:text-erp-ink"
            }`}
          >
            All ({results.totalCount})
          </button>
          {populatedCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                activeCategory === cat.id
                  ? "erp-sidebar-active"
                  : "text-erp-muted hover:text-erp-ink"
              }`}
            >
              {cat.label} ({results.countsByCategory[cat.id]})
            </button>
          ))}
        </div>
      )}

      {/* Results List Grouped by Category */}
      {groupedSections.length > 0 ? (
        <div className="space-y-5">
          {groupedSections.map((section) => {
            const Icon = section.icon;
            const showExport =
              section.exportMod &&
              section.exportIds.length > 0 &&
              canExportModule?.(section.exportMod) &&
              onExportMatches;

            return (
              <section key={section.id} className="erp-card overflow-hidden">
                <div className="px-5 py-3.5 bg-[var(--erp-bg-subtle)] border-b border-erp-border flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Icon className="w-4 h-4 text-erp-primary shrink-0" />
                    <h3 className="text-sm font-bold text-erp-ink">{section.label}</h3>
                    <span className="text-xs text-erp-muted tabular-nums">
                      · {section.items.length}
                    </span>
                  </div>

                  {showExport && (
                    <button
                      type="button"
                      onClick={() =>
                        onExportMatches!(
                          section.exportMod!,
                          section.exportIds,
                          `Export Matching ${section.label}`
                        )
                      }
                      className="erp-btn px-3 py-1.5 text-xs font-semibold border border-[var(--erp-primary-soft-border)] bg-[var(--erp-primary-soft)] text-erp-primary hover:opacity-85 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export matches
                    </button>
                  )}
                </div>

                <div className="divide-y divide-[var(--erp-border)]">
                  {section.items.map((item: GlobalSearchItem) => (
                    <div
                      key={item.id}
                      className="px-5 py-3.5 hover:bg-[var(--erp-bg-subtle)] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-erp-ink">
                            <HighlightText text={item.title} query={results.query} />
                          </span>
                          {item.statusText && (
                            <span
                              className={`text-xs font-semibold ${
                                item.statusText === "Overdue" || item.statusText === "Disabled"
                                  ? "text-[var(--erp-danger-ink)]"
                                  : item.statusText === "Paid" || item.statusText === "Active"
                                  ? "text-[var(--erp-success-ink)]"
                                  : "text-[var(--erp-warning-ink)]"
                              }`}
                            >
                              · {item.statusText}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-erp-muted truncate">
                          <HighlightText text={item.subtitle} query={results.query} />
                        </p>
                        <p className="text-[11px] text-erp-muted opacity-80 font-mono truncate">
                          <HighlightText text={item.meta} query={results.query} />
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0 self-end sm:self-center">
                        {item.amountText && (
                          <span className="text-xs font-mono font-bold text-erp-ink tabular-nums">
                            {item.amountText}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigateToTab(item.targetTab)}
                          className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold hover:border-[var(--erp-primary)] hover:text-erp-primary inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                        >
                          Open
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        /* Empty State */
        <div className="erp-card p-10 text-center space-y-4">
          <div className="mx-auto w-11 h-11 rounded-[12px] bg-[var(--erp-bg-subtle)] text-erp-muted flex items-center justify-center">
            <Search className="w-5 h-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-bold text-erp-ink">
              No records matched &ldquo;{results.query}&rdquo;
            </h3>
            <p className="text-xs text-erp-muted">
              Try searching a student name, registration code, course code, batch trainer, receipt number, vendor, or
              payment status.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {QUICK_SEARCH_EXAMPLES.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => onSelectQuerySuggestion(sample)}
                className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold hover:border-[var(--erp-primary)] hover:text-erp-primary"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
