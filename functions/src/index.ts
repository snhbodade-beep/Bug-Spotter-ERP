import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";
import { HttpsError, onCall } from "firebase-functions/v2/https";
import { onDocumentWritten } from "firebase-functions/v2/firestore";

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

    return { status: activating ? "active" : "disabled" };
  }
);
