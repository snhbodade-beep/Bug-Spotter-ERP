import { AccountStatus, RequestableRole, User, UserRole } from "../types";

export const CANONICAL_ROLES: UserRole[] = [
  "SUPER_ADMIN",
  "ADMIN",
  "CONTRIBUTOR",
  "READ_ONLY_MANAGEMENT",
  "TEACHER"
];

export const REQUESTABLE_ROLES: {
  value: RequestableRole;
  label: string;
  description: string;
}[] = [
  {
    value: "CONTRIBUTOR",
    label: "Contributor",
    description: "Create records and edit or delete records you created."
  },
  {
    value: "TEACHER",
    label: "Teacher",
    description: "Access assigned batch rosters, attendance, syllabus, and marks."
  },
  {
    value: "READ_ONLY_MANAGEMENT",
    label: "Read-only Management",
    description: "View dashboards, students, courses, batches, and financial reports."
  }
];

export function isRequestableRole(rawRole?: string | null): rawRole is RequestableRole {
  return (
    rawRole === "CONTRIBUTOR" ||
    rawRole === "TEACHER" ||
    rawRole === "READ_ONLY_MANAGEMENT"
  );
}

export const TEACHER_ROUTE_TABS = [
  "dashboard",
  "teacher-students",
  "teacher-attendance",
  "teacher-courses",
  "teacher-marks",
  "teacher-profile"
] as const;

export const ROLE_META: Record<
  UserRole,
  {
    label: string;
    shortLabel: string;
    summary: string;
    badgeClasses: string;
  }
> = {
  SUPER_ADMIN: {
    label: "SUPER_ADMIN",
    shortLabel: "Super Admin",
    summary: "Full system control including User Management, role changes, enable/disable, and Settings.",
    badgeClasses:
      "bg-[var(--erp-danger-soft)] text-[var(--erp-danger-ink)] border-[var(--erp-danger-border)]"
  },
  ADMIN: {
    label: "ADMIN",
    shortLabel: "Admin",
    summary: "Manage students, courses, batches, fees, and expenses, plus view users directory (no role or settings changes).",
    badgeClasses:
      "bg-[var(--erp-primary-soft)] text-erp-primary border-[var(--erp-primary-soft-border)]"
  },
  CONTRIBUTOR: {
    label: "CONTRIBUTOR",
    shortLabel: "Contributor",
    summary: "Create records and edit/delete only records you created.",
    badgeClasses:
      "bg-[var(--erp-success-soft)] text-[var(--erp-success-ink)] border-[var(--erp-success-border)]"
  },
  READ_ONLY_MANAGEMENT: {
    label: "READ_ONLY_MANAGEMENT",
    shortLabel: "Read-Only Management",
    summary: "Executive read-only view of dashboards and financial reports with zero create/edit/delete actions.",
    badgeClasses:
      "bg-[var(--erp-accent-soft)] text-[var(--erp-accent-ink)] border-[var(--erp-accent-border)]"
  },
  TEACHER: {
    label: "TEACHER",
    shortLabel: "Teacher / Trainer",
    summary: "Scoped to assigned batches: student roster, daily attendance, syllabus coverage, marks, and own profile.",
    badgeClasses:
      "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
  }
};

export function normalizeNullableRole(rawRole?: string | null): UserRole | null {
  if (rawRole === null || rawRole === undefined) return null;
  const val = String(rawRole)
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
  if (!val) return null;
  if (val === "SUPER_ADMIN") return "SUPER_ADMIN";
  if (val === "ADMIN") return "ADMIN";
  if (val === "CONTRIBUTOR") return "CONTRIBUTOR";
  if (val === "READ_ONLY_MANAGEMENT") return "READ_ONLY_MANAGEMENT";
  if (val === "TEACHER" || val === "TRAINER") return "TEACHER";
  return null;
}

export function normalizeRole(rawRole?: string | null): UserRole {
  return normalizeNullableRole(rawRole) ?? "CONTRIBUTOR";
}

export function normalizeAccountStatus(rawStatus?: unknown): AccountStatus {
  const val = String(rawStatus || "").trim().toLowerCase();
  if (val === "active") return "active";
  if (val === "disabled") return "disabled";
  if (val === "rejected") return "rejected";
  if (val === "pending") return "pending";
  return "pending";
}

export function getRoleMeta(role?: UserRole | null) {
  if (role && ROLE_META[role]) {
    return ROLE_META[role];
  }
  return {
    label: "UNASSIGNED",
    shortLabel: "Pending Approval",
    summary: "No permissions assigned until approved by the Super Admin.",
    badgeClasses:
      "bg-[var(--erp-warning-soft)] text-[var(--erp-warning-ink)] border-[var(--erp-warning-border)]"
  };
}

export const ALLOWED_TABS_BY_ROLE: Record<UserRole, string[]> = {
  SUPER_ADMIN: [
    "dashboard",
    "students",
    "courses",
    "batches",
    "fees",
    "installments",
    "expenses",
    "reports",
    "exports",
    "notifications",
    "users",
    "audit-logs",
    "settings",
    "ai",
    "recycle-bin",
    "backup",
    ...TEACHER_ROUTE_TABS
  ],
  ADMIN: [
    "dashboard",
    "students",
    "courses",
    "batches",
    "fees",
    "installments",
    "expenses",
    "reports",
    "exports",
    "notifications",
    "users",
    "audit-logs",
    "recycle-bin",
    "ai"
  ],
  CONTRIBUTOR: [
    "dashboard",
    "students",
    "courses",
    "batches",
    "fees",
    "installments",
    "expenses",
    "reports",
    "exports",
    "notifications"
  ],
  READ_ONLY_MANAGEMENT: ["dashboard", "students", "courses", "batches", "reports"],
  TEACHER: [...TEACHER_ROUTE_TABS]
};

export function canAccessTab(role: UserRole | undefined | null, tabId: string): boolean {
  if (!role) return false;
  if (role === "SUPER_ADMIN") return true;
  return (ALLOWED_TABS_BY_ROLE[role] || []).includes(tabId);
}

export function getRequiredRolesLabelForTab(tabId: string): string {
  const allowed = CANONICAL_ROLES.filter((r) => ALLOWED_TABS_BY_ROLE[r].includes(tabId));
  return allowed.length > 0 ? allowed.join(", ") : "SUPER_ADMIN";
}

export function isSuperAdminRole(role?: UserRole | null): boolean {
  return role === "SUPER_ADMIN";
}

export function isAdminOrSuperRole(role?: UserRole | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function isTeacherRole(role?: UserRole | null): boolean {
  return role === "TEACHER";
}

export function isActiveTeacherUser(user?: User | null): boolean {
  return Boolean(
    user && user.role === "TEACHER" && normalizeAccountStatus(user.status) === "active"
  );
}

export function canCreateRecords(role?: UserRole | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN" || role === "CONTRIBUTOR";
}

export function canAccessRecycleBin(role?: UserRole | null): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
}

export function canPurgeRecycleBin(role?: UserRole | null): boolean {
  return role === "SUPER_ADMIN";
}

export function canManageBackups(role?: UserRole | null): boolean {
  return role === "SUPER_ADMIN";
}

export function canEditRecord(
  user: User | null | undefined,
  record: { createdByUid?: string } | null | undefined
): boolean {
  if (!user || !user.role || normalizeAccountStatus(user.status) !== "active") return false;
  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN") return true;
  if (user.role === "CONTRIBUTOR") {
    const uid = user.uid || user.id;
    return Boolean(uid && record?.createdByUid && record.createdByUid === uid);
  }
  return false;
}

export function canDeleteRecord(
  user: User | null | undefined,
  record: { createdByUid?: string } | null | undefined
): boolean {
  if (!user || !user.role || normalizeAccountStatus(user.status) !== "active") return false;
  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN") return true;
  if (user.role === "CONTRIBUTOR") {
    const uid = user.uid || user.id;
    return Boolean(uid && record?.createdByUid && record.createdByUid === uid);
  }
  return false;
}

export function formatTimestampReadable(value: unknown): string {
  if (!value) return "—";
  try {
    if (typeof value === "object" && value !== null && "toDate" in value && typeof (value as any).toDate === "function") {
      return (value as any).toDate().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    }
    if (typeof value === "object" && value !== null && "seconds" in value) {
      return new Date(Number((value as any).seconds) * 1000).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata"
      });
    }
    const d = new Date(String(value));
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    }
  } catch {
    // ignore formatting errors
  }
  return String(value);
}
