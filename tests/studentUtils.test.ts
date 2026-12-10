import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractIndianMobileDigits,
  formatPhone,
  formatPhoneAsTyping,
  getComparablePhoneKey,
  validatePhone
} from "../src/utils/phone.ts";
import {
  getStudentDisplayRegId,
  matchesStudentSearch,
  sortStudents
} from "../src/utils/studentList.ts";
import { Student } from "../src/types.ts";

describe("Indian Mobile Validation & Formatting (phone.ts)", () => {
  it("accepts valid 10-digit numbers with optional +91, 91, 0, spaces, or dashes", () => {
    const cases = [
      "9876543219",
      "+91 98765 43219",
      "+91-98765-43219",
      "919876543219",
      "09876543219",
      "0 98765-43219",
      "6123456789",
      "7012345678",
      "8123456789",
      "9123456789"
    ];

    for (const input of cases) {
      const res = validatePhone(input);
      assert.equal(res.valid, true, `Expected "${input}" to be valid, got error: ${res.error}`);
      assert.equal(res.digits.length, 10);
      assert.match(res.formatted, /^\+91 [6-9]\d{4} \d{5}$/);
    }
  });

  it("preserves 10-digit numbers starting with 91 (like 9123456789)", () => {
    assert.equal(extractIndianMobileDigits("9123456789"), "9123456789");
    assert.equal(formatPhone("9123456789"), "+91 91234 56789");
    assert.equal(formatPhone("+91 91234 56789"), "+91 91234 56789");
    assert.equal(getComparablePhoneKey("+91 91234-56789"), "9123456789");
  });

  it("rejects wrong lengths, invalid starting digits, all-same-digit, sequential, and 7+ repeated digits", () => {
    const invalidInputs = [
      "",
      "987654321",       // 9 digits
      "987654321012",    // 12 digits not starting with 91 -> invalid length
      "5876543210",      // starts with 5
      "1234567890",      // sequential + starts with 1
      "9876543210",      // sequential descending
      "6789012345",      // sequential ascending
      "9999999999",      // all same digits
      "6666666666",      // all same digits
      "9877777771",      // 7 repeated digits in a row
      "8111111123"       // 7 repeated 1s in a row
    ];

    for (const input of invalidInputs) {
      const res = validatePhone(input);
      assert.equal(res.valid, false, `Expected "${input}" to be invalid`);
      assert.ok(res.error && res.error.length > 0);
    }
  });

  it("auto-formats cleanly as the user types", () => {
    assert.equal(formatPhoneAsTyping(""), "");
    assert.equal(formatPhoneAsTyping("987"), "+91 987");
    assert.equal(formatPhoneAsTyping("9876543"), "+91 98765 43");
    assert.equal(formatPhoneAsTyping("+91 9876543219"), "+91 98765 43219");
    assert.equal(formatPhoneAsTyping("09876543219"), "+91 98765 43219");
  });
});

function makeStudent(overrides: Partial<Student>): Student {
  return {
    id: overrides.id || "st_default",
    studentIdAuto: overrides.studentIdAuto || "REG-2026-001",
    name: overrides.name || "Test Student",
    email: overrides.email || "test@example.com",
    phone: overrides.phone || "+91 98765 43219",
    courseId: overrides.courseId || "c1",
    batchId: overrides.batchId || "b1",
    joiningDate: overrides.joiningDate || "2026-01-10",
    registrationDate: overrides.registrationDate || "2026-01-10",
    paymentScheme: "One-Time",
    totalFee: 5000000,
    discount: 0,
    netPayable: 5000000,
    status: "Active",
    installments: [],
    ...overrides
  };
}

describe("Student Search & Numeric-Aware Sorting (studentList.ts)", () => {
  it("matches name, email, partial case-insensitive Reg ID, and phone ignoring +91/spaces/dashes", () => {
    const s = makeStudent({
      id: "st_abc123",
      studentIdAuto: "REG-2026-010",
      name: "Ananya Verma",
      email: "ananya.verma@bugspotter.in",
      phone: "+91 98765 43219"
    });

    assert.equal(matchesStudentSearch(s, "ananya"), true);
    assert.equal(matchesStudentSearch(s, "reg-2026-010"), true);
    assert.equal(matchesStudentSearch(s, "2026-010"), true);
    assert.equal(matchesStudentSearch(s, "bugspotter.in"), true);
    assert.equal(matchesStudentSearch(s, "9876543219"), true);
    assert.equal(matchesStudentSearch(s, "+91-98765-43219"), true);
    assert.equal(matchesStudentSearch(s, "09876543219"), true);
    assert.equal(matchesStudentSearch(s, "REG-2026-999"), false);
  });

  it("sorts by admissionDate descending by default with numeric-aware Reg ID descending tiebreaker", () => {
    const s1 = makeStudent({
      id: "st_1",
      studentIdAuto: "REG-2026-002",
      name: "Zoya",
      registrationDate: "2026-03-10"
    });
    const s2 = makeStudent({
      id: "st_2",
      studentIdAuto: "REG-2026-010",
      name: "Aarav",
      registrationDate: "2026-03-10"
    });
    const s3 = makeStudent({
      id: "st_3",
      studentIdAuto: "REG-2026-001",
      name: "Meera",
      registrationDate: "2026-03-15"
    });

    const sortedDefault = sortStudents([s1, s2, s3], "admissionDate", "desc");
    assert.deepEqual(
      sortedDefault.map((s) => getStudentDisplayRegId(s)),
      ["REG-2026-001", "REG-2026-010", "REG-2026-002"]
    );

    const sortedByRegAsc = sortStudents([s2, s1, s3], "regId", "asc");
    assert.deepEqual(
      sortedByRegAsc.map((s) => getStudentDisplayRegId(s)),
      ["REG-2026-001", "REG-2026-002", "REG-2026-010"]
    );

    const sortedByNameAsc = sortStudents([s1, s2, s3], "name", "asc");
    assert.deepEqual(
      sortedByNameAsc.map((s) => s.name),
      ["Aarav", "Meera", "Zoya"]
    );
  });
});
