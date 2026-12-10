import React, { useState, useEffect, useRef } from "react";
import {
  Settings,
  Activity,
  Save,
  RotateCcw,
  ShieldCheck,
  Search,
  Database,
  CheckCircle2,
  Phone,
  AlertTriangle
} from "lucide-react";
import { AuditLog, InstituteSettings } from "../types";
import type { StudentPhoneMigrationResult } from "../services/erpFirestore";
import PrismaErModule from "./PrismaErModule";
import {
  clearFormDraft,
  loadFormDraft,
  saveFormDraft,
  setDemoSwitcherVisibilityPref
} from "../utils/authSecurity";
import { formatTimestampReadable } from "../utils/rbac";

interface SettingsAuditModuleProps {
  settings: InstituteSettings;
  logs: AuditLog[];
  onUpdateSettings: (payload: any) => void;
  onResetDatabase: () => void;
  onMigrateStudentPhones?: () => Promise<StudentPhoneMigrationResult>;
  canEditSettings?: boolean;
  draftUserEmail?: string | null;
}

const DRAFT_KEY = "settings-form";

export default function SettingsAuditModule({
  settings,
  logs,
  onUpdateSettings,
  onResetDatabase,
  onMigrateStudentPhones,
  canEditSettings = true,
  draftUserEmail
}: SettingsAuditModuleProps) {
  const [activeSubTab, setActiveSubTab] = useState<"settings" | "logs" | "schema">("settings");

  // Search for audit logs
  const [auditSearch, setAuditSearch] = useState("");
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState("all");

  // Form states
  const [instName, setInstName] = useState(settings.instituteName);
  const [instAddr, setInstAddr] = useState(settings.address);
  const [instPhone, setInstPhone] = useState(settings.phone);
  const [instEmail, setInstEmail] = useState(settings.email);
  const [instGst, setInstGst] = useState(settings.gstNumber);
  const [instPolicy, setInstPolicy] = useState(settings.discountPolicy);
  const [instGrace, setInstGrace] = useState(settings.gracePeriodDays);
  const [instTax, setInstTax] = useState(settings.taxRate);
  const [attGreenThreshold, setAttGreenThreshold] = useState(
    Number(settings.attendanceGreenThreshold ?? 85)
  );
  const [attAmberThreshold, setAttAmberThreshold] = useState(
    Number(settings.attendanceAmberThreshold ?? 75)
  );
  const [attEditWindowDays, setAttEditWindowDays] = useState(
    Number(settings.attendanceEditWindowDays ?? 7)
  );
  const [showDemoSwitcherFlag, setShowDemoSwitcherFlag] = useState<boolean>(
    settings.showDemoSwitcher !== undefined ? settings.showDemoSwitcher : true
  );

  const [saveNotice, setSaveNotice] = useState("");
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [migratingPhones, setMigratingPhones] = useState(false);
  const [phoneMigrationResult, setPhoneMigrationResult] =
    useState<StudentPhoneMigrationResult | null>(null);
  const [phoneMigrationError, setPhoneMigrationError] = useState("");

  const draftInitializedRef = useRef(false);
  const hasRestoredDraftRef = useRef(false);

  // Restore unsaved draft first, otherwise sync with props
  useEffect(() => {
    if (!draftUserEmail) {
      draftInitializedRef.current = true;
      return;
    }
    const saved = loadFormDraft(draftUserEmail, DRAFT_KEY);
    if (saved) {
      hasRestoredDraftRef.current = true;
      if (saved.instName !== undefined) setInstName(saved.instName);
      if (saved.instAddr !== undefined) setInstAddr(saved.instAddr);
      if (saved.instPhone !== undefined) setInstPhone(saved.instPhone);
      if (saved.instEmail !== undefined) setInstEmail(saved.instEmail);
      if (saved.instGst !== undefined) setInstGst(saved.instGst);
      if (saved.instPolicy !== undefined) setInstPolicy(saved.instPolicy);
      if (saved.instGrace !== undefined) setInstGrace(saved.instGrace);
      if (saved.instTax !== undefined) setInstTax(saved.instTax);
      if (saved.attGreenThreshold !== undefined) setAttGreenThreshold(Number(saved.attGreenThreshold));
      if (saved.attAmberThreshold !== undefined) setAttAmberThreshold(Number(saved.attAmberThreshold));
      if (saved.attEditWindowDays !== undefined) setAttEditWindowDays(Number(saved.attEditWindowDays));
      if (saved.showDemoSwitcherFlag !== undefined) setShowDemoSwitcherFlag(saved.showDemoSwitcherFlag);
    }
    draftInitializedRef.current = true;
  }, [draftUserEmail]);

  useEffect(() => {
    if (hasRestoredDraftRef.current) return;
    setInstName(settings.instituteName);
    setInstAddr(settings.address);
    setInstPhone(settings.phone);
    setInstEmail(settings.email);
    setInstGst(settings.gstNumber);
    setInstPolicy(settings.discountPolicy);
    setInstGrace(settings.gracePeriodDays);
    setInstTax(settings.taxRate);
    setAttGreenThreshold(Number(settings.attendanceGreenThreshold ?? 85));
    setAttAmberThreshold(Number(settings.attendanceAmberThreshold ?? 75));
    setAttEditWindowDays(Number(settings.attendanceEditWindowDays ?? 7));
    setShowDemoSwitcherFlag(settings.showDemoSwitcher !== undefined ? settings.showDemoSwitcher : true);
  }, [settings]);

  // Auto-save unsaved changes when dirty
  const isDirty =
    instName !== settings.instituteName ||
    instAddr !== settings.address ||
    instPhone !== settings.phone ||
    instEmail !== settings.email ||
    instGst !== settings.gstNumber ||
    instPolicy !== settings.discountPolicy ||
    Number(instGrace) !== Number(settings.gracePeriodDays) ||
    Number(instTax) !== Number(settings.taxRate) ||
    Number(attGreenThreshold) !== Number(settings.attendanceGreenThreshold ?? 85) ||
    Number(attAmberThreshold) !== Number(settings.attendanceAmberThreshold ?? 75) ||
    Number(attEditWindowDays) !== Number(settings.attendanceEditWindowDays ?? 7) ||
    showDemoSwitcherFlag !== (settings.showDemoSwitcher !== undefined ? settings.showDemoSwitcher : true);

  useEffect(() => {
    if (!draftInitializedRef.current || !draftUserEmail || !canEditSettings) return;
    if (isDirty) {
      saveFormDraft(draftUserEmail, DRAFT_KEY, {
        instName,
        instAddr,
        instPhone,
        instEmail,
        instGst,
        instPolicy,
        instGrace,
        instTax,
        attGreenThreshold,
        attAmberThreshold,
        attEditWindowDays,
        showDemoSwitcherFlag
      });
    } else {
      clearFormDraft(draftUserEmail, DRAFT_KEY);
    }
  }, [
    draftUserEmail,
    canEditSettings,
    isDirty,
    instName,
    instAddr,
    instPhone,
    instEmail,
    instGst,
    instPolicy,
    instGrace,
    instTax,
    attGreenThreshold,
    attAmberThreshold,
    attEditWindowDays,
    showDemoSwitcherFlag
  ]);

  useEffect(() => {
    const handleFlush = () => {
      if (draftUserEmail && canEditSettings && isDirty) {
        saveFormDraft(draftUserEmail, DRAFT_KEY, {
          instName,
          instAddr,
          instPhone,
          instEmail,
          instGst,
          instPolicy,
          instGrace,
          instTax,
          attGreenThreshold,
          attAmberThreshold,
          attEditWindowDays,
          showDemoSwitcherFlag
        });
      }
    };
    window.addEventListener("bugspotter:flush-drafts", handleFlush);
    return () => window.removeEventListener("bugspotter:flush-drafts", handleFlush);
  }, [
    draftUserEmail,
    canEditSettings,
    isDirty,
    instName,
    instAddr,
    instPhone,
    instEmail,
    instGst,
    instPolicy,
    instGrace,
    instTax,
    attGreenThreshold,
    attAmberThreshold,
    attEditWindowDays,
    showDemoSwitcherFlag
  ]);

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditSettings) return;
    const cleanGreen = Math.min(100, Math.max(1, Math.round(Number(attGreenThreshold || 85))));
    const cleanAmber = Math.min(cleanGreen, Math.max(0, Math.round(Number(attAmberThreshold || 75))));
    const cleanWindowDays = Math.min(90, Math.max(1, Math.round(Number(attEditWindowDays || 7))));
    setAttGreenThreshold(cleanGreen);
    setAttAmberThreshold(cleanAmber);
    setAttEditWindowDays(cleanWindowDays);
    setDemoSwitcherVisibilityPref(showDemoSwitcherFlag);
    onUpdateSettings({
      instituteName: instName,
      address: instAddr,
      phone: instPhone,
      email: instEmail,
      gstNumber: instGst,
      discountPolicy: instPolicy,
      gracePeriodDays: Number(instGrace),
      taxRate: Number(instTax),
      attendanceGreenThreshold: cleanGreen,
      attendanceAmberThreshold: cleanAmber,
      attendanceEditWindowDays: cleanWindowDays,
      showDemoSwitcher: showDemoSwitcherFlag
    });
    hasRestoredDraftRef.current = false;
    clearFormDraft(draftUserEmail, DRAFT_KEY);
    setSaveNotice("Institute corporate settings successfully updated.");
    setTimeout(() => setSaveNotice(""), 4500);
  };

  const handleConfirmReset = () => {
    if (!canEditSettings) return;
    setConfirmResetOpen(false);
    clearFormDraft(draftUserEmail, DRAFT_KEY);
    onResetDatabase();
    setSaveNotice("Factory sample dataset restored.");
    setTimeout(() => setSaveNotice(""), 4500);
  };

  const handleRunPhoneMigration = async () => {
    if (!canEditSettings || !onMigrateStudentPhones || migratingPhones) return;
    setMigratingPhones(true);
    setPhoneMigrationError("");
    try {
      const result = await onMigrateStudentPhones();
      setPhoneMigrationResult(result);
    } catch (err: any) {
      setPhoneMigrationError(err?.message || "Failed to normalize student phone numbers.");
    } finally {
      setMigratingPhones(false);
    }
  };

  const filteredLogs = logs.filter((log) => {
    const desc = (log.description || log.action || "").toLowerCase();
    const email = (log.userEmail || log.userId || "").toLowerCase();
    const q = auditSearch.toLowerCase();
    const matchesSearch = desc.includes(q) || email.includes(q);

    const matchesCategory =
      selectedCategoryFilter === "all" || (log.category || "Auth") === selectedCategoryFilter;

    return matchesSearch && matchesCategory;
  });

  return (
    <div id="settings-audit" className="space-y-6">
      {/* Tab Selectors */}
      <div className="flex flex-wrap gap-2 border-b border-erp-border pb-3">
        <button
          onClick={() => setActiveSubTab("settings")}
          className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] ${
            activeSubTab === "settings"
              ? "erp-sidebar-active"
              : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Settings className="w-4 h-4" /> Global Corporate Settings
          </span>
        </button>
        <button
          onClick={() => setActiveSubTab("logs")}
          className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] tabular-nums ${
            activeSubTab === "logs"
              ? "erp-sidebar-active"
              : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Activity className="w-4 h-4" /> Chronological Audit Logs ({logs.length})
          </span>
        </button>
        <button
          onClick={() => setActiveSubTab("schema")}
          className={`px-3.5 py-2 text-xs font-semibold transition-all rounded-[10px] ${
            activeSubTab === "schema"
              ? "erp-sidebar-active"
              : "text-erp-muted hover:text-erp-ink hover:bg-[var(--erp-bg-hover)]"
          }`}
        >
          <span className="flex items-center gap-1.5">
            <Database className="w-4 h-4" /> PostgreSQL Schema &amp; Prisma ER Map
          </span>
        </button>
      </div>

      {/* RENDER VIEW: SETTINGS */}
      {activeSubTab === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 erp-card p-6">
            {!canEditSettings && (
              <div className="mb-4 bg-[var(--erp-warning-soft)] border border-[var(--erp-warning-border)] text-[var(--erp-warning-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-medium">
                Read-only mode: Modifying institute settings or resetting data requires Super Admin clearance.
              </div>
            )}

            {saveNotice && (
              <div className="mb-4 bg-[var(--erp-success-soft)] border border-[var(--erp-success-border)] text-[var(--erp-success-ink)] px-3.5 py-2.5 rounded-[10px] text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-[var(--erp-success)] shrink-0" />
                <span>{saveNotice}</span>
              </div>
            )}

            <form onSubmit={handleSaveSettings} className="space-y-5">
              <div className="border-b border-erp-border pb-3 mb-2">
                <h3 className="text-base font-bold text-erp-ink">Institute Billing &amp; Invoicing Config</h3>
                <p className="text-xs text-erp-muted">
                  Configure tax rates, discount guidelines, corporate address, GSTIN, and demo controls.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1 md:col-span-2">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Institute Corporate Name
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instName}
                    onChange={(e) => setInstName(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1 md:col-span-2">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Campus Physical Address
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instAddr}
                    onChange={(e) => setInstAddr(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Academic Billing Support Phone
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instPhone}
                    onChange={(e) => setInstPhone(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Finances Support Email
                  </label>
                  <input
                    type="email"
                    required
                    disabled={!canEditSettings}
                    value={instEmail}
                    onChange={(e) => setInstEmail(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    GSTIN Number (Tax Registration)
                  </label>
                  <input
                    type="text"
                    required
                    disabled={!canEditSettings}
                    value={instGst}
                    onChange={(e) => setInstGst(e.target.value)}
                    className="erp-input w-full text-sm px-3 py-2 font-mono uppercase disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Installments Grace Days
                  </label>
                  <input
                    type="number"
                    required
                    disabled={!canEditSettings}
                    value={instGrace}
                    onChange={(e) => setInstGrace(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    CGST+SGST Tax Class (%)
                  </label>
                  <input
                    type="number"
                    required
                    disabled={!canEditSettings}
                    value={instTax}
                    onChange={(e) => setInstTax(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Attendance Green Threshold (%)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={100}
                    disabled={!canEditSettings}
                    value={attGreenThreshold}
                    onChange={(e) => setAttGreenThreshold(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                  <span className="text-[10px] text-erp-muted block">
                    Good attendance badge (&ge; {attGreenThreshold}%)
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Attendance Amber Threshold (%)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    max={100}
                    disabled={!canEditSettings}
                    value={attAmberThreshold}
                    onChange={(e) => setAttAmberThreshold(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                  <span className="text-[10px] text-erp-muted block">
                    Low alert below {attAmberThreshold}% (Red badge)
                  </span>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                    Teacher Attendance Edit Window (Days)
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={90}
                    disabled={!canEditSettings}
                    value={attEditWindowDays}
                    onChange={(e) => setAttEditWindowDays(Number(e.target.value))}
                    className="erp-input w-full text-sm px-3 py-2 font-mono tabular-nums disabled:opacity-60"
                  />
                  <span className="text-[10px] text-erp-muted block">
                    Days teachers can edit daily attendance without admin override
                  </span>
                </div>

                {/* Demo Switcher visibility flag */}
                <div className="erp-subcard space-y-1 flex flex-col justify-center px-3.5 py-2.5 md:col-span-2">
                  <label className="flex items-center gap-2 text-xs font-semibold text-erp-ink cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={!canEditSettings}
                      checked={showDemoSwitcherFlag}
                      onChange={(e) => setShowDemoSwitcherFlag(e.target.checked)}
                      className="rounded border-erp-border accent-[var(--erp-primary)]"
                    />
                    <span>Show Role Preview Switcher</span>
                  </label>
                  <span className="text-[10px] text-erp-muted">
                    Allows Super Admin to preview UI permissions across roles in the header (or set VITE_SHOW_DEMO_SWITCHER=false).
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-erp-muted uppercase tracking-wider">
                  Standard Corporate Discount Policy Memo
                </label>
                <textarea
                  disabled={!canEditSettings}
                  value={instPolicy}
                  onChange={(e) => setInstPolicy(e.target.value)}
                  className="erp-input w-full text-sm p-3 h-24 disabled:opacity-60"
                />
              </div>

              {canEditSettings && (
                <div className="flex justify-end pt-2">
                  <button
                    type="submit"
                    className="erp-btn-primary px-5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-4 h-4" /> Commit Changes to Database
                  </button>
                </div>
              )}
            </form>
          </div>

          <div className="lg:col-span-4 space-y-6">
            <div className="erp-card p-5 space-y-4">
              <div className="flex items-center gap-2.5 text-erp-ink">
                <div className="p-2 bg-[var(--erp-success-soft)] text-[var(--erp-success)] rounded-[10px] shrink-0">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <h4 className="text-sm font-bold text-erp-ink">ERP System Integrity</h4>
              </div>

              <ul className="space-y-2.5 text-xs text-erp-muted">
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[var(--erp-success)] rounded-full inline-block shrink-0"></span>
                  <span>Money Engine: Exact integer paise</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[var(--erp-success)] rounded-full inline-block shrink-0"></span>
                  <span>Database link: Cloud Firestore active</span>
                </li>
                <li className="flex items-center gap-2">
                  <span className="w-2 h-2 bg-[var(--erp-success)] rounded-full inline-block shrink-0"></span>
                  <span>Auth Guard: Email/Password, Google &amp; Firestore RBAC</span>
                </li>
              </ul>
            </div>

            {onMigrateStudentPhones && (
              <div className="erp-card p-5 space-y-3.5">
                <div className="flex items-center gap-2.5 text-erp-ink">
                  <div className="p-2 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[10px] shrink-0">
                    <Phone className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-erp-ink">Student Phone Normalization</h4>
                    <p className="text-[10px] text-erp-muted">One-time safe format migration</p>
                  </div>
                </div>

                <p className="text-xs text-erp-muted leading-relaxed">
                  Normalizes valid existing student phone numbers to{" "}
                  <code className="font-mono text-erp-ink">+91 XXXXX XXXXX</code>. Invalid records are never deleted
                  and are listed below for review.
                </p>

                <button
                  type="button"
                  disabled={!canEditSettings || migratingPhones}
                  onClick={handleRunPhoneMigration}
                  className="erp-btn-secondary w-full py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>{migratingPhones ? "Normalizing Phones..." : "Normalize Existing Student Phones"}</span>
                </button>

                {phoneMigrationError && (
                  <div className="bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] px-3 py-2 rounded-[10px] text-xs font-medium">
                    {phoneMigrationError}
                  </div>
                )}

                {phoneMigrationResult && (
                  <div className="erp-subcard p-3 space-y-2.5 text-xs">
                    <div className="font-semibold text-erp-ink flex flex-wrap gap-2">
                      <span className="text-[var(--erp-success-ink)]">
                        Updated: {phoneMigrationResult.updatedCount}
                      </span>
                      <span className="text-erp-muted">·</span>
                      <span className="text-erp-muted">
                        Already valid: {phoneMigrationResult.alreadyValidCount}
                      </span>
                      <span className="text-erp-muted">·</span>
                      <span
                        className={
                          phoneMigrationResult.failed.length > 0
                            ? "text-[var(--erp-danger-ink)]"
                            : "text-[var(--erp-success-ink)]"
                        }
                      >
                        Failed: {phoneMigrationResult.failed.length}
                      </span>
                    </div>

                    {phoneMigrationResult.failed.length > 0 && (
                      <div className="space-y-1.5 max-h-48 overflow-y-auto border-t border-erp-border pt-2">
                        <div className="text-[11px] font-bold text-[var(--erp-warning-ink)] flex items-center gap-1">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>Records left unchanged (failed validation):</span>
                        </div>
                        {phoneMigrationResult.failed.map((item) => (
                          <div
                            key={item.id}
                            className="bg-erp-card border border-erp-border rounded-[8px] p-2 text-[11px] space-y-0.5"
                          >
                            <div className="font-semibold text-erp-ink flex justify-between gap-2">
                              <span>{item.name}</span>
                              <span className="font-mono text-erp-muted">{item.studentIdAuto}</span>
                            </div>
                            <div className="font-mono text-erp-muted">Current: {item.rawPhone || "(empty)"}</div>
                            <div className="text-[var(--erp-danger-ink)]">{item.reason}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="erp-card p-5 border-[var(--erp-danger-border)] space-y-4">
              <div className="flex items-center gap-2.5 text-erp-ink">
                <div className="p-2 bg-[var(--erp-danger-soft)] text-[var(--erp-danger)] rounded-[10px] shrink-0">
                  <Database className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-erp-ink">ERP Demo Reset</h4>
                  <p className="text-[10px] text-erp-muted">Restore factory sample files.</p>
                </div>
              </div>

              <p className="text-xs text-erp-muted leading-relaxed">
                Archive current snapshot to a backup key and reload the standard cohort demo database.
              </p>

              {!confirmResetOpen ? (
                <button
                  type="button"
                  disabled={!canEditSettings}
                  onClick={() => setConfirmResetOpen(true)}
                  className="erp-btn w-full py-2 bg-[var(--erp-danger-soft)] hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed border border-[var(--erp-danger-border)] text-[var(--erp-danger-ink)] text-xs font-bold transition-all inline-flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-4 h-4 text-[var(--erp-danger)]" />
                  <span>Factory Snapshot Reset</span>
                </button>
              ) : (
                <div className="p-3 bg-[var(--erp-danger-soft)] border border-[var(--erp-danger-border)] rounded-[10px] space-y-2.5 text-xs">
                  <p className="text-[var(--erp-danger-ink)] font-semibold">
                    Archive existing data to backup and restore factory sample dataset?
                  </p>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmResetOpen(false)}
                      className="erp-btn-secondary px-3 py-1 text-xs font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmReset}
                      className="px-3 py-1 bg-[var(--erp-danger)] text-white rounded-[8px] font-bold hover:opacity-90"
                    >
                      Confirm Reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* RENDER VIEW: AUDIT LOGS */}
      {activeSubTab === "logs" && (
        <div className="erp-card p-6 space-y-4">
          <div className="border-b border-erp-border pb-4 flex flex-col md:flex-row justify-between items-start md:items-center gap-2">
            <div>
              <h3 className="text-base font-bold text-erp-ink">Sequential System Registry</h3>
              <p className="text-xs text-erp-muted">
                Strict transactional tracking log of authentication, student registration, invoicing, settings updates,
                and expense logs.
              </p>
            </div>
          </div>

          <div className="erp-subcard grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 text-xs">
            <div className="relative">
              <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-erp-muted">
                <Search className="w-3.5 h-3.5" />
              </span>
              <input
                type="text"
                placeholder="Query description words or emails..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                className="erp-input w-full pl-9 pr-3 py-2 text-xs"
              />
            </div>

            <select
              value={selectedCategoryFilter}
              onChange={(e) => setSelectedCategoryFilter(e.target.value)}
              className="erp-input px-3 py-2 text-xs"
            >
              <option value="all">📁 Filter by Module Type (All)</option>
              <option value="Auth">Auth &amp; Security</option>
              <option value="Student">Student module</option>
              <option value="Attendance">Attendance module</option>
              <option value="Course">Course module</option>
              <option value="Batch">Batch module</option>
              <option value="Faculty">Faculty &amp; Assignments</option>
              <option value="Teacher">Teacher Onboarding &amp; Access</option>
              <option value="Syllabus">Syllabus Progress</option>
              <option value="Marks">Assessments &amp; Marks</option>
              <option value="Payroll">Trainer Payroll</option>
              <option value="Fees">Fees &amp; Billing</option>
              <option value="Expense">Expense book</option>
              <option value="Settings">System settings</option>
            </select>
          </div>

          <div className="erp-table-wrap overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="erp-table-head font-bold uppercase tracking-wider text-[10px]">
                  <th className="p-3.5">Temporal Timestamp</th>
                  <th className="p-3.5 text-center">Entity / Action</th>
                  <th className="p-3.5">Audit Log Detail</th>
                  <th className="p-3.5 text-right">Executor Account</th>
                </tr>
              </thead>
              <tbody className="text-erp-ink font-mono">
                {filteredLogs.length > 0 ? (
                  filteredLogs.map((log) => (
                    <tr key={log.id} className="erp-table-row">
                      <td className="p-3.5 text-erp-muted whitespace-nowrap tabular-nums">
                        {formatTimestampReadable(log.timestamp)}
                      </td>
                      <td className="p-3.5 text-center">
                        <span className="px-2 py-0.5 rounded-md text-[9px] font-bold uppercase bg-[var(--erp-primary-soft)] text-erp-primary border border-[var(--erp-primary-soft-border)]">
                          {log.category || "Auth"}
                        </span>
                        <span className="block text-[9px] text-erp-muted uppercase mt-1 font-sans">{log.action}</span>
                      </td>
                      <td className="p-3.5 text-erp-ink font-sans break-words max-w-sm">
                        {log.description || log.action}
                      </td>
                      <td className="p-3.5 text-right text-erp-muted whitespace-nowrap">
                        <div className="font-semibold text-erp-ink">{log.userEmail || log.userId}</div>
                        <div className="text-[10px] text-erp-primary font-sans">{log.userRole || "User"}</div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={4} className="p-8 text-center text-erp-muted font-sans">
                      No matching audit records indexed.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeSubTab === "schema" && <PrismaErModule />}
    </div>
  );
}
