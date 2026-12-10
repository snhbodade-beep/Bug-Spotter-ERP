export interface PhoneValidationResult {
  valid: boolean;
  digits: string;
  formatted: string;
  error?: string;
}

const SEQUENTIAL_DUMMY_NUMBERS = new Set([
  "0123456789",
  "1234567890",
  "2345678901",
  "3456789012",
  "4567890123",
  "5678901234",
  "6789012345",
  "7890123456",
  "8901234567",
  "9012345678",
  "9876543210",
  "8765432109",
  "7654321098",
  "6543210987"
]);

/**
 * Extracts national digits from user input with optional +91, 91, 0, spaces, or dashes.
 * Carefully preserves 10-digit numbers starting with "91" (e.g. 9123456789) unless
 * an explicit +91 prefix or 12-digit 91XXXXXXXXXX is provided.
 */
export function extractIndianMobileDigits(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";

  const hasExplicitPlus91 = /^\+\s*91(?:[\s\-]|$)/.test(trimmed) || trimmed.startsWith("+91");
  const allDigits = trimmed.replace(/\D/g, "");
  if (!allDigits) return "";

  if (hasExplicitPlus91) {
    return allDigits.startsWith("91") ? allDigits.slice(2) : allDigits;
  }

  if (allDigits.length === 12 && allDigits.startsWith("91")) {
    return allDigits.slice(2);
  }

  if (allDigits.length > 10 && allDigits.startsWith("91")) {
    return allDigits.slice(2);
  }

  if (allDigits.startsWith("0")) {
    return allDigits.slice(1);
  }

  return allDigits;
}

/**
 * Validates an Indian mobile number.
 * Rules:
 * - Accepts optional +91, 91, 0, spaces, dashes and strips to 10 digits
 * - Exactly 10 digits, starting with 6, 7, 8, or 9
 * - Rejects all-same-digit numbers (e.g. 9999999999)
 * - Rejects sequential dummy numbers (e.g. 1234567890, 9876543210)
 * - Rejects 7 or more repeated digits in a row
 */
export function validatePhone(raw: string): PhoneValidationResult {
  const trimmed = String(raw || "").trim();
  if (!trimmed) {
    return {
      valid: false,
      digits: "",
      formatted: "",
      error: "Mobile number is required."
    };
  }

  const digits = extractIndianMobileDigits(trimmed);

  if (digits.length !== 10) {
    return {
      valid: false,
      digits,
      formatted: trimmed,
      error: "Enter a valid 10-digit Indian mobile number (e.g. +91 98765 43210)."
    };
  }

  if (!/^[6-9]\d{9}$/.test(digits)) {
    return {
      valid: false,
      digits,
      formatted: formatTenDigits(digits),
      error: "Indian mobile numbers must start with 6, 7, 8, or 9."
    };
  }

  if (/^(\d)\1{9}$/.test(digits)) {
    return {
      valid: false,
      digits,
      formatted: formatTenDigits(digits),
      error: "Dummy numbers with all identical digits are not allowed."
    };
  }

  if (SEQUENTIAL_DUMMY_NUMBERS.has(digits)) {
    return {
      valid: false,
      digits,
      formatted: formatTenDigits(digits),
      error: "Sequential dummy phone numbers are not allowed."
    };
  }

  if (/(\d)\1{6,}/.test(digits)) {
    return {
      valid: false,
      digits,
      formatted: formatTenDigits(digits),
      error: "Numbers with 7 or more repeated digits in a row are not allowed."
    };
  }

  return {
    valid: true,
    digits,
    formatted: formatTenDigits(digits)
  };
}

function formatTenDigits(tenDigits: string): string {
  const clean = tenDigits.slice(0, 10);
  if (clean.length <= 5) return `+91 ${clean}`;
  return `+91 ${clean.slice(0, 5)} ${clean.slice(5)}`;
}

/**
 * Formats a phone number into normalized "+91 XXXXX XXXXX" when 10 digits can be extracted.
 */
export function formatPhone(raw: string): string {
  const digits = extractIndianMobileDigits(raw);
  if (digits.length === 10) {
    return formatTenDigits(digits);
  }
  return String(raw || "").trim();
}

/**
 * Auto-formats mobile number cleanly as the user types.
 */
export function formatPhoneAsTyping(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";

  const digits = extractIndianMobileDigits(trimmed).slice(0, 10);
  if (!digits) {
    // Allow user to backspace country prefix cleanly without locking input
    if (trimmed === "+" || trimmed === "+9" || trimmed === "+91") {
      return "";
    }
    return "";
  }

  if (digits.length <= 5) {
    return `+91 ${digits}`;
  }
  return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
}

/**
 * Normalizes a phone string into canonical digits for duplicate & search comparisons.
 */
export function getComparablePhoneKey(raw: string): string {
  const digits = extractIndianMobileDigits(raw);
  if (digits.length >= 10) return digits.slice(-10);
  return String(raw || "").replace(/\D/g, "");
}
