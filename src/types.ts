export type UserRole =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "CONTRIBUTOR"
  | "READ_ONLY_MANAGEMENT"
  | "TEACHER";

export type RequestableRole = "CONTRIBUTOR" | "TEACHER" | "READ_ONLY_MANAGEMENT";

export type AuthProviderType = "password" | "google";

export type AccountStatus = "active" | "disabled" | "pending" | "rejected";

export interface SoftDeleteFields {
  isDeleted?: boolean;
  deletedAt?: any;
  deletedBy?: string;
  deletedByName?: string;
  deletedByEmail?: string;
  deletedByRole?: UserRole | string;
  deleteReason?: string;
  expiresAt?: any;
  originalCollection?: string;
  deleteBatchId?: string;
  restoredAt?: any;
  restoredBy?: string;
  restoredByName?: string;
}

export interface User extends SoftDeleteFields {
  id: string;
  uid: string;
  name: string;
  email: string;
  mobile?: string;
  role: UserRole | null;
  requestedRole?: RequestableRole | null;
  status: AccountStatus;
  teacherId?: string;
  inviteId?: string;
  linkedLegacyId?: string;
  createdAt?: any;
  lastLoginAt?: any;
  authProvider: AuthProviderType;
  createdDate?: string;
  twoFactorEnabled?: boolean;
  failedAttempts?: number;
  lockedUntil?: number | null;
}

export interface RolePermissions {
  role: UserRole;
  userManagement: boolean;
  globalSettings: boolean;
  fullFinancials: boolean;
  studentWrite: boolean;
  studentDelete: boolean;
  expenseWrite: boolean;
  courseWrite: boolean;
  collectFees: boolean;
  auditLogs: boolean;
}

export interface Course extends SoftDeleteFields {
  id: string;
  name: string;
  code: string;
  duration: string; // e.g. "3 Months", "6 Months"
  totalFee: number; // Integer paise
  syllabus: string[];
  active: boolean;
  description?: string;
  trainer?: string;
  discountRules?: string;
  status?: "Active" | "Inactive";
  createdByUid?: string;
}

export interface Batch extends SoftDeleteFields {
  id: string;
  name: string;
  courseId: string;
  trainer: string;
  startDate: string;
  timings: string;
  status: "Active" | "Upcoming" | "Completed";
  maxSeats: number;
  filledSeats: number;
  createdByUid?: string;
}

export interface Student extends SoftDeleteFields {
  id: string;
  studentIdAuto?: string;
  name: string;
  email: string;
  phone: string;
  alternateNumber?: string;
  address?: string;
  city?: string;
  dob?: string;
  gender?: string;
  qualification?: string;
  college?: string;
  academicStatus?: string;
  joiningDate?: string;
  trainer?: string;
  courseId: string;
  batchId: string;
  registrationDate: string;
  status: "Active" | "Completed" | "Dropped" | "Hold" | "DropOut";
  notes?: string;
  paymentScheme: "One-Time" | "Installments";
  totalFee: number; // Integer paise
  discount: number; // Integer paise
  discountType?: "Manual" | "Scholarship" | "Referral";
  netPayable: number; // Integer paise
  installments: Installment[];
  documentPhotoStatus?: "Pending" | "Uploaded";
  documentIdProofStatus?: "Pending" | "Uploaded";
  documentAdmissionFormStatus?: "Pending" | "Uploaded";
  guardianName?: string;
  guardianPhone?: string;
  updatedBy?: string;
  updatedAt?: any;
  createdByUid?: string;
}

export interface Installment {
  id: string;
  installmentNumber?: number;
  dueDate: string;
  amount: number; // Integer paise
  status: "Paid" | "Pending" | "Partial" | "Overdue";
  paidDate?: string;
  paymentMethod?: "Cash" | "Card" | "UPI" | "Bank Transfer" | "Cheque";
  transactionId?: string;
  receiptNumber?: string;
  amountPaidSoFar?: number; // Integer paise
}

export interface FeePayment {
  id: string;
  studentId: string;
  studentName: string;
  courseName: string;
  amountPaid: number; // Integer paise
  paymentDate: string;
  paymentMethod: "Cash" | "Card" | "UPI" | "Bank Transfer" | "Cheque";
  receiptNumber: string;
  transactionId?: string;
  notes?: string;
  collectedByUid?: string;
}

export interface Expense {
  id: string;
  date: string;
  category:
    | "Rent"
    | "Salaries"
    | "Trainer Salaries"
    | "Marketing"
    | "Electricity"
    | "Internet"
    | "Software Subscription"
    | "Office Supplies"
    | "Travel"
    | "Miscellaneous"
    | "Office Rent"
    | "Cloud & Software"
    | "Utilities";
  amount: number; // Integer paise
  vendor: string;
  paidTo: string;
  description: string;
  paymentMethod: "Cash" | "Bank Transfer" | "UPI" | "Cheque" | "Card";
  referenceNumber?: string;
  status: "Paid" | "Pending";
  uploadedBill?: string;
  billUrl?: string;
  billFileName?: string;
  billMimeType?: string;
  addedBy?: string;
  linkedPayrollId?: string;
  createdByUid?: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  action:
    | "login"
    | "logout"
    | "register"
    | "role change"
    | "status change"
    | "Create"
    | "Update"
    | "Delete"
    | "Payment"
    | "Restore"
    | "Export"
    | "Purge";
  timestamp: string;
  category?:
    | "Student"
    | "Attendance"
    | "Course"
    | "Batch"
    | "Faculty"
    | "Teacher"
    | "Syllabus"
    | "Marks"
    | "Payroll"
    | "Fees"
    | "Expense"
    | "Settings"
    | "Auth"
    | "Export"
    | "RecycleBin"
    | "Notifications";
  description?: string;
  userEmail?: string;
  userRole?: UserRole | string;
  targetUserId?: string;
}

export type NotificationCategory =
  | "Payroll"
  | "Batches & Courses"
  | "Fees"
  | "Approvals"
  | "Attendance"
  | "Students"
  | "System";

export type NotificationPriority = "low" | "normal" | "high" | "critical";

export type NotificationChannel = "in_app" | "email" | "sms" | "whatsapp";

export type NotificationDeliveryStatus = "queued" | "sent" | "failed" | "read";

export interface NotificationLink {
  tab?: string;
  recordId?: string;
  subTab?: string;
  label?: string;
}

export interface Notification extends SoftDeleteFields {
  id: string;
  title: string;
  message: string;
  type: "info" | "warning" | "success";
  category?: NotificationCategory;
  priority?: NotificationPriority;
  recipientId?: string;
  recipientEmail?: string;
  role?: UserRole | "STUDENT" | "ALL";
  link?: NotificationLink;
  channels?: NotificationChannel[];
  status?: NotificationDeliveryStatus;
  timestamp: string;
  createdAt?: any;
  updatedAt?: any;
  read: boolean;
  readAt?: string;
  dismissedBy?: string[];
  dedupeKey?: string;
  ruleId?: string;
  actorUid?: string;
  actorName?: string;
  actorRole?: string;
  createdByUid?: string;
}

export interface NotificationRule {
  id: string;
  eventKey: string;
  name: string;
  description: string;
  category: NotificationCategory;
  recipientRoles: Array<UserRole | "STUDENT">;
  triggerType: "event" | "scheduled";
  scheduleCron?: string;
  priority: NotificationPriority;
  enabled: boolean;
  channels: NotificationChannel[];
  templateId: string;
  dedupePeriod: "once" | "daily" | "monthly" | "yearly" | "per_event";
  respectQuietHours: boolean;
  isCritical?: boolean;
  updatedByUid?: string;
  updatedAt?: any;
}

export interface NotificationTemplate {
  id: string;
  key: string;
  name: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  inAppTitle: string;
  inAppBody: string;
  emailSubject: string;
  emailBody: string;
  smsBody: string;
  dltTemplateId?: string;
  variables: string[];
  active: boolean;
  updatedByUid?: string;
  updatedAt?: any;
}

export interface NotificationCategoryPreference {
  inApp: boolean;
  email: boolean;
  sms: boolean;
}

export interface NotificationPreference {
  uid: string;
  inAppEnabled: boolean;
  emailEnabled: boolean;
  smsEnabled: boolean;
  categories: Record<NotificationCategory, NotificationCategoryPreference>;
  updatedAt?: any;
}

export interface NotificationLog {
  id: string;
  notificationId?: string;
  ruleId?: string;
  templateId?: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  recipientId?: string;
  recipientLabel: string;
  channel: NotificationChannel;
  status: NotificationDeliveryStatus;
  attempts: number;
  dedupeKey?: string;
  provider?: string;
  providerMessageId?: string;
  errorMessage?: string;
  quietHoursDeferred?: boolean;
  subjectOrTitle: string;
  bodyPreview: string;
  triggeredByUid?: string;
  triggeredByRole?: string;
  createdAt?: any;
  sentAt?: any;
  updatedAt?: any;
}

export interface InstituteSettings {
  instituteName: string;
  logoPlaceholder: string;
  address: string;
  phone: string;
  email: string;
  gstNumber: string;
  discountPolicy: string;
  gracePeriodDays: number;
  taxRate: number;
  attendanceGreenThreshold?: number;
  attendanceAmberThreshold?: number;
  attendanceEditWindowDays?: number;
  recycleBinRetentionDays?: number;
  notificationsEnabled?: boolean;
  notificationSendHourIst?: number;
  quietHoursStart?: string;
  quietHoursEnd?: string;
  dailySmsCap?: number;
  monthlySmsCount?: number;
  monthlySmsMonth?: string;
  dailySmsCount?: number;
  dailySmsDate?: string;
  emailAlertsEnabled?: boolean;
  emailProvider?: "disabled" | "resend" | "sendgrid" | "smtp";
  emailFromAddress?: string;
  smsAlertsEnabled?: boolean;
  smsProvider?: "disabled" | "msg91" | "twilio";
  smsSenderId?: string;
  smsDltEntityId?: string;
  whatsappAlertsEnabled?: boolean;
}

export interface StudentAttendanceSummary extends SoftDeleteFields {
  id: string; // `${studentId}_${month}`
  studentId: string;
  batchId: string;
  courseId: string;
  month: string; // YYYY-MM
  totalClasses: number;
  attendedClasses: number;
  absentClasses: number;
  leaves: number;
  attendancePercentage: number;
  remarks?: string;
  updatedBy: string;
  updatedByUid?: string;
  createdAt?: any;
  updatedAt?: any;
}

export type SalaryType = "Fixed Monthly" | "Per Lecture" | "Per Batch";

export interface FacultyProfile extends SoftDeleteFields {
  id: string;
  name: string;
  email: string;
  phone: string;
  specialization: string;
  status: "Active" | "Inactive";
  salaryType: SalaryType;
  baseSalary: number; // Integer paise
  ratePerLecture: number; // Integer paise
  joiningDate: string; // YYYY-MM-DD
  bankAccountOrUpi?: string;
  notes?: string;
  createdByUid?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface TrainerBatchAssignment extends SoftDeleteFields {
  id: string;
  facultyId: string;
  batchId: string;
  courseId: string;
  subjectRole: string;
  hoursPerWeek?: number;
  startDate: string;
  endDate?: string;
  status: "Active" | "Completed";
  createdByUid?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface TrainerPayroll {
  id: string; // `${facultyId}_${month}`
  facultyId: string;
  facultyName?: string;
  month: string; // YYYY-MM
  salaryType: SalaryType;
  baseAmount: number; // Integer paise
  lecturesTaken: number;
  ratePerLecture: number; // Integer paise
  bonus: number; // Integer paise
  deductions: number; // Integer paise
  advanceAdjusted: number; // Integer paise
  netPayable: number; // Integer paise
  status: "Pending" | "Paid";
  paymentDate?: string;
  paymentMode?: "Cash" | "Bank Transfer" | "UPI" | "Cheque" | "Card";
  transactionRef?: string;
  remarks?: string;
  linkedExpenseId?: string;
  updatedBy: string;
  updatedByUid?: string;
  createdAt?: any;
  updatedAt?: any;
}

export type TeacherApprovalStatus = "Pending" | "Approved" | "Rejected";

export interface TeacherProfile extends SoftDeleteFields {
  id: string; // Firebase Auth uid
  uid: string;
  name: string;
  email: string;
  phone: string;
  qualification: string;
  skills: string[];
  experienceYears: number;
  experienceSummary: string;
  photoUrl?: string;
  resumeUrl?: string;
  resumeFileName?: string;
  address?: string;
  bankAccountOrUpi?: string;
  approvalStatus: TeacherApprovalStatus;
  active: boolean;
  assignedBatchIds: string[];
  facultyProfileId?: string;
  inviteId?: string;
  rejectionReason?: string;
  salaryType?: SalaryType;
  baseSalary?: number; // Integer paise (read-only for teacher)
  ratePerLecture?: number; // Integer paise (read-only for teacher)
  approvedByUid?: string;
  approvedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface TeacherInvite extends SoftDeleteFields {
  id: string;
  email: string;
  name: string;
  inviteToken: string;
  invitedByUid: string;
  invitedByName: string;
  status: "Pending" | "Accepted" | "Revoked";
  acceptedByUid?: string;
  acceptedAt?: any;
  createdAt?: any;
  updatedAt?: any;
}

export interface BatchAssignment extends SoftDeleteFields {
  id: string; // `${teacherId}_${batchId}`
  teacherId: string;
  teacherName: string;
  batchId: string;
  batchName: string;
  courseId: string;
  subjectRole: string;
  hoursPerWeek?: number;
  startDate: string;
  endDate?: string;
  status: "Active" | "Completed";
  createdByUid: string;
  createdAt?: any;
  updatedAt?: any;
}

/** Fee-free student projection readable ONLY by active teachers for their assigned batches */
export interface StudentRosterItem extends SoftDeleteFields {
  id: string;
  studentIdAuto?: string;
  name: string;
  email: string;
  phone: string;
  courseId: string;
  batchId: string;
  status: "Active" | "Completed" | "Dropped" | "Hold" | "DropOut";
  registrationDate: string;
  updatedAt?: any;
}

/** Fee-free course & syllabus projection readable by active teachers */
export interface CourseSyllabusItem extends SoftDeleteFields {
  id: string;
  name: string;
  code: string;
  duration: string;
  syllabus: string[];
  active: boolean;
  status: "Active" | "Inactive";
  updatedAt?: any;
}

export interface RecycleBinDocumentItem extends SoftDeleteFields {
  id: string;
  title: string;
  documentKind: "photo" | "resume" | "id_proof" | "admission_form" | "other";
  parentCollection: "students" | "teachers" | "facultyProfiles" | "other";
  parentId: string;
  parentName?: string;
  parentField?: string;
  previousValue?: string;
  fileUrl?: string;
  fileName?: string;
  storagePath?: string;
  fileSizeBytes?: number;
  createdAt?: any;
  updatedAt?: any;
}

export interface TeacherPublicPolicy {
  attendanceEditWindowDays: number;
  updatedByUid?: string;
  updatedAt?: any;
}

export type DailyAttendanceStatus = "Present" | "Absent" | "Late";

export interface DailyAttendanceRecord {
  id: string; // `${batchId}_${date}_${studentId}`
  batchId: string;
  courseId: string;
  studentId: string;
  studentName: string;
  date: string; // YYYY-MM-DD
  status: DailyAttendanceStatus;
  remarks?: string;
  markedByUid: string;
  markedByName: string;
  adminOverrideUntil?: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface SyllabusTopicStatus {
  topic: string;
  covered: boolean;
  coveredDate?: string;
  coveredByUid?: string;
  coveredByName?: string;
  notes?: string;
}

export interface SyllabusProgressItem {
  id: string; // `${batchId}_${courseId}`
  batchId: string;
  courseId: string;
  topics: SyllabusTopicStatus[];
  updatedByUid: string;
  updatedAt?: any;
}

export interface AssessmentItem {
  id: string;
  batchId: string;
  courseId: string;
  title: string;
  type: "Test" | "Assignment" | "Quiz" | "Project";
  maxMarks: number;
  date: string; // YYYY-MM-DD
  description?: string;
  createdByUid: string;
  createdByName: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface AssessmentMark {
  id: string; // `${assessmentId}_${studentId}`
  assessmentId: string;
  batchId: string;
  courseId: string;
  studentId: string;
  studentName: string;
  marksObtained: number;
  maxMarks: number;
  percentage: number;
  remarks?: string;
  gradedByUid: string;
  gradedByName: string;
  createdAt?: any;
  updatedAt?: any;
}

export interface DashboardMetrics {
  totalRevenue: number;
  collectedFees: number;
  pendingFees: number;
  totalExpenses: number;
  netIncome: number;
  activeStudents: number;
  totalCoursesCount: number;
  totalBatchesCount: number;
}

export type ExportModuleId =
  | "activity_logs"
  | "audit_records"
  | "payments"
  | "students"
  | "batches"
  | "courses"
  | "users"
  | "reports";

export type ExportFormat = "xlsx" | "pdf" | "csv";

export type ExportScope = "all" | "filtered" | "selected";

export interface ExportFilters {
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  batchId?: string;
  courseId?: string;
  paymentStatus?: string;
  studentQuery?: string;
}

export interface ExportRequestPayload {
  modules: ExportModuleId[];
  format: ExportFormat;
  scope: ExportScope;
  filters?: ExportFilters;
  selectedIdsByModule?: Partial<Record<ExportModuleId, string[]>>;
  selectedColumnsByModule?: Partial<Record<ExportModuleId, string[]>>;
  includeSensitive?: boolean;
}

export interface ExportHistoryRecord {
  id: string;
  requestedByEmail: string;
  requestedByName: string;
  requestedByRole: UserRole | string;
  modules: ExportModuleId[];
  format: ExportFormat;
  scope: ExportScope;
  filters: ExportFilters;
  selectedIdsByModule?: Partial<Record<ExportModuleId, string[]>>;
  selectedColumnsByModule: Partial<Record<ExportModuleId, string[]>>;
  includeSensitive: boolean;
  rowCount: number;
  status: "queued" | "processing" | "completed" | "failed";
  progress: number;
  isBackground: boolean;
  fileName: string;
  mimeType: string;
  createdAt: string;
  completedAt?: string;
  error?: string;
}

export interface ExportPreviewResult {
  totalRows: number;
  moduleCounts: Record<string, number>;
  isBackground: boolean;
  asyncThreshold: number;
  bundleType: "single" | "workbook" | "zip";
  sampleModule: ExportModuleId;
  sampleColumns: Array<{ key: string; label: string; sensitive?: boolean }>;
  sampleRows: Array<Record<string, any>>;
  maskedFieldsNotice: string[];
}

export type RecycleBinCollectionName =
  | "students"
  | "courses"
  | "batches"
  | "facultyProfiles"
  | "teachers"
  | "teacherInvites"
  | "batchAssignments"
  | "trainerBatchAssignments"
  | "studentAttendanceSummary"
  | "recycleBinDocuments"
  | "users"
  | "notifications";

export interface RecycleBinEntry {
  id: string;
  collection: RecycleBinCollectionName;
  label: string;
  secondaryLabel: string;
  deletedAt: Date | null;
  deletedBy: string;
  deletedByName: string;
  deletedByEmail: string;
  deletedByRole: string;
  deleteReason: string;
  expiresAt: Date | null;
  daysRemaining: number | null;
  deleteBatchId: string;
  rawData: Record<string, any>;
}

export type BackupTrigger = "manual" | "scheduled" | "pre_reset" | "import";

export type BackupRestoreMode = "merge" | "replace";

export interface BackupRecord {
  id: string;
  trigger: BackupTrigger;
  createdByUid: string;
  createdByName: string;
  createdByEmail?: string;
  createdAt: any;
  totalRecords: number;
  totalBytes: number;
  chunkCount: number;
  checksum: string;
  collectionCounts: Record<string, number>;
  notes?: string;
  version: number;
}

export interface BackupChunk {
  id: string;
  backupId: string;
  index: number;
  totalChunks: number;
  payload: string;
  byteLength: number;
  createdAt: any;
}

export interface BackupSnapshotPayload {
  version: number;
  exportedAt: string;
  trigger: BackupTrigger;
  createdByUid: string;
  createdByName: string;
  createdByEmail?: string;
  notes?: string;
  checksum: string;
  collections: Record<string, Array<{ id: string; data: Record<string, any> }>>;
}

export interface BackupRestorePreview {
  version: number;
  exportedAt: string;
  trigger: BackupTrigger;
  createdByName: string;
  notes?: string;
  checksumValid: boolean;
  checksum: string;
  totalRecords: number;
  collectionCounts: Array<{ collection: string; count: number }>;
}

