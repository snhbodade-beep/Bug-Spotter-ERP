import bcrypt from "bcryptjs";

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain: string, hash?: string): boolean {
  if (!hash) return false;
  try {
    return bcrypt.compareSync(plain, hash);
  } catch {
    return false;
  }
}

export interface PasswordStrengthResult {
  score: number; // 0-5
  label: "Very Weak" | "Weak" | "Fair" | "Good" | "Strong";
  isValid: boolean;
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  errors: string[];
}

export function checkPasswordStrength(password: string): PasswordStrengthResult {
  const checks = {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password)
  };

  const errors: string[] = [];
  if (!checks.minLength) errors.push("At least 8 characters");
  if (!checks.hasUpper) errors.push("At least 1 uppercase letter (A-Z)");
  if (!checks.hasLower) errors.push("At least 1 lowercase letter (a-z)");
  if (!checks.hasNumber) errors.push("At least 1 number (0-9)");
  if (!checks.hasSpecial) errors.push("At least 1 special character (!@#$...)");

  const score = Object.values(checks).filter(Boolean).length;
  const label: PasswordStrengthResult["label"] =
    score <= 1 ? "Very Weak" :
    score === 2 ? "Weak" :
    score === 3 ? "Fair" :
    score === 4 ? "Good" : "Strong";

  return {
    score,
    label,
    isValid: score === 5,
    checks,
    errors
  };
}

export function isAccountLocked(lockedUntil?: number | null, now = Date.now()): boolean {
  return typeof lockedUntil === "number" && lockedUntil > now;
}

export function getRemainingLockMs(lockedUntil?: number | null, now = Date.now()): number {
  if (typeof lockedUntil !== "number") return 0;
  return Math.max(0, lockedUntil - now);
}

export function formatRemainingLockTime(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

// --- Per-User Unsaved Form Draft Persistence ---

const DRAFT_PREFIX = "bugspotter_drafts_";
const DEMO_SWITCHER_PREF_KEY = "bugspotter_show_demo_switcher";

function getDraftStorageKey(userEmail: string): string {
  return `${DRAFT_PREFIX}${userEmail.trim().toLowerCase()}`;
}

export function readUserDrafts(userEmail?: string | null): Record<string, any> {
  if (!userEmail) return {};
  try {
    const raw = localStorage.getItem(getDraftStorageKey(userEmail));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

export function saveFormDraft(userEmail: string | null | undefined, formKey: string, data: any): void {
  if (!userEmail) return;
  try {
    const drafts = readUserDrafts(userEmail);
    drafts[formKey] = {
      ...data,
      _savedAt: new Date().toISOString()
    };
    localStorage.setItem(getDraftStorageKey(userEmail), JSON.stringify(drafts));
  } catch (err) {
    console.warn("Unable to save form draft:", err);
  }
}

export function loadFormDraft<T = any>(userEmail: string | null | undefined, formKey: string): (T & { _savedAt?: string }) | null {
  if (!userEmail) return null;
  const drafts = readUserDrafts(userEmail);
  return drafts[formKey] || null;
}

export function clearFormDraft(userEmail: string | null | undefined, formKey: string): void {
  if (!userEmail) return;
  try {
    const drafts = readUserDrafts(userEmail);
    if (formKey in drafts) {
      delete drafts[formKey];
      localStorage.setItem(getDraftStorageKey(userEmail), JSON.stringify(drafts));
    }
  } catch (err) {
    console.warn("Unable to clear form draft:", err);
  }
}

export function getSavedDraftKeys(userEmail?: string | null): string[] {
  const drafts = readUserDrafts(userEmail);
  return Object.keys(drafts).filter((k) => k !== "_lastActiveTab");
}

export function saveLastActiveTab(userEmail: string | null | undefined, tab: string): void {
  if (!userEmail) return;
  try {
    const drafts = readUserDrafts(userEmail);
    drafts._lastActiveTab = tab;
    localStorage.setItem(getDraftStorageKey(userEmail), JSON.stringify(drafts));
  } catch {
    // ignore storage errors
  }
}

export function loadLastActiveTab(userEmail?: string | null): string | null {
  if (!userEmail) return null;
  const drafts = readUserDrafts(userEmail);
  return typeof drafts._lastActiveTab === "string" ? drafts._lastActiveTab : null;
}

export function getDemoSwitcherVisibilityPref(settingsValue?: boolean): boolean {
  if ((import.meta as any)?.env?.VITE_SHOW_DEMO_SWITCHER === "false") {
    return false;
  }
  if (typeof settingsValue === "boolean") {
    return settingsValue;
  }
  try {
    const raw = localStorage.getItem(DEMO_SWITCHER_PREF_KEY);
    if (raw === "false") return false;
    if (raw === "true") return true;
  } catch {
    // ignore
  }
  return true;
}

export function setDemoSwitcherVisibilityPref(visible: boolean): void {
  try {
    localStorage.setItem(DEMO_SWITCHER_PREF_KEY, String(visible));
  } catch {
    // ignore
  }
}
