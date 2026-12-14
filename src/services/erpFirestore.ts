import {
  arrayUnion,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from "firebase/firestore";
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  type FirebaseUser,
  handleFirestoreError,
  logOutFirebase,
  OperationType,
  registerWithEmail,
  sanitizeStr
} from "../firebase";
import {
  CURRENT_DATA_VERSION,
  defaultAttendanceSummaries,
  defaultBatches,
  defaultCourses,
  defaultExpenses,
  defaultFacultyProfiles,
  defaultLogs,
  defaultNotifications,
  defaultPayments,
  defaultPermissions,
  defaultSettings,
  defaultStudents,
  defaultTrainerAssignments,
  defaultTrainerPayrolls
} from "../fallbackDb";
import {
  AccountStatus,
  AuditLog,
  AuthProviderType,
  Batch,
  BatchAssignment,
  Course,
  CourseSyllabusItem,
  Expense,
  ExportHistoryRecord,
  FacultyProfile,
  FeePayment,
  InstituteSettings,
  Notification,
  NotificationCategory,
  NotificationChannel,
  NotificationDeliveryStatus,
  NotificationLog,
  NotificationPreference,
  NotificationPriority,
  NotificationRule,
  NotificationTemplate,
  RecycleBinCollectionName,
  RecycleBinEntry,
  RequestableRole,
  RolePermissions,
  SalaryType,
  Student,
  StudentAttendanceSummary,
  StudentRosterItem,
  TeacherInvite,
  TeacherProfile,
  TeacherPublicPolicy,
  TrainerBatchAssignment,
  TrainerPayroll,
  User,
  UserRole
} from "../types";
import { formatPhone, validatePhone } from "../utils/phone";
import { sortStudents } from "../utils/studentList";
import { addPaise, formatINRFromPaise, safePaise, subPaise } from "../utils/money";
import {
  CANONICAL_ROLES,
  isRequestableRole,
  normalizeAccountStatus,
  normalizeNullableRole,
  REQUESTABLE_ROLES
} from "../utils/rbac";
import {
  BROADCAST_RECIPIENT_ADMIN,
  BROADCAST_RECIPIENT_ALL,
  BROADCAST_RECIPIENT_SUPER_ADMIN,
  DEFAULT_DAILY_SMS_CAP,
  DEFAULT_NOTIFICATION_RULES,
  DEFAULT_NOTIFICATION_SEND_HOUR_IST,
  DEFAULT_NOTIFICATION_TEMPLATES,
  DEFAULT_QUIET_HOURS_END,
  DEFAULT_QUIET_HOURS_START,
  buildDedupeKey,
  canUserReadNotification,
  getAllowedNotificationRecipientIds,
  getPeriodKeyForDedupe,
  getSmsAllowanceStatus,
  mergeNotificationPreferences,
  mergeNotificationRulesWithDefaults,
  mergeNotificationTemplatesWithDefaults,
  renderTemplateString,
  resolveChannelsForDispatch,
  sanitizePayrollChannelText
} from "../utils/notificationEngine";
import {
  type StaffNotificationContext,
  notifyContributorOnRecordActivity,
  notifyCourseOrBatchUpdated,
  notifyFacultyBatchAssignmentEvent,
  notifyPayrollGeneratedBatch,
  notifyPayrollPaid,
  notifyPayrollUpdated,
  notifySuperAdminNewAccessRequest,
  notifyTeacherAccountDecision
} from "./staffNotifications";
import {
  type StudentNotificationContext,
  notifyFeePaymentReceipt,
  notifyLowAttendanceForSummaries,
  notifyStudentAdmissionWelcome,
  scanAndDispatchStudentInstallmentReminders
} from "./studentNotifications";
import {
  assertCollectionDeletable,
  buildRestoreFields,
  buildSoftDeleteFields,
  buildTeacherRestoreFields,
  buildUserRestoreFields,
  clampRetentionDays,
  coerceToDate,
  computeDaysRemaining,
  createDeleteBatchId,
  DEFAULT_RETENTION_DAYS,
  fetchActiveDocs,
  isRecordDeleted
} from "../utils/softDelete";
import { createWorkspaceBackup } from "./backupService";

export interface ErpWorkspaceState {
  courses: Course[];
  batches: Batch[];
  students: Student[];
  expenses: Expense[];
  payments: FeePayment[];
  settings: InstituteSettings | null;
  logs: AuditLog[];
  notifications: Notification[];
  notificationRules: NotificationRule[];
  notificationTemplates: NotificationTemplate[];
  notificationPreferences: NotificationPreference | null;
  notificationLogs: NotificationLog[];
  users: User[];
  permissionsMatrix: RolePermissions[];
  exportHistory: ExportHistoryRecord[];
  attendanceSummaries: StudentAttendanceSummary[];
  facultyProfiles: FacultyProfile[];
  trainerAssignments: TrainerBatchAssignment[];
  trainerPayrolls: TrainerPayroll[];
  teacherProfile?: TeacherProfile | null;
  teachers: TeacherProfile[];
  teacherInvites: TeacherInvite[];
  batchAssignments: BatchAssignment[];
  studentRoster: StudentRosterItem[];
  courseSyllabi: CourseSyllabusItem[];
  teacherPublicPolicy?: TeacherPublicPolicy;
}

export const PRE_SAVED_ORG_ROLES: Record<string, UserRole> = {
  "ashwa052@gmail.com": "SUPER_ADMIN",
  "snehalbodade31@gmail.com": "ADMIN"
};

let authSignupInProgress = false;

export function isAuthSignupActive(): boolean {
  return authSignupInProgress;
}

function makeDocId(prefix: string): string {
  const rand = Math.floor(Math.random() * 100000);
  return `${prefix}-${Date.now()}-${rand}`;
}

function cleanOptionalFields<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== "") {
      out[k] = v;
    }
  }
  return out as T;
}

function toIsoTimestamp(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (typeof val === "string") return val;
  if (typeof val === "object" && val !== null) {
    if ("toDate" in val && typeof (val as any).toDate === "function") {
      return (val as any).toDate().toISOString();
    }
    if ("seconds" in val) {
      return new Date(Number((val as any).seconds) * 1000).toISOString();
    }
  }
  return new Date().toISOString();
}

function mapAccountStatus(raw: unknown): AccountStatus {
  return normalizeAccountStatus(raw);
}

function resolveSoftDeleteActor(user: User): User {
  const activeAuthUid = auth.currentUser?.uid;
  if (!activeAuthUid || user.uid === activeAuthUid) return user;
  return {
    ...user,
    uid: activeAuthUid
  };
}

function mapUserSnapshot(uid: string, data: any): User {
  const createdIso = toIsoTimestamp(data.createdAt);
  const lastLoginIso = data.lastLoginAt ? toIsoTimestamp(data.lastLoginAt) : createdIso;
  const rawReqRole = data.requestedRole ? String(data.requestedRole) : null;
  return {
    id: uid,
    uid: uid || String(data.uid || ""),
    name: String(data.name || "Operator"),
    email: String(data.email || ""),
    mobile: data.mobile ? String(data.mobile) : "",
    role: normalizeNullableRole(data.role),
    requestedRole: isRequestableRole(rawReqRole) ? rawReqRole : null,
    status: mapAccountStatus(data.status),
    teacherId: data.teacherId ? String(data.teacherId) : undefined,
    inviteId: data.inviteId ? String(data.inviteId) : undefined,
    linkedLegacyId: data.linkedLegacyId ? String(data.linkedLegacyId) : undefined,
    authProvider: data.authProvider === "google" ? "google" : "password",
    createdAt: createdIso,
    lastLoginAt: lastLoginIso,
    createdDate: data.createdDate || createdIso.slice(0, 10),
    twoFactorEnabled: false,
    ...(data.isDeleted !== undefined ? { isDeleted: Boolean(data.isDeleted) } : {}),
    ...(data.deletedAt ? { deletedAt: toIsoTimestamp(data.deletedAt) } : {}),
    ...(data.deletedBy ? { deletedBy: String(data.deletedBy) } : {}),
    ...(data.deletedByRole ? { deletedByRole: String(data.deletedByRole) } : {}),
    ...(data.deleteReason ? { deleteReason: String(data.deleteReason) } : {}),
    ...(data.expiresAt ? { expiresAt: toIsoTimestamp(data.expiresAt) } : {}),
    ...(data.originalCollection ? { originalCollection: String(data.originalCollection) } : {})
  };
}

function mapExportDocToRecord(docData: any): ExportHistoryRecord {
  const filters =
    docData.filters && typeof docData.filters === "object" && !Array.isArray(docData.filters)
      ? docData.filters
      : {};
  const selectedColumnsByModule =
    docData.selectedColumnsByModule &&
    typeof docData.selectedColumnsByModule === "object" &&
    !Array.isArray(docData.selectedColumnsByModule)
      ? docData.selectedColumnsByModule
      : {};
  const selectedIdsByModule =
    docData.selectedIdsByModule &&
    typeof docData.selectedIdsByModule === "object" &&
    !Array.isArray(docData.selectedIdsByModule)
      ? docData.selectedIdsByModule
      : undefined;

  return {
    id: String(docData.id),
    requestedByEmail: String(docData.requestedBy || ""),
    requestedByName: String(docData.requestedByName || docData.requestedBy || ""),
    requestedByRole: String(docData.requestedByRole || ""),
    modules: Array.isArray(docData.modules) ? docData.modules : [],
    format: docData.format || "xlsx",
    scope: docData.scope || "all",
    filters,
    ...(selectedIdsByModule ? { selectedIdsByModule } : {}),
    selectedColumnsByModule,
    includeSensitive: Boolean(docData.includeSensitive),
    rowCount: Number(docData.rowCount || 0),
    status: docData.status === "expired" ? "failed" : docData.status || "completed",
    progress: docData.status === "completed" ? 100 : 0,
    isBackground: docData.mode === "async",
    fileName: String(docData.fileName || "export.xlsx"),
    mimeType: String(docData.mimeType || "application/octet-stream"),
    createdAt: String(docData.createdAt || new Date().toISOString()),
    completedAt: String(docData.createdAt || new Date().toISOString())
  };
}

export async function appendAuditLogDoc(
  user: User,
  category: NonNullable<AuditLog["category"]>,
  action: AuditLog["action"],
  description: string,
  targetUserId?: string
): Promise<void> {
  const id = makeDocId("log");
  const uid = user.uid || user.id;
  const payload: Record<string, any> = {
    id,
    userId: uid,
    action,
    timestamp: serverTimestamp(),
    category,
    description: sanitizeStr(description, 600),
    userEmail: sanitizeStr(user.email, 160),
    userRole: sanitizeStr(user.role || user.requestedRole || "PENDING", 60)
  };
  if (targetUserId) {
    payload.targetUserId = sanitizeStr(targetUserId, 128);
  }
  try {
    await setDoc(doc(db, "auditLogs", id), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `auditLogs/${id}`);
  }
}

export async function logAuthAuditEvent(
  user: User,
  action: "login" | "logout" | "register",
  description?: string
): Promise<void> {
  const roleLabel = user.role || user.requestedRole || "PENDING";
  const defaultDesc =
    action === "register"
      ? `Registered new access request (${roleLabel}) for ${user.email} via ${user.authProvider}.`
      : action === "logout"
      ? `User signed out: ${user.email} (${roleLabel}).`
      : `User signed in via ${user.authProvider}: ${user.email} (${roleLabel}).`;
  await appendAuditLogDoc(user, "Auth", action, description || defaultDesc);
}

/**
 * Resolves an authenticated Firebase User against Firestore /users/{uid}.
 * 1. Reads /users/{uid} if it already exists.
 * 2. Otherwise searches /users by email to link an existing pre-saved/legacy record
 *    without duplicating or overwriting role, permissions, or status.
 * 3. Otherwise initializes pre-saved SUPER_ADMIN / ADMIN / bootstrapped owner emails,
 *    or creates a Pending request record (role: null, requestedRole, status: "Pending").
 */
export async function resolveOrCreateUserProfile(
  fbUser: FirebaseUser,
  options: {
    authProvider?: AuthProviderType;
    overrideName?: string;
    isNewRegistration?: boolean;
    requestedRole?: RequestableRole;
    updateLastLogin?: boolean;
  } = {}
): Promise<{ user: User; created: boolean }> {
  const uid = fbUser.uid;
  const rawEmail = (fbUser.email || "").trim();
  const emailLower = rawEmail.toLowerCase();
  const providerId = fbUser.providerData?.[0]?.providerId || "";
  const detectedProvider: AuthProviderType =
    options.authProvider || (providerId.includes("google") ? "google" : "password");
  const fallbackName = sanitizeStr(
    options.overrideName || fbUser.displayName || emailLower.split("@")[0] || "Operator",
    120
  );
  const userPath = `users/${uid}`;

  // 1. Direct UID lookup
  let existingSnap;
  try {
    existingSnap = await getDoc(doc(db, "users", uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (existingSnap && existingSnap.exists()) {
    const rawUser = existingSnap.data();
    if (isRecordDeleted(rawUser)) {
      throw new Error(
        "ACCOUNT_DELETED: This user account has been removed by an administrator and no longer has portal access."
      );
    }
    const mapped = mapUserSnapshot(uid, rawUser);
    if (options.updateLastLogin !== false && mapped.status === "active" && mapped.role) {
      try {
        await updateDoc(doc(db, "users", uid), {
          lastLoginAt: serverTimestamp(),
          authProvider: detectedProvider
        });
        mapped.lastLoginAt = new Date().toISOString();
        mapped.authProvider = detectedProvider;
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, userPath);
      }
    }
    return { user: mapped, created: false };
  }

  // 2. Link existing /users record by email without duplicating or overwriting role/status/permissions
  if (emailLower) {
    const candidateEmails = Array.from(new Set([emailLower, rawEmail].filter(Boolean)));
    try {
      const emailMatches = await getDocs(
        query(collection(db, "users"), where("email", "in", candidateEmails), limit(5))
      );
      const legacyDoc = emailMatches.docs.find((d) => d.id !== uid);
      if (legacyDoc) {
        const legacyData = legacyDoc.data() || {};
        if (isRecordDeleted(legacyData)) {
          throw new Error(
            "ACCOUNT_DELETED: This user account has been removed by an administrator and no longer has portal access."
          );
        }
        const rawLegacy = { ...legacyData };
        delete rawLegacy.passwordHash;
        const linkedPayload: Record<string, any> = {
          ...rawLegacy,
          id: uid,
          uid,
          email: rawLegacy.email ? String(rawLegacy.email) : emailLower,
          authProvider: detectedProvider,
          linkedLegacyId: legacyDoc.id,
          lastLoginAt: serverTimestamp()
        };
        if (linkedPayload.role === undefined) linkedPayload.role = null;
        if (!linkedPayload.createdAt) linkedPayload.createdAt = serverTimestamp();

        const batch = writeBatch(db);
        batch.set(doc(db, "users", uid), linkedPayload);
        batch.delete(doc(db, "users", legacyDoc.id));
        await batch.commit();

        const mappedLinked = mapUserSnapshot(uid, linkedPayload);
        mappedLinked.lastLoginAt = new Date().toISOString();
        return { user: mappedLinked, created: false };
      }
    } catch (err: any) {
      if (String(err?.message || "").startsWith("ACCOUNT_DELETED:")) {
        throw err;
      }
      // If email-link query fails, continue cleanly to creation rules below
    }
  }

  // 3. Provision pre-saved organization accounts or create a Pending access request
  const isBootstrapOwner =
    Boolean(fbUser.emailVerified) && emailLower === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();
  const preSavedOrgRole = PRE_SAVED_ORG_ROLES[emailLower];

  if (!options.isNewRegistration && (isBootstrapOwner || preSavedOrgRole)) {
    const assignedRole: UserRole = isBootstrapOwner ? "SUPER_ADMIN" : preSavedOrgRole;
    const preSavedDoc: Record<string, any> = {
      uid,
      name: sanitizeStr(fallbackName, 120),
      email: sanitizeStr(emailLower || `${uid}@bugspotter.in`, 160),
      role: assignedRole,
      status: "Active",
      authProvider: detectedProvider,
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp()
    };

    try {
      await setDoc(doc(db, "users", uid), preSavedDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }

    const nowIso = new Date().toISOString();
    return {
      created: true,
      user: {
        id: uid,
        uid,
        name: preSavedDoc.name,
        email: preSavedDoc.email,
        mobile: "",
        role: assignedRole,
        requestedRole: null,
        status: "active",
        authProvider: detectedProvider,
        createdAt: nowIso,
        lastLoginAt: nowIso,
        createdDate: nowIso.slice(0, 10),
        twoFactorEnabled: false
      }
    };
  }

  const requestedRole: RequestableRole = isRequestableRole(options.requestedRole)
    ? options.requestedRole
    : "CONTRIBUTOR";

  const pendingUserDoc: Record<string, any> = {
    uid,
    name: sanitizeStr(fallbackName, 120),
    email: sanitizeStr(emailLower, 160),
    role: null,
    requestedRole,
    status: "Pending",
    authProvider: detectedProvider,
    createdAt: serverTimestamp(),
    lastLoginAt: serverTimestamp()
  };

  try {
    await setDoc(doc(db, "users", uid), pendingUserDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, userPath);
  }

  const nowIso = new Date().toISOString();
  const pendingUser: User = {
    id: uid,
    uid,
    name: pendingUserDoc.name,
    email: pendingUserDoc.email,
    mobile: "",
    role: null,
    requestedRole,
    status: "pending",
    authProvider: detectedProvider,
    createdAt: nowIso,
    lastLoginAt: nowIso,
    createdDate: nowIso.slice(0, 10),
    twoFactorEnabled: false
  };

  const roleOption = REQUESTABLE_ROLES.find((r) => r.value === requestedRole);
  await logAuthAuditEvent(
    pendingUser,
    "register",
    `Submitted access request (${requestedRole}) for ${pendingUser.name} (${pendingUser.email}) via ${detectedProvider}.`
  );
  await notifySuperAdminNewAccessRequest(
    pendingUser,
    roleOption?.label || requestedRole
  );

  return {
    created: true,
    user: pendingUser
  };
}

/**
 * Registers a brand-new user via the Sign-Up form:
 * - Strictly allows ONLY CONTRIBUTOR, TEACHER, or READ_ONLY_MANAGEMENT as requestedRole
 *   (explicitly rejects SUPER_ADMIN, ADMIN, or any invalid role).
 * - Creates Firebase Auth user + /users/{uid} with role: null, requestedRole, status: "Pending".
 * - Writes Auth/register AuditLog and notifies Super Admin.
 * - Immediately signs the user out so they must await Super Admin approval.
 */
export async function registerPendingAccount(input: {
  name: string;
  email: string;
  password: string;
  requestedRole: string;
}): Promise<{ email: string; requestedRole: RequestableRole }> {
  if (!isRequestableRole(input.requestedRole)) {
    throw new Error(
      "Invalid requested role. Only Contributor, Teacher, or Read-only Management can be requested."
    );
  }
  const cleanName = sanitizeStr(input.name, 120);
  const cleanEmail = sanitizeStr(input.email, 160).toLowerCase();
  if (!cleanName || !cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("Full name and a valid email address are required.");
  }
  if (!input.password || input.password.length < 6) {
    throw new Error("Password must be at least 6 characters.");
  }

  authSignupInProgress = true;
  try {
    const cred = await registerWithEmail(cleanName, cleanEmail, input.password);
    const uid = cred.user.uid;

    // Ensure no duplicate /users record already exists for this email before writing
    try {
      const existingByEmail = await getDocs(
        query(collection(db, "users"), where("email", "==", cleanEmail), limit(2))
      );
      if (!existingByEmail.empty && existingByEmail.docs.some((d) => d.id !== uid)) {
        throw new Error(
          "An account with this email already exists in the system. Please sign in instead."
        );
      }
    } catch (err: any) {
      if (String(err?.message || "").includes("already exists")) {
        throw err;
      }
    }

    const pendingDoc: Record<string, any> = {
      uid,
      name: cleanName,
      email: cleanEmail,
      role: null,
      requestedRole: input.requestedRole,
      status: "Pending",
      authProvider: "password",
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp()
    };

    try {
      await setDoc(doc(db, "users", uid), pendingDoc);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `users/${uid}`);
    }

    const nowIso = new Date().toISOString();
    const pendingUser: User = {
      id: uid,
      uid,
      name: cleanName,
      email: cleanEmail,
      mobile: "",
      role: null,
      requestedRole: input.requestedRole,
      status: "pending",
      authProvider: "password",
      createdAt: nowIso,
      lastLoginAt: nowIso,
      createdDate: nowIso.slice(0, 10)
    };

    const roleLabel =
      REQUESTABLE_ROLES.find((r) => r.value === input.requestedRole)?.label ||
      input.requestedRole;

    await logAuthAuditEvent(
      pendingUser,
      "register",
      `New access request registered: ${cleanName} (${cleanEmail}) requested ${input.requestedRole}. Status: Pending.`
    );
    await notifySuperAdminNewAccessRequest(pendingUser, roleLabel);

    return { email: cleanEmail, requestedRole: input.requestedRole };
  } finally {
    try {
      if (auth.currentUser) {
        await logOutFirebase();
      }
    } catch {
      // ignore sign-out error during cleanup
    }
    authSignupInProgress = false;
  }
}

export async function seedWorkspaceData(uid: string, userEmail: string, force = false): Promise<void> {
  if (!force) {
    try {
      const metaSnap = await getDoc(doc(db, "meta", "seed"));
      if (metaSnap.exists() && metaSnap.data()?.seeded === true) {
        const currentVer = Number(metaSnap.data()?.version || 0);
        if (currentVer < CURRENT_DATA_VERSION) {
          // One-time non-destructive backfill for v4 Academic Attendance & Faculty Payroll defaults
          const existingFacRes = await fetchActiveDocs(
            query(collection(db, "facultyProfiles"), limit(1))
          );
          if (existingFacRes.all.length === 0) {
            const [existingCoursesRes, existingBatchesRes, existingStudentsRes] = await Promise.all([
              fetchActiveDocs(query(collection(db, "courses"), limit(50))),
              fetchActiveDocs(query(collection(db, "batches"), limit(50))),
              fetchActiveDocs(query(collection(db, "students"), limit(50)))
            ]);
            const courseIds = new Set(existingCoursesRes.active.map((d) => String(d.id)));
            const batchIds = new Set(existingBatchesRes.active.map((d) => String(d.id)));
            const studentIds = new Set(existingStudentsRes.active.map((d) => String(d.id)));

            const bf = writeBatch(db);
            for (const fac of defaultFacultyProfiles) {
              bf.set(
                doc(db, "facultyProfiles", fac.id),
                cleanOptionalFields({
                  id: fac.id,
                  name: sanitizeStr(fac.name, 120),
                  email: sanitizeStr(fac.email, 160),
                  phone: sanitizeStr(fac.phone, 40),
                  specialization: sanitizeStr(fac.specialization, 160),
                  status: fac.status,
                  salaryType: fac.salaryType,
                  baseSalary: safePaise(fac.baseSalary),
                  ratePerLecture: safePaise(fac.ratePerLecture),
                  joiningDate: sanitizeStr(fac.joiningDate, 40),
                  bankAccountOrUpi: fac.bankAccountOrUpi ? sanitizeStr(fac.bankAccountOrUpi, 160) : undefined,
                  notes: fac.notes ? sanitizeStr(fac.notes, 500) : undefined,
                  createdByUid: uid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp()
                })
              );
            }
            await bf.commit();

            const bf2 = writeBatch(db);
            for (const asg of defaultTrainerAssignments) {
              if (batchIds.has(asg.batchId) && courseIds.has(asg.courseId)) {
                bf2.set(
                  doc(db, "trainerBatchAssignments", asg.id),
                  cleanOptionalFields({
                    id: asg.id,
                    facultyId: asg.facultyId,
                    batchId: asg.batchId,
                    courseId: asg.courseId,
                    subjectRole: sanitizeStr(asg.subjectRole, 120),
                    hoursPerWeek: asg.hoursPerWeek,
                    startDate: sanitizeStr(asg.startDate, 40),
                    endDate: asg.endDate ? sanitizeStr(asg.endDate, 40) : undefined,
                    status: asg.status,
                    createdByUid: uid,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                  })
                );
              }
            }
            for (const att of defaultAttendanceSummaries) {
              if (studentIds.has(att.studentId) && batchIds.has(att.batchId) && courseIds.has(att.courseId)) {
                bf2.set(
                  doc(db, "studentAttendanceSummary", att.id),
                  cleanOptionalFields({
                    id: att.id,
                    studentId: att.studentId,
                    batchId: att.batchId,
                    courseId: att.courseId,
                    month: att.month,
                    totalClasses: att.totalClasses,
                    attendedClasses: att.attendedClasses,
                    absentClasses: att.absentClasses,
                    leaves: att.leaves,
                    attendancePercentage: att.attendancePercentage,
                    remarks: att.remarks ? sanitizeStr(att.remarks, 500) : undefined,
                    updatedBy: sanitizeStr(userEmail || att.updatedBy, 160),
                    updatedByUid: uid,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                  })
                );
              }
            }
            for (const pay of defaultTrainerPayrolls) {
              bf2.set(
                doc(db, "trainerPayroll", pay.id),
                cleanOptionalFields({
                  id: pay.id,
                  facultyId: pay.facultyId,
                  facultyName: pay.facultyName ? sanitizeStr(pay.facultyName, 120) : undefined,
                  month: pay.month,
                  salaryType: pay.salaryType,
                  baseAmount: safePaise(pay.baseAmount),
                  lecturesTaken: Number(pay.lecturesTaken || 0),
                  ratePerLecture: safePaise(pay.ratePerLecture),
                  bonus: safePaise(pay.bonus),
                  deductions: safePaise(pay.deductions),
                  advanceAdjusted: safePaise(pay.advanceAdjusted),
                  netPayable: safePaise(pay.netPayable),
                  status: pay.status,
                  remarks: pay.remarks ? sanitizeStr(pay.remarks, 500) : undefined,
                  updatedBy: sanitizeStr(userEmail || pay.updatedBy, 160),
                  updatedByUid: uid,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp()
                })
              );
            }
            bf2.update(doc(db, "meta", "seed"), {
              version: CURRENT_DATA_VERSION,
              updatedAt: serverTimestamp()
            });
            await bf2.commit();
          } else {
            await updateDoc(doc(db, "meta", "seed"), {
              version: CURRENT_DATA_VERSION,
              updatedAt: serverTimestamp()
            });
          }
        }
        return;
      }
      const existingCourses = await getDocs(query(collection(db, "courses"), limit(1)));
      if (!existingCourses.empty) {
        await setDoc(doc(db, "meta", "seed"), {
          seeded: true,
          version: CURRENT_DATA_VERSION,
          seededByUid: uid,
          seededAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        return;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, "meta/seed");
    }
  }

  // Batch 1: courses, facultyProfiles, settings, rolePermissions, expenses, notifications, auditLogs
  try {
    const b1 = writeBatch(db);
    for (const c of defaultCourses) {
      const coursePayload = {
        id: c.id,
        name: sanitizeStr(c.name, 160),
        code: sanitizeStr(c.code, 32),
        duration: sanitizeStr(c.duration, 60),
        totalFee: safePaise(c.totalFee),
        syllabus: (c.syllabus || []).slice(0, 30).map((s) => sanitizeStr(s, 200)),
        active: Boolean(c.active),
        status: c.status || "Active",
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      b1.set(doc(db, "courses", c.id), coursePayload);
      b1.set(doc(db, "courseSyllabi", c.id), {
        id: c.id,
        name: coursePayload.name,
        code: coursePayload.code,
        duration: coursePayload.duration,
        syllabus: coursePayload.syllabus,
        active: coursePayload.active,
        status: coursePayload.status,
        updatedAt: serverTimestamp()
      });
    }

    for (const fac of defaultFacultyProfiles) {
      b1.set(
        doc(db, "facultyProfiles", fac.id),
        cleanOptionalFields({
          id: fac.id,
          name: sanitizeStr(fac.name, 120),
          email: sanitizeStr(fac.email, 160),
          phone: sanitizeStr(fac.phone, 40),
          specialization: sanitizeStr(fac.specialization, 160),
          status: fac.status,
          salaryType: fac.salaryType,
          baseSalary: safePaise(fac.baseSalary),
          ratePerLecture: safePaise(fac.ratePerLecture),
          joiningDate: sanitizeStr(fac.joiningDate, 40),
          bankAccountOrUpi: fac.bankAccountOrUpi ? sanitizeStr(fac.bankAccountOrUpi, 160) : undefined,
          notes: fac.notes ? sanitizeStr(fac.notes, 500) : undefined,
          createdByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }

    b1.set(doc(db, "settings", "default"), {
      instituteName: sanitizeStr(defaultSettings.instituteName, 200),
      logoPlaceholder: sanitizeStr(defaultSettings.logoPlaceholder || "BUG SPOTTER ERP", 100),
      address: sanitizeStr(defaultSettings.address, 400),
      phone: sanitizeStr(defaultSettings.phone, 40),
      email: sanitizeStr(defaultSettings.email, 160),
      gstNumber: sanitizeStr(defaultSettings.gstNumber, 40),
      discountPolicy: sanitizeStr(defaultSettings.discountPolicy, 500),
      gracePeriodDays: Number(defaultSettings.gracePeriodDays),
      taxRate: Number(defaultSettings.taxRate),
      attendanceGreenThreshold: Number(defaultSettings.attendanceGreenThreshold ?? 85),
      attendanceAmberThreshold: Number(defaultSettings.attendanceAmberThreshold ?? 75),
      attendanceEditWindowDays: 7,
      updatedByUid: uid,
      updatedAt: serverTimestamp()
    });
    b1.set(doc(db, "settingsPublic", "teacherPolicy"), {
      attendanceEditWindowDays: 7,
      updatedByUid: uid,
      updatedAt: serverTimestamp()
    });

    for (const perm of defaultPermissions) {
      const roleDocId = perm.role.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      b1.set(doc(db, "rolePermissions", roleDocId), {
        ...perm,
        updatedAt: serverTimestamp()
      });
    }

    for (const exp of defaultExpenses) {
      b1.set(
        doc(db, "expenses", exp.id),
        cleanOptionalFields({
          id: exp.id,
          date: sanitizeStr(exp.date, 40),
          category: exp.category,
          amount: safePaise(exp.amount),
          vendor: sanitizeStr(exp.vendor, 160),
          paidTo: sanitizeStr(exp.paidTo, 160),
          description: sanitizeStr(exp.description, 500),
          paymentMethod: exp.paymentMethod,
          referenceNumber: exp.referenceNumber ? sanitizeStr(exp.referenceNumber, 120) : undefined,
          status: exp.status,
          uploadedBill: exp.uploadedBill ? sanitizeStr(exp.uploadedBill, 200) : undefined,
          addedBy: sanitizeStr(exp.addedBy || userEmail, 160),
          createdByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }

    for (const notif of defaultNotifications) {
      const msg =
        notif.id === "notif-1"
          ? "Bug Spotter ERP workspace initialized with Cloud Firestore synchronization."
          : notif.message;
      const title = notif.id === "notif-1" ? "Cloud Workspace Ready" : notif.title;
      b1.set(doc(db, "notifications", notif.id), {
        id: notif.id,
        title: sanitizeStr(title, 180),
        message: sanitizeStr(msg, 600),
        type: notif.type,
        recipientId: BROADCAST_RECIPIENT_ALL,
        role: "ALL",
        timestamp: sanitizeStr(notif.timestamp, 64),
        read: Boolean(notif.read),
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    // auditLogs is strict create-only: always generate a fresh document ID on restore/seed
    const initLogId = force ? makeDocId("log") : defaultLogs[0].id;
    b1.set(doc(db, "auditLogs", initLogId), {
      id: initLogId,
      userId: uid,
      action: force ? "Restore" : "Update",
      timestamp: serverTimestamp(),
      category: "Settings",
      description: force
        ? "Restored factory sample ERP dataset to Cloud Firestore."
        : sanitizeStr(defaultLogs[0].description, 600),
      userEmail: sanitizeStr(userEmail || "superadmin@bugspotter.in", 160),
      userRole: "SUPER_ADMIN"
    });

    await b1.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "seed/batch1");
  }

  // Batch 2: Batches
  try {
    const b2 = writeBatch(db);
    for (const batch of defaultBatches) {
      b2.set(doc(db, "batches", batch.id), {
        id: batch.id,
        name: sanitizeStr(batch.name, 160),
        courseId: batch.courseId,
        trainer: sanitizeStr(batch.trainer, 120),
        startDate: sanitizeStr(batch.startDate, 40),
        timings: sanitizeStr(batch.timings, 80),
        status: batch.status,
        maxSeats: Number(batch.maxSeats),
        filledSeats: Number(batch.filledSeats),
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }
    await b2.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "batches");
  }

  // Batch 3: Students + fee-free StudentRoster projection
  try {
    const b3 = writeBatch(db);
    for (const st of defaultStudents) {
      const studentDoc = cleanOptionalFields({
        id: st.id,
        studentIdAuto: sanitizeStr(st.studentIdAuto || "REG-2026-001", 64),
        name: sanitizeStr(st.name, 120),
        email: sanitizeStr(st.email, 160),
        phone: sanitizeStr(st.phone, 40),
        courseId: st.courseId,
        batchId: st.batchId,
        registrationDate: sanitizeStr(st.registrationDate, 40),
        status: st.status,
        notes: st.notes ? sanitizeStr(st.notes, 1000) : undefined,
        paymentScheme: st.paymentScheme,
        totalFee: safePaise(st.totalFee),
        discount: safePaise(st.discount),
        netPayable: safePaise(st.netPayable),
        documentPhotoStatus: st.documentPhotoStatus || "Pending",
        documentIdProofStatus: st.documentIdProofStatus || "Pending",
        documentAdmissionFormStatus: st.documentAdmissionFormStatus || "Pending",
        installments: st.installments || [],
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      b3.set(doc(db, "students", st.id), studentDoc);
      b3.set(
        doc(db, "studentRoster", st.id),
        cleanOptionalFields({
          id: st.id,
          studentIdAuto: studentDoc.studentIdAuto,
          name: studentDoc.name,
          email: studentDoc.email,
          phone: studentDoc.phone,
          courseId: studentDoc.courseId,
          batchId: studentDoc.batchId,
          status: studentDoc.status,
          registrationDate: studentDoc.registrationDate,
          updatedAt: serverTimestamp()
        })
      );
    }
    await b3.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "students");
  }

  // Batch 4: Payments
  try {
    const b4 = writeBatch(db);
    for (const pay of defaultPayments) {
      b4.set(
        doc(db, "payments", pay.id),
        cleanOptionalFields({
          id: pay.id,
          studentId: pay.studentId,
          studentName: sanitizeStr(pay.studentName, 120),
          courseName: sanitizeStr(pay.courseName, 160),
          amountPaid: safePaise(pay.amountPaid),
          paymentDate: sanitizeStr(pay.paymentDate, 40),
          paymentMethod: pay.paymentMethod,
          receiptNumber: sanitizeStr(pay.receiptNumber, 64),
          transactionId: pay.transactionId ? sanitizeStr(pay.transactionId, 120) : undefined,
          notes: pay.notes ? sanitizeStr(pay.notes, 500) : undefined,
          collectedByUid: uid,
          createdAt: serverTimestamp()
        })
      );
    }
    await b4.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "payments");
  }

  // Batch 5: Attendance Summaries, Trainer Assignments, Trainer Payroll, + Meta sentinel
  try {
    const b5 = writeBatch(db);
    for (const att of defaultAttendanceSummaries) {
      b5.set(
        doc(db, "studentAttendanceSummary", att.id),
        cleanOptionalFields({
          id: att.id,
          studentId: att.studentId,
          batchId: att.batchId,
          courseId: att.courseId,
          month: att.month,
          totalClasses: att.totalClasses,
          attendedClasses: att.attendedClasses,
          absentClasses: att.absentClasses,
          leaves: att.leaves,
          attendancePercentage: att.attendancePercentage,
          remarks: att.remarks ? sanitizeStr(att.remarks, 500) : undefined,
          updatedBy: sanitizeStr(userEmail || att.updatedBy, 160),
          updatedByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }

    for (const asg of defaultTrainerAssignments) {
      b5.set(
        doc(db, "trainerBatchAssignments", asg.id),
        cleanOptionalFields({
          id: asg.id,
          facultyId: asg.facultyId,
          batchId: asg.batchId,
          courseId: asg.courseId,
          subjectRole: sanitizeStr(asg.subjectRole, 120),
          hoursPerWeek: asg.hoursPerWeek,
          startDate: sanitizeStr(asg.startDate, 40),
          endDate: asg.endDate ? sanitizeStr(asg.endDate, 40) : undefined,
          status: asg.status,
          createdByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }

    for (const pay of defaultTrainerPayrolls) {
      b5.set(
        doc(db, "trainerPayroll", pay.id),
        cleanOptionalFields({
          id: pay.id,
          facultyId: pay.facultyId,
          facultyName: pay.facultyName ? sanitizeStr(pay.facultyName, 120) : undefined,
          month: pay.month,
          salaryType: pay.salaryType,
          baseAmount: safePaise(pay.baseAmount),
          lecturesTaken: Number(pay.lecturesTaken || 0),
          ratePerLecture: safePaise(pay.ratePerLecture),
          bonus: safePaise(pay.bonus),
          deductions: safePaise(pay.deductions),
          advanceAdjusted: safePaise(pay.advanceAdjusted),
          netPayable: safePaise(pay.netPayable),
          status: pay.status,
          remarks: pay.remarks ? sanitizeStr(pay.remarks, 500) : undefined,
          updatedBy: sanitizeStr(userEmail || pay.updatedBy, 160),
          updatedByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }

    b5.set(doc(db, "meta", "seed"), {
      seeded: true,
      version: CURRENT_DATA_VERSION,
      seededByUid: uid,
      seededAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await b5.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, "seed/batch5");
  }
}

export function mapTeacherDocSnapshot(id: string, data: any): TeacherProfile {
  return {
    id,
    uid: String(data.uid || id),
    name: String(data.name || ""),
    email: String(data.email || ""),
    phone: String(data.phone || ""),
    qualification: String(data.qualification || ""),
    skills: Array.isArray(data.skills) ? data.skills.map((s: any) => String(s)) : [],
    experienceYears: Number(data.experienceYears || 0),
    experienceSummary: data.experienceSummary ? String(data.experienceSummary) : "",
    photoUrl: data.photoUrl ? String(data.photoUrl) : "",
    resumeUrl: data.resumeUrl ? String(data.resumeUrl) : "",
    resumeFileName: data.resumeFileName ? String(data.resumeFileName) : "",
    address: data.address ? String(data.address) : "",
    bankAccountOrUpi: data.bankAccountOrUpi ? String(data.bankAccountOrUpi) : "",
    approvalStatus:
      data.approvalStatus === "Approved" || data.approvalStatus === "Rejected"
        ? data.approvalStatus
        : "Pending",
    active: Boolean(data.active),
    assignedBatchIds: Array.isArray(data.assignedBatchIds)
      ? data.assignedBatchIds.map((b: any) => String(b))
      : [],
    facultyProfileId: data.facultyProfileId ? String(data.facultyProfileId) : undefined,
    inviteId: data.inviteId ? String(data.inviteId) : undefined,
    rejectionReason: data.rejectionReason ? String(data.rejectionReason) : undefined,
    salaryType: data.salaryType || undefined,
    baseSalary: data.baseSalary !== undefined ? safePaise(data.baseSalary) : undefined,
    ratePerLecture: data.ratePerLecture !== undefined ? safePaise(data.ratePerLecture) : undefined,
    approvedByUid: data.approvedByUid ? String(data.approvedByUid) : undefined,
    approvedAt: data.approvedAt ? toIsoTimestamp(data.approvedAt) : undefined,
    createdAt: toIsoTimestamp(data.createdAt),
    updatedAt: toIsoTimestamp(data.updatedAt),
    ...(data.isDeleted !== undefined ? { isDeleted: Boolean(data.isDeleted) } : {}),
    ...(data.deletedAt ? { deletedAt: toIsoTimestamp(data.deletedAt) } : {}),
    ...(data.deletedBy ? { deletedBy: String(data.deletedBy) } : {}),
    ...(data.deletedByRole ? { deletedByRole: String(data.deletedByRole) } : {}),
    ...(data.deleteReason ? { deleteReason: String(data.deleteReason) } : {}),
    ...(data.expiresAt ? { expiresAt: toIsoTimestamp(data.expiresAt) } : {}),
    ...(data.originalCollection ? { originalCollection: String(data.originalCollection) } : {})
  };
}

export async function loadErpWorkspace(user: User): Promise<ErpWorkspaceState> {
  if (!user.role || normalizeAccountStatus(user.status) !== "active") {
    throw new Error("ACCOUNT_INACTIVE: Your account must be active with an assigned role to load ERP data.");
  }
  const activeRole: UserRole = user.role;
  const uid = user.uid || user.id;
  const isAdminOrSuper = activeRole === "SUPER_ADMIN" || activeRole === "ADMIN";

  // Centralized active-record query helper (excludes isDeleted === true everywhere)
  async function safeListActive<T extends object>(
    colName: string,
    qRef: any
  ): Promise<T[]> {
    try {
      const { active } = await fetchActiveDocs<T>(qRef);
      return active;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
  }

  // STRICT ROLE ISOLATION FOR TEACHER:
  // Never query /students, /courses, /payments, /expenses, /trainerPayroll, /facultyProfiles,
  // /settings, /users, /auditLogs, /studentAttendanceSummary, or list /teachers.
  // Teachers CAN read ONLY their own /notifications (recipientId == uid) and /notificationPreferences/{uid}.
  if (user.role === "TEACHER") {
    let teacherProfile: TeacherProfile | null = null;
    try {
      const tSnap = await getDoc(doc(db, "teachers", uid));
      if (tSnap.exists()) {
        if (isRecordDeleted(tSnap.data())) {
          throw new Error(
            "ACCOUNT_DELETED: Your trainer profile has been removed by an administrator and portal access is revoked."
          );
        }
        teacherProfile = mapTeacherDocSnapshot(tSnap.id, tSnap.data());
      }
    } catch (err: any) {
      if (String(err?.message || "").startsWith("ACCOUNT_DELETED:")) {
        throw err;
      }
      handleFirestoreError(err, OperationType.GET, `teachers/${uid}`);
    }

    const assignedBatchIds = (teacherProfile?.assignedBatchIds || []).slice(0, 30);

    const [rawAssignments, courseSyllabi, policySnap, ownNotifs, ownPrefSnap] = await Promise.all([
      safeListActive<any>(
        "batchAssignments",
        query(collection(db, "batchAssignments"), where("teacherId", "==", uid), limit(60))
      ),
      safeListActive<CourseSyllabusItem>(
        "courseSyllabi",
        query(collection(db, "courseSyllabi"), limit(200))
      ),
      getDoc(doc(db, "settingsPublic", "teacherPolicy")).catch(() => null),
      safeListActive<Notification>(
        "notifications",
        query(collection(db, "notifications"), where("recipientId", "==", uid), limit(150))
      ).catch(() => []),
      getDoc(doc(db, "notificationPreferences", uid)).catch(() => null)
    ]);

    const sortedOwnNotifs = [...ownNotifs].sort((a, b) =>
      String(b.timestamp || toIsoTimestamp(b.createdAt)).localeCompare(
        String(a.timestamp || toIsoTimestamp(a.createdAt))
      )
    );
    const teacherNotificationPref = mergeNotificationPreferences(
      ownPrefSnap?.exists() ? (ownPrefSnap.data() as Partial<NotificationPreference>) : null,
      uid
    );

    const batchAssignments: BatchAssignment[] = rawAssignments.map((a) => ({
      id: String(a.id),
      teacherId: String(a.teacherId),
      teacherName: String(a.teacherName || ""),
      batchId: String(a.batchId),
      batchName: String(a.batchName || ""),
      courseId: String(a.courseId || ""),
      subjectRole: String(a.subjectRole || "Lead Instructor"),
      hoursPerWeek: a.hoursPerWeek !== undefined ? Number(a.hoursPerWeek) : undefined,
      startDate: String(a.startDate || ""),
      endDate: a.endDate ? String(a.endDate) : "",
      status: a.status === "Completed" ? "Completed" : "Active",
      createdByUid: String(a.createdByUid || "")
    }));

    // Fetch ONLY assigned batches (excluding soft-deleted) and ONLY active studentRoster docs inside assignedBatchIds
    const batchDocs = await Promise.all(
      assignedBatchIds.map((bId) =>
        getDoc(doc(db, "batches", bId)).catch((err) => {
          handleFirestoreError(err, OperationType.GET, `batches/${bId}`);
        })
      )
    );
    const assignedBatches: Batch[] = batchDocs
      .filter(
        (snap): snap is NonNullable<typeof snap> =>
          Boolean(snap && snap.exists() && !isRecordDeleted(snap.data()))
      )
      .map((snap) => ({ ...(snap.data() as object), id: snap.id } as Batch));

    const rosterArrays = await Promise.all(
      assignedBatches.map((b) =>
        safeListActive<StudentRosterItem>(
          "studentRoster",
          query(collection(db, "studentRoster"), where("batchId", "==", b.id), limit(300))
        )
      )
    );
    const studentRoster = rosterArrays.flat();

    const assignedCourseIds = new Set(assignedBatches.map((b) => b.courseId));
    const scopedCourseSyllabi = courseSyllabi.filter((c) => assignedCourseIds.has(c.id));

    const teacherPublicPolicy: TeacherPublicPolicy = policySnap?.exists()
      ? {
          attendanceEditWindowDays: Number(policySnap.data()?.attendanceEditWindowDays ?? 7),
          updatedByUid: policySnap.data()?.updatedByUid
        }
      : { attendanceEditWindowDays: 7 };

    return {
      courses: [],
      batches: assignedBatches,
      students: [],
      expenses: [],
      payments: [],
      settings: null,
      logs: [],
      notifications: sortedOwnNotifs,
      notificationRules: [],
      notificationTemplates: [],
      notificationPreferences: teacherNotificationPref,
      notificationLogs: [],
      users: [user],
      permissionsMatrix: defaultPermissions,
      exportHistory: [],
      attendanceSummaries: [],
      facultyProfiles: [],
      trainerAssignments: [],
      trainerPayrolls: [],
      teacherProfile,
      teachers: teacherProfile ? [teacherProfile] : [],
      teacherInvites: [],
      batchAssignments,
      studentRoster,
      courseSyllabi: scopedCourseSyllabi,
      teacherPublicPolicy
    };
  }

  const [
    courses,
    batches,
    students,
    expenses,
    payments,
    rawNotifications,
    permissionsMatrix,
    settingsSnap,
    prefSnap
  ] = await Promise.all([
    safeListActive<Course>("courses", query(collection(db, "courses"), limit(200))),
    safeListActive<Batch>("batches", query(collection(db, "batches"), limit(200))),
    safeListActive<Student>("students", query(collection(db, "students"), limit(500))),
    safeListActive<Expense>(
      "expenses",
      query(collection(db, "expenses"), orderBy("date", "desc"), limit(500))
    ),
    safeListActive<FeePayment>(
      "payments",
      query(collection(db, "payments"), orderBy("createdAt", "desc"), limit(500))
    ),
    safeListActive<Notification>(
      "notifications",
      query(
        collection(db, "notifications"),
        where("recipientId", "in", getAllowedNotificationRecipientIds(uid, activeRole)),
        limit(250)
      )
    ),
    safeListActive<RolePermissions>("rolePermissions", query(collection(db, "rolePermissions"), limit(20))),
    getDoc(doc(db, "settings", "default")).catch((err) =>
      handleFirestoreError(err, OperationType.GET, "settings/default")
    ),
    getDoc(doc(db, "notificationPreferences", uid)).catch(() => null)
  ]);

  const notifications = rawNotifications
    .filter((n) => canUserReadNotification(n, uid, activeRole))
    .sort((a, b) =>
      String(b.timestamp || toIsoTimestamp(b.createdAt)).localeCompare(
        String(a.timestamp || toIsoTimestamp(a.createdAt))
      )
    );
  const notificationPreferences = mergeNotificationPreferences(
    prefSnap?.exists() ? (prefSnap.data() as Partial<NotificationPreference>) : null,
    uid
  );

  // Ensure fee-free studentRoster & courseSyllabi projections exist for existing pre-teacher data
  if (isAdminOrSuper || user.role === "CONTRIBUTOR") {
    try {
      const [rosterCheck, syllabiCheck] = await Promise.all([
        getDocs(query(collection(db, "studentRoster"), limit(1))),
        getDocs(query(collection(db, "courseSyllabi"), limit(1)))
      ]);
      if ((rosterCheck.empty && students.length > 0) || (syllabiCheck.empty && courses.length > 0)) {
        const bf = writeBatch(db);
        if (rosterCheck.empty) {
          for (const st of students.slice(0, 350)) {
            bf.set(
              doc(db, "studentRoster", st.id),
              cleanOptionalFields({
                id: st.id,
                studentIdAuto: st.studentIdAuto ? sanitizeStr(st.studentIdAuto, 64) : undefined,
                name: sanitizeStr(st.name, 120),
                email: sanitizeStr(st.email, 160),
                phone: sanitizeStr(st.phone, 40),
                courseId: st.courseId,
                batchId: st.batchId,
                status: st.status,
                registrationDate: sanitizeStr(st.registrationDate, 40),
                updatedAt: serverTimestamp()
              })
            );
          }
        }
        if (syllabiCheck.empty) {
          for (const c of courses.slice(0, 100)) {
            bf.set(doc(db, "courseSyllabi", c.id), {
              id: c.id,
              name: sanitizeStr(c.name, 160),
              code: sanitizeStr(c.code, 32),
              duration: sanitizeStr(c.duration, 60),
              syllabus: (c.syllabus || []).slice(0, 30).map((s) => sanitizeStr(s, 200)),
              active: Boolean(c.active),
              status: c.status || "Active",
              updatedAt: serverTimestamp()
            });
          }
        }
        await bf.commit();
      }
    } catch {
      // Non-fatal projection backfill
    }
  }

  // Firestore rules allow SUPER_ADMIN/ADMIN to list all auditLogs; others can list only their own
  const rawLogs = await safeListActive<any>(
    "auditLogs",
    isAdminOrSuper
      ? query(collection(db, "auditLogs"), orderBy("timestamp", "desc"), limit(200))
      : query(collection(db, "auditLogs"), where("userId", "==", uid), limit(100))
  );

  const logs: AuditLog[] = rawLogs
    .map((l) => ({
      id: String(l.id),
      userId: String(l.userId || l.actorUid || ""),
      action: l.action || "Update",
      timestamp: toIsoTimestamp(l.timestamp || l.createdAt),
      category: l.category || "Auth",
      description: String(l.description || l.action || ""),
      userEmail: String(l.userEmail || ""),
      userRole: l.userRole ? String(l.userRole) : "",
      targetUserId: l.targetUserId ? String(l.targetUserId) : undefined
    }))
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0));

  let usersList: User[] = [user];
  if (isAdminOrSuper) {
    try {
      const res = await fetchActiveDocs<User>(
        query(collection(db, "users"), limit(200)),
        (id, raw) => mapUserSnapshot(id, raw)
      );
      usersList = res.active;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, "users");
    }
  }

  let exportHistory: ExportHistoryRecord[] = [];
  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN" || user.role === "CONTRIBUTOR") {
    const rawExports = await safeListActive<any>(
      "exportHistory",
      isAdminOrSuper
        ? query(collection(db, "exportHistory"), orderBy("serverCreatedAt", "desc"), limit(100))
        : query(collection(db, "exportHistory"), where("requestedByUid", "==", uid), limit(100))
    );
    exportHistory = rawExports.map(mapExportDocToRecord);
  }

  let attendanceSummaries: StudentAttendanceSummary[] = [];
  let facultyProfiles: FacultyProfile[] = [];
  let trainerAssignments: TrainerBatchAssignment[] = [];
  let trainerPayrolls: TrainerPayroll[] = [];
  let teachers: TeacherProfile[] = [];
  let teacherInvites: TeacherInvite[] = [];
  let batchAssignments: BatchAssignment[] = [];

  if (isAdminOrSuper || user.role === "READ_ONLY_MANAGEMENT") {
    const [rawAtt, rawFac, rawAsg, rawPay, rawBatchAsg] = await Promise.all([
      safeListActive<any>("studentAttendanceSummary", query(collection(db, "studentAttendanceSummary"), limit(500))),
      safeListActive<any>("facultyProfiles", query(collection(db, "facultyProfiles"), limit(200))),
      safeListActive<any>("trainerBatchAssignments", query(collection(db, "trainerBatchAssignments"), limit(500))),
      safeListActive<any>("trainerPayroll", query(collection(db, "trainerPayroll"), limit(500))),
      safeListActive<any>("batchAssignments", query(collection(db, "batchAssignments"), limit(500)))
    ]);

    if (isAdminOrSuper) {
      const [rawTeachers, rawInvites] = await Promise.all([
        safeListActive<any>("teachers", query(collection(db, "teachers"), limit(300))),
        safeListActive<any>("teacherInvites", query(collection(db, "teacherInvites"), limit(200)))
      ]);
      teachers = rawTeachers
        .map((t) => mapTeacherDocSnapshot(t.id, t))
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      teacherInvites = rawInvites
        .map((inv) => ({
          id: String(inv.id),
          email: String(inv.email || ""),
          name: String(inv.name || ""),
          inviteToken: String(inv.inviteToken || ""),
          invitedByUid: String(inv.invitedByUid || ""),
          invitedByName: inv.invitedByName ? String(inv.invitedByName) : "",
          status: (inv.status === "Accepted" || inv.status === "Revoked" ? inv.status : "Pending") as TeacherInvite["status"],
          acceptedByUid: inv.acceptedByUid ? String(inv.acceptedByUid) : undefined,
          acceptedAt: inv.acceptedAt ? toIsoTimestamp(inv.acceptedAt) : undefined,
          createdAt: toIsoTimestamp(inv.createdAt),
          updatedAt: toIsoTimestamp(inv.updatedAt)
        }))
        .sort((a, b) => (String(a.createdAt) < String(b.createdAt) ? 1 : -1));
    }

    batchAssignments = rawBatchAsg.map((a) => ({
      id: String(a.id),
      teacherId: String(a.teacherId),
      teacherName: String(a.teacherName || ""),
      batchId: String(a.batchId),
      batchName: String(a.batchName || ""),
      courseId: String(a.courseId || ""),
      subjectRole: String(a.subjectRole || "Lead Instructor"),
      hoursPerWeek: a.hoursPerWeek !== undefined ? Number(a.hoursPerWeek) : undefined,
      startDate: String(a.startDate || ""),
      endDate: a.endDate ? String(a.endDate) : "",
      status: a.status === "Completed" ? "Completed" : "Active",
      createdByUid: String(a.createdByUid || "")
    }));

    attendanceSummaries = rawAtt.map((a) => ({
      id: String(a.id),
      studentId: String(a.studentId),
      batchId: String(a.batchId),
      courseId: String(a.courseId),
      month: String(a.month),
      totalClasses: Number(a.totalClasses || 0),
      attendedClasses: Number(a.attendedClasses || 0),
      absentClasses: Number(a.absentClasses || 0),
      leaves: Number(a.leaves || 0),
      attendancePercentage: Number(a.attendancePercentage || 0),
      remarks: a.remarks ? String(a.remarks) : "",
      updatedBy: String(a.updatedBy || ""),
      updatedByUid: a.updatedByUid ? String(a.updatedByUid) : undefined,
      updatedAt: toIsoTimestamp(a.updatedAt)
    }));

    facultyProfiles = rawFac.map((f) => ({
      id: String(f.id),
      name: String(f.name || ""),
      email: String(f.email || ""),
      phone: String(f.phone || ""),
      specialization: String(f.specialization || ""),
      status: f.status === "Inactive" ? "Inactive" : "Active",
      salaryType: f.salaryType || "Fixed Monthly",
      baseSalary: safePaise(f.baseSalary),
      ratePerLecture: safePaise(f.ratePerLecture),
      joiningDate: String(f.joiningDate || ""),
      bankAccountOrUpi: f.bankAccountOrUpi ? String(f.bankAccountOrUpi) : "",
      notes: f.notes ? String(f.notes) : "",
      createdByUid: f.createdByUid ? String(f.createdByUid) : undefined
    }));

    trainerAssignments = rawAsg.map((a) => ({
      id: String(a.id),
      facultyId: String(a.facultyId),
      batchId: String(a.batchId),
      courseId: String(a.courseId),
      subjectRole: String(a.subjectRole || "Lead Instructor"),
      hoursPerWeek: a.hoursPerWeek !== undefined ? Number(a.hoursPerWeek) : undefined,
      startDate: String(a.startDate || ""),
      endDate: a.endDate ? String(a.endDate) : "",
      status: a.status === "Completed" ? "Completed" : "Active",
      createdByUid: a.createdByUid ? String(a.createdByUid) : undefined
    }));

    trainerPayrolls = rawPay.map((p) => ({
      id: String(p.id),
      facultyId: String(p.facultyId),
      facultyName: p.facultyName ? String(p.facultyName) : undefined,
      month: String(p.month || ""),
      salaryType: p.salaryType || "Fixed Monthly",
      baseAmount: safePaise(p.baseAmount),
      lecturesTaken: Number(p.lecturesTaken || 0),
      ratePerLecture: safePaise(p.ratePerLecture),
      bonus: safePaise(p.bonus),
      deductions: safePaise(p.deductions),
      advanceAdjusted: safePaise(p.advanceAdjusted),
      netPayable: safePaise(p.netPayable),
      status: p.status === "Paid" ? "Paid" : "Pending",
      paymentDate: p.paymentDate ? String(p.paymentDate) : "",
      paymentMode: p.paymentMode || undefined,
      transactionRef: p.transactionRef ? String(p.transactionRef) : "",
      remarks: p.remarks ? String(p.remarks) : "",
      linkedExpenseId: p.linkedExpenseId ? String(p.linkedExpenseId) : undefined,
      updatedBy: String(p.updatedBy || ""),
      updatedByUid: p.updatedByUid ? String(p.updatedByUid) : undefined,
      updatedAt: toIsoTimestamp(p.updatedAt)
    }));
  }

  let notificationRules: NotificationRule[] = [];
  let notificationTemplates: NotificationTemplate[] = [];
  let notificationLogs: NotificationLog[] = [];

  if (isAdminOrSuper) {
    const [rawRules, rawTemplates, rawNotifLogs] = await Promise.all([
      safeListActive<NotificationRule>("notificationRules", query(collection(db, "notificationRules"), limit(100))).catch(() => []),
      safeListActive<NotificationTemplate>("notificationTemplates", query(collection(db, "notificationTemplates"), limit(100))).catch(() => []),
      safeListActive<NotificationLog>(
        "notificationLogs",
        query(collection(db, "notificationLogs"), orderBy("createdAt", "desc"), limit(250))
      ).catch(() => [])
    ]);

    notificationRules = mergeNotificationRulesWithDefaults(rawRules);
    notificationTemplates = mergeNotificationTemplatesWithDefaults(rawTemplates);
    notificationLogs = rawNotifLogs
      .filter(
        (l) =>
          user.role === "SUPER_ADMIN" ||
          (l.ruleId !== "rule-superadmin-monthly-digest" &&
            l.ruleId !== "rule-superadmin-yearly-digest")
      )
      .map((l) => ({
        ...l,
        createdAt: l.createdAt ? toIsoTimestamp(l.createdAt) : "",
        sentAt: l.sentAt ? toIsoTimestamp(l.sentAt) : undefined,
        updatedAt: l.updatedAt ? toIsoTimestamp(l.updatedAt) : ""
      }));
  }

  const rawSettings = settingsSnap.exists()
    ? (settingsSnap.data() as InstituteSettings)
    : defaultSettings;

  const greenThreshold = Math.min(100, Math.max(1, Number(rawSettings.attendanceGreenThreshold ?? 85)));
  const amberThreshold = Math.min(greenThreshold, Math.max(0, Number(rawSettings.attendanceAmberThreshold ?? 75)));
  const editWindowDays = Math.min(365, Math.max(0, Number(rawSettings.attendanceEditWindowDays ?? 7)));
  const retentionDays = clampRetentionDays(rawSettings.recycleBinRetentionDays ?? DEFAULT_RETENTION_DAYS);
  const settings: InstituteSettings = {
    ...rawSettings,
    attendanceGreenThreshold: greenThreshold,
    attendanceAmberThreshold: amberThreshold,
    attendanceEditWindowDays: editWindowDays,
    recycleBinRetentionDays: retentionDays,
    notificationsEnabled: rawSettings.notificationsEnabled ?? true,
    notificationSendHourIst: Number(rawSettings.notificationSendHourIst ?? DEFAULT_NOTIFICATION_SEND_HOUR_IST),
    quietHoursStart: rawSettings.quietHoursStart || DEFAULT_QUIET_HOURS_START,
    quietHoursEnd: rawSettings.quietHoursEnd || DEFAULT_QUIET_HOURS_END,
    dailySmsCap: Number(rawSettings.dailySmsCap ?? DEFAULT_DAILY_SMS_CAP),
    monthlySmsCount: Number(rawSettings.monthlySmsCount ?? 0),
    monthlySmsMonth: rawSettings.monthlySmsMonth || new Date().toISOString().slice(0, 7),
    dailySmsCount: Number(rawSettings.dailySmsCount ?? 0),
    dailySmsDate: rawSettings.dailySmsDate || new Date().toISOString().slice(0, 10),
    emailAlertsEnabled: rawSettings.emailAlertsEnabled ?? true,
    emailProvider: rawSettings.emailProvider || "disabled",
    emailFromAddress: rawSettings.emailFromAddress || rawSettings.email || "noreply@bugspotter.in",
    smsAlertsEnabled: rawSettings.smsAlertsEnabled ?? true,
    smsProvider: rawSettings.smsProvider || "disabled",
    smsSenderId: rawSettings.smsSenderId || "BUGSPT",
    smsDltEntityId: rawSettings.smsDltEntityId || "",
    whatsappAlertsEnabled: rawSettings.whatsappAlertsEnabled ?? false
  };

  return {
    courses,
    batches,
    students: sortStudents(students, "admissionDate", "desc"),
    expenses,
    payments,
    settings,
    logs,
    notifications,
    notificationRules,
    notificationTemplates,
    notificationPreferences,
    notificationLogs,
    users: usersList,
    permissionsMatrix: permissionsMatrix.length > 0 ? permissionsMatrix : defaultPermissions,
    exportHistory,
    attendanceSummaries,
    facultyProfiles,
    trainerAssignments,
    trainerPayrolls,
    teacherProfile: null,
    teachers,
    teacherInvites,
    batchAssignments,
    studentRoster: [],
    courseSyllabi: [],
    teacherPublicPolicy: { attendanceEditWindowDays: editWindowDays }
  };
}

export async function createNotificationDoc(
  user: User,
  title: string,
  message: string,
  type: Notification["type"],
  extras?: {
    category?: NotificationCategory;
    priority?: NotificationPriority;
    recipientId?: string;
    recipientEmail?: string;
    role?: Notification["role"];
    link?: Notification["link"];
    channels?: NotificationChannel[];
    status?: NotificationDeliveryStatus;
    dedupeKey?: string;
    ruleId?: string;
  }
): Promise<string> {
  const id = makeDocId("notif");
  const uid = user.uid || user.id;
  const fallbackBroadcastRecipient =
    extras?.role === "SUPER_ADMIN"
      ? BROADCAST_RECIPIENT_SUPER_ADMIN
      : extras?.role === "ADMIN"
      ? BROADCAST_RECIPIENT_ADMIN
      : extras?.role === "ALL"
      ? BROADCAST_RECIPIENT_ALL
      : undefined;
  const resolvedRecipientId = extras?.recipientId || fallbackBroadcastRecipient;
  try {
    await setDoc(
      doc(db, "notifications", id),
      cleanOptionalFields({
        id,
        title: sanitizeStr(title, 180),
        message: sanitizeStr(message, 600),
        type,
        category: extras?.category || "System",
        priority: extras?.priority || (type === "warning" ? "high" : "normal"),
        recipientId: resolvedRecipientId,
        recipientEmail: extras?.recipientEmail ? sanitizeStr(extras.recipientEmail, 160) : undefined,
        role: extras?.role,
        link: extras?.link,
        channels: extras?.channels || ["in_app"],
        status: extras?.status || "sent",
        timestamp: new Date().toISOString(),
        read: false,
        dedupeKey: extras?.dedupeKey ? sanitizeStr(extras.dedupeKey, 180) : undefined,
        ruleId: extras?.ruleId,
        actorUid: uid,
        actorName: sanitizeStr(user.name || user.email, 120),
        actorRole: sanitizeStr(user.role || "PENDING", 60),
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
  return id;
}

export async function markNotificationReadDoc(
  user: User,
  notification: Notification
): Promise<void> {
  if (notification.read) return;
  const uid = user.uid || user.id;
  const activeRole = normalizeNullableRole(user.role) || "CONTRIBUTOR";
  const allowedIds = new Set(getAllowedNotificationRecipientIds(uid, activeRole));
  const isAllowedTarget =
    notification.recipientId === uid ||
    Boolean(notification.recipientId && allowedIds.has(notification.recipientId));
  const isAdmin = activeRole === "SUPER_ADMIN" || activeRole === "ADMIN";
  if (!isAllowedTarget && !(isAdmin && !notification.recipientId)) return;

  try {
    await updateDoc(doc(db, "notifications", notification.id), {
      read: true,
      readAt: new Date().toISOString(),
      status: "read",
      updatedAt: serverTimestamp()
    });
    if (isAdmin) {
      const logSnap = await getDocs(
        query(collection(db, "notificationLogs"), where("notificationId", "==", notification.id), limit(10))
      ).catch(() => null);
      if (logSnap && !logSnap.empty) {
        const logBatch = writeBatch(db);
        let updatedLogs = 0;
        for (const lDoc of logSnap.docs) {
          const lData = lDoc.data() as NotificationLog;
          if (lData.channel === "in_app" && lData.status === "sent") {
            logBatch.update(lDoc.ref, { status: "read", updatedAt: serverTimestamp() });
            updatedLogs++;
          }
        }
        if (updatedLogs > 0) {
          await logBatch.commit().catch(() => {});
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notification.id}`);
  }
}

export async function markNotificationUnreadDoc(
  user: User,
  notification: Notification
): Promise<void> {
  if (!notification.read) return;
  const uid = user.uid || user.id;
  const activeRole = normalizeNullableRole(user.role) || "CONTRIBUTOR";
  const allowedIds = new Set(getAllowedNotificationRecipientIds(uid, activeRole));
  const isAllowedTarget =
    notification.recipientId === uid ||
    Boolean(notification.recipientId && allowedIds.has(notification.recipientId));
  const isAdmin = activeRole === "SUPER_ADMIN" || activeRole === "ADMIN";
  if (!isAllowedTarget && !(isAdmin && !notification.recipientId)) return;

  try {
    await updateDoc(doc(db, "notifications", notification.id), {
      read: false,
      readAt: null,
      status: "sent",
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notification.id}`);
  }
}

export async function markAllNotificationsReadDocs(
  user: User,
  notifications: Notification[]
): Promise<void> {
  const uid = user.uid || user.id;
  const activeRole = normalizeNullableRole(user.role) || "CONTRIBUTOR";
  const unread = notifications.filter(
    (n) => !n.read && canUserReadNotification(n, uid, activeRole)
  );
  if (unread.length === 0) return;
  const readAt = new Date().toISOString();
  try {
    const batch = writeBatch(db);
    for (const n of unread) {
      batch.update(doc(db, "notifications", n.id), {
        read: true,
        readAt,
        status: "read",
        updatedAt: serverTimestamp()
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, "notifications");
  }
}

export async function deleteOrDismissNotificationsDoc(
  user: User,
  notifications: Notification[]
): Promise<{ deletedCount: number; dismissedCount: number }> {
  const uid = user.uid || user.id;
  const activeRole = normalizeNullableRole(user.role) || "CONTRIBUTOR";
  const isSuperAdmin = activeRole === "SUPER_ADMIN";
  let deletedCount = 0;
  let dismissedCount = 0;

  for (const notif of notifications) {
    if (!notif?.id || !canUserReadNotification(notif, uid, activeRole)) continue;
    const isPersonalOwner = notif.recipientId === uid;
    try {
      if (isPersonalOwner || isSuperAdmin) {
        await deleteDoc(doc(db, "notifications", notif.id));
        deletedCount++;
      } else {
        await updateDoc(doc(db, "notifications", notif.id), {
          dismissedBy: arrayUnion(uid),
          updatedAt: serverTimestamp()
        });
        dismissedCount++;
      }
    } catch (err) {
      handleFirestoreError(
        err,
        isPersonalOwner || isSuperAdmin ? OperationType.DELETE : OperationType.UPDATE,
        `notifications/${notif.id}`
      );
    }
  }

  return { deletedCount, dismissedCount };
}

export async function saveNotificationPreferencesDoc(
  user: User,
  prefs: NotificationPreference
): Promise<NotificationPreference> {
  const uid = user.uid || user.id;
  const normalized = mergeNotificationPreferences(prefs, uid);
  try {
    await setDoc(doc(db, "notificationPreferences", uid), {
      uid,
      inAppEnabled: true,
      emailEnabled: Boolean(normalized.emailEnabled),
      smsEnabled: Boolean(normalized.smsEnabled),
      categories: normalized.categories,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notificationPreferences/${uid}`);
  }
  await appendAuditLogDoc(
    user,
    "Notifications",
    "Update",
    `Updated personal notification channel preferences for ${user.email}.`
  );
  return normalized;
}

export async function saveNotificationRuleDoc(
  user: User,
  rule: NotificationRule
): Promise<void> {
  if (user.role !== "SUPER_ADMIN") {
    throw new Error("Only SUPER_ADMIN can modify notification rules.");
  }
  const uid = user.uid || user.id;
  try {
    await setDoc(
      doc(db, "notificationRules", rule.id),
      cleanOptionalFields({
        id: rule.id,
        eventKey: sanitizeStr(rule.eventKey, 128),
        name: sanitizeStr(rule.name, 160),
        description: rule.description ? sanitizeStr(rule.description, 400) : undefined,
        category: rule.category,
        recipientRoles: rule.recipientRoles.slice(0, 10),
        triggerType: rule.triggerType,
        scheduleCron: rule.scheduleCron ? sanitizeStr(rule.scheduleCron, 64) : undefined,
        priority: rule.priority,
        enabled: Boolean(rule.enabled),
        channels: rule.channels.slice(0, 4),
        templateId: rule.templateId,
        dedupePeriod: rule.dedupePeriod,
        respectQuietHours: Boolean(rule.respectQuietHours),
        isCritical: Boolean(rule.isCritical),
        updatedByUid: uid,
        updatedAt: serverTimestamp()
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notificationRules/${rule.id}`);
  }
  await appendAuditLogDoc(
    user,
    "Notifications",
    "Update",
    `Updated notification rule "${rule.name}" (${rule.enabled ? "Enabled" : "Disabled"}, channels: ${rule.channels.join(", ")}).`
  );
}

export async function saveNotificationTemplateDoc(
  user: User,
  template: NotificationTemplate
): Promise<void> {
  if (user.role !== "SUPER_ADMIN") {
    throw new Error("Only SUPER_ADMIN can modify notification templates.");
  }
  const uid = user.uid || user.id;
  try {
    await setDoc(
      doc(db, "notificationTemplates", template.id),
      cleanOptionalFields({
        id: template.id,
        key: sanitizeStr(template.key, 128),
        name: sanitizeStr(template.name, 160),
        category: template.category,
        priority: template.priority,
        inAppTitle: sanitizeStr(template.inAppTitle, 180),
        inAppBody: sanitizeStr(template.inAppBody, 600),
        emailSubject: sanitizeStr(template.emailSubject, 180),
        emailBody: sanitizeStr(template.emailBody, 1000),
        smsBody: sanitizeStr(template.smsBody, 320),
        dltTemplateId: template.dltTemplateId ? sanitizeStr(template.dltTemplateId, 80) : undefined,
        variables: (template.variables || []).slice(0, 20),
        active: Boolean(template.active),
        updatedByUid: uid,
        updatedAt: serverTimestamp()
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notificationTemplates/${template.id}`);
  }
  await appendAuditLogDoc(
    user,
    "Notifications",
    "Update",
    `Updated notification template "${template.name}" (${template.key}).`
  );
}

export async function dispatchEngineNotificationDoc(
  actor: User,
  params: {
    rule: NotificationRule;
    template: NotificationTemplate;
    variables: Record<string, string | number | undefined | null>;
    recipientId?: string;
    recipientEmail?: string;
    recipientPhone?: string;
    recipientLabel: string;
    recipientRole?: Notification["role"];
    eventUniqueId?: string;
    link?: Notification["link"];
    settings?: InstituteSettings | null;
    recipientPreferences?: NotificationPreference | null;
    existingLogs?: NotificationLog[];
    targetIsDeleted?: boolean;
    skipAuditLog?: boolean;
  }
): Promise<{
  deduped: boolean;
  skippedDeleted: boolean;
  dispatchedChannels: NotificationChannel[];
  deferredChannels: NotificationChannel[];
  skipped: Array<{ channel: NotificationChannel; reason: string }>;
}> {
  if (params.targetIsDeleted) {
    return {
      deduped: false,
      skippedDeleted: true,
      dispatchedChannels: [],
      deferredChannels: [],
      skipped: []
    };
  }

  const now = new Date();
  const periodKey = getPeriodKeyForDedupe(params.rule.dedupePeriod, now, params.eventUniqueId);
  const recipientKey = params.recipientId || params.recipientEmail || params.recipientPhone || params.recipientLabel;
  const dedupeKey = buildDedupeKey(params.rule.id, recipientKey, periodKey);

  const duplicateExists = (params.existingLogs || []).some(
    (log) =>
      (log.dedupeKey === dedupeKey || log.dedupeKey?.startsWith(`${dedupeKey}:`)) &&
      (log.status === "sent" || log.status === "queued" || log.status === "read")
  );
  if (duplicateExists) {
    return {
      deduped: true,
      skippedDeleted: false,
      dispatchedChannels: [],
      deferredChannels: [],
      skipped: params.rule.channels.map((ch) => ({ channel: ch, reason: "Duplicate within dedupe period" }))
    };
  }

  const resolution = resolveChannelsForDispatch({
    rule: params.rule,
    priority: params.rule.priority,
    preferences: params.recipientPreferences,
    settings: params.settings,
    recipientEmail: params.recipientEmail,
    recipientPhone: params.recipientPhone,
    now
  });

  const actorUid = actor.uid || actor.id;
  const monthStr = params.variables.month ? String(params.variables.month) : undefined;
  const title = renderTemplateString(params.template.inAppTitle, params.variables);
  const body = renderTemplateString(params.template.inAppBody, params.variables);
  const emailSubject = sanitizePayrollChannelText(
    params.rule.category,
    "email",
    renderTemplateString(params.template.emailSubject, params.variables),
    monthStr
  );
  const emailBody = sanitizePayrollChannelText(
    params.rule.category,
    "email",
    renderTemplateString(params.template.emailBody, params.variables),
    monthStr
  );
  const smsBody = sanitizePayrollChannelText(
    params.rule.category,
    "sms",
    renderTemplateString(params.template.smsBody, params.variables),
    monthStr
  );

  let notificationId: string | undefined;

  if (resolution.dispatchNow.includes("in_app")) {
    notificationId = await createNotificationDoc(
      actor,
      title,
      body,
      params.rule.priority === "critical" || params.rule.priority === "high" ? "warning" : "info",
      {
        category: params.rule.category,
        priority: params.rule.priority,
        recipientId: params.recipientId,
        recipientEmail: params.recipientEmail,
        role: params.recipientRole,
        link: params.link,
        channels: resolution.dispatchNow,
        status: "sent",
        dedupeKey,
        ruleId: params.rule.id
      }
    );
  }

  for (const ch of resolution.dispatchNow) {
    const logId = makeDocId("nlog");
    const isSms = ch === "sms";
    const isEmail = ch === "email";
    const provider =
      ch === "in_app"
        ? "in_app"
        : isEmail
        ? params.settings?.emailProvider && params.settings.emailProvider !== "disabled"
          ? params.settings.emailProvider
          : "dry_run"
        : isSms
        ? params.settings?.smsProvider && params.settings.smsProvider !== "disabled"
          ? params.settings.smsProvider
          : "dry_run"
        : "whatsapp_dry_run";

    await setDoc(
      doc(db, "notificationLogs", logId),
      cleanOptionalFields({
        id: logId,
        notificationId,
        ruleId: params.rule.id,
        templateId: params.template.id,
        category: params.rule.category,
        priority: params.rule.priority,
        recipientId: params.recipientId,
        recipientLabel: isSms && resolution.normalizedPhone ? resolution.normalizedPhone : sanitizeStr(params.recipientLabel, 160),
        channel: ch,
        status: "sent",
        attempts: 1,
        dedupeKey: sanitizeStr(`${dedupeKey}:${ch}`, 180),
        provider,
        subjectOrTitle: sanitizeStr(isEmail ? emailSubject : isSms ? smsBody : title, 180),
        bodyPreview: sanitizeStr(isEmail ? emailBody : isSms ? smsBody : body, 600),
        triggeredByUid: actorUid,
        triggeredByRole: actor.role,
        createdAt: serverTimestamp(),
        sentAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      })
    );
  }

  for (const ch of resolution.deferredQuietHours) {
    const logId = makeDocId("nlog");
    await setDoc(
      doc(db, "notificationLogs", logId),
      cleanOptionalFields({
        id: logId,
        notificationId,
        ruleId: params.rule.id,
        templateId: params.template.id,
        category: params.rule.category,
        priority: params.rule.priority,
        recipientId: params.recipientId,
        recipientLabel: resolution.normalizedPhone || sanitizeStr(params.recipientLabel, 160),
        channel: ch,
        status: "queued",
        attempts: 0,
        quietHoursDeferred: true,
        dedupeKey: sanitizeStr(`${dedupeKey}:${ch}`, 180),
        provider: params.settings?.smsProvider || "disabled",
        subjectOrTitle: sanitizeStr(smsBody, 180),
        bodyPreview: sanitizeStr(smsBody, 600),
        triggeredByUid: actorUid,
        triggeredByRole: actor.role,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      })
    );
  }

  for (const skip of resolution.skipped) {
    // Log validation failures (e.g. bad phone number) cleanly so Admin sees why SMS/Email didn't go out
    if (skip.reason.toLowerCase().includes("invalid") || skip.reason.toLowerCase().includes("cap reached")) {
      const logId = makeDocId("nlog");
      const failedProvider =
        skip.channel === "sms"
          ? params.settings?.smsProvider && params.settings.smsProvider !== "disabled"
            ? params.settings.smsProvider
            : "sms (disabled)"
          : skip.channel === "email"
          ? params.settings?.emailProvider && params.settings.emailProvider !== "disabled"
            ? params.settings.emailProvider
            : "email (disabled)"
          : skip.channel;
      await setDoc(
        doc(db, "notificationLogs", logId),
        cleanOptionalFields({
          id: logId,
          ruleId: params.rule.id,
          templateId: params.template.id,
          category: params.rule.category,
          priority: params.rule.priority,
          recipientId: params.recipientId,
          recipientLabel: sanitizeStr(params.recipientLabel, 160),
          channel: skip.channel,
          status: "failed",
          attempts: 1,
          provider: failedProvider,
          errorMessage: sanitizeStr(skip.reason, 500),
          subjectOrTitle: sanitizeStr(title, 180),
          bodyPreview: sanitizeStr(skip.channel === "sms" ? smsBody : body, 600),
          triggeredByUid: actorUid,
          triggeredByRole: actor.role,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }
  }

  if (resolution.dispatchNow.includes("sms") && params.settings && actor.role === "SUPER_ADMIN") {
    const smsStatus = getSmsAllowanceStatus(params.settings, now);
    await setDoc(
      doc(db, "settings", "default"),
      {
        dailySmsDate: smsStatus.todayKey,
        dailySmsCount: smsStatus.dailyUsed + 1,
        monthlySmsMonth: smsStatus.monthKey,
        monthlySmsCount: smsStatus.monthlyUsed + 1,
        updatedByUid: actorUid,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  }

  if (!params.skipAuditLog) {
    await appendAuditLogDoc(
      actor,
      "Notifications",
      "Create",
      `Notification engine dispatched [${params.rule.name}] to ${params.recipientLabel} (${resolution.dispatchNow.join(", ") || "deferred/skipped"}).`
    );
  }

  return {
    deduped: false,
    skippedDeleted: false,
    dispatchedChannels: resolution.dispatchNow,
    deferredChannels: resolution.deferredQuietHours,
    skipped: resolution.skipped
  };
}

export async function retryNotificationLogDoc(
  actor: User,
  entry: NotificationLog,
  settings?: InstituteSettings | null,
  options?: { skipAuditLog?: boolean }
): Promise<{ status: "sent" | "failed"; reason?: string }> {
  if (actor.role !== "ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Admin or Super Admin can retry notification deliveries.");
  }
  if (entry.status !== "failed" && entry.status !== "queued") {
    return { status: "sent" };
  }

  const nextAttempts = Math.min(10, Math.max(1, Number(entry.attempts || 0) + 1));
  if (Number(entry.attempts || 0) >= 10) {
    return { status: "failed", reason: "Maximum retry attempt limit (10) reached for this log." };
  }

  let failReason: string | undefined;
  if (entry.channel === "sms") {
    if (settings?.smsAlertsEnabled === false) {
      failReason = "SMS alerts are disabled in global settings.";
    } else {
      const phoneCheck = validatePhone(entry.recipientLabel || "");
      if (!phoneCheck.valid) {
        failReason = phoneCheck.error || "Invalid Indian mobile number.";
      } else {
        const capState = getSmsAllowanceStatus(settings);
        if (capState.capReached) {
          failReason = `Daily SMS cap reached (${capState.dailyUsed}/${capState.cap}).`;
        }
      }
    }
  } else if (entry.channel === "email") {
    if (settings?.emailAlertsEnabled === false) {
      failReason = "Email alerts are disabled in global settings.";
    } else if (!entry.recipientLabel || !entry.recipientLabel.includes("@")) {
      failReason = "Missing or invalid recipient email address.";
    }
  }

  if (failReason) {
    try {
      await updateDoc(doc(db, "notificationLogs", entry.id), {
        status: "failed",
        attempts: nextAttempts,
        errorMessage: sanitizeStr(failReason, 500),
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notificationLogs/${entry.id}`);
    }
    if (!options?.skipAuditLog) {
      await appendAuditLogDoc(
        actor,
        "Notifications",
        "Update",
        `Retry failed for ${entry.channel.toUpperCase()} log ${entry.id} (${entry.recipientLabel}): ${failReason}`
      );
    }
    return { status: "failed", reason: failReason };
  }

  try {
    await updateDoc(doc(db, "notificationLogs", entry.id), {
      status: "sent",
      attempts: nextAttempts,
      quietHoursDeferred: false,
      errorMessage: deleteField(),
      sentAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notificationLogs/${entry.id}`);
  }

  if (entry.channel === "sms" && settings && actor.role === "SUPER_ADMIN") {
    const smsStatus = getSmsAllowanceStatus(settings);
    await setDoc(
      doc(db, "settings", "default"),
      {
        dailySmsDate: smsStatus.todayKey,
        dailySmsCount: smsStatus.dailyUsed + 1,
        monthlySmsMonth: smsStatus.monthKey,
        monthlySmsCount: smsStatus.monthlyUsed + 1,
        updatedByUid: actor.uid || actor.id,
        updatedAt: serverTimestamp()
      },
      { merge: true }
    ).catch(() => {});
  }

  if (!options?.skipAuditLog) {
    await appendAuditLogDoc(
      actor,
      "Notifications",
      "Update",
      `Manually ${entry.status === "queued" ? "flushed queued" : "retried"} ${entry.channel.toUpperCase()} delivery to ${entry.recipientLabel} (attempt ${nextAttempts}).`
    );
  }

  return { status: "sent" };
}

export async function flushQueuedNotificationLogs(
  actor: User,
  logs: NotificationLog[],
  settings?: InstituteSettings | null
): Promise<{ flushedCount: number; failedCount: number; skippedCapCount: number }> {
  if (actor.role !== "ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Admin or Super Admin can flush queued notification deliveries.");
  }

  const queued = (logs || []).filter((l) => l.status === "queued");
  let flushedCount = 0;
  let failedCount = 0;
  let skippedCapCount = 0;
  let workingSettings = settings || null;

  for (const entry of queued) {
    if (entry.channel === "sms" && workingSettings) {
      const capState = getSmsAllowanceStatus(workingSettings);
      if (capState.capReached) {
        skippedCapCount++;
        continue;
      }
    }

    const res = await retryNotificationLogDoc(actor, entry, workingSettings, {
      skipAuditLog: true
    });
    if (res.status === "sent") {
      flushedCount++;
      if (entry.channel === "sms" && workingSettings) {
        const capState = getSmsAllowanceStatus(workingSettings);
        workingSettings = {
          ...workingSettings,
          dailySmsDate: capState.todayKey,
          dailySmsCount: capState.dailyUsed + 1,
          monthlySmsMonth: capState.monthKey,
          monthlySmsCount: capState.monthlyUsed + 1
        };
      }
    } else {
      failedCount++;
    }
  }

  if (flushedCount > 0 || failedCount > 0) {
    await appendAuditLogDoc(
      actor,
      "Notifications",
      "Update",
      `Flushed ${queued.length} queued delivery log(s): ${flushedCount} sent, ${failedCount} failed, ${skippedCapCount} skipped (SMS cap).`
    );
  }

  return { flushedCount, failedCount, skippedCapCount };
}

export async function createStudentDoc(
  user: User,
  payload: any,
  existingStudentsCount: number,
  currentBatches: Batch[],
  options?: {
    courses?: Course[];
    notificationContext?: StudentNotificationContext;
  }
): Promise<void> {
  const id = makeDocId("student");
  const uid = user.uid || user.id;
  const totalFeePaise = safePaise(payload.totalFee);
  const discountPaise = Math.min(totalFeePaise, safePaise(payload.discount));
  const netPayablePaise = Math.max(0, subPaise(totalFeePaise, discountPaise));
  const normalizedPhone = formatPhone(payload.phone);
  const normalizedGuardianPhone = payload.guardianPhone ? formatPhone(payload.guardianPhone) : undefined;

  const installments = (payload.installments || []).map((inst: any, idx: number) => ({
    id: sanitizeStr(inst.id || `inst-${Date.now()}-${idx + 1}`, 128),
    installmentNumber: inst.installmentNumber || idx + 1,
    dueDate: sanitizeStr(inst.dueDate || new Date().toISOString().split("T")[0], 40),
    amount: safePaise(inst.amount),
    status: inst.status || "Pending"
  }));

  const docBody = cleanOptionalFields({
    id,
    studentIdAuto: sanitizeStr(
      payload.studentIdAuto || `REG-2026-${String(existingStudentsCount + 1).padStart(3, "0")}`,
      64
    ),
    name: sanitizeStr(payload.name, 120),
    email: sanitizeStr(payload.email, 160),
    phone: sanitizeStr(normalizedPhone, 40),
    alternateNumber: payload.alternateNumber ? sanitizeStr(payload.alternateNumber, 40) : undefined,
    address: payload.address ? sanitizeStr(payload.address, 300) : undefined,
    city: payload.city ? sanitizeStr(payload.city, 80) : undefined,
    dob: payload.dob ? sanitizeStr(payload.dob, 40) : undefined,
    gender: payload.gender ? sanitizeStr(payload.gender, 24) : undefined,
    qualification: payload.qualification ? sanitizeStr(payload.qualification, 120) : undefined,
    college: payload.college ? sanitizeStr(payload.college, 160) : undefined,
    academicStatus: payload.academicStatus ? sanitizeStr(payload.academicStatus, 60) : undefined,
    joiningDate: payload.joiningDate ? sanitizeStr(payload.joiningDate, 40) : undefined,
    trainer: payload.trainer ? sanitizeStr(payload.trainer, 120) : undefined,
    guardianName: payload.guardianName ? sanitizeStr(payload.guardianName, 120) : undefined,
    guardianPhone: normalizedGuardianPhone ? sanitizeStr(normalizedGuardianPhone, 40) : undefined,
    courseId: payload.courseId,
    batchId: payload.batchId,
    registrationDate: sanitizeStr(
      payload.registrationDate || new Date().toISOString().split("T")[0],
      40
    ),
    status: payload.status || "Active",
    notes: payload.notes ? sanitizeStr(payload.notes, 1000) : undefined,
    paymentScheme: payload.paymentScheme === "One-Time" ? "One-Time" : "Installments",
    totalFee: totalFeePaise,
    discount: discountPaise,
    discountType: payload.discountType || "Manual",
    netPayable: netPayablePaise,
    documentPhotoStatus: payload.documentPhotoStatus || "Pending",
    documentIdProofStatus: payload.documentIdProofStatus || "Pending",
    documentAdmissionFormStatus: payload.documentAdmissionFormStatus || "Pending",
    installments,
    updatedBy: sanitizeStr(user.email || user.name || uid, 160),
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  try {
    await setDoc(doc(db, "students", id), docBody);
    await setDoc(
      doc(db, "studentRoster", id),
      cleanOptionalFields({
        id,
        studentIdAuto: docBody.studentIdAuto,
        name: docBody.name,
        email: docBody.email,
        phone: docBody.phone,
        courseId: docBody.courseId,
        batchId: docBody.batchId,
        status: docBody.status,
        registrationDate: docBody.registrationDate,
        updatedAt: serverTimestamp()
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `students/${id}`);
  }

  const targetBatch = currentBatches.find((b) => b.id === payload.batchId);
  if (targetBatch && (user.role !== "CONTRIBUTOR" || targetBatch.createdByUid === uid)) {
    try {
      await updateDoc(doc(db, "batches", targetBatch.id), {
        filledSeats: (targetBatch.filledSeats || 0) + 1,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `batches/${targetBatch.id}`);
    }
  }

  await appendAuditLogDoc(user, "Student", "Create", `Enrolled student '${docBody.name}' successfully.`);

  const createdStudent: Student = {
    ...(docBody as Student),
    id,
    installments
  };
  await notifyStudentAdmissionWelcome(
    user,
    {
      student: createdStudent,
      courseName: options?.courses?.find((c) => c.id === docBody.courseId)?.name,
      batchName: targetBatch?.name
    },
    {
      ...options?.notificationContext,
      batches: options?.notificationContext?.batches || currentBatches,
      courses: options?.notificationContext?.courses || options?.courses
    }
  );
}

export async function updateStudentDoc(
  user: User,
  id: string,
  payload: any,
  context?: {
    existingStudent?: Student;
    currentBatches?: Batch[];
    courses?: Course[];
    notificationContext?: StaffNotificationContext;
  }
): Promise<void> {
  const uid = user.uid || user.id;
  const allowedFields = [
    "name",
    "email",
    "phone",
    "alternateNumber",
    "address",
    "city",
    "dob",
    "gender",
    "qualification",
    "college",
    "academicStatus",
    "joiningDate",
    "trainer",
    "guardianName",
    "guardianPhone",
    "courseId",
    "batchId",
    "status",
    "notes",
    "installments",
    "documentPhotoStatus",
    "documentIdProofStatus",
    "documentAdmissionFormStatus"
  ] as const;

  let beforeData: Partial<Student> | undefined = context?.existingStudent;
  if (!beforeData) {
    try {
      const snap = await getDoc(doc(db, "students", id));
      if (snap.exists()) {
        beforeData = snap.data() as Student;
      }
    } catch {
      // non-fatal for diff generation
    }
  }

  const updates: Record<string, any> = {
    updatedBy: sanitizeStr(user.email || user.name || uid, 160),
    updatedAt: serverTimestamp()
  };

  for (const field of allowedFields) {
    if (payload[field] !== undefined) {
      if (field === "installments" && Array.isArray(payload.installments)) {
        updates.installments = payload.installments.map((inst: any, idx: number) => ({
          ...inst,
          id: sanitizeStr(inst.id || `inst-${Date.now()}-${idx + 1}`, 128),
          amount: safePaise(inst.amount),
          status: inst.status || "Pending"
        }));
      } else if (field === "phone") {
        updates.phone = sanitizeStr(formatPhone(String(payload.phone)), 40);
      } else if (field === "guardianPhone") {
        const rawGPhone = String(payload.guardianPhone || "").trim();
        updates.guardianPhone = rawGPhone ? sanitizeStr(formatPhone(rawGPhone), 40) : "";
      } else if (field === "guardianName") {
        updates.guardianName = sanitizeStr(String(payload.guardianName || ""), 120);
      } else if (field === "address") {
        updates.address = sanitizeStr(String(payload.address || ""), 300);
      } else if (field === "name") {
        updates.name = sanitizeStr(String(payload.name || ""), 120);
      } else if (field === "email") {
        updates.email = sanitizeStr(String(payload.email || ""), 160);
      } else {
        updates[field] = payload[field];
      }
    }
  }

  try {
    await updateDoc(doc(db, "students", id), updates);
    const updatedSnap = await getDoc(doc(db, "students", id));
    if (updatedSnap.exists()) {
      const s = updatedSnap.data() as Student;
      await setDoc(
        doc(db, "studentRoster", id),
        cleanOptionalFields({
          id,
          studentIdAuto: s.studentIdAuto ? sanitizeStr(s.studentIdAuto, 64) : undefined,
          name: sanitizeStr(s.name, 120),
          email: sanitizeStr(s.email, 160),
          phone: sanitizeStr(s.phone, 40),
          courseId: s.courseId,
          batchId: s.batchId,
          status: s.status,
          registrationDate: sanitizeStr(s.registrationDate, 40),
          updatedAt: serverTimestamp()
        })
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
  }

  // Adjust batch filledSeats if batchId changed
  if (
    beforeData &&
    updates.batchId &&
    beforeData.batchId &&
    updates.batchId !== beforeData.batchId &&
    context?.currentBatches
  ) {
    const oldBatch = context.currentBatches.find((b) => b.id === beforeData?.batchId);
    const newBatch = context.currentBatches.find((b) => b.id === updates.batchId);
    if (oldBatch && (user.role !== "CONTRIBUTOR" || oldBatch.createdByUid === uid)) {
      await updateDoc(doc(db, "batches", oldBatch.id), {
        filledSeats: Math.max(0, (oldBatch.filledSeats || 1) - 1),
        updatedAt: serverTimestamp()
      }).catch(() => {});
    }
    if (newBatch && (user.role !== "CONTRIBUTOR" || newBatch.createdByUid === uid)) {
      await updateDoc(doc(db, "batches", newBatch.id), {
        filledSeats: (newBatch.filledSeats || 0) + 1,
        updatedAt: serverTimestamp()
      }).catch(() => {});
    }
  }

  // Build old -> new diff description for audit log
  const diffParts: string[] = [];
  if (beforeData) {
    for (const field of allowedFields) {
      if (updates[field] === undefined || field === "installments") continue;
      const oldValRaw = (beforeData as Record<string, any>)[field] ?? "";
      const newValRaw = updates[field] ?? "";
      if (String(oldValRaw) !== String(newValRaw)) {
        let oldLabel = String(oldValRaw || "empty");
        let newLabel = String(newValRaw || "empty");
        if (field === "courseId" && context?.courses) {
          oldLabel = context.courses.find((c) => c.id === oldValRaw)?.name || oldLabel;
          newLabel = context.courses.find((c) => c.id === newValRaw)?.name || newLabel;
        } else if (field === "batchId" && context?.currentBatches) {
          oldLabel = context.currentBatches.find((b) => b.id === oldValRaw)?.name || oldLabel;
          newLabel = context.currentBatches.find((b) => b.id === newValRaw)?.name || newLabel;
        }
        diffParts.push(`${field}: "${oldLabel}" -> "${newLabel}"`);
      }
    }
  }

  const label = beforeData?.studentIdAuto || beforeData?.name || id;
  const auditDesc =
    diffParts.length > 0
      ? `Updated student ${label}: ${diffParts.join("; ")}`
      : `Updated student profile (${label}).`;

  await appendAuditLogDoc(user, "Student", "Update", auditDesc);

  if (beforeData?.createdByUid && beforeData.createdByUid !== uid) {
    await notifyContributorOnRecordActivity(
      user,
      {
        entityType: "Student",
        entityLabel: beforeData.name || String(updates.name || label),
        recordId: id,
        createdByUid: beforeData.createdByUid,
        contextLabel: diffParts.length > 0 ? diffParts.slice(0, 2).join(", ") : "Record verified/updated",
        linkTab: "students"
      },
      context?.notificationContext
    );
  }
}

export interface SoftDeleteRequestOptions {
  reason?: string;
  retentionDays?: number;
}

export async function deleteStudentDoc(
  user: User,
  id: string,
  student: Student | undefined,
  currentBatches: Batch[],
  options?: SoftDeleteRequestOptions
): Promise<void> {
  const actor = resolveSoftDeleteActor(user);
  const uid = actor.uid || actor.id;
  const deleteBatchId = createDeleteBatchId();
  const reason = options?.reason ? sanitizeStr(options.reason, 500) : "";

  try {
    const existingStudentSnap = await getDoc(doc(db, "students", id));
    if (existingStudentSnap.exists()) {
      await updateDoc(
        doc(db, "students", id),
        buildSoftDeleteFields(actor, {
          originalCollection: "students",
          reason,
          retentionDays: options?.retentionDays,
          deleteBatchId
        })
      );
    }
    const rosterSnap = await getDoc(doc(db, "studentRoster", id)).catch(() => null);
    if (rosterSnap && rosterSnap.exists()) {
      await updateDoc(
        doc(db, "studentRoster", id),
        buildSoftDeleteFields(actor, {
          originalCollection: "studentRoster",
          reason,
          retentionDays: options?.retentionDays,
          deleteBatchId
        })
      ).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `students/${id}`);
  }

  // Cascade soft-delete monthly attendance summaries when Admin/Super Admin removes a student
  if (user.role === "SUPER_ADMIN" || user.role === "ADMIN") {
    try {
      const { active: activeAtt } = await fetchActiveDocs<{ id: string; isDeleted?: boolean }>(
        query(collection(db, "studentAttendanceSummary"), where("studentId", "==", id), limit(120))
      );
      if (activeAtt.length > 0) {
        const attBatch = writeBatch(db);
        const attMeta = buildSoftDeleteFields(user, {
          originalCollection: "studentAttendanceSummary",
          reason,
          retentionDays: options?.retentionDays,
          deleteBatchId
        });
        for (const rec of activeAtt) {
          attBatch.update(doc(db, "studentAttendanceSummary", rec.id), attMeta);
        }
        await attBatch.commit();
      }
    } catch {
      // Non-fatal cascade
    }
  }

  if (student) {
    const batch = currentBatches.find((b) => b.id === student.batchId);
    if (batch && (user.role !== "CONTRIBUTOR" || batch.createdByUid === uid)) {
      try {
        await updateDoc(doc(db, "batches", batch.id), {
          filledSeats: Math.max(0, (batch.filledSeats || 1) - 1),
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `batches/${batch.id}`);
      }
    }
    await appendAuditLogDoc(
      user,
      "Student",
      "Delete",
      `Moved student '${student.name}' (${student.studentIdAuto || id}) to Recycle Bin.${
        reason ? ` Reason: ${reason}` : ""
      }`
    );
  }
}

/**
 * Soft-deletes multiple students in Firestore writeBatch chunks (<= 450 ops per batch)
 * and records ONE audit log entry containing the deleted student IDs.
 * Preserves financial fee payments and Firebase Storage files intact.
 */
export async function bulkDeleteStudentsDocs(
  user: User,
  targetStudents: Student[],
  currentBatches: Batch[],
  options?: SoftDeleteRequestOptions
): Promise<number> {
  if (targetStudents.length === 0) return 0;
  const actor = resolveSoftDeleteActor(user);
  const uid = actor.uid || actor.id;
  const deleteBatchId = createDeleteBatchId();
  const reason = options?.reason ? sanitizeStr(options.reason, 500) : "";
  const batchDecrementCount = new Map<string, number>();
  const targetIdSet = new Set(targetStudents.map((s) => s.id));

  // Pre-fetch existing active students, projections & attendance docs so writeBatch.update never targets missing docs
  const existingStudentIds = new Set<string>();
  const existingRosterIds = new Set<string>();
  const matchingAttIds: string[] = [];
  try {
    const [studentRes, rosterRes] = await Promise.all([
      fetchActiveDocs<{ id: string }>(query(collection(db, "students"), limit(500))),
      fetchActiveDocs<{ id: string }>(query(collection(db, "studentRoster"), limit(500)))
    ]);
    studentRes.all.forEach((s) => {
      if (targetIdSet.has(s.id)) existingStudentIds.add(s.id);
    });
    rosterRes.active.forEach((r) => {
      if (targetIdSet.has(r.id)) existingRosterIds.add(r.id);
    });
    if (actor.role === "SUPER_ADMIN" || actor.role === "ADMIN") {
      const attRes = await fetchActiveDocs<{ id: string; studentId: string }>(
        query(collection(db, "studentAttendanceSummary"), limit(500))
      );
      attRes.active.forEach((a) => {
        if (targetIdSet.has(a.studentId)) matchingAttIds.push(a.id);
      });
    }
  } catch {
    // Fallback to assuming target IDs exist if pre-fetch fails
    targetIdSet.forEach((tid) => existingStudentIds.add(tid));
  }

  const studentDeleteFields = buildSoftDeleteFields(actor, {
    originalCollection: "students",
    reason,
    retentionDays: options?.retentionDays,
    deleteBatchId
  });
  const rosterDeleteFields = buildSoftDeleteFields(actor, {
    originalCollection: "studentRoster",
    reason,
    retentionDays: options?.retentionDays,
    deleteBatchId
  });
  const attDeleteFields = buildSoftDeleteFields(actor, {
    originalCollection: "studentAttendanceSummary",
    reason,
    retentionDays: options?.retentionDays,
    deleteBatchId
  });

  type BatchOp = () => { apply: (wb: ReturnType<typeof writeBatch>) => void };
  const ops: BatchOp[] = [];

  for (const st of targetStudents) {
    if (existingStudentIds.has(st.id)) {
      ops.push(() => ({
        apply: (wb) => wb.update(doc(db, "students", st.id), studentDeleteFields)
      }));
    }
    if (existingRosterIds.has(st.id)) {
      ops.push(() => ({
        apply: (wb) => wb.update(doc(db, "studentRoster", st.id), rosterDeleteFields)
      }));
    }
    if (st.batchId) {
      batchDecrementCount.set(st.batchId, (batchDecrementCount.get(st.batchId) || 0) + 1);
    }
  }

  for (const attId of matchingAttIds) {
    ops.push(() => ({
      apply: (wb) => wb.update(doc(db, "studentAttendanceSummary", attId), attDeleteFields)
    }));
  }

  for (const [batchId, decrementBy] of batchDecrementCount.entries()) {
    const targetBatch = currentBatches.find((b) => b.id === batchId);
    if (targetBatch && (user.role !== "CONTRIBUTOR" || targetBatch.createdByUid === uid)) {
      const nextSeats = Math.max(0, (targetBatch.filledSeats || 0) - decrementBy);
      ops.push(() => ({
        apply: (wb) =>
          wb.update(doc(db, "batches", batchId), {
            filledSeats: nextSeats,
            updatedAt: serverTimestamp()
          })
      }));
    }
  }

  const MAX_OPS_PER_BATCH = 450; // strictly under Firestore's 500-write batch limit
  for (let i = 0; i < ops.length; i += MAX_OPS_PER_BATCH) {
    const chunk = ops.slice(i, i + MAX_OPS_PER_BATCH);
    const wb = writeBatch(db);
    for (const makeOp of chunk) {
      makeOp().apply(wb);
    }
    try {
      await wb.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, "students/bulk-delete");
    }
  }

  const idSummary = targetStudents
    .map((s) => s.studentIdAuto || s.id)
    .join(", ");
  await appendAuditLogDoc(
    user,
    "Student",
    "Delete",
    `Bulk moved ${targetStudents.length} student(s) to Recycle Bin (${idSummary}).${
      reason ? ` Reason: ${reason}` : ""
    }`
  );

  return targetStudents.length;
}

export interface StudentPhoneMigrationFailure {
  id: string;
  studentIdAuto: string;
  name: string;
  rawPhone: string;
  reason: string;
}

export interface StudentPhoneMigrationResult {
  total: number;
  updatedCount: number;
  alreadyValidCount: number;
  failed: StudentPhoneMigrationFailure[];
}

/**
 * One-time safe migration: normalizes valid student phones to "+91 XXXXX XXXXX"
 * without deleting any records, returning all rows that fail validation.
 */
export async function migrateStudentPhonesDoc(
  user: User,
  students: Student[]
): Promise<StudentPhoneMigrationResult> {
  const uid = user.uid || user.id;
  const actorLabel = sanitizeStr(user.email || user.name || uid, 160);
  const failed: StudentPhoneMigrationFailure[] = [];
  let alreadyValidCount = 0;

  interface PhoneFixItem {
    student: Student;
    formattedPhone: string;
  }
  const toUpdate: PhoneFixItem[] = [];

  for (const st of students) {
    const res = validatePhone(st.phone);
    if (!res.valid) {
      failed.push({
        id: st.id,
        studentIdAuto: st.studentIdAuto || `BS-2026-${String(st.id).slice(-4).toUpperCase()}`,
        name: st.name,
        rawPhone: st.phone,
        reason: res.error || "Invalid phone number"
      });
      continue;
    }

    if (st.phone === res.formatted) {
      alreadyValidCount += 1;
    } else {
      toUpdate.push({ student: st, formattedPhone: res.formatted });
    }
  }

  const MAX_STUDENTS_PER_BATCH = 200; // 2 writes per student => max 400 ops (< 500)
  for (let i = 0; i < toUpdate.length; i += MAX_STUDENTS_PER_BATCH) {
    const chunk = toUpdate.slice(i, i + MAX_STUDENTS_PER_BATCH);
    const wb = writeBatch(db);
    for (const item of chunk) {
      wb.update(doc(db, "students", item.student.id), {
        phone: sanitizeStr(item.formattedPhone, 40),
        updatedBy: actorLabel,
        updatedAt: serverTimestamp()
      });
      wb.set(
        doc(db, "studentRoster", item.student.id),
        cleanOptionalFields({
          id: item.student.id,
          studentIdAuto: item.student.studentIdAuto
            ? sanitizeStr(item.student.studentIdAuto, 64)
            : undefined,
          name: sanitizeStr(item.student.name, 120),
          email: sanitizeStr(item.student.email, 160),
          phone: sanitizeStr(item.formattedPhone, 40),
          courseId: item.student.courseId,
          batchId: item.student.batchId,
          status: item.student.status,
          registrationDate: sanitizeStr(item.student.registrationDate, 40),
          updatedAt: serverTimestamp()
        })
      );
    }
    try {
      await wb.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, "students/phone-migration");
    }
  }

  if (toUpdate.length > 0 || failed.length > 0) {
    await appendAuditLogDoc(
      user,
      "Settings",
      "Update",
      `Ran student phone normalization: updated ${toUpdate.length}, already normalized ${alreadyValidCount}, failed validation ${failed.length}.`
    );
  }

  return {
    total: students.length,
    updatedCount: toUpdate.length,
    alreadyValidCount,
    failed
  };
}

export async function createCourseDoc(user: User, payload: any): Promise<void> {
  const id = makeDocId("course");
  const uid = user.uid || user.id;
  const syllabus = (Array.isArray(payload.syllabus) ? payload.syllabus : ["Core Curriculum"])
    .slice(0, 30)
    .map((s: string) => sanitizeStr(s, 200));
  const cleanName = sanitizeStr(payload.name, 160);
  const cleanCode = sanitizeStr(payload.code, 32);
  const cleanDuration = sanitizeStr(payload.duration || "3 Months", 60);
  try {
    await setDoc(doc(db, "courses", id), {
      id,
      name: cleanName,
      code: cleanCode,
      duration: cleanDuration,
      totalFee: safePaise(payload.totalFee),
      syllabus,
      active: true,
      status: "Active",
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await setDoc(doc(db, "courseSyllabi", id), {
      id,
      name: cleanName,
      code: cleanCode,
      duration: cleanDuration,
      syllabus,
      active: true,
      status: "Active",
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `courses/${id}`);
  }
  await appendAuditLogDoc(user, "Course", "Create", `Created new training course '${payload.name}'.`);
}

export async function createBatchDoc(user: User, payload: any): Promise<void> {
  const id = makeDocId("batch");
  const uid = user.uid || user.id;
  try {
    await setDoc(doc(db, "batches", id), {
      id,
      name: sanitizeStr(payload.name, 160),
      courseId: payload.courseId,
      trainer: sanitizeStr(payload.trainer, 120),
      startDate: sanitizeStr(payload.startDate || new Date().toISOString().split("T")[0], 40),
      timings: sanitizeStr(payload.timings || "09:00 AM - 11:00 AM", 80),
      status: payload.status || "Upcoming",
      maxSeats: Number(payload.maxSeats || 30),
      filledSeats: 0,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `batches/${id}`);
  }
  await appendAuditLogDoc(user, "Batch", "Create", `Created cohort batch '${payload.name}'.`);
}

export async function updateBatchDoc(
  user: User,
  id: string,
  payload: any,
  notificationContext?: StaffNotificationContext
): Promise<void> {
  const uid = user.uid || user.id;
  let beforeBatch: Batch | null =
    notificationContext?.batches?.find((b) => b.id === id) || null;
  if (!beforeBatch) {
    try {
      const snap = await getDoc(doc(db, "batches", id));
      if (snap.exists()) {
        beforeBatch = { ...(snap.data() as Batch), id: snap.id };
      }
    } catch {
      // non-fatal
    }
  }

  const allowed = ["name", "trainer", "startDate", "timings", "status", "maxSeats", "filledSeats"] as const;
  const updates: Record<string, any> = { updatedAt: serverTimestamp() };
  for (const k of allowed) {
    if (payload[k] !== undefined) updates[k] = payload[k];
  }
  try {
    await updateDoc(doc(db, "batches", id), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `batches/${id}`);
  }
  await appendAuditLogDoc(user, "Batch", "Update", `Updated batch details (${id}).`);

  const mergedBatch: Batch | null = beforeBatch
    ? {
        ...beforeBatch,
        ...(updates.name !== undefined ? { name: updates.name } : {}),
        ...(updates.trainer !== undefined ? { trainer: updates.trainer } : {}),
        ...(updates.startDate !== undefined ? { startDate: updates.startDate } : {}),
        ...(updates.timings !== undefined ? { timings: updates.timings } : {}),
        ...(updates.status !== undefined ? { status: updates.status } : {})
      }
    : null;

  const changeLabels: string[] = [];
  if (payload.timings !== undefined) changeLabels.push(`timings: ${payload.timings}`);
  if (payload.status !== undefined) changeLabels.push(`status: ${payload.status}`);
  if (payload.trainer !== undefined) changeLabels.push(`trainer: ${payload.trainer}`);
  if (payload.startDate !== undefined) changeLabels.push(`start: ${payload.startDate}`);
  const changeSummary = changeLabels.join(", ") || "Schedule updated";

  if (mergedBatch && !isRecordDeleted(mergedBatch)) {
    await notifyCourseOrBatchUpdated(
      user,
      { batch: mergedBatch, changeSummary },
      notificationContext
    );
  }

  if (beforeBatch?.createdByUid && beforeBatch.createdByUid !== uid) {
    await notifyContributorOnRecordActivity(
      user,
      {
        entityType: "Batch",
        entityLabel: mergedBatch?.name || beforeBatch.name || id,
        recordId: id,
        createdByUid: beforeBatch.createdByUid,
        contextLabel: changeSummary,
        linkTab: "batches"
      },
      notificationContext
    );
  }
}

export async function collectFeePaymentDoc(
  user: User,
  payload: any,
  students: Student[],
  courses: Course[],
  paymentsCount: number,
  notificationContext?: StudentNotificationContext
): Promise<void> {
  const uid = user.uid || user.id;
  const { studentId, installmentId, amountPaid, paymentMethod, transactionId, notes } = payload;
  const student = students.find((s) => s.id === studentId);
  if (!student) return;

  if (user.role === "CONTRIBUTOR" && student.createdByUid !== uid) {
    throw new Error("Contributors can only collect fee payments for students they created.");
  }

  const course = courses.find((c) => c.id === student.courseId);
  const courseName = sanitizeStr(course ? course.name : "Unspecified Program", 160);
  const receiptNumber = sanitizeStr(
    `REC-2026-${String(paymentsCount + 1).padStart(3, "0")}`,
    64
  );
  const today = new Date().toISOString().split("T")[0];
  const amountPaidPaise = safePaise(amountPaid);
  const normalizedMethod =
    paymentMethod === "Cash" ||
    paymentMethod === "Bank Transfer" ||
    paymentMethod === "Card" ||
    paymentMethod === "UPI"
      ? paymentMethod
      : "UPI";

  let matchedInstallment = false;
  const updatedInstallments = (student.installments || []).map((inst) => {
    const isTarget = installmentId
      ? inst.id === installmentId
      : !matchedInstallment && inst.status !== "Paid";
    if (!isTarget) return inst;
    matchedInstallment = true;
    return {
      ...inst,
      status: "Paid" as const,
      paidDate: today,
      paymentMethod: normalizedMethod,
      ...(transactionId ? { transactionId: sanitizeStr(transactionId, 120) } : {}),
      receiptNumber
    };
  });

  try {
    await updateDoc(doc(db, "students", student.id), {
      installments: updatedInstallments,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `students/${student.id}`);
  }

  const paymentId = makeDocId("pay");
  const paymentDoc = cleanOptionalFields({
    id: paymentId,
    studentId: student.id,
    studentName: sanitizeStr(student.name, 120),
    courseName,
    amountPaid: amountPaidPaise,
    paymentDate: today,
    paymentMethod: normalizedMethod,
    receiptNumber,
    transactionId: transactionId ? sanitizeStr(transactionId, 120) : undefined,
    notes: notes ? sanitizeStr(notes, 500) : "Standard fee clearance.",
    collectedByUid: uid,
    createdAt: serverTimestamp()
  });

  try {
    await setDoc(doc(db, "payments", paymentId), paymentDoc);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `payments/${paymentId}`);
  }

  await appendAuditLogDoc(
    user,
    "Fees",
    "Payment",
    `Fees Received ${formatINRFromPaise(amountPaidPaise)} for ${student.name}. Receipt: ${receiptNumber}`
  );
  await notifyFeePaymentReceipt(
    user,
    {
      student,
      paymentId,
      receiptNumber,
      courseName,
      amountPaidPaise,
      paymentMethod: normalizedMethod
    },
    {
      ...notificationContext,
      courses: notificationContext?.courses || courses
    }
  );
}

export async function createExpenseDoc(user: User, payload: any): Promise<string> {
  const rawId = typeof payload.id === "string" ? payload.id.trim() : "";
  const id = rawId && isValidFirestoreId(rawId) ? rawId : makeDocId("exp");
  const uid = user.uid || user.id;
  const amountPaise = safePaise(payload.amount);
  const vendor = sanitizeStr(payload.vendor || payload.paidTo || "Vendor", 160);
  const paidTo = sanitizeStr(payload.paidTo || payload.vendor || "Payee", 160);

  const docBody = cleanOptionalFields({
    id,
    date: sanitizeStr(payload.date || new Date().toISOString().split("T")[0], 40),
    category: payload.category || "Miscellaneous",
    amount: amountPaise,
    vendor,
    paidTo,
    description: sanitizeStr(payload.description || "Operational expense", 500),
    paymentMethod: payload.paymentMethod || "Bank Transfer",
    referenceNumber: payload.referenceNumber ? sanitizeStr(payload.referenceNumber, 120) : undefined,
    status: payload.status === "Pending" ? "Pending" : "Paid",
    uploadedBill: payload.uploadedBill ? sanitizeStr(payload.uploadedBill, 240) : undefined,
    billUrl: payload.billUrl ? sanitizeStr(payload.billUrl, 2000) : undefined,
    billFileName: payload.billFileName ? sanitizeStr(payload.billFileName, 240) : undefined,
    billMimeType: payload.billMimeType ? sanitizeStr(payload.billMimeType, 120) : undefined,
    addedBy: sanitizeStr(user.email, 160),
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  try {
    await setDoc(doc(db, "expenses", id), docBody);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `expenses/${id}`);
  }

  await appendAuditLogDoc(
    user,
    "Expense",
    "Create",
    `Logged category expense ${formatINRFromPaise(amountPaise)} - ${vendor}.`
  );
  return id;
}

export async function updateExpenseDoc(
  user: User,
  id: string,
  payload: any,
  notificationContext?: StaffNotificationContext
): Promise<void> {
  const uid = user.uid || user.id;
  let beforeExpense: Expense | null = null;
  try {
    const snap = await getDoc(doc(db, "expenses", id));
    if (snap.exists()) {
      beforeExpense = { ...(snap.data() as Expense), id: snap.id };
    }
  } catch {
    // non-fatal
  }

  const allowed = [
    "status",
    "referenceNumber",
    "paymentMethod",
    "vendor",
    "paidTo",
    "description",
    "amount",
    "date",
    "category",
    "uploadedBill",
    "billUrl",
    "billFileName",
    "billMimeType"
  ] as const;

  const updates: Record<string, any> = { updatedAt: serverTimestamp() };
  for (const k of allowed) {
    if (payload[k] !== undefined) {
      if (k === "amount") {
        updates[k] = safePaise(payload.amount);
      } else if (k === "vendor") {
        updates[k] = sanitizeStr(payload.vendor || beforeExpense?.vendor || "Vendor", 160);
      } else if (k === "paidTo") {
        updates[k] = sanitizeStr(payload.paidTo || payload.vendor || beforeExpense?.paidTo || "Payee", 160);
      } else if (k === "description") {
        updates[k] = sanitizeStr(payload.description || beforeExpense?.description || "Operational expense", 500);
      } else if (k === "referenceNumber") {
        updates[k] = sanitizeStr(payload.referenceNumber, 120);
      } else if (k === "date") {
        updates[k] = sanitizeStr(payload.date, 40);
      } else if (k === "uploadedBill") {
        updates[k] = sanitizeStr(payload.uploadedBill, 240);
      } else if (k === "billUrl") {
        updates[k] = sanitizeStr(payload.billUrl, 2000);
      } else if (k === "billFileName") {
        updates[k] = sanitizeStr(payload.billFileName, 240);
      } else if (k === "billMimeType") {
        updates[k] = sanitizeStr(payload.billMimeType, 120);
      } else {
        updates[k] = payload[k];
      }
    }
  }

  try {
    await updateDoc(doc(db, "expenses", id), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `expenses/${id}`);
  }

  await appendAuditLogDoc(user, "Expense", "Update", `Updated ledger details for expense ID ${id}.`);

  if (beforeExpense?.createdByUid && beforeExpense.createdByUid !== uid) {
    await notifyContributorOnRecordActivity(
      user,
      {
        entityType: "Expense",
        entityLabel: beforeExpense.vendor || beforeExpense.paidTo || beforeExpense.category || id,
        recordId: id,
        createdByUid: beforeExpense.createdByUid,
        contextLabel: payload.status ? `Status: ${payload.status}` : "Ledger updated",
        linkTab: "expenses"
      },
      notificationContext
    );
  }
}

export async function deleteExpenseDoc(_user: User, _id: string, _expense?: Expense): Promise<void> {
  assertCollectionDeletable("expenses");
}

export async function updateSettingsDoc(user: User, payload: any, currentSettings: InstituteSettings | null): Promise<void> {
  const uid = user.uid || user.id;
  const greenRaw = Number(
    payload.attendanceGreenThreshold ?? currentSettings?.attendanceGreenThreshold ?? 85
  );
  const greenThreshold = Math.min(100, Math.max(1, Math.round(isNaN(greenRaw) ? 85 : greenRaw)));
  const amberRaw = Number(
    payload.attendanceAmberThreshold ?? currentSettings?.attendanceAmberThreshold ?? 75
  );
  const amberThreshold = Math.min(greenThreshold, Math.max(0, Math.round(isNaN(amberRaw) ? 75 : amberRaw)));

  const editWindowRaw = Number(
    payload.attendanceEditWindowDays ?? currentSettings?.attendanceEditWindowDays ?? 7
  );
  const editWindowDays = Math.min(365, Math.max(0, Math.round(isNaN(editWindowRaw) ? 7 : editWindowRaw)));
  const retentionDays = clampRetentionDays(
    payload.recycleBinRetentionDays ?? currentSettings?.recycleBinRetentionDays ?? DEFAULT_RETENTION_DAYS
  );

  const merged = {
    instituteName: sanitizeStr(payload.instituteName || currentSettings?.instituteName || "Bug Spotter ERP", 200),
    logoPlaceholder: sanitizeStr(currentSettings?.logoPlaceholder || "BUG SPOTTER ERP", 100),
    address: sanitizeStr(payload.address || currentSettings?.address || "Pune, MH", 400),
    phone: sanitizeStr(payload.phone || currentSettings?.phone || "+91 20 0000 0000", 40),
    email: sanitizeStr(payload.email || currentSettings?.email || "billing@bugspotter.in", 160),
    gstNumber: sanitizeStr(payload.gstNumber ?? currentSettings?.gstNumber ?? "", 40),
    discountPolicy: sanitizeStr(payload.discountPolicy ?? currentSettings?.discountPolicy ?? "", 500),
    gracePeriodDays: Number(payload.gracePeriodDays ?? currentSettings?.gracePeriodDays ?? 5),
    taxRate: Number(payload.taxRate ?? currentSettings?.taxRate ?? 18),
    attendanceGreenThreshold: greenThreshold,
    attendanceAmberThreshold: amberThreshold,
    attendanceEditWindowDays: editWindowDays,
    recycleBinRetentionDays: retentionDays,
    notificationsEnabled:
      payload.notificationsEnabled !== undefined
        ? Boolean(payload.notificationsEnabled)
        : Boolean(currentSettings?.notificationsEnabled ?? true),
    notificationSendHourIst: Math.min(
      23,
      Math.max(
        0,
        Math.round(
          Number(
            payload.notificationSendHourIst ??
              currentSettings?.notificationSendHourIst ??
              DEFAULT_NOTIFICATION_SEND_HOUR_IST
          )
        )
      )
    ),
    quietHoursStart: sanitizeStr(
      payload.quietHoursStart || currentSettings?.quietHoursStart || DEFAULT_QUIET_HOURS_START,
      10
    ),
    quietHoursEnd: sanitizeStr(
      payload.quietHoursEnd || currentSettings?.quietHoursEnd || DEFAULT_QUIET_HOURS_END,
      10
    ),
    dailySmsCap: Math.max(
      0,
      Math.round(Number(payload.dailySmsCap ?? currentSettings?.dailySmsCap ?? DEFAULT_DAILY_SMS_CAP))
    ),
    monthlySmsCount: Number(payload.monthlySmsCount ?? currentSettings?.monthlySmsCount ?? 0),
    monthlySmsMonth: sanitizeStr(
      payload.monthlySmsMonth || currentSettings?.monthlySmsMonth || new Date().toISOString().slice(0, 7),
      10
    ),
    dailySmsCount: Number(payload.dailySmsCount ?? currentSettings?.dailySmsCount ?? 0),
    dailySmsDate: sanitizeStr(
      payload.dailySmsDate || currentSettings?.dailySmsDate || new Date().toISOString().slice(0, 10),
      16
    ),
    emailAlertsEnabled:
      payload.emailAlertsEnabled !== undefined
        ? Boolean(payload.emailAlertsEnabled)
        : Boolean(currentSettings?.emailAlertsEnabled ?? true),
    emailProvider: payload.emailProvider || currentSettings?.emailProvider || "disabled",
    emailFromAddress: sanitizeStr(
      payload.emailFromAddress || currentSettings?.emailFromAddress || currentSettings?.email || "noreply@bugspotter.in",
      160
    ),
    smsAlertsEnabled:
      payload.smsAlertsEnabled !== undefined
        ? Boolean(payload.smsAlertsEnabled)
        : Boolean(currentSettings?.smsAlertsEnabled ?? true),
    smsProvider: payload.smsProvider || currentSettings?.smsProvider || "disabled",
    smsSenderId: sanitizeStr(payload.smsSenderId ?? currentSettings?.smsSenderId ?? "BUGSPT", 24),
    smsDltEntityId: sanitizeStr(payload.smsDltEntityId ?? currentSettings?.smsDltEntityId ?? "", 64),
    whatsappAlertsEnabled:
      payload.whatsappAlertsEnabled !== undefined
        ? Boolean(payload.whatsappAlertsEnabled)
        : Boolean(currentSettings?.whatsappAlertsEnabled ?? false),
    updatedByUid: uid,
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(doc(db, "settings", "default"), merged, { merge: true });
    await setDoc(doc(db, "settingsPublic", "teacherPolicy"), {
      attendanceEditWindowDays: editWindowDays,
      updatedByUid: uid,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, "settings/default");
  }

  await appendAuditLogDoc(user, "Settings", "Update", "Modified dynamic institute ERP configurations.");
}

export async function resetWorkspaceDatabase(user: User): Promise<void> {
  if (user.role !== "SUPER_ADMIN") {
    throw new Error("Access denied: Only SUPER_ADMIN can reset the workspace database.");
  }
  const uid = user.uid || user.id;

  // Archive full workspace snapshot to Firestore /backups before clearing
  await createWorkspaceBackup(user, {
    trigger: "pre_reset",
    notes: "Automatic safety snapshot prior to Factory Reset"
  });

  // Preserve users, auditLogs, and backups
  const collectionsToClear = [
    "studentAttendanceSummary",
    "trainerPayroll",
    "trainerBatchAssignments",
    "facultyProfiles",
    "batchAssignments",
    "teacherInvites",
    "teachers",
    "attendance",
    "syllabusProgress",
    "assessments",
    "marks",
    "payments",
    "studentRoster",
    "courseSyllabi",
    "students",
    "batches",
    "courses",
    "expenses",
    "notifications",
    "notificationLogs",
    "notificationRules",
    "notificationTemplates",
    "notificationPreferences",
    "recycleBinDocuments",
    "exportHistory"
  ];

  for (const colName of collectionsToClear) {
    try {
      const snap = await getDocs(collection(db, colName));
      if (!snap.empty) {
        const MAX_OPS = 420;
        for (let i = 0; i < snap.docs.length; i += MAX_OPS) {
          const batch = writeBatch(db);
          snap.docs.slice(i, i + MAX_OPS).forEach((d) => batch.delete(d.ref));
          await batch.commit();
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, colName);
    }
  }

  await seedWorkspaceData(uid, user.email, true);
}

/**
 * Only SUPER_ADMIN can update another user's role or status in Firestore /users/{uid}.
 * SUPER_ADMIN can also update their own profile name/mobile, while blocking accidental self-demotion/self-disable.
 */
export async function updateUserRoleOrStatus(
  actor: User,
  targetUser: User,
  payload: { role?: UserRole; status?: AccountStatus; name?: string; mobile?: string },
  notificationContext?: StaffNotificationContext
): Promise<{ success?: boolean; error?: string }> {
  if (actor.role !== "SUPER_ADMIN") {
    return { error: "Access denied: Only SUPER_ADMIN can modify user roles or status." };
  }
  const actorUid = actor.uid || actor.id;
  const targetUid = targetUser.uid || targetUser.id;
  if (actorUid === targetUid) {
    if (
      (payload.role && payload.role !== actor.role) ||
      (payload.status && payload.status !== "active")
    ) {
      return {
        error: "You cannot change your own role or disable your own active Super Admin session."
      };
    }
  }

  const updates: Record<string, any> = {};
  const nextStatusString =
    payload.status === "active"
      ? "Active"
      : payload.status === "disabled"
      ? "Disabled"
      : payload.status === "rejected"
      ? "Rejected"
      : payload.status === "pending"
      ? "Pending"
      : undefined;
  if (payload.role !== undefined) {
    updates.role = payload.role;
  } else if (payload.status !== undefined) {
    updates.role = targetUser.role;
  }
  if (nextStatusString !== undefined) updates.status = nextStatusString;
  if (payload.name !== undefined) updates.name = sanitizeStr(payload.name, 120);
  if (payload.mobile !== undefined) updates.mobile = sanitizeStr(payload.mobile, 40);

  if (Object.keys(updates).length === 0) {
    return { success: true };
  }

  try {
    await updateDoc(doc(db, "users", targetUid), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }

  const effectiveRole = payload.role ?? targetUser.role;
  const effectiveStatus = payload.status ?? targetUser.status;
  if (targetUser.role === "TEACHER" && payload.role && payload.role !== "TEACHER") {
    try {
      const tSnap = await getDoc(doc(db, "teachers", targetUid));
      if (tSnap.exists()) {
        await updateDoc(doc(db, "teachers", targetUid), {
          active: false,
          assignedBatchIds: [],
          updatedAt: serverTimestamp()
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teachers/${targetUid}`);
    }
  } else if (effectiveRole === "TEACHER") {
    try {
      const tSnap = await getDoc(doc(db, "teachers", targetUid));
      if (tSnap.exists()) {
        await updateDoc(doc(db, "teachers", targetUid), {
          active: effectiveStatus === "active",
          approvalStatus: effectiveStatus === "active" ? "Approved" : tSnap.data()?.approvalStatus || "Pending",
          updatedAt: serverTimestamp()
        });
      } else if (effectiveStatus === "active") {
        await setDoc(
          doc(db, "teachers", targetUid),
          cleanOptionalFields({
            id: targetUid,
            uid: targetUid,
            name: sanitizeStr(targetUser.name || "Teacher", 120),
            email: sanitizeStr(targetUser.email, 160),
            phone: sanitizeStr(targetUser.mobile || "N/A", 40),
            qualification: "Faculty",
            skills: [],
            experienceYears: 0,
            approvalStatus: "Approved",
            active: true,
            assignedBatchIds: [],
            approvedByUid: actorUid,
            approvedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          })
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `teachers/${targetUid}`);
    }
  }

  const isTeacherTarget = targetUser.role === "TEACHER" || payload.role === "TEACHER";

  if (payload.role && payload.role !== targetUser.role) {
    await appendAuditLogDoc(
      actor,
      "Settings",
      "role change",
      `Changed role for ${targetUser.name} (${targetUser.email}) from ${targetUser.role || "Unassigned"} to ${payload.role}.`,
      targetUid
    );
    if (isTeacherTarget) {
      await notifyTeacherAccountDecision(
        actor,
        {
          teacherUid: targetUid,
          name: targetUser.name || targetUser.email,
          email: targetUser.email,
          phone: targetUser.mobile,
          decision: "role_changed",
          detailText: payload.role,
          recipientRole: payload.role,
          targetIsDeleted: targetUser.isDeleted
        },
        notificationContext
      );
    }
  }

  if (payload.status && payload.status !== targetUser.status) {
    await appendAuditLogDoc(
      actor,
      "Settings",
      "status change",
      `Changed account status for ${targetUser.name} (${targetUser.email}) to ${nextStatusString || payload.status}.`,
      targetUid
    );
    if (isTeacherTarget) {
      const notifRole: UserRole =
        payload.role || targetUser.role || (targetUser.requestedRole as UserRole) || "TEACHER";
      await notifyTeacherAccountDecision(
        actor,
        {
          teacherUid: targetUid,
          name: targetUser.name || targetUser.email,
          email: targetUser.email,
          phone: targetUser.mobile,
          decision: payload.status === "active" ? "activated" : "deactivated",
          detailText: nextStatusString || payload.status,
          recipientRole: notifRole,
          targetIsDeleted: targetUser.isDeleted
        },
        notificationContext
      );
    }
  }

  return { success: true };
}

/**
 * Super Admin ONLY: approve a pending user's access request.
 * Sets role = targetUser.requestedRole (or explicit valid role override) and status = "Active".
 * If grantedRole === "TEACHER", also activates /teachers/{uid} so Firestore rules recognize isActiveTeacher().
 */
export async function approveAccessRequestAction(
  actor: User,
  targetUser: User,
  options?: {
    roleOverride?: UserRole;
    notificationContext?: StaffNotificationContext;
  }
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Access denied: Only Super Admin can approve access requests.");
  }
  const targetUid = targetUser.uid || targetUser.id;
  const actorUid = actor.uid || actor.id;
  const grantedRole = options?.roleOverride || targetUser.requestedRole;
  if (!grantedRole || !CANONICAL_ROLES.includes(grantedRole)) {
    throw new Error("Target user has no valid requestedRole to approve.");
  }

  const batch = writeBatch(db);
  const userUpdates: Record<string, any> = {
    role: grantedRole,
    status: "Active"
  };
  if (grantedRole === "TEACHER") {
    userUpdates.teacherId = targetUid;
  }
  batch.update(doc(db, "users", targetUid), userUpdates);

  if (grantedRole === "TEACHER") {
    const teacherSnap = await getDoc(doc(db, "teachers", targetUid));
    if (teacherSnap.exists()) {
      batch.update(doc(db, "teachers", targetUid), {
        approvalStatus: "Approved",
        active: true,
        rejectionReason: "",
        approvedByUid: actorUid,
        approvedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } else {
      batch.set(
        doc(db, "teachers", targetUid),
        cleanOptionalFields({
          id: targetUid,
          uid: targetUid,
          name: sanitizeStr(targetUser.name || targetUser.email, 120),
          email: sanitizeStr(targetUser.email, 160),
          phone: sanitizeStr(targetUser.mobile || "N/A", 40),
          qualification: "Faculty",
          skills: [],
          experienceYears: 0,
          approvalStatus: "Approved",
          active: true,
          assignedBatchIds: [],
          approvedByUid: actorUid,
          approvedAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }

  await appendAuditLogDoc(
    actor,
    "Settings",
    "status change",
    `Approved access request for ${targetUser.name} (${targetUser.email}) with role ${grantedRole} and status Active.`,
    targetUid
  );

  await notifyTeacherAccountDecision(
    actor,
    {
      teacherUid: targetUid,
      name: targetUser.name || targetUser.email,
      email: targetUser.email,
      phone: targetUser.mobile,
      decision: "approved",
      detailText: "No batches assigned yet",
      recipientRole: grantedRole,
      targetIsDeleted: targetUser.isDeleted,
      eventUniqueId: `${targetUid}_access_approved_${Date.now()}`
    },
    options?.notificationContext
  );
}

/**
 * Super Admin ONLY: reject a pending user's access request.
 * Sets status = "Rejected" (leaving role = null) and updates /teachers/{uid} if present.
 */
export async function rejectAccessRequestAction(
  actor: User,
  targetUser: User,
  reason = "Access request declined by Super Admin.",
  notificationContext?: StaffNotificationContext
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Access denied: Only Super Admin can reject access requests.");
  }
  const targetUid = targetUser.uid || targetUser.id;
  const cleanReason = sanitizeStr(reason || "Access request declined by Super Admin.", 500);

  const batch = writeBatch(db);
  batch.update(doc(db, "users", targetUid), {
    status: "Rejected"
  });

  const teacherSnap = await getDoc(doc(db, "teachers", targetUid));
  if (teacherSnap.exists()) {
    batch.update(doc(db, "teachers", targetUid), {
      approvalStatus: "Rejected",
      active: false,
      assignedBatchIds: [],
      rejectionReason: cleanReason,
      updatedAt: serverTimestamp()
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUid}`);
  }

  await appendAuditLogDoc(
    actor,
    "Settings",
    "status change",
    `Rejected access request for ${targetUser.name} (${targetUser.email}) requesting ${
      targetUser.requestedRole || "access"
    }. Reason: ${cleanReason}`,
    targetUid
  );

  await notifyTeacherAccountDecision(
    actor,
    {
      teacherUid: targetUid,
      name: targetUser.name || targetUser.email,
      email: targetUser.email,
      phone: targetUser.mobile,
      decision: "rejected",
      detailText: cleanReason.slice(0, 80),
      recipientRole: (targetUser.requestedRole as UserRole) || "CONTRIBUTOR",
      targetIsDeleted: targetUser.isDeleted,
      eventUniqueId: `${targetUid}_access_rejected_${Date.now()}`
    },
    notificationContext
  );
}

export async function triggerInstallmentRemindersDocs(
  user: User,
  students: Student[],
  _existingNotifications: Notification[],
  notificationContext?: StudentNotificationContext
): Promise<number> {
  const res = await scanAndDispatchStudentInstallmentReminders(user, students, notificationContext);
  return res.remindersCount;
}

function sanitizeExportFiltersForFirestore(raw: ExportHistoryRecord["filters"] | undefined): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const allowedKeys: Array<keyof NonNullable<ExportHistoryRecord["filters"]>> = [
    "dateFrom",
    "dateTo",
    "status",
    "batchId",
    "courseId",
    "paymentStatus",
    "studentQuery"
  ];
  const out: Record<string, string> = {};
  for (const key of allowedKeys) {
    const val = raw[key];
    if (typeof val === "string" && val.trim()) {
      out[key] = sanitizeStr(val.trim(), 100);
    }
  }
  return out;
}

function sanitizeExportModuleStringMap(
  raw: Partial<Record<string, string[]>> | undefined,
  maxItemsPerModule: number
): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [modKey, arr] of Object.entries(raw).slice(0, 10)) {
    if (!Array.isArray(arr) || arr.length === 0) continue;
    const cleanMod = sanitizeStr(modKey, 40);
    if (!cleanMod) continue;
    out[cleanMod] = arr
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .slice(0, maxItemsPerModule)
      .map((v) => sanitizeStr(v.trim(), 128));
  }
  return out;
}

export async function recordExportHistoryDoc(
  user: User,
  job: ExportHistoryRecord,
  maskedFields: string[] = []
): Promise<void> {
  const uid = user.uid || user.id;
  const exportId = sanitizeStr(job.id.replace(/[^a-zA-Z0-9_-]/g, "-"), 128);
  const cleanFilters = sanitizeExportFiltersForFirestore(job.filters);
  const cleanCols = sanitizeExportModuleStringMap(job.selectedColumnsByModule, 30);
  const cleanSelectedIds =
    job.scope === "selected" ? sanitizeExportModuleStringMap(job.selectedIdsByModule, 500) : {};

  try {
    await setDoc(doc(db, "exportHistory", exportId), {
      id: exportId,
      createdAt: sanitizeStr(job.createdAt || new Date().toISOString(), 64),
      requestedBy: sanitizeStr(job.requestedByEmail || user.email, 160),
      requestedByName: sanitizeStr(job.requestedByName || user.name || user.email, 120),
      requestedByRole: sanitizeStr(job.requestedByRole || user.role || "PENDING", 60),
      requestedByUid: uid,
      modules: job.modules.slice(0, 10),
      format: job.format,
      scope: job.scope,
      filters: cleanFilters,
      selectedColumnsByModule: cleanCols,
      ...(Object.keys(cleanSelectedIds).length > 0 ? { selectedIdsByModule: cleanSelectedIds } : {}),
      rowCount: Number(job.rowCount || 0),
      status: "completed",
      fileName: sanitizeStr(job.fileName, 240),
      mimeType: sanitizeStr(job.mimeType, 120),
      includeSensitive: Boolean(job.includeSensitive),
      maskedFields: maskedFields.slice(0, 30).map((f) => sanitizeStr(f, 80)),
      mode: job.isBackground ? "async" : "sync",
      serverCreatedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `exportHistory/${exportId}`);
  }

  await appendAuditLogDoc(
    user,
    "Export",
    "Export",
    `Exported [${job.modules.join(", ")}] in ${job.format.toUpperCase()} (${job.rowCount} rows).`
  );
}

function assertAdminOrSuper(user: User, actionLabel: string): void {
  if (user.role !== "SUPER_ADMIN" && user.role !== "ADMIN") {
    throw new Error(`Access denied: Only SUPER_ADMIN or ADMIN can ${actionLabel}.`);
  }
}

export function computeAttendanceMetrics(
  totalClassesRaw: number,
  attendedClassesRaw: number,
  leavesRaw: number
): {
  totalClasses: number;
  attendedClasses: number;
  absentClasses: number;
  leaves: number;
  attendancePercentage: number;
} {
  const totalClasses = Math.round(Number(totalClassesRaw || 0));
  const attendedClasses = Math.round(Number(attendedClassesRaw || 0));
  const leaves = Math.max(0, Math.round(Number(leavesRaw || 0)));

  if (!Number.isFinite(totalClasses) || totalClasses < 1) {
    throw new Error("Total classes must be at least 1.");
  }
  if (!Number.isFinite(attendedClasses) || attendedClasses < 0) {
    throw new Error("Attended classes cannot be negative.");
  }
  if (attendedClasses > totalClasses) {
    throw new Error("Attended classes cannot exceed total classes.");
  }
  if (leaves > totalClasses) {
    throw new Error("Leaves cannot exceed total classes.");
  }

  const absentClasses = Math.max(0, totalClasses - attendedClasses);
  const attendancePercentage = Number(((attendedClasses / totalClasses) * 100).toFixed(2));
  return {
    totalClasses,
    attendedClasses,
    absentClasses,
    leaves,
    attendancePercentage
  };
}

export async function upsertStudentAttendanceSummaryDoc(
  user: User,
  payload: {
    studentId: string;
    studentName?: string;
    batchId: string;
    courseId: string;
    month: string;
    totalClasses: number;
    attendedClasses: number;
    leaves?: number;
    remarks?: string;
  },
  notificationContext?: StudentNotificationContext
): Promise<StudentAttendanceSummary> {
  assertAdminOrSuper(user, "manage student attendance");
  const uid = user.uid || user.id;
  const month = sanitizeStr(payload.month, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    throw new Error("Month must follow YYYY-MM format.");
  }
  if (!payload.studentId || !payload.batchId || !payload.courseId) {
    throw new Error("Student, batch, and course are required.");
  }

  const metrics = computeAttendanceMetrics(
    payload.totalClasses,
    payload.attendedClasses,
    payload.leaves ?? 0
  );
  const recordId = sanitizeStr(`${payload.studentId}_${month}`, 128);
  const updatedBy = sanitizeStr(user.email || user.name || "Admin", 160);
  const remarks = payload.remarks ? sanitizeStr(payload.remarks, 500) : "";

  const docRef = doc(db, "studentAttendanceSummary", recordId);
  let existed = false;
  try {
    const snap = await getDoc(docRef);
    existed = snap.exists();
    if (existed) {
      await updateDoc(docRef, {
        batchId: payload.batchId,
        courseId: payload.courseId,
        ...metrics,
        remarks,
        updatedBy,
        updatedByUid: uid,
        updatedAt: serverTimestamp()
      });
    } else {
      await setDoc(
        docRef,
        cleanOptionalFields({
          id: recordId,
          studentId: payload.studentId,
          batchId: payload.batchId,
          courseId: payload.courseId,
          month,
          ...metrics,
          remarks: remarks || undefined,
          updatedBy,
          updatedByUid: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }
  } catch (err) {
    handleFirestoreError(
      err,
      existed ? OperationType.UPDATE : OperationType.CREATE,
      `studentAttendanceSummary/${recordId}`
    );
  }

  await appendAuditLogDoc(
    user,
    "Attendance",
    existed ? "Update" : "Create",
    `${existed ? "Updated" : "Recorded"} monthly attendance (${month}) for ${payload.studentName || payload.studentId}: ${metrics.attendedClasses}/${metrics.totalClasses} (${metrics.attendancePercentage}%).`
  );

  const savedSummary: StudentAttendanceSummary = {
    id: recordId,
    studentId: payload.studentId,
    batchId: payload.batchId,
    courseId: payload.courseId,
    month,
    ...metrics,
    remarks,
    updatedBy,
    updatedByUid: uid,
    updatedAt: new Date().toISOString()
  };

  await notifyLowAttendanceForSummaries(user, [savedSummary], notificationContext);

  return savedSummary;
}

export async function bulkUpsertStudentAttendanceDocs(
  user: User,
  month: string,
  batchName: string,
  entries: Array<{
    studentId: string;
    studentName?: string;
    batchId: string;
    courseId: string;
    totalClasses: number;
    attendedClasses: number;
    leaves?: number;
    remarks?: string;
  }>,
  notificationContext?: StudentNotificationContext
): Promise<number> {
  assertAdminOrSuper(user, "bulk update student attendance");
  const cleanMonth = sanitizeStr(month, 7);
  if (!/^\d{4}-\d{2}$/.test(cleanMonth)) {
    throw new Error("Month must follow YYYY-MM format.");
  }
  if (entries.length === 0) return 0;

  const uid = user.uid || user.id;
  const updatedBy = sanitizeStr(user.email || user.name || "Admin", 160);

  // Query existing summaries for this month once to decide create vs update without duplicate records
  const existingMap = new Set<string>();
  try {
    const existingSnap = await getDocs(
      query(collection(db, "studentAttendanceSummary"), where("month", "==", cleanMonth), limit(500))
    );
    existingSnap.docs.forEach((d) => existingMap.add(d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "studentAttendanceSummary");
  }

  const prepared = entries.map((entry) => {
    const metrics = computeAttendanceMetrics(entry.totalClasses, entry.attendedClasses, entry.leaves ?? 0);
    const recordId = sanitizeStr(`${entry.studentId}_${cleanMonth}`, 128);
    return {
      recordId,
      entry,
      metrics,
      remarks: entry.remarks ? sanitizeStr(entry.remarks, 500) : ""
    };
  });

  const CHUNK = 400;
  for (let i = 0; i < prepared.length; i += CHUNK) {
    const slice = prepared.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    for (const item of slice) {
      const ref = doc(db, "studentAttendanceSummary", item.recordId);
      if (existingMap.has(item.recordId)) {
        batch.update(ref, {
          batchId: item.entry.batchId,
          courseId: item.entry.courseId,
          ...item.metrics,
          remarks: item.remarks,
          updatedBy,
          updatedByUid: uid,
          updatedAt: serverTimestamp()
        });
      } else {
        batch.set(
          ref,
          cleanOptionalFields({
            id: item.recordId,
            studentId: item.entry.studentId,
            batchId: item.entry.batchId,
            courseId: item.entry.courseId,
            month: cleanMonth,
            ...item.metrics,
            remarks: item.remarks || undefined,
            updatedBy,
            updatedByUid: uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          })
        );
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "studentAttendanceSummary");
    }
  }

  await appendAuditLogDoc(
    user,
    "Attendance",
    "Update",
    `Bulk saved monthly attendance (${cleanMonth}) for ${prepared.length} student(s) in ${batchName || "selected cohort"}.`
  );

  const savedSummaries: StudentAttendanceSummary[] = prepared.map((item) => ({
    id: item.recordId,
    studentId: item.entry.studentId,
    batchId: item.entry.batchId,
    courseId: item.entry.courseId,
    month: cleanMonth,
    ...item.metrics,
    remarks: item.remarks,
    updatedBy,
    updatedByUid: uid,
    updatedAt: new Date().toISOString()
  }));

  await notifyLowAttendanceForSummaries(user, savedSummaries, notificationContext);

  return prepared.length;
}

export async function createFacultyProfileDoc(
  user: User,
  payload: {
    name: string;
    email: string;
    phone: string;
    specialization: string;
    status: "Active" | "Inactive";
    salaryType: SalaryType;
    baseSalary: number;
    ratePerLecture: number;
    joiningDate: string;
    bankAccountOrUpi?: string;
    notes?: string;
  }
): Promise<FacultyProfile> {
  assertAdminOrSuper(user, "create faculty profiles");
  const id = makeDocId("fac");
  const uid = user.uid || user.id;
  const docBody = cleanOptionalFields({
    id,
    name: sanitizeStr(payload.name, 120),
    email: sanitizeStr(payload.email, 160),
    phone: sanitizeStr(payload.phone, 40),
    specialization: sanitizeStr(payload.specialization, 160),
    status: payload.status === "Inactive" ? ("Inactive" as const) : ("Active" as const),
    salaryType: payload.salaryType,
    baseSalary: safePaise(payload.baseSalary),
    ratePerLecture: safePaise(payload.ratePerLecture),
    joiningDate: sanitizeStr(payload.joiningDate || new Date().toISOString().split("T")[0], 40),
    bankAccountOrUpi: payload.bankAccountOrUpi ? sanitizeStr(payload.bankAccountOrUpi, 160) : undefined,
    notes: payload.notes ? sanitizeStr(payload.notes, 500) : undefined,
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  try {
    await setDoc(doc(db, "facultyProfiles", id), docBody);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `facultyProfiles/${id}`);
  }

  await appendAuditLogDoc(
    user,
    "Faculty",
    "Create",
    `Added faculty profile '${docBody.name}' (${docBody.salaryType}).`
  );

  return {
    id,
    name: docBody.name,
    email: docBody.email,
    phone: docBody.phone,
    specialization: docBody.specialization,
    status: docBody.status,
    salaryType: docBody.salaryType,
    baseSalary: docBody.baseSalary,
    ratePerLecture: docBody.ratePerLecture,
    joiningDate: docBody.joiningDate,
    bankAccountOrUpi: docBody.bankAccountOrUpi || "",
    notes: docBody.notes || "",
    createdByUid: uid
  };
}

export async function updateFacultyProfileDoc(
  user: User,
  id: string,
  payload: Partial<FacultyProfile>
): Promise<void> {
  assertAdminOrSuper(user, "update faculty profiles");
  const updates: Record<string, any> = { updatedAt: serverTimestamp() };
  if (payload.name !== undefined) updates.name = sanitizeStr(payload.name, 120);
  if (payload.email !== undefined) updates.email = sanitizeStr(payload.email, 160);
  if (payload.phone !== undefined) updates.phone = sanitizeStr(payload.phone, 40);
  if (payload.specialization !== undefined) updates.specialization = sanitizeStr(payload.specialization, 160);
  if (payload.status !== undefined) updates.status = payload.status === "Inactive" ? "Inactive" : "Active";
  if (payload.salaryType !== undefined) updates.salaryType = payload.salaryType;
  if (payload.baseSalary !== undefined) updates.baseSalary = safePaise(payload.baseSalary);
  if (payload.ratePerLecture !== undefined) updates.ratePerLecture = safePaise(payload.ratePerLecture);
  if (payload.joiningDate !== undefined) updates.joiningDate = sanitizeStr(payload.joiningDate, 40);
  if (payload.bankAccountOrUpi !== undefined) updates.bankAccountOrUpi = sanitizeStr(payload.bankAccountOrUpi, 160);
  if (payload.notes !== undefined) updates.notes = sanitizeStr(payload.notes, 500);

  try {
    await updateDoc(doc(db, "facultyProfiles", id), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `facultyProfiles/${id}`);
  }

  await appendAuditLogDoc(
    user,
    "Faculty",
    "Update",
    `Updated faculty profile '${updates.name || id}'.`
  );
}

export async function createTrainerBatchAssignmentDoc(
  user: User,
  payload: {
    facultyId: string;
    facultyName?: string;
    batchId: string;
    batchName?: string;
    courseId: string;
    subjectRole: string;
    hoursPerWeek?: number;
    startDate: string;
    endDate?: string;
    status: "Active" | "Completed";
  },
  notificationContext?: StaffNotificationContext
): Promise<TrainerBatchAssignment> {
  assertAdminOrSuper(user, "assign trainers to batches");
  const id = makeDocId("tba");
  const uid = user.uid || user.id;
  const docBody = cleanOptionalFields({
    id,
    facultyId: payload.facultyId,
    batchId: payload.batchId,
    courseId: payload.courseId,
    subjectRole: sanitizeStr(payload.subjectRole || "Lead Instructor", 120),
    hoursPerWeek:
      payload.hoursPerWeek !== undefined && Number.isFinite(Number(payload.hoursPerWeek))
        ? Math.min(168, Math.max(0, Number(payload.hoursPerWeek)))
        : undefined,
    startDate: sanitizeStr(payload.startDate || new Date().toISOString().split("T")[0], 40),
    endDate: payload.endDate ? sanitizeStr(payload.endDate, 40) : undefined,
    status: payload.status === "Completed" ? ("Completed" as const) : ("Active" as const),
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  try {
    await setDoc(doc(db, "trainerBatchAssignments", id), docBody);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `trainerBatchAssignments/${id}`);
  }

  await appendAuditLogDoc(
    user,
    "Faculty",
    "Create",
    `Assigned trainer ${payload.facultyName || payload.facultyId} to batch ${payload.batchName || payload.batchId} (${docBody.subjectRole}).`
  );

  await notifyFacultyBatchAssignmentEvent(
    user,
    {
      facultyId: docBody.facultyId,
      batchId: docBody.batchId,
      batchName: payload.batchName,
      courseId: docBody.courseId,
      action: "assigned"
    },
    notificationContext
  );

  return {
    id,
    facultyId: docBody.facultyId,
    batchId: docBody.batchId,
    courseId: docBody.courseId,
    subjectRole: docBody.subjectRole,
    hoursPerWeek: docBody.hoursPerWeek,
    startDate: docBody.startDate,
    endDate: docBody.endDate || "",
    status: docBody.status,
    createdByUid: uid
  };
}

export async function updateTrainerBatchAssignmentDoc(
  user: User,
  id: string,
  payload: Partial<TrainerBatchAssignment>,
  notificationContext?: StaffNotificationContext
): Promise<void> {
  assertAdminOrSuper(user, "update trainer batch assignments");
  let existingAsg: TrainerBatchAssignment | null = null;
  try {
    const snap = await getDoc(doc(db, "trainerBatchAssignments", id));
    if (snap.exists()) existingAsg = { ...(snap.data() as TrainerBatchAssignment), id: snap.id };
  } catch {
    // non-fatal
  }

  const updates: Record<string, any> = { updatedAt: serverTimestamp() };
  if (payload.facultyId !== undefined) updates.facultyId = payload.facultyId;
  if (payload.batchId !== undefined) updates.batchId = payload.batchId;
  if (payload.courseId !== undefined) updates.courseId = payload.courseId;
  if (payload.subjectRole !== undefined) updates.subjectRole = sanitizeStr(payload.subjectRole, 120);
  if (payload.hoursPerWeek !== undefined) {
    updates.hoursPerWeek = Math.min(168, Math.max(0, Number(payload.hoursPerWeek || 0)));
  }
  if (payload.startDate !== undefined) updates.startDate = sanitizeStr(payload.startDate, 40);
  if (payload.endDate !== undefined) updates.endDate = sanitizeStr(payload.endDate, 40);
  if (payload.status !== undefined) updates.status = payload.status === "Completed" ? "Completed" : "Active";

  try {
    await updateDoc(doc(db, "trainerBatchAssignments", id), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trainerBatchAssignments/${id}`);
  }

  await appendAuditLogDoc(user, "Faculty", "Update", `Updated trainer batch assignment (${id}).`);

  const facId = updates.facultyId || existingAsg?.facultyId;
  const bId = updates.batchId || existingAsg?.batchId;
  if (facId && bId) {
    await notifyFacultyBatchAssignmentEvent(
      user,
      {
        facultyId: facId,
        batchId: bId,
        courseId: updates.courseId || existingAsg?.courseId,
        action: updates.status === "Completed" ? "unassigned" : "updated"
      },
      notificationContext
    );
  }
}

export async function deleteTrainerBatchAssignmentDoc(
  user: User,
  id: string,
  summaryLabel?: string,
  options?: SoftDeleteRequestOptions,
  notificationContext?: StaffNotificationContext
): Promise<void> {
  assertAdminOrSuper(user, "delete trainer batch assignments");
  let existingAsg: TrainerBatchAssignment | null = null;
  try {
    const snap = await getDoc(doc(db, "trainerBatchAssignments", id));
    if (snap.exists()) existingAsg = { ...(snap.data() as TrainerBatchAssignment), id: snap.id };
  } catch {
    // non-fatal
  }

  const actor = resolveSoftDeleteActor(user);
  const reason = options?.reason ? sanitizeStr(options.reason, 500) : "";
  try {
    await updateDoc(
      doc(db, "trainerBatchAssignments", id),
      buildSoftDeleteFields(actor, {
        originalCollection: "trainerBatchAssignments",
        reason,
        retentionDays: options?.retentionDays
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `trainerBatchAssignments/${id}`);
  }
  await appendAuditLogDoc(
    user,
    "Faculty",
    "Delete",
    summaryLabel
      ? `Moved trainer batch assignment to Recycle Bin: ${summaryLabel}.${reason ? ` Reason: ${reason}` : ""}`
      : `Moved trainer batch assignment (${id}) to Recycle Bin.`
  );

  if (existingAsg?.facultyId && existingAsg?.batchId) {
    await notifyFacultyBatchAssignmentEvent(
      user,
      {
        facultyId: existingAsg.facultyId,
        batchId: existingAsg.batchId,
        courseId: existingAsg.courseId,
        action: "unassigned"
      },
      notificationContext
    );
  }
}

export function computePayrollNetPayablePaise(params: {
  salaryType: SalaryType;
  baseAmount: number;
  lecturesTaken: number;
  ratePerLecture: number;
  bonus: number;
  deductions: number;
  advanceAdjusted: number;
}): number {
  const grossBase =
    params.salaryType === "Per Lecture"
      ? Math.max(0, Math.round(Number(params.lecturesTaken || 0))) * safePaise(params.ratePerLecture)
      : safePaise(params.baseAmount);
  const grossTotal = addPaise(grossBase, safePaise(params.bonus));
  const totalWithheld = addPaise(safePaise(params.deductions), safePaise(params.advanceAdjusted));
  return Math.max(0, subPaise(grossTotal, totalWithheld));
}

export async function generateTrainerPayrollForMonthDocs(
  user: User,
  month: string,
  facultyProfiles: FacultyProfile[],
  assignments: TrainerBatchAssignment[],
  notificationContext?: StaffNotificationContext
): Promise<{ createdCount: number; skippedCount: number }> {
  assertAdminOrSuper(user, "generate monthly trainer payroll");
  const cleanMonth = sanitizeStr(month, 7);
  if (!/^\d{4}-\d{2}$/.test(cleanMonth)) {
    throw new Error("Payroll month must follow YYYY-MM format.");
  }

  const uid = user.uid || user.id;
  const updatedBy = sanitizeStr(user.email || user.name || "Admin", 160);

  const existingIds = new Set<string>();
  try {
    const snap = await getDocs(
      query(collection(db, "trainerPayroll"), where("month", "==", cleanMonth), limit(500))
    );
    snap.docs.forEach((d) => existingIds.add(d.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, "trainerPayroll");
  }

  const activeFaculty = facultyProfiles.filter((f) => f.status === "Active" && !isRecordDeleted(f));
  const toCreate: TrainerPayroll[] = [];
  let skippedCount = 0;

  for (const fac of activeFaculty) {
    const payrollId = sanitizeStr(`${fac.id}_${cleanMonth}`, 128);
    if (existingIds.has(payrollId)) {
      skippedCount++;
      continue;
    }

    const activeBatchCount = assignments.filter(
      (a) => a.facultyId === fac.id && a.status === "Active"
    ).length;

    const baseAmount =
      fac.salaryType === "Per Lecture"
        ? 0
        : fac.salaryType === "Per Batch"
        ? safePaise(fac.baseSalary) * Math.max(1, activeBatchCount)
        : safePaise(fac.baseSalary);
    const ratePerLecture = fac.salaryType === "Per Lecture" ? safePaise(fac.ratePerLecture) : 0;
    const lecturesTaken = 0;
    const netPayable = computePayrollNetPayablePaise({
      salaryType: fac.salaryType,
      baseAmount,
      lecturesTaken,
      ratePerLecture,
      bonus: 0,
      deductions: 0,
      advanceAdjusted: 0
    });

    toCreate.push({
      id: payrollId,
      facultyId: fac.id,
      facultyName: sanitizeStr(fac.name, 120),
      month: cleanMonth,
      salaryType: fac.salaryType,
      baseAmount,
      lecturesTaken,
      ratePerLecture,
      bonus: 0,
      deductions: 0,
      advanceAdjusted: 0,
      netPayable,
      status: "Pending",
      remarks:
        fac.salaryType === "Per Batch"
          ? `Calculated across ${Math.max(1, activeBatchCount)} active batch(es).`
          : "",
      updatedBy,
      updatedByUid: uid
    });
  }

  if (toCreate.length > 0) {
    const CHUNK = 400;
    for (let i = 0; i < toCreate.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const item of toCreate.slice(i, i + CHUNK)) {
        batch.set(
          doc(db, "trainerPayroll", item.id),
          cleanOptionalFields({
            ...item,
            remarks: item.remarks || undefined,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          })
        );
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, "trainerPayroll");
      }
    }

    await appendAuditLogDoc(
      user,
      "Payroll",
      "Create",
      `Generated ${cleanMonth} payroll records for ${toCreate.length} active trainer(s).`
    );

    await notifyPayrollGeneratedBatch(user, toCreate, facultyProfiles, notificationContext);
  }

  return { createdCount: toCreate.length, skippedCount };
}

export async function updateTrainerPayrollDoc(
  user: User,
  payroll: TrainerPayroll,
  patch: {
    baseAmount?: number;
    lecturesTaken?: number;
    ratePerLecture?: number;
    bonus?: number;
    deductions?: number;
    advanceAdjusted?: number;
    remarks?: string;
  },
  notificationContext?: StaffNotificationContext
): Promise<TrainerPayroll> {
  assertAdminOrSuper(user, "edit trainer payroll");
  const uid = user.uid || user.id;
  const updatedBy = sanitizeStr(user.email || user.name || "Admin", 160);

  const baseAmount = patch.baseAmount !== undefined ? safePaise(patch.baseAmount) : safePaise(payroll.baseAmount);
  const lecturesTaken =
    patch.lecturesTaken !== undefined
      ? Math.max(0, Math.round(Number(patch.lecturesTaken || 0)))
      : Math.max(0, Math.round(Number(payroll.lecturesTaken || 0)));
  const ratePerLecture =
    patch.ratePerLecture !== undefined ? safePaise(patch.ratePerLecture) : safePaise(payroll.ratePerLecture);
  const bonus = patch.bonus !== undefined ? safePaise(patch.bonus) : safePaise(payroll.bonus);
  const deductions =
    patch.deductions !== undefined ? safePaise(patch.deductions) : safePaise(payroll.deductions);
  const advanceAdjusted =
    patch.advanceAdjusted !== undefined
      ? safePaise(patch.advanceAdjusted)
      : safePaise(payroll.advanceAdjusted);
  const remarks = patch.remarks !== undefined ? sanitizeStr(patch.remarks, 500) : sanitizeStr(payroll.remarks || "", 500);

  const netPayable = computePayrollNetPayablePaise({
    salaryType: payroll.salaryType,
    baseAmount,
    lecturesTaken,
    ratePerLecture,
    bonus,
    deductions,
    advanceAdjusted
  });

  try {
    await updateDoc(doc(db, "trainerPayroll", payroll.id), {
      baseAmount,
      lecturesTaken,
      ratePerLecture,
      bonus,
      deductions,
      advanceAdjusted,
      netPayable,
      remarks,
      updatedBy,
      updatedByUid: uid,
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `trainerPayroll/${payroll.id}`);
  }

  await appendAuditLogDoc(
    user,
    "Payroll",
    "Update",
    `Updated ${payroll.month} payroll for ${payroll.facultyName || payroll.facultyId}: Net Payable ${formatINRFromPaise(netPayable)}.`
  );

  const updatedPayroll: TrainerPayroll = {
    ...payroll,
    baseAmount,
    lecturesTaken,
    ratePerLecture,
    bonus,
    deductions,
    advanceAdjusted,
    netPayable,
    remarks,
    updatedBy,
    updatedByUid: uid,
    updatedAt: new Date().toISOString()
  };

  const hasFinancialChange =
    netPayable !== safePaise(payroll.netPayable) ||
    bonus !== safePaise(payroll.bonus) ||
    deductions !== safePaise(payroll.deductions) ||
    advanceAdjusted !== safePaise(payroll.advanceAdjusted) ||
    lecturesTaken !== Number(payroll.lecturesTaken || 0);
  if (hasFinancialChange && payroll.status !== "Paid") {
    await notifyPayrollUpdated(user, updatedPayroll, notificationContext);
  }

  return updatedPayroll;
}

export async function markTrainerPayrollPaidDoc(
  user: User,
  payroll: TrainerPayroll,
  facultyName: string,
  paymentInfo: {
    paymentDate: string;
    paymentMode: "UPI" | "Cash" | "Bank Transfer" | "Card" | "Cheque";
    transactionRef?: string;
    remarks?: string;
  },
  notificationContext?: StaffNotificationContext
): Promise<{ linkedExpenseId: string; expenseCreated: boolean }> {
  assertAdminOrSuper(user, "mark trainer payroll paid");
  const uid = user.uid || user.id;
  const updatedBy = sanitizeStr(user.email || user.name || "Admin", 160);
  const paymentDate = sanitizeStr(paymentInfo.paymentDate || new Date().toISOString().split("T")[0], 40);
  const paymentMode = paymentInfo.paymentMode || "Bank Transfer";
  const transactionRef = paymentInfo.transactionRef ? sanitizeStr(paymentInfo.transactionRef, 120) : "";
  const remarks = paymentInfo.remarks !== undefined ? sanitizeStr(paymentInfo.remarks, 500) : sanitizeStr(payroll.remarks || "", 500);
  const resolvedFacultyName = sanitizeStr(facultyName || payroll.facultyName || "Trainer", 120);

  const payrollRef = doc(db, "trainerPayroll", payroll.id);
  let latestSnap;
  try {
    latestSnap = await getDoc(payrollRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `trainerPayroll/${payroll.id}`);
  }

  const latestData = latestSnap?.exists() ? (latestSnap.data() as any) : null;
  const existingExpenseId = latestData?.linkedExpenseId || payroll.linkedExpenseId;

  if (existingExpenseId) {
    // Re-marking/updating payment info when an Expense already exists NEVER creates a duplicate Expense.
    try {
      await updateDoc(payrollRef, {
        status: "Paid",
        paymentDate,
        paymentMode,
        transactionRef,
        remarks,
        updatedBy,
        updatedByUid: uid,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `trainerPayroll/${payroll.id}`);
    }

    await appendAuditLogDoc(
      user,
      "Payroll",
      "Update",
      `Updated payment metadata for ${payroll.month} payroll (${resolvedFacultyName}); linked expense ${existingExpenseId} preserved.`
    );

    await notifyPayrollPaid(
      user,
      { ...payroll, status: "Paid", paymentDate, paymentMode, transactionRef, remarks },
      resolvedFacultyName,
      transactionRef || paymentMode,
      notificationContext
    );

    return { linkedExpenseId: String(existingExpenseId), expenseCreated: false };
  }

  const expenseId = makeDocId("exp");
  const netPayable = safePaise(latestData?.netPayable ?? payroll.netPayable);
  const batch = writeBatch(db);

  batch.set(
    doc(db, "expenses", expenseId),
    cleanOptionalFields({
      id: expenseId,
      date: paymentDate,
      category: "Trainer Salaries",
      amount: netPayable,
      vendor: sanitizeStr(`${resolvedFacultyName} (Faculty)`, 160),
      paidTo: sanitizeStr(resolvedFacultyName, 160),
      description: sanitizeStr(
        `Trainer Payroll (${payroll.month}) - ${resolvedFacultyName}${remarks ? ` · ${remarks}` : ""}`,
        500
      ),
      paymentMethod: paymentMode,
      referenceNumber: transactionRef || `PAY-${payroll.month}-${payroll.facultyId.slice(-6).toUpperCase()}`,
      status: "Paid",
      addedBy: sanitizeStr(user.email || "admin@bugspotter.in", 160),
      linkedPayrollId: payroll.id,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    })
  );

  batch.update(payrollRef, {
    status: "Paid",
    paymentDate,
    paymentMode,
    transactionRef,
    remarks,
    linkedExpenseId: expenseId,
    updatedBy,
    updatedByUid: uid,
    updatedAt: serverTimestamp()
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `trainerPayroll/${payroll.id}`);
  }

  await appendAuditLogDoc(
    user,
    "Payroll",
    "Payment",
    `Marked ${payroll.month} payroll Paid for ${resolvedFacultyName} (${formatINRFromPaise(netPayable)}) and created Trainer Salaries expense (${expenseId}).`
  );

  await notifyPayrollPaid(
    user,
    {
      ...payroll,
      netPayable,
      status: "Paid",
      paymentDate,
      paymentMode,
      transactionRef,
      remarks,
      linkedExpenseId: expenseId
    },
    resolvedFacultyName,
    transactionRef || paymentMode,
    notificationContext
  );

  return { linkedExpenseId: expenseId, expenseCreated: true };
}

export async function softDeleteCourseDoc(
  user: User,
  course: Course,
  options?: SoftDeleteRequestOptions
): Promise<void> {
  const actor = resolveSoftDeleteActor(user);
  const deleteBatchId = createDeleteBatchId();
  const reason = options?.reason ? sanitizeStr(options.reason, 500) : "";
  try {
    await updateDoc(
      doc(db, "courses", course.id),
      buildSoftDeleteFields(actor, {
        originalCollection: "courses",
        reason,
        retentionDays: options?.retentionDays,
        deleteBatchId
      })
    );
    const sylSnap = await getDoc(doc(db, "courseSyllabi", course.id)).catch(() => null);
    if (sylSnap && sylSnap.exists()) {
      await updateDoc(
        doc(db, "courseSyllabi", course.id),
        buildSoftDeleteFields(actor, {
          originalCollection: "courseSyllabi",
          reason,
          retentionDays: options?.retentionDays,
          deleteBatchId
        })
      ).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `courses/${course.id}`);
  }

  await appendAuditLogDoc(
    user,
    "Course",
    "Delete",
    `Moved course '${course.name}' (${course.code}) to Recycle Bin.${reason ? ` Reason: ${reason}` : ""}`
  );
}

export async function softDeleteBatchDoc(
  user: User,
  batch: Batch,
  options?: SoftDeleteRequestOptions
): Promise<void> {
  const actor = resolveSoftDeleteActor(user);
  const deleteBatchId = createDeleteBatchId();
  const reason = options?.reason ? sanitizeStr(options.reason, 500) : "";
  try {
    await updateDoc(
      doc(db, "batches", batch.id),
      buildSoftDeleteFields(actor, {
        originalCollection: "batches",
        reason,
        retentionDays: options?.retentionDays,
        deleteBatchId
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `batches/${batch.id}`);
  }

  await appendAuditLogDoc(
    user,
    "Batch",
    "Delete",
    `Moved batch '${batch.name}' (${batch.id}) to Recycle Bin.${reason ? ` Reason: ${reason}` : ""}`
  );
}

export async function softDeleteFacultyProfileDoc(
  user: User,
  faculty: FacultyProfile,
  options?: SoftDeleteRequestOptions
): Promise<void> {
  assertAdminOrSuper(user, "delete faculty profiles");
  const actor = resolveSoftDeleteActor(user);
  const deleteBatchId = createDeleteBatchId();
  const reason = options?.reason ? sanitizeStr(options.reason, 500) : "";

  try {
    await updateDoc(
      doc(db, "facultyProfiles", faculty.id),
      buildSoftDeleteFields(actor, {
        originalCollection: "facultyProfiles",
        reason,
        retentionDays: options?.retentionDays,
        deleteBatchId
      })
    );

    // Cascade soft-delete active trainerBatchAssignments for this faculty (never touch trainerPayroll)
    const { active: activeAsg } = await fetchActiveDocs<{ id: string }>(
      query(collection(db, "trainerBatchAssignments"), where("facultyId", "==", faculty.id), limit(100))
    );
    if (activeAsg.length > 0) {
      const wb = writeBatch(db);
      const asgDeleteMeta = buildSoftDeleteFields(actor, {
        originalCollection: "trainerBatchAssignments",
        reason,
        retentionDays: options?.retentionDays,
        deleteBatchId
      });
      activeAsg.forEach((a) => wb.update(doc(db, "trainerBatchAssignments", a.id), asgDeleteMeta));
      await wb.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `facultyProfiles/${faculty.id}`);
  }

  await appendAuditLogDoc(
    user,
    "Faculty",
    "Delete",
    `Moved faculty profile '${faculty.name}' (${faculty.email}) to Recycle Bin.${
      reason ? ` Reason: ${reason}` : ""
    }`
  );
}

export async function softDeleteTeacherDoc(
  user: User,
  teacher: TeacherProfile,
  options?: SoftDeleteRequestOptions
): Promise<void> {
  assertAdminOrSuper(user, "delete teacher/trainer accounts");
  const actor = resolveSoftDeleteActor(user);
  const actorUid = actor.uid || actor.id;
  if (teacher.uid === actorUid) {
    throw new Error("You cannot delete your own active session account.");
  }

  const deleteBatchId = createDeleteBatchId();
  const reason = options?.reason ? sanitizeStr(options.reason, 500) : "";

  const teacherDeleteFields = buildSoftDeleteFields(actor, {
    originalCollection: "teachers",
    reason,
    retentionDays: options?.retentionDays,
    deleteBatchId
  });
  const userDeleteFields = buildSoftDeleteFields(actor, {
    originalCollection: "users",
    reason,
    retentionDays: options?.retentionDays,
    deleteBatchId,
    includeUpdatedAt: false
  });

  const wb = writeBatch(db);

  wb.update(doc(db, "teachers", teacher.uid), {
    active: false,
    assignedBatchIds: [],
    ...teacherDeleteFields
  });

  // Revoke portal access immediately on linked /users/{uid} (if present)
  try {
    const uSnap = await getDoc(doc(db, "users", teacher.uid));
    if (uSnap.exists()) {
      wb.update(doc(db, "users", teacher.uid), {
        status: "disabled",
        ...userDeleteFields
      });
    }
  } catch {
    // proceed with teacher record soft-delete
  }

  // Soft-delete active batchAssignments for this teacher
  try {
    const { active: activeBatchAsg } = await fetchActiveDocs<{ id: string }>(
      query(collection(db, "batchAssignments"), where("teacherId", "==", teacher.uid), limit(100))
    );
    const asgMeta = buildSoftDeleteFields(actor, {
      originalCollection: "batchAssignments",
      reason,
      retentionDays: options?.retentionDays,
      deleteBatchId
    });
    activeBatchAsg.forEach((a) => wb.update(doc(db, "batchAssignments", a.id), asgMeta));
  } catch {
    // non-fatal
  }

  // Soft-delete linked facultyProfile & trainerBatchAssignments if present (trainerPayroll remains untouched)
  if (teacher.facultyProfileId) {
    try {
      const facSnap = await getDoc(doc(db, "facultyProfiles", teacher.facultyProfileId));
      if (facSnap.exists() && !isRecordDeleted(facSnap.data())) {
        wb.update(
          doc(db, "facultyProfiles", teacher.facultyProfileId),
          buildSoftDeleteFields(actor, {
            originalCollection: "facultyProfiles",
            reason,
            retentionDays: options?.retentionDays,
            deleteBatchId
          })
        );
      }
      const { active: tbaList } = await fetchActiveDocs<{ id: string }>(
        query(
          collection(db, "trainerBatchAssignments"),
          where("facultyId", "==", teacher.facultyProfileId),
          limit(100)
        )
      );
      const tbaMeta = buildSoftDeleteFields(actor, {
        originalCollection: "trainerBatchAssignments",
        reason,
        retentionDays: options?.retentionDays,
        deleteBatchId
      });
      tbaList.forEach((a) => wb.update(doc(db, "trainerBatchAssignments", a.id), tbaMeta));
    } catch {
      // non-fatal
    }
  }

  try {
    await wb.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `teachers/${teacher.uid}`);
  }

  await appendAuditLogDoc(
    user,
    "Teacher",
    "Delete",
    `Moved trainer '${teacher.name}' (${teacher.email}) to Recycle Bin and revoked portal access.${
      reason ? ` Reason: ${reason}` : ""
    }`,
    teacher.uid
  );
}

export async function softDeleteDocumentRefDoc(
  user: User,
  payload: {
    entityType: "student" | "teacher";
    entityId: string;
    entityName: string;
    documentKind: "photo" | "idProof" | "admissionForm" | "resume" | "teacherPhoto";
    documentLabel: string;
    fileUrl?: string;
    fileName?: string;
    studentField?: "documentPhotoStatus" | "documentIdProofStatus" | "documentAdmissionFormStatus";
    reason?: string;
    retentionDays?: number;
  }
): Promise<void> {
  const actor = resolveSoftDeleteActor(user);
  const uid = actor.uid || actor.id;
  const id = makeDocId("rdoc");
  const deleteBatchId = createDeleteBatchId();
  const reason = payload.reason ? sanitizeStr(payload.reason, 500) : "";

  const recycleDocBody = cleanOptionalFields({
    id,
    entityType: payload.entityType,
    entityId: payload.entityId,
    entityName: sanitizeStr(payload.entityName, 160),
    documentKind: payload.documentKind,
    documentLabel: sanitizeStr(payload.documentLabel, 160),
    fileUrl: payload.fileUrl ? sanitizeStr(payload.fileUrl, 1000) : undefined,
    fileName: payload.fileName ? sanitizeStr(payload.fileName, 200) : undefined,
    studentField: payload.studentField,
    ...buildSoftDeleteFields(actor, {
      originalCollection: "recycleBinDocuments",
      reason,
      retentionDays: payload.retentionDays,
      deleteBatchId,
      includeUpdatedAt: false
    }),
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  });

  try {
    await setDoc(doc(db, "recycleBinDocuments", id), recycleDocBody);

    if (payload.entityType === "student" && payload.studentField) {
      await updateDoc(doc(db, "students", payload.entityId), {
        [payload.studentField]: "Pending",
        updatedBy: sanitizeStr(user.email || user.name || uid, 160),
        updatedAt: serverTimestamp()
      });
    } else if (payload.entityType === "teacher") {
      if (payload.documentKind === "teacherPhoto") {
        await updateDoc(doc(db, "teachers", payload.entityId), {
          photoUrl: "",
          updatedAt: serverTimestamp()
        });
      } else if (payload.documentKind === "resume") {
        await updateDoc(doc(db, "teachers", payload.entityId), {
          resumeUrl: "",
          resumeFileName: "",
          updatedAt: serverTimestamp()
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `recycleBinDocuments/${id}`);
  }

  await appendAuditLogDoc(
    user,
    payload.entityType === "teacher" ? "Teacher" : "Student",
    "Delete",
    `Moved ${payload.documentLabel} for ${payload.entityName} to Recycle Bin (Storage file preserved).${
      reason ? ` Reason: ${reason}` : ""
    }`
  );
}

function buildRecycleEntryMeta(
  colName: RecycleBinCollectionName,
  id: string,
  data: Record<string, any>
): RecycleBinEntry {
  let label = String(data.name || data.title || data.documentLabel || id);
  let secondaryLabel = "";

  switch (colName) {
    case "students":
      label = String(data.name || id);
      secondaryLabel = [data.studentIdAuto, data.email, data.phone].filter(Boolean).join(" • ");
      break;
    case "courses":
      label = `${data.name || id}${data.code ? ` (${data.code})` : ""}`;
      secondaryLabel = data.duration || "Training Course";
      break;
    case "batches":
      label = String(data.name || id);
      secondaryLabel = [data.trainer, data.timings].filter(Boolean).join(" • ");
      break;
    case "facultyProfiles":
      label = String(data.name || id);
      secondaryLabel = [data.specialization, data.email].filter(Boolean).join(" • ");
      break;
    case "teachers":
      label = String(data.name || id);
      secondaryLabel = [data.email, data.qualification].filter(Boolean).join(" • ");
      break;
    case "teacherInvites":
      label = `${data.name || data.email || id}`;
      secondaryLabel = `Invite • ${data.email || ""}`;
      break;
    case "batchAssignments":
    case "trainerBatchAssignments":
      label = `${data.teacherName || data.facultyId || "Trainer"} -> ${data.batchName || data.batchId || "Batch"}`;
      secondaryLabel = data.subjectRole || "Batch Assignment";
      break;
    case "studentAttendanceSummary":
      label = `Attendance (${data.month || "Month"})`;
      secondaryLabel = `Student ${data.studentId || ""} • ${data.attendedClasses ?? 0}/${data.totalClasses ?? 0}`;
      break;
    case "recycleBinDocuments":
      label = `${data.documentLabel || "Document"} (${data.entityName || data.entityId || id})`;
      secondaryLabel = `${data.entityType === "teacher" ? "Trainer" : "Student"} Document${
        data.fileName ? ` • ${data.fileName}` : ""
      }`;
      break;
    case "users":
      label = String(data.name || data.email || id);
      secondaryLabel = `${data.role || "USER"} • ${data.email || ""}`;
      break;
    case "notifications":
      label = String(data.title || id);
      secondaryLabel = String(data.category || "Notification");
      break;
  }

  return {
    id,
    collection: colName,
    label,
    secondaryLabel,
    deletedAt: coerceToDate(data.deletedAt),
    deletedBy: String(data.deletedBy || ""),
    deletedByName: String(data.deletedByName || "Administrator"),
    deletedByEmail: String(data.deletedByEmail || ""),
    deletedByRole: String(data.deletedByRole || "ADMIN"),
    deleteReason: String(data.deleteReason || ""),
    expiresAt: coerceToDate(data.expiresAt),
    daysRemaining: computeDaysRemaining(data.expiresAt),
    deleteBatchId: String(data.deleteBatchId || ""),
    rawData: data
  };
}

export async function loadRecycleBinItems(user: User): Promise<RecycleBinEntry[]> {
  assertAdminOrSuper(user, "view the Recycle Bin");

  const collectionsToScan: RecycleBinCollectionName[] = [
    "students",
    "courses",
    "batches",
    "facultyProfiles",
    "teachers",
    "teacherInvites",
    "batchAssignments",
    "trainerBatchAssignments",
    "studentAttendanceSummary",
    "recycleBinDocuments",
    "notifications"
  ];
  if (user.role === "SUPER_ADMIN") {
    collectionsToScan.push("users");
  }

  const entries: RecycleBinEntry[] = [];

  for (const colName of collectionsToScan) {
    try {
      if (colName === "notifications" && user.role !== "SUPER_ADMIN") {
        const uid = user.uid || user.id;
        const activeRole = normalizeNullableRole(user.role) || "ADMIN";
        const snap = await getDocs(
          query(
            collection(db, colName),
            where("recipientId", "in", getAllowedNotificationRecipientIds(uid, activeRole)),
            limit(250)
          )
        );
        for (const d of snap.docs) {
          const data = d.data() as Record<string, any>;
          if (data.isDeleted === true) {
            entries.push(buildRecycleEntryMeta(colName, d.id, data));
          }
        }
        continue;
      }
      const snap = await getDocs(
        query(collection(db, colName), where("isDeleted", "==", true), limit(250))
      );
      for (const d of snap.docs) {
        entries.push(buildRecycleEntryMeta(colName, d.id, d.data() as Record<string, any>));
      }
    } catch (err) {
      // Non-fatal per collection except permission diagnostics
      console.warn(`Recycle Bin read skipped for ${colName}:`, err);
    }
  }

  entries.sort((a, b) => {
    const tA = a.deletedAt ? a.deletedAt.getTime() : 0;
    const tB = b.deletedAt ? b.deletedAt.getTime() : 0;
    return tB - tA;
  });

  return entries;
}

export async function restoreRecycleBinItemDoc(
  user: User,
  item: RecycleBinEntry,
  context?: { batches?: Batch[] }
): Promise<void> {
  assertAdminOrSuper(user, "restore Recycle Bin records");
  const actor = resolveSoftDeleteActor(user);
  const restoreMeta = buildRestoreFields(actor);

  try {
    if (item.collection === "students") {
      const batchId = item.rawData.batchId as string | undefined;
      const wb = writeBatch(db);
      wb.update(doc(db, "students", item.id), restoreMeta);

      const rosterSnap = await getDoc(doc(db, "studentRoster", item.id)).catch(() => null);
      if (rosterSnap && rosterSnap.exists() && isRecordDeleted(rosterSnap.data())) {
        wb.update(doc(db, "studentRoster", item.id), restoreMeta);
      }

      const attSnap = await getDocs(
        query(
          collection(db, "studentAttendanceSummary"),
          where("studentId", "==", item.id),
          limit(120)
        )
      ).catch(() => null);
      if (attSnap) {
        for (const d of attSnap.docs) {
          const data = d.data();
          if (
            isRecordDeleted(data) &&
            (!item.deleteBatchId || data.deleteBatchId === item.deleteBatchId)
          ) {
            wb.update(d.ref, restoreMeta);
          }
        }
      }

      if (batchId) {
        const batchSnap = await getDoc(doc(db, "batches", batchId)).catch(() => null);
        if (batchSnap && batchSnap.exists() && !isRecordDeleted(batchSnap.data())) {
          const currentFilled = Number(batchSnap.data().filledSeats ?? 0);
          wb.update(doc(db, "batches", batchId), {
            filledSeats: currentFilled + 1,
            updatedAt: serverTimestamp()
          });
        } else {
          const memBatch = context?.batches?.find((b) => b.id === batchId);
          if (memBatch) {
            wb.update(doc(db, "batches", batchId), {
              filledSeats: Number(memBatch.filledSeats || 0) + 1,
              updatedAt: serverTimestamp()
            });
          }
        }
      }

      await wb.commit();
    } else if (item.collection === "courses") {
      const wb = writeBatch(db);
      wb.update(doc(db, "courses", item.id), restoreMeta);
      const sylSnap = await getDoc(doc(db, "courseSyllabi", item.id)).catch(() => null);
      if (sylSnap && sylSnap.exists() && isRecordDeleted(sylSnap.data())) {
        wb.update(doc(db, "courseSyllabi", item.id), restoreMeta);
      }
      await wb.commit();
    } else if (item.collection === "facultyProfiles") {
      const wb = writeBatch(db);
      wb.update(doc(db, "facultyProfiles", item.id), restoreMeta);
      const tbaSnap = await getDocs(
        query(
          collection(db, "trainerBatchAssignments"),
          where("facultyId", "==", item.id),
          limit(100)
        )
      ).catch(() => null);
      if (tbaSnap) {
        for (const d of tbaSnap.docs) {
          const data = d.data();
          if (
            isRecordDeleted(data) &&
            (!item.deleteBatchId || data.deleteBatchId === item.deleteBatchId)
          ) {
            wb.update(d.ref, restoreMeta);
          }
        }
      }
      await wb.commit();
    } else if (item.collection === "teachers") {
      const wb = writeBatch(db);
      const restoredBatchIds: string[] = [];

      const baSnap = await getDocs(
        query(
          collection(db, "batchAssignments"),
          where("teacherId", "==", item.id),
          limit(100)
        )
      ).catch(() => null);

      if (baSnap) {
        for (const d of baSnap.docs) {
          const data = d.data();
          if (
            isRecordDeleted(data) &&
            (!item.deleteBatchId || data.deleteBatchId === item.deleteBatchId)
          ) {
            wb.update(d.ref, restoreMeta);
            if (data.status === "Active" && typeof data.batchId === "string") {
              restoredBatchIds.push(data.batchId);
            }
          } else if (!isRecordDeleted(data) && data.status === "Active" && typeof data.batchId === "string") {
            restoredBatchIds.push(data.batchId);
          }
        }
      }

      wb.update(
        doc(db, "teachers", item.id),
        buildTeacherRestoreFields(actor, Array.from(new Set(restoredBatchIds)))
      );

      const uSnap = await getDoc(doc(db, "users", item.id)).catch(() => null);
      if (uSnap && uSnap.exists() && isRecordDeleted(uSnap.data())) {
        wb.update(doc(db, "users", item.id), buildUserRestoreFields(actor, "active"));
      }

      const facultyId = item.rawData.facultyProfileId as string | undefined;
      if (facultyId) {
        const facSnap = await getDoc(doc(db, "facultyProfiles", facultyId)).catch(() => null);
        if (facSnap && facSnap.exists() && isRecordDeleted(facSnap.data())) {
          wb.update(doc(db, "facultyProfiles", facultyId), restoreMeta);
        }
        const tbaSnap = await getDocs(
          query(
            collection(db, "trainerBatchAssignments"),
            where("facultyId", "==", facultyId),
            limit(100)
          )
        ).catch(() => null);
        if (tbaSnap) {
          for (const d of tbaSnap.docs) {
            const data = d.data();
            if (
              isRecordDeleted(data) &&
              (!item.deleteBatchId || data.deleteBatchId === item.deleteBatchId)
            ) {
              wb.update(d.ref, restoreMeta);
            }
          }
        }
      }

      await wb.commit();
    } else if (item.collection === "users") {
      if (user.role !== "SUPER_ADMIN") {
        throw new Error("Only SUPER_ADMIN can restore deleted user accounts.");
      }
      const wb = writeBatch(db);
      wb.update(doc(db, "users", item.id), buildUserRestoreFields(actor, "active"));
      if (item.rawData.role === "TEACHER") {
        const tSnap = await getDoc(doc(db, "teachers", item.id)).catch(() => null);
        if (tSnap && tSnap.exists() && isRecordDeleted(tSnap.data())) {
          wb.update(doc(db, "teachers", item.id), buildTeacherRestoreFields(actor, []));
        }
      }
      await wb.commit();
    } else if (item.collection === "recycleBinDocuments") {
      const entityType = item.rawData.entityType as "student" | "teacher" | undefined;
      const entityId = item.rawData.entityId as string | undefined;
      const wb = writeBatch(db);

      wb.update(doc(db, "recycleBinDocuments", item.id), restoreMeta);

      if (entityType === "student" && entityId && item.rawData.studentField) {
        const stSnap = await getDoc(doc(db, "students", entityId)).catch(() => null);
        if (stSnap && stSnap.exists()) {
          wb.update(doc(db, "students", entityId), {
            [item.rawData.studentField]: "Uploaded",
            updatedBy: sanitizeStr(user.email || user.name || actor.uid, 160),
            updatedAt: serverTimestamp()
          });
        }
      } else if (entityType === "teacher" && entityId) {
        const tSnap = await getDoc(doc(db, "teachers", entityId)).catch(() => null);
        if (tSnap && tSnap.exists()) {
          if (item.rawData.documentKind === "teacherPhoto" && item.rawData.fileUrl) {
            wb.update(doc(db, "teachers", entityId), {
              photoUrl: sanitizeStr(item.rawData.fileUrl, 1000),
              updatedAt: serverTimestamp()
            });
          } else if (item.rawData.documentKind === "resume" && item.rawData.fileUrl) {
            wb.update(doc(db, "teachers", entityId), {
              resumeUrl: sanitizeStr(item.rawData.fileUrl, 1000),
              ...(item.rawData.fileName
                ? { resumeFileName: sanitizeStr(item.rawData.fileName, 200) }
                : {}),
              updatedAt: serverTimestamp()
            });
          }
        }
      }

      await wb.commit();
    } else {
      await updateDoc(doc(db, item.collection, item.id), restoreMeta);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${item.collection}/${item.id}`);
  }

  await appendAuditLogDoc(
    user,
    "RecycleBin",
    "Restore",
    `Restored ${item.collection} record '${item.label}' (${item.id}) from Recycle Bin.`
  );
}

export async function bulkRestoreRecycleBinItemsDocs(
  user: User,
  items: RecycleBinEntry[],
  context?: { batches?: Batch[] }
): Promise<number> {
  assertAdminOrSuper(user, "restore Recycle Bin records");
  let count = 0;
  for (const item of items) {
    await restoreRecycleBinItemDoc(user, item, context);
    count += 1;
  }
  return count;
}

export async function purgeRecycleBinItemDoc(
  user: User,
  item: RecycleBinEntry
): Promise<void> {
  if (user.role !== "SUPER_ADMIN") {
    throw new Error("Access denied: Only SUPER_ADMIN can permanently purge Recycle Bin items.");
  }
  assertCollectionDeletable(item.collection);

  try {
    const wb = writeBatch(db);
    wb.delete(doc(db, item.collection, item.id));

    if (item.collection === "students") {
      const rosterSnap = await getDoc(doc(db, "studentRoster", item.id)).catch(() => null);
      if (rosterSnap && rosterSnap.exists() && isRecordDeleted(rosterSnap.data())) {
        wb.delete(doc(db, "studentRoster", item.id));
      }
      const attSnap = await getDocs(
        query(
          collection(db, "studentAttendanceSummary"),
          where("studentId", "==", item.id),
          limit(120)
        )
      ).catch(() => null);
      if (attSnap) {
        attSnap.docs.forEach((d) => {
          if (isRecordDeleted(d.data())) wb.delete(d.ref);
        });
      }
    } else if (item.collection === "courses") {
      const sylSnap = await getDoc(doc(db, "courseSyllabi", item.id)).catch(() => null);
      if (sylSnap && sylSnap.exists() && isRecordDeleted(sylSnap.data())) {
        wb.delete(doc(db, "courseSyllabi", item.id));
      }
    } else if (item.collection === "facultyProfiles") {
      const tbaSnap = await getDocs(
        query(
          collection(db, "trainerBatchAssignments"),
          where("facultyId", "==", item.id),
          limit(100)
        )
      ).catch(() => null);
      if (tbaSnap) {
        tbaSnap.docs.forEach((d) => {
          if (isRecordDeleted(d.data())) wb.delete(d.ref);
        });
      }
    } else if (item.collection === "teachers") {
      const baSnap = await getDocs(
        query(
          collection(db, "batchAssignments"),
          where("teacherId", "==", item.id),
          limit(100)
        )
      ).catch(() => null);
      if (baSnap) {
        baSnap.docs.forEach((d) => {
          if (isRecordDeleted(d.data())) wb.delete(d.ref);
        });
      }
      const uSnap = await getDoc(doc(db, "users", item.id)).catch(() => null);
      if (uSnap && uSnap.exists() && isRecordDeleted(uSnap.data())) {
        wb.delete(doc(db, "users", item.id));
      }
    }

    await wb.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${item.collection}/${item.id}`);
  }

  await appendAuditLogDoc(
    user,
    "RecycleBin",
    "Purge",
    `Permanently purged ${item.collection} record '${item.label}' (${item.id}) from database.`
  );
}

export async function bulkPurgeRecycleBinItemsDocs(
  user: User,
  items: RecycleBinEntry[]
): Promise<number> {
  if (user.role !== "SUPER_ADMIN") {
    throw new Error("Access denied: Only SUPER_ADMIN can purge Recycle Bin items.");
  }
  let purged = 0;
  for (const item of items) {
    assertCollectionDeletable(item.collection);
    await purgeRecycleBinItemDoc(user, item);
    purged += 1;
  }
  return purged;
}

