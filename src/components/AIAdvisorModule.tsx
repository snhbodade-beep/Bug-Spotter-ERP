import React, { useState } from "react";
import { 
  Sparkles, 
  RotateCcw, 
  Brain, 
  TrendingUp, 
  Plus, 
  ShieldAlert, 
  CheckCircle,
  HelpCircle
} from "lucide-react";

interface AIAdvisorModuleProps {
  onFetchInsights: () => Promise<any>;
}

export default function AIAdvisorModule({ onFetchInsights }: AIAdvisorModuleProps) {
  const [insightText, setInsightText] = useState("");
  const [loading, setLoading] = useState(false);
  const [isRealAI, setIsRealAI] = useState(false);

  const fetchInsightsData = async () => {
    setLoading(true);
    setInsightText("");
    try {
      const data = await onFetchInsights();
      setInsightText(data.insight || "No strategic insight generated from server.");
      setIsRealAI(data.isRealAI || false);
    } catch (err) {
      setInsightText("Failed to retrieve insights from Express server proxy. Confirm processor integrity.");
    } finally {
      setLoading(false);
    }
  };

  // Simple Markdown parser to render raw headings, bold items, bullets, and text elegantly
  const renderFormattedInsight = (text: string) => {
    const lines = text.split("\n");
    return lines.map((line, idx) => {
      let cleaned = line.trim();

      if (cleaned.startsWith("##")) {
        return (
          <h3 key={idx} className="text-base font-bold text-erp-ink border-b border-erp-border pb-1.5 mt-5 mb-2">
            {cleaned.replace("##", "").trim()}
          </h3>
        );
      }
      if (cleaned.startsWith("###")) {
        return (
          <h4 key={idx} className="text-xs font-bold text-erp-primary uppercase tracking-wider mt-4 mb-2">
            {cleaned.replace("###", "").trim()}
          </h4>
        );
      }
      if (cleaned.startsWith("* ") || cleaned.startsWith("- ")) {
        const itemText = cleaned.substring(2).trim();
        return (
          <li key={idx} className="text-xs text-erp-muted list-disc ml-4 py-1">
            {parseInlineBoldAndMarkdown(itemText)}
          </li>
        );
      }
      if (cleaned.match(/^\d+\./)) {
        return (
          <li key={idx} className="text-xs text-erp-muted list-decimal ml-4 py-1.5">
            {parseInlineBoldAndMarkdown(cleaned.replace(/^\d+\./, "").trim())}
          </li>
        );
      }
      if (cleaned.length === 0) {
        return <div key={idx} className="h-2"></div>;
      }
      return (
        <p key={idx} className="text-xs text-erp-muted leading-relaxed py-1">
          {parseInlineBoldAndMarkdown(cleaned)}
        </p>
      );
    });
  };

  // Helper inside parser to render strong bold text tags automatically
  const parseInlineBoldAndMarkdown = (text: string) => {
    const parts = text.split(/\*\*([^*]+)\*\*/g);
    return parts.map((part, i) => {
      if (i % 2 === 1) {
        return <strong key={i} className="font-bold text-erp-ink">{part}</strong>;
      }
      return part;
    });
  };

  return (
    <div id="ai-advisor" className="erp-card p-6 space-y-6">
      {/* Intro Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-erp-border pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-gradient-to-br from-[var(--erp-primary)] to-[var(--erp-primary-end)] text-white rounded-[12px] shadow-sm shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-erp-ink">Gemini Strategic Advisory</h2>
            <p className="text-xs text-erp-muted">Cognitive business insights &amp; operational metrics summaries.</p>
          </div>
        </div>

        <button
          onClick={fetchInsightsData}
          disabled={loading}
          className="erp-btn-primary px-4 py-2 text-xs font-semibold disabled:opacity-50 flex items-center gap-2 shrink-0"
        >
          <Brain className="w-4 h-4" />
          <span>{insightText ? "Recalculate Advisor Report" : "Generate Strategic Advisory"}</span>
        </button>
      </div>

      {/* Main insight screen */}
      {loading ? (
        <div className="erp-subcard p-12 text-center space-y-4">
          <div className="flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-[var(--erp-primary)] border-t-transparent animate-spin"></div>
          </div>
          <div className="space-y-1">
            <p className="text-sm font-semibold text-erp-ink">Connecting to Gemini AI Consultant...</p>
            <p className="text-[11px] text-erp-muted">
              Analyzing collection pipelines, course registrations, work schedules, outlays and dropouts ratios.
            </p>
          </div>
        </div>
      ) : insightText ? (
        <div className="space-y-5">
          {/* Info Status strip */}
          <div className="flex justify-between items-center bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] px-4 py-3 rounded-[12px] text-xs text-erp-ink">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[var(--erp-primary)] inline-block"></span>
              <span>
                Report State: <strong className="font-semibold">Fully compiled</strong> •{" "}
                {isRealAI ? "Gemini-3.5-Flash Active Model" : "Offline Simulator Sandbox Mode"}
              </span>
            </div>

            <button
              onClick={fetchInsightsData}
              className="text-erp-primary hover:underline font-bold flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Re-Scan
            </button>
          </div>

          {/* Rendered Advice Content */}
          <div className="erp-subcard p-6 prose max-w-none">
            {renderFormattedInsight(insightText)}
          </div>
        </div>
      ) : (
        <div className="border border-dashed border-erp-border rounded-[16px] p-12 text-center space-y-4 bg-[var(--erp-bg-subtle)]">
          <Brain className="w-12 h-12 text-erp-primary mx-auto opacity-85" />
          <div className="space-y-1">
            <h4 className="text-sm font-bold text-erp-ink">No Advisory Active</h4>
            <p className="text-[11px] text-erp-muted max-w-md mx-auto">
              Ready to execute complete cognitive modeling on actual financial data of Bug Spotter Software Training
              Institute.
            </p>
          </div>
          <button
            onClick={fetchInsightsData}
            className="erp-btn-secondary px-4 py-2 text-xs font-semibold text-erp-primary border-[var(--erp-primary-soft-border)]"
          >
            Launch Strategic Scan Engine
          </button>
        </div>
      )}
    </div>
  );
}
