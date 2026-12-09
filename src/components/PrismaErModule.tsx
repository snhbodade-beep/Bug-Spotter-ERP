import React, { useState } from "react";
import { Database, FileCode, GitFork, Key, CheckCircle, Copy, Code } from "lucide-react";

export default function PrismaErModule() {
  const [activeTab, setActiveTab] = useState<"visual" | "prisma" | "postgres" | "keys">("visual");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const prismaSchema = `// This is your Prisma schema file
datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

generator client {
  provider = "prisma-client-js"
}

model User {
  id               String       @id @default(uuid())
  name             String
  email            String       @unique
  passwordHash     String
  mobile           String?
  roleId           String
  role             Role         @relation(fields: [roleId], references: [id])
  status           UserStatus   @default(Active)
  twoFactorEnabled Boolean      @default(false)
  twoFactorSecret  String?
  createdDate      DateTime     @default(now())
  auditLogs        AuditLog[]
  expensesAdded    Expense[]

  @@index([email])
}

enum UserStatus {
  Active
  Disabled
}

model Role {
  id          String      @id @default(uuid())
  name        String      @unique // Super Admin, Admin, Contributor, etc.
  permissions Permission?
  users       User[]
}

model Permission {
  id             String   @id @default(uuid())
  roleId         String   @unique
  role           Role     @relation(fields: [roleId], references: [id], onDelete: Cascade)
  userManagement Boolean  @default(false)
  globalSettings Boolean  @default(false)
  fullFinancials Boolean  @default(false)
  studentWrite   Boolean  @default(false)
  studentDelete  Boolean  @default(false)
  expenseWrite   Boolean  @default(false)
  courseWrite    Boolean  @default(false)
  collectFees    Boolean  @default(false)
  auditLogs      Boolean  @default(false)
}

model Student {
  id                          String          @id @default(uuid())
  studentIdAuto               String          @unique // e.g., REG-2026-001
  name                        String
  email                       String          @unique
  phone                       String
  alternateNumber             String?
  address                     String?
  city                        String?
  dob                         DateTime?
  gender                      String?
  qualification               String?
  college                     String?
  academicStatus              String?
  joiningDate                 DateTime        @default(now())
  trainer                     String?
  courseId                    String
  course                      Course          @relation(fields: [courseId], references: [id])
  batchId                     String
  batch                       Batch           @relation(fields: [batchId], references: [id])
  registrationDate            DateTime        @default(now())
  status                      StudentStatus   @default(Active)
  paymentScheme               PaymentScheme   @default(Installments)
  totalFee                    Decimal         @db.Decimal(10, 2)
  discount                    Decimal         @default(0.00) @db.Decimal(10, 2)
  discountType                DiscountType    @default(Manual)
  netPayable                  Decimal         @db.Decimal(10, 2)
  notes                       String?
  
  // Document checklists (Photo, ID Proof, Admission Form)
  documentPhotoStatus         DocStatus       @default(Pending)
  documentIdProofStatus       DocStatus       @default(Pending)
  documentAdmissionFormStatus DocStatus       @default(Pending)

  installments                Installment[]
  payments                    Payment[]

  @@index([studentIdAuto])
  @@index([email])
}

enum StudentStatus {
  Active
  Completed
  Dropped
  Hold
}

enum DocStatus {
  Pending
  Uploaded
}

enum PaymentScheme {
  One_Time
  Installments
}

enum DiscountType {
  Manual
  Scholarship
  Referral
}

model Course {
  id            String        @id @default(uuid())
  name          String        @unique
  code          String        @unique
  duration      String
  totalFee      Decimal       @db.Decimal(10, 2)
  syllabus      String[]
  active        Boolean       @default(true)
  description   String?
  trainer       String?
  discountRules String?
  status        String        @default("Active")
  batches       Batch[]
  students      Student[]
}

model Batch {
  id          String        @id @default(uuid())
  name        String
  courseId    String
  course      Course        @relation(fields: [courseId], references: [id], onDelete: Cascade)
  trainer     String
  startDate   DateTime
  timings     String
  status      BatchStatus   @default(Upcoming)
  maxSeats    Int           @default(30)
  filledSeats Int           @default(0)
  students    Student[]
}

enum BatchStatus {
  Active
  Upcoming
  Completed
}

model Installment {
  id                String            @id @default(uuid())
  studentId         String
  student           Student           @relation(fields: [studentId], references: [id], onDelete: Cascade)
  installmentNumber Int
  dueDate           DateTime
  amount            Decimal           @db.Decimal(10, 2)
  status            InstallmentStatus @default(Pending)
  paidDate          DateTime?
  paymentMethod     String?
  transactionId     String?
  receiptNumber     String?
  payments          Payment[]

  @@index([dueDate])
}

enum InstallmentStatus {
  Paid
  Pending
  Partial
  Overdue
}

model Payment {
  id            String      @id @default(uuid())
  studentId     String
  student       Student     @relation(fields: [studentId], references: [id])
  installmentId String?
  installment   Installment? @relation(fields: [installmentId], references: [id])
  amountPaid    Decimal     @db.Decimal(10, 2)
  paymentDate   DateTime    @default(now())
  paymentMethod String
  receiptNumber String      @unique
  transactionId String?
  notes         String?
  receipts      Receipt[]
}

model ExpenseCategory {
  id       String    @id @default(uuid())
  name     String    @unique // Rent, Salaries, Marketing, etc.
  expenses Expense[]
}

model Expense {
  id              String          @id @default(uuid())
  date            DateTime        @default(now())
  categoryId      String
  category        ExpenseCategory @relation(fields: [categoryId], references: [id])
  amount          Decimal         @db.Decimal(10, 2)
  vendor          String
  paidTo          String
  description     String
  paymentMethod   String
  referenceNumber String?
  status          String          @default("Paid")
  uploadedBill    String?
  addedById       String
  addedBy         User            @relation(fields: [addedById], references: [id])
}

model Receipt {
  id          String   @id @default(uuid())
  receiptNo   String   @unique
  paymentId   String
  payment     Payment  @relation(fields: [paymentId], references: [id], onDelete: Cascade)
  notes       String?
  createdDate DateTime @default(now())
}

model Notification {
  id        String   @id @default(uuid())
  title     String
  message   String
  type      String   @default("info")
  timestamp DateTime @default(now())
  read      Boolean  @default(false)
}

model AuditLog {
  id          String   @id @default(uuid())
  timestamp   DateTime @default(now())
  userEmail   String
  userRole    String
  userId      String?
  user        User?    @relation(fields: [userId], references: [id], onDelete: SetNull)
  category    String   // Student, Course, Batch, etc.
  action      String   // Create, Update, Delete, Login, Logout
  description String
  oldValue    String?  @db.Text
  newValue    String?  @db.Text
}

model Setting {
  id                   String  @id @default(uuid())
  instituteName        String  @default("Bug Spotter ERP")
  logoUrl              String?
  address              String
  phone                String
  email                String
  gstNumber            String
  discountPolicy       String?
  gracePeriodDays      Int     @default(7)
  taxRate              Decimal @default(18.00) @db.Decimal(5, 2)
  currency             String  @default("INR")
  financialYear        String  @default("2026-2027")
  notificationsEnabled Boolean @default(true)
}`;

  const postgresSchema = `-- Database creation script for Bug Spotter ERP System
-- Database: PostgreSQL 15+

CREATE TYPE user_status AS ENUM ('Active', 'Disabled');
CREATE TYPE doc_status AS ENUM ('Pending', 'Uploaded');
CREATE TYPE payment_scheme AS ENUM ('One-Time', 'Installments');
CREATE TYPE discount_type AS ENUM ('Manual', 'Scholarship', 'Referral');
CREATE TYPE batch_status AS ENUM ('Active', 'Upcoming', 'Completed');
CREATE TYPE installment_status AS ENUM ('Paid', 'Pending', 'Partial', 'Overdue');

-- 1. Create Roles Table
CREATE TABLE roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(50) UNIQUE NOT NULL
);

-- 2. Create Permissions Table
CREATE TABLE permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role_id UUID UNIQUE NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    user_management BOOLEAN DEFAULT FALSE,
    global_settings BOOLEAN DEFAULT FALSE,
    full_financials BOOLEAN DEFAULT FALSE,
    student_write BOOLEAN DEFAULT FALSE,
    student_delete BOOLEAN DEFAULT FALSE,
    expense_write BOOLEAN DEFAULT FALSE,
    course_write BOOLEAN DEFAULT FALSE,
    collect_fees BOOLEAN DEFAULT FALSE,
    audit_logs BOOLEAN DEFAULT FALSE
);

-- 3. Create Users Table
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    mobile VARCHAR(15),
    role_id UUID NOT NULL REFERENCES roles(id),
    status user_status DEFAULT 'Active',
    two_factor_enabled BOOLEAN DEFAULT FALSE,
    two_factor_secret VARCHAR(100),
    created_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Create Courses Table
CREATE TABLE courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) UNIQUE NOT NULL,
    code VARCHAR(20) UNIQUE NOT NULL,
    duration VARCHAR(50) NOT NULL,
    total_fee DECIMAL(10, 2) NOT NULL,
    syllabus TEXT[],
    active BOOLEAN DEFAULT TRUE,
    description TEXT,
    trainer VARCHAR(100),
    discount_rules TEXT,
    status VARCHAR(20) DEFAULT 'Active'
);

-- 5. Create Batches Table
CREATE TABLE batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    course_id UUID NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    trainer VARCHAR(100) NOT NULL,
    start_date DATE NOT NULL,
    timings VARCHAR(100) NOT NULL,
    status batch_status DEFAULT 'Upcoming',
    max_seats INT DEFAULT 30,
    filled_seats INT DEFAULT 0
);

-- 6. Create Students Table
CREATE TABLE students (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id_auto VARCHAR(50) UNIQUE NOT NULL,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    phone VARCHAR(15) NOT NULL,
    alternate_number VARCHAR(15),
    address TEXT,
    city VARCHAR(50),
    dob DATE,
    gender VARCHAR(10),
    qualification VARCHAR(100),
    college VARCHAR(150),
    academic_status VARCHAR(50),
    joining_date DATE DEFAULT CURRENT_DATE,
    trainer VARCHAR(100),
    course_id UUID NOT NULL REFERENCES courses(id),
    batch_id UUID NOT NULL REFERENCES batches(id),
    registration_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status VARCHAR(20) DEFAULT 'Active',
    payment_scheme payment_scheme DEFAULT 'Installments',
    total_fee DECIMAL(10, 2) NOT NULL,
    discount DECIMAL(10, 2) DEFAULT 0.00,
    discount_type discount_type DEFAULT 'Manual',
    net_payable DECIMAL(10, 2) NOT NULL,
    notes TEXT,
    document_photo_status doc_status DEFAULT 'Pending',
    document_id_proof_status doc_status DEFAULT 'Pending',
    document_admission_form_status doc_status DEFAULT 'Pending'
);

-- 7. Create Installments Table
CREATE TABLE installments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    installment_number INT NOT NULL,
    due_date DATE NOT NULL,
    amount DECIMAL(10, 2) NOT NULL,
    status installment_status DEFAULT 'Pending',
    paid_date TIMESTAMP,
    payment_method VARCHAR(50),
    transaction_id VARCHAR(100),
    receipt_number VARCHAR(50)
);

-- 8. Create Payments Table
CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    student_id UUID NOT NULL REFERENCES students(id),
    installment_id UUID REFERENCES installments(id),
    amount_paid DECIMAL(10, 2) NOT NULL,
    payment_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    payment_method VARCHAR(50) NOT NULL,
    receipt_number VARCHAR(50) UNIQUE NOT NULL,
    transaction_id VARCHAR(100),
    notes TEXT
);

-- 9. Create Expense Categories Table
CREATE TABLE expense_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) UNIQUE NOT NULL
);

-- 10. Create Expenses Table
CREATE TABLE expenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    date DATE DEFAULT CURRENT_DATE,
    category_id UUID NOT NULL REFERENCES expense_categories(id),
    amount DECIMAL(10,2) NOT NULL,
    vendor VARCHAR(150) NOT NULL,
    paid_to VARCHAR(150) NOT NULL,
    description TEXT NOT NULL,
    payment_method VARCHAR(50) NOT NULL,
    reference_number VARCHAR(100),
    status VARCHAR(20) DEFAULT 'Paid',
    uploaded_bill VARCHAR(255),
    added_by_id UUID NOT NULL REFERENCES users(id)
);

-- 11. Create Receipts Table
CREATE TABLE receipts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_no VARCHAR(50) UNIQUE NOT NULL,
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    notes TEXT,
    created_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 12. Create Notifications Table
CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    type VARCHAR(50) DEFAULT 'info',
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    read BOOLEAN DEFAULT FALSE
);

-- 13. Create Audit Logs Table
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    user_email VARCHAR(150) NOT NULL,
    user_role VARCHAR(50) NOT NULL,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    category VARCHAR(100) NOT NULL,
    action VARCHAR(100) NOT NULL,
    description TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT
);

-- 14. Create Settings Table
CREATE TABLE settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    institute_name VARCHAR(150) DEFAULT 'Bug Spotter ERP',
    logo_url VARCHAR(255),
    address TEXT NOT NULL,
    phone VARCHAR(20) NOT NULL,
    email VARCHAR(100) NOT NULL,
    gst_number VARCHAR(20) NOT NULL,
    discount_policy TEXT,
    grace_period_days INT DEFAULT 7,
    tax_rate DECIMAL(5,2) DEFAULT 18.00,
    currency VARCHAR(10) DEFAULT 'INR',
    financial_year VARCHAR(20) DEFAULT '2026-2027',
    notifications_enabled BOOLEAN DEFAULT TRUE
);

-- Performance Optimized Indexes
CREATE INDEX idx_students_reg_id ON students(student_id_auto);
CREATE INDEX idx_students_email ON students(email);
CREATE INDEX idx_payments_receipt ON payments(receipt_number);
CREATE INDEX idx_installments_due ON installments(due_date);
CREATE INDEX idx_audit_logs_time ON audit_logs(timestamp);
CREATE INDEX idx_expenses_date ON expenses(date);`;

  return (
    <div className="erp-card p-6 space-y-6">
      {/* HEADER SECTION */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-erp-border pb-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-[var(--erp-primary-soft)] text-erp-primary rounded-[12px] shrink-0">
            <Database className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-erp-ink">PostgreSQL Schema &amp; Prisma ER Hub</h2>
            <p className="text-xs text-erp-muted">
              Master relationships, database constraints, automated indexes, and foreign keys references.
            </p>
          </div>
        </div>

        {/* View Switchers */}
        <div className="bg-[var(--erp-bg-subtle)] p-1 rounded-[12px] flex flex-wrap items-center border border-erp-border gap-1">
          <button
            onClick={() => setActiveTab("visual")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all flex items-center gap-1.5 ${
              activeTab === "visual"
                ? "bg-[var(--erp-bg-card)] text-erp-ink shadow-xs border border-erp-border"
                : "text-erp-muted hover:text-erp-ink"
            }`}
          >
            <GitFork className="w-3.5 h-3.5" /> Interactive ER Map
          </button>
          <button
            onClick={() => setActiveTab("prisma")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all flex items-center gap-1.5 ${
              activeTab === "prisma"
                ? "bg-[var(--erp-bg-card)] text-erp-ink shadow-xs border border-erp-border"
                : "text-erp-muted hover:text-erp-ink"
            }`}
          >
            <Code className="w-3.5 h-3.5" /> Prisma Models
          </button>
          <button
            onClick={() => setActiveTab("postgres")}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[8px] transition-all flex items-center gap-1.5 ${
              activeTab === "postgres"
                ? "bg-[var(--erp-bg-card)] text-erp-ink shadow-xs border border-erp-border"
                : "text-erp-muted hover:text-erp-ink"
            }`}
          >
            <FileCode className="w-3.5 h-3.5" /> DDL SQL
          </button>
        </div>
      </div>

      {/* DETECTOR RENDERINGS */}
      {activeTab === "visual" && (
        <div className="space-y-4">
          <div className="erp-subcard p-4 text-xs space-y-1.5">
            <span className="text-[10px] font-bold text-erp-primary uppercase tracking-wider block">
              Unified Relationships &amp; Foreign Key Maps
            </span>
            <p className="text-erp-muted leading-relaxed">
              To guarantee zero orphan transactions, Bug Spotter uses an atomic database architecture. Review the
              diagram of tables, primary keys{" "}
              <span className="font-semibold text-[var(--erp-success-ink)]">(PK)</span>, and recursive constraints
              below:
            </p>
          </div>

          {/* SVG GENERATED BEAUTIFUL ER DIAGRAM */}
          <div className="border border-erp-border rounded-[16px] overflow-hidden bg-[#0B1120] p-6 flex justify-center text-slate-100 font-sans select-none min-h-[500px]">
            <svg viewBox="0 0 900 580" className="w-full max-w-4xl text-[10px] font-sans antialiased text-white">
              
              {/* Tables nodes */}
              
              {/* Table User: [Y: 20] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="250" y="20" width="160" height="90" rx="6" fill="#1e1b4b" stroke="#4f46e5" strokeWidth="2" />
                <rect x="250" y="20" width="160" height="24" rx="4" fill="#312e81" />
                <text x="260" y="36" fill="#818cf8" fontWeight="bold">Users Table (id: PK)</text>
                <text x="260" y="60" fill="#a5b4fc">🔑 email (UQ)</text>
                <text x="260" y="74" fill="#a5b4fc">🔗 role_id (FK_role)</text>
                <text x="260" y="88" fill="#64748b">status, 2fa_enabled, date</text>
              </g>

              {/* Table Roles: [Y: 20] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="40" y="20" width="150" height="70" rx="6" fill="#0f172a" stroke="#4f46e5" strokeWidth="1.5" />
                <rect x="40" y="20" width="150" height="24" rx="4" fill="#1e293b" />
                <text x="50" y="36" fill="#94a3b8" fontWeight="bold">Roles (id: PK)</text>
                <text x="50" y="58" fill="#e2e8f0">🔸 name (UQ)</text>
              </g>

              {/* Table Permissions: [Y: 120] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="40" y="110" width="150" height="100" rx="6" fill="#0f172a" stroke="#38bdf8" strokeWidth="1.5" />
                <rect x="40" y="110" width="150" height="24" rx="4" fill="#1e293b" />
                <text x="50" y="126" fill="#38bdf8" fontWeight="bold">Permissions (id: PK)</text>
                <text x="50" y="148" fill="#0ea5e9">🔗 role_id (FK_role)</text>
                <text x="50" y="162" fill="#94a3b8">user_mgt, global_setting</text>
                <text x="50" y="176" fill="#94a3b8">financials, student_write</text>
              </g>

              {/* Table Courses: [Y: 20] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="520" y="20" width="160" height="90" rx="6" fill="#0e1726" stroke="#0ea5e9" strokeWidth="1.5" />
                <rect x="520" y="20" width="160" height="24" rx="4" fill="#111e35" />
                <text x="530" y="36" fill="#0ea5e9" fontWeight="bold">Courses (id: PK)</text>
                <text x="530" y="58" fill="#38bdf8">🔸 name, code (UQ)</text>
                <text x="530" y="72" fill="#94a3b8">total_fee, duration</text>
                <text x="530" y="86" fill="#64748b">syllabus, active, status</text>
              </g>

              {/* Table Batches: [Y: 150] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="710" y="20" width="160" height="90" rx="6" fill="#022c22" stroke="#0f967a" strokeWidth="1.5" />
                <rect x="710" y="20" width="160" height="24" rx="4" fill="#022c22" />
                <text x="720" y="36" fill="#10b981" fontWeight="bold">Batches (id: PK)</text>
                <text x="720" y="58" fill="#34d399">🔗 course_id (FK_course)</text>
                <text x="720" y="72" fill="#10b981">trainer, start_date</text>
                <text x="720" y="86" fill="#64748b">timings, max_seats</text>
              </g>

              {/* Table Students: [Y: 240] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="420" y="180" width="230" height="150" rx="6" fill="#180828" stroke="#a855f7" strokeWidth="2" />
                <rect x="420" y="180" width="230" height="24" rx="4" fill="#2d0f4d" />
                <text x="430" y="196" fill="#c084fc" fontWeight="bold">🛡️ Students (id: PK)</text>
                <text x="430" y="220" fill="#e9d5ff">🔑 student_id_auto (UQ)</text>
                <text x="430" y="234" fill="#e9d5ff">🔗 course_id (FK_course)</text>
                <text x="430" y="248" fill="#e9d5ff">🔗 batch_id (FK_batch)</text>
                <text x="430" y="262" fill="#a78bfa">email (UQ), phone, status</text>
                <text x="430" y="276" fill="#a78bfa">payment_scheme, total_fee</text>
                <text x="430" y="290" fill="#64748b">photo_status, id_status, form_status</text>
              </g>

              {/* Table Installments: [Y: 380] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="150" y="380" width="200" height="110" rx="6" fill="#1c1917" stroke="#ea580c" strokeWidth="1.5" />
                <rect x="150" y="380" width="200" height="24" rx="4" fill="#292524" />
                <text x="160" y="396" fill="#f97316" fontWeight="bold">Installments (id: PK)</text>
                <text x="160" y="418" fill="#fdba74">🔗 student_id (FK_student)</text>
                <text x="160" y="432" fill="#fdba74">due_date, amount, status</text>
                <text x="160" y="446" fill="#8c8581">paid_date, payment_method</text>
                <text x="160" y="460" fill="#64748b">transaction_id, receipt_no</text>
              </g>

              {/* Table Payments: [Y: 380] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="420" y="380" width="210" height="110" rx="6" fill="#0f172a" stroke="#10b981" strokeWidth="2" />
                <rect x="420" y="380" width="210" height="24" rx="4" fill="#1e293b" />
                <text x="430" y="396" fill="#10b981" fontWeight="bold">Payments Ledger (id: PK)</text>
                <text x="430" y="418" fill="#34d399">🔗 student_id (FK_student)</text>
                <text x="430" y="432" fill="#34d399">🔗 installment_id (FK_inst)</text>
                <text x="430" y="446" fill="#10b981">amount_paid, payment_date</text>
                <text x="430" y="460" fill="#64748b">receipt_number (UQ), txn_id, notes</text>
              </g>

              {/* Table Expenses: [Y: 260] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="40" y="240" width="190" height="110" rx="6" fill="#1a0c10" stroke="#f43f5e" strokeWidth="1.5" />
                <rect x="40" y="240" width="190" height="24" rx="4" fill="#2a0f14" />
                <text x="50" y="256" fill="#f43f5e" fontWeight="bold">Expenses Ledger (id: PK)</text>
                <text x="50" y="278" fill="#fda4af">🔗 category_id (FK_category)</text>
                <text x="50" y="292" fill="#fda4af">🔗 added_by_id (FK_user)</text>
                <text x="50" y="306" fill="#fda4af">amount, vendor, date</text>
                <text x="50" y="320" fill="#64748b">ref_number, uploaded_bill</text>
              </g>

              {/* Table ExpenseCategory: [Y: 480] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="40" y="380" width="80" height="60" rx="6" fill="#111827" stroke="#f43f5e" strokeWidth="1" />
                <text x="44" y="396" fill="#fda4af" fontWeight="bold">Categories</text>
                <text x="44" y="414" fill="#fda4af">id (PK)</text>
                <text x="44" y="428" fill="#64748b">name (UQ)</text>
              </g>

              {/* Table AuditLogs: [Y: 510] */}
              <g className="transition-all hover:scale-[101%] cursor-default">
                <rect x="670" y="380" width="200" height="110" rx="6" fill="#040b15" stroke="#f43f5e" strokeWidth="1.5" />
                <rect x="670" y="380" width="200" height="24" rx="4" fill="#071221" />
                <text x="680" y="396" fill="#a855f7" fontWeight="bold">🛡️ Dynamic AuditLogs (PK)</text>
                <text x="680" y="418" fill="#d8b4fe">🔗 user_id (FK_user)</text>
                <text x="680" y="432" fill="#cbd5e1">user_email, user_role</text>
                <text x="680" y="446" fill="#cbd5e1">action, description, timestamp</text>
                <text x="680" y="460" fill="#64748b">old_value (db.Text), new_value</text>
              </g>

              {/* Relationship Connecting Path Lines */}
              {/* Role -> User */}
              <path d="M 190,50 L 250,50" stroke="#4f46e5" strokeWidth="1.5" strokeDasharray="3,3" />
              {/* User -> Expense */}
              <path d="M 250,70 L 210,70 L 210,240" fill="none" stroke="#6366f1" strokeWidth="1" strokeDasharray="2,2" />
              {/* Role -> Permission */}
              <path d="M 115,90 L 115,110" fill="none" stroke="#38bdf8" strokeWidth="1.5" />
              {/* Course -> Student */}
              <path d="M 600,110 L 600,180" fill="none" stroke="#e9d5ff" strokeWidth="1.5" />
              {/* Batch -> Student */}
              <path d="M 790,110 L 790,255 L 650,255" fill="none" stroke="#10b981" strokeWidth="1.2" />
              {/* Student -> Installment */}
              <path d="M 420,290 L 300,290 L 300,380" fill="none" stroke="#ea580c" strokeWidth="1.5" />
              {/* Student -> Payment */}
              <path d="M 525,330 L 525,380" fill="none" stroke="#10b981" strokeWidth="1.5" />
              {/* Installment -> Payment */}
              <path d="M 350,435 L 420,435" fill="none" stroke="#f97316" strokeWidth="1.2" strokeDasharray="2,2" />
              {/* Category -> Expense */}
              <path d="M 80,380 L 80,350" fill="none" stroke="#fda4af" strokeWidth="1" />
              {/* User -> AuditLog */}
              <path d="M 330,110 L 330,350 L 670,410" fill="none" stroke="#a78bfa" strokeWidth="1" strokeDasharray="4,4" />

            </svg>
          </div>
        </div>
      )}

      {/* SCHEMA CODING BLOCK - PRISMA MODEL */}
      {activeTab === "prisma" && (
        <div className="space-y-4">
          <div className="erp-subcard flex justify-between items-center p-2.5 px-3.5">
            <span className="text-[10px] uppercase font-bold text-erp-muted font-mono">schema.prisma</span>
            <button
              onClick={() => copyToClipboard(prismaSchema, "prisma")}
              className="text-erp-primary hover:underline text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {copiedKey === "prisma" ? (
                <CheckCircle className="w-4 h-4 text-[var(--erp-success)]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedKey === "prisma" ? "Copied DDL" : "Copy Schema text"}</span>
            </button>
          </div>
          <pre className="p-4 bg-[#0B1120] border border-erp-border rounded-[12px] text-[11px] font-mono whitespace-pre overflow-x-auto text-slate-200 leading-normal select-all max-h-[480px]">
            {prismaSchema}
          </pre>
        </div>
      )}

      {/* SCHEMA CODING BLOCK - POSTGRESQL */}
      {activeTab === "postgres" && (
        <div className="space-y-4">
          <div className="erp-subcard flex justify-between items-center p-2.5 px-3.5">
            <span className="text-[10px] uppercase font-bold text-erp-muted font-mono">postgres_indexes_ddl.sql</span>
            <button
              onClick={() => copyToClipboard(postgresSchema, "postgres")}
              className="text-erp-primary hover:underline text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {copiedKey === "postgres" ? (
                <CheckCircle className="w-4 h-4 text-[var(--erp-success)]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copiedKey === "postgres" ? "Copied SQL DDL" : "Copy SQL text"}</span>
            </button>
          </div>
          <pre className="p-4 bg-[#0B1120] border border-erp-border rounded-[12px] text-[11px] font-mono whitespace-pre overflow-x-auto text-emerald-400 leading-normal select-all max-h-[480px]">
            {postgresSchema}
          </pre>
        </div>
      )}
    </div>
  );
}
