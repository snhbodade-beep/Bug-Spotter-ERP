import {
  collection,
  doc,
  getDoc,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from "firebase/firestore";
import {
  auth,
  db,
  functions,
  handleFirestoreError,
  httpsCallable,
  OperationType,
  registerWithEmail,
  sanitizeStr,
  uploadTeacherAsset
} from "../firebase";
import {
  Batch,
  BatchAssignment,
  Course,
  TeacherInvite,
  TeacherProfile,
  User,
  UserRole
} from "../types";
import { appendAuditLogDoc } from "./erpFirestore";
import {
  type StaffNotificationContext,
  notifyAdminsNewTeacherApplication,
  notifyTeacherAccountDecision,
  notifyTeacherBatchAssignmentChange
} from "./staffNotifications";
import { buildSoftDeleteFields, fetchActiveDocs } from "../utils/softDelete";

function cleanOptionalFields<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== "") {
      out[k] = v;
    }
  }
  return out as T;
}

function makeInviteToken(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789abcdefghijkmnpqrstuvwxyz";
  let out = "";
  const arr = new Uint8Array(20);
  crypto.getRandomValues(arr);
  for (let i = 0; i < arr.length; i++) {
    out += chars[arr[i] % chars.length];
  }
  return out;
}

let trainerSignupInProgress = false;
export function isTrainerSignupActive(): boolean {
  return trainerSignupInProgress;
}

export interface SubmitTeacherApplicationInput {
  name: string;
  email: string;
  password: string;
  phone: string;
  qualification: string;
  skills: string[];
  experienceYears: number;
  experienceSummary?: string;
  photoFile?: File | null;
  resumeFile?: File | null;
  inviteId?: string;
  inviteToken?: string;
}

/**
 * Registers a new Trainer account:
 * 1. Creates Firebase Auth user
 * 2. Uploads optional photo & resume to Firebase Storage (teachers/{uid}/photo|resume/...)
 * 3. Creates /users/{uid} with role='TEACHER', status='pending'
 * 4. Creates /teachers/{uid} with approvalStatus='Pending', active=false, assignedBatchIds=[]
 * 5. Marks matching invite Accepted if provided
 * 6. Writes Auth/register auditLog
 */
export async function submitTeacherApplication(
  input: SubmitTeacherApplicationInput
): Promise<{ uid: string; warnings: string[] }> {
  trainerSignupInProgress = true;
  const warnings: string[] = [];

  try {
    const cleanName = sanitizeStr(input.name, 120);
    const cleanEmail = sanitizeStr(input.email, 160).toLowerCase();
    const cleanPhone = sanitizeStr(input.phone, 40);
    const cleanQualification = sanitizeStr(input.qualification, 160);
    const cleanSkills = (input.skills || [])
      .map((s) => sanitizeStr(s, 60))
      .filter(Boolean)
      .slice(0, 30);
    const cleanExpYears = Math.min(70, Math.max(0, Number(input.experienceYears || 0)));
    const cleanExpSummary = input.experienceSummary
      ? sanitizeStr(input.experienceSummary, 600)
      : undefined;

    if (!cleanName || !cleanEmail || !cleanPhone || !cleanQualification) {
      throw new Error("Name, email, phone, and qualification are required.");
    }
    if (!input.password || input.password.length < 6) {
      throw new Error("Password must be at least 6 characters.");
    }

    const cred = await registerWithEmail(cleanName, cleanEmail, input.password);
    const uid = cred.user.uid;

    let photoUrl = "";
    let resumeUrl = "";
    let resumeFileName = "";

    if (input.photoFile) {
      const res = await uploadTeacherAsset(uid, "photo", input.photoFile);
      photoUrl = res.url;
      if (!res.storageUploaded) {
        warnings.push("Profile photo file name recorded (enable Firebase Storage to store image files).");
      }
    }

    if (input.resumeFile) {
      const res = await uploadTeacherAsset(uid, "resume", input.resumeFile);
      resumeUrl = res.url;
      resumeFileName = res.fileName;
      if (!res.storageUploaded) {
        warnings.push(`Resume '${res.fileName}' recorded (enable Firebase Storage to host PDF/DOC binary).`);
      }
    }

    const userDocData = cleanOptionalFields({
      uid,
      name: cleanName,
      email: cleanEmail,
      mobile: cleanPhone,
      requestedRole: "TEACHER" as const,
      status: "Pending" as const,
      teacherId: uid,
      inviteId: input.inviteId ? sanitizeStr(input.inviteId, 128) : undefined,
      authProvider: "password" as const,
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp()
    });
    // Explicitly preserve null role until Super Admin approves
    (userDocData as any).role = null;

    const teacherDocData = cleanOptionalFields({
      id: uid,
      uid,
      name: cleanName,
      email: cleanEmail,
      phone: cleanPhone,
      qualification: cleanQualification,
      skills: cleanSkills,
      experienceYears: cleanExpYears,
      experienceSummary: cleanExpSummary,
      photoUrl: photoUrl || undefined,
      resumeUrl: resumeUrl || undefined,
      resumeFileName: resumeFileName || undefined,
      approvalStatus: "Pending" as const,
      active: false,
      assignedBatchIds: [],
      inviteId: input.inviteId ? sanitizeStr(input.inviteId, 128) : undefined,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });

    const batch = writeBatch(db);
    batch.set(doc(db, "users", uid), userDocData);
    batch.set(doc(db, "teachers", uid), teacherDocData);

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `teachers/${uid}`);
    }

    // If registering via admin invite link, mark invite Accepted when email matches
    if (input.inviteId) {
      try {
        const invRef = doc(db, "teacherInvites", input.inviteId);
        const invSnap = await getDoc(invRef);
        if (invSnap.exists()) {
          const invData = invSnap.data() as TeacherInvite;
          if (
            invData.status === "Pending" &&
            invData.email.toLowerCase() === cleanEmail &&
            (!input.inviteToken || invData.inviteToken === input.inviteToken)
          ) {
            await updateDoc(invRef, {
              status: "Accepted",
              acceptedByUid: uid,
              acceptedAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
          }
        }
      } catch {
        // Non-fatal if invite validation fails or belongs to another email
      }
    }

    const pendingUserForLog: User = {
      id: uid,
      uid,
      name: cleanName,
      email: cleanEmail,
      mobile: cleanPhone,
      role: null,
      requestedRole: "TEACHER",
      status: "pending",
      teacherId: uid,
      authProvider: "password"
    };

    await appendAuditLogDoc(
      pendingUserForLog,
      "Auth",
      "register",
      `Submitted Join as Trainer application for ${cleanName} (${cleanEmail})${
        input.inviteId ? ` via invite ${input.inviteId}` : ""
      }. Status: Pending Super Admin approval.`
    );

    await notifyAdminsNewTeacherApplication(pendingUserForLog, cleanQualification);

    return { uid, warnings };
  } finally {
    trainerSignupInProgress = false;
  }
}

export async function createTeacherInviteDoc(
  actor: User,
  payload: { name: string; email: string }
): Promise<TeacherInvite> {
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ADMIN") {
    throw new Error("Only Admin or Super Admin can issue trainer invite links.");
  }
  const actorUid = actor.uid || actor.id;
  const id = `inv-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
  const inviteToken = makeInviteToken();
  const cleanName = sanitizeStr(payload.name, 120);
  const cleanEmail = sanitizeStr(payload.email, 160).toLowerCase();

  if (!cleanName || !cleanEmail || !cleanEmail.includes("@")) {
    throw new Error("Trainer name and a valid email address are required.");
  }

  const docData = {
    id,
    name: cleanName,
    email: cleanEmail,
    inviteToken,
    invitedByUid: actorUid,
    invitedByName: sanitizeStr(actor.name || actor.email, 120),
    status: "Pending" as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  try {
    await setDoc(doc(db, "teacherInvites", id), docData);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `teacherInvites/${id}`);
  }

  await appendAuditLogDoc(
    actor,
    "Teacher",
    "Create",
    `Created trainer onboarding invite (${id}) for ${cleanName} <${cleanEmail}>.`
  );

  return {
    ...docData,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

export async function revokeTeacherInviteDoc(
  actor: User,
  invite: TeacherInvite
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ADMIN") {
    throw new Error("Only Admin or Super Admin can revoke trainer invites.");
  }
  try {
    await updateDoc(doc(db, "teacherInvites", invite.id), {
      status: "Revoked",
      updatedAt: serverTimestamp()
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teacherInvites/${invite.id}`);
  }

  await appendAuditLogDoc(
    actor,
    "Teacher",
    "Update",
    `Revoked trainer invite (${invite.id}) for ${invite.email}.`
  );
}

/**
 * Approves a pending teacher application and assigns initial batches.
 * Attempts Cloud Function `approveTeacherApplication` first (for custom claims),
 * then falls back to atomic Firestore writes + auditLog if Cloud Functions are not deployed.
 */
export async function approveTeacherApplicationAction(
  actor: User,
  teacher: TeacherProfile,
  options: {
    batchIds: string[];
    batches: Batch[];
    subjectRole?: string;
    hoursPerWeek?: number;
    salaryType?: "Fixed Monthly" | "Per Lecture" | "Per Batch";
    baseSalary?: number;
    ratePerLecture?: number;
    notificationContext?: StaffNotificationContext;
  }
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Super Admin can approve trainer applications.");
  }

  const actorUid = actor.uid || actor.id;
  const cleanBatchIds = Array.from(new Set((options.batchIds || []).filter(Boolean))).slice(0, 30);

  // Try Cloud Function first for server-side Custom Claims minting
  try {
    const fn = httpsCallable(functions, "approveTeacherApplication");
    await fn({
      teacherUid: teacher.uid,
      decision: "approve",
      batchIds: cleanBatchIds,
      subjectRole: options.subjectRole || "Lead Instructor",
      hoursPerWeek: options.hoursPerWeek ?? 10
    });
    if (options.salaryType || options.baseSalary !== undefined || options.ratePerLecture !== undefined) {
      await updateDoc(doc(db, "teachers", teacher.uid), cleanOptionalFields({
        salaryType: options.salaryType,
        baseSalary: options.baseSalary,
        ratePerLecture: options.ratePerLecture,
        updatedAt: serverTimestamp()
      }));
    }
    return;
  } catch {
    // Cloud Function not deployed in preview environment — execute Firestore atomic batch + audit
  }

  const today = new Date().toISOString().split("T")[0];
  const facultyId = teacher.facultyProfileId || `fac-${teacher.uid.slice(0, 24)}`;
  const batch = writeBatch(db);

  // Create linked facultyProfile if absent
  const facRef = doc(db, "facultyProfiles", facultyId);
  const existingFac = await getDoc(facRef);
  if (!existingFac.exists()) {
    batch.set(
      facRef,
      cleanOptionalFields({
        id: facultyId,
        name: sanitizeStr(teacher.name, 120),
        email: sanitizeStr(teacher.email, 160),
        phone: sanitizeStr(teacher.phone || "N/A", 40),
        specialization: sanitizeStr(
          teacher.skills.length > 0 ? teacher.skills.join(", ") : teacher.qualification,
          160
        ),
        status: "Active" as const,
        salaryType: options.salaryType || "Fixed Monthly",
        baseSalary: Number(options.baseSalary || 0),
        ratePerLecture: Number(options.ratePerLecture || 0),
        joiningDate: today,
        bankAccountOrUpi: teacher.bankAccountOrUpi ? sanitizeStr(teacher.bankAccountOrUpi, 160) : undefined,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      })
    );
  }

  for (const bId of cleanBatchIds) {
    const targetBatch = options.batches.find((b) => b.id === bId);
    if (!targetBatch) continue;
    const asgId = `${teacher.uid}_${bId}`;
    batch.set(
      doc(db, "batchAssignments", asgId),
      cleanOptionalFields({
        id: asgId,
        teacherId: teacher.uid,
        teacherName: sanitizeStr(teacher.name, 120),
        batchId: targetBatch.id,
        batchName: sanitizeStr(targetBatch.name, 160),
        courseId: targetBatch.courseId,
        subjectRole: sanitizeStr(options.subjectRole || "Lead Instructor", 120),
        hoursPerWeek: Math.min(168, Math.max(0, Number(options.hoursPerWeek ?? 10))),
        startDate: today,
        status: "Active" as const,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      })
    );
    const tbaId = `tba-${teacher.uid.slice(0, 12)}-${bId.slice(0, 24)}`;
    batch.set(
      doc(db, "trainerBatchAssignments", tbaId),
      cleanOptionalFields({
        id: tbaId,
        facultyId,
        batchId: targetBatch.id,
        courseId: targetBatch.courseId,
        subjectRole: sanitizeStr(options.subjectRole || "Lead Instructor", 120),
        hoursPerWeek: Math.min(168, Math.max(0, Number(options.hoursPerWeek ?? 10))),
        startDate: today,
        status: "Active" as const,
        createdByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      })
    );
  }

  batch.update(doc(db, "users", teacher.uid), {
    role: "TEACHER",
    status: "Active",
    teacherId: teacher.uid
  });

  batch.update(
    doc(db, "teachers", teacher.uid),
    cleanOptionalFields({
      approvalStatus: "Approved",
      active: true,
      assignedBatchIds: cleanBatchIds,
      facultyProfileId: facultyId,
      rejectionReason: "",
      salaryType: options.salaryType || "Fixed Monthly",
      baseSalary: Number(options.baseSalary || 0),
      ratePerLecture: Number(options.ratePerLecture || 0),
      approvedByUid: actorUid,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    })
  );

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `teachers/${teacher.uid}`);
  }

  await appendAuditLogDoc(
    actor,
    "Teacher",
    "status change",
    `Approved trainer ${teacher.name} (${teacher.email}) with ${cleanBatchIds.length} assigned batch(es).`,
    teacher.uid
  );

  const assignedBatchNames = cleanBatchIds
    .map((id) => options.batches.find((b) => b.id === id)?.name || id)
    .filter(Boolean);

  await notifyTeacherAccountDecision(
    actor,
    {
      teacherUid: teacher.uid,
      name: teacher.name,
      email: teacher.email,
      phone: teacher.phone,
      decision: "approved",
      detailText: assignedBatchNames.join(", ") || "No batches assigned",
      assignedBatchNames,
      recipientRole: "TEACHER",
      targetIsDeleted: teacher.isDeleted,
      eventUniqueId: `${teacher.uid}_approved_${new Date().toISOString().slice(0, 10)}`
    },
    options.notificationContext
  );
}

export async function rejectTeacherApplicationAction(
  actor: User,
  teacher: TeacherProfile,
  rejectionReason: string,
  notificationContext?: StaffNotificationContext
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Super Admin can reject trainer applications.");
  }

  try {
    const fn = httpsCallable(functions, "approveTeacherApplication");
    await fn({
      teacherUid: teacher.uid,
      decision: "reject",
      rejectionReason: sanitizeStr(rejectionReason || "Application declined by administrator.", 500)
    });
    return;
  } catch {
    // Fallback to Firestore writes
  }

  const batch = writeBatch(db);
  batch.update(doc(db, "users", teacher.uid), {
    status: "Rejected"
  });
  batch.update(doc(db, "teachers", teacher.uid), {
    approvalStatus: "Rejected",
    active: false,
    assignedBatchIds: [],
    rejectionReason: sanitizeStr(rejectionReason || "Application declined by administrator.", 500),
    updatedAt: serverTimestamp()
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teachers/${teacher.uid}`);
  }

  await appendAuditLogDoc(
    actor,
    "Teacher",
    "status change",
    `Rejected trainer application for ${teacher.name} (${teacher.email}).`,
    teacher.uid
  );

  await notifyTeacherAccountDecision(
    actor,
    {
      teacherUid: teacher.uid,
      name: teacher.name,
      email: teacher.email,
      phone: teacher.phone,
      decision: "rejected",
      detailText: sanitizeStr(rejectionReason || "Application declined", 80),
      recipientRole: "TEACHER",
      targetIsDeleted: teacher.isDeleted,
      eventUniqueId: `${teacher.uid}_rejected_${new Date().toISOString().slice(0, 10)}`
    },
    notificationContext
  );
}

export async function assignTeacherBatchesAction(
  actor: User,
  teacher: TeacherProfile,
  selectedBatchIds: string[],
  batches: Batch[],
  existingAssignments: BatchAssignment[],
  options: {
    subjectRole?: string;
    hoursPerWeek?: number;
    courses?: Course[];
    notificationContext?: StaffNotificationContext;
  } = {}
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN" && actor.role !== "ADMIN") {
    throw new Error("Only Admin or Super Admin can assign or unassign batches.");
  }

  const actorUid = actor.uid || actor.id;
  const cleanSelected = Array.from(new Set(selectedBatchIds.filter(Boolean))).slice(0, 30);
  const selectedSet = new Set(cleanSelected);
  const today = new Date().toISOString().split("T")[0];

  const batch = writeBatch(db);

  // Soft-delete unassigned batchAssignment docs
  const teacherExisting = existingAssignments.filter((a) => a.teacherId === teacher.uid);
  const previousBatchIds = new Set<string>([
    ...(teacher.assignedBatchIds || []),
    ...teacherExisting.map((a) => a.batchId)
  ]);

  const unassignedBatches: Batch[] = [];
  for (const oldAsg of teacherExisting) {
    if (!selectedSet.has(oldAsg.batchId)) {
      const effectiveActor =
        auth.currentUser?.uid && actor.uid !== auth.currentUser.uid
          ? { ...actor, uid: auth.currentUser.uid }
          : actor;
      batch.update(
        doc(db, "batchAssignments", oldAsg.id),
        buildSoftDeleteFields(effectiveActor, {
          originalCollection: "batchAssignments",
          reason: `Unassigned batch ${oldAsg.batchName || oldAsg.batchId} from trainer ${teacher.name}`
        })
      );
      const matchedOldBatch = batches.find((x) => x.id === oldAsg.batchId);
      if (matchedOldBatch) unassignedBatches.push(matchedOldBatch);
    }
  }

  // Upsert selected batchAssignment docs
  const newlyAssignedBatches: Batch[] = [];
  for (const bId of cleanSelected) {
    const b = batches.find((x) => x.id === bId);
    if (!b) continue;
    const asgId = `${teacher.uid}_${bId}`;
    const already = teacherExisting.find((x) => x.batchId === bId);
    if (already) {
      batch.update(doc(db, "batchAssignments", asgId), {
        batchName: sanitizeStr(b.name, 160),
        courseId: b.courseId,
        status: "Active",
        updatedAt: serverTimestamp()
      });
    } else {
      batch.set(
        doc(db, "batchAssignments", asgId),
        cleanOptionalFields({
          id: asgId,
          teacherId: teacher.uid,
          teacherName: sanitizeStr(teacher.name, 120),
          batchId: b.id,
          batchName: sanitizeStr(b.name, 160),
          courseId: b.courseId,
          subjectRole: sanitizeStr(options.subjectRole || "Lead Instructor", 120),
          hoursPerWeek: Math.min(168, Math.max(0, Number(options.hoursPerWeek ?? 10))),
          startDate: today,
          status: "Active" as const,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        })
      );
    }
    if (!previousBatchIds.has(bId)) {
      newlyAssignedBatches.push(b);
    }
  }

  batch.update(doc(db, "teachers", teacher.uid), {
    assignedBatchIds: cleanSelected,
    updatedAt: serverTimestamp()
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `teachers/${teacher.uid}`);
  }

  await appendAuditLogDoc(
    actor,
    "Teacher",
    "Update",
    `Updated batch assignments for trainer ${teacher.name} (${cleanSelected.length} active batch(es)).`,
    teacher.uid
  );

  if (newlyAssignedBatches.length > 0 || unassignedBatches.length > 0) {
    await notifyTeacherBatchAssignmentChange(
      actor,
      {
        teacher,
        assignedBatches: newlyAssignedBatches,
        unassignedBatches,
        courses: options.courses
      },
      options.notificationContext
    );
  }
}

export async function toggleTeacherActiveStatusAction(
  actor: User,
  teacher: TeacherProfile,
  activate: boolean,
  notificationContext?: StaffNotificationContext
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Only Super Admin can activate or deactivate trainers.");
  }

  try {
    const fn = httpsCallable(functions, "manageTeacherAccount");
    await fn({
      teacherUid: teacher.uid,
      action: activate ? "activate" : "deactivate"
    });
    return;
  } catch {
    // Fallback to Firestore
  }

  const batch = writeBatch(db);
  batch.update(doc(db, "users", teacher.uid), {
    status: activate ? "Active" : "Disabled"
  });
  batch.update(doc(db, "teachers", teacher.uid), {
    active: activate,
    updatedAt: serverTimestamp()
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `teachers/${teacher.uid}`);
  }

  await appendAuditLogDoc(
    actor,
    "Teacher",
    "status change",
    `${activate ? "Activated" : "Deactivated"} trainer account for ${teacher.name} (${teacher.email}).`,
    teacher.uid
  );

  await notifyTeacherAccountDecision(
    actor,
    {
      teacherUid: teacher.uid,
      name: teacher.name,
      email: teacher.email,
      phone: teacher.phone,
      decision: activate ? "activated" : "deactivated",
      detailText: activate ? "Activated" : "Deactivated",
      recipientRole: "TEACHER",
      targetIsDeleted: teacher.isDeleted
    },
    notificationContext
  );
}

export async function resetTeacherRoleAction(
  actor: User,
  teacher: TeacherProfile,
  nextRole: Exclude<UserRole, "TEACHER">,
  notificationContext?: StaffNotificationContext
): Promise<void> {
  if (actor.role !== "SUPER_ADMIN") {
    throw new Error("Only SUPER_ADMIN can reset a teacher's role.");
  }

  try {
    const fn = httpsCallable(functions, "manageTeacherAccount");
    await fn({
      teacherUid: teacher.uid,
      action: "resetRole",
      nextRole
    });
    return;
  } catch {
    // Fallback to Firestore
  }

  const batch = writeBatch(db);
  batch.update(doc(db, "users", teacher.uid), {
    role: nextRole,
    status: "Active"
  });
  batch.update(doc(db, "teachers", teacher.uid), {
    active: false,
    assignedBatchIds: [],
    updatedAt: serverTimestamp()
  });

  // Soft-delete existing active batchAssignments
  try {
    const { active: activeAssignments } = await fetchActiveDocs<{ id: string }>(
      query(collection(db, "batchAssignments"), where("teacherId", "==", teacher.uid))
    );
    const effectiveActor =
      auth.currentUser?.uid && actor.uid !== auth.currentUser.uid
        ? { ...actor, uid: auth.currentUser.uid }
        : actor;
    const softDeletePayload = buildSoftDeleteFields(effectiveActor, {
      originalCollection: "batchAssignments",
      reason: `Role reset for ${teacher.name} to ${nextRole}`
    });
    activeAssignments.forEach((d) =>
      batch.update(doc(db, "batchAssignments", d.id), softDeletePayload)
    );
  } catch {
    // proceed with teacher/user update
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${teacher.uid}`);
  }

  await appendAuditLogDoc(
    actor,
    "Teacher",
    "role change",
    `Reset role for ${teacher.name} (${teacher.email}) from TEACHER to ${nextRole}.`,
    teacher.uid
  );

  await notifyTeacherAccountDecision(
    actor,
    {
      teacherUid: teacher.uid,
      name: teacher.name,
      email: teacher.email,
      phone: teacher.phone,
      decision: "role_changed",
      detailText: nextRole,
      recipientRole: nextRole,
      targetIsDeleted: teacher.isDeleted
    },
    notificationContext
  );
}
