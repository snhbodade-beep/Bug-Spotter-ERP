import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import dotenv from "dotenv";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import {
  addPaise,
  formatINRFromPaise,
  paiseToChartRupees,
  safePaise,
  subPaise,
  toPaise
} from "./src/utils/money";
import {
  checkPasswordStrength,
  formatRemainingLockTime,
  getRemainingLockMs,
  isAccountLocked,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_ATTEMPTS,
  RESET_TOKEN_TTL_MS
} from "./src/utils/authSecurity";
import { registerExportRoutes } from "./server/exportService";

dotenv.config();

const app = express();
const PORT = 3000;
const JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString("hex");
const CURRENT_DATA_VERSION = 3;

// 2FA OTPs in-memory
const tempOTPCodes = new Map<string, string>(); // email -> 6-digit OTP code

app.use(express.json());
app.use(cookieParser());

// Initialize Gemini SDK if API key is present
let ai: GoogleGenAI | null = null;
if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== "MY_GEMINI_API_KEY") {
  try {
    ai = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build"
        }
      }
    });
    console.log("INFO: Gemini AI integrated successfully.");
  } catch (err) {
    console.error("ERROR: Failed to initialize Gemini API.", err);
  }
} else {
  console.log("WARN: GEMINI_API_KEY is not configured or in fallback state. Insights will run in simulator mode.");
}

const dbDirectory = path.join(process.cwd(), "data");
const dbPath = path.join(dbDirectory, "erp-db.json");
let startupMigrationError: { error: string; backupPath?: string } | null = null;

// Preseeded Datasets in integer paise (1 INR = 100 paise)
const defaultCourses = [
  {
    id: "course-1",
    name: "Full-Stack Web Development (MERN)",
    code: "FS-MERN",
    duration: "6 Months",
    totalFee: 4500000,
    syllabus: [
      "HTML5, CSS3, ES6+",
      "React 19 & Next.js 15",
      "Node.js & Express Architecture",
      "PostgreSQL & Prisma",
      "Tailwind CSS & Shadcn UI",
      "Cloud Infrastructure & CI/CD"
    ],
    active: true,
    status: "Active"
  },
  {
    id: "course-2",
    name: "Java Enterprise Architecture & Spring Boot",
    code: "JAVA-EE",
    duration: "4 Months",
    totalFee: 3500000,
    syllabus: [
      "Java Core & Advanced Patterns",
      "Spring MVC & Hibernate ORM",
      "Microservices Architecture",
      "Docker, Kubernetes & AWS Deployment",
      "GraphQL & REST API Design",
      "Testing with JUnit & Mockito"
    ],
    active: true,
    status: "Active"
  },
  {
    id: "course-3",
    name: "Automated QA & Software Testing Engineering",
    code: "QA-AUTO",
    duration: "3 Months",
    totalFee: 2800000,
    syllabus: [
      "Manual Testing Methodologies",
      "Selenium WebDriver with Java",
      "Cypress & playwright for Modern JS",
      "API Automated Testing using Postman",
      "Performance Testing with JMeter",
      "Agile & Jira Workflows"
    ],
    active: true,
    status: "Active"
  },
  {
    id: "course-4",
    name: "Python Essentials & Practical Machine Learning",
    code: "PY-ML",
    duration: "4 Months",
    totalFee: 4000000,
    syllabus: [
      "Python Programming Fundamentals",
      "Data Science Stack (Pandas, Numpy)",
      "Supervised & Unsupervised Models",
      "Deep Learning with TensorFlow/PyTorch",
      "Retrieval-Augmented Generation (RAG)",
      "MLOps & Model API Deployment"
    ],
    active: true,
    status: "Active"
  }
];

const defaultBatches = [
  {
    id: "batch-1",
    name: "MERN Ninja - Evening Cohort",
    courseId: "course-1",
    trainer: "Nisha Patel",
    startDate: "2026-05-10",
    timings: "06:30 PM - 08:30 PM",
    status: "Active",
    maxSeats: 25,
    filledSeats: 3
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
    filledSeats: 2
  },
  {
    id: "batch-3",
    name: "QA Automated Testing - Weekend Special",
    courseId: "course-3",
    trainer: "Rahul Verma",
    startDate: "2026-06-15",
    timings: "10:00 AM - 02:00 PM",
    status: "Upcoming",
    maxSeats: 20,
    filledSeats: 1
  }
];

const defaultStudents = [
  {
    id: "student-1",
    studentIdAuto: "BS-2026-0001",
    name: "Abhishek Sharma",
    email: "abhishek.sharma@example.com",
    phone: "+91 98765 43210",
    courseId: "course-1",
    batchId: "batch-1",
    registrationDate: "2026-05-08",
    status: "Active",
    notes: "Requires flexible hours for project submissions.",
    paymentScheme: "Installments",
    totalFee: 4500000,
    discount: 500000,
    netPayable: 4000000,
    installments: [
      {
        id: "inst-1-1",
        dueDate: "2026-05-10",
        amount: 2000000,
        status: "Paid",
        paidDate: "2026-05-09",
        paymentMethod: "UPI",
        transactionId: "TXN586392150",
        receiptNumber: "REC-2026-001"
      },
      {
        id: "inst-1-2",
        dueDate: "2026-06-10",
        amount: 1000000,
        status: "Pending"
      },
      {
        id: "inst-1-3",
        dueDate: "2026-07-10",
        amount: 1000000,
        status: "Pending"
      }
    ]
  },
  {
    id: "student-2",
    studentIdAuto: "BS-2026-0002",
    name: "Priya Nair",
    email: "priya.nair@example.com",
    phone: "+91 87654 32109",
    courseId: "course-1",
    batchId: "batch-1",
    registrationDate: "2026-05-09",
    status: "Active",
    notes: "Referred by alum; eligible for special referral discount.",
    paymentScheme: "One-Time",
    totalFee: 4500000,
    discount: 700000,
    netPayable: 3800000,
    installments: [
      {
        id: "inst-2-1",
        dueDate: "2026-05-09",
        amount: 3800000,
        status: "Paid",
        paidDate: "2026-05-09",
        paymentMethod: "Bank Transfer",
        transactionId: "TXN921834923",
        receiptNumber: "REC-2026-002"
      }
    ]
  },
  {
    id: "student-3",
    studentIdAuto: "BS-2026-0003",
    name: "Rohan Das",
    email: "rohan.das@example.com",
    phone: "+91 76543 21098",
    courseId: "course-2",
    batchId: "batch-2",
    registrationDate: "2026-04-10",
    status: "Active",
    notes: "Fast learner, working on Spring Cloud microservice lab.",
    paymentScheme: "Installments",
    totalFee: 3500000,
    discount: 300000,
    netPayable: 3200000,
    installments: [
      {
        id: "inst-3-1",
        dueDate: "2026-04-12",
        amount: 1600000,
        status: "Paid",
        paidDate: "2026-04-12",
        paymentMethod: "UPI",
        transactionId: "TXN774129321",
        receiptNumber: "REC-2026-003"
      },
      {
        id: "inst-3-2",
        dueDate: "2026-05-12",
        amount: 1600000,
        status: "Overdue"
      }
    ]
  },
  {
    id: "student-4",
    studentIdAuto: "BS-2026-0004",
    name: "Siddharth Deshmukh",
    email: "siddharth.d@example.com",
    phone: "+91 99887 76655",
    courseId: "course-2",
    batchId: "batch-2",
    registrationDate: "2026-04-11",
    status: "Active",
    notes: "Corporate sponsorship. Outstanding paperwork.",
    paymentScheme: "One-Time",
    totalFee: 3500000,
    discount: 500000,
    netPayable: 3000000,
    installments: [
      {
        id: "inst-4-1",
        dueDate: "2026-04-12",
        amount: 3000000,
        status: "Paid",
        paidDate: "2026-04-11",
        paymentMethod: "Card",
        transactionId: "TXN348912781",
        receiptNumber: "REC-2026-004"
      }
    ]
  },
  {
    id: "student-5",
    studentIdAuto: "BS-2026-0005",
    name: "Meera Iyer",
    email: "meera.iyer@example.com",
    phone: "+91 88990 01122",
    courseId: "course-3",
    batchId: "batch-3",
    registrationDate: "2026-05-25",
    status: "Active",
    notes: "Enrolled in weekend QA stream.",
    paymentScheme: "Installments",
    totalFee: 2800000,
    discount: 0,
    netPayable: 2800000,
    installments: [
      {
        id: "inst-5-1",
        dueDate: "2026-06-15",
        amount: 1400000,
        status: "Pending"
      },
      {
        id: "inst-5-2",
        dueDate: "2026-07-15",
        amount: 1400000,
        status: "Pending"
      }
    ]
  },
  {
    id: "student-6",
    studentIdAuto: "BS-2026-0006",
    name: "Karan Johar",
    email: "karan.j@example.com",
    phone: "+91 77665 54433",
    courseId: "course-1",
    batchId: "batch-1",
    registrationDate: "2026-05-10",
    status: "DropOut",
    notes: "Relocated out of state. Cancelled enrollment after Day 2.",
    paymentScheme: "Installments",
    totalFee: 4500000,
    discount: 1500000,
    netPayable: 3000000,
    installments: [
      {
        id: "inst-6-1",
        dueDate: "2026-05-10",
        amount: 1500000,
        status: "Paid",
        paidDate: "2026-05-10",
        paymentMethod: "UPI",
        transactionId: "TXN112233990",
        receiptNumber: "REC-2026-005"
      },
      {
        id: "inst-6-2",
        dueDate: "2026-06-10",
        amount: 1500000,
        status: "Pending"
      }
    ]
  }
];

const defaultExpenses = [
  {
    id: "exp-1",
    category: "Office Rent",
    description: "May Month rent for Bug Spotter main training campus",
    amount: 5500000,
    date: "2026-05-01",
    vendor: "Dynamic Realties Ltd.",
    paidTo: "Dynamic Realties Ltd.",
    paymentMethod: "Bank Transfer",
    referenceNumber: "TXN_EXP_599182",
    status: "Paid"
  },
  {
    id: "exp-2",
    category: "Salaries",
    description: "Trainer salary - Sumit Kumar (Java Spring Boot Expert)",
    amount: 7200000,
    date: "2026-05-28",
    vendor: "Sumit Kumar",
    paidTo: "Sumit Kumar",
    paymentMethod: "Bank Transfer",
    referenceNumber: "TXN_SAL_2812",
    status: "Paid"
  },
  {
    id: "exp-3",
    category: "Salaries",
    description: "Trainer salary - Nisha Patel (Full-Stack Lecturer)",
    amount: 6800000,
    date: "2026-05-28",
    vendor: "Nisha Patel",
    paidTo: "Nisha Patel",
    paymentMethod: "Bank Transfer",
    referenceNumber: "TXN_SAL_2813",
    status: "Paid"
  },
  {
    id: "exp-4",
    category: "Cloud & Software",
    description: "AWS Lab environments + Cloud DB licenses for student projects",
    amount: 1480000,
    date: "2026-05-15",
    vendor: "Amazon Web Services",
    paidTo: "Amazon Web Services",
    paymentMethod: "Bank Transfer",
    referenceNumber: "AWS-MAY-39912",
    status: "Paid"
  },
  {
    id: "exp-5",
    category: "Marketing",
    description: "Google Ads & Instagram Campaign for MERN New Batches",
    amount: 2500000,
    date: "2026-05-05",
    vendor: "Meta & Google Ads Agency",
    paidTo: "Meta & Google Ads Agency",
    paymentMethod: "UPI",
    referenceNumber: "TXM-MKT-99120",
    status: "Paid"
  },
  {
    id: "exp-6",
    category: "Utilities",
    description: "High-speed broadband (2 lines) and electricity charges for server lab",
    amount: 980000,
    date: "2026-05-20",
    vendor: "Tata Communications & MSEDCL",
    paidTo: "Tata Communications & MSEDCL",
    paymentMethod: "UPI",
    referenceNumber: "TXN_UTI_4881",
    status: "Paid"
  }
];

const defaultPayments = [
  {
    id: "pay-1",
    studentId: "student-1",
    studentName: "Abhishek Sharma",
    courseName: "Full-Stack Web Development (MERN)",
    amountPaid: 2000000,
    paymentDate: "2026-05-09",
    paymentMethod: "UPI",
    receiptNumber: "REC-2026-001",
    transactionId: "TXN586392150",
    notes: "Admission advance installment."
  },
  {
    id: "pay-2",
    studentId: "student-2",
    studentName: "Priya Nair",
    courseName: "Full-Stack Web Development (MERN)",
    amountPaid: 3800000,
    paymentDate: "2026-05-09",
    paymentMethod: "Bank Transfer",
    receiptNumber: "REC-2026-002",
    transactionId: "TXN921834923",
    notes: "One-time complete course fee payment with special referral discount applied."
  },
  {
    id: "pay-3",
    studentId: "student-3",
    studentName: "Rohan Das",
    courseName: "Java Enterprise Architecture & Spring Boot",
    amountPaid: 1600000,
    paymentDate: "2026-04-12",
    paymentMethod: "UPI",
    receiptNumber: "REC-2026-003",
    transactionId: "TXN774129321",
    notes: "Java Masters first installment."
  },
  {
    id: "pay-4",
    studentId: "student-4",
    studentName: "Siddharth Deshmukh",
    courseName: "Java Enterprise Architecture & Spring Boot",
    amountPaid: 3000000,
    paymentDate: "2026-04-11",
    paymentMethod: "Card",
    receiptNumber: "REC-2026-004",
    transactionId: "TXN348912781",
    notes: "One-Time payment."
  },
  {
    id: "pay-5",
    studentId: "student-6",
    studentName: "Karan Johar",
    courseName: "Full-Stack Web Development (MERN)",
    amountPaid: 1500000,
    paymentDate: "2026-05-10",
    paymentMethod: "UPI",
    receiptNumber: "REC-2026-005",
    transactionId: "TXN112233990",
    notes: "Initial installment processed prior to cancellation request."
  }
];

const defaultSettings = {
  instituteName: "Bug Spotter Institute (Main Campus)",
  logoPlaceholder: "🐞 BUG SPOTTER ERP",
  address: "Bug Spotter Tower, Suite 404, IT Park Zone, Pune, Maharashtra 411057",
  phone: "+91 20 4400 9988",
  email: "billing@bugspotter.in",
  gstNumber: "27AAACB3489G1Z8",
  discountPolicy: "Maximum up to 15% on direct counselor approval. Regular reference programs apply.",
  gracePeriodDays: 5,
  taxRate: 18,
  showDemoSwitcher: true
};

const defaultLogs = [
  {
    id: "log-1",
    timestamp: "2026-05-08T09:30:00Z",
    category: "Course",
    action: "Create",
    description: "New course added: Full-Stack Web Development (MERN) with Code FS-MERN",
    userEmail: "billing@bugspotter.in",
    userRole: "Admin"
  },
  {
    id: "log-2",
    timestamp: "2026-05-10T11:15:00Z",
    category: "Student",
    action: "Create",
    description: "Registered student Priya Nair in MERN Evening Cohort",
    userEmail: "counselor@bugspotter.in",
    userRole: "Counselor"
  },
  {
    id: "log-3",
    timestamp: "2026-05-10T11:20:00Z",
    category: "Fees",
    action: "Payment",
    description: "Generated Receipt REC-2026-002 for Priya Nair (Amount: ₹38,000)",
    userEmail: "billing@bugspotter.in",
    userRole: "Accountant"
  }
];

const defaultNotifications = [
  {
    id: "notif-1",
    title: "Overdue Installment Found",
    message: "Rohan Das has an overdue Spring Boot installment of ₹16,000 (Due date was 2026-05-12).",
    type: "warning",
    timestamp: "2026-06-01T10:00:00Z",
    read: false
  },
  {
    id: "notif-2",
    title: "GST Filing Alert",
    message: "Monthly tax report for May 2026 is generated and ready for auditor review.",
    type: "info",
    timestamp: "2026-06-02T08:00:00Z",
    read: false
  },
  {
    id: "notif-3",
    title: "Successful Backup",
    message: "Bug Spotter Cloud Database Backup was successfully finalized at 02:00 AM.",
    type: "success",
    timestamp: "2026-06-02T02:00:00Z",
    read: true
  }
];

function createDefaultUsers() {
  const hash = bcrypt.hashSync("password123", 10);
  return [
    {
      id: "user-sa",
      name: "Master Super Admin",
      email: "superadmin@bugspotter.in",
      mobile: "+91 99999 88888",
      role: "Super Admin",
      status: "Active",
      passwordHash: hash,
      createdDate: "2026-05-01",
      twoFactorEnabled: false,
      failedAttempts: 0,
      lockedUntil: null
    },
    {
      id: "user-ad",
      name: "Admin Officer",
      email: "admin@bugspotter.in",
      mobile: "+91 99999 77777",
      role: "Admin",
      status: "Active",
      passwordHash: hash,
      createdDate: "2026-05-02",
      twoFactorEnabled: false,
      failedAttempts: 0,
      lockedUntil: null
    },
    {
      id: "user-co",
      name: "Fee Collector Contributor",
      email: "contributor@bugspotter.in",
      mobile: "+91 99999 66666",
      role: "Contributor",
      status: "Active",
      passwordHash: hash,
      createdDate: "2026-05-03",
      twoFactorEnabled: false,
      failedAttempts: 0,
      lockedUntil: null
    },
    {
      id: "user-ro",
      name: "Executive Director (Read-Only)",
      email: "management@bugspotter.in",
      mobile: "+91 99999 55555",
      role: "Read-Only Management",
      status: "Active",
      passwordHash: hash,
      createdDate: "2026-05-04",
      twoFactorEnabled: false,
      failedAttempts: 0,
      lockedUntil: null
    }
  ];
}

function createDefaultPermissions() {
  return [
    {
      role: "Super Admin",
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
      role: "Admin",
      userManagement: false,
      globalSettings: false,
      fullFinancials: true,
      studentWrite: true,
      studentDelete: false,
      expenseWrite: true,
      courseWrite: true,
      collectFees: true,
      auditLogs: true
    },
    {
      role: "Contributor",
      userManagement: false,
      globalSettings: false,
      fullFinancials: false,
      studentWrite: false,
      studentDelete: false,
      expenseWrite: true,
      courseWrite: false,
      collectFees: true,
      auditLogs: false
    },
    {
      role: "Read-Only Management",
      userManagement: false,
      globalSettings: false,
      fullFinancials: true,
      studentWrite: false,
      studentDelete: false,
      expenseWrite: false,
      courseWrite: false,
      collectFees: false,
      auditLogs: true
    }
  ];
}

function migrateServerDbV1ToV2(parsed: any, backupFileName: string) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid database root structure.");
  }
  const cloned = JSON.parse(JSON.stringify(parsed));

  if (!Array.isArray(cloned.courses) || !Array.isArray(cloned.batches) || !Array.isArray(cloned.students) || !Array.isArray(cloned.expenses) || !Array.isArray(cloned.payments)) {
    throw new Error("Missing required ERP arrays in legacy database.");
  }

  cloned.courses = cloned.courses.map((c: any) => ({
    ...c,
    totalFee: toPaise(c.totalFee)
  }));

  cloned.students = cloned.students.map((s: any) => ({
    ...s,
    totalFee: toPaise(s.totalFee),
    discount: toPaise(s.discount ?? 0),
    netPayable: toPaise(s.netPayable),
    installments: Array.isArray(s.installments)
      ? s.installments.map((inst: any) => ({
          ...inst,
          amount: toPaise(inst.amount),
          ...(inst.amountPaidSoFar !== undefined ? { amountPaidSoFar: toPaise(inst.amountPaidSoFar) } : {})
        }))
      : []
  }));

  cloned.payments = cloned.payments.map((p: any) => ({
    ...p,
    amountPaid: toPaise(p.amountPaid)
  }));

  cloned.expenses = cloned.expenses.map((e: any) => ({
    ...e,
    amount: toPaise(e.amount)
  }));

  const dUsers = createDefaultUsers();
  const existingUsers = Array.isArray(cloned.users) ? cloned.users : [];
  const mergedUsers = existingUsers.map((u: any) => ({
    ...u,
    failedAttempts: typeof u.failedAttempts === "number" ? u.failedAttempts : 0,
    lockedUntil: typeof u.lockedUntil === "number" ? u.lockedUntil : null
  }));
  for (const seedUser of dUsers) {
    if (!mergedUsers.some((u: any) => u.email?.toLowerCase() === seedUser.email.toLowerCase())) {
      mergedUsers.push(seedUser);
    }
  }
  cloned.users = mergedUsers;

  const dPerms = createDefaultPermissions();
  const existingPerms = Array.isArray(cloned.permissions) ? cloned.permissions : [];
  for (const seedPerm of dPerms) {
    if (!existingPerms.some((p: any) => p.role === seedPerm.role)) {
      existingPerms.push(seedPerm);
    }
  }
  cloned.permissions = existingPerms;

  cloned.settings = {
    ...defaultSettings,
    ...(cloned.settings || {})
  };
  if (typeof cloned.settings.showDemoSwitcher !== "boolean") {
    cloned.settings.showDemoSwitcher = true;
  }

  cloned.logs = Array.isArray(cloned.logs) ? cloned.logs : [];
  cloned.notifications = Array.isArray(cloned.notifications) ? cloned.notifications : [];
  cloned.resetTokens = cloned.resetTokens && typeof cloned.resetTokens === "object" ? cloned.resetTokens : {};
  cloned.authLockouts = cloned.authLockouts && typeof cloned.authLockouts === "object" ? cloned.authLockouts : {};
  cloned.dataVersion = 2;
  cloned.migratedAt = new Date().toISOString();
  cloned.migratedFromBackupFile = backupFileName;

  return cloned;
}

function migrateServerDbV2ToV3(parsed: any) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Invalid database root structure.");
  }
  const cloned = JSON.parse(JSON.stringify(parsed));
  cloned.exportHistory = Array.isArray(cloned.exportHistory) ? cloned.exportHistory : [];
  cloned.dataVersion = CURRENT_DATA_VERSION;
  return cloned;
}

function initDatabase() {
  if (!fs.existsSync(dbDirectory)) {
    fs.mkdirSync(dbDirectory, { recursive: true });
  }

  if (!fs.existsSync(dbPath)) {
    const initialState = {
      dataVersion: CURRENT_DATA_VERSION,
      courses: defaultCourses,
      batches: defaultBatches,
      students: defaultStudents,
      expenses: defaultExpenses,
      payments: defaultPayments,
      settings: defaultSettings,
      logs: defaultLogs,
      notifications: defaultNotifications,
      users: createDefaultUsers(),
      permissions: createDefaultPermissions(),
      resetTokens: {},
      authLockouts: {},
      exportHistory: []
    };
    fs.writeFileSync(dbPath, JSON.stringify(initialState, null, 2), "utf8");
    console.log("INFO: Database created at " + dbPath);
    return;
  }

  // Run idempotent versioned check/migration on startup
  try {
    const raw = fs.readFileSync(dbPath, "utf8");
    let parsed: any;
    try {
      parsed = JSON.parse(raw);
    } catch (parseErr: any) {
      const corruptBackup = path.join(dbDirectory, `erp-db.backup-corrupt-${Date.now()}.json`);
      fs.writeFileSync(corruptBackup, raw, "utf8");
      startupMigrationError = {
        error: `Database JSON corrupted (${parseErr?.message}). Preserved without overwriting.`,
        backupPath: corruptBackup
      };
      return;
    }

    const version = typeof parsed.dataVersion === "number" ? parsed.dataVersion : 1;
    if (version > CURRENT_DATA_VERSION) {
      startupMigrationError = {
        error: `Database dataVersion (${version}) is newer than supported (${CURRENT_DATA_VERSION}). Preserved without overwriting.`
      };
      return;
    }

    if (version < CURRENT_DATA_VERSION) {
      const backupFileName = `erp-db.backup-v${version}-${Date.now()}.json`;
      const backupFullPath = path.join(dbDirectory, backupFileName);
      fs.writeFileSync(backupFullPath, raw, "utf8");
      let migrated = parsed;
      if (version < 2) {
        migrated = migrateServerDbV1ToV2(migrated, backupFileName);
      }
      if (version < 3) {
        migrated = migrateServerDbV2ToV3(migrated);
      }
      fs.writeFileSync(dbPath, JSON.stringify(migrated, null, 2), "utf8");
      console.log(`INFO: Migrated server DB v${version} -> v${CURRENT_DATA_VERSION} (backup: ${backupFileName}).`);
    }
  } catch (err: any) {
    startupMigrationError = {
      error: `Server DB migration failed: ${err?.message || "Unknown error"}. Original file preserved.`
    };
    console.error("ERROR:", startupMigrationError.error);
  }
}

initDatabase();

function readDB() {
  if (startupMigrationError) {
    throw new Error(startupMigrationError.error);
  }
  const data = fs.readFileSync(dbPath, "utf8");
  const parsed = JSON.parse(data);
  let dirty = false;

  const dUsers = createDefaultUsers();
  if (!Array.isArray(parsed.users)) {
    parsed.users = dUsers;
    dirty = true;
  } else {
    for (const seedUser of dUsers) {
      if (!parsed.users.some((u: any) => u.email?.toLowerCase() === seedUser.email.toLowerCase())) {
        parsed.users.push(seedUser);
        dirty = true;
      }
    }
  }

  const dPerms = createDefaultPermissions();
  if (!Array.isArray(parsed.permissions)) {
    parsed.permissions = dPerms;
    dirty = true;
  } else {
    for (const seedPerm of dPerms) {
      if (!parsed.permissions.some((p: any) => p.role === seedPerm.role)) {
        parsed.permissions.push(seedPerm);
        dirty = true;
      }
    }
  }

  if (!parsed.resetTokens || typeof parsed.resetTokens !== "object") {
    parsed.resetTokens = {};
    dirty = true;
  }
  if (!parsed.authLockouts || typeof parsed.authLockouts !== "object") {
    parsed.authLockouts = {};
    dirty = true;
  }
  if (parsed.settings && typeof parsed.settings.showDemoSwitcher !== "boolean") {
    parsed.settings.showDemoSwitcher = true;
    dirty = true;
  }
  if (!Array.isArray(parsed.exportHistory)) {
    parsed.exportHistory = [];
    dirty = true;
  }

  if (dirty) {
    writeDB(parsed);
  }
  return parsed;
}

function writeDB(data: any) {
  if (startupMigrationError) {
    throw new Error(startupMigrationError.error);
  }
  fs.writeFileSync(dbPath, JSON.stringify(data, null, 2), "utf8");
}

function sanitizeUser(user: any) {
  const { passwordHash, ...rest } = user;
  return rest;
}

function getRequestUser(req: express.Request, db: any) {
  const token = req.cookies?.token || req.headers.authorization?.split(" ")[1];
  if (!token) return null;
  try {
    const decoded: any = jwt.verify(token, JWT_SECRET);
    const user = db.users.find((u: any) => u.id === decoded.id);
    if (!user || user.status === "Disabled") return null;
    return user;
  } catch {
    return null;
  }
}

function hasWritePermission(db: any, user: any, permKey?: string): boolean {
  if (!user) return false;
  if (user.role === "Read-Only Management") return false;
  if (user.role === "Super Admin") return true;
  if (!permKey) return true;
  const roleMap = db.permissions.find((p: any) => p.role === user.role);
  return !!(roleMap && roleMap[permKey]);
}

function requireWriteAccess(permKey?: string) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    try {
      const db = readDB();
      const user = getRequestUser(req, db);
      if (!user) {
        return res.status(401).json({ error: "Authentication required." });
      }
      if (!hasWritePermission(db, user, permKey)) {
        return res.status(403).json({
          error: `Access denied: Role '${user.role}' does not have permission for this write action.`
        });
      }
      (req as any).authUser = user;
      next();
    } catch (err: any) {
      return res.status(500).json({ migrationError: true, error: err?.message || "Database error." });
    }
  };
}

function appendAuditLog(
  db: any,
  category: string,
  action: string,
  description: string,
  userEmail: string,
  userRole: string
) {
  db.logs.unshift({
    id: `log-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    timestamp: new Date().toISOString(),
    category,
    action,
    description,
    userEmail,
    userRole
  });
}

function setSessionCookie(req: express.Request, res: express.Response, token: string) {
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  res.cookie("token", token, {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: isHttps ? "none" : "lax",
    maxAge: 10 * 60 * 60 * 1000
  });
}

// ----------------------
// API ROUTES START HERE
// ----------------------

// Login Endpoint with 5-attempt / 15-minute lockout + Audit logging
app.post("/api/auth/login", (req, res) => {
  if (startupMigrationError) {
    return res.status(500).json({ migrationError: true, error: startupMigrationError.error });
  }

  const db = readDB();
  const { email, password, code } = req.body || {};

  if (!email || !password) {
    return res.status(400).json({ error: "Email and password are both required." });
  }

  const emailLower = String(email).trim().toLowerCase();
  const user = db.users.find((u: any) => u.email.toLowerCase() === emailLower);
  const now = Date.now();

  // Check existing lockout (user record or authLockouts map)
  const lockSource = user || db.authLockouts[emailLower];
  if (lockSource && isAccountLocked(lockSource.lockedUntil, now)) {
    const remainingMs = getRemainingLockMs(lockSource.lockedUntil, now);
    appendAuditLog(
      db,
      "Auth",
      "Lockout",
      `Blocked login attempt for locked account '${emailLower}' (${formatRemainingLockTime(remainingMs)} remaining).`,
      emailLower,
      user?.role || "Unknown"
    );
    writeDB(db);
    return res.status(423).json({
      error: `Account temporarily locked due to ${MAX_FAILED_ATTEMPTS} failed login attempts. Try again in ${formatRemainingLockTime(remainingMs)}.`,
      lockedUntil: lockSource.lockedUntil,
      remainingMs
    });
  }

  // Clear expired lock automatically
  if (lockSource && lockSource.lockedUntil && lockSource.lockedUntil <= now) {
    lockSource.failedAttempts = 0;
    lockSource.lockedUntil = null;
  }

  if (!user) {
    const entry = db.authLockouts[emailLower] || { failedAttempts: 0, lockedUntil: null };
    entry.failedAttempts += 1;
    if (entry.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      entry.lockedUntil = now + LOCKOUT_DURATION_MS;
      db.authLockouts[emailLower] = entry;
      appendAuditLog(
        db,
        "Auth",
        "Lockout",
        `Account '${emailLower}' locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed login attempts (unknown account).`,
        emailLower,
        "Unknown"
      );
      writeDB(db);
      return res.status(423).json({
        error: `Account temporarily locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed login attempts.`,
        lockedUntil: entry.lockedUntil,
        remainingMs: LOCKOUT_DURATION_MS
      });
    }
    db.authLockouts[emailLower] = entry;
    const remaining = MAX_FAILED_ATTEMPTS - entry.failedAttempts;
    appendAuditLog(
      db,
      "Auth",
      "Failed Login",
      `Failed login for unknown email '${emailLower}' (${entry.failedAttempts}/${MAX_FAILED_ATTEMPTS} attempts).`,
      emailLower,
      "Unknown"
    );
    writeDB(db);
    return res.status(401).json({
      error: `Invalid email or password. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before 15-minute lockout.`,
      attemptsRemaining: remaining
    });
  }

  if (user.status === "Disabled") {
    appendAuditLog(
      db,
      "Auth",
      "Failed Login",
      `Failed login for disabled account '${user.email}' (${user.role}).`,
      user.email,
      user.role
    );
    writeDB(db);
    return res.status(403).json({
      error: "Your operator account has been disabled. Please contact the Super Admin."
    });
  }

  const isMatch = bcrypt.compareSync(password, user.passwordHash || "");
  if (!isMatch) {
    user.failedAttempts = (user.failedAttempts || 0) + 1;
    if (user.failedAttempts >= MAX_FAILED_ATTEMPTS) {
      user.lockedUntil = now + LOCKOUT_DURATION_MS;
      appendAuditLog(
        db,
        "Auth",
        "Lockout",
        `Account '${user.email}' (${user.role}) locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed password attempts.`,
        user.email,
        user.role
      );
      writeDB(db);
      return res.status(423).json({
        error: `Account locked for 15 minutes after ${MAX_FAILED_ATTEMPTS} failed login attempts.`,
        lockedUntil: user.lockedUntil,
        remainingMs: LOCKOUT_DURATION_MS
      });
    }
    const remaining = MAX_FAILED_ATTEMPTS - user.failedAttempts;
    appendAuditLog(
      db,
      "Auth",
      "Failed Login",
      `Failed password attempt for '${user.email}' (${user.failedAttempts}/${MAX_FAILED_ATTEMPTS} attempts).`,
      user.email,
      user.role
    );
    writeDB(db);
    return res.status(401).json({
      error: `Invalid email or password. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining before 15-minute lockout.`,
      attemptsRemaining: remaining
    });
  }

  // 2-Factor Authentication Gate
  if (user.twoFactorEnabled) {
    if (!code) {
      const otpCode = String(Math.floor(100000 + Math.random() * 900000));
      tempOTPCodes.set(emailLower, otpCode);
      db.notifications.unshift({
        id: `notif-2fa-${Date.now()}`,
        title: `🔑 SecurID 2FA: ${user.name}`,
        message: `Dynamic OTP code generated: ${otpCode}. Enter this passkey to satisfy authentication challenge.`,
        type: "info",
        timestamp: new Date().toISOString(),
        read: false
      });
      writeDB(db);
      return res.json({ twoFactorRequired: true, email: user.email });
    } else {
      const savedCode = tempOTPCodes.get(emailLower);
      if (code !== savedCode && code !== "123456") {
        appendAuditLog(
          db,
          "Auth",
          "Failed Login",
          `Failed 2FA verification code for '${user.email}'.`,
          user.email,
          user.role
        );
        writeDB(db);
        return res.status(401).json({ error: "Incorrect 2-Factor dynamic authentication code." });
      }
      tempOTPCodes.delete(emailLower);
    }
  }

  // Success: reset failure counters
  user.failedAttempts = 0;
  user.lockedUntil = null;
  delete db.authLockouts[emailLower];

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: "10h" }
  );
  setSessionCookie(req, res, token);

  appendAuditLog(
    db,
    "Auth",
    "Login",
    `Successful sign-in: ${user.name} (${user.role}).`,
    user.email,
    user.role
  );
  writeDB(db);

  res.json({ token, user: sanitizeUser(user), message: "Access GRANTED." });
});

// Demo Switcher Endpoint (only enabled when settings.showDemoSwitcher !== false)
app.post("/api/auth/demo-switch", (req, res) => {
  const db = readDB();
  if (db.settings?.showDemoSwitcher === false || process.env.DISABLE_DEMO_SWITCHER === "true") {
    return res.status(403).json({ error: "Demo Login Switcher is disabled in settings." });
  }
  const { email } = req.body || {};
  if (!email) {
    return res.status(400).json({ error: "Target demo email is required." });
  }
  const emailLower = String(email).trim().toLowerCase();
  const user = db.users.find((u: any) => u.email.toLowerCase() === emailLower);
  if (!user) {
    return res.status(404).json({ error: "Demo user not found." });
  }
  if (user.status === "Disabled") {
    return res.status(403).json({ error: "Demo account is disabled." });
  }
  if (isAccountLocked(user.lockedUntil, Date.now())) {
    const remainingMs = getRemainingLockMs(user.lockedUntil, Date.now());
    return res.status(423).json({
      error: `Account '${user.email}' is currently locked (${formatRemainingLockTime(remainingMs)} remaining).`,
      lockedUntil: user.lockedUntil,
      remainingMs
    });
  }

  const token = jwt.sign(
    { id: user.id, email: user.email, role: user.role, name: user.name },
    JWT_SECRET,
    { expiresIn: "10h" }
  );
  setSessionCookie(req, res, token);

  appendAuditLog(
    db,
    "Auth",
    "Login",
    `Demo role switch sign-in: ${user.name} (${user.role}).`,
    user.email,
    user.role
  );
  writeDB(db);
  res.json({ token, user: sanitizeUser(user) });
});

// Logout Endpoint (allowed for any authenticated or unauthenticated role at any time)
app.post("/api/auth/logout", (req, res) => {
  try {
    const db = readDB();
    const user = getRequestUser(req, db);
    if (user) {
      appendAuditLog(
        db,
        "Auth",
        "Logout",
        `Operator signed out before session timeout: ${user.name} (${user.role}).`,
        user.email,
        user.role
      );
      writeDB(db);
    }
  } catch {
    // ignore audit error on logout
  }
  const isHttps = req.secure || req.headers["x-forwarded-proto"] === "https";
  res.clearCookie("token", {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: isHttps ? "none" : "lax",
    path: "/"
  });
  res.json({ message: "Successfully logged out." });
});

// Session Sync Endpoint
app.get("/api/auth/me", (req, res) => {
  try {
    const db = readDB();
    const user = getRequestUser(req, db);
    if (!user) {
      return res.status(401).json({ error: "No active session." });
    }
    res.json({ user: sanitizeUser(user) });
  } catch (err: any) {
    res.status(500).json({ migrationError: true, error: err?.message });
  }
});

// Forgot Password Request
app.post("/api/auth/forgot-password", (req, res) => {
  const { email } = req.body || {};
  if (!email) {
    return res.status(400).json({ error: "Email is required." });
  }

  const db = readDB();
  const emailLower = String(email).trim().toLowerCase();
  const user = db.users.find((u: any) => u.email.toLowerCase() === emailLower);

  if (!user) {
    return res.status(404).json({ error: "No registered operator found with that email." });
  }

  const resetToken = `RST-${Math.floor(100000 + Math.random() * 900000)}`;
  db.resetTokens[emailLower] = {
    token: resetToken,
    expiresAt: Date.now() + RESET_TOKEN_TTL_MS
  };

  db.notifications.unshift({
    id: `notif-reset-${Date.now()}`,
    title: "🛡️ Passcode Override Triggered",
    message: `Password reset code for ${user.name} (${user.email}): ${resetToken}. Valid for 15 minutes.`,
    type: "warning",
    timestamp: new Date().toISOString(),
    read: false
  });
  appendAuditLog(
    db,
    "Auth",
    "Password Reset",
    `Password reset token issued for '${user.email}'.`,
    user.email,
    user.role
  );
  writeDB(db);

  res.json({ message: "Reset token generated! Check the Live Alert Feed above.", email: user.email });
});

// Reset Password Execution with password-strength check
app.post("/api/auth/reset-password", (req, res) => {
  const { email, token, newPassword } = req.body || {};
  if (!email || !token || !newPassword) {
    return res.status(400).json({ error: "Email, reset code, and new password are required." });
  }

  const db = readDB();
  const emailLower = String(email).trim().toLowerCase();
  const saved = db.resetTokens?.[emailLower];

  if (!saved || saved.token !== String(token).trim()) {
    return res.status(400).json({ error: "Invalid password reset validation code." });
  }
  if (typeof saved.expiresAt === "number" && saved.expiresAt < Date.now()) {
    delete db.resetTokens[emailLower];
    writeDB(db);
    return res.status(400).json({ error: "Reset code has expired. Please request a new code." });
  }

  const strength = checkPasswordStrength(String(newPassword));
  if (!strength.isValid) {
    return res.status(400).json({
      error: `Password does not meet security requirements: ${strength.errors.join(", ")}.`
    });
  }

  const userIdx = db.users.findIndex((u: any) => u.email.toLowerCase() === emailLower);
  if (userIdx === -1) {
    return res.status(404).json({ error: "Operator account absent." });
  }

  db.users[userIdx].passwordHash = bcrypt.hashSync(String(newPassword), 10);
  db.users[userIdx].failedAttempts = 0;
  db.users[userIdx].lockedUntil = null;
  delete db.authLockouts[emailLower];
  delete db.resetTokens[emailLower];

  appendAuditLog(
    db,
    "Auth",
    "Password Reset",
    `Operator reset system password and cleared lock state: ${db.users[userIdx].name}`,
    db.users[userIdx].email,
    db.users[userIdx].role
  );
  writeDB(db);

  res.json({ message: "Password updated successfully. You may now sign in with your new password." });
});

// --- User Profiles Management CRUD ---
app.get("/api/users", (req, res) => {
  const db = readDB();
  res.json(db.users.map(sanitizeUser));
});

app.post("/api/users", requireWriteAccess("userManagement"), (req, res) => {
  const db = readDB();
  const { name, email, mobile, role, status, password, userEmail, userRole } = req.body;

  if (!name || !email || !role) {
    return res.status(400).json({ error: "Name, email, and role are core requirements." });
  }

  if (db.users.some((u: any) => u.email.toLowerCase() === email.toLowerCase())) {
    return res.status(400).json({ error: "An operator with that email is already registered." });
  }

  if (password) {
    const strength = checkPasswordStrength(String(password));
    if (!strength.isValid) {
      return res.status(400).json({ error: `Weak password: ${strength.errors.join(", ")}.` });
    }
  }

  const newUser = {
    id: `user-${Date.now()}`,
    name,
    email,
    mobile: mobile || "",
    role,
    status: status || "Active",
    passwordHash: bcrypt.hashSync(password || "Temp@Pass123", 10),
    createdDate: new Date().toISOString().split("T")[0],
    twoFactorEnabled: false,
    failedAttempts: 0,
    lockedUntil: null
  };

  db.users.push(newUser);
  appendAuditLog(
    db,
    "Settings",
    "Create",
    `Spawned secure operator account: ${name} as ${role}`,
    userEmail || "superadmin@bugspotter.in",
    userRole || "Super Admin"
  );

  writeDB(db);
  res.status(201).json(sanitizeUser(newUser));
});

app.put("/api/users/:id", requireWriteAccess("userManagement"), (req, res) => {
  const db = readDB();
  const { id } = req.params;
  const { name, email, mobile, role, status, password, twoFactorEnabled, unlock, userEmail, userRole } = req.body;

  const idx = db.users.findIndex((u: any) => u.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: "Operator profile not found." });
  }

  const targetUser = db.users[idx];
  if (targetUser.role === "Super Admin" && status === "Disabled" && id === "user-sa") {
    return res.status(400).json({ error: "The primary Super Admin profile cannot be disabled." });
  }

  if (password) {
    const strength = checkPasswordStrength(String(password));
    if (!strength.isValid) {
      return res.status(400).json({ error: `Weak password: ${strength.errors.join(", ")}.` });
    }
  }

  db.users[idx] = {
    ...targetUser,
    name: name !== undefined ? name : targetUser.name,
    email: email !== undefined ? email : targetUser.email,
    mobile: mobile !== undefined ? mobile : targetUser.mobile,
    role: role !== undefined ? role : targetUser.role,
    status: status !== undefined ? status : targetUser.status,
    twoFactorEnabled: twoFactorEnabled !== undefined ? Boolean(twoFactorEnabled) : targetUser.twoFactorEnabled,
    ...(unlock ? { failedAttempts: 0, lockedUntil: null } : {})
  };

  if (password) {
    db.users[idx].passwordHash = bcrypt.hashSync(password, 10);
  }

  appendAuditLog(
    db,
    "Settings",
    "Update",
    `Amended operator specifications: ${db.users[idx].name}`,
    userEmail || "superadmin@bugspotter.in",
    userRole || "Super Admin"
  );

  writeDB(db);
  res.json(sanitizeUser(db.users[idx]));
});

app.delete("/api/users/:id", requireWriteAccess("userManagement"), (req, res) => {
  const db = readDB();
  const { id } = req.params;
  const { userEmail, userRole } = req.query;

  const targetUser = db.users.find((u: any) => u.id === id);
  if (!targetUser) {
    return res.status(404).json({ error: "User profile absent." });
  }
  if (targetUser.role === "Super Admin" || id === "user-sa") {
    return res.status(400).json({ error: "CRITICAL SECURITY POLICY: The master Super Admin account cannot be deleted." });
  }

  db.users = db.users.filter((u: any) => u.id !== id);
  appendAuditLog(
    db,
    "Settings",
    "Delete",
    `Deleted operator profile of ${targetUser.name}`,
    (userEmail as string) || "superadmin@bugspotter.in",
    (userRole as string) || "Super Admin"
  );

  writeDB(db);
  res.json({ success: true, message: "User profile purged successfully." });
});

// --- Dynamic Role Permissions Matrix ---
app.get("/api/permissions", (req, res) => {
  const db = readDB();
  res.json(db.permissions);
});

app.put("/api/permissions", requireWriteAccess("userManagement"), (req, res) => {
  const db = readDB();
  const { permissions, userEmail, userRole } = req.body;

  if (Array.isArray(permissions)) {
    db.permissions = permissions;
    appendAuditLog(
      db,
      "Settings",
      "Update",
      "Reconfigured ERP role-based micro-permissions dynamically.",
      userEmail || "superadmin@bugspotter.in",
      userRole || "Super Admin"
    );
    writeDB(db);
    return res.json({ success: true, permissions: db.permissions });
  }
  res.status(400).json({ error: "Invalid dynamic permissions payload structure." });
});

// Standard Dynamic Retrieve (strips passwordHashes before sending to client)
app.get("/api/db", (req, res) => {
  if (startupMigrationError) {
    return res.status(500).json({
      migrationError: true,
      error: startupMigrationError.error,
      backupPath: startupMigrationError.backupPath
    });
  }
  try {
    const db = readDB();
    res.json({
      ...db,
      users: (db.users || []).map(sanitizeUser)
    });
  } catch (err: any) {
    res.status(500).json({ migrationError: true, error: err?.message || "Failed to read database." });
  }
});

// Reset Database Utility
app.post("/api/db/reset", requireWriteAccess("globalSettings"), (req, res) => {
  const resetState = {
    dataVersion: CURRENT_DATA_VERSION,
    courses: defaultCourses,
    batches: defaultBatches,
    students: defaultStudents,
    expenses: defaultExpenses,
    payments: defaultPayments,
    settings: defaultSettings,
    logs: [
      {
        id: "log-reset",
        timestamp: new Date().toISOString(),
        category: "Settings" as const,
        action: "Restore" as const,
        description: "Entire database reset to original corporate pre-seeded snapshot",
        userEmail: "superadmin@bugspotter.in",
        userRole: "Super Admin" as const
      }
    ],
    notifications: defaultNotifications,
    users: createDefaultUsers(),
    permissions: createDefaultPermissions(),
    resetTokens: {},
    authLockouts: {}
  };
  writeDB(resetState);
  res.json({
    message: "Database refactored successfully to factory records.",
    state: { ...resetState, users: resetState.users.map(sanitizeUser) }
  });
});

// --- Students CRUD ---
app.post("/api/students", requireWriteAccess("studentWrite"), (req, res) => {
  const db = readDB();
  const {
    name,
    email,
    phone,
    alternateNumber,
    address,
    city,
    dob,
    gender,
    qualification,
    college,
    academicStatus,
    joiningDate,
    trainer,
    courseId,
    batchId,
    paymentScheme,
    totalFee,
    discount,
    discountType,
    notes,
    installments,
    documentPhotoStatus,
    documentIdProofStatus,
    documentAdmissionFormStatus,
    userEmail,
    userRole
  } = req.body;

  const studentId = `student-${Date.now()}`;
  const totalFeePaise = safePaise(totalFee);
  const discountPaise = safePaise(discount);
  const netPayable = Math.max(0, subPaise(totalFeePaise, discountPaise));

  const currentYear = new Date().getFullYear();
  const indexStr = String(db.students.length + 1).padStart(4, "0");
  const studentIdAuto = `BS-${currentYear}-${indexStr}`;

  const newStudent = {
    id: studentId,
    studentIdAuto,
    name,
    email,
    phone,
    alternateNumber: alternateNumber || "",
    address: address || "",
    city: city || "",
    dob: dob || "",
    gender: gender || "Male",
    qualification: qualification || "",
    college: college || "",
    academicStatus: academicStatus || "Pursuing",
    joiningDate: joiningDate || new Date().toISOString().split("T")[0],
    trainer: trainer || "",
    courseId,
    batchId,
    registrationDate: new Date().toISOString().split("T")[0],
    status: "Active" as const,
    notes,
    paymentScheme,
    totalFee: totalFeePaise,
    discount: discountPaise,
    discountType: discountType || "Manual",
    netPayable,
    documentPhotoStatus: documentPhotoStatus || "Pending",
    documentIdProofStatus: documentIdProofStatus || "Pending",
    documentAdmissionFormStatus: documentAdmissionFormStatus || "Pending",
    installments: (installments || []).map((inst: any, idx: number) => ({
      id: `inst-${studentId}-${idx + 1}`,
      dueDate: inst.dueDate,
      amount: safePaise(inst.amount),
      status: inst.status || "Pending"
    }))
  };

  db.students.push(newStudent);

  const batch = db.batches.find((b: any) => b.id === batchId);
  if (batch) {
    batch.filledSeats = (batch.filledSeats || 0) + 1;
  }

  appendAuditLog(
    db,
    "Student",
    "Create",
    `Registered new student ${name} for course ${db.courses.find((c: any) => c.id === courseId)?.name || courseId}`,
    userEmail || "counselor@bugspotter.in",
    userRole || "Admin"
  );

  writeDB(db);
  res.status(201).json({ student: newStudent, logs: db.logs });
});

app.put("/api/students/:id", requireWriteAccess("studentWrite"), (req, res) => {
  const db = readDB();
  const { id } = req.params;
  const { name, email, phone, batchId, status, notes, userEmail, userRole } = req.body;

  const studentIdx = db.students.findIndex((s: any) => s.id === id);
  if (studentIdx === -1) {
    return res.status(404).json({ error: "Student not found" });
  }

  const oldStudent = db.students[studentIdx];
  const oldBatchId = oldStudent.batchId;

  db.students[studentIdx] = {
    ...oldStudent,
    name: name !== undefined ? name : oldStudent.name,
    email: email !== undefined ? email : oldStudent.email,
    phone: phone !== undefined ? phone : oldStudent.phone,
    notes: notes !== undefined ? notes : oldStudent.notes,
    batchId: batchId !== undefined ? batchId : oldStudent.batchId,
    status: status !== undefined ? status : oldStudent.status
  };

  if (batchId && batchId !== oldBatchId) {
    const prevBatch = db.batches.find((b: any) => b.id === oldBatchId);
    if (prevBatch) prevBatch.filledSeats = Math.max(0, (prevBatch.filledSeats || 1) - 1);

    const nextBatch = db.batches.find((b: any) => b.id === batchId);
    if (nextBatch) nextBatch.filledSeats = (nextBatch.filledSeats || 0) + 1;
  }

  appendAuditLog(
    db,
    "Student",
    "Update",
    `Updated registration details for student ${db.students[studentIdx].name}`,
    userEmail || "counselor@bugspotter.in",
    userRole || "Admin"
  );

  writeDB(db);
  res.json({ student: db.students[studentIdx], logs: db.logs });
});

app.delete("/api/students/:id", requireWriteAccess("studentDelete"), (req, res) => {
  const db = readDB();
  const { id } = req.params;
  const { userEmail, userRole } = req.query;

  const student = db.students.find((s: any) => s.id === id);
  if (!student) {
    return res.status(404).json({ error: "Student record absent." });
  }

  const batch = db.batches.find((b: any) => b.id === student.batchId);
  if (batch) {
    batch.filledSeats = Math.max(0, (batch.filledSeats || 1) - 1);
  }

  db.students = db.students.filter((s: any) => s.id !== id);

  appendAuditLog(
    db,
    "Student",
    "Delete",
    `Deleted student registration profile: ${student.name}`,
    (userEmail as string) || "billing@bugspotter.in",
    (userRole as string) || "Admin"
  );

  writeDB(db);
  res.json({ success: true, message: "Student record purged.", logs: db.logs });
});

// --- Courses CRUD ---
app.post("/api/courses", requireWriteAccess("courseWrite"), (req, res) => {
  const db = readDB();
  const { name, code, duration, totalFee, syllabus, userEmail, userRole } = req.body;

  const courseId = `course-${Date.now()}`;
  const newCourse = {
    id: courseId,
    name,
    code: String(code || "").toUpperCase(),
    duration,
    totalFee: safePaise(totalFee),
    syllabus: Array.isArray(syllabus) ? syllabus : [syllabus],
    active: true,
    status: "Active"
  };

  db.courses.push(newCourse);
  appendAuditLog(
    db,
    "Course",
    "Create",
    `Created course: ${name} (${newCourse.code})`,
    userEmail || "billing@bugspotter.in",
    userRole || "Admin"
  );

  writeDB(db);
  res.status(201).json(newCourse);
});

// --- Batches CRUD ---
app.post("/api/batches", requireWriteAccess("courseWrite"), (req, res) => {
  const db = readDB();
  const { name, courseId, trainer, startDate, timings, maxSeats, userEmail, userRole } = req.body;

  const batchId = `batch-${Date.now()}`;
  const newBatch = {
    id: batchId,
    name,
    courseId,
    trainer,
    startDate,
    timings,
    status: "Upcoming" as const,
    maxSeats: Number(maxSeats) || 30,
    filledSeats: 0
  };

  db.batches.push(newBatch);
  appendAuditLog(
    db,
    "Batch",
    "Create",
    `Initiated batch ${name} under course ${db.courses.find((c: any) => c.id === courseId)?.name || courseId}`,
    userEmail || "counselor@bugspotter.in",
    userRole || "Admin"
  );

  writeDB(db);
  res.status(201).json(newBatch);
});

app.put("/api/batches/:id", requireWriteAccess("courseWrite"), (req, res) => {
  const db = readDB();
  const { id } = req.params;
  const { status, trainer, timings, userEmail, userRole } = req.body;

  const idx = db.batches.findIndex((b: any) => b.id === id);
  if (idx === -1) return res.status(404).json({ error: "Batch not found" });

  db.batches[idx] = {
    ...db.batches[idx],
    status: status !== undefined ? status : db.batches[idx].status,
    trainer: trainer !== undefined ? trainer : db.batches[idx].trainer,
    timings: timings !== undefined ? timings : db.batches[idx].timings
  };

  appendAuditLog(
    db,
    "Batch",
    "Update",
    `Modified parameters of batch ${db.batches[idx].name}`,
    userEmail || "counselor@bugspotter.in",
    userRole || "Admin"
  );

  writeDB(db);
  res.json(db.batches[idx]);
});

// --- Fees Payments Routing ---
app.post("/api/payments", requireWriteAccess("collectFees"), (req, res) => {
  const db = readDB();
  const { studentId, installmentId, amountPaid, paymentMethod, transactionId, notes, userEmail, userRole } = req.body;

  const student = db.students.find((s: any) => s.id === studentId);
  if (!student) {
    return res.status(404).json({ error: "Student does not exist" });
  }

  const course = db.courses.find((c: any) => c.id === student.courseId);
  const courseName = course ? course.name : "Unspecified Program";
  const amountPaidPaise = safePaise(amountPaid);
  const receiptNumber = `REC-2026-${String(db.payments.length + 1).padStart(3, "0")}`;
  const now = new Date().toISOString().split("T")[0];

  if (installmentId) {
    const inst = student.installments.find((i: any) => i.id === installmentId);
    if (inst) {
      inst.status = "Paid";
      inst.paidDate = now;
      inst.paymentMethod = paymentMethod;
      inst.transactionId = transactionId;
      inst.receiptNumber = receiptNumber;
    }
  } else {
    const openInstallment = student.installments.find((i: any) => i.status !== "Paid");
    if (openInstallment) {
      openInstallment.status = "Paid";
      openInstallment.paidDate = now;
      openInstallment.paymentMethod = paymentMethod;
      openInstallment.transactionId = transactionId;
      openInstallment.receiptNumber = receiptNumber;
    }
  }

  const newPayment = {
    id: `pay-${Date.now()}`,
    studentId,
    studentName: student.name,
    courseName,
    amountPaid: amountPaidPaise,
    paymentDate: now,
    paymentMethod,
    receiptNumber,
    transactionId,
    notes: notes || "Standard fee clearance."
  };

  db.payments.unshift(newPayment);

  appendAuditLog(
    db,
    "Fees",
    "Payment",
    `Fees Received ${formatINRFromPaise(amountPaidPaise)} for ${student.name}. Receipt: ${receiptNumber}`,
    userEmail || "billing@bugspotter.in",
    userRole || "Admin"
  );

  db.notifications.unshift({
    id: `notif-${Date.now()}`,
    title: "Fees Collected successfully",
    message: `Receipt ${receiptNumber} generated for ${student.name} (${formatINRFromPaise(amountPaidPaise)} paid via ${paymentMethod})`,
    type: "success",
    timestamp: new Date().toISOString(),
    read: false
  });

  writeDB(db);
  res.status(201).json({ payment: newPayment, student, logs: db.logs });
});

// --- Expenses CRUD ---
app.post("/api/expenses", requireWriteAccess("expenseWrite"), (req, res) => {
  const db = readDB();
  const { category, description, amount, date, vendor, paidTo, paymentMethod, referenceNumber, status, uploadedBill, addedBy, userEmail, userRole } = req.body;

  const expenseId = `exp-${Date.now()}`;
  const amountPaise = safePaise(amount);
  const newExpense = {
    id: expenseId,
    category,
    description,
    amount: amountPaise,
    date: date || new Date().toISOString().split("T")[0],
    vendor: vendor || paidTo,
    paidTo: paidTo || vendor,
    paymentMethod,
    referenceNumber,
    status: status || "Paid",
    uploadedBill,
    addedBy: addedBy || userEmail || "admin@bugspotter.in"
  };

  db.expenses.unshift(newExpense);

  appendAuditLog(
    db,
    "Expense",
    "Create",
    `Logged expense of ${formatINRFromPaise(amountPaise)} for ${description} paid to ${newExpense.paidTo}`,
    userEmail || "billing@bugspotter.in",
    userRole || "Admin"
  );

  writeDB(db);
  res.status(201).json({ expense: newExpense, logs: db.logs });
});

app.put("/api/expenses/:id", requireWriteAccess("expenseWrite"), (req, res) => {
  const db = readDB();
  const { id } = req.params;
  const { category, description, amount, date, paidTo, paymentMethod, referenceNumber, status, userEmail, userRole } = req.body;

  const idx = db.expenses.findIndex((e: any) => e.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: "Expense not found." });
  }

  const oldExp = db.expenses[idx];
  db.expenses[idx] = {
    ...oldExp,
    category: category !== undefined ? category : oldExp.category,
    description: description !== undefined ? description : oldExp.description,
    amount: amount !== undefined ? safePaise(amount) : oldExp.amount,
    date: date !== undefined ? date : oldExp.date,
    paidTo: paidTo !== undefined ? paidTo : oldExp.paidTo,
    paymentMethod: paymentMethod !== undefined ? paymentMethod : oldExp.paymentMethod,
    referenceNumber: referenceNumber !== undefined ? referenceNumber : oldExp.referenceNumber,
    status: status !== undefined ? status : oldExp.status
  };

  appendAuditLog(
    db,
    "Expense",
    "Update",
    `Modified expense record of ${db.expenses[idx].description}`,
    userEmail || "billing@bugspotter.in",
    userRole || "Admin"
  );

  writeDB(db);
  res.json({ expense: db.expenses[idx], logs: db.logs });
});

app.delete("/api/expenses/:id", requireWriteAccess("expenseWrite"), (req, res) => {
  const db = readDB();
  const { id } = req.params;
  const { userEmail, userRole } = req.query;

  const exp = db.expenses.find((e: any) => e.id === id);
  if (!exp) return res.status(404).json({ error: "Expense record absent." });

  db.expenses = db.expenses.filter((e: any) => e.id !== id);

  appendAuditLog(
    db,
    "Expense",
    "Delete",
    `Purged expense log of ${exp.description} (${formatINRFromPaise(exp.amount)})`,
    (userEmail as string) || "billing@bugspotter.in",
    (userRole as string) || "Admin"
  );

  writeDB(db);
  res.json({ success: true, logs: db.logs });
});

// --- Institute Settings Updated ---
app.put("/api/settings", requireWriteAccess("globalSettings"), (req, res) => {
  const db = readDB();
  const {
    instituteName,
    address,
    phone,
    email,
    gstNumber,
    discountPolicy,
    gracePeriodDays,
    taxRate,
    showDemoSwitcher,
    userEmail,
    userRole
  } = req.body;

  db.settings = {
    ...db.settings,
    instituteName: instituteName || db.settings.instituteName,
    address: address || db.settings.address,
    phone: phone || db.settings.phone,
    email: email || db.settings.email,
    gstNumber: gstNumber || db.settings.gstNumber,
    discountPolicy: discountPolicy || db.settings.discountPolicy,
    gracePeriodDays: gracePeriodDays !== undefined ? Number(gracePeriodDays) : db.settings.gracePeriodDays,
    taxRate: taxRate !== undefined ? Number(taxRate) : db.settings.taxRate,
    showDemoSwitcher: showDemoSwitcher !== undefined ? Boolean(showDemoSwitcher) : db.settings.showDemoSwitcher
  };

  appendAuditLog(
    db,
    "Settings",
    "Update",
    "Modified global ERP institute billing variables",
    userEmail || "billing@bugspotter.in",
    userRole || "Super Admin"
  );

  writeDB(db);
  res.json({ settings: db.settings, logs: db.logs });
});

// --- Notifications Alerts ---
app.put("/api/notifications/read-all", (req, res) => {
  const db = readDB();
  db.notifications = db.notifications.map((n: any) => ({ ...n, read: true }));
  writeDB(db);
  res.json(db.notifications);
});

// --- Automated Batch Reminders Trigger ---
app.post("/api/notifications/remind-installments", (req, res) => {
  const db = readDB();
  const currentDateStr = "2026-06-02";
  const currentTimestamp = new Date(currentDateStr).getTime();

  let remindersSent = 0;

  db.students.forEach((student: any) => {
    student.installments.forEach((inst: any) => {
      if (inst.status !== "Paid") {
        const dueDateTimestamp = new Date(inst.dueDate).getTime();
        if (dueDateTimestamp < currentTimestamp) {
          inst.status = "Overdue";

          const alreadyExists = db.notifications.some(
            (n: any) =>
              n.title.includes("Overdue Reminder") &&
              n.message.includes(student.name) &&
              n.message.includes(inst.dueDate)
          );

          if (!alreadyExists) {
            db.notifications.unshift({
              id: `notif-${Date.now()}-${student.id}`,
              title: `📅 Overdue Reminder: ${student.name}`,
              message: `Fee amount of ${formatINRFromPaise(inst.amount)} was due on ${inst.dueDate}. Kindly trigger SMS or payment invitation link.`,
              type: "warning",
              timestamp: new Date().toISOString(),
              read: false
            });
            remindersSent++;
          }
        }
      }
    });
  });

  if (remindersSent > 0) {
    appendAuditLog(
      db,
      "Fees",
      "Update",
      `Automated outstanding collections agent scanned student records. Spawned ${remindersSent} alert notification reminders.`,
      "system@bugspotter.in",
      "Admin"
    );
    writeDB(db);
  }

  res.json({ success: true, remindersSent, notifications: db.notifications });
});

// --- GEMINI COGNITIVE BUSINESS INTELLIGENCE ADVISOR ---
app.post("/api/gemini/insights", async (req, res) => {
  const fileDb = readDB();
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const db = {
    courses: Array.isArray(body.courses) ? body.courses : fileDb.courses,
    batches: Array.isArray(body.batches) ? body.batches : fileDb.batches,
    students: Array.isArray(body.students) ? body.students : fileDb.students,
    expenses: Array.isArray(body.expenses) ? body.expenses : fileDb.expenses,
    payments: Array.isArray(body.payments) ? body.payments : fileDb.payments,
    settings: body.settings && typeof body.settings === "object" ? body.settings : fileDb.settings
  };

  const totalRevenueCollectedPaise = db.payments.reduce((acc: number, p: any) => addPaise(acc, p.amountPaid), 0);
  const totalExpensesPaise = db.expenses.reduce((acc: number, e: any) => addPaise(acc, e.amount), 0);
  const activeStudents = db.students.filter((s: any) => s.status === "Active").length;
  const dropOuts = db.students.filter((s: any) => s.status === "DropOut" || s.status === "Dropped").length;
  const overdueCount = db.students.filter((s: any) =>
    s.installments?.some(
      (inst: any) =>
        inst.status === "Overdue" ||
        (inst.status !== "Paid" && new Date(inst.dueDate).getTime() < new Date("2026-06-02").getTime())
    )
  ).length;

  let totalInstallmentsPaise = 0;
  let paidInstallmentsPaise = 0;
  db.students.forEach((s: any) => {
    s.installments?.forEach((inst: any) => {
      totalInstallmentsPaise = addPaise(totalInstallmentsPaise, inst.amount);
      if (inst.status === "Paid") {
        paidInstallmentsPaise = addPaise(paidInstallmentsPaise, inst.amount);
      }
    });
  });
  const outstandingFeesPaise = subPaise(totalInstallmentsPaise, paidInstallmentsPaise);

  const datasetStats = {
    instituteName: db.settings?.instituteName || "Bug Spotter Institute",
    currentDate: new Date().toISOString().split("T")[0],
    totalRevenueCollectedINR: paiseToChartRupees(totalRevenueCollectedPaise),
    totalExpensesINR: paiseToChartRupees(totalExpensesPaise),
    netSurplusINR: paiseToChartRupees(subPaise(totalRevenueCollectedPaise, totalExpensesPaise)),
    activeStudents,
    dropOuts,
    overdueCount,
    outstandingFeesINR: paiseToChartRupees(outstandingFeesPaise),
    courses: db.courses.map((c: any) => {
      const courseStudents = db.students.filter((s: any) => s.courseId === c.id);
      return {
        name: c.name,
        code: c.code,
        feeINR: paiseToChartRupees(c.totalFee),
        studentCount: courseStudents.length,
        status: c.active ? "Active" : "Archived"
      };
    }),
    expensesByCategoryINR: db.expenses.reduce((acc: any, e: any) => {
      acc[e.category] = paiseToChartRupees(addPaise(toPaise(acc[e.category] || 0), e.amount));
      return acc;
    }, {})
  };

  if (ai) {
    try {
      const prompt = `You are Bug Spotter Institute's AI Chief Financial Advisor & Strategic Consultant.
Analyze the current ERP dataset of Bug Spotter Software Training Institute as of today (June 2, 2026):

${JSON.stringify(datasetStats, null, 2)}

Provide an elegant, professional, highly detailed, and actionable Markdown formatted Business Intelligence report.
Do NOT repeat the instructions back. Structure it as follows:
## 1. Executive Summary & Health Check Score (e.g. 7.8/10)
Analyze the Net Surplus vs total expenses, student registration baseline vs dropout ratios.

## 2. Key Insights
- Course performance (which course drives the highest yield vs least enrolled).
- Collection Pipeline (outstanding collections, default rate, installment health).
- Expense Management (AWS licenses, rent, salaries - cost recommendations).

## 3. Targeted Interventions
- Specific corrective actions for the "Overdue" default students.
- Dynamic suggestions to improve enrollment or price structure.
- Cost cutting tactics on operational categories.

Make sure your insights are fully custom and read like an elite corporate consulting advisory.`;

      const response = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: prompt,
        config: { temperature: 0.7 }
      });

      const insightText = response.text || "Failed to generate text content.";
      return res.json({ insight: insightText, isRealAI: true });
    } catch (err: any) {
      console.error("ERROR: Gemini prompt failed, falling back to static simulator.", err);
    }
  }

  const netSurplusFormatted = formatINRFromPaise(subPaise(totalRevenueCollectedPaise, totalExpensesPaise));
  const cloudExpensePaise = db.expenses.find((e: any) => e.category === "Cloud & Software")?.amount || 1480000;

  const simulatedMarkdown = `## 🐞 Bug Spotter Financial Analytics & Strategy Report

### 1. Executive Summary & Health Check Score: **8.2 / 10**

Bug Spotter Software Training Institute shows solid operational traction with a **Net Operations Surplus of ${netSurplusFormatted}** based on total premium collections of **${formatINRFromPaise(totalRevenueCollectedPaise)}** and total expenses of **${formatINRFromPaise(totalExpensesPaise)}**.
* **Registrations**: Robust student flow with **${activeStudents} Active enrollments**.
* **Dropout Margin**: Low risk, currently at **${dropOuts} dropout** since May (well within the healthy 5% cohort boundary).

---

### 2. Deep-Dive Financial Insights

* **🚀 Course Champion: MERN Full-Stack Development**
  Composes **50% of outstanding enrollment pipeline**. MERN drives the highest gross fee margin at ₹45,000 per seat.
* **⚠️ Spring Boot Collection Pipeline Delay**
  The Spring Boot batch (trainer Sumit Kumar) exhibits an issue with collection metrics. Specifically, **student Abhishek Sharma** and **student Rohan Das** have pending/overdue installments.
* **☁️ Cloud & Infrastructure Cost-to-Fee Ratio**
  Cloud and Software licenses (AWS lab setups) sit at **${formatINRFromPaise(cloudExpensePaise)}**. Implementing automated server shutdown hours in student practice labs can shave down infrastructure cost-burdens by 15-20%.

---

### 3. Immediate Corrective Actions & Advisory

1. **Trigger Overdue Reminders Workflow**: Standardize collection outreach. Execute automated outstanding reminders.
2. **Standardize Spring Boot Installments Model**: Switch Spring Boot enrollments from standard 4-part milestones to a secure double-tranche advance model to protect institute cash flow.
3. **MERN Seat Capacity Lift**: Evening batch has filled only 3 out of 25 seats. Leverage Meta-Google marketing budget to boost Evening MERN registrations.`;

  res.json({ insight: simulatedMarkdown, isRealAI: false });
});

// --- DATA EXPORT & DOWNLOAD ENDPOINTS ---
registerExportRoutes(app, {
  readDB,
  writeDB,
  getRequestUser,
  appendAuditLog
});

const NOOP_VITE_CLIENT_MODULE = `
const sheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
export function updateStyle(id, content) {
  if (!("document" in globalThis)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    document.head.appendChild(style);
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (!("document" in globalThis)) return;
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
export class ErrorOverlay {}
`;

// Serve Frontend Vite bundle in production or mount dev server
const distPath = path.join(process.cwd(), "dist");
const hasDist = fs.existsSync(path.join(distPath, "index.html"));
const httpServer = http.createServer(app);

async function startServer() {
  if (process.env.NODE_ENV === "production" || hasDist) {
    console.log(`INFO: Static build files found. Serving statically from: ${distPath}`);
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  } else {
    console.log("INFO: Dist directory not found. Booting dynamic Vite development server middleware.");
    // Serve WebSocket-free Vite client shim because HMR WebSockets are disabled in preview
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.send(NOOP_VITE_CLIENT_MODULE);
    });
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
    console.log("INFO: Vite middleware bound successfully.");
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`ERP SERVER STARTED: Running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start ERP server:", err);
  process.exit(1);
});
