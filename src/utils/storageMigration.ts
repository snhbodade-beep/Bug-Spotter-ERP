import {
  defaultBatches,
  defaultCourses,
  defaultExpenses,
  defaultLogs,
  defaultNotifications,
  defaultPayments,
  defaultPermissions,
  defaultSettings,
  defaultStudents,
  defaultUsers,
  defaultExportHistory,
  CURRENT_DATA_VERSION
} from "../fallbackDb";
import { toPaise } from "./money";

export const DB_STORAGE_KEY = "bugspotter_db";
export const DB_BACKUP_PREFIX = "bugspotter_db_backup_";

export interface MigrationLoadResult {
  ok: boolean;
  db?: any;
  error?: string;
  migratedFromVersion?: number;
  backupKey?: string;
}

function isPlainObject(v: unknown): v is Record<string, any> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function assertSafeIntegerPaise(val: unknown, label: string): number {
  if (typeof val !== "number" || !Number.isSafeInteger(val)) {
    throw new Error(`Migration validation failed: "${label}" is not a valid integer paise value.`);
  }
  return val;
}

/**
 * Migrates a v1 (rupee-based, pre-versioned) database object to v2 (integer paise + 4 roles + lockout/reset fields).
 * Must only run when dataVersion < 2.
 */
export function migrateDbV1ToV2(rawDb: any): any {
  if (!isPlainObject(rawDb)) {
    throw new Error("Invalid database root structure; expected an object.");
  }

  const cloned = JSON.parse(JSON.stringify(rawDb));

  if (!Array.isArray(cloned.courses)) throw new Error("Missing or invalid 'courses' array.");
  if (!Array.isArray(cloned.batches)) throw new Error("Missing or invalid 'batches' array.");
  if (!Array.isArray(cloned.students)) throw new Error("Missing or invalid 'students' array.");
  if (!Array.isArray(cloned.expenses)) throw new Error("Missing or invalid 'expenses' array.");
  if (!Array.isArray(cloned.payments)) throw new Error("Missing or invalid 'payments' array.");

  // Convert courses totalFee from rupees -> integer paise
  cloned.courses = cloned.courses.map((c: any, idx: number) => {
    if (!isPlainObject(c)) throw new Error(`Invalid course at index ${idx}`);
    return {
      ...c,
      totalFee: toPaise(c.totalFee)
    };
  });

  // Convert students totalFee, discount, netPayable, and installments from rupees -> integer paise
  cloned.students = cloned.students.map((s: any, idx: number) => {
    if (!isPlainObject(s)) throw new Error(`Invalid student at index ${idx}`);
    const installments = Array.isArray(s.installments)
      ? s.installments.map((inst: any, iIdx: number) => {
          if (!isPlainObject(inst)) throw new Error(`Invalid installment ${iIdx} on student ${idx}`);
          return {
            ...inst,
            amount: toPaise(inst.amount),
            ...(inst.amountPaidSoFar !== undefined ? { amountPaidSoFar: toPaise(inst.amountPaidSoFar) } : {})
          };
        })
      : [];

    return {
      ...s,
      totalFee: toPaise(s.totalFee),
      discount: toPaise(s.discount ?? 0),
      netPayable: toPaise(s.netPayable),
      installments
    };
  });

  // Convert payments amountPaid from rupees -> integer paise
  cloned.payments = cloned.payments.map((p: any, idx: number) => {
    if (!isPlainObject(p)) throw new Error(`Invalid payment at index ${idx}`);
    return {
      ...p,
      amountPaid: toPaise(p.amountPaid)
    };
  });

  // Convert expenses amount from rupees -> integer paise
  cloned.expenses = cloned.expenses.map((e: any, idx: number) => {
    if (!isPlainObject(e)) throw new Error(`Invalid expense at index ${idx}`);
    return {
      ...e,
      amount: toPaise(e.amount)
    };
  });

  // Ensure users exist with all 4 seeded demo roles and lockout tracking fields
  const existingUsers = Array.isArray(cloned.users) ? cloned.users : [];
  const mergedUsers = existingUsers.map((u: any) => ({
    ...u,
    failedAttempts: typeof u.failedAttempts === "number" ? u.failedAttempts : 0,
    lockedUntil: typeof u.lockedUntil === "number" ? u.lockedUntil : null
  }));

  for (const seedUser of defaultUsers) {
    const exists = mergedUsers.some((u: any) => u.email?.toLowerCase() === seedUser.email.toLowerCase());
    if (!exists) {
      mergedUsers.push({ ...seedUser });
    }
  }
  cloned.users = mergedUsers;

  // Ensure permissions matrix includes all 4 roles including Read-Only Management
  const existingPerms = Array.isArray(cloned.permissions) ? cloned.permissions : [];
  const mergedPerms = [...existingPerms];
  for (const seedPerm of defaultPermissions) {
    if (!mergedPerms.some((p: any) => p.role === seedPerm.role)) {
      mergedPerms.push({ ...seedPerm });
    }
  }
  cloned.permissions = mergedPerms;

  // Ensure auxiliary collections exist
  cloned.logs = Array.isArray(cloned.logs) ? cloned.logs : [];
  cloned.notifications = Array.isArray(cloned.notifications) ? cloned.notifications : [];
  cloned.settings = {
    ...defaultSettings,
    ...(isPlainObject(cloned.settings) ? cloned.settings : {})
  };
  if (typeof cloned.settings.showDemoSwitcher !== "boolean") {
    cloned.settings.showDemoSwitcher = true;
  }
  cloned.resetTokens = isPlainObject(cloned.resetTokens) ? cloned.resetTokens : {};
  cloned.authLockouts = isPlainObject(cloned.authLockouts) ? cloned.authLockouts : {};

  // Validate all converted money values are safe integers
  cloned.courses.forEach((c: any) => assertSafeIntegerPaise(c.totalFee, `course(${c.id}).totalFee`));
  cloned.students.forEach((s: any) => {
    assertSafeIntegerPaise(s.totalFee, `student(${s.id}).totalFee`);
    assertSafeIntegerPaise(s.discount, `student(${s.id}).discount`);
    assertSafeIntegerPaise(s.netPayable, `student(${s.id}).netPayable`);
    s.installments.forEach((inst: any) => assertSafeIntegerPaise(inst.amount, `installment(${inst.id}).amount`));
  });
  cloned.payments.forEach((p: any) => assertSafeIntegerPaise(p.amountPaid, `payment(${p.id}).amountPaid`));
  cloned.expenses.forEach((e: any) => assertSafeIntegerPaise(e.amount, `expense(${e.id}).amount`));

  cloned.dataVersion = 2;
  return cloned;
}

/**
 * Idempotent migration v2 -> v3: adds exportHistory array without altering monetary values.
 */
export function migrateDbV2ToV3(rawDb: any): any {
  if (!isPlainObject(rawDb)) {
    throw new Error("Invalid database root structure; expected an object.");
  }
  const cloned = JSON.parse(JSON.stringify(rawDb));
  cloned.exportHistory = Array.isArray(cloned.exportHistory) ? cloned.exportHistory : [];
  cloned.dataVersion = CURRENT_DATA_VERSION;
  return cloned;
}

export function createInitialSeededDb(): any {
  return {
    dataVersion: CURRENT_DATA_VERSION,
    courses: defaultCourses,
    batches: defaultBatches,
    students: defaultStudents,
    expenses: defaultExpenses,
    payments: defaultPayments,
    settings: defaultSettings,
    logs: defaultLogs,
    notifications: defaultNotifications,
    users: defaultUsers.map((u) => ({ ...u })),
    permissions: defaultPermissions.map((p) => ({ ...p })),
    resetTokens: {},
    authLockouts: {},
    exportHistory: [...defaultExportHistory]
  };
}

/**
 * Loads `bugspotter_db` from localStorage, running idempotent versioned migration when needed.
 * - Backs up pre-migration data to a separate storage key BEFORE migrating.
 * - Never deletes old or backup keys.
 * - If migration fails, returns { ok: false, error } without overwriting `bugspotter_db`.
 */
export function loadAndMigrateLocalDB(): MigrationLoadResult {
  const raw = localStorage.getItem(DB_STORAGE_KEY);
  if (!raw) {
    const initial = createInitialSeededDb();
    localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(initial));
    return { ok: true, db: initial };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch (err: any) {
    // Back up raw string before reporting error; never delete or overwrite DB_STORAGE_KEY
    const backupKey = `${DB_BACKUP_PREFIX}corrupt_${Date.now()}`;
    try {
      localStorage.setItem(backupKey, raw);
    } catch {
      // ignore backup write error
    }
    return {
      ok: false,
      error: `Stored data in "${DB_STORAGE_KEY}" is not valid JSON (${err?.message || "parse error"}). Existing data was NOT overwritten.`,
      backupKey
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      ok: false,
      error: `Stored data in "${DB_STORAGE_KEY}" has an unexpected shape. Existing data was NOT overwritten.`
    };
  }

  const version = typeof parsed.dataVersion === "number" ? parsed.dataVersion : 1;

  if (version === CURRENT_DATA_VERSION) {
    // Idempotent: already at current version. Ensure non-monetary aux fields exist without touching money values.
    let touched = false;
    if (!Array.isArray(parsed.users)) {
      parsed.users = defaultUsers.map((u) => ({ ...u }));
      touched = true;
    } else {
      for (const seedUser of defaultUsers) {
        if (!parsed.users.some((u: any) => u.email?.toLowerCase() === seedUser.email.toLowerCase())) {
          parsed.users.push({ ...seedUser });
          touched = true;
        }
      }
    }
    if (!Array.isArray(parsed.permissions)) {
      parsed.permissions = defaultPermissions.map((p) => ({ ...p }));
      touched = true;
    } else {
      for (const seedPerm of defaultPermissions) {
        if (!parsed.permissions.some((p: any) => p.role === seedPerm.role)) {
          parsed.permissions.push({ ...seedPerm });
          touched = true;
        }
      }
    }
    if (!isPlainObject(parsed.resetTokens)) {
      parsed.resetTokens = {};
      touched = true;
    }
    if (!isPlainObject(parsed.authLockouts)) {
      parsed.authLockouts = {};
      touched = true;
    }
    if (isPlainObject(parsed.settings) && typeof parsed.settings.showDemoSwitcher !== "boolean") {
      parsed.settings.showDemoSwitcher = true;
      touched = true;
    }
    if (!Array.isArray(parsed.exportHistory)) {
      parsed.exportHistory = [];
      touched = true;
    }
    if (touched) {
      localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(parsed));
    }
    return { ok: true, db: parsed };
  }

  if (version > CURRENT_DATA_VERSION) {
    return {
      ok: false,
      error: `Database version (${version}) is newer than this app supports (${CURRENT_DATA_VERSION}). Existing data was NOT overwritten.`
    };
  }

  // Step 1: Back up old data to a separate storage key FIRST
  const backupKey = `${DB_BACKUP_PREFIX}v${version}_${Date.now()}`;
  try {
    localStorage.setItem(backupKey, raw);
  } catch (err: any) {
    return {
      ok: false,
      error: `Failed to create pre-migration backup in "${backupKey}": ${err?.message || "storage full"}. Migration aborted without overwriting existing data.`
    };
  }

  // Step 2: Run migration
  try {
    let migrated = parsed;
    if (version < 2) {
      migrated = migrateDbV1ToV2(migrated);
    }
    if (version < 3) {
      migrated = migrateDbV2ToV3(migrated);
    }
    migrated.dataVersion = CURRENT_DATA_VERSION;
    localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(migrated));
    return {
      ok: true,
      db: migrated,
      migratedFromVersion: version,
      backupKey
    };
  } catch (err: any) {
    // Do NOT overwrite DB_STORAGE_KEY and do NOT delete backupKey
    return {
      ok: false,
      error: `Migration from dataVersion ${version} to ${CURRENT_DATA_VERSION} failed: ${err?.message || "Unknown error"}. Your original data remains untouched and backed up at "${backupKey}".`,
      backupKey
    };
  }
}
