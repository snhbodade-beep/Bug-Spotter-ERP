"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.scheduledDailyBackup = exports.scheduledRecycleBinPurge = exports.scheduledSuperAdminAnnualDigest = exports.scheduledSuperAdminMonthlyDigest = exports.scheduledAdminDailyDigest = exports.scheduledMonthlyLowAttendance = exports.scheduledDailyFeeReminders = exports.onAttendanceSummaryWritten = exports.onPaymentCreated = exports.onStudentCreated = exports.onCourseUpdated = exports.onBatchUpdated = exports.onBatchAssignmentWritten = exports.onTrainerPayrollWritten = exports.onTeacherApplicationCreated = exports.processQueuedNotifications = exports.dispatchNotification = exports.manageTeacherAccount = exports.approveTeacherApplication = exports.syncTeacherBatchClaims = exports.syncUserRoleClaims = void 0;
const app_1 = require("firebase-admin/app");
const auth_1 = require("firebase-admin/auth");
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const firestore_2 = require("firebase-functions/v2/firestore");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const notificationEngine_1 = require("./notificationEngine");
(0, app_1.initializeApp)();
const DATABASE_ID = "ai-studio-remixremixremixb-9ca5e860-e64f-41a0-8135-af884ce621c6";
const REGION = "asia-east1";
function getDb() {
    return (0, firestore_1.getFirestore)(DATABASE_ID);
}
async function assertCallerRole(uid, allowedRoles) {
    const db = getDb();
    const snap = await db.doc(`users/${uid}`).get();
    if (!snap.exists) {
        throw new https_1.HttpsError("permission-denied", "User profile not found.");
    }
    const data = snap.data() || {};
    const statusLower = String(data.status || "").trim().toLowerCase();
    if (data.isDeleted === true || statusLower !== "active" || !allowedRoles.includes(String(data.role))) {
        throw new https_1.HttpsError("permission-denied", "Insufficient privileges for this operation.");
    }
    return data;
}
async function syncClaimsForUid(uid) {
    const db = getDb();
    const auth = (0, auth_1.getAuth)();
    const userSnap = await db.doc(`users/${uid}`).get();
    if (!userSnap.exists) {
        return;
    }
    const userData = userSnap.data() || {};
    const role = userData.role ? String(userData.role) : null;
    const isUserDeleted = userData.isDeleted === true;
    let isTeacherDeleted = false;
    const rawStatus = String(userData.status || "Pending");
    let status = isUserDeleted ? "Disabled" : rawStatus;
    const isActiveStatus = !isUserDeleted && rawStatus.toLowerCase() === "active";
    let assignedBatchIds = [];
    if (role === "TEACHER" && !isUserDeleted) {
        const teacherSnap = await db.doc(`teachers/${uid}`).get();
        if (teacherSnap.exists) {
            const tData = teacherSnap.data() || {};
            if (tData.isDeleted === true) {
                isTeacherDeleted = true;
                status = "Disabled";
                assignedBatchIds = [];
            }
            else if (Array.isArray(tData.assignedBatchIds)) {
                assignedBatchIds = tData.assignedBatchIds.slice(0, 30).map((b) => String(b));
            }
        }
    }
    await auth.setCustomUserClaims(uid, {
        role: isActiveStatus ? role : null,
        status,
        isDeleted: isUserDeleted || isTeacherDeleted,
        teacherId: role === "TEACHER" && isActiveStatus && !isTeacherDeleted ? uid : null,
        assignedBatchIds
    });
}
/**
 * Firestore trigger: syncs Firebase Custom Claims whenever /users/{uid} changes.
 */
exports.syncUserRoleClaims = (0, firestore_2.onDocumentWritten)({
    document: "users/{uid}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const uid = event.params.uid;
    if (!uid)
        return;
    await syncClaimsForUid(uid);
});
/**
 * Firestore trigger: syncs Firebase Custom Claims whenever /teachers/{uid} assignedBatchIds or active changes.
 */
exports.syncTeacherBatchClaims = (0, firestore_2.onDocumentWritten)({
    document: "teachers/{uid}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const uid = event.params.uid;
    if (!uid)
        return;
    await syncClaimsForUid(uid);
});
/**
 * Admin / Super Admin callable: approve or reject a pending trainer application,
 * assign initial batches, sync facultyProfiles & batchAssignments, set custom claims, and write auditLog.
 */
exports.approveTeacherApplication = (0, https_1.onCall)({ region: REGION }, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError("unauthenticated", "Authentication is required.");
    }
    const actorUid = request.auth.uid;
    const actor = await assertCallerRole(actorUid, ["SUPER_ADMIN"]);
    const { teacherUid, decision, batchIds = [], rejectionReason = "", subjectRole = "Lead Instructor", hoursPerWeek = 10 } = (request.data || {});
    if (!teacherUid || (decision !== "approve" && decision !== "reject")) {
        throw new https_1.HttpsError("invalid-argument", "teacherUid and valid decision ('approve' | 'reject') are required.");
    }
    const db = getDb();
    const teacherRef = db.doc(`teachers/${teacherUid}`);
    const userRef = db.doc(`users/${teacherUid}`);
    const [teacherSnap, userSnap] = await Promise.all([teacherRef.get(), userRef.get()]);
    if (!teacherSnap.exists || !userSnap.exists) {
        throw new https_1.HttpsError("not-found", "Teacher application record not found.");
    }
    const teacherData = teacherSnap.data() || {};
    const userData = userSnap.data() || {};
    if (teacherData.isDeleted === true || userData.isDeleted === true) {
        throw new https_1.HttpsError("failed-precondition", "Cannot review a soft-deleted trainer record. Restore it first.");
    }
    const batch = db.batch();
    if (decision === "reject") {
        batch.update(userRef, {
            status: "Rejected"
        });
        batch.update(teacherRef, {
            approvalStatus: "Rejected",
            active: false,
            assignedBatchIds: [],
            rejectionReason: String(rejectionReason || "Application declined by administrator.").slice(0, 500),
            updatedAt: firestore_1.FieldValue.serverTimestamp()
        });
        await batch.commit();
        await (0, auth_1.getAuth)().setCustomUserClaims(teacherUid, {
            role: null,
            status: "Rejected",
            teacherId: null,
            assignedBatchIds: []
        });
        const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        await db.doc(`auditLogs/${logId}`).set({
            id: logId,
            userId: actorUid,
            action: "status change",
            timestamp: firestore_1.FieldValue.serverTimestamp(),
            category: "Teacher",
            description: `Rejected trainer application for ${teacherData.name || teacherData.email}.`,
            userEmail: String(actor.email || ""),
            userRole: String(actor.role || "ADMIN"),
            targetUserId: teacherUid
        });
        try {
            const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
                await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                    ruleId: cfg.ruleId,
                    templateId: cfg.templateId,
                    category: cfg.category,
                    priority: cfg.priority,
                    recipientId: teacherUid,
                    recipientEmail: String(teacherData.email || userData.email || ""),
                    recipientPhone: String(teacherData.phone || userData.mobile || ""),
                    recipientLabel: tName,
                    recipientRole: "TEACHER",
                    title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
                    message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
                    emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
                    emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
                    smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
                    dltTemplateId: cfg.dltTemplateId,
                    dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, teacherUid, `${teacherUid}_rejected_${new Date().toISOString().slice(0, 10)}`),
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
        }
        catch (err) {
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
            specialization: String(Array.isArray(teacherData.skills) && teacherData.skills.length > 0
                ? teacherData.skills.join(", ")
                : teacherData.qualification || "Trainer").slice(0, 160),
            status: "Active",
            salaryType: "Fixed Monthly",
            baseSalary: 0,
            ratePerLecture: 0,
            joiningDate: new Date().toISOString().split("T")[0],
            bankAccountOrUpi: String(teacherData.bankAccountOrUpi || "").slice(0, 160),
            createdByUid: actorUid,
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp()
        });
    }
    const today = new Date().toISOString().split("T")[0];
    for (const bId of cleanBatchIds) {
        const bSnap = await db.doc(`batches/${bId}`).get();
        if (!bSnap.exists)
            continue;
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp()
        });
    }
    batch.update(userRef, {
        role: "TEACHER",
        status: "Active",
        teacherId: teacherUid
    });
    batch.update(teacherRef, {
        approvalStatus: "Approved",
        active: true,
        assignedBatchIds: cleanBatchIds,
        facultyProfileId: facultyId,
        rejectionReason: "",
        approvedByUid: actorUid,
        approvedAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp()
    });
    await batch.commit();
    await (0, auth_1.getAuth)().setCustomUserClaims(teacherUid, {
        role: "TEACHER",
        status: "Active",
        teacherId: teacherUid,
        assignedBatchIds: cleanBatchIds
    });
    const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    await db.doc(`auditLogs/${logId}`).set({
        id: logId,
        userId: actorUid,
        action: "status change",
        timestamp: firestore_1.FieldValue.serverTimestamp(),
        category: "Teacher",
        description: `Approved trainer ${teacherData.name || teacherData.email} with ${cleanBatchIds.length} batch assignment(s).`,
        userEmail: String(actor.email || ""),
        userRole: String(actor.role || "ADMIN"),
        targetUserId: teacherUid
    });
    try {
        const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
            await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                ruleId: cfg.ruleId,
                templateId: cfg.templateId,
                category: cfg.category,
                priority: cfg.priority,
                recipientId: teacherUid,
                recipientEmail: String(teacherData.email || userData.email || ""),
                recipientPhone: String(teacherData.phone || userData.mobile || ""),
                recipientLabel: tName,
                recipientRole: "TEACHER",
                title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
                message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
                emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
                emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
                smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
                dltTemplateId: cfg.dltTemplateId,
                dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, teacherUid, `${teacherUid}_approved_${new Date().toISOString().slice(0, 10)}`),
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
    }
    catch (err) {
        console.warn("Approve teacher notification skipped:", err);
    }
    return { status: "active", assignedBatchIds: cleanBatchIds };
});
/**
 * Admin / Super Admin callable: toggle teacher active status or reset teacher role (SUPER_ADMIN only).
 */
exports.manageTeacherAccount = (0, https_1.onCall)({ region: REGION }, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError("unauthenticated", "Authentication is required.");
    }
    const actorUid = request.auth.uid;
    const actor = await assertCallerRole(actorUid, ["SUPER_ADMIN"]);
    const { teacherUid, action, nextRole } = (request.data || {});
    if (!teacherUid || !action) {
        throw new https_1.HttpsError("invalid-argument", "teacherUid and action are required.");
    }
    const db = getDb();
    const teacherRef = db.doc(`teachers/${teacherUid}`);
    const userRef = db.doc(`users/${teacherUid}`);
    const [teacherSnap, userSnap] = await Promise.all([teacherRef.get(), userRef.get()]);
    if (!userSnap.exists) {
        throw new https_1.HttpsError("not-found", "Target user record not found.");
    }
    const userData = userSnap.data() || {};
    const teacherData = teacherSnap.exists ? teacherSnap.data() || {} : {};
    if (userData.isDeleted === true || teacherData.isDeleted === true) {
        throw new https_1.HttpsError("failed-precondition", "Cannot modify a soft-deleted trainer account. Restore it first.");
    }
    if (action === "resetRole") {
        if (actor.role !== "SUPER_ADMIN") {
            throw new https_1.HttpsError("permission-denied", "Only SUPER_ADMIN can reset a teacher's role.");
        }
        const targetRole = String(nextRole || "CONTRIBUTOR");
        if (!["SUPER_ADMIN", "ADMIN", "CONTRIBUTOR", "READ_ONLY_MANAGEMENT"].includes(targetRole)) {
            throw new https_1.HttpsError("invalid-argument", "Invalid target role.");
        }
        const batch = db.batch();
        batch.update(userRef, { role: targetRole, status: "Active" });
        if (teacherSnap.exists) {
            batch.update(teacherRef, {
                active: false,
                assignedBatchIds: [],
                updatedAt: firestore_1.FieldValue.serverTimestamp()
            });
        }
        await batch.commit();
        await (0, auth_1.getAuth)().setCustomUserClaims(teacherUid, {
            role: targetRole,
            status: "Active",
            teacherId: null,
            assignedBatchIds: []
        });
        const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        await db.doc(`auditLogs/${logId}`).set({
            id: logId,
            userId: actorUid,
            action: "role change",
            timestamp: firestore_1.FieldValue.serverTimestamp(),
            category: "Teacher",
            description: `Reset role for ${userData.name || userData.email} from TEACHER to ${targetRole}.`,
            userEmail: String(actor.email || ""),
            userRole: String(actor.role),
            targetUserId: teacherUid
        });
        try {
            const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
                await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                    ruleId: cfg.ruleId,
                    templateId: cfg.templateId,
                    category: cfg.category,
                    priority: cfg.priority,
                    recipientId: teacherUid,
                    recipientEmail: String(userData.email || teacherData.email || ""),
                    recipientPhone: String(teacherData.phone || userData.mobile || ""),
                    recipientLabel: tName,
                    recipientRole: targetRole,
                    title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
                    message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
                    emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
                    emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
                    smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
                    dltTemplateId: cfg.dltTemplateId,
                    dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, teacherUid, `${teacherUid}_role_${targetRole}_${Date.now()}`),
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
        }
        catch (err) {
            console.warn("Role reset notification skipped:", err);
        }
        return { role: targetRole, status: "active" };
    }
    const activating = action === "activate";
    const batch = db.batch();
    batch.update(userRef, { status: activating ? "Active" : "Disabled" });
    if (teacherSnap.exists) {
        batch.update(teacherRef, {
            active: activating,
            updatedAt: firestore_1.FieldValue.serverTimestamp()
        });
    }
    await batch.commit();
    await (0, auth_1.getAuth)().setCustomUserClaims(teacherUid, {
        role: activating ? "TEACHER" : null,
        status: activating ? "Active" : "Disabled",
        teacherId: activating ? teacherUid : null,
        assignedBatchIds: Array.isArray(teacherData.assignedBatchIds) ? teacherData.assignedBatchIds : []
    });
    const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    await db.doc(`auditLogs/${logId}`).set({
        id: logId,
        userId: actorUid,
        action: "status change",
        timestamp: firestore_1.FieldValue.serverTimestamp(),
        category: "Teacher",
        description: `${activating ? "Activated" : "Deactivated"} trainer account for ${userData.name || userData.email}.`,
        userEmail: String(actor.email || ""),
        userRole: String(actor.role),
        targetUserId: teacherUid
    });
    try {
        const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
            await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                ruleId: cfg.ruleId,
                templateId: cfg.templateId,
                category: cfg.category,
                priority: cfg.priority,
                recipientId: teacherUid,
                recipientEmail: String(teacherData.email || userData.email || ""),
                recipientPhone: String(teacherData.phone || userData.mobile || ""),
                recipientLabel: tName,
                recipientRole: "TEACHER",
                title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
                message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
                emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
                emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
                smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
                dltTemplateId: cfg.dltTemplateId,
                dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, teacherUid, `${teacherUid}_${activating ? "act" : "deact"}_${Date.now()}`),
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
    }
    catch (err) {
        console.warn("Teacher active toggle notification skipped:", err);
    }
    return { status: activating ? "active" : "disabled" };
});
/**
 * Admin / Super Admin callable: dispatch a notification through the backend engine
 * (with retry, dedupe, quiet hours, and SMS/Email provider adapters).
 */
exports.dispatchNotification = (0, https_1.onCall)({ region: REGION }, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError("unauthenticated", "Authentication is required.");
    }
    const actorUid = request.auth.uid;
    const actor = await assertCallerRole(actorUid, ["SUPER_ADMIN", "ADMIN", "CONTRIBUTOR"]);
    const body = (request.data || {});
    if (!body.category || !body.title || !body.message || !body.recipientLabel) {
        throw new https_1.HttpsError("invalid-argument", "category, title, message, and recipientLabel are required.");
    }
    const db = getDb();
    const res = await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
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
        timestamp: firestore_1.FieldValue.serverTimestamp(),
        category: "Notifications",
        description: `Dispatched ${body.category} notification to ${body.recipientLabel} (${res.logIds.length} channel log(s)).`,
        userEmail: String(actor.email || ""),
        userRole: String(actor.role || "")
    });
    return res;
});
/**
 * Scheduled job (every 30 minutes IST): dispatches queued SMS deferred during quiet hours (21:00-08:00).
 */
exports.processQueuedNotifications = (0, scheduler_1.onSchedule)({ schedule: "every 30 minutes", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    await (0, notificationEngine_1.processQueuedQuietHoursNotifications)(db);
});
function formatServerInrFromPaise(paiseRaw) {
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
exports.onTeacherApplicationCreated = (0, firestore_2.onDocumentCreated)({
    document: "teachers/{uid}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const uid = event.params.uid;
    const data = event.data?.data();
    if (!uid || !data || data.isDeleted === true || data.approvalStatus !== "Pending") {
        return;
    }
    const db = getDb();
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
    const adminsDedupe = (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, "admins", uid);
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
    const title = (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars);
    const body = (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars);
    const emailSubj = (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars);
    const emailBody = (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars);
    const smsBody = (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars);
    for (const adminDoc of adminSnap.docs) {
        const a = adminDoc.data() || {};
        if (a.isDeleted === true || a.status !== "active")
            continue;
        const adminUid = adminDoc.id;
        const channels = clientInAppExists.empty
            ? cfg.channels
            : cfg.channels.filter((ch) => ch !== "in_app");
        if (channels.length === 0)
            continue;
        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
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
            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, adminUid, uid),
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
});
/**
 * Step 2 Trigger: Trainer Payroll Generated, Edited, or Marked Paid (Zero salary figures in SMS/email).
 */
exports.onTrainerPayrollWritten = (0, firestore_2.onDocumentWritten)({
    document: "trainerPayroll/{payrollId}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after || after.isDeleted === true)
        return;
    const db = getDb();
    const facultyId = String(after.facultyId || "");
    if (!facultyId)
        return;
    const facSnap = await db.doc(`facultyProfiles/${facultyId}`).get();
    const fac = facSnap.exists ? facSnap.data() || {} : null;
    if (fac && fac.isDeleted === true)
        return;
    let linkedTeacher = null;
    const byFacSnap = await db
        .collection("teachers")
        .where("facultyProfileId", "==", facultyId)
        .limit(5)
        .get();
    const activeMatch = byFacSnap.docs.find((d) => d.data()?.isDeleted !== true);
    if (activeMatch) {
        linkedTeacher = { ...activeMatch.data(), uid: activeMatch.id };
    }
    else if (fac?.email) {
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
    const recipientName = String(linkedTeacher?.name || fac?.name || after.facultyName || "Trainer");
    if (!recipientId && !recipientEmail && !recipientPhone)
        return;
    const isCreate = !before;
    const becamePaid = Boolean(before && before.status !== "Paid" && after.status === "Paid");
    const figuresChanged = Boolean(before &&
        after.status !== "Paid" &&
        (Number(before.netPayable || 0) !== Number(after.netPayable || 0) ||
            Number(before.bonus || 0) !== Number(after.bonus || 0) ||
            Number(before.deductions || 0) !== Number(after.deductions || 0) ||
            Number(before.advanceAdjusted || 0) !== Number(after.advanceAdjusted || 0) ||
            Number(before.lecturesTaken || 0) !== Number(after.lecturesTaken || 0)));
    if (!isCreate && !becamePaid && !figuresChanged)
        return;
    const month = String(after.month || "");
    const actorUid = String(after.updatedByUid || "system");
    const amountFormatted = formatServerInrFromPaise(after.netPayable);
    const fallback = becamePaid
        ? {
            ruleId: "rule-payroll-paid",
            templateId: "tpl-payroll-paid",
            category: "Payroll",
            priority: "critical",
            channels: ["in_app", "email", "sms"],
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
                category: "Payroll",
                priority: "high",
                channels: ["in_app", "email", "sms"],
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
                category: "Payroll",
                priority: "high",
                channels: ["in_app", "email", "sms"],
                respectQuietHours: true,
                inAppTitle: "Payroll generated for {month}",
                inAppBody: "Your payroll statement for {month} ({amount}) is ready for review in your portal.",
                emailSubject: "Your payroll for {month} is ready",
                emailBody: "Hello {name}, your payroll for {month} is ready. Sign in to BugSpotter ERP to review your statement.",
                smsBody: "BugSpotter ERP: Your payroll for {month} is ready. Open portal to view details.",
                dltTemplateId: "DLT-BS-PAYROLL-READY"
            };
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
        ...fallback,
        channels: [...fallback.channels]
    });
    if (!cfg.enabled)
        return;
    const channels = recipientId
        ? cfg.channels
        : cfg.channels.filter((ch) => ch !== "in_app");
    if (channels.length === 0)
        return;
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
    await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientId,
        recipientEmail: recipientEmail || undefined,
        recipientPhone: recipientPhone || undefined,
        recipientLabel: recipientName,
        recipientRole: recipientId ? "TEACHER" : undefined,
        title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
        message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
        emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
        emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
        smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
        dltTemplateId: cfg.dltTemplateId,
        monthLabel: month,
        dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, recipientKey, periodKey),
        channels,
        respectQuietHours: cfg.respectQuietHours,
        link: recipientId
            ? { tab: "dashboard", recordId: String(after.id), label: "Trainer Portal" }
            : undefined,
        actorUid,
        targetIsDeleted: false
    });
});
/**
 * Step 2 Trigger: Trainer Assigned to a Batch (`batchAssignments`).
 */
exports.onBatchAssignmentWritten = (0, firestore_2.onDocumentWritten)({
    document: "batchAssignments/{asgId}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after || after.isDeleted === true || after.status !== "Active")
        return;
    const isNewlyAssigned = !before || before.isDeleted === true || before.status !== "Active";
    if (!isNewlyAssigned)
        return;
    const teacherUid = String(after.teacherId || "");
    const batchId = String(after.batchId || "");
    if (!teacherUid || !batchId)
        return;
    const db = getDb();
    const teacherSnap = await db.doc(`teachers/${teacherUid}`).get();
    if (!teacherSnap.exists)
        return;
    const teacher = teacherSnap.data() || {};
    if (teacher.isDeleted === true)
        return;
    const courseSnap = after.courseId
        ? await db.doc(`courses/${String(after.courseId)}`).get().catch(() => null)
        : null;
    const courseName = courseSnap?.exists
        ? String(courseSnap.data()?.name || after.courseId)
        : String(after.courseId || "Course");
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
    const tName = String(teacher.name || after.teacherName || "Trainer");
    const vars = {
        name: tName,
        batch: String(after.batchName || batchId),
        course: courseName
    };
    const todayKey = new Date().toISOString().slice(0, 10);
    await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientId: teacherUid,
        recipientEmail: String(teacher.email || ""),
        recipientPhone: String(teacher.phone || ""),
        recipientLabel: tName,
        recipientRole: "TEACHER",
        title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
        message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
        emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
        emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
        smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
        dltTemplateId: cfg.dltTemplateId,
        dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, teacherUid, `assign_${teacherUid}_${batchId}_${todayKey}`),
        channels: cfg.channels,
        respectQuietHours: cfg.respectQuietHours,
        link: { tab: "dashboard", recordId: batchId, label: "Trainer Batches" },
        actorUid: String(after.createdByUid || "system"),
        targetIsDeleted: false
    });
});
/**
 * Step 2 Trigger: Batch Schedule / Status Updated -> Notify assigned active trainers.
 */
exports.onBatchUpdated = (0, firestore_2.onDocumentUpdated)({
    document: "batches/{batchId}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || after.isDeleted === true)
        return;
    const relevantChange = before.name !== after.name ||
        before.timings !== after.timings ||
        before.startDate !== after.startDate ||
        before.trainer !== after.trainer ||
        before.status !== after.status;
    if (!relevantChange)
        return;
    const batchId = event.params.batchId;
    const db = getDb();
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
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
        if (t.isDeleted === true || t.active !== true)
            continue;
        const tName = String(t.name || "Trainer");
        const vars = {
            name: tName,
            course: courseName,
            batch: String(after.name || batchId)
        };
        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientId: tDoc.id,
            recipientEmail: String(t.email || ""),
            recipientPhone: String(t.phone || ""),
            recipientLabel: tName,
            recipientRole: "TEACHER",
            title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
            message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
            emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
            emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
            smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
            dltTemplateId: cfg.dltTemplateId,
            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, tDoc.id, todayKey),
            channels: cfg.channels,
            respectQuietHours: cfg.respectQuietHours,
            link: { tab: "teacher-courses", recordId: String(after.courseId || batchId), label: "View Courses" },
            actorUid: "system",
            targetIsDeleted: false
        });
    }
});
/**
 * Step 2 Trigger: Course Syllabus / Details Updated -> Notify assigned active trainers.
 */
exports.onCourseUpdated = (0, firestore_2.onDocumentUpdated)({
    document: "courses/{courseId}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after || after.isDeleted === true)
        return;
    const syllabusChanged = JSON.stringify(before.syllabus || []) !== JSON.stringify(after.syllabus || []);
    const relevantChange = syllabusChanged || before.name !== after.name || before.duration !== after.duration || before.status !== after.status;
    if (!relevantChange)
        return;
    const courseId = event.params.courseId;
    const db = getDb();
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
    const batchSnap = await db
        .collection("batches")
        .where("courseId", "==", courseId)
        .limit(30)
        .get();
    const activeBatches = batchSnap.docs.filter((d) => d.data()?.isDeleted !== true);
    if (activeBatches.length === 0)
        return;
    const notifiedUids = new Set();
    const todayKey = new Date().toISOString().slice(0, 10);
    for (const bDoc of activeBatches) {
        const bData = bDoc.data() || {};
        const teachersSnap = await db
            .collection("teachers")
            .where("assignedBatchIds", "array-contains", bDoc.id)
            .limit(20)
            .get();
        for (const tDoc of teachersSnap.docs) {
            if (notifiedUids.has(tDoc.id))
                continue;
            const t = tDoc.data() || {};
            if (t.isDeleted === true || t.active !== true)
                continue;
            notifiedUids.add(tDoc.id);
            const tName = String(t.name || "Trainer");
            const vars = {
                name: tName,
                course: String(after.name || courseId),
                batch: String(bData.name || bDoc.id)
            };
            await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                ruleId: cfg.ruleId,
                templateId: cfg.templateId,
                category: cfg.category,
                priority: cfg.priority,
                recipientId: tDoc.id,
                recipientEmail: String(t.email || ""),
                recipientPhone: String(t.phone || ""),
                recipientLabel: tName,
                recipientRole: "TEACHER",
                title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
                message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
                emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
                emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
                smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
                dltTemplateId: cfg.dltTemplateId,
                dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, tDoc.id, todayKey),
                channels: cfg.channels,
                respectQuietHours: cfg.respectQuietHours,
                link: { tab: "teacher-courses", recordId: courseId, label: "View Courses" },
                actorUid: "system",
                targetIsDeleted: false
            });
        }
    }
});
function getServerIstDateString(date = new Date()) {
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
        if (y && m && d)
            return `${y}-${m}-${d}`;
    }
    catch {
        // fallback
    }
    return date.toISOString().slice(0, 10);
}
function diffServerIsoDays(fromYmd, toYmd) {
    const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(fromYmd || "").trim());
    const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(toYmd || "").trim());
    if (!m1 || !m2)
        return null;
    const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
    const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
    return Math.round((t2 - t1) / 86400000);
}
/**
 * Step 3 Trigger: Student Admission Welcome SMS/Email (`rule-student-welcome`).
 */
exports.onStudentCreated = (0, firestore_2.onDocumentCreated)({
    document: "students/{studentId}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const studentId = event.params.studentId;
    const data = event.data?.data();
    if (!studentId || !data || data.isDeleted === true || data.status !== "Active") {
        return;
    }
    const db = getDb();
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
    const externalChannels = cfg.channels.filter((ch) => ch !== "in_app");
    if (externalChannels.length === 0)
        return;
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
    await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientEmail: studentEmail || undefined,
        recipientPhone: studentPhone || undefined,
        recipientLabel: studentName,
        recipientRole: "STUDENT",
        title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
        message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
        emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
        emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
        smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
        dltTemplateId: cfg.dltTemplateId,
        dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, recipientKey, studentId),
        channels: externalChannels,
        respectQuietHours: cfg.respectQuietHours,
        actorUid: String(data.createdByUid || "system"),
        targetIsDeleted: false
    });
});
/**
 * Step 3 Trigger: Fee Payment Receipt Confirmation SMS/Email (`rule-fee-receipt`).
 */
exports.onPaymentCreated = (0, firestore_2.onDocumentCreated)({
    document: "payments/{paymentId}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const paymentId = event.params.paymentId;
    const data = event.data?.data();
    if (!paymentId || !data || !data.studentId)
        return;
    const db = getDb();
    const studentSnap = await db.doc(`students/${String(data.studentId)}`).get();
    if (!studentSnap.exists)
        return;
    const student = studentSnap.data() || {};
    if (student.isDeleted === true)
        return;
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
    const studentChannels = cfg.channels.filter((ch) => ch !== "in_app");
    if (studentChannels.length === 0)
        return;
    const studentName = String(student.name || data.studentName || "Student");
    const studentEmail = String(student.email || "");
    const studentPhone = String(student.phone || "");
    if (!studentEmail && !studentPhone)
        return;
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
    await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
        ruleId: cfg.ruleId,
        templateId: cfg.templateId,
        category: cfg.category,
        priority: cfg.priority,
        recipientEmail: studentEmail || undefined,
        recipientPhone: studentPhone || undefined,
        recipientLabel: studentName,
        recipientRole: "STUDENT",
        title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
        message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
        emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
        emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
        smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
        dltTemplateId: cfg.dltTemplateId,
        dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, recipientKey, `${paymentId}_student`),
        channels: studentChannels,
        respectQuietHours: cfg.respectQuietHours,
        actorUid: String(data.collectedByUid || "system"),
        targetIsDeleted: false
    });
});
/**
 * Step 3 Trigger: Low Attendance Alert (`rule-attendance-low`) when monthly summary falls below threshold.
 */
exports.onAttendanceSummaryWritten = (0, firestore_2.onDocumentWritten)({
    document: "studentAttendanceSummary/{recordId}",
    database: DATABASE_ID,
    region: REGION
}, async (event) => {
    const after = event.data?.after?.data();
    if (!after || after.isDeleted === true)
        return;
    const db = getDb();
    const settingsSnap = await db.doc("settings/default").get();
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const green = Math.min(100, Math.max(1, Number(settings.attendanceGreenThreshold ?? 85)));
    const amber = Math.min(green, Math.max(0, Number(settings.attendanceAmberThreshold ?? 75)));
    if (Number(after.attendancePercentage ?? 100) >= amber)
        return;
    const studentId = String(after.studentId || "");
    if (!studentId)
        return;
    const studentSnap = await db.doc(`students/${studentId}`).get();
    if (!studentSnap.exists)
        return;
    const student = studentSnap.data() || {};
    if (student.isDeleted === true || student.status !== "Active")
        return;
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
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
        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientEmail: studentEmail || undefined,
            recipientPhone: studentPhone || undefined,
            recipientLabel: studentName,
            recipientRole: "STUDENT",
            title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
            message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
            emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
            emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
            smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
            dltTemplateId: cfg.dltTemplateId,
            monthLabel: month,
            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, studentKey, `${month}_${studentId}`),
            channels: studentChannels,
            respectQuietHours: cfg.respectQuietHours,
            actorUid: String(after.updatedByUid || "system"),
            targetIsDeleted: false
        });
    }
    if (cfg.channels.includes("in_app")) {
        const staffUid = String(after.updatedByUid || "admin");
        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientId: staffUid,
            recipientLabel: `${studentName} (${after.attendancePercentage}%)`,
            recipientRole: "ADMIN",
            title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
            message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
            dltTemplateId: cfg.dltTemplateId,
            monthLabel: month,
            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, staffUid, `${month}_${studentId}_admin`),
            channels: ["in_app"],
            respectQuietHours: cfg.respectQuietHours,
            link: { tab: "students", recordId: studentId, label: "Student Attendance" },
            actorUid: staffUid,
            targetIsDeleted: false
        });
    }
});
/**
 * Step 3 Scheduled Job (daily 09:00 IST): T-3 days upcoming fee reminders + Overdue fee alerts.
 */
exports.scheduledDailyFeeReminders = (0, scheduler_1.onSchedule)({ schedule: "0 9 * * *", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    const todayIst = getServerIstDateString();
    const [upcomingCfg, overdueCfg, studentsSnap, coursesSnap] = await Promise.all([
        (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
        (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    const courseMap = new Map();
    coursesSnap.docs.forEach((d) => {
        const c = d.data() || {};
        if (c.isDeleted !== true)
            courseMap.set(d.id, String(c.name || d.id));
    });
    for (const stDoc of studentsSnap.docs) {
        const st = stDoc.data() || {};
        if (st.isDeleted === true)
            continue;
        const installments = Array.isArray(st.installments) ? st.installments : [];
        if (installments.length === 0)
            continue;
        let flippedAny = false;
        const updatedInstallments = installments.map((inst) => {
            if (!inst || inst.status === "Paid")
                return inst;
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
                updatedAt: firestore_1.FieldValue.serverTimestamp()
            });
        }
        const studentName = String(st.name || "Student");
        const studentEmail = String(st.email || "");
        const studentPhone = String(st.phone || "");
        const courseName = courseMap.get(String(st.courseId || "")) || String(st.courseId || "Course");
        const studentKey = studentEmail || studentPhone || studentName;
        for (const inst of updatedInstallments) {
            if (!inst || inst.status === "Paid")
                continue;
            const amountDuePaise = Math.max(0, Math.round(Number(inst.amount || 0)) - Math.round(Number(inst.amountPaidSoFar || 0)));
            if (amountDuePaise <= 0)
                continue;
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
                        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                            ruleId: overdueCfg.ruleId,
                            templateId: overdueCfg.templateId,
                            category: overdueCfg.category,
                            priority: overdueCfg.priority,
                            recipientEmail: studentEmail || undefined,
                            recipientPhone: studentPhone || undefined,
                            recipientLabel: studentName,
                            recipientRole: "STUDENT",
                            title: (0, notificationEngine_1.renderServerTemplate)(overdueCfg.inAppTitle, vars),
                            message: (0, notificationEngine_1.renderServerTemplate)(overdueCfg.inAppBody, vars),
                            emailSubject: (0, notificationEngine_1.renderServerTemplate)(overdueCfg.emailSubject, vars),
                            emailBody: (0, notificationEngine_1.renderServerTemplate)(overdueCfg.emailBody, vars),
                            smsBody: (0, notificationEngine_1.renderServerTemplate)(overdueCfg.smsBody, vars),
                            dltTemplateId: overdueCfg.dltTemplateId,
                            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(overdueCfg.ruleId, studentKey, `${todayIst}_${String(inst.id || dueDate)}`),
                            channels: studentChannels,
                            respectQuietHours: overdueCfg.respectQuietHours,
                            actorUid: "system",
                            targetIsDeleted: false
                        });
                    }
                    if (overdueCfg.channels.includes("in_app")) {
                        const staffUid = String(st.createdByUid || "admin");
                        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                            ruleId: overdueCfg.ruleId,
                            templateId: overdueCfg.templateId,
                            category: overdueCfg.category,
                            priority: overdueCfg.priority,
                            recipientId: staffUid,
                            recipientLabel: `${studentName} (Overdue)`,
                            recipientRole: "ADMIN",
                            title: (0, notificationEngine_1.renderServerTemplate)(overdueCfg.inAppTitle, vars),
                            message: (0, notificationEngine_1.renderServerTemplate)(overdueCfg.inAppBody, vars),
                            dltTemplateId: overdueCfg.dltTemplateId,
                            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(overdueCfg.ruleId, staffUid, `${todayIst}_${String(inst.id || dueDate)}_staff`),
                            channels: ["in_app"],
                            respectQuietHours: overdueCfg.respectQuietHours,
                            link: { tab: "installments", recordId: stDoc.id, label: "View Installments" },
                            actorUid: "system",
                            targetIsDeleted: false
                        });
                    }
                }
            }
            else if (diff !== null && diff >= 0 && diff <= 3 && upcomingCfg.enabled) {
                const studentChannels = upcomingCfg.channels.filter((ch) => ch !== "in_app");
                if (studentChannels.length > 0 && (studentEmail || studentPhone)) {
                    await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                        ruleId: upcomingCfg.ruleId,
                        templateId: upcomingCfg.templateId,
                        category: upcomingCfg.category,
                        priority: upcomingCfg.priority,
                        recipientEmail: studentEmail || undefined,
                        recipientPhone: studentPhone || undefined,
                        recipientLabel: studentName,
                        recipientRole: "STUDENT",
                        title: (0, notificationEngine_1.renderServerTemplate)(upcomingCfg.inAppTitle, vars),
                        message: (0, notificationEngine_1.renderServerTemplate)(upcomingCfg.inAppBody, vars),
                        emailSubject: (0, notificationEngine_1.renderServerTemplate)(upcomingCfg.emailSubject, vars),
                        emailBody: (0, notificationEngine_1.renderServerTemplate)(upcomingCfg.emailBody, vars),
                        smsBody: (0, notificationEngine_1.renderServerTemplate)(upcomingCfg.smsBody, vars),
                        dltTemplateId: upcomingCfg.dltTemplateId,
                        dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(upcomingCfg.ruleId, studentKey, `${todayIst}_${String(inst.id || dueDate)}`),
                        channels: studentChannels,
                        respectQuietHours: upcomingCfg.respectQuietHours,
                        actorUid: "system",
                        targetIsDeleted: false
                    });
                }
            }
        }
    }
});
/**
 * Step 3 Scheduled Job (1st of month 10:00 IST): Low Attendance Monthly Alert (`rule-attendance-low`).
 */
exports.scheduledMonthlyLowAttendance = (0, scheduler_1.onSchedule)({ schedule: "0 10 1 * *", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    const todayIst = getServerIstDateString();
    const [yrStr, moStr] = todayIst.split("-");
    const yr = Number(yrStr);
    const mo = Number(moStr);
    const prevDate = new Date(Date.UTC(yr, mo - 2, 1));
    const targetMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const [settingsSnap, cfg, summariesSnap] = await Promise.all([
        db.doc("settings/default").get(),
        (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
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
    if (!cfg.enabled)
        return;
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const green = Math.min(100, Math.max(1, Number(settings.attendanceGreenThreshold ?? 85)));
    const amber = Math.min(green, Math.max(0, Number(settings.attendanceAmberThreshold ?? 75)));
    for (const sDoc of summariesSnap.docs) {
        const summary = sDoc.data() || {};
        if (summary.isDeleted === true || Number(summary.attendancePercentage ?? 100) >= amber) {
            continue;
        }
        const studentId = String(summary.studentId || "");
        if (!studentId)
            continue;
        const stSnap = await db.doc(`students/${studentId}`).get();
        if (!stSnap.exists)
            continue;
        const st = stSnap.data() || {};
        if (st.isDeleted === true || st.status !== "Active")
            continue;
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
            await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                ruleId: cfg.ruleId,
                templateId: cfg.templateId,
                category: cfg.category,
                priority: cfg.priority,
                recipientEmail: studentEmail || undefined,
                recipientPhone: studentPhone || undefined,
                recipientLabel: studentName,
                recipientRole: "STUDENT",
                title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
                message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
                emailSubject: (0, notificationEngine_1.renderServerTemplate)(cfg.emailSubject, vars),
                emailBody: (0, notificationEngine_1.renderServerTemplate)(cfg.emailBody, vars),
                smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, vars),
                dltTemplateId: cfg.dltTemplateId,
                monthLabel: targetMonth,
                dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, studentKey, `${targetMonth}_${studentId}`),
                channels: studentChannels,
                respectQuietHours: cfg.respectQuietHours,
                actorUid: "system",
                targetIsDeleted: false
            });
        }
        if (cfg.channels.includes("in_app")) {
            const staffUid = String(summary.updatedByUid || "admin");
            await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
                ruleId: cfg.ruleId,
                templateId: cfg.templateId,
                category: cfg.category,
                priority: cfg.priority,
                recipientId: staffUid,
                recipientLabel: `${studentName} (${summary.attendancePercentage}%)`,
                recipientRole: "ADMIN",
                title: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppTitle, vars),
                message: (0, notificationEngine_1.renderServerTemplate)(cfg.inAppBody, vars),
                dltTemplateId: cfg.dltTemplateId,
                monthLabel: targetMonth,
                dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, staffUid, `${targetMonth}_${studentId}_admin`),
                channels: ["in_app"],
                respectQuietHours: cfg.respectQuietHours,
                link: { tab: "students", recordId: studentId, label: "Student Attendance" },
                actorUid: "system",
                targetIsDeleted: false
            });
        }
    }
});
function parseServerTsMs(raw) {
    if (!raw)
        return null;
    if (typeof raw?.toDate === "function") {
        const d = raw.toDate();
        return Number.isNaN(d.getTime()) ? null : d.getTime();
    }
    if (typeof raw === "object" && typeof raw.seconds === "number") {
        return raw.seconds * 1000;
    }
    const ms = new Date(String(raw)).getTime();
    return Number.isNaN(ms) ? null : ms;
}
async function fetchServerRecycleBinSnapshot(db, withinDays, nowMs) {
    const cols = ["students", "teachers", "courses", "batches", "facultyProfiles", "recycleBinDocuments"];
    const windowEndMs = nowMs + Math.max(1, withinDays) * 86400000;
    let totalSoftDeleted = 0;
    let expiringSoon = 0;
    await Promise.all(cols.map(async (colName) => {
        try {
            const snap = await db
                .collection(colName)
                .where("isDeleted", "==", true)
                .limit(200)
                .get();
            for (const docSnap of snap.docs) {
                totalSoftDeleted++;
                const expMs = parseServerTsMs(docSnap.data()?.expiresAt);
                if (expMs !== null && expMs <= windowEndMs) {
                    expiringSoon++;
                }
            }
        }
        catch {
            // continue gracefully if a collection has no index yet
        }
    }));
    return { totalSoftDeleted, expiringSoon };
}
/**
 * Step 4 Scheduled Job (daily 20:00 IST): Admin Daily Operations Digest (`rule-admin-daily-digest`).
 */
exports.scheduledAdminDailyDigest = (0, scheduler_1.onSchedule)({ schedule: "0 20 * * *", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    const now = new Date();
    const todayIst = getServerIstDateString(now);
    const monthKey = todayIst.slice(0, 7);
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
        ruleId: "rule-admin-daily-digest",
        templateId: "tpl-daily-digest",
        category: "System",
        priority: "low",
        channels: ["in_app", "email"],
        respectQuietHours: true,
        inAppTitle: "Daily Operations Summary",
        inAppBody: "Daily digest ready for {month}: collections, overdue alerts, and pending approvals.",
        emailSubject: "BugSpotter Daily Operations Digest",
        emailBody: "Hello {name}, your daily BugSpotter ERP summary is ready in the Notifications center.",
        smsBody: "BugSpotter ERP: Daily summary ready.",
        dltTemplateId: "DLT-BS-DAILY-DIGEST"
    });
    if (!cfg.enabled)
        return;
    const [settingsSnap, paymentsSnap, studentsSnap, teachersSnap, attendanceSnap, adminUsersSnap, binStats] = await Promise.all([
        db.doc("settings/default").get(),
        db.collection("payments").limit(500).get(),
        db.collection("students").where("status", "==", "Active").limit(500).get(),
        db.collection("teachers").where("approvalStatus", "==", "Pending").limit(200).get(),
        db.collection("studentAttendanceSummary").where("month", "==", monthKey).limit(500).get(),
        db.collection("users").where("role", "in", ["ADMIN", "SUPER_ADMIN"]).limit(50).get(),
        fetchServerRecycleBinSnapshot(db, 7, now.getTime())
    ]);
    let todayCollectionsCount = 0;
    let todayCollectionsPaise = 0;
    for (const pDoc of paymentsSnap.docs) {
        const p = pDoc.data() || {};
        if (p.isDeleted === true)
            continue;
        if (String(p.paymentDate || "").startsWith(todayIst)) {
            todayCollectionsCount++;
            todayCollectionsPaise += Math.max(0, Math.round(Number(p.amountPaid || 0)));
        }
    }
    let overdueCount = 0;
    let overduePaise = 0;
    let upcomingCount = 0;
    const activeStudentIds = new Set();
    for (const stDoc of studentsSnap.docs) {
        const st = stDoc.data() || {};
        if (st.isDeleted === true)
            continue;
        activeStudentIds.add(stDoc.id);
        const installments = Array.isArray(st.installments) ? st.installments : [];
        for (const inst of installments) {
            if (!inst || inst.status === "Paid")
                continue;
            const duePaise = Math.max(0, Math.round(Number(inst.amount || 0)) - Math.round(Number(inst.amountPaidSoFar || 0)));
            if (duePaise <= 0)
                continue;
            const diff = diffServerIsoDays(todayIst, String(inst.dueDate || ""));
            if (inst.status === "Overdue" || (diff !== null && diff < 0)) {
                overdueCount++;
                overduePaise += duePaise;
            }
            else if (diff !== null && diff >= 0 && diff <= 3) {
                upcomingCount++;
            }
        }
    }
    const pendingTrainerApprovalsCount = teachersSnap.docs.filter((d) => d.data()?.isDeleted !== true).length;
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const green = Math.min(100, Math.max(1, Number(settings.attendanceGreenThreshold ?? 85)));
    const amber = Math.min(green, Math.max(0, Number(settings.attendanceAmberThreshold ?? 75)));
    const lowAttendanceFlagsCount = attendanceSnap.docs.filter((d) => {
        const s = d.data() || {};
        return (s.isDeleted !== true &&
            activeStudentIds.has(String(s.studentId || "")) &&
            Number(s.attendancePercentage ?? 100) < amber);
    }).length;
    const summaryParts = [
        `Collections today: ${todayCollectionsCount} (${formatServerInrFromPaise(todayCollectionsPaise)})`,
        `Overdue fees: ${overdueCount} (${formatServerInrFromPaise(overduePaise)})`,
        `Upcoming T-3 dues: ${upcomingCount}`,
        `Pending trainer approvals: ${pendingTrainerApprovalsCount}`,
        `Low attendance (${monthKey}): ${lowAttendanceFlagsCount}`
    ];
    if (binStats.expiringSoon > 0) {
        summaryParts.push(`Recycle Bin expiring in 7d: ${binStats.expiringSoon}`);
    }
    const summaryLine = summaryParts.join(" · ");
    let dispatched = 0;
    for (const userDoc of adminUsersSnap.docs) {
        const u = userDoc.data() || {};
        if (u.isDeleted === true || u.status !== "active")
            continue;
        const role = String(u.role || "ADMIN");
        if (role !== "ADMIN" && role !== "SUPER_ADMIN")
            continue;
        const name = String(u.name || u.email || "Administrator");
        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientId: userDoc.id,
            recipientEmail: String(u.email || "") || undefined,
            recipientPhone: String(u.mobile || "") || undefined,
            recipientLabel: name,
            recipientRole: role,
            title: `Daily Operations Digest (${todayIst})`,
            message: summaryLine,
            emailSubject: `BugSpotter Daily Operations Digest (${todayIst})`,
            emailBody: `Hello ${name}, here is the BugSpotter ERP daily operations summary for ${todayIst}: ${summaryLine}`,
            smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, { name, month: todayIst }),
            dltTemplateId: cfg.dltTemplateId,
            monthLabel: todayIst,
            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, userDoc.id, todayIst),
            channels: cfg.channels,
            respectQuietHours: cfg.respectQuietHours,
            link: {
                tab: pendingTrainerApprovalsCount > 0 ? "courses" : "notifications",
                label: pendingTrainerApprovalsCount > 0 ? "Review Faculty & Dues" : "Notifications Center"
            },
            actorUid: "system",
            targetIsDeleted: false
        });
        dispatched++;
    }
    if (dispatched > 0) {
        const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        await db.doc(`auditLogs/${logId}`).set({
            id: logId,
            userId: "system",
            action: "Create",
            timestamp: firestore_1.FieldValue.serverTimestamp(),
            category: "Notifications",
            description: `Scheduled Admin Daily Operations Digest (${todayIst}) dispatched to ${dispatched} admin account(s).`,
            userRole: "SYSTEM"
        });
    }
});
/**
 * Step 4 Scheduled Job (1st of month 08:30 IST): Super Admin Monthly Finance & SMS Cost Digest.
 * Strictly isolated to SUPER_ADMIN accounts only.
 */
exports.scheduledSuperAdminMonthlyDigest = (0, scheduler_1.onSchedule)({ schedule: "30 8 1 * *", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    const todayIst = getServerIstDateString();
    const [yrStr, moStr] = todayIst.split("-");
    const prevDate = new Date(Date.UTC(Number(yrStr), Number(moStr) - 2, 1));
    const targetMonth = `${prevDate.getUTCFullYear()}-${String(prevDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
        ruleId: "rule-superadmin-monthly-digest",
        templateId: "tpl-monthly-digest",
        category: "System",
        priority: "normal",
        channels: ["in_app", "email"],
        respectQuietHours: true,
        inAppTitle: "Monthly Financial Digest: {month}",
        inAppBody: "Monthly revenue, expenses, payroll, and SMS cost summary for {month} is ready.",
        emailSubject: "BugSpotter Monthly Digest ({month})",
        emailBody: "Hello {name}, the monthly financial & operations digest for {month} is available.",
        smsBody: "BugSpotter ERP: Monthly digest for {month} is ready.",
        dltTemplateId: "DLT-BS-MONTHLY-DIGEST"
    });
    if (!cfg.enabled)
        return;
    const [settingsSnap, paymentsSnap, expensesSnap, payrollSnap, superAdminsSnap] = await Promise.all([
        db.doc("settings/default").get(),
        db.collection("payments").limit(500).get(),
        db.collection("expenses").limit(500).get(),
        db.collection("trainerPayroll").where("month", "==", targetMonth).limit(300).get(),
        db.collection("users").where("role", "==", "SUPER_ADMIN").limit(25).get()
    ]);
    let revenuePaise = 0;
    let revenueCount = 0;
    for (const pDoc of paymentsSnap.docs) {
        const p = pDoc.data() || {};
        if (p.isDeleted === true)
            continue;
        if (String(p.paymentDate || "").startsWith(targetMonth)) {
            revenueCount++;
            revenuePaise += Math.max(0, Math.round(Number(p.amountPaid || 0)));
        }
    }
    let operatingExpensesPaise = 0;
    let linkedPayrollExpensesPaise = 0;
    for (const eDoc of expensesSnap.docs) {
        const e = eDoc.data() || {};
        if (e.isDeleted === true)
            continue;
        if (String(e.date || "").startsWith(targetMonth)) {
            const amt = Math.max(0, Math.round(Number(e.amount || 0)));
            if (e.linkedPayrollId)
                linkedPayrollExpensesPaise += amt;
            else
                operatingExpensesPaise += amt;
        }
    }
    let payrollPaidPaise = 0;
    let payrollPaidCount = 0;
    let payrollPendingPaise = 0;
    let payrollPendingCount = 0;
    for (const payDoc of payrollSnap.docs) {
        const pay = payDoc.data() || {};
        if (pay.isDeleted === true)
            continue;
        const net = Math.max(0, Math.round(Number(pay.netPayable || 0)));
        if (pay.status === "Paid") {
            payrollPaidCount++;
            payrollPaidPaise += net;
        }
        else {
            payrollPendingCount++;
            payrollPendingPaise += net;
        }
    }
    const totalOutflowPaise = operatingExpensesPaise + Math.max(linkedPayrollExpensesPaise, payrollPaidPaise);
    const netSurplusPaise = revenuePaise - totalOutflowPaise;
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const monthlySmsUsed = settings.monthlySmsMonth === targetMonth
        ? Math.max(0, Math.round(Number(settings.monthlySmsCount ?? 0)))
        : 0;
    const dailySmsCap = Math.max(0, Math.round(Number(settings.dailySmsCap ?? 250)));
    const estimatedSmsCostPaise = monthlySmsUsed * 25;
    const surplusLabel = netSurplusPaise >= 0
        ? `Net surplus: ${formatServerInrFromPaise(netSurplusPaise)}`
        : `Net deficit: -${formatServerInrFromPaise(Math.abs(netSurplusPaise))}`;
    const summaryLine = [
        `Revenue: ${formatServerInrFromPaise(revenuePaise)} (${revenueCount} receipts)`,
        `Operating expenses: ${formatServerInrFromPaise(operatingExpensesPaise)}`,
        `Payroll paid: ${formatServerInrFromPaise(payrollPaidPaise)} (${payrollPaidCount}) / pending: ${formatServerInrFromPaise(payrollPendingPaise)} (${payrollPendingCount})`,
        surplusLabel,
        `SMS sent: ${monthlySmsUsed} (est. ${formatServerInrFromPaise(estimatedSmsCostPaise)}, cap ${dailySmsCap}/day)`
    ].join(" · ");
    let dispatched = 0;
    for (const saDoc of superAdminsSnap.docs) {
        const sa = saDoc.data() || {};
        if (sa.isDeleted === true || sa.status !== "active" || sa.role !== "SUPER_ADMIN")
            continue;
        const name = String(sa.name || sa.email || "Super Admin");
        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientId: saDoc.id,
            recipientEmail: String(sa.email || "") || undefined,
            recipientPhone: String(sa.mobile || "") || undefined,
            recipientLabel: name,
            recipientRole: "SUPER_ADMIN",
            title: `Monthly Finance & SMS Digest (${targetMonth})`,
            message: summaryLine,
            emailSubject: `BugSpotter Monthly Finance Digest (${targetMonth})`,
            emailBody: `Hello ${name}, monthly executive finance & SMS digest for ${targetMonth}: ${summaryLine}`,
            smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, { name, month: targetMonth }),
            dltTemplateId: cfg.dltTemplateId,
            monthLabel: targetMonth,
            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, saDoc.id, targetMonth),
            channels: cfg.channels,
            respectQuietHours: cfg.respectQuietHours,
            link: { tab: "reports", label: "Financial Reports" },
            actorUid: "system",
            targetIsDeleted: false
        });
        dispatched++;
    }
    if (dispatched > 0) {
        const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        await db.doc(`auditLogs/${logId}`).set({
            id: logId,
            userId: "system",
            action: "Create",
            timestamp: firestore_1.FieldValue.serverTimestamp(),
            category: "Notifications",
            description: `Scheduled Super Admin Monthly Finance Digest (${targetMonth}) dispatched to ${dispatched} Super Admin(s).`,
            userRole: "SYSTEM"
        });
    }
});
/**
 * Step 4 Scheduled Job (Jan 1 09:00 IST): Super Admin Annual Governance, Finance & Archive Retention Digest.
 * Strictly isolated to SUPER_ADMIN accounts only.
 */
exports.scheduledSuperAdminAnnualDigest = (0, scheduler_1.onSchedule)({ schedule: "0 9 1 1 *", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    const now = new Date();
    const todayIst = getServerIstDateString(now);
    const targetYear = String(Math.max(2000, Number(todayIst.slice(0, 4)) - 1));
    const cfg = await (0, notificationEngine_1.resolveServerRuleAndTemplate)(db, {
        ruleId: "rule-superadmin-yearly-digest",
        templateId: "tpl-yearly-digest",
        category: "System",
        priority: "low",
        channels: ["in_app", "email"],
        respectQuietHours: true,
        inAppTitle: "Annual Audit & Retention Summary",
        inAppBody: "Annual workspace summary and retention audit notice.",
        emailSubject: "BugSpotter Annual Summary",
        emailBody: "Hello {name}, your annual BugSpotter ERP governance report is ready.",
        smsBody: "BugSpotter ERP: Annual governance summary ready.",
        dltTemplateId: "DLT-BS-YEARLY-DIGEST"
    });
    if (!cfg.enabled)
        return;
    const [settingsSnap, paymentsSnap, expensesSnap, payrollSnap, studentsSnap, auditSnap, superAdminsSnap, binStats] = await Promise.all([
        db.doc("settings/default").get(),
        db.collection("payments").limit(500).get(),
        db.collection("expenses").limit(500).get(),
        db.collection("trainerPayroll").limit(500).get(),
        db.collection("students").limit(500).get(),
        db.collection("auditLogs").limit(500).get(),
        db.collection("users").where("role", "==", "SUPER_ADMIN").limit(25).get(),
        fetchServerRecycleBinSnapshot(db, 30, now.getTime())
    ]);
    let revenuePaise = 0;
    for (const pDoc of paymentsSnap.docs) {
        const p = pDoc.data() || {};
        if (p.isDeleted === true)
            continue;
        if (String(p.paymentDate || "").startsWith(targetYear)) {
            revenuePaise += Math.max(0, Math.round(Number(p.amountPaid || 0)));
        }
    }
    let operatingExpensesPaise = 0;
    let linkedPayrollExpensesPaise = 0;
    for (const eDoc of expensesSnap.docs) {
        const e = eDoc.data() || {};
        if (e.isDeleted === true)
            continue;
        if (String(e.date || "").startsWith(targetYear)) {
            const amt = Math.max(0, Math.round(Number(e.amount || 0)));
            if (e.linkedPayrollId)
                linkedPayrollExpensesPaise += amt;
            else
                operatingExpensesPaise += amt;
        }
    }
    let payrollPaidPaise = 0;
    for (const payDoc of payrollSnap.docs) {
        const pay = payDoc.data() || {};
        if (pay.isDeleted === true)
            continue;
        if (String(pay.month || "").startsWith(targetYear) && pay.status === "Paid") {
            payrollPaidPaise += Math.max(0, Math.round(Number(pay.netPayable || 0)));
        }
    }
    const totalOutflowPaise = operatingExpensesPaise + Math.max(linkedPayrollExpensesPaise, payrollPaidPaise);
    const netSurplusPaise = revenuePaise - totalOutflowPaise;
    let activeStudentsCount = 0;
    let completedStudentsCount = 0;
    let otherStudentsCount = 0;
    for (const stDoc of studentsSnap.docs) {
        const st = stDoc.data() || {};
        if (st.isDeleted === true)
            continue;
        if (st.status === "Active")
            activeStudentsCount++;
        else if (st.status === "Completed")
            completedStudentsCount++;
        else
            otherStudentsCount++;
    }
    const settings = settingsSnap.exists ? settingsSnap.data() || {} : {};
    const retentionDays = Math.min(3650, Math.max(1, Math.round(Number(settings.recycleBinRetentionDays ?? 90))));
    const surplusText = netSurplusPaise >= 0
        ? `Net surplus: ${formatServerInrFromPaise(netSurplusPaise)}`
        : `Net deficit: -${formatServerInrFromPaise(Math.abs(netSurplusPaise))}`;
    const summaryLine = [
        `${targetYear} Revenue: ${formatServerInrFromPaise(revenuePaise)}`,
        `Outflow: ${formatServerInrFromPaise(totalOutflowPaise)} (${surplusText})`,
        `Students — Active: ${activeStudentsCount}, Completed: ${completedStudentsCount}, Other: ${otherStudentsCount}`,
        `Recycle Bin: ${binStats.totalSoftDeleted} item(s) (${binStats.expiringSoon} expiring in 30d, ${retentionDays}d retention)`,
        `Audit log events: ${auditSnap.size}`
    ].join(" · ");
    let dispatched = 0;
    for (const saDoc of superAdminsSnap.docs) {
        const sa = saDoc.data() || {};
        if (sa.isDeleted === true || sa.status !== "active" || sa.role !== "SUPER_ADMIN")
            continue;
        const name = String(sa.name || sa.email || "Super Admin");
        await (0, notificationEngine_1.dispatchNotificationPipeline)(db, {
            ruleId: cfg.ruleId,
            templateId: cfg.templateId,
            category: cfg.category,
            priority: cfg.priority,
            recipientId: saDoc.id,
            recipientEmail: String(sa.email || "") || undefined,
            recipientPhone: String(sa.mobile || "") || undefined,
            recipientLabel: name,
            recipientRole: "SUPER_ADMIN",
            title: `Annual Governance & Retention Digest (${targetYear})`,
            message: summaryLine,
            emailSubject: `BugSpotter Annual Governance Summary (${targetYear})`,
            emailBody: `Hello ${name}, annual executive governance & Recycle Bin retention digest for ${targetYear}: ${summaryLine}`,
            smsBody: (0, notificationEngine_1.renderServerTemplate)(cfg.smsBody, { name }),
            dltTemplateId: cfg.dltTemplateId,
            monthLabel: targetYear,
            dedupeKey: (0, notificationEngine_1.buildServerDedupeKey)(cfg.ruleId, saDoc.id, targetYear),
            channels: cfg.channels,
            respectQuietHours: cfg.respectQuietHours,
            link: { tab: "settings", label: "Audit & Retention Settings" },
            actorUid: "system",
            targetIsDeleted: false
        });
        dispatched++;
    }
    if (dispatched > 0) {
        const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        await db.doc(`auditLogs/${logId}`).set({
            id: logId,
            userId: "system",
            action: "Create",
            timestamp: firestore_1.FieldValue.serverTimestamp(),
            category: "Notifications",
            description: `Scheduled Super Admin Annual Governance Digest (${targetYear}) dispatched to ${dispatched} Super Admin(s).`,
            userRole: "SYSTEM"
        });
    }
});
const SERVER_PURGEABLE_COLLECTIONS = [
    "students",
    "studentRoster",
    "courses",
    "courseSyllabi",
    "batches",
    "facultyProfiles",
    "trainerBatchAssignments",
    "teachers",
    "teacherInvites",
    "batchAssignments",
    "studentAttendanceSummary",
    "recycleBinDocuments",
    "notifications",
    "users"
];
const SERVER_BACKUP_COLLECTIONS = [
    "settings",
    "settingsPublic",
    "rolePermissions",
    "meta",
    "users",
    "courses",
    "courseSyllabi",
    "batches",
    "facultyProfiles",
    "teachers",
    "teacherInvites",
    "students",
    "studentRoster",
    "studentAttendanceSummary",
    "batchAssignments",
    "trainerBatchAssignments",
    "attendance",
    "syllabusProgress",
    "assessments",
    "marks",
    "payments",
    "trainerPayroll",
    "expenses",
    "notifications",
    "notificationRules",
    "notificationTemplates",
    "notificationPreferences",
    "notificationLogs",
    "recycleBinDocuments",
    "exportHistory",
    "auditLogs"
];
function serializeServerBackupVal(val) {
    if (val === null || val === undefined)
        return val;
    if (val instanceof Date) {
        return { __bsTimestampIso: val.toISOString() };
    }
    if (typeof val === "object" && val !== null && "toDate" in val && typeof val.toDate === "function") {
        return { __bsTimestampIso: val.toDate().toISOString() };
    }
    if (Array.isArray(val)) {
        return val.map(serializeServerBackupVal);
    }
    if (typeof val === "object") {
        const out = {};
        for (const [k, v] of Object.entries(val)) {
            if (v !== undefined)
                out[k] = serializeServerBackupVal(v);
        }
        return out;
    }
    return val;
}
function sortKeysDeepServer(obj) {
    if (obj === null || typeof obj !== "object")
        return obj;
    if (Array.isArray(obj))
        return obj.map(sortKeysDeepServer);
    const out = {};
    for (const k of Object.keys(obj).sort()) {
        out[k] = sortKeysDeepServer(obj[k]);
    }
    return out;
}
function computeServerBackupChecksum(collections) {
    const ordered = {};
    for (const name of Object.keys(collections).sort()) {
        ordered[name] = [...(collections[name] || [])]
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((item) => ({ id: item.id, data: sortKeysDeepServer(item.data) }));
    }
    const canonical = JSON.stringify(ordered);
    let h1 = 0x811c9dc5;
    let h2 = 0x84222325;
    for (let i = 0; i < canonical.length; i++) {
        const code = canonical.charCodeAt(i);
        h1 ^= code;
        h1 = Math.imul(h1, 0x01000193);
        h2 ^= (code + (i & 0xff)) & 0xffff;
        h2 = Math.imul(h2, 0x01000193);
    }
    const p1 = (h1 >>> 0).toString(16).padStart(8, "0");
    const p2 = (h2 >>> 0).toString(16).padStart(8, "0");
    return `fnv-${p1}${p2}-${canonical.length.toString(16)}`;
}
/**
 * Scheduled Daily Recycle Bin Purge (01:00 IST):
 * Permanently removes expired soft-deleted records (`expiresAt <= now`) across non-financial collections.
 * Never deletes payments, trainerPayroll, or expenses.
 */
exports.scheduledRecycleBinPurge = (0, scheduler_1.onSchedule)({ schedule: "0 1 * * *", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    const nowTs = firestore_1.Timestamp.now();
    let purgedCount = 0;
    const refsToDelete = [];
    for (const colName of SERVER_PURGEABLE_COLLECTIONS) {
        const snap = await db
            .collection(colName)
            .where("isDeleted", "==", true)
            .where("expiresAt", "<=", nowTs)
            .limit(300)
            .get();
        for (const d of snap.docs) {
            const data = d.data() || {};
            if (colName === "users" && data.role === "SUPER_ADMIN")
                continue;
            refsToDelete.push(d.ref);
        }
    }
    const MAX_OPS = 420;
    for (let i = 0; i < refsToDelete.length; i += MAX_OPS) {
        const wb = db.batch();
        const slice = refsToDelete.slice(i, i + MAX_OPS);
        for (const ref of slice) {
            wb.delete(ref);
        }
        await wb.commit();
        purgedCount += slice.length;
    }
    if (purgedCount > 0) {
        const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
        await db.doc(`auditLogs/${logId}`).set({
            id: logId,
            userId: "system",
            action: "Purge",
            timestamp: firestore_1.FieldValue.serverTimestamp(),
            category: "RecycleBin",
            description: `Scheduled Recycle Bin purge permanently deleted ${purgedCount} expired record(s).`,
            userRole: "SYSTEM"
        });
    }
});
/**
 * Scheduled Daily Full Backup (02:00 IST):
 * Captures chunked JSON snapshots across all workspace collections and retains the latest 30 scheduled backups.
 */
exports.scheduledDailyBackup = (0, scheduler_1.onSchedule)({ schedule: "0 2 * * *", timeZone: "Asia/Kolkata", region: REGION }, async () => {
    const db = getDb();
    const backupId = `bkp-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const collectionsData = {};
    const collectionCounts = {};
    let totalRecords = 0;
    for (const colName of SERVER_BACKUP_COLLECTIONS) {
        const snap = await db.collection(colName).get();
        const docsList = snap.docs.map((d) => ({
            id: d.id,
            data: serializeServerBackupVal(d.data())
        }));
        collectionsData[colName] = docsList;
        collectionCounts[colName] = docsList.length;
        totalRecords += docsList.length;
    }
    const checksum = computeServerBackupChecksum(collectionsData);
    const snapshot = {
        version: 1,
        exportedAt: new Date().toISOString(),
        trigger: "scheduled",
        createdByUid: "system",
        createdByName: "Scheduled Daily Backup",
        notes: "Automated 02:00 IST snapshot",
        checksum,
        collections: collectionsData
    };
    const jsonText = JSON.stringify(snapshot);
    const maxChunkChars = 320_000;
    const rawChunks = [];
    for (let offset = 0; offset < jsonText.length; offset += maxChunkChars) {
        rawChunks.push(jsonText.slice(offset, offset + maxChunkChars));
    }
    if (rawChunks.length === 0)
        rawChunks.push("{}");
    const wbManifest = db.batch();
    wbManifest.set(db.doc(`backups/${backupId}`), {
        id: backupId,
        trigger: "scheduled",
        createdByUid: "system",
        createdByName: "Scheduled Daily Backup",
        createdAt: firestore_1.FieldValue.serverTimestamp(),
        totalRecords,
        totalBytes: jsonText.length,
        chunkCount: rawChunks.length,
        checksum,
        collectionCounts,
        notes: "Automated 02:00 IST snapshot",
        version: 1
    });
    const ops = [];
    rawChunks.forEach((payload, index) => {
        const chunkId = `chunk-${String(index).padStart(4, "0")}`;
        ops.push({
            ref: db.doc(`backups/${backupId}/chunks/${chunkId}`),
            data: {
                id: chunkId,
                backupId,
                index,
                totalChunks: rawChunks.length,
                payload,
                byteLength: payload.length,
                createdAt: firestore_1.FieldValue.serverTimestamp()
            }
        });
    });
    await wbManifest.commit();
    const MAX_OPS = 380;
    for (let i = 0; i < ops.length; i += MAX_OPS) {
        const wb = db.batch();
        for (const item of ops.slice(i, i + MAX_OPS)) {
            wb.set(item.ref, item.data);
        }
        await wb.commit();
    }
    // Retain only the newest 30 scheduled backups
    const oldScheduledSnap = await db
        .collection("backups")
        .where("trigger", "==", "scheduled")
        .orderBy("createdAt", "desc")
        .get();
    if (oldScheduledSnap.docs.length > 30) {
        const toPrune = oldScheduledSnap.docs.slice(30);
        for (const oldDoc of toPrune) {
            const chunksSnap = await oldDoc.ref.collection("chunks").get();
            const delRefs = [...chunksSnap.docs.map((c) => c.ref), oldDoc.ref];
            for (let i = 0; i < delRefs.length; i += 420) {
                const wb = db.batch();
                delRefs.slice(i, i + 420).forEach((r) => wb.delete(r));
                await wb.commit();
            }
        }
    }
    const logId = `log-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    await db.doc(`auditLogs/${logId}`).set({
        id: logId,
        userId: "system",
        action: "Export",
        timestamp: firestore_1.FieldValue.serverTimestamp(),
        category: "Settings",
        description: `Scheduled daily backup ${backupId} captured ${totalRecords} records (${Math.round(jsonText.length / 1024)} KB).`,
        userRole: "SYSTEM"
    });
});
//# sourceMappingURL=index.js.map