/**
 * Exact integer paise money utilities.
 * All stored monetary values in Bug Spotter ERP (dataVersion >= 2) are integer paise
 * (1 INR = 100 paise) so arithmetic never uses floating-point numbers.
 */

export function toPaise(input: number | string | null | undefined): number {
  if (input === null || input === undefined || input === "") return 0;

  if (typeof input === "number") {
    if (!Number.isFinite(input)) {
      throw new Error(`Invalid monetary number: ${input}`);
    }
    return toPaise(String(input));
  }

  const cleaned = String(input).trim().replace(/[₹,\s]/g, "");
  if (cleaned === "" || cleaned === "-" || cleaned === "+") return 0;

  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    throw new Error(`Invalid monetary string: "${input}"`);
  }

  const sign = match[1] === "-" ? -1 : 1;
  const wholeStr = match[2];
  const fracStr = match[3] || "";

  const whole = Number(wholeStr);
  if (!Number.isSafeInteger(whole)) {
    throw new Error(`Monetary amount exceeds safe integer range: "${input}"`);
  }

  const padded = (fracStr + "000").slice(0, 3);
  let paiseFrac = Number(padded.slice(0, 2));
  const thirdDigit = Number(padded[2]);
  if (thirdDigit >= 5) {
    paiseFrac += 1;
  }

  const total = sign * (whole * 100 + paiseFrac);
  if (!Number.isSafeInteger(total)) {
    throw new Error(`Monetary paise amount exceeds safe integer range: "${input}"`);
  }
  return Object.is(total, -0) ? 0 : total;
}

export function safePaise(value: unknown): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    return Math.trunc(value);
  }
  if (typeof value === "string") {
    return toPaise(value);
  }
  return 0;
}

export function addPaise(...values: Array<number | undefined | null>): number {
  let total = 0;
  for (const v of values) {
    if (typeof v === "number" && Number.isFinite(v)) {
      total += Math.trunc(v);
    }
  }
  return total;
}

export function subPaise(a: number, b: number): number {
  return Math.trunc(a || 0) - Math.trunc(b || 0);
}

/**
 * Formats integer paise as Indian Rupee display string (e.g. 2000000 -> "₹20,000").
 * Omits ".00" when fractional paise is zero so whole-rupee amounts match existing display.
 */
export function formatINRFromPaise(paise: number | undefined | null): string {
  const safe = typeof paise === "number" && Number.isFinite(paise) ? Math.trunc(paise) : 0;
  const neg = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.trunc(abs / 100);
  const rem = abs % 100;
  const wholeFormatted = whole.toLocaleString();
  const fracFormatted = rem > 0 ? `.${String(rem).padStart(2, "0")}` : "";
  return `${neg ? "-" : ""}₹${wholeFormatted}${fracFormatted}`;
}

/**
 * Converts integer paise to an exact rupee string for form numeric inputs (e.g. 2000000 -> "20000").
 */
export function paiseToInputRupees(paise: number | undefined | null): string {
  const safe = typeof paise === "number" && Number.isFinite(paise) ? Math.trunc(paise) : 0;
  if (safe === 0) return "0";
  const neg = safe < 0;
  const abs = Math.abs(safe);
  const whole = Math.trunc(abs / 100);
  const rem = abs % 100;
  if (rem === 0) return `${neg ? "-" : ""}${whole}`;
  return `${neg ? "-" : ""}${whole}.${String(rem).padStart(2, "0")}`;
}

/**
 * Converts integer paise to numeric rupees strictly for charting libraries (Recharts).
 */
export function paiseToChartRupees(paise: number | undefined | null): number {
  return Number(paiseToInputRupees(paise));
}

/**
 * Splits an integer paise total into `count` integer paise installments.
 * Any remainder paise is added to the first tranche so the sum equals `totalPaise` exactly.
 */
export function splitPaiseEqually(totalPaise: number, count: number): number[] {
  const safeTotal = Math.max(0, Math.trunc(totalPaise));
  const safeCount = Math.max(1, Math.trunc(count));
  const base = Math.trunc(safeTotal / safeCount);
  const remainder = safeTotal % safeCount;
  const result: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    result.push(i === 0 ? base + remainder : base);
  }
  return result;
}

/**
 * Computes GST inclusive breakdown in integer paise without floating-point arithmetic.
 */
export function calcTaxBreakdownPaise(grossPaise: number, taxRatePercent: number): {
  taxablePaise: number;
  taxPaise: number;
} {
  const safeGross = Math.max(0, Math.trunc(grossPaise || 0));
  const safeRate = Math.max(0, Math.trunc(taxRatePercent || 0));
  if (safeRate === 0) {
    return { taxablePaise: safeGross, taxPaise: 0 };
  }
  const taxablePaise = Math.trunc((safeGross * 100) / (100 + safeRate));
  const taxPaise = Math.max(0, safeGross - taxablePaise);
  return { taxablePaise, taxPaise };
}

/**
 * Integer-scaled percentage string with 1 decimal place (avoids float drift).
 */
export function formatPercentOneDecimal(part: number, whole: number): string {
  if (!whole || whole <= 0) return "0.0";
  const scaled = Math.round((Math.trunc(part) * 1000) / Math.trunc(whole));
  const wholePct = Math.trunc(scaled / 10);
  const tenth = Math.abs(scaled % 10);
  return `${wholePct}.${tenth}`;
}
