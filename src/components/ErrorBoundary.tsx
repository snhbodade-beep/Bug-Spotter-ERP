import React, { Component, type ErrorInfo, type ReactNode } from "react";
import { ShieldAlert, RefreshCw } from "lucide-react";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
  isPermissionError: boolean;
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  declare readonly props: Readonly<ErrorBoundaryProps>;
  declare setState: (state: Partial<ErrorBoundaryState>) => void;

  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: "",
    isQuotaError: false,
    isPermissionError: false
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const raw = error?.message || "An unexpected application error occurred.";
    let friendly = raw;
    let isQuotaError = raw.toLowerCase().includes("quota exceeded");
    let isPermissionError = raw.toLowerCase().includes("permission");

    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.error === "string") {
        const inner = parsed.error;
        isQuotaError = inner.toLowerCase().includes("quota exceeded");
        isPermissionError = inner.toLowerCase().includes("permission") || inner.toLowerCase().includes("insufficient");
        if (isQuotaError) {
          friendly =
            "Daily cloud database usage quota has been temporarily reached. Please try again later or upgrade your Firebase plan.";
        } else if (isPermissionError) {
          friendly = `Access denied while performing ${parsed.operationType || "database"} operation on ${
            parsed.path || "workspace"
          }. Please check your operator role permissions.`;
        } else {
          friendly = inner;
        }
      }
    } catch {
      if (isQuotaError) {
        friendly =
          "Daily cloud database usage quota has been temporarily reached. Please try again later.";
      }
    }

    return {
      hasError: true,
      errorMessage: friendly,
      isQuotaError,
      isPermissionError
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Application ErrorBoundary caught error:", error, errorInfo);
  }

  private handleReload = () => {
    this.setState({
      hasError: false,
      errorMessage: "",
      isQuotaError: false,
      isPermissionError: false
    });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-erp-page text-erp-ink flex items-center justify-center p-6 font-sans">
          <div className="max-w-lg w-full erp-card border-[var(--erp-danger-border)] p-6 space-y-4">
            <div className="flex items-center gap-3 text-[var(--erp-danger)]">
              <ShieldAlert className="w-7 h-7 shrink-0" />
              <div>
                <h1 className="text-base font-bold tracking-tight">
                  {this.state.isQuotaError
                    ? "Database Quota Reached"
                    : this.state.isPermissionError
                    ? "Authorization Required"
                    : "Something Went Wrong"}
                </h1>
                <p className="text-xs text-erp-muted">
                  Bug Spotter ERP encountered an error while communicating with cloud services.
                </p>
              </div>
            </div>

            <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] rounded-[12px] p-3.5 text-xs text-[var(--erp-danger-ink)] leading-relaxed break-words">
              {this.state.errorMessage}
            </div>

            <button
              type="button"
              onClick={this.handleReload}
              className="w-full py-2.5 erp-btn-primary text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" /> Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
