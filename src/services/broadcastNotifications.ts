import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query
} from "firebase/firestore";
import { db } from "../firebase";
import {
  Batch,
  Course,
  InstituteSettings,
  NotificationCategory,
  NotificationChannel,
  NotificationPreference,
  NotificationPriority,
  NotificationRule,
  NotificationTemplate,
  Student,
  TeacherProfile,
  User
} from "../types";
import {
  BroadcastAudienceType,
  getIstDateString,
  getSmsAllowanceStatus,
  mergeNotificationPreferences,
  resolveBroadcastTargets
} from "../utils/notificationEngine";
import {
  appendAuditLogDoc,
  dispatchEngineNotificationDoc
} from "./erpFirestore";

export interface ManualBroadcastInput {
  audienceType: BroadcastAudienceType;
  selectedIds?: string[];
  selectedBatchId?: string;
  selectedCourseId?: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  channels: NotificationChannel[];
  title: string;
  message: string;
  emailSubject?: string;
  emailBody?: string;
  smsBody?: string;
  dltTemplateId?: string;
  respectQuietHours: boolean;
  linkTab?: string;
  linkLabel?: string;
}

export interface ManualBroadcastResult {
  broadcastId: string;
  audienceType: BroadcastAudienceType;
  recipientsTargeted: number;
  sentCount: number;
  queuedCount: number;
  failedOrSkippedCount: number;
  excludedDeletedCount: number;
  inAppSent: number;
  emailSent: number;
  smsSent: number;
  errors: string[];
}

async function fetchSettingsSafe(provided?: InstituteSettings | null): Promise<InstituteSettings | null> {
  if (provided) return provided;
  try {
    const snap = await getDoc(doc(db, "settings", "default"));
    return snap.exists() ? (snap.data() as InstituteSettings) : null;
  } catch {
    return null;
  }
}

async function fetchRecipientPrefSafe(uid: string): Promise<NotificationPreference | null> {
  try {
    const snap = await getDoc(doc(db, "notificationPreferences", uid));
    return mergeNotificationPreferences(
      snap.exists() ? (snap.data() as Partial<NotificationPreference>) : null,
      uid
    );
  } catch {
    return null;
  }
}

async function fetchUsersFallback(actor: User, provided?: User[]): Promise<User[]> {
  if (provided && provided.length > 0) return provided;
  try {
    const snap = await getDocs(query(collection(db, "users"), limit(250)));
    return snap.docs.map((d) => {
      const raw = d.data() as User;
      return { ...raw, id: d.id, uid: raw.uid || d.id };
    });
  } catch {
    return [actor];
  }
}

const AUDIENCE_LABELS: Record<BroadcastAudienceType, string> = {
  all_staff: "All Active Staff",
  teachers: "Active Trainers",
  admins: "Active Admins",
  specific_users: "Selected Staff",
  all_students: "All Active Students",
  batch_students: "Batch Students",
  course_students: "Course Students",
  specific_students: "Selected Students"
};

export async function dispatchManualBroadcast(
  actor: User,
  input: ManualBroadcastInput,
  ctx?: {
    users?: User[];
    teachers?: TeacherProfile[];
    students?: Student[];
    courses?: Course[];
    batches?: Batch[];
    settings?: InstituteSettings | null;
  }
): Promise<ManualBroadcastResult> {
  if (actor.role !== "ADMIN" && actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Admin or Super Admin can send manual broadcasts.");
  }

  const title = String(input.title || "").trim();
  const message = String(input.message || "").trim();
  if (!title || !message) {
    throw new Error("Broadcast title and message are required.");
  }

  const rawChannels = Array.from(new Set(input.channels || []));
  if (rawChannels.length === 0) {
    throw new Error("Select at least one delivery channel (In-App, Email, or SMS).");
  }

  const users = await fetchUsersFallback(actor, ctx?.users);
  const resolved = resolveBroadcastTargets({
    audienceType: input.audienceType,
    users,
    teachers: ctx?.teachers || [],
    students: ctx?.students || [],
    courses: ctx?.courses || [],
    batches: ctx?.batches || [],
    selectedIds: input.selectedIds,
    selectedBatchId: input.selectedBatchId,
    selectedCourseId: input.selectedCourseId
  });

  if (resolved.targets.length === 0) {
    throw new Error(
      "No active eligible recipients matched the selected audience (Recycle Bin and inactive records are automatically excluded)."
    );
  }

  const hasOnlyInApp = rawChannels.length === 1 && rawChannels[0] === "in_app";
  const allTargetsAreStudents = resolved.targets.every((t) => t.targetType === "student");
  if (allTargetsAreStudents && hasOnlyInApp) {
    throw new Error(
      "Student broadcasts require Email or SMS because students do not have staff portal In-App accounts."
    );
  }

  let workingSettings = await fetchSettingsSafe(ctx?.settings);
  const broadcastId = `bcast-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const monthStr = getIstDateString().slice(0, 7);

  let sentCount = 0;
  let queuedCount = 0;
  let failedOrSkippedCount = 0;
  let inAppSent = 0;
  let emailSent = 0;
  let smsSent = 0;
  const errors: string[] = [];

  for (const target of resolved.targets) {
    const effectiveChannels =
      target.targetType === "student"
        ? rawChannels.filter((c) => c !== "in_app")
        : rawChannels;

    if (effectiveChannels.length === 0) {
      failedOrSkippedCount++;
      continue;
    }

    const rule: NotificationRule = {
      id: "rule-manual-broadcast",
      eventKey: "manual_broadcast",
      name: `Manual Broadcast (${AUDIENCE_LABELS[input.audienceType]})`,
      description: "Administrator manual broadcast announcement",
      category: input.category,
      recipientRoles: [target.recipientRole || "ADMIN"] as NotificationRule["recipientRoles"],
      triggerType: "event",
      priority: input.priority,
      enabled: true,
      channels: effectiveChannels,
      templateId: "tpl-manual-broadcast",
      dedupePeriod: "per_event",
      respectQuietHours: input.respectQuietHours
    };

    const template: NotificationTemplate = {
      id: "tpl-manual-broadcast",
      key: "manual_broadcast",
      name: "Manual Broadcast",
      category: input.category,
      priority: input.priority,
      inAppTitle: title,
      inAppBody: message,
      emailSubject: String(input.emailSubject || "").trim() || title,
      emailBody: String(input.emailBody || "").trim() || message,
      smsBody: String(input.smsBody || "").trim() || message,
      dltTemplateId: String(input.dltTemplateId || "").trim() || undefined,
      variables: ["name", "batch", "course", "month"],
      active: true
    };

    const prefs =
      target.targetType === "user" && target.recipientId
        ? await fetchRecipientPrefSafe(target.recipientId)
        : null;

    try {
      const res = await dispatchEngineNotificationDoc(actor, {
        rule,
        template,
        variables: {
          name: target.label,
          course: target.courseName || "BugSpotter ERP",
          batch: target.batchName || "General",
          month: monthStr
        },
        recipientId: target.recipientId,
        recipientEmail: target.recipientEmail,
        recipientPhone: target.recipientPhone,
        recipientLabel: target.label,
        recipientRole: target.recipientRole,
        eventUniqueId: `${broadcastId}_${target.key}`,
        link: input.linkTab
          ? { tab: input.linkTab, label: input.linkLabel || input.linkTab }
          : undefined,
        settings: workingSettings,
        recipientPreferences: prefs,
        existingLogs: [],
        targetIsDeleted: false,
        skipAuditLog: true
      });

      if (res.dispatchedChannels.length > 0) {
        sentCount++;
        if (res.dispatchedChannels.includes("in_app")) inAppSent++;
        if (res.dispatchedChannels.includes("email")) emailSent++;
        if (res.dispatchedChannels.includes("sms")) {
          smsSent++;
          if (workingSettings) {
            const capState = getSmsAllowanceStatus(workingSettings);
            workingSettings = {
              ...workingSettings,
              dailySmsDate: capState.todayKey,
              dailySmsCount: capState.dailyUsed + 1,
              monthlySmsMonth: capState.monthKey,
              monthlySmsCount: capState.monthlyUsed + 1
            };
          }
        }
      }
      if (res.deferredChannels.length > 0) {
        queuedCount++;
      }
      if (res.dispatchedChannels.length === 0 && res.deferredChannels.length === 0) {
        failedOrSkippedCount++;
      }
    } catch (err: any) {
      failedOrSkippedCount++;
      if (errors.length < 5) {
        errors.push(`${target.label}: ${err?.message || "Dispatch failed"}`);
      }
    }
  }

  await appendAuditLogDoc(
    actor,
    "Notifications",
    "Create",
    `Manual Broadcast "${title}" (${AUDIENCE_LABELS[input.audienceType]} · ${rawChannels.join(
      ", "
    )}): ${resolved.targets.length} targeted — ${sentCount} sent, ${queuedCount} quiet-hours queued, ${failedOrSkippedCount} skipped/failed.`
  );

  return {
    broadcastId,
    audienceType: input.audienceType,
    recipientsTargeted: resolved.targets.length,
    sentCount,
    queuedCount,
    failedOrSkippedCount,
    excludedDeletedCount: resolved.excludedDeletedCount,
    inAppSent,
    emailSent,
    smsSent,
    errors
  };
}
