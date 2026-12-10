import { Student } from "../types";
import { extractIndianMobileDigits } from "./phone";

export type StudentSortField = "admissionDate" | "regId" | "name";
export type SortDirection = "asc" | "desc";

export function getStudentDisplayRegId(student: Pick<Student, "id" | "studentIdAuto">): string {
  return student.studentIdAuto || `BS-2026-${String(student.id).slice(-4).toUpperCase()}`;
}

export function getStudentAdmissionDate(student: Pick<Student, "registrationDate" | "joiningDate">): string {
  return String(student.registrationDate || student.joiningDate || "");
}

/**
 * Case-insensitive student search matching:
 * - Name
 * - Email
 * - Registration ID (studentIdAuto & fallback display ID)
 * - Phone (with or without +91, spaces, or dashes)
 */
export function matchesStudentSearch(student: Student, rawQuery: string): boolean {
  const query = String(rawQuery || "").trim();
  if (!query) return true;

  const qLower = query.toLowerCase();
  const regId = getStudentDisplayRegId(student).toLowerCase();
  const autoId = String(student.studentIdAuto || "").toLowerCase();
  const name = String(student.name || "").toLowerCase();
  const email = String(student.email || "").toLowerCase();
  const phoneLower = String(student.phone || "").toLowerCase();

  if (
    name.includes(qLower) ||
    email.includes(qLower) ||
    regId.includes(qLower) ||
    autoId.includes(qLower) ||
    phoneLower.includes(qLower)
  ) {
    return true;
  }

  // Digits-only comparison ignoring +91, spaces, and dashes
  const qDigitsAll = query.replace(/\D/g, "");
  const qDigitsNational = extractIndianMobileDigits(query);
  if (qDigitsAll.length > 0) {
    const phoneDigitsAll = String(student.phone || "").replace(/\D/g, "");
    const phoneDigitsNational = extractIndianMobileDigits(student.phone || "");
    if (
      phoneDigitsAll.includes(qDigitsAll) ||
      (qDigitsNational.length > 0 && phoneDigitsNational.includes(qDigitsNational))
    ) {
      return true;
    }
  }

  return false;
}

const numericCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base"
});

function compareStringsNumeric(a: string, b: string): number {
  return numericCollator.compare(a, b);
}

/**
 * Deterministic sorter for Students table.
 * Default sort: admissionDate desc, with numeric-aware Reg ID desc tiebreaker.
 */
export function sortStudents(
  students: Student[],
  field: StudentSortField = "admissionDate",
  direction: SortDirection = "desc"
): Student[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...students].sort((a, b) => {
    if (field === "admissionDate") {
      const dateA = getStudentAdmissionDate(a);
      const dateB = getStudentAdmissionDate(b);
      if (dateA !== dateB) {
        return dateA < dateB ? -1 * factor : 1 * factor;
      }
      // Tiebreaker: Registration ID descending (numeric-aware)
      const regCmp = compareStringsNumeric(getStudentDisplayRegId(b), getStudentDisplayRegId(a));
      if (regCmp !== 0) return regCmp;
      return compareStringsNumeric(a.name || "", b.name || "");
    }

    if (field === "regId") {
      const regCmp = compareStringsNumeric(getStudentDisplayRegId(a), getStudentDisplayRegId(b));
      if (regCmp !== 0) return regCmp * factor;
      const dateA = getStudentAdmissionDate(a);
      const dateB = getStudentAdmissionDate(b);
      if (dateA !== dateB) return dateA < dateB ? 1 : -1;
      return compareStringsNumeric(a.name || "", b.name || "");
    }

    // field === "name"
    const nameCmp = compareStringsNumeric(String(a.name || ""), String(b.name || ""));
    if (nameCmp !== 0) return nameCmp * factor;
    return compareStringsNumeric(getStudentDisplayRegId(b), getStudentDisplayRegId(a));
  });
}
