import React, { useState } from "react";
import { 
  Bell, 
  Settings, 
  Send, 
  Mail, 
  Phone, 
  CheckCircle, 
  AlertTriangle, 
  Info, 
  Clock, 
  Search, 
  Sparkles,
  Download
} from "lucide-react";
import { ExportFilters, ExportScope, Notification } from "../types";

interface NotificationsModuleProps {
  notifications: Notification[];
  onTriggerReminders: () => void;
  reminderStatus: string;
  onOpenExport?: (opts: {
    scope?: ExportScope;
    filters?: ExportFilters;
    selectedIds?: string[];
  }) => void;
}

export default function NotificationsModule({
  notifications,
  onTriggerReminders,
  reminderStatus,
  onOpenExport
}: NotificationsModuleProps) {
  
  // Local toggles
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(true);
  const [whatsappAlertsEnabled, setWhatsappAlertsEnabled] = useState(false);
  const [smsAlertsEnabled, setSmsAlertsEnabled] = useState(true);
  
  const [alertTargetEmail, setAlertTargetEmail] = useState("support@bugspotter.in");
  const [alertTargetWhatsapp, setAlertTargetWhatsapp] = useState("+91 9876543210");

  const [notifSearch, setNotifSearch] = useState("");
  const [selectedNotifIds, setSelectedNotifIds] = useState<string[]>([]);

  const filteredNotifs = notifications.filter(notif => 
    notif.title.toLowerCase().includes(notifSearch.toLowerCase()) || 
    notif.message.toLowerCase().includes(notifSearch.toLowerCase())
  );

  const handleSaveNotificationConfig = (e: React.FormEvent) => {
    e.preventDefault();
    alert("Corporate broadcasting & communication channel preferences committed.");
  };

  return (
    <div id="notifications-setup" className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* LEFT SECTION: LIST OF HISTORIC BROADCAST NOTIFICATIONS */}
      <div className="lg:col-span-7 space-y-6">
        <div className="erp-card p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-erp-border pb-4 gap-3">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
                <Bell className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-erp-ink text-base">System Broadcast Logs</h3>
                <p className="text-xs text-erp-muted">
                  Live feed tracking 2FA authorization codes, override keys, and installment warning logs.
                </p>
              </div>
            </div>
            {onOpenExport && (
              <button
                type="button"
                onClick={() =>
                  onOpenExport({
                    scope: selectedNotifIds.length > 0 ? "selected" : notifSearch.trim() ? "filtered" : "all",
                    selectedIds: selectedNotifIds,
                    filters: notifSearch.trim() ? { studentQuery: notifSearch.trim() } : {}
                  })
                }
                className="erp-btn-secondary px-3 py-1.5 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{selectedNotifIds.length > 0 ? `Export (${selectedNotifIds.length})` : "Export Logs"}</span>
              </button>
            )}
          </div>

          {/* Search channel */}
          <div className="relative text-xs">
            <Search className="w-4 h-4 text-erp-muted absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Query alerts, bypass criteria, 2FA OTP codes..."
              value={notifSearch}
              onChange={(e) => setNotifSearch(e.target.value)}
              className="erp-input w-full pl-9 pr-3 py-2 text-xs"
            />
          </div>

          {onOpenExport && filteredNotifs.length > 0 && (
            <div className="flex items-center justify-between text-[11px] text-erp-muted">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={filteredNotifs.every((n) => selectedNotifIds.includes(n.id))}
                  onChange={(e) =>
                    setSelectedNotifIds(e.target.checked ? filteredNotifs.map((n) => n.id) : [])
                  }
                  className="rounded border-erp-border accent-[var(--erp-primary)]"
                />
                <span className="tabular-nums">Select all visible ({filteredNotifs.length})</span>
              </label>
              {selectedNotifIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedNotifIds([])}
                  className="text-erp-primary font-semibold hover:underline tabular-nums"
                >
                  Clear ({selectedNotifIds.length})
                </button>
              )}
            </div>
          )}

          <div className="space-y-3 max-h-[450px] overflow-y-auto pr-1">
            {filteredNotifs.length > 0 ? (
              filteredNotifs.map((notif, idx) => {
                const isWarning =
                  notif.title.toLowerCase().includes("overdue") || notif.title.toLowerCase().includes("warning");
                const isSuccess =
                  notif.title.toLowerCase().includes("otp") ||
                  notif.title.toLowerCase().includes("successfully") ||
                  notif.title.toLowerCase().includes("2fa");

                return (
                  <div
                    key={notif.id || idx}
                    className={`p-3.5 rounded-[12px] border transition-all text-xs flex gap-3 items-start ${
                      isWarning
                        ? "bg-[var(--erp-danger-soft)] border-[var(--erp-danger-border)] text-erp-ink"
                        : isSuccess
                        ? "bg-[var(--erp-primary-soft)] border-[var(--erp-primary-soft-border)] text-erp-ink"
                        : "bg-[var(--erp-bg-subtle)] border-erp-border text-erp-ink"
                    }`}
                  >
                    {onOpenExport && (
                      <input
                        type="checkbox"
                        aria-label={`Select log ${notif.title}`}
                        checked={selectedNotifIds.includes(notif.id)}
                        onChange={(e) =>
                          setSelectedNotifIds((prev) =>
                            e.target.checked ? [...prev, notif.id] : prev.filter((id) => id !== notif.id)
                          )
                        }
                        className="mt-1 rounded border-erp-border accent-[var(--erp-primary)] shrink-0"
                      />
                    )}
                    <div className="shrink-0 mt-0.5">
                      {isWarning ? (
                        <AlertTriangle className="w-4 h-4 text-[var(--erp-danger)]" />
                      ) : isSuccess ? (
                        <Sparkles className="w-4 h-4 text-erp-primary" />
                      ) : (
                        <Info className="w-4 h-4 text-erp-muted" />
                      )}
                    </div>

                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex justify-between items-start gap-2">
                        <span className="font-bold block text-erp-ink">{notif.title}</span>
                        <span className="text-[10px] text-erp-muted font-mono tabular-nums shrink-0">
                          {new Date(notif.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <p className="leading-relaxed text-erp-muted">{notif.message}</p>
                    </div>
                  </div>
                );
              })
            ) : (
              <p className="text-center text-xs text-erp-muted py-8">No alerts found matching search criteria.</p>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT SECTION: CONFIGURATION PANELS */}
      <div className="lg:col-span-5 space-y-6">
        {/* Trigger scan for overdues */}
        <div className="erp-card p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[var(--erp-warning-soft)] text-[var(--erp-warning)] rounded-[10px] shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <h4 className="text-sm font-bold text-erp-ink">Trigger Installment Checks</h4>
          </div>

          <p className="text-xs text-erp-muted leading-relaxed">
            Automatically sweep candidate accounts database to look for unpaid installments past their dues. Overdue
            tranches will receive an automatic system notification.
          </p>

          <button
            onClick={onTriggerReminders}
            className="erp-btn-primary w-full py-2.5 text-xs font-semibold block text-center cursor-pointer"
          >
            Execute Automated Overdues Scan
          </button>

          {reminderStatus && (
            <div className="bg-[var(--erp-primary-soft)] border border-[var(--erp-primary-soft-border)] p-3 rounded-[10px] text-xs font-semibold text-erp-ink leading-relaxed">
              {reminderStatus}
            </div>
          )}
        </div>

        {/* Channels Configuration Form */}
        <div className="erp-card p-6">
          <form onSubmit={handleSaveNotificationConfig} className="space-y-4">
            <div className="flex items-center gap-2.5 border-b border-erp-border pb-3">
              <div className="p-2 bg-[var(--erp-accent-soft)] text-[var(--erp-accent-ink)] rounded-[10px] shrink-0">
                <Settings className="w-4 h-4" />
              </div>
              <h4 className="text-sm font-bold text-erp-ink">Broadcasting Preferences</h4>
            </div>

            <div className="space-y-3 text-xs">
              {/* Email Alerts Toggle */}
              <div className="erp-subcard flex items-center justify-between p-3 hover:bg-[var(--erp-bg-hover)]">
                <div>
                  <span className="font-bold text-erp-ink block">Email Broadcast Alerts</span>
                  <p className="text-[10px] text-erp-muted">Dispatch transaction receipts immediately</p>
                </div>
                <input
                  type="checkbox"
                  checked={emailAlertsEnabled}
                  onChange={(e) => setEmailAlertsEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
                />
              </div>

              {emailAlertsEnabled && (
                <div className="pl-3 space-y-1">
                  <label className="text-[10px] text-erp-muted block uppercase font-semibold tracking-wider">
                    Outbound SMTP Sender Address
                  </label>
                  <input
                    type="email"
                    value={alertTargetEmail}
                    onChange={(e) => setAlertTargetEmail(e.target.value)}
                    className="erp-input w-full p-2 text-xs"
                  />
                </div>
              )}

              {/* Whatsapp Alerts Toggle */}
              <div className="erp-subcard flex items-center justify-between p-3 hover:bg-[var(--erp-bg-hover)]">
                <div>
                  <span className="font-bold text-erp-ink block">WhatsApp Warning tranches (Future)</span>
                  <p className="text-[10px] text-erp-muted">Automated reminder updates via WhatsApp sharing</p>
                </div>
                <input
                  type="checkbox"
                  checked={whatsappAlertsEnabled}
                  onChange={(e) => setWhatsappAlertsEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
                />
              </div>

              {whatsappAlertsEnabled && (
                <div className="pl-3 space-y-1">
                  <label className="text-[10px] text-erp-muted block uppercase font-semibold tracking-wider">
                    Webhook URL
                  </label>
                  <input
                    type="text"
                    value={alertTargetWhatsapp}
                    onChange={(e) => setAlertTargetWhatsapp(e.target.value)}
                    className="erp-input w-full p-2 text-xs"
                  />
                </div>
              )}

              {/* SMS Alerts Toggle */}
              <div className="erp-subcard flex items-center justify-between p-3 hover:bg-[var(--erp-bg-hover)]">
                <div>
                  <span className="font-bold text-erp-ink block">Standard SMS Gateways</span>
                  <p className="text-[10px] text-erp-muted">Trigger classic text message on receipt generation</p>
                </div>
                <input
                  type="checkbox"
                  checked={smsAlertsEnabled}
                  onChange={(e) => setSmsAlertsEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-erp-border accent-[var(--erp-primary)]"
                />
              </div>
            </div>

            <button
              type="submit"
              className="erp-btn-primary w-full py-2.5 text-xs font-semibold block text-center"
            >
              Commit Broadcasting Preferences
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
