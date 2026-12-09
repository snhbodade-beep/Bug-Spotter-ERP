import {
  Course,
  Batch,
  Student,
  Expense,
  FeePayment,
  InstituteSettings,
  AuditLog,
  Notification,
  User,
  RolePermissions,
  ExportHistoryRecord,
  StudentAttendanceSummary,
  FacultyProfile,
  TrainerBatchAssignment,
  TrainerPayroll
} from "./types";
import { hashPassword } from "./utils/authSecurity";

export const CURRENT_DATA_VERSION = 4;

export const defaultExportHistory: ExportHistoryRecord[] = [];

// All monetary fields in v2 are stored in integer paise (1 INR = 100 paise)
export const defaultCourses: Course[] = [
  {
    id: "course-1",
    name: "Full-Stack Web Development (MERN)",
    code: "FS-MERN",
    duration: "6 Months",
    totalFee: 4500000, // ₹45,000
    syllabus: ["HTML5, CSS3, ES6+", "React 19 & Next.js 15", "Node.js & Express Architecture", "PostgreSQL & Prisma", "Tailwind CSS & Shadcn UI", "Cloud Infrastructure & CI/CD"],
    active: true,
    status: "Active"
  },
  {
    id: "course-2",
    name: "Java Enterprise Architecture & Spring Boot",
    code: "JAVA-EE",
    duration: "4 Months",
    totalFee: 3500000, // ₹35,000
    syllabus: ["Java Core & Advanced Patterns", "Spring MVC & Hibernate ORM", "Microservices Architecture", "Docker, Kubernetes & AWS Deployment", "GraphQL & REST API Design", "Testing with JUnit & Mockito"],
    active: true,
    status: "Active"
  },
  {
    id: "course-3",
    name: "Automated QA & Software Testing Engineering",
    code: "QA-AUTO",
    duration: "3 Months",
    totalFee: 2800000, // ₹28,000
    syllabus: ["Manual Testing Methodologies", "Selenium WebDriver with Java", "Cypress & Playwright for Modern JS", "API Automated Testing using Postman", "Performance Testing with JMeter", "Agile & Jira Workflows"],
    active: true,
    status: "Active"
  }
];

export const defaultBatches: Batch[] = [
  {
    id: "batch-1",
    name: "MERN Ninja - Evening Cohort",
    courseId: "course-1",
    trainer: "Nisha Patel",
    startDate: "2026-05-10",
    timings: "06:30 PM - 08:30 PM",
    status: "Active",
    maxSeats: 25,
    filledSeats: 2
  },
  {
    id: "batch-2",
    name: "Java Masters - Morning Accelerator",
    courseId: "course-2",
    trainer: "Sumit Kumar",
    startDate: "2026-04-12",
    timings: "08:30 AM - 10:30 AM",
    status: "Active",
    maxSeats: 30,
    filledSeats: 1
  }
];

export const defaultStudents: Student[] = [
  {
    id: "student-1",
    studentIdAuto: "REG-2026-001",
    name: "Abhishek Sharma",
    email: "abhishek.sharma@example.com",
    phone: "+91 98765 43210",
    courseId: "course-1",
    batchId: "batch-1",
    registrationDate: "2026-05-08",
    status: "Active",
    notes: "Requires flexible hours for project submissions.",
    paymentScheme: "Installments",
    totalFee: 4500000, // ₹45,000
    discount: 500000,  // ₹5,000
    netPayable: 4000000, // ₹40,000
    documentPhotoStatus: "Uploaded",
    documentIdProofStatus: "Uploaded",
    documentAdmissionFormStatus: "Pending",
    installments: [
      {
        id: "inst-1-1",
        installmentNumber: 1,
        dueDate: "2026-05-10",
        amount: 2000000, // ₹20,000
        status: "Paid",
        paidDate: "2026-05-09",
        paymentMethod: "UPI",
        transactionId: "TXN586392150",
        receiptNumber: "REC-2026-001"
      },
      {
        id: "inst-1-2",
        installmentNumber: 2,
        dueDate: "2026-06-10",
        amount: 1000000, // ₹10,000
        status: "Pending"
      },
      {
        id: "inst-1-3",
        installmentNumber: 3,
        dueDate: "2026-07-10",
        amount: 1000000, // ₹10,000
        status: "Pending"
      }
    ]
  },
  {
    id: "student-2",
    studentIdAuto: "REG-2026-002",
    name: "Priya Nair",
    email: "priya.nair@example.com",
    phone: "+91 87654 32109",
    courseId: "course-1",
    batchId: "batch-1",
    registrationDate: "2026-05-09",
    status: "Active",
    notes: "Referred by alumni.",
    paymentScheme: "One-Time",
    totalFee: 4500000, // ₹45,000
    discount: 700000,  // ₹7,000
    netPayable: 3800000, // ₹38,000
    documentPhotoStatus: "Uploaded",
    documentIdProofStatus: "Uploaded",
    documentAdmissionFormStatus: "Uploaded",
    installments: [
      {
        id: "inst-2-1",
        installmentNumber: 1,
        dueDate: "2026-05-09",
        amount: 3800000, // ₹38,000
        status: "Paid",
        paidDate: "2026-05-09",
        paymentMethod: "Bank Transfer",
        transactionId: "TXN921834923",
        receiptNumber: "REC-2026-002"
      }
    ]
  }
];

export const defaultExpenses: Expense[] = [
  {
    id: "exp-1",
    date: "2026-05-02",
    category: "Rent",
    amount: 1800000, // ₹18,000
    vendor: "Real Estate Holdings",
    paidTo: "Premises Owner",
    description: "Monthly lease rent payment for Main Campus Wing B floor.",
    paymentMethod: "Bank Transfer",
    referenceNumber: "RENT-MAY-2026",
    status: "Paid",
    addedBy: "admin@bugspotter.in"
  },
  {
    id: "exp-2",
    date: "2026-05-15",
    category: "Salaries",
    amount: 2500000, // ₹25,000
    vendor: "Sumit Kumar (Trainer)",
    paidTo: "Sumit Kumar",
    description: "Monthly honorary salary processing for Java acceleration trainer.",
    paymentMethod: "UPI",
    referenceNumber: "SAL-SUMIT-MAY",
    status: "Paid",
    addedBy: "admin@bugspotter.in"
  },
  {
    id: "exp-3",
    date: "2026-05-25",
    category: "Marketing",
    amount: 450000, // ₹4,500
    vendor: "Meta Platforms Ltd",
    paidTo: "Meta Ads Billing Desk",
    description: "Social media marketing campaign leads injection.",
    paymentMethod: "Card",
    referenceNumber: "FB-ADS-MAY-48",
    status: "Paid",
    addedBy: "admin@bugspotter.in"
  }
];

export const defaultPayments: FeePayment[] = [
  {
    id: "pay-1",
    studentId: "student-1",
    studentName: "Abhishek Sharma",
    courseName: "Full-Stack Web Development (MERN)",
    amountPaid: 2000000, // ₹20,000
    paymentDate: "2026-05-09",
    paymentMethod: "UPI",
    receiptNumber: "REC-2026-001",
    transactionId: "TXN586392150",
    notes: "Admitted installment with preseed waiver."
  },
  {
    id: "pay-2",
    studentId: "student-2",
    studentName: "Priya Nair",
    courseName: "Full-Stack Web Development (MERN)",
    amountPaid: 3800000, // ₹38,000
    paymentDate: "2026-05-09",
    paymentMethod: "Bank Transfer",
    receiptNumber: "REC-2026-002",
    transactionId: "TXN921834923",
    notes: "Direct admission one-time fees."
  }
];

export const defaultSettings: InstituteSettings = {
  instituteName: "Bug Spotter Institute (Main Campus)",
  logoPlaceholder: "🐞 BUG SPOTTER ERP",
  address: "Bug Spotter Tower, Suite 404, IT Park Zone, Pune, Maharashtra 411057",
  phone: "+91 20 4400 9988",
  email: "billing@bugspotter.in",
  gstNumber: "27AAACB3489G1Z8",
  discountPolicy: "Maximum up to 15% on direct counselor approval. Regular reference programs apply.",
  gracePeriodDays: 5,
  taxRate: 18,
  showDemoSwitcher: true,
  attendanceGreenThreshold: 85,
  attendanceAmberThreshold: 75
};

export const defaultLogs: AuditLog[] = [
  {
    id: "log-1",
    userId: "user-sa",
    timestamp: "2026-05-01T10:00:00Z",
    category: "Settings",
    action: "Update",
    description: "Corporate database setup initial setup parameters configured",
    userEmail: "superadmin@bugspotter.in",
    userRole: "SUPER_ADMIN"
  }
];

export const defaultNotifications: Notification[] = [
  {
    id: "notif-1",
    title: "Workspace Ready",
    message: "Bug Spotter ERP workspace initialized with Cloud Firestore synchronization.",
    type: "info",
    timestamp: "2026-06-02T09:00:00Z",
    read: false
  }
];

const DEMO_PASSWORD_HASH = hashPassword("password123");

export const defaultUsers: User[] = [
  {
    id: "user-sa",
    uid: "user-sa",
    name: "Master Super Admin",
    email: "superadmin@bugspotter.in",
    mobile: "+91 99999 88888",
    role: "SUPER_ADMIN",
    status: "active",
    authProvider: "password",
    passwordHash: DEMO_PASSWORD_HASH,
    createdDate: "2026-05-01",
    twoFactorEnabled: false,
    failedAttempts: 0,
    lockedUntil: null
  } as any,
  {
    id: "user-ad",
    uid: "user-ad",
    name: "Admin Officer",
    email: "admin@bugspotter.in",
    mobile: "+91 99999 77777",
    role: "ADMIN",
    status: "active",
    authProvider: "password",
    passwordHash: DEMO_PASSWORD_HASH,
    createdDate: "2026-05-02",
    twoFactorEnabled: false,
    failedAttempts: 0,
    lockedUntil: null
  } as any,
  {
    id: "user-co",
    uid: "user-co",
    name: "Staff Contributor",
    email: "contributor@bugspotter.in",
    mobile: "+91 99999 66666",
    role: "CONTRIBUTOR",
    status: "active",
    authProvider: "password",
    passwordHash: DEMO_PASSWORD_HASH,
    createdDate: "2026-05-03",
    twoFactorEnabled: false,
    failedAttempts: 0,
    lockedUntil: null
  } as any,
  {
    id: "user-ro",
    uid: "user-ro",
    name: "Executive Management",
    email: "management@bugspotter.in",
    mobile: "+91 99999 55555",
    role: "READ_ONLY_MANAGEMENT",
    status: "active",
    authProvider: "password",
    passwordHash: DEMO_PASSWORD_HASH,
    createdDate: "2026-05-04",
    twoFactorEnabled: false,
    failedAttempts: 0,
    lockedUntil: null
  } as any
];

export const defaultPermissions: RolePermissions[] = [
  {
    role: "SUPER_ADMIN",
    userManagement: true,
    globalSettings: true,
    fullFinancials: true,
    studentWrite: true,
    studentDelete: true,
    expenseWrite: true,
    courseWrite: true,
    collectFees: true,
    auditLogs: true
  },
  {
    role: "ADMIN",
    userManagement: false,
    globalSettings: false,
    fullFinancials: true,
    studentWrite: true,
    studentDelete: true,
    expenseWrite: true,
    courseWrite: true,
    collectFees: true,
    auditLogs: true
  },
  {
    role: "CONTRIBUTOR",
    userManagement: false,
    globalSettings: false,
    fullFinancials: false,
    studentWrite: true,
    studentDelete: true,
    expenseWrite: true,
    courseWrite: true,
    collectFees: true,
    auditLogs: false
  },
  {
    role: "READ_ONLY_MANAGEMENT",
    userManagement: false,
    globalSettings: false,
    fullFinancials: true,
    studentWrite: false,
    studentDelete: false,
    expenseWrite: false,
    courseWrite: false,
    collectFees: false,
    auditLogs: false
  }
];

export const defaultFacultyProfiles: FacultyProfile[] = [
  {
    id: "fac-1",
    name: "Nisha Patel",
    email: "nisha.patel@bugspotter.in",
    phone: "+91 98220 11223",
    specialization: "MERN Stack & Cloud Architecture",
    status: "Active",
    salaryType: "Fixed Monthly",
    baseSalary: 4500000, // ₹45,000
    ratePerLecture: 0,
    joiningDate: "2026-01-15",
    bankAccountOrUpi: "nisha.patel@okicici",
    notes: "Lead Full-Stack Mentor for evening cohorts."
  },
  {
    id: "fac-2",
    name: "Sumit Kumar",
    email: "sumit.kumar@bugspotter.in",
    phone: "+91 98220 44556",
    specialization: "Java Enterprise & Spring Microservices",
    status: "Active",
    salaryType: "Per Lecture",
    baseSalary: 0,
    ratePerLecture: 150000, // ₹1,500 per lecture
    joiningDate: "2026-02-01",
    bankAccountOrUpi: "sumit.kumar@hdfcbank",
    notes: "Visiting principal architect for morning Java cohorts."
  }
];

export const defaultTrainerAssignments: TrainerBatchAssignment[] = [
  {
    id: "tba-1",
    facultyId: "fac-1",
    batchId: "batch-1",
    courseId: "course-1",
    subjectRole: "Lead Instructor",
    hoursPerWeek: 10,
    startDate: "2026-05-10",
    status: "Active"
  },
  {
    id: "tba-2",
    facultyId: "fac-2",
    batchId: "batch-2",
    courseId: "course-2",
    subjectRole: "Core Java & Spring Lead",
    hoursPerWeek: 12,
    startDate: "2026-04-12",
    status: "Active"
  }
];

export const defaultAttendanceSummaries: StudentAttendanceSummary[] = [
  {
    id: "student-1_2026-03",
    studentId: "student-1",
    batchId: "batch-1",
    courseId: "course-1",
    month: "2026-03",
    totalClasses: 22,
    attendedClasses: 19,
    absentClasses: 3,
    leaves: 1,
    attendancePercentage: 86.36,
    remarks: "Consistent participation in foundational labs.",
    updatedBy: "admin@bugspotter.in"
  },
  {
    id: "student-1_2026-04",
    studentId: "student-1",
    batchId: "batch-1",
    courseId: "course-1",
    month: "2026-04",
    totalClasses: 20,
    attendedClasses: 16,
    absentClasses: 4,
    leaves: 2,
    attendancePercentage: 80.0,
    remarks: "Approved leave during mid-month semester exams.",
    updatedBy: "admin@bugspotter.in"
  },
  {
    id: "student-1_2026-05",
    studentId: "student-1",
    batchId: "batch-1",
    courseId: "course-1",
    month: "2026-05",
    totalClasses: 24,
    attendedClasses: 17,
    absentClasses: 7,
    leaves: 1,
    attendancePercentage: 70.83,
    remarks: "Needs follow-up on evening cohort regularity.",
    updatedBy: "admin@bugspotter.in"
  },
  {
    id: "student-2_2026-03",
    studentId: "student-2",
    batchId: "batch-1",
    courseId: "course-1",
    month: "2026-03",
    totalClasses: 22,
    attendedClasses: 21,
    absentClasses: 1,
    leaves: 0,
    attendancePercentage: 95.45,
    remarks: "Excellent regularity and lab completion.",
    updatedBy: "admin@bugspotter.in"
  },
  {
    id: "student-2_2026-04",
    studentId: "student-2",
    batchId: "batch-1",
    courseId: "course-1",
    month: "2026-04",
    totalClasses: 20,
    attendedClasses: 18,
    absentClasses: 2,
    leaves: 1,
    attendancePercentage: 90.0,
    remarks: "Maintained strong attendance.",
    updatedBy: "admin@bugspotter.in"
  },
  {
    id: "student-2_2026-05",
    studentId: "student-2",
    batchId: "batch-1",
    courseId: "course-1",
    month: "2026-05",
    totalClasses: 24,
    attendedClasses: 22,
    absentClasses: 2,
    leaves: 0,
    attendancePercentage: 91.67,
    remarks: "Top cohort attendance.",
    updatedBy: "admin@bugspotter.in"
  }
];

export const defaultTrainerPayrolls: TrainerPayroll[] = [
  {
    id: "fac-1_2026-05",
    facultyId: "fac-1",
    facultyName: "Nisha Patel",
    month: "2026-05",
    salaryType: "Fixed Monthly",
    baseAmount: 4500000,
    lecturesTaken: 0,
    ratePerLecture: 0,
    bonus: 250000, // ₹2,500 cohort milestone bonus
    deductions: 0,
    advanceAdjusted: 0,
    netPayable: 4750000, // ₹47,500
    status: "Pending",
    remarks: "May evening cohort instruction + capstone review.",
    updatedBy: "admin@bugspotter.in"
  },
  {
    id: "fac-2_2026-05",
    facultyId: "fac-2",
    facultyName: "Sumit Kumar",
    month: "2026-05",
    salaryType: "Per Lecture",
    baseAmount: 0,
    lecturesTaken: 18,
    ratePerLecture: 150000, // ₹1,500 * 18 = ₹27,000
    bonus: 0,
    deductions: 0,
    advanceAdjusted: 0,
    netPayable: 2700000,
    status: "Pending",
    remarks: "18 morning Java Enterprise sessions delivered.",
    updatedBy: "admin@bugspotter.in"
  }
];
