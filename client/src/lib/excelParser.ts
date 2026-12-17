import * as XLSX from 'xlsx';
import {
  CATEGORIES,
  EXPENSE_CATEGORIES,
  type ExpenseFrequency,
  type TransactionType,
} from '../types';

export type SheetLayoutMode = 'rows' | 'pivot';
export type RowKind = 'asset' | 'expense';

export interface ParsedPreviewRow {
  rowId: string;
  selected: boolean;
  sheetName: string;
  sourceRow: number;
  kind: RowKind;
  name: string;
  category: string;
  txType: TransactionType; // used when kind === 'asset'
  isRecurring: boolean;    // used when kind === 'expense'
  frequency: ExpenseFrequency | null;
  date: string;            // YYYY-MM-DD or '' if unrecognized
  rawDate: string;
  amountInr: number;       // positive INR or 0 if invalid
  rawAmount: string;
  stockName: string;
  shares: number | null;
  pricePerShareInr: number | null;
  note: string;
}

export interface ColumnMapping {
  nameCol: number;
  kindCol: number;
  categoryCol: number;
  typeCol: number;
  dateCol: number;
  amountCol: number;
  currentValueCol: number;
  recurringCol: number;
  stockCol: number;
  sharesCol: number;
  priceCol: number;
  noteCol: number;
}

export interface SheetData {
  name: string;
  allRows: unknown[][];
  headerRowIndex: number;
  headers: string[];
  rawRows: unknown[][];
  detectedLayout: SheetLayoutMode;
  pivotDateColumns: { colIndex: number; header: string; isoDate: string }[];
  mapping: ColumnMapping;
}

const MONTH_ALIASES: Record<string, number> = {
  jan: 1, january: 1, jaun: 1, janaury: 1,
  feb: 2, february: 2, febr: 2, febraury: 2,
  mar: 3, march: 3, marc: 3, mrc: 3,
  apr: 4, april: 4, aprl: 4,
  may: 5,
  jun: 6, june: 6, juen: 6,
  jul: 7, july: 7, jly: 7,
  aug: 8, august: 8, augest: 8, augs: 8,
  sep: 9, sept: 9, spet: 9, spte: 9, septe: 9, september: 9, septmber: 9, septermber: 9,
  oct: 10, october: 10, otc: 10, octo: 10,
  nov: 11, november: 11, novmber: 11, novem: 11,
  dec: 12, december: 12, decmber: 12, dece: 12,
};

const FUZZY_MONTH_TARGETS: [string, number][] = [
  ['january', 1], ['jan', 1],
  ['february', 2], ['feb', 2],
  ['march', 3], ['mar', 3],
  ['april', 4], ['apr', 4],
  ['june', 6], ['jun', 6],
  ['july', 7], ['jul', 7],
  ['august', 8], ['aug', 8],
  ['september', 9], ['sept', 9], ['sep', 9],
  ['october', 10], ['oct', 10],
  ['november', 11], ['nov', 11],
  ['december', 12], ['dec', 12],
];

function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 99;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      if (a[i - 1] === b[j - 1]) {
        dp[j] = prev;
      } else {
        dp[j] = 1 + Math.min(prev, dp[j], dp[j - 1]);
      }
      prev = temp;
    }
  }
  return dp[n];
}

function resolveMonthToken(token: string): number | null {
  const clean = token.toLowerCase().replace(/[^a-z]/g, '');
  if (!clean) return null;
  if (MONTH_ALIASES[clean]) return MONTH_ALIASES[clean];
  if (clean.length >= 4) {
    for (const [target, month] of FUZZY_MONTH_TARGETS) {
      if (editDistance(clean, target) <= 1) return month;
    }
  }
  return null;
}

function normalizeYear(rawNum: number): number | null {
  if (rawNum >= 1990 && rawNum <= 2099) return rawNum;
  if (rawNum >= 0 && rawNum <= 79) return 2000 + rawNum;
  if (rawNum >= 80 && rawNum <= 99) return 1900 + rawNum;
  return null;
}

function formatYMD(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Parses messy real-world dates:
 * - "june 26" -> "2026-06-01"
 * - "spet 25" -> "2025-09-01"
 * - "dec 25" -> "2025-12-01"
 * - "march 26" -> "2026-03-01"
 * - "15 sept 25", "15/09/2025", "2025-09-15", Excel serial numbers, Date objects.
 */
export function parseFlexibleDate(raw: unknown): string | null {
  if (raw == null || raw === '') return null;

  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = raw.getMonth() + 1;
    const d = raw.getDate();
    return formatYMD(y, m, d);
  }

  if (typeof raw === 'number' && isFinite(raw)) {
    if (raw > 20000 && raw < 80000) {
      const utc = new Date(Date.UTC(1899, 11, 30 + Math.floor(raw)));
      return formatYMD(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
    }
    return null;
  }

  const str = String(raw).trim();
  if (!str) return null;

  // ISO YYYY-MM-DD or YYYY/MM/DD
  let m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    return formatYMD(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // YYYY-MM or YYYY/MM
  m = str.match(/^(\d{4})[-/](\d{1,2})$/);
  if (m) {
    return formatYMD(Number(m[1]), Number(m[2]), 1);
  }

  // MM/YYYY or MM-YYYY
  m = str.match(/^(\d{1,2})[-/](\d{4})$/);
  if (m) {
    return formatYMD(Number(m[2]), Number(m[1]), 1);
  }

  // DD/MM/YYYY or DD-MM-YYYY (also DD/MM/YY)
  m = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = normalizeYear(Number(m[3]));
    if (y !== null) {
      if (b <= 12) return formatYMD(y, b, a);
      if (a <= 12) return formatYMD(y, a, b);
    }
  }

  // Fiscal year hints like "FY26", "FY 2025-26"
  m = str.match(/^FY\s*'?(\d{2,4})(?:\s*[-/]\s*\d{2,4})?$/i);
  if (m) {
    const y = normalizeYear(Number(m[1]));
    if (y !== null) return formatYMD(y, 4, 1);
  }

  // Tokenized fuzzy text parsing: "june 26", "spet 25", "dec '25", "15 march 26", "25-sep-2026"
  const normalized = str
    .replace(/['’]/g, ' ')
    .replace(/\b(\d{1,2})(st|nd|rd|th)\b/gi, '$1')
    .replace(/[-_.,/\\]+/g, ' ')
    .trim();

  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (tokens.length === 2 || tokens.length === 3) {
    let monthVal: number | null = null;
    const nums: number[] = [];

    for (const tok of tokens) {
      const maybeMonth = resolveMonthToken(tok);
      if (maybeMonth !== null && monthVal === null) {
        monthVal = maybeMonth;
      } else if (/^\d+$/.test(tok)) {
        nums.push(Number(tok));
      } else {
        const glued = tok.match(/^([a-zA-Z]+)(\d{2,4})$/) || tok.match(/^(\d{2,4})([a-zA-Z]+)$/);
        if (glued) {
          const alpha = /^[a-zA-Z]+$/.test(glued[1]) ? glued[1] : glued[2];
          const digits = /^\d+$/.test(glued[1]) ? glued[1] : glued[2];
          const m2 = resolveMonthToken(alpha);
          if (m2 !== null && monthVal === null) {
            monthVal = m2;
            nums.push(Number(digits));
          }
        }
      }
    }

    if (monthVal !== null) {
      if (nums.length === 1) {
        const y = normalizeYear(nums[0]);
        if (y !== null) return formatYMD(y, monthVal, 1);
      } else if (nums.length === 2) {
        let day: number;
        let yr: number | null;
        if (nums[0] >= 1900) {
          yr = nums[0];
          day = nums[1];
        } else {
          day = nums[0];
          yr = normalizeYear(nums[1]);
        }
        if (yr !== null) return formatYMD(yr, monthVal, day);
      }
    }
  }

  // Handle single glued token like "june26" or "spet25"
  if (tokens.length === 1) {
    const glued = tokens[0].match(/^([a-zA-Z]{3,})(\d{2,4})$/);
    if (glued) {
      const m2 = resolveMonthToken(glued[1]);
      const y2 = normalizeYear(Number(glued[2]));
      if (m2 !== null && y2 !== null) return formatYMD(y2, m2, 1);
    }
  }

  return null;
}

export function parseFlexibleAmountInr(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'number' && isFinite(raw)) {
    return raw === 0 ? null : Math.abs(raw);
  }
  const str = String(raw)
    .replace(/[₹$,\s]/g, '')
    .replace(/^(?:rs\.?|inr)\s*/i, '')
    .trim();
  if (!str) return null;

  const multMatch = str.match(/^\(?-?(\d+(?:\.\d+)?)(k|l|lakh|lakhs|cr|crore|crores)\)?$/i);
  if (multMatch) {
    const base = parseFloat(multMatch[1]);
    const unit = multMatch[2].toLowerCase();
    const factor = unit === 'k' ? 1000 : unit.startsWith('cr') ? 10_000_000 : 100_000;
    const val = base * factor;
    return val > 0 ? val : null;
  }

  // Reject pure alphabetic strings with no digits
  if (!/\d/.test(str)) return null;

  const parenMatch = str.match(/^\(([\d.]+)\)$/);
  const num = parenMatch ? parseFloat(parenMatch[1]) : parseFloat(str.replace(/[^\d.-]/g, ''));
  if (!isFinite(num) || num === 0) return null;
  return Math.abs(num);
}

const ASSET_CATEGORY_KEYWORDS: [RegExp, string][] = [
  [/\b(?:crypto|bitcoin|btc|eth|ethereum|solana|usdt|coin|web3|binance|coindcx|wazirx)\b/i, 'Crypto'],
  [/\b(?:gold|sgb|sovereign gold|silver|bullion)\b/i, 'Gold'],
  [/\b(?:ppf|epf|pf|nps|vpf|provident)\b/i, 'PPF/EPF'],
  [/\b(?:fd|fixed deposit|term deposit|rd|recurring deposit|bond|bonds|debenture|debentures|gsec|ncd|treasury)\b/i, 'Fixed Deposits'],
  [/\b(?:mutual|mf|sip|elss|flexi|nifty|index fund|amc|midcap|smallcap|largecap)\b/i, 'Mutual Funds'],
  [/\b(?:stock|stocks|equity|equities|share|shares|demat|zerodha|groww|angel|nse|bse|etf|reit|ltd|corp)\b/i, 'Stocks'],
];

const EXPENSE_CATEGORY_KEYWORDS: [RegExp, string][] = [
  [/\b(?:rent|house|housing|mortgage|maintenance|flat)\b/i, 'Housing'],
  [/\b(?:bill|bills|electric|electricity|power|wifi|internet|broadband|mobile|recharge|water|gas|utility|utilities|subscri\w*)\b/i, 'Bills & Utilities'],
  [/\b(?:food|grocer\w*|dining|restaurant|swiggy|zomato|cafe)\b/i, 'Food & Dining'],
  [/\b(?:fuel|petrol|diesel|uber|ola|metro|flight|travel|transport|commute)\b/i, 'Transport'],
  [/\b(?:health|medical|doctor|hospital|pharma|gym|fitness)\b/i, 'Health'],
  [/\b(?:insurance|lic|term plan|health cover|policy)\b/i, 'Insurance'],
  [/\b(?:emi|loan|loans|credit card|interest)\b/i, 'EMI & Loans'],
  [/\b(?:shop|shopping|amazon|flipkart|clothes|gadget|electronics)\b/i, 'Shopping'],
  [/\b(?:movie|netflix|spotify|entertainment|trip|vacation)\b/i, 'Entertainment'],
];

function inferKindAndCategory(
  sheetName: string,
  name: string,
  rawKind: string,
  rawCategory: string
): { kind: RowKind; category: string } {
  const combinedKind = `${rawKind} ${sheetName}`.toLowerCase();
  const textForCat = `${rawCategory} ${name} ${rawKind}`.trim();

  let kind: RowKind | null = null;
  if (/\b(expense|expenses|spend|spending|outflow|bill|bills|emi|cost|debit)\b/i.test(rawKind)) {
    kind = 'expense';
  } else if (/\b(asset|assets|investment|investments|holding|holdings|portfolio|wealth|saving|savings)\b/i.test(rawKind)) {
    kind = 'asset';
  }

  const cleanRawCat = rawCategory.trim();
  const matchedAssetPreset = CATEGORIES.find(
    c => c.toLowerCase() === cleanRawCat.toLowerCase()
  );
  if (matchedAssetPreset) {
    return { kind: kind ?? 'asset', category: matchedAssetPreset };
  }

  const matchedExpPreset = EXPENSE_CATEGORIES.find(
    c => c.toLowerCase() === cleanRawCat.toLowerCase()
  );
  if (matchedExpPreset) {
    return { kind: kind ?? 'expense', category: matchedExpPreset };
  }

  for (const [rx, cat] of ASSET_CATEGORY_KEYWORDS) {
    if (rx.test(textForCat)) {
      return { kind: kind ?? 'asset', category: cat };
    }
  }

  for (const [rx, cat] of EXPENSE_CATEGORY_KEYWORDS) {
    if (rx.test(textForCat)) {
      return { kind: kind ?? 'expense', category: cat };
    }
  }

  if (/\b(expense|expenses|spend|spending|bill|budget|outflow)\b/i.test(combinedKind)) {
    return { kind: 'expense', category: cleanRawCat || 'Other' };
  }
  if (/\b(asset|assets|investment|investments|portfolio|wealth|holding)\b/i.test(combinedKind)) {
    return { kind: 'asset', category: cleanRawCat || 'Other' };
  }

  return { kind: kind ?? 'asset', category: cleanRawCat || 'Other' };
}

function inferTxType(rawType: string): TransactionType {
  const lower = rawType.toLowerCase();
  if (/\b(withdraw|sell|sold|redeem|out|redemption)\b/i.test(lower)) return 'withdraw';
  if (/\b(value|valuation|current|worth|balance|market|nav|snapshot|update)\b/i.test(lower)) {
    return 'value_update';
  }
  return 'add';
}

function inferRecurrence(raw: string): { isRecurring: boolean; frequency: ExpenseFrequency | null } {
  const lower = raw.toLowerCase().trim();
  if (!lower || /^(no|false|0|one[- ]?time|once|single)$/i.test(lower)) {
    return { isRecurring: false, frequency: null };
  }
  if (/week|weekly/i.test(lower)) return { isRecurring: true, frequency: 'weekly' };
  if (/quarter|quarterly/i.test(lower)) return { isRecurring: true, frequency: 'quarterly' };
  if (/year|yearly|annual/i.test(lower)) return { isRecurring: true, frequency: 'yearly' };
  if (/month|monthly|recurring|yes|true|1|every|fixed|emi|bill|rent|subscription/i.test(lower)) {
    return { isRecurring: true, frequency: 'monthly' };
  }
  return { isRecurring: false, frequency: null };
}

function autoMapColumns(headers: string[], dataRows: unknown[][]): ColumnMapping {
  const find = (patterns: RegExp[], excludeIndices: number[] = []) => {
    for (const rx of patterns) {
      const idx = headers.findIndex((h, i) => !excludeIndices.includes(i) && rx.test(h.trim()));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const nameCol = find([
    /^(name|title|item|investment|asset|holding|scheme|fund|security|instrument|particulars|description)$/i,
    /name|title|investment|asset|holding|scheme|fund|particulars|desc|account|symbol|security/i,
  ]);
  const kindCol = find(
    [/^(kind|bucket|asset\/expense|asset or expense|class)$/i, /asset.*expense|kind/i],
    [nameCol]
  );
  const categoryCol = find(
    [/^(category|asset class|sub.?category|group|sector)$/i, /category|asset.?class/i],
    [nameCol, kindCol]
  );
  const typeCol = find(
    [/^(type|tx.?type|action|transaction)$/i, /^type$/i],
    [nameCol, kindCol, categoryCol]
  );
  const dateCol = find(
    [/^(date|month|period|as of|as on|dated|updated)$/i, /date|month|period|as.?of|as.?on/i],
    [nameCol]
  );

  // Separate Invested/Amount vs Current Value when spreadsheets have both
  let amountCol = find(
    [
      /^(amount|invested|invested amount|investment|cost|cost basis|buy value|principal|capital|spent|debit|inr|rs|total)$/i,
      /invested|buy.?val|cost|principal|capital|amount|spent|debit|inr/i,
    ],
    [nameCol, dateCol]
  );
  const currentValueCol = find(
    [
      /^(current value|market value|present value|valuation|current|corpus|closing balance|balance|worth|value)$/i,
      /current.?val|market.?val|present.?val|valuation|worth|balance|corpus|value/i,
    ],
    [nameCol, dateCol, amountCol]
  );

  // If only currentValueCol matched and amountCol didn't, promote it cleanly if it's the sole amount column
  if (amountCol === -1 && currentValueCol !== -1) {
    amountCol = currentValueCol;
  }

  const recurringCol = find([/^(recurring|frequency|repeat|interval|schedule)$/i, /recurr|freq|repeat/i]);
  const stockCol = find([/^(stock|ticker|stock name|scrip)$/i], [nameCol]);
  const sharesCol = find([/^(shares|qty|quantity|units)$/i]);
  const priceCol = find([/^(price per share|unit price|avg price|buy price|nav|ltp|pps|price)$/i]);
  const noteCol = find([/^(note|notes|remarks|comment|memo)$/i]);

  // Fallback heuristics if headers weren't named cleanly
  const sampleRows = dataRows.slice(0, 20);
  const canComputeFromSharesPrice = sharesCol !== -1 && priceCol !== -1;
  if (amountCol === -1 && !canComputeFromSharesPrice) {
    for (let c = 0; c < headers.length; c++) {
      if ([nameCol, dateCol, kindCol, categoryCol, typeCol, sharesCol, priceCol].includes(c)) continue;
      const numericHits = sampleRows.filter(
        r => c < r.length && parseFlexibleAmountInr(r[c]) !== null && parseFlexibleDate(r[c]) === null
      ).length;
      if (numericHits >= 1) {
        amountCol = c;
        break;
      }
    }
  }

  const resolvedNameCol =
    nameCol !== -1
      ? nameCol
      : headers.findIndex(
          (_, c) =>
            c !== dateCol &&
            c !== amountCol &&
            c !== currentValueCol &&
            sampleRows.some(r => {
              const s = String(r[c] ?? '').trim();
              return s.length > 0 && parseFlexibleAmountInr(s) === null && parseFlexibleDate(s) === null;
            })
        );

  return {
    nameCol: resolvedNameCol !== -1 ? resolvedNameCol : 0,
    kindCol,
    categoryCol,
    typeCol,
    dateCol,
    amountCol,
    currentValueCol: currentValueCol === amountCol ? -1 : currentValueCol,
    recurringCol,
    stockCol,
    sharesCol,
    priceCol,
    noteCol,
  };
}

const HEADER_HINT_REGEX =
  /name|title|asset|investment|fund|scheme|stock|holding|category|date|month|amount|value|invested|cost|balance|expense|recurring|qty|shares|price/i;

function detectBestHeaderRow(aoa: unknown[][]): number {
  let bestIdx = 0;
  let bestScore = -1;
  const limit = Math.min(25, aoa.length - 1);

  for (let i = 0; i < limit; i++) {
    const row = aoa[i] || [];
    const cells = row.map(c => String(c ?? '').trim()).filter(Boolean);
    if (cells.length < 2) continue;

    let score = cells.length;
    for (const cell of cells) {
      if (HEADER_HINT_REGEX.test(cell) || parseFlexibleDate(cell) !== null) {
        score += 5;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function buildSheetData(
  name: string,
  allRows: unknown[][],
  headerRowIndex: number
): SheetData | null {
  if (allRows.length === 0) return null;
  const safeIdx = Math.max(0, Math.min(headerRowIndex, allRows.length - 1));
  const rawHeaderRow = allRows[safeIdx] || [];
  const maxCols = allRows.reduce((m, r) => Math.max(m, r?.length ?? 0), rawHeaderRow.length);

  const headers: string[] = [];
  for (let c = 0; c < maxCols; c++) {
    const cell = rawHeaderRow[c];
    if (cell instanceof Date) {
      headers.push(formatYMD(cell.getFullYear(), cell.getMonth() + 1, cell.getDate()) ?? `Column ${c + 1}`);
    } else {
      const s = String(cell ?? '').trim();
      headers.push(s || `Column ${c + 1}`);
    }
  }

  const dataRows = allRows
    .slice(safeIdx + 1)
    .filter(row => (row || []).some(cell => String(cell ?? '').trim() !== ''));

  const pivotDateColumns: { colIndex: number; header: string; isoDate: string }[] = [];
  headers.forEach((hdr, idx) => {
    const iso = parseFlexibleDate(hdr);
    if (iso) pivotDateColumns.push({ colIndex: idx, header: hdr, isoDate: iso });
  });

  const mapping = autoMapColumns(headers, dataRows);
  const detectedLayout: SheetLayoutMode = pivotDateColumns.length >= 2 ? 'pivot' : 'rows';

  return {
    name,
    allRows,
    headerRowIndex: safeIdx,
    headers,
    rawRows: dataRows,
    detectedLayout,
    pivotDateColumns,
    mapping,
  };
}

function looksLikeReadableText(text: string): boolean {
  const sample = text.slice(0, 4096);
  if (!sample.trim()) return false;
  let badChars = 0;
  for (let i = 0; i < sample.length; i++) {
    const code = sample.charCodeAt(i);
    if (
      code === 0 ||
      code === 0xfffd ||
      (code < 32 && code !== 9 && code !== 10 && code !== 13)
    ) {
      badChars++;
    }
  }
  return badChars / sample.length < 0.02;
}

function detectFatalBinaryFormat(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null;

  // PDF uploaded by mistake
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    return 'PDF files cannot be imported directly. Please export or copy your holdings into an .xlsx or .csv file.';
  }

  // ZIP container (.xlsx / .xlsm / .ods / Apple .numbers)
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    const ascii = new TextDecoder('latin1').decode(bytes.slice(0, 4096));
    if (/Index\/|Document\.iwa|\.numbers/i.test(ascii)) {
      return 'This appears to be an Apple Numbers file. Please export it as Excel (.xlsx) or CSV and upload again.';
    }
    if (/EncryptedPackage/i.test(ascii)) {
      return 'This Excel file is password-protected or encrypted. Save an unprotected .xlsx or .csv copy and try again.';
    }
  }

  // Encrypted OLE2 container (encrypted .xlsx or encrypted .xls)
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    const ascii = new TextDecoder('latin1').decode(bytes.slice(0, Math.min(bytes.length, 32768)));
    if (/E\x00n\x00c\x00r\x00y\x00p\x00t|EncryptedPackage|StrongEncryption/i.test(ascii)) {
      return 'This Excel file is password-protected or encrypted. Save an unprotected .xlsx or .csv copy and try again.';
    }
  }

  return null;
}

function aoaContainsBinaryGarbage(aoa: unknown[][]): boolean {
  const sampleCells = aoa
    .slice(0, 10)
    .flat()
    .map(c => String(c ?? ''))
    .filter(Boolean);
  if (sampleCells.length === 0) return false;
  const joined = sampleCells.slice(0, 30).join('');
  if (joined.length === 0) return false;
  let bad = 0;
  for (let i = 0; i < joined.length; i++) {
    const code = joined.charCodeAt(i);
    if (code === 0 || (code < 32 && code !== 9 && code !== 10 && code !== 13)) {
      bad++;
    }
  }
  return bad / joined.length > 0.05;
}

function readWorkbookRobust(buffer: ArrayBuffer): XLSX.WorkBook {
  const bytes = new Uint8Array(buffer);
  if (bytes.length === 0) {
    throw new Error('The uploaded file is empty.');
  }

  const fatalFormat = detectFatalBinaryFormat(bytes);
  if (fatalFormat) {
    throw new Error(fatalFormat);
  }

  const readTry = (data: Uint8Array | string, type: 'array' | 'string', cellDates: boolean) =>
    XLSX.read(data, { type, cellDates });

  try {
    const wb = readTry(bytes, 'array', true);
    if (wb.SheetNames.length > 0) return wb;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypt|password/i.test(msg)) {
      throw new Error(
        'This Excel file is password-protected or encrypted. Save an unprotected .xlsx or .csv copy and try again.'
      );
    }
  }

  // Retry binary read without cellDates in case custom workbook date formats tripped SheetJS
  try {
    const wb = readTry(bytes, 'array', false);
    if (wb.SheetNames.length > 0) return wb;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/encrypt|password/i.test(msg)) {
      throw new Error(
        'This Excel file is password-protected or encrypted. Save an unprotected .xlsx or .csv copy and try again.'
      );
    }
  }

  if (
    bytes.length >= 4 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0
  ) {
    throw new Error(
      'Could not parse this legacy .xls file. Please re-save it as a standard .xlsx or .csv file and try again.'
    );
  }

  // Only attempt string decoding if the payload isn't raw ZIP binary and looks like text (HTML/XML/CSV/TSV)
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!isZip) {
    const encodings = ['utf-8', 'utf-16le'] as const;
    for (const enc of encodings) {
      try {
        const text = new TextDecoder(enc).decode(bytes);
        if (looksLikeReadableText(text)) {
          const wb = readTry(text, 'string', true);
          if (wb.SheetNames.length > 0) return wb;
        }
      } catch {
        // try next decoding
      }
    }
  }

  throw new Error(
    'Could not read workbook data. Please make sure it is a standard .xlsx, .xls, or .csv file (not password-protected or Apple Numbers format).'
  );
}

export async function parseExcelWorkbook(file: File): Promise<SheetData[]> {
  const buffer = await file.arrayBuffer();
  const wb = readWorkbookRobust(buffer);

  const sheets: SheetData[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    if (aoa.length === 0) continue;
    if (aoaContainsBinaryGarbage(aoa)) {
      throw new Error(
        'Could not read workbook data. Please make sure it is a standard .xlsx, .xls, or .csv file (not password-protected or Apple Numbers format).'
      );
    }

    const headerIdx = detectBestHeaderRow(aoa);
    const sheet = buildSheetData(name, aoa, headerIdx);
    if (sheet) sheets.push(sheet);
  }

  if (sheets.length === 0) {
    throw new Error('The workbook contains no readable rows or sheets.');
  }

  return sheets;
}

export function extractPreviewRows(
  sheet: SheetData,
  layout: SheetLayoutMode,
  mapping: ColumnMapping
): ParsedPreviewRow[] {
  const rows: ParsedPreviewRow[] = [];
  const defaultToday = new Date().toISOString().slice(0, 10);

  const cellStr = (row: unknown[], col: number) =>
    col >= 0 && col < row.length && row[col] != null ? String(row[col]).trim() : '';

  const isSectionBannerRow = (row: unknown[], label: string): boolean => {
    if (!label || /\d{3,}/.test(label)) return false;
    const nonEmptyCount = row.filter(c => c != null && String(c).trim() !== '').length;
    return nonEmptyCount === 1 && parseFlexibleAmountInr(label) === null && parseFlexibleDate(label) === null;
  };

  const isSummaryOrHeaderRepeat = (label: string): boolean => {
    const clean = label.trim().toLowerCase();
    if (/^(total|grand total|sub[- ]?total|net worth|summary|notes?|disclaimer)\b/i.test(clean)) {
      return true;
    }
    const hdr = mapping.nameCol >= 0 ? (sheet.headers[mapping.nameCol] || '').trim().toLowerCase() : '';
    return Boolean(hdr && clean === hdr);
  };

  if (layout === 'pivot') {
    const dateCols = sheet.pivotDateColumns;
    let activeSection = '';
    sheet.rawRows.forEach((row, rIdx) => {
      const name = cellStr(row, mapping.nameCol) || cellStr(row, 0);
      if (!name || isSummaryOrHeaderRepeat(name)) return;
      if (isSectionBannerRow(row, name)) {
        activeSection = name;
        return;
      }

      const rawKind = cellStr(row, mapping.kindCol);
      const rawCat = cellStr(row, mapping.categoryCol);
      const rawRec = cellStr(row, mapping.recurringCol);
      const rawType = cellStr(row, mapping.typeCol);
      const note = cellStr(row, mapping.noteCol);

      const sectionSheetName = activeSection ? `${sheet.name} ${activeSection}` : sheet.name;
      const { kind, category } = inferKindAndCategory(sectionSheetName, name, rawKind, rawCat);
      const rec = inferRecurrence(rawRec || rawKind || activeSection);
      const txType = rawType ? inferTxType(rawType) : 'value_update';

      for (const dc of dateCols) {
        const rawAmt = row[dc.colIndex];
        if (rawAmt == null || String(rawAmt).trim() === '') continue;
        const parsedAmt = parseFlexibleAmountInr(rawAmt);
        if (parsedAmt === null) continue;

        rows.push({
          rowId: `${sheet.name}-${rIdx}-${dc.colIndex}`,
          selected: true,
          sheetName: sheet.name,
          sourceRow: sheet.headerRowIndex + rIdx + 2,
          kind,
          name,
          category,
          txType,
          isRecurring: kind === 'expense' ? rec.isRecurring : false,
          frequency: kind === 'expense' ? rec.frequency : null,
          date: dc.isoDate,
          rawDate: dc.header,
          amountInr: parsedAmt,
          rawAmount: String(rawAmt),
          stockName: '',
          shares: null,
          pricePerShareInr: null,
          note,
        });
      }
    });
    return rows;
  }

  // Standard row-per-entry layout
  let activeSection = '';
  sheet.rawRows.forEach((row, rIdx) => {
    const name = cellStr(row, mapping.nameCol) || (mapping.nameCol === -1 ? cellStr(row, 0) : '');
    const rawAmtCell = mapping.amountCol >= 0 ? row[mapping.amountCol] : '';
    const rawCurValCell = mapping.currentValueCol >= 0 ? row[mapping.currentValueCol] : '';
    const rawDateCell = mapping.dateCol >= 0 ? row[mapping.dateCol] : '';

    if (
      !name &&
      String(rawAmtCell ?? '').trim() === '' &&
      String(rawCurValCell ?? '').trim() === ''
    ) {
      return;
    }
    if (name && isSummaryOrHeaderRepeat(name)) return;
    if (name && isSectionBannerRow(row, name)) {
      activeSection = name;
      return;
    }

    const rawKind = cellStr(row, mapping.kindCol);
    const rawCat = cellStr(row, mapping.categoryCol);
    const rawType = cellStr(row, mapping.typeCol);
    const rawRec = cellStr(row, mapping.recurringCol);
    const stockName = cellStr(row, mapping.stockCol);
    const note = cellStr(row, mapping.noteCol);

    const parsedDate =
      parseFlexibleDate(rawDateCell) ?? (String(rawDateCell ?? '').trim() === '' ? defaultToday : '');
    const parsedAmt = parseFlexibleAmountInr(rawAmtCell) ?? 0;
    const parsedCurVal = parseFlexibleAmountInr(rawCurValCell) ?? 0;

    const rawShares = mapping.sharesCol >= 0 ? parseFloat(cellStr(row, mapping.sharesCol)) : NaN;
    const shares = isFinite(rawShares) && rawShares > 0 ? rawShares : null;
    const rawPrice = mapping.priceCol >= 0 ? parseFlexibleAmountInr(row[mapping.priceCol]) : null;
    const sharesDerivedAmt =
      shares !== null && rawPrice !== null ? Math.round(shares * rawPrice * 100) / 100 : 0;

    const sectionSheetName = activeSection ? `${sheet.name} ${activeSection}` : sheet.name;
    const { kind, category } = inferKindAndCategory(sectionSheetName, name, rawKind, rawCat);
    const rec = inferRecurrence(rawRec || rawType || rawKind || activeSection);
    const baseTxType = rawType
      ? inferTxType(rawType)
      : mapping.amountCol >= 0 &&
        /current|market|present|valuation|worth|balance|corpus/i.test(
          sheet.headers[mapping.amountCol] || ''
        )
      ? 'value_update'
      : 'add';

    const rawDateStr = rawDateCell instanceof Date ? parsedDate : String(rawDateCell ?? '');

    if (kind === 'asset' && mapping.currentValueCol >= 0 && parsedAmt > 0 && parsedCurVal > 0) {
      // Emit Invested ('add') + Current Valuation ('value_update') cleanly from dual-column holding sheets
      rows.push({
        rowId: `${sheet.name}-${rIdx}-add`,
        selected: Boolean(name && parsedDate),
        sheetName: sheet.name,
        sourceRow: sheet.headerRowIndex + rIdx + 2,
        kind: 'asset',
        name: name || 'Untitled',
        category,
        txType: 'add',
        isRecurring: false,
        frequency: null,
        date: parsedDate,
        rawDate: rawDateStr,
        amountInr: parsedAmt,
        rawAmount: String(rawAmtCell ?? ''),
        stockName,
        shares,
        pricePerShareInr: rawPrice,
        note,
      });
      const valDate = parsedDate > defaultToday ? parsedDate : defaultToday;
      rows.push({
        rowId: `${sheet.name}-${rIdx}-val`,
        selected: Boolean(name && parsedDate),
        sheetName: sheet.name,
        sourceRow: sheet.headerRowIndex + rIdx + 2,
        kind: 'asset',
        name: name || 'Untitled',
        category,
        txType: 'value_update',
        isRecurring: false,
        frequency: null,
        date: valDate,
        rawDate: rawDateStr,
        amountInr: parsedCurVal,
        rawAmount: String(rawCurValCell ?? ''),
        stockName: '',
        shares: null,
        pricePerShareInr: null,
        note: note ? `${note} (Current value)` : 'Current value',
      });
      return;
    }

    const effectiveAmt =
      parsedAmt > 0 ? parsedAmt : parsedCurVal > 0 ? parsedCurVal : sharesDerivedAmt;
    const effectiveRawAmt =
      parsedAmt > 0
        ? rawAmtCell
        : parsedCurVal > 0
        ? rawCurValCell
        : sharesDerivedAmt > 0
        ? `${shares} × ${rawPrice}`
        : '';
    const effectiveTxType =
      parsedAmt <= 0 && parsedCurVal > 0
        ? 'value_update'
        : parsedAmt <= 0 &&
          sharesDerivedAmt > 0 &&
          mapping.priceCol >= 0 &&
          /ltp|current|market/i.test(sheet.headers[mapping.priceCol] || '')
        ? 'value_update'
        : baseTxType;

    rows.push({
      rowId: `${sheet.name}-${rIdx}`,
      selected: Boolean(name && parsedDate && effectiveAmt > 0),
      sheetName: sheet.name,
      sourceRow: sheet.headerRowIndex + rIdx + 2,
      kind,
      name: name || 'Untitled',
      category,
      txType: effectiveTxType,
      isRecurring: kind === 'expense' ? rec.isRecurring : false,
      frequency: kind === 'expense' ? rec.frequency : null,
      date: parsedDate,
      rawDate: rawDateStr,
      amountInr: effectiveAmt,
      rawAmount: String(effectiveRawAmt ?? ''),
      stockName,
      shares,
      pricePerShareInr: rawPrice,
      note,
    });
  });

  return rows;
}

export function downloadSampleExcelTemplate() {
  const wb = XLSX.utils.book_new();

  const mixedSheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Kind', 'Category', 'Type', 'Date', 'Amount', 'Recurring', 'Note'],
    ['CoinDCX Bitcoin', 'Asset', 'Crypto', 'add', 'spet 25', 25000, '', 'Initial crypto buy'],
    ['CoinDCX Bitcoin', 'Asset', 'Crypto', 'value_update', 'june 26', 34000, '', 'Current valuation'],
    ['Parag Parikh Flexi Cap', 'Asset', 'Mutual Funds', 'add', 'dec 25', 50000, '', 'Lump sum'],
    ['House Rent', 'Expense', 'Housing', 'expense', 'spet 25', 18000, 'monthly', 'Monthly flat rent'],
    ['Health Insurance', 'Expense', 'Insurance', 'expense', 'march 26', 14500, 'yearly', 'Annual renewal'],
    ['New Laptop', 'Expense', 'Shopping', 'expense', 'june 26', 65000, 'one-time', 'One-time purchase'],
  ]);
  XLSX.utils.book_append_sheet(wb, mixedSheet, 'Mixed Assets & Expenses');

  const pivotSheet = XLSX.utils.aoa_to_sheet([
    ['Name', 'Kind', 'Category', 'Sept 25', 'Dec 25', 'March 26', 'June 26'],
    ['Bitcoin Wallet', 'Asset', 'Crypto', 20000, 26000, 24000, 32000],
    ['Nifty 50 Index', 'Asset', 'Mutual Funds', 40000, 45000, 50000, 56000],
    ['Utilities & WiFi', 'Expense', 'Bills & Utilities', 2500, 2700, 2600, 2800],
  ]);
  XLSX.utils.book_append_sheet(wb, pivotSheet, 'Monthly Matrix');

  XLSX.writeFile(wb, 'wealth-tracker-sample.xlsx');
}
