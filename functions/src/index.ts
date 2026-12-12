import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import {
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentWritten
} from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import {
  buildServerDedupeKey,
  dispatchNotificationPipeline,
  processQueuedQuietHoursNotifications,
  renderServerTemplate,
  resolveServerRuleAndTemplate,
  type DispatchRequestPayload
} from "./notificationEngine";

initializeApp();

const DATABASE_ID = "ai-studio-remixremixremixb-9ca5e860-e64f-41a0-8135-af884ce621c6";
const REGION = "asia-east1";

function getDb() {
  return getFirestore(DATABASE_ID);
}

async function assertCallerRole(uid: string, allowedRoles: string[]) {
  const db = getDb();
  const snap = await db.doc(`users/${uid}`).get();
  if (!snap.exists) {
    throw new HttpsError("permission-denied", "User profile not found.");
  }
  const data = snap.data() || {};
  if (data.isDeleted === true || data.status !== "active" || !allowedRoles.includes(String(data.role))) {
    throw new HttpsError("permission-denied", "Insufficient privileges for this operation.");
  }
  return data;
}

async function syncClaimsForUid(uid: string) {
  const db = getDb();
  const auth = getAuth();
  const userSnap = await db.doc(`users/${uid}`).get();
  if (!userSnap.exists) {
    return;
  }
  const userData = userSnap.data() || {};
  const role = String(userData.role || "CONTRIBUTOR");
  const isUserDeleted = userData.isDeleted === true;
  let isTeacherDeleted = false;
  let status = isUserDeleted ? "disabled" : String(userData.status || "active");

  let assignedBatchIds: string[] = [];
  if (role === "TEACHER" && !isUserDeleted) {
    const teacherSnap = await db.doc(`teachers/${uid}`).get();
    if (teacherSnap.exists) {
      const tData = teacherSnap.data() || {};
      if (tData.isDeleted === true) {
        isTeacherDeleted = true;
        status = "disabled";
        assignedBatchIds = [];
      } else if (Array.isArray(tData.assignedBatchIds)) {
        assignedBatchIds = tData.assignedBatchIds.slice(0, 30).map((b: unknown) => String(b));
      }
    }
  }

  await auth.setCustomUserClaims(uid, {
    role,
    status,
    isDeleted: isUserDeleted || isTeacherDeleted,
    teacherId: role === "TEACHER" && !isUserDeleted && !isTeacherDeleted ? uid : null,
    assignedBatchIds
  });
}

/**
 * Firestore trigger: syncs Firebase Custom Claims whenever /users/{uid} changes.
 */
export const syncUserRoleClaims = onDocumentWritten(
  {
    document: "users/{uid}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const uid = event.params.uid;
    if (!uid) return;
    await syncClaimsForUid(uid);
  }
);

/**
 * Firestore trigger: syncs Firebase Custom Claims whenever /teachers/{uid} assignedBatchIds or active changes.
 */
export const syncTeacherBatchClaims = onDocumentWritten(
  {
    document: "teachers/{uid}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const uid = event.params.uid;
    if (!uid) return;
    await syncClaimsForUid(uid);
  }
);

/**
 * Admin / Super Admin callable: approve or reject a pending trainer application,
 * assign initial batches, sync facultyProfiles & batchAssignments, set custom claims, and write auditLog.
 */
export const approveTeacherApplication = onCall(
  { region: REGION },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError("unauthenticated", "Authentication is required.");
    }
    const actorUid = request.auth.uid;
    const actor = await assertCallerRole(actorUid, ["SUPER_ADMIN", "ADMIN"]);

    const {
      teacherUid,
      decision,
      batchIds = [],
      rejectionReason = "",
      subjectRole = "Lead Instructor",
      hoursPerWeek = 10
    } = (request.data || {}) as {
      teacherUid?: string;
      decision?: "approve" | "reject";
      batchIds?: string[];
      rejectionReason?: string;
      subjectRole?: string;
      hoursPerWeek?: number;
    };

    if (!teacherUid || (decision !== "approve" && decision !== "reject")) {
      throw new HttpsError("invalid-argument", "teacherUid and valid decision ('approve' | 'reject') are required.");
    }

    const db = getDb();
    const teacherRef = db.doc(`teachers/${teacherUid}`);
    const userRef = db.doc(`users/${teacherUid}`);
    const [teacherSnap, userSnap] = await Promise.all([teacherRef.get(), userRef.get()]);

    if (!teacherSnap.exists || !userSnap.exists) {
      throw new HttpsError("not-found", "Teacher application record not found.");
    }

    const teacherData = teacherSnap.data() || {};
    const userData = userSnap.data() || {};
    if (teacherData.isDeleted === true || userData.isDeleted === true) {
      throw new HttpsError("failed-precondition", "Cannot review a soft-deleted trainer record. Restore it first.");
    }
    const batch = db.batch();

    if (decision === "reject") {
      batch.update(userRef, {
        role: "TEACHER",
        status: "rejected"
      });
      batch.update(teacherRef, {
        approvalStatus: "Rejected",
        active: false,
        assignedBatchIds: [],
        rejectionReason: String(rejectionReason || "Application declined by administrator.").slice(0, 500),
        updatedAt: FieldValue.serverTimestamp()
      });
      await batch.commit();

      await getAuth().setCustomUserClaims(teacherUid, {
        role: "TEACHER",
        status: "rejected",
        teacherId: teacherUid,
        assignedBatchIds: []
      });

      const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
      await db.doc(`auditLogs/${logId}`).set({
        id: logId,
        userId: actorUid,
        action: "status change",
        timestamp: FieldValue.serverTimestamp(),
        category: "Teacher",
        description: `Rejected trainer application for ${teacherData.name || teacherData.email}.`,
        userEmail: String(actor.email || ""),
        userRole: String(actor.role || "ADMIN"),
        targetUserId: teacherUid
      });

      try {
        const cfg = await resolveServerRuleAndTemplate(db, {
          ruleId: "rule-teacher-decision",
          templateId: "tpl-teacher-decision",
          category: "Approvals",
          priority: "critical",
          channels: ["in_app", "email", "sms"],
          respectQuietHours: false,
          inAppTitle: "Trainer Account Status Updated",
          inAppBody: "Hello {name}, your BugSpotter trainer account status was updated for {batch}.",
          emailSubject: "BugSpotter ERP trainer application update",
          emailBody: "Hello {name}, your trainer onboarding status has been updated. Sign in to view details.",
          smsBody: "BugSpotter ERP: Hello {name}, your trainer onboarding status is updated. Check portal.",
          dltTemplateId: "DLT-BS-TRAINER-DECISION"
        });
        if (cfg.enabled) {
          const tName = String(teacherData.name || teacherData.email || "Trainer");
          const vars = {
            name: tName,
            batch: `Rejected (${String(rejectionReason || "Application declined").slice(0, 80)})`
          };
          await dispatchNotificationPipeline(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientId: teacherUid,
            recipientEmail: String(teacherData.email || userData.email || ""),
            recipientPhone: String(teacherData.phone || userData.mobile || ""),
            recipientLabel: tName,
            recipientRole: "TEACHER",
            title: renderServerTemplate(cfg.inAppTitle, vars),
            message: renderServerTemplate(cfg.inAppBody, vars),
            emailSubject: renderServerTemplate(cfg.emailSubject, vars),
            emailBody: renderServerTemplate(cfg.emailBody, vars),
            smsBody: renderServerTemplate(cfg.smsBody, vars),
            dltTemplateId: cfg.dltTemplateId,
            dedupeKey: buildServerDedupeKey(cfg.ruleId, teacherUid, `${teacherUid}_rejected_${new Date().toISOString().slice(0, 10)}`),
            channels: cfg.channels,
            respectQuietHours: cfg.respectQuietHours,
            link: { tab: "dashboard", recordId: teacherUid, label: "Open Portal" },
            actorUid,
            actorEmail: String(actor.email || ""),
            actorName: String(actor.name || actor.email || ""),
            actorRole: String(actor.role || "ADMIN"),
            targetIsDeleted: false
          });
        }
      } catch (err) {
        console.warn("Reject teacher notification skipped:", err);
      }

      return { status: "rejected", assignedBatchIds: [] };
    }

    const cleanBatchIds = Array.isArray(batchIds)
      ? Array.from(new Set(batchIds.map((id) => String(id).trim()).filter(Boolean))).slice(0, 30)
      : [];

    const facultyId = String(teacherData.facultyProfileId || `fac-${teacherUid.slice(0, 20)}`);
    const facRef = db.doc(`facultyProfiles/${facultyId}`);
    const existingFac = await facRef.get();
    if (!existingFac.exists) {
      batch.set(facRef, {
        id: facultyId,
        name: String(teacherData.name || "Trainer").slice(0, 120),
        email: String(teacherData.email || "").slice(0, 160),
        phone: String(teacherData.phone || "N/A").slice(0, 40),
        specialization: String(
          Array.isArray(teacherData.skills) && teacherData.skills.length > 0
            ? teacherData.skills.join(", ")
            : teacherData.qualification || "Trainer"
        ).slice(0, 160),
        status: "Active",
        salaryType: "Fixed Monthly",
        baseSalary: 0,
        ratePerLecture: 0,
        joiningDate: new Date().toISOString().split("T")[0],
        bankAccountOrUpi: String(teacherData.bankAccountOrUpi || "").slice(0, 160),
        createdByUid: actorUid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    }

    const today = new Date().toISOString().split("T")[0];
    for (const bId of cleanBatchIds) {
      const bSnap = await db.doc(`batches/${bId}`).get();
      if (!bSnap.exists) continue;
      const bData = bSnap.data() || {};
      const asgId = `${teacherUid}_${bId}`;
      batch.set(db.doc(`batchAssignments/${asgId}`), {
        id: asgId,
        teacherId: teacherUid,
        teacherName: String(teacherData.name || "Trainer").slice(0, 120),
        batchId: bId,
        batchName: String(bData.name || bId).slice(0, 160),
        courseId: String(bData.courseId || ""),
        subjectRole: String(subjectRole || "Lead Instructor").slice(0, 120),
        hoursPerWeek: Math.min(168, Math.max(0, Number(hoursPerWeek || 10))),
        startDate: today,
        status: "Active",
        createdByUid: actorUid,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
    }

    batch.update(userRef, {
      role: "TEACHER",
      status: "active",
      teacherId: teacherUid
    });
    batch.update(teacherRef, {
      approvalStatus: "Approved",
      active: true,
      assignedBatchIds: cleanBatchIds,
      facultyProfileId: facultyId,
      rejectionReason: "",
      approvedByUid: actorUid,
      approvedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });

    await batch.commit();

    await getAuth().setCustomUserClaims(teacherUid, {
      role: "TEACHER",
      status: "active",
      teacherId: teacherUid,
      assignedBatchIds: cleanBatchIds
    });

    const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    await db.doc(`auditLogs/${logId}`).set({
      id: logId,
      userId: actorUid,
      action: "status change",
      timestamp: FieldValue.serverTimestamp(),
      category: "Teacher",
      description: `Approved trainer ${teacherData.name || teacherData.email} with ${cleanBatchIds.length} batch assignment(s).`,
      userEmail: String(actor.email || ""),
      userRole: String(actor.role || "ADMIN"),
      targetUserId: teacherUid
    });

    try {
      const cfg = await resolveServerRuleAndTemplate(db, {
        ruleId: "rule-teacher-decision",
        templateId: "tpl-teacher-decision",
        category: "Approvals",
        priority: "critical",
        channels: ["in_app", "email", "sms"],
        respectQuietHours: false,
        inAppTitle: "Trainer Account Status Updated",
        inAppBody: "Hello {name}, your BugSpotter trainer account status was updated for {batch}.",
        emailSubject: "BugSpotter ERP trainer application update",
        emailBody: "Hello {name}, your trainer onboarding status has been updated. Sign in to view details.",
        smsBody: "BugSpotter ERP: Hello {name}, your trainer onboarding status is updated. Check portal.",
        dltTemplateId: "DLT-BS-TRAINER-DECISION"
      });
      if (cfg.enabled) {
        const tName = String(teacherData.name || teacherData.email || "Trainer");
        const vars = {
          name: tName,
          batch: `Approved (${cleanBatchIds.length} batch(es) assigned)`
        };
        await dispatchNotificationPipeline(db, {
          ruleId: cfg.ruleId,
          templateId: cfg.templateId,
          category: cfg.category,
          priority: cfg.priority,
          recipientId: teacherUid,
          recipientEmail: String(teacherData.email || userData.email || ""),
          recipientPhone: String(teacherData.phone || userData.mobile || ""),
          recipientLabel: tName,
          recipientRole: "TEACHER",
          title: renderServerTemplate(cfg.inAppTitle, vars),
          message: renderServerTemplate(cfg.inAppBody, vars),
          emailSubject: renderServerTemplate(cfg.emailSubject, vars),
          emailBody: renderServerTemplate(cfg.emailBody, vars),
          smsBody: renderServerTemplate(cfg.smsBody, vars),
          dltTemplateId: cfg.dltTemplateId,
          dedupeKey: buildServerDedupeKey(cfg.ruleId, teacherUid, `${teacherUid}_approved_${new Date().toISOString().slice(0, 10)}`),
          channels: cfg.channels,
          respectQuietHours: cfg.respectQuietHours,
          link: { tab: "dashboard", recordId: teacherUid, label: "Open Portal" },
          actorUid,
          actorEmail: String(actor.email || ""),
          actorName: String(actor.name || actor.email || ""),
          actorRole: String(actor.role || "ADMIN"),
          targetIsDeleted: false
        });
      }
    } catch (err) {
      console.warn("Approve teacher notification skipped:", err);
    }

    return { status: "active", assignedBatchIds: cleanBatchIds };
  }
);

/**
 * Admin / Super Admin callable: toggle teacher active status or reset teacher role (SUPER_ADMIN only).
 */
export const manageTeacherAccount = onCall(
  { region: REGION },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError("unauthenticated", "Authentication is required.");
    }
    const actorUid = request.auth.uid;
    const actor = await assertCallerRole(actorUid, ["SUPER_ADMIN", "ADMIN"]);

    const { teacherUid, action, nextRole } = (request.data || {}) as {
      teacherUid?: string;
      action?: "activate" | "deactivate" | "resetRole";
      nextRole?: string;
    };

    if (!teacherUid || !action) {
      throw new HttpsError("invalid-argument", "teacherUid and action are required.");
    }

    const db = getDb();
    const teacherRef = db.doc(`teachers/${teacherUid}`);
    const userRef = db.doc(`users/${teacherUid}`);
    const [teacherSnap, userSnap] = await Promise.all([teacherRef.get(), userRef.get()]);

    if (!userSnap.exists) {
      throw new HttpsError("not-found", "Target user record not found.");
    }
    const userData = userSnap.data() || {};
    const teacherData = teacherSnap.exists ? teacherSnap.data() || {} : {};
    if (userData.isDeleted === true || teacherData.isDeleted === true) {
      throw new HttpsError("failed-precondition", "Cannot modify a soft-deleted trainer account. Restore it first.");
    }

    if (action === "resetRole") {
      if (actor.role !== "SUPER_ADMIN") {
        throw new HttpsError("permission-denied", "Only SUPER_ADMIN can reset a teacher's role.");
      }
      const targetRole = String(nextRole || "CONTRIBUTOR");
      if (!["SUPER_ADMIN", "ADMIN", "CONTRIBUTOR", "READ_ONLY_MANAGEMENT"].includes(targetRole)) {
        throw new HttpsError("invalid-argument", "Invalid target role.");
      }
      const batch = db.batch();
      batch.update(userRef, { role: targetRole, status: "active" });
      if (teacherSnap.exists) {
        batch.update(teacherRef, {
          active: false,
          assignedBatchIds: [],
          updatedAt: FieldValue.serverTimestamp()
        });
      }
      await batch.commit();

      await getAuth().setCustomUserClaims(teacherUid, {
        role: targetRole,
        status: "active",
        teacherId: null,
        assignedBatchIds: []
      });

      const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
      await db.doc(`auditLogs/${logId}`).set({
        id: logId,
        userId: actorUid,
        action: "role change",
        timestamp: FieldValue.serverTimestamp(),
        category: "Teacher",
        description: `Reset role for ${userData.name || userData.email} from TEACHER to ${targetRole}.`,
        userEmail: String(actor.email || ""),
        userRole: String(actor.role),
        targetUserId: teacherUid
      });

      try {
        const cfg = await resolveServerRuleAndTemplate(db, {
          ruleId: "rule-teacher-decision",
          templateId: "tpl-teacher-decision",
          category: "Approvals",
          priority: "critical",
          channels: ["in_app", "email", "sms"],
          respectQuietHours: false,
          inAppTitle: "Trainer Account Status Updated",
          inAppBody: "Hello {name}, your BugSpotter trainer account status was updated for {batch}.",
          emailSubject: "BugSpotter ERP trainer application update",
          emailBody: "Hello {name}, your trainer onboarding status has been updated. Sign in to view details.",
          smsBody: "BugSpotter ERP: Hello {name}, your trainer onboarding status is updated. Check portal.",
          dltTemplateId: "DLT-BS-TRAINER-DECISION"
        });
        if (cfg.enabled) {
          const tName = String(userData.name || teacherData.name || userData.email || "User");
          const vars = { name: tName, batch: `Role Changed (${targetRole})` };
          await dispatchNotificationPipeline(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientId: teacherUid,
            recipientEmail: String(userData.email || teacherData.email || ""),
            recipientPhone: String(teacherData.phone || userData.mobile || ""),
            recipientLabel: tName,
            recipientRole: targetRole,
            title: renderServerTemplate(cfg.inAppTitle, vars),
            message: renderServerTemplate(cfg.inAppBody, vars),
            emailSubject: renderServerTemplate(cfg.emailSubject, vars),
            emailBody: renderServerTemplate(cfg.emailBody, vars),
            smsBody: renderServerTemplate(cfg.smsBody, vars),
            dltTemplateId: cfg.dltTemplateId,
            dedupeKey: buildServerDedupeKey(cfg.ruleId, teacherUid, `${teacherUid}_role_${targetRole}_${Date.now()}`),
            channels: cfg.channels,
            respectQuietHours: cfg.respectQuietHours,
            link: { tab: "dashboard", recordId: teacherUid, label: "Open Portal" },
            actorUid,
            actorEmail: String(actor.email || ""),
            actorName: String(actor.name || actor.email || ""),
            actorRole: String(actor.role || "SUPER_ADMIN"),
            targetIsDeleted: false
          });
        }
      } catch (err) {
        console.warn("Role reset notification skipped:", err);
      }

      return { role: targetRole, status: "active" };
    }

    const activating = action === "activate";
    const batch = db.batch();
    batch.update(userRef, { status: activating ? "active" : "disabled" });
    if (teacherSnap.exists) {
      batch.update(teacherRef, {
        active: activating,
        updatedAt: FieldValue.serverTimestamp()
      });
    }
    await batch.commit();

    await getAuth().setCustomUserClaims(teacherUid, {
      role: "TEACHER",
      status: activating ? "active" : "disabled",
      teacherId: teacherUid,
      assignedBatchIds: Array.isArray(teacherData.assignedBatchIds) ? teacherData.assignedBatchIds : []
    });

    const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    await db.doc(`auditLogs/${logId}`).set({
      id: logId,
      userId: actorUid,
      action: "status change",
      timestamp: FieldValue.serverTimestamp(),
      category: "Teacher",
      description: `${activating ? "Activated" : "Deactivated"} trainer account for ${userData.name || userData.email}.`,
      userEmail: String(actor.email || ""),
      userRole: String(actor.role),
      targetUserId: teacherUid
    });

    try {
      const cfg = await resolveServerRuleAndTemplate(db, {
        ruleId: "rule-teacher-decision",
        templateId: "tpl-teacher-decision",
        category: "Approvals",
        priority: "critical",
        channels: ["in_app", "email", "sms"],
        respectQuietHours: false,
        inAppTitle: "Trainer Account Status Updated",
        inAppBody: "Hello {name}, your BugSpotter trainer account status was updated for {batch}.",
        emailSubject: "BugSpotter ERP trainer application update",
        emailBody: "Hello {name}, your trainer onboarding status has been updated. Sign in to view details.",
        smsBody: "BugSpotter ERP: Hello {name}, your trainer onboarding status is updated. Check portal.",
        dltTemplateId: "DLT-BS-TRAINER-DECISION"
      });
      if (cfg.enabled) {
        const tName = String(teacherData.name || userData.name || userData.email || "Trainer");
        const vars = {
          name: tName,
          batch: activating ? "Account Activated" : "Account Deactivated"
        };
        await dispatchNotificationPipeline(db, {
          ruleId: cfg.ruleId,
          templateId: cfg.templateId,
          category: cfg.category,
          priority: cfg.priority,
          recipientId: teacherUid,
          recipientEmail: String(teacherData.email || userData.email || ""),
          recipientPhone: String(teacherData.phone || userData.mobile || ""),
          recipientLabel: tName,
          recipientRole: "TEACHER",
          title: renderServerTemplate(cfg.inAppTitle, vars),
          message: renderServerTemplate(cfg.inAppBody, vars),
          emailSubject: renderServerTemplate(cfg.emailSubject, vars),
          emailBody: renderServerTemplate(cfg.emailBody, vars),
          smsBody: renderServerTemplate(cfg.smsBody, vars),
          dltTemplateId: cfg.dltTemplateId,
          dedupeKey: buildServerDedupeKey(cfg.ruleId, teacherUid, `${teacherUid}_${activating ? "act" : "deact"}_${Date.now()}`),
          channels: cfg.channels,
          respectQuietHours: cfg.respectQuietHours,
          link: { tab: "dashboard", recordId: teacherUid, label: "Open Portal" },
          actorUid,
          actorEmail: String(actor.email || ""),
          actorName: String(actor.name || actor.email || ""),
          actorRole: String(actor.role || "ADMIN"),
          targetIsDeleted: false
        });
      }
    } catch (err) {
      console.warn("Teacher active toggle notification skipped:", err);
    }

    return { status: activating ? "active" : "disabled" };
  }
);

/**
 * Admin / Super Admin callable: dispatch a notification through the backend engine
 * (with retry, dedupe, quiet hours, and SMS/Email provider adapters).
 */
export const dispatchNotification = onCall(
  { region: REGION },
  async (request) => {
    if (!request.auth?.uid) {
      throw new HttpsError("unauthenticated", "Authentication is required.");
    }
    const actorUid = request.auth.uid;
    const actor = await assertCallerRole(actorUid, ["SUPER_ADMIN", "ADMIN", "CONTRIBUTOR"]);
    const body = (request.data || {}) as Partial<DispatchRequestPayload>;

    if (!body.category || !body.title || !body.message || !body.recipientLabel) {
      throw new HttpsError("invalid-argument", "category, title, message, and recipientLabel are required.");
    }

    const db = getDb();
    const res = await dispatchNotificationPipeline(db, {
      ruleId: body.ruleId,
      templateId: body.templateId,
      category: body.category,
      priority: body.priority || "normal",
      recipientId: body.recipientId,
      recipientEmail: body.recipientEmail,
      recipientPhone: body.recipientPhone,
      recipientLabel: body.recipientLabel,
      recipientRole: body.recipientRole,
      title: body.title,
      message: body.message,
      emailSubject: body.emailSubject,
      emailBody: body.emailBody,
      smsBody: body.smsBody,
      dltTemplateId: body.dltTemplateId,
      monthLabel: body.monthLabel,
      dedupeKey: body.dedupeKey,
      channels: Array.isArray(body.channels) && body.channels.length > 0 ? body.channels : ["in_app"],
      respectQuietHours: body.respectQuietHours !== false,
      link: body.link,
      actorUid,
      actorEmail: String(actor.email || ""),
      actorName: String(actor.name || actor.email || ""),
      actorRole: String(actor.role || ""),
      targetIsDeleted: Boolean(body.targetIsDeleted)
    });

    const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    await db.doc(`auditLogs/${logId}`).set({
      id: logId,
      userId: actorUid,
      action: "Create",
      timestamp: FieldValue.serverTimestamp(),
      category: "Notifications",
      description: `Dispatched ${body.category} notification to ${body.recipientLabel} (${res.logIds.length} channel log(s)).`,
      userEmail: String(actor.email || ""),
      userRole: String(actor.role || "")
    });

    return res;
  }
);

/**
 * Scheduled job (every 30 minutes IST): dispatches queued SMS deferred during quiet hours (21:00-08:00).
 */
export const processQueuedNotifications = onSchedule(
  { schedule: "every 30 minutes", timeZone: "Asia/Kolkata", region: REGION },
  async () => {
    const db = getDb();
    await processQueuedQuietHoursNotifications(db);
  }
);

function formatServerInrFromPaise(paiseRaw: unknown): string {
  const rupees = Math.round(Number(paiseRaw || 0)) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(rupees);
}

/**
 * Step 2 Trigger: New Trainer Application Submitted -> Notify active ADMIN & SUPER_ADMIN.
 */
export const onTeacherApplicationCreated = onDocumentCreated(
  {
    document: "teachers/{uid}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const uid = event.params.uid;
    const data = event.data?.data();
    if (!uid || !data || data.isDeleted === true || data.approvalStatus !== "Pending") {
      return;
    }

    const db = getDb();
    const cfg = await resolveServerRuleAndTemplate(db, {
      ruleId: "rule-teacher-application",
      templateId: "tpl-teacher-application",
      category: "Approvals",
      priority: "high",
      channels: ["in_app", "email"],
      respectQuietHours: true,
      inAppTitle: "New Trainer Request: {name}",
      inAppBody: "{name} submitted a trainer application for review and batch assignment.",
      emailSubject: "Trainer approval needed: {name}",
      emailBody: "A new trainer application from {name} is awaiting Admin approval in Faculty Management.",
      smsBody: "BugSpotter ERP: New trainer request from {name} awaiting approval.",
      dltTemplateId: "DLT-BS-TRAINER-REQ"
    });
    if (!cfg.enabled) return;

    const adminsDedupe = buildServerDedupeKey(cfg.ruleId, "admins", uid);
    const clientInAppExists = await db
      .collection("notificationLogs")
      .where("dedupeKey", "==", `${adminsDedupe}:in_app`)
      .limit(1)
      .get();

    const adminSnap = await db
      .collection("users")
      .where("role", "in", ["ADMIN", "SUPER_ADMIN"])
      .limit(50)
      .get();

    const applicantName = String(data.name || data.email || "Trainer");
    const vars = { name: applicantName };
    const title = renderServerTemplate(cfg.inAppTitle, vars);
    const body = renderServerTemplate(cfg.inAppBody, vars);
    const emailSubj = renderServerTemplate(cfg.emailSubject, vars);
    const emailBody = renderServerTemplate(cfg.emailBody, vars);
    const smsBody = renderServerTemplate(cfg.smsBody, vars);

    for (const adminDoc of adminSnap.docs) {
      const a = adminDoc.data() || {};
      if (a.isDeleted === true || a.status !== "active") continue;
      const adminUid = adminDoc.id;
      const channels = clientInAppExists.empty
        ? cfg.channels
        : cfg.channels.filter((ch) => ch !== "in_app");
      if (channels.length === 0) continue;

      await dispatchNotificationPipeline(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientId: adminUid,
        recipientEmail: String(a.email || ""),
        recipientPhone: String(a.mobile || ""),
        recipientLabel: String(a.name || a.email || adminUid),
        recipientRole: String(a.role || "ADMIN"),
        title,
        message: body,
        emailSubject: emailSubj,
        emailBody,
        smsBody,
        dltTemplateId: cfg.dltTemplateId,
        dedupeKey: buildServerDedupeKey(cfg.ruleId, adminUid, uid),
        channels,
        respectQuietHours: cfg.respectQuietHours,
        link: {
          tab: "courses",
          recordId: uid,
          subTab: "faculty",
          label: "Review in Faculty Management"
        },
        actorUid: uid,
        actorName: applicantName,
        actorRole: "TEACHER",
        targetIsDeleted: false
      });
    }
  }
);

/**
 * Step 2 Trigger: Trainer Payroll Generated, Edited, or Marked Paid (Zero salary figures in SMS/email).
 */
export const onTrainerPayrollWritten = onDocumentWritten(
  {
    document: "trainerPayroll/{payrollId}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after || after.isDeleted === true) return;

    const db = getDb();
    const facultyId = String(after.facultyId || "");
    if (!facultyId) return;

    const facSnap = await db.doc(`facultyProfiles/${facultyId}`).get();
    const fac = facSnap.exists ? facSnap.data() || {} : null;
    if (fac && fac.isDeleted === true) return;

    let linkedTeacher: Record<string, any> | null = null;
    const byFacSnap = await db
      .collection("teachers")
      .where("facultyProfileId", "==", facultyId)
      .limit(5)
      .get();
    const activeMatch = byFacSnap.docs.find((d) => d.data()?.isDeleted !== true);
    if (activeMatch) {
      linkedTeacher = { ...activeMatch.data(), uid: activeMatch.id };
    } else if (fac?.email) {
      const byEmailSnap = await db
        .collection("teachers")
        .where("email", "==", String(fac.email).toLowerCase())
        .limit(5)
        .get();
      const emailMatch = byEmailSnap.docs.find((d) => d.data()?.isDeleted !== true);
      if (emailMatch) {
        linkedTeacher = { ...emailMatch.data(), uid: emailMatch.id };
      }
    }

    const recipientId = linkedTeacher ? String(linkedTeacher.uid) : undefined;
    const recipientEmail = String(linkedTeacher?.email || fac?.email || "");
    const recipientPhone = String(linkedTeacher?.phone || fac?.phone || "");
    const recipientName = String(
      linkedTeacher?.name || fac?.name || after.facultyName || "Trainer"
    );
    if (!recipientId && !recipientEmail && !recipientPhone) return;

    const isCreate = !before;
    const becamePaid = Boolean(before && before.status !== "Paid" && after.status === "Paid");
    const figuresChanged = Boolean(
      before &&
        after.status !== "Paid" &&
        (Number(before.netPayable || 0) !== Number(after.netPayable || 0) ||
          Number(before.bonus || 0) !== Number(after.bonus || 0) ||
          Number(before.deductions || 0) !== Number(after.deductions || 0) ||
          Number(before.advanceAdjusted || 0) !== Number(after.advanceAdjusted || 0) ||
          Number(before.lecturesTaken || 0) !== Number(after.lecturesTaken || 0))
    );

    if (!isCreate && !becamePaid && !figuresChanged) return;

    const month = String(after.month || "");
    const actorUid = String(after.updatedByUid || "system");
    const amountFormatted = formatServerInrFromPaise(after.netPayable);

    const fallback = becamePaid
      ? {
          ruleId: "rule-payroll-paid",
          templateId: "tpl-payroll-paid",
          category: "Payroll" as const,
          priority: "critical" as const,
          channels: ["in_app", "email", "sms"] as const,
          respectQuietHours: false,
          inAppTitle: "Salary disbursed for {month}",
          inAppBody: "Payroll payout of {amount} for {month} has been marked Paid. Ref: {batch}.",
          emailSubject: "Your payroll for {month} has been processed",
          emailBody: "Hello {name}, your payroll payout for {month} has been processed. Open BugSpotter ERP for receipt details.",
          smsBody: "BugSpotter ERP: Your payroll for {month} has been processed. Check portal for details.",
          dltTemplateId: "DLT-BS-PAYROLL-PAID"
        }
      : figuresChanged
      ? {
          ruleId: "rule-payroll-updated",
          templateId: "tpl-payroll-updated",
          category: "Payroll" as const,
          priority: "high" as const,
          channels: ["in_app", "email", "sms"] as const,
          respectQuietHours: true,
          inAppTitle: "Payroll updated for {month}",
          inAppBody: "Your {month} payroll details were updated (Net: {amount}). {batch}",
          emailSubject: "Your payroll for {month} has been updated",
          emailBody: "Hello {name}, your payroll details for {month} have been updated. Sign in to BugSpotter ERP to review your statement.",
          smsBody: "BugSpotter ERP: Your payroll for {month} was updated. Open portal to view details.",
          dltTemplateId: "DLT-BS-PAYROLL-UPD"
        }
      : {
          ruleId: "rule-payroll-generated",
          templateId: "tpl-payroll-generated",
          category: "Payroll" as const,
          priority: "high" as const,
          channels: ["in_app", "email", "sms"] as const,
          respectQuietHours: true,
          inAppTitle: "Payroll generated for {month}",
          inAppBody: "Your payroll statement for {month} ({amount}) is ready for review in your portal.",
          emailSubject: "Your payroll for {month} is ready",
          emailBody: "Hello {name}, your payroll for {month} is ready. Sign in to BugSpotter ERP to review your statement.",
          smsBody: "BugSpotter ERP: Your payroll for {month} is ready. Open portal to view details.",
          dltTemplateId: "DLT-BS-PAYROLL-READY"
        };

    const cfg = await resolveServerRuleAndTemplate(db, {
      ...fallback,
      channels: [...fallback.channels]
    });
    if (!cfg.enabled) return;

    const channels = recipientId
      ? cfg.channels
      : cfg.channels.filter((ch) => ch !== "in_app");
    if (channels.length === 0) return;

    const recipientKey = recipientId || recipientEmail || recipientPhone || recipientName;
    const periodKey = figuresChanged
      ? `${after.id}_${Number(after.netPayable || 0)}_${Number(after.bonus || 0)}_${Number(after.deductions || 0)}_${Number(after.advanceAdjusted || 0)}_${Number(after.lecturesTaken || 0)}`
      : month;

    const vars = {
      name: recipientName,
      month,
      amount: amountFormatted,
      batch: becamePaid
        ? String(after.transactionRef || after.paymentMode || "Paid")
        : String(after.remarks || after.salaryType || "Updated")
    };

    await dispatchNotificationPipeline(db, {
      ruleId: cfg.ruleId,
      templateId: cfg.templateId,
      category: cfg.category,
      priority: cfg.priority,
      recipientId,
      recipientEmail: recipientEmail || undefined,
      recipientPhone: recipientPhone || undefined,
      recipientLabel: recipientName,
      recipientRole: recipientId ? "TEACHER" : undefined,
      title: renderServerTemplate(cfg.inAppTitle, vars),
      message: renderServerTemplate(cfg.inAppBody, vars),
      emailSubject: renderServerTemplate(cfg.emailSubject, vars),
      emailBody: renderServerTemplate(cfg.emailBody, vars),
      smsBody: renderServerTemplate(cfg.smsBody, vars),
      dltTemplateId: cfg.dltTemplateId,
      monthLabel: month,
      dedupeKey: buildServerDedupeKey(cfg.ruleId, recipientKey, periodKey),
      channels,
      respectQuietHours: cfg.respectQuietHours,
      link: recipientId
        ? { tab: "dashboard", recordId: String(after.id), label: "Trainer Portal" }
        : undefined,
      actorUid,
      targetIsDeleted: false
    });
  }
);

/**
 * Step 2 Trigger: Trainer Assigned to a Batch (`batchAssignments`).
 */
export const onBatchAssignmentWritten = onDocumentWritten(
  {
    document: "batchAssignments/{asgId}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after || after.isDeleted === true || after.status !== "Active") return;

    const isNewlyAssigned =
      !before || before.isDeleted === true || before.status !== "Active";
    if (!isNewlyAssigned) return;

    const teacherUid = String(after.teacherId || "");
    const batchId = String(after.batchId || "");
    if (!teacherUid || !batchId) return;

    const db = getDb();
    const teacherSnap = await db.doc(`teachers/${teacherUid}`).get();
    if (!teacherSnap.exists) return;
    const teacher = teacherSnap.data() || {};
    if (teacher.isDeleted === true) return;

    const courseSnap = after.courseId
      ? await db.doc(`courses/${String(after.courseId)}`).get().catch(() => null)
      : null;
    const courseName = courseSnap?.exists
      ? String(courseSnap.data()?.name || after.courseId)
      : String(after.courseId || "Course");

    const cfg = await resolveServerRuleAndTemplate(db, {
      ruleId: "rule-batch-assigned",
      templateId: "tpl-batch-assigned",
      category: "Batches & Courses",
      priority: "high",
      channels: ["in_app", "email"],
      respectQuietHours: true,
      inAppTitle: "Assigned to Batch: {batch}",
      inAppBody: "You have been assigned to {batch} ({course}). Roster and attendance are now active.",
      emailSubject: "New batch assignment: {batch}",
      emailBody: "Hello {name}, you have been assigned to teach {batch} ({course}) in BugSpotter ERP.",
      smsBody: "BugSpotter ERP: Assigned to batch {batch} ({course}). Check your schedule.",
      dltTemplateId: "DLT-BS-BATCH-ASSIGN"
    });
    if (!cfg.enabled) return;

    const tName = String(teacher.name || after.teacherName || "Trainer");
    const vars = {
      name: tName,
      batch: String(after.batchName || batchId),
      course: courseName
    };
    const todayKey = new Date().toISOString().slice(0, 10);

    await dispatchNotificationPipeline(db, {
      ruleId: cfg.ruleId,
      templateId: cfg.templateId,
      category: cfg.category,
      priority: cfg.priority,
      recipientId: teacherUid,
      recipientEmail: String(teacher.email || ""),
      recipientPhone: String(teacher.phone || ""),
      recipientLabel: tName,
      recipientRole: "TEACHER",
      title: renderServerTemplate(cfg.inAppTitle, vars),
      message: renderServerTemplate(cfg.inAppBody, vars),
      emailSubject: renderServerTemplate(cfg.emailSubject, vars),
      emailBody: renderServerTemplate(cfg.emailBody, vars),
      smsBody: renderServerTemplate(cfg.smsBody, vars),
      dltTemplateId: cfg.dltTemplateId,
      dedupeKey: buildServerDedupeKey(cfg.ruleId, teacherUid, `assign_${teacherUid}_${batchId}_${todayKey}`),
      channels: cfg.channels,
      respectQuietHours: cfg.respectQuietHours,
      link: { tab: "dashboard", recordId: batchId, label: "Trainer Batches" },
      actorUid: String(after.createdByUid || "system"),
      targetIsDeleted: false
    });
  }
);

/**
 * Step 2 Trigger: Batch Schedule / Status Updated -> Notify assigned active trainers.
 */
export const onBatchUpdated = onDocumentUpdated(
  {
    document: "batches/{batchId}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || after.isDeleted === true) return;

    const relevantChange =
      before.name !== after.name ||
      before.timings !== after.timings ||
      before.startDate !== after.startDate ||
      before.trainer !== after.trainer ||
      before.status !== after.status;
    if (!relevantChange) return;

    const batchId = event.params.batchId;
    const db = getDb();
    const cfg = await resolveServerRuleAndTemplate(db, {
      ruleId: "rule-course-updated",
      templateId: "tpl-course-updated",
      category: "Batches & Courses",
      priority: "normal",
      channels: ["in_app"],
      respectQuietHours: true,
      inAppTitle: "Course Update: {course}",
      inAppBody: "Course {course} for batch {batch} was updated.",
      emailSubject: "Course update: {course}",
      emailBody: "Hello {name}, syllabus or schedule details for {course} ({batch}) have been updated.",
      smsBody: "BugSpotter ERP: Course {course} ({batch}) updated.",
      dltTemplateId: "DLT-BS-COURSE-UPD"
    });
    if (!cfg.enabled) return;

    const courseSnap = after.courseId
      ? await db.doc(`courses/${String(after.courseId)}`).get().catch(() => null)
      : null;
    const courseName = courseSnap?.exists
      ? String(courseSnap.data()?.name || after.courseId)
      : String(after.courseId || "Course");

    const teachersSnap = await db
      .collection("teachers")
      .where("assignedBatchIds", "array-contains", batchId)
      .limit(20)
      .get();

    const todayKey = new Date().toISOString().slice(0, 10);
    for (const tDoc of teachersSnap.docs) {
      const t = tDoc.data() || {};
      if (t.isDeleted === true || t.active !== true) continue;
      const tName = String(t.name || "Trainer");
      const vars = {
        name: tName,
        course: courseName,
        batch: String(after.name || batchId)
      };

      await dispatchNotificationPipeline(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientId: tDoc.id,
        recipientEmail: String(t.email || ""),
        recipientPhone: String(t.phone || ""),
        recipientLabel: tName,
        recipientRole: "TEACHER",
        title: renderServerTemplate(cfg.inAppTitle, vars),
        message: renderServerTemplate(cfg.inAppBody, vars),
        emailSubject: renderServerTemplate(cfg.emailSubject, vars),
        emailBody: renderServerTemplate(cfg.emailBody, vars),
        smsBody: renderServerTemplate(cfg.smsBody, vars),
        dltTemplateId: cfg.dltTemplateId,
        dedupeKey: buildServerDedupeKey(cfg.ruleId, tDoc.id, todayKey),
        channels: cfg.channels,
        respectQuietHours: cfg.respectQuietHours,
        link: { tab: "teacher-courses", recordId: String(after.courseId || batchId), label: "View Courses" },
        actorUid: "system",
        targetIsDeleted: false
      });
    }
  }
);

/**
 * Step 2 Trigger: Course Syllabus / Details Updated -> Notify assigned active trainers.
 */
export const onCourseUpdated = onDocumentUpdated(
  {
    document: "courses/{courseId}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || after.isDeleted === true) return;

    const syllabusChanged = JSON.stringify(before.syllabus || []) !== JSON.stringify(after.syllabus || []);
    const relevantChange =
      syllabusChanged || before.name !== after.name || before.duration !== after.duration || before.status !== after.status;
    if (!relevantChange) return;

    const courseId = event.params.courseId;
    const db = getDb();
    const cfg = await resolveServerRuleAndTemplate(db, {
      ruleId: "rule-course-updated",
      templateId: "tpl-course-updated",
      category: "Batches & Courses",
      priority: "normal",
      channels: ["in_app"],
      respectQuietHours: true,
      inAppTitle: "Course Update: {course}",
      inAppBody: "Course {course} for batch {batch} was updated.",
      emailSubject: "Course update: {course}",
      emailBody: "Hello {name}, syllabus or schedule details for {course} ({batch}) have been updated.",
      smsBody: "BugSpotter ERP: Course {course} ({batch}) updated.",
      dltTemplateId: "DLT-BS-COURSE-UPD"
    });
    if (!cfg.enabled) return;

    const batchSnap = await db
      .collection("batches")
      .where("courseId", "==", courseId)
      .limit(30)
      .get();
    const activeBatches = batchSnap.docs.filter((d) => d.data()?.isDeleted !== true);
    if (activeBatches.length === 0) return;

    const notifiedUids = new Set<string>();
    const todayKey = new Date().toISOString().slice(0, 10);

    for (const bDoc of activeBatches) {
      const bData = bDoc.data() || {};
      const teachersSnap = await db
        .collection("teachers")
        .where("assignedBatchIds", "array-contains", bDoc.id)
        .limit(20)
        .get();

      for (const tDoc of teachersSnap.docs) {
        if (notifiedUids.has(tDoc.id)) continue;
        const t = tDoc.data() || {};
        if (t.isDeleted === true || t.active !== true) continue;
        notifiedUids.add(tDoc.id);

        const tName = String(t.name || "Trainer");
        const vars = {
          name: tName,
          course: String(after.name || courseId),
          batch: String(bData.name || bDoc.id)
        };

        await dispatchNotificationPipeline(db, {
          ruleId: cfg.ruleId,
          templateId: cfg.templateId,
          category: cfg.category,
          priority: cfg.priority,
          recipientId: tDoc.id,
          recipientEmail: String(t.email || ""),
          recipientPhone: String(t.phone || ""),
          recipientLabel: tName,
          recipientRole: "TEACHER",
          title: renderServerTemplate(cfg.inAppTitle, vars),
          message: renderServerTemplate(cfg.inAppBody, vars),
          emailSubject: renderServerTemplate(cfg.emailSubject, vars),
          emailBody: renderServerTemplate(cfg.emailBody, vars),
          smsBody: renderServerTemplate(cfg.smsBody, vars),
          dltTemplateId: cfg.dltTemplateId,
          dedupeKey: buildServerDedupeKey(cfg.ruleId, tDoc.id, todayKey),
          channels: cfg.channels,
          respectQuietHours: cfg.respectQuietHours,
          link: { tab: "teacher-courses", recordId: courseId, label: "View Courses" },
          actorUid: "system",
          targetIsDeleted: false
        });
      }
    }
  }
);

function getServerIstDateString(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // fallback
  }
  return date.toISOString().slice(0, 10);
}

function diffServerIsoDays(fromYmd: string, toYmd: string): number | null {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromYmd || "").trim());
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toYmd || "").trim());
  if (!m1 || !m2) return null;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / 86400000);
}

/**
 * Step 3 Trigger: Student Admission Welcome SMS/Email (`rule-student-welcome`).
 */
export const onStudentCreated = onDocumentCreated(
  {
    document: "students/{studentId}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const studentId = event.params.studentId;
    const data = event.data?.data();
    if (!studentId || !data || data.isDeleted === true || data.status !== "Active") {
      return;
    }

    const db = getDb();
    const cfg = await resolveServerRuleAndTemplate(db, {
      ruleId: "rule-student-welcome",
      templateId: "tpl-student-welcome",
      category: "Students",
      priority: "normal",
      channels: ["email", "sms"],
      respectQuietHours: true,
      inAppTitle: "Admission Confirmed: {name}",
      inAppBody: "{name} enrolled in {course} ({batch}).",
      emailSubject: "Welcome to BugSpotter: {course}",
      emailBody: "Hello {name}, your admission to {course} (Batch: {batch}) is confirmed.",
      smsBody: "Welcome {name} to BugSpotter! Admission confirmed for {course} ({batch}).",
      dltTemplateId: "DLT-BS-STU-WELCOME"
    });
    if (!cfg.enabled) return;

    const externalChannels = cfg.channels.filter((ch) => ch !== "in_app");
    if (externalChannels.length === 0) return;

    const [courseSnap, batchSnap] = await Promise.all([
      data.courseId ? db.doc(`courses/${String(data.courseId)}`).get().catch(() => null) : null,
      data.batchId ? db.doc(`batches/${String(data.batchId)}`).get().catch(() => null) : null
    ]);
    const courseName = courseSnap?.exists
      ? String(courseSnap.data()?.name || data.courseId)
      : String(data.courseId || "Course");
    const batchName = batchSnap?.exists
      ? String(batchSnap.data()?.name || data.batchId)
      : String(data.batchId || "Batch");

    const studentName = String(data.name || "Student");
    const studentEmail = String(data.email || "");
    const studentPhone = String(data.phone || "");
    const recipientKey = studentEmail || studentPhone || studentName;

    const vars = { name: studentName, course: courseName, batch: batchName };
    await dispatchNotificationPipeline(db, {
      ruleId: cfg.ruleId,
      templateId: cfg.templateId,
      category: cfg.category,
      priority: cfg.priority,
      recipientEmail: studentEmail || undefined,
      recipientPhone: studentPhone || undefined,
      recipientLabel: studentName,
      recipientRole: "STUDENT",
      title: renderServerTemplate(cfg.inAppTitle, vars),
      message: renderServerTemplate(cfg.inAppBody, vars),
      emailSubject: renderServerTemplate(cfg.emailSubject, vars),
      emailBody: renderServerTemplate(cfg.emailBody, vars),
      smsBody: renderServerTemplate(cfg.smsBody, vars),
      dltTemplateId: cfg.dltTemplateId,
      dedupeKey: buildServerDedupeKey(cfg.ruleId, recipientKey, studentId),
      channels: externalChannels,
      respectQuietHours: cfg.respectQuietHours,
      actorUid: String(data.createdByUid || "system"),
      targetIsDeleted: false
    });
  }
);

/**
 * Step 3 Trigger: Fee Payment Receipt Confirmation SMS/Email (`rule-fee-receipt`).
 */
export const onPaymentCreated = onDocumentCreated(
  {
    document: "payments/{paymentId}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const paymentId = event.params.paymentId;
    const data = event.data?.data();
    if (!paymentId || !data || !data.studentId) return;

    const db = getDb();
    const studentSnap = await db.doc(`students/${String(data.studentId)}`).get();
    if (!studentSnap.exists) return;
    const student = studentSnap.data() || {};
    if (student.isDeleted === true) return;

    const cfg = await resolveServerRuleAndTemplate(db, {
      ruleId: "rule-fee-receipt",
      templateId: "tpl-fee-receipt",
      category: "Fees",
      priority: "normal",
      channels: ["in_app", "email", "sms"],
      respectQuietHours: true,
      inAppTitle: "Fee Receipt: {name} ({amount})",
      inAppBody: "Received {amount} from {name} for {course}.",
      emailSubject: "Fee payment receipt for {course}",
      emailBody: "Hello {name}, payment of {amount} for {course} has been recorded.",
      smsBody: "BugSpotter: Received {amount} fee payment for {course}. Thank you, {name}!",
      dltTemplateId: "DLT-BS-FEE-RECEIPT"
    });
    if (!cfg.enabled) return;

    const studentChannels = cfg.channels.filter((ch) => ch !== "in_app");
    if (studentChannels.length === 0) return;

    const studentName = String(student.name || data.studentName || "Student");
    const studentEmail = String(student.email || "");
    const studentPhone = String(student.phone || "");
    if (!studentEmail && !studentPhone) return;

    const amountFormatted = formatServerInrFromPaise(data.amountPaid);
    const courseName = String(data.courseName || "Course");
    const receiptNum = String(data.receiptNumber || paymentId);
    const vars = {
      name: studentName,
      amount: amountFormatted,
      course: courseName,
      batch: `${receiptNum} (${String(data.paymentMethod || "Payment")})`
    };
    const recipientKey = studentEmail || studentPhone || studentName;

    await dispatchNotificationPipeline(db, {
      ruleId: cfg.ruleId,
      templateId: cfg.templateId,
      category: cfg.category,
      priority: cfg.priority,
      recipientEmail: studentEmail || undefined,
      recipientPhone: studentPhone || undefined,
      recipientLabel: studentName,
      recipientRole: "STUDENT",
      title: renderServerTemplate(cfg.inAppTitle, vars),
      message: renderServerTemplate(cfg.inAppBody, vars),
      emailSubject: renderServerTemplate(cfg.emailSubject, vars),
      emailBody: renderServerTemplate(cfg.emailBody, vars),
      smsBody: renderServerTemplate(cfg.smsBody, vars),
      dltTemplateId: cfg.dltTemplateId,
      dedupeKey: buildServerDedupeKey(cfg.ruleId, recipientKey, `${paymentId}_student`),
      channels: studentChannels,
      respectQuietHours: cfg.respectQuietHours,
      actorUid: String(data.collectedByUid || "system"),
      targetIsDeleted: false
    });
  }
);

/**
 * Step 3 Trigger: Low Attendance Alert (`rule-attendance-low`) when monthly summary falls below threshold.
 */
export const onAttendanceSummaryWritten = onDocumentWritten(
  {
    document: "studentAttendanceSummary/{recordId}",
    database: DATABASE_ID,
    region: REGION
  },
  async (event) => {
    const after = event.data?.after?.data();
    if (!after || after.isDeleted === true) return;

    const db = getDb();
    const settingsSnap = await db.doc("settings/default").get();
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const green = Math.min(100, Math.max(1, Number(settings.attendanceGreenThreshold ?? 85)));
    const amber = Math.min(green, Math.max(0, Number(settings.attendanceAmberThreshold ?? 75)));
    if (Number(after.attendancePercentage ?? 100) >= amber) return;

    const studentId = String(after.studentId || "");
    if (!studentId) return;
    const studentSnap = await db.doc(`students/${studentId}`).get();
    if (!studentSnap.exists) return;
    const student = studentSnap.data() || {};
    if (student.isDeleted === true || student.status !== "Active") return;

    const cfg = await resolveServerRuleAndTemplate(db, {
      ruleId: "rule-attendance-low",
      templateId: "tpl-attendance-low",
      category: "Attendance",
      priority: "high",
      channels: ["in_app", "email", "sms"],
      respectQuietHours: true,
      inAppTitle: "Low Attendance Alert: {name}",
      inAppBody: "Attendance for {name} in {batch} for {month} is below threshold.",
      emailSubject: "Attendance alert for {month} ({batch})",
      emailBody: "Hello {name}, your {month} attendance in {batch} is below the institute requirement.",
      smsBody: "BugSpotter Alert: {name}, your {month} attendance in {batch} is low. Contact mentor.",
      dltTemplateId: "DLT-BS-ATT-LOW"
    });
    if (!cfg.enabled) return;

    const [courseSnap, batchSnap] = await Promise.all([
      after.courseId ? db.doc(`courses/${String(after.courseId)}`).get().catch(() => null) : null,
      after.batchId ? db.doc(`batches/${String(after.batchId)}`).get().catch(() => null) : null
    ]);
    const courseName = courseSnap?.exists
      ? String(courseSnap.data()?.name || after.courseId)
      : String(after.courseId || "Course");
    const batchName = batchSnap?.exists
      ? String(batchSnap.data()?.name || after.batchId)
      : String(after.batchId || "Batch");

    const studentName = String(student.name || "Student");
    const studentEmail = String(student.email || "");
    const studentPhone = String(student.phone || "");
    const month = String(after.month || getServerIstDateString().slice(0, 7));
    const vars = {
      name: studentName,
      batch: `${batchName} (${after.attendancePercentage}%)`,
      course: courseName,
      month
    };

    const studentChannels = cfg.channels.filter((ch) => ch !== "in_app");
    if (studentChannels.length > 0 && (studentEmail || studentPhone)) {
      const studentKey = studentEmail || studentPhone || studentName;
      await dispatchNotificationPipeline(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientEmail: studentEmail || undefined,
        recipientPhone: studentPhone || undefined,
        recipientLabel: studentName,
        recipientRole: "STUDENT",
        title: renderServerTemplate(cfg.inAppTitle, vars),
        message: renderServerTemplate(cfg.inAppBody, vars),
        emailSubject: renderServerTemplate(cfg.emailSubject, vars),
        emailBody: renderServerTemplate(cfg.emailBody, vars),
        smsBody: renderServerTemplate(cfg.smsBody, vars),
        dltTemplateId: cfg.dltTemplateId,
        monthLabel: month,
        dedupeKey: buildServerDedupeKey(cfg.ruleId, studentKey, `${month}_${studentId}`),
        channels: studentChannels,
        respectQuietHours: cfg.respectQuietHours,
        actorUid: String(after.updatedByUid || "system"),
        targetIsDeleted: false
      });
    }

    if (cfg.channels.includes("in_app")) {
      const staffUid = String(after.updatedByUid || "admin");
      await dispatchNotificationPipeline(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientId: staffUid,
        recipientLabel: `${studentName} (${after.attendancePercentage}%)`,
        recipientRole: "ADMIN",
        title: renderServerTemplate(cfg.inAppTitle, vars),
        message: renderServerTemplate(cfg.inAppBody, vars),
        dltTemplateId: cfg.dltTemplateId,
        monthLabel: month,
        dedupeKey: buildServerDedupeKey(cfg.ruleId, staffUid, `${month}_${studentId}_admin`),
        channels: ["in_app"],
        respectQuietHours: cfg.respectQuietHours,
        link: { tab: "students", recordId: studentId, label: "Student Attendance" },
        actorUid: staffUid,
        targetIsDeleted: false
      });
    }
  }
);

/**
 * Step 3 Scheduled Job (daily 09:00 IST): T-3 days upcoming fee reminders + Overdue fee alerts.
 */
export const scheduledDailyFeeReminders = onSchedule(
  { schedule: "0 9 * * *", timeZone: "Asia/Kolkata", region: REGION },
  async () => {
    const db = getDb();
    const todayIst = getServerIstDateString();

    const [upcomingCfg, overdueCfg, studentsSnap, coursesSnap] = await Promise.all([
      resolveServerRuleAndTemplate(db, {
        ruleId: "rule-installment-upcoming",
        templateId: "tpl-installment-upcoming",
        category: "Fees",
        priority: "high",
        channels: ["email", "sms"],
        respectQuietHours: true,
        inAppTitle: "Upcoming Fee Due: {name}",
        inAppBody: "Installment of {amount} for {name} ({course}) is due on {due_date}.",
        emailSubject: "Fee installment reminder due {due_date}",
        emailBody: "Hello {name}, your installment of {amount} for {course} is due on {due_date}.",
        smsBody: "Reminder: {name}, fee installment of {amount} for {course} is due on {due_date}.",
        dltTemplateId: "DLT-BS-FEE-UPCOMING"
      }),
      resolveServerRuleAndTemplate(db, {
        ruleId: "rule-installment-overdue",
        templateId: "tpl-installment-overdue",
        category: "Fees",
        priority: "critical",
        channels: ["in_app", "email", "sms"],
        respectQuietHours: false,
        inAppTitle: "Overdue Fee Alert: {name}",
        inAppBody: "Installment of {amount} for {name} ({course}) was due on {due_date}.",
        emailSubject: "Action required: Overdue fee installment ({due_date})",
        emailBody: "Hello {name}, your installment of {amount} for {course} was due on {due_date}. Please settle soon.",
        smsBody: "Urgent: {name}, fee installment of {amount} for {course} is overdue since {due_date}.",
        dltTemplateId: "DLT-BS-FEE-OVERDUE"
      }),
      db.collection("students").where("status", "==", "Active").limit(500).get(),
      db.collection("courses").limit(200).get()
    ]);

    const courseMap = new Map<string, string>();
    coursesSnap.docs.forEach((d) => {
      const c = d.data() || {};
      if (c.isDeleted !== true) courseMap.set(d.id, String(c.name || d.id));
    });

    for (const stDoc of studentsSnap.docs) {
      const st = stDoc.data() || {};
      if (st.isDeleted === true) continue;
      const installments = Array.isArray(st.installments) ? st.installments : [];
      if (installments.length === 0) continue;

      let flippedAny = false;
      const updatedInstallments = installments.map((inst: Record<string, any>) => {
        if (!inst || inst.status === "Paid") return inst;
        const diff = diffServerIsoDays(todayIst, String(inst.dueDate || ""));
        if (diff !== null && diff < 0 && inst.status !== "Overdue") {
          flippedAny = true;
          return { ...inst, status: "Overdue" };
        }
        return inst;
      });

      if (flippedAny) {
        await stDoc.ref.update({
          installments: updatedInstallments,
          updatedAt: FieldValue.serverTimestamp()
        });
      }

      const studentName = String(st.name || "Student");
      const studentEmail = String(st.email || "");
      const studentPhone = String(st.phone || "");
      const courseName = courseMap.get(String(st.courseId || "")) || String(st.courseId || "Course");
      const studentKey = studentEmail || studentPhone || studentName;

      for (const inst of updatedInstallments) {
        if (!inst || inst.status === "Paid") continue;
        const amountDuePaise = Math.max(
          0,
          Math.round(Number(inst.amount || 0)) - Math.round(Number(inst.amountPaidSoFar || 0))
        );
        if (amountDuePaise <= 0) continue;

        const dueDate = String(inst.dueDate || "");
        const diff = diffServerIsoDays(todayIst, dueDate);
        const amountText = formatServerInrFromPaise(amountDuePaise);
        const vars = {
          name: studentName,
          amount: amountText,
          course: courseName,
          due_date: dueDate
        };

        if (inst.status === "Overdue" || (diff !== null && diff < 0)) {
          if (overdueCfg.enabled) {
            const studentChannels = overdueCfg.channels.filter((ch) => ch !== "in_app");
            if (studentChannels.length > 0 && (studentEmail || studentPhone)) {
              await dispatchNotificationPipeline(db, {
                ruleId: overdueCfg.ruleId,
                templateId: overdueCfg.templateId,
                category: overdueCfg.category,
                priority: overdueCfg.priority,
                recipientEmail: studentEmail || undefined,
                recipientPhone: studentPhone || undefined,
                recipientLabel: studentName,
                recipientRole: "STUDENT",
                title: renderServerTemplate(overdueCfg.inAppTitle, vars),
                message: renderServerTemplate(overdueCfg.inAppBody, vars),
                emailSubject: renderServerTemplate(overdueCfg.emailSubject, vars),
                emailBody: renderServerTemplate(overdueCfg.emailBody, vars),
                smsBody: renderServerTemplate(overdueCfg.smsBody, vars),
                dltTemplateId: overdueCfg.dltTemplateId,
                dedupeKey: buildServerDedupeKey(overdueCfg.ruleId, studentKey, `${todayIst}_${String(inst.id || dueDate)}`),
                channels: studentChannels,
                respectQuietHours: overdueCfg.respectQuietHours,
                actorUid: "system",
                targetIsDeleted: false
              });
            }

            if (overdueCfg.channels.includes("in_app")) {
              const staffUid = String(st.createdByUid || "admin");
              await dispatchNotificationPipeline(db, {
                ruleId: overdueCfg.ruleId,
                templateId: overdueCfg.templateId,
                category: overdueCfg.category,
                priority: overdueCfg.priority,
                recipientId: staffUid,
                recipientLabel: `${studentName} (Overdue)`,
                recipientRole: "ADMIN",
                title: renderServerTemplate(overdueCfg.inAppTitle, vars),
                message: renderServerTemplate(overdueCfg.inAppBody, vars),
                dltTemplateId: overdueCfg.dltTemplateId,
                dedupeKey: buildServerDedupeKey(overdueCfg.ruleId, staffUid, `${todayIst}_${String(inst.id || dueDate)}_staff`),
                channels: ["in_app"],
                respectQuietHours: overdueCfg.respectQuietHours,
                link: { tab: "installments", recordId: stDoc.id, label: "View Installments" },
                actorUid: "system",
                targetIsDeleted: false
              });
            }
          }
        } else if (diff !== null && diff >= 0 && diff <= 3 && upcomingCfg.enabled) {
          const studentChannels = upcomingCfg.channels.filter((ch) => ch !== "in_app");
          if (studentChannels.length > 0 && (studentEmail || studentPhone)) {
            await dispatchNotificationPipeline(db, {
              ruleId: upcomingCfg.ruleId,
              templateId: upcomingCfg.templateId,
              category: upcomingCfg.category,
              priority: upcomingCfg.priority,
              recipientEmail: studentEmail || undefined,
              recipientPhone: studentPhone || undefined,
              recipientLabel: studentName,
              recipientRole: "STUDENT",
              title: renderServerTemplate(upcomingCfg.inAppTitle, vars),
              message: renderServerTemplate(upcomingCfg.inAppBody, vars),
              emailSubject: renderServerTemplate(upcomingCfg.emailSubject, vars),
              emailBody: renderServerTemplate(upcomingCfg.emailBody, vars),
              smsBody: renderServerTemplate(upcomingCfg.smsBody, vars),
              dltTemplateId: upcomingCfg.dltTemplateId,
              dedupeKey: buildServerDedupeKey(upcomingCfg.ruleId, studentKey, `${todayIst}_${String(inst.id || dueDate)}`),
              channels: studentChannels,
              respectQuietHours: upcomingCfg.respectQuietHours,
              actorUid: "system",
              targetIsDeleted: false
            });
          }
        }
      }
    }
  }
);

/**
 * Step 3 Scheduled Job (1st of month 10:00 IST): Low Attendance Monthly Alert (`rule-attendance-low`).
 */
export const scheduledMonthlyLowAttendance = onSchedule(
  { schedule: "0 10 1 * *", timeZone: "Asia/Kolkata", region: REGION },
  async () => {
    const db = getDb();
    const todayIst = getServerIstDateString();
    const [yrStr, moStr] = todayIst.split("-");
    const yr = Number(yrStr);
    const mo = Number(moStr);
    const prevDate = new Date(Date.UTC(yr, mo - 2, 1));
    const targetMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;

    const [settingsSnap, cfg, summariesSnap] = await Promise.all([
      db.doc("settings/default").get(),
      resolveServerRuleAndTemplate(db, {
        ruleId: "rule-attendance-low",
        templateId: "tpl-attendance-low",
        category: "Attendance",
        priority: "high",
        channels: ["in_app", "email", "sms"],
        respectQuietHours: true,
        inAppTitle: "Low Attendance Alert: {name}",
        inAppBody: "Attendance for {name} in {batch} for {month} is below threshold.",
        emailSubject: "Attendance alert for {month} ({batch})",
        emailBody: "Hello {name}, your {month} attendance in {batch} is below the institute requirement.",
        smsBody: "BugSpotter Alert: {name}, your {month} attendance in {batch} is low. Contact mentor.",
        dltTemplateId: "DLT-BS-ATT-LOW"
      }),
      db.collection("studentAttendanceSummary").where("month", "==", targetMonth).limit(500).get()
    ]);

    if (!cfg.enabled) return;
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const green = Math.min(100, Math.max(1, Number(settings.attendanceGreenThreshold ?? 85)));
    const amber = Math.min(green, Math.max(0, Number(settings.attendanceAmberThreshold ?? 75)));

    for (const sDoc of summariesSnap.docs) {
      const summary = sDoc.data() || {};
      if (summary.isDeleted === true || Number(summary.attendancePercentage ?? 100) >= amber) {
        continue;
      }

      const studentId = String(summary.studentId || "");
      if (!studentId) continue;
      const stSnap = await db.doc(`students/${studentId}`).get();
      if (!stSnap.exists) continue;
      const st = stSnap.data() || {};
      if (st.isDeleted === true || st.status !== "Active") continue;

      const batchSnap = summary.batchId
        ? await db.doc(`batches/${String(summary.batchId)}`).get().catch(() => null)
        : null;
      const batchName = batchSnap?.exists
        ? String(batchSnap.data()?.name || summary.batchId)
        : String(summary.batchId || "Batch");

      const studentName = String(st.name || "Student");
      const studentEmail = String(st.email || "");
      const studentPhone = String(st.phone || "");
      const vars = {
        name: studentName,
        batch: `${batchName} (${summary.attendancePercentage}%)`,
        month: targetMonth
      };

      const studentChannels = cfg.channels.filter((ch) => ch !== "in_app");
      if (studentChannels.length > 0 && (studentEmail || studentPhone)) {
        const studentKey = studentEmail || studentPhone || studentName;
        await dispatchNotificationPipeline(db, {
          ruleId: cfg.ruleId,
          templateId: cfg.templateId,
          category: cfg.category,
          priority: cfg.priority,
          recipientEmail: studentEmail || undefined,
          recipientPhone: studentPhone || undefined,
          recipientLabel: studentName,
          recipientRole: "STUDENT",
          title: renderServerTemplate(cfg.inAppTitle, vars),
          message: renderServerTemplate(cfg.inAppBody, vars),
          emailSubject: renderServerTemplate(cfg.emailSubject, vars),
          emailBody: renderServerTemplate(cfg.emailBody, vars),
          smsBody: renderServerTemplate(cfg.smsBody, vars),
          dltTemplateId: cfg.dltTemplateId,
          monthLabel: targetMonth,
          dedupeKey: buildServerDedupeKey(cfg.ruleId, studentKey, `${targetMonth}_${studentId}`),
          channels: studentChannels,
          respectQuietHours: cfg.respectQuietHours,
          actorUid: "system",
          targetIsDeleted: false
        });
      }

      if (cfg.channels.includes("in_app")) {
        const staffUid = String(summary.updatedByUid || "admin");
        await dispatchNotificationPipeline(db, {
          ruleId: cfg.ruleId,
          templateId: cfg.templateId,
          category: cfg.category,
          priority: cfg.priority,
          recipientId: staffUid,
          recipientLabel: `${studentName} (${summary.attendancePercentage}%)`,
          recipientRole: "ADMIN",
          title: renderServerTemplate(cfg.inAppTitle, vars),
          message: renderServerTemplate(cfg.inAppBody, vars),
          dltTemplateId: cfg.dltTemplateId,
          monthLabel: targetMonth,
          dedupeKey: buildServerDedupeKey(cfg.ruleId, staffUid, `${targetMonth}_${studentId}_admin`),
          channels: ["in_app"],
          respectQuietHours: cfg.respectQuietHours,
          link: { tab: "students", recordId: studentId, label: "Student Attendance" },
          actorUid: "system",
          targetIsDeleted: false
        });
      }
    }
  }
);


