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

export interface SheetData {
  name: string;
  headers: string[];
  rawRows: unknown[][];
  detectedLayout: SheetLayoutMode;
  pivotDateColumns: { colIndex: number; header: string; isoDate: string }[];
  mapping: ColumnMapping;
}

export interface ColumnMapping {
  nameCol: number;
  kindCol: number;
  categoryCol: number;
  typeCol: number;
  dateCol: number;
  amountCol: number;
  recurringCol: number;
  stockCol: number;
  sharesCol: number;
  priceCol: number;
  noteCol: number;
}

const MONTH_ALIASES: Record<string, number> = {
  jan: 1, january: 1, jaun: 1,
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
    // Excel serial date (roughly 1954 to 2119)
    if (raw > 20000 && raw < 80000) {
      const utc = new Date(Date.UTC(1899, 11, 30 + Math.floor(raw)));
      return formatYMD(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
    }
    return null;
  }

  const str = String(raw).trim();
  if (!str) return null;

  // ISO YYYY-MM-DD or YYYY/MM/DD
  let m = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:T.*)?$/);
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
      // Default to DD/MM unless second part > 12
      if (b <= 12) return formatYMD(y, b, a);
      if (a <= 12) return formatYMD(y, a, b);
    }
  }

  // Tokenized fuzzy text parsing: handles "june 26", "spet 25", "dec '25", "15 march 26", "25-sep-2026"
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
        // Handle concatenated token like "june26" or "spet25"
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
        // E.g. [15, 25] -> day 15, year 2025; or [2025, 15] -> year 2025, day 15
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
    .replace(/[₹,\s]/g, '')
    .replace(/^rs\.?/i, '')
    .trim();
  if (!str) return null;

  // Handle shorthand suffixes like 1.5L, 20k, 1Cr
  const multMatch = str.match(/^\(?-?(\d+(?:\.\d+)?)(k|l|lakh|lakhs|cr|crore|crores)\)?$/i);
  if (multMatch) {
    const base = parseFloat(multMatch[1]);
    const unit = multMatch[2].toLowerCase();
    const factor = unit === 'k' ? 1000 : unit.startsWith('cr') ? 10_000_000 : 100_000;
    const val = base * factor;
    return val > 0 ? val : null;
  }

  const parenMatch = str.match(/^\(([\d.]+)\)$/);
  const num = parenMatch ? parseFloat(parenMatch[1]) : parseFloat(str.replace(/[^\d.-]/g, ''));
  if (!isFinite(num) || num === 0) return null;
  return Math.abs(num);
}

const ASSET_CATEGORY_KEYWORDS: [RegExp, string][] = [
  [/\bcrypto|bitcoin|btc|eth|ethereum|solana|usdt|coin|web3\b/i, 'Crypto'],
  [/\bstock|equity|share|demat|zerodha|groww|angel|nse|bse\b/i, 'Stocks'],
  [/\bmutual|mf|sip|elss|flexi|nifty|index fund|amc\b/i, 'Mutual Funds'],
  [/\bfd|fixed deposit|term deposit|rd\b/i, 'Fixed Deposits'],
  [/\bgold|sgb|silver|bullion\b/i, 'Gold'],
  [/\bppf|epf|pf|nps|vpf\b/i, 'PPF/EPF'],
];

const EXPENSE_CATEGORY_KEYWORDS: [RegExp, string][] = [
  [/\brent|house|housing|mortgage|maintenance|flat\b/i, 'Housing'],
  [/\bbill|electric|power|wifi|internet|broadband|mobile|recharge|water|gas|utility|utilities|subscri/i, 'Bills & Utilities'],
  [/\bfood|grocer|dining|restaurant|swiggy|zomato|cafe\b/i, 'Food & Dining'],
  [/\bfuel|petrol|diesel|uber|ola|metro|flight|travel|transport|commute\b/i, 'Transport'],
  [/\bhealth|medical|doctor|hospital|pharma|gym|fitness\b/i, 'Health'],
  [/\binsurance|lic|term plan|health cover|policy\b/i, 'Insurance'],
  [/\bemi|loan|credit card|interest\b/i, 'EMI & Loans'],
  [/\bshop|amazon|flipkart|clothes|gadget|electronics\b/i, 'Shopping'],
  [/\bmovie|netflix|spotify|entertainment|trip|vacation\b/i, 'Entertainment'],
];

function inferKindAndCategory(
  sheetName: string,
  name: string,
  rawKind: string,
  rawCategory: string
): { kind: RowKind; category: string } {
  const combinedKind = `${rawKind} ${sheetName}`.toLowerCase();
  const textForCat = `${rawCategory} ${name} ${rawKind}`.trim();

  // Explicit kind detection
  let kind: RowKind | null = null;
  if (/\b(expense|expenses|spend|outflow|bill|bills|emi|cost|debit)\b/i.test(rawKind)) {
    kind = 'expense';
  } else if (/\b(asset|assets|investment|investments|holding|portfolio|wealth|saving|savings)\b/i.test(rawKind)) {
    kind = 'asset';
  }

  // Exact match against standard Asset categories
  const cleanRawCat = rawCategory.trim();
  const matchedAssetPreset = CATEGORIES.find(
    c => c.toLowerCase() === cleanRawCat.toLowerCase()
  );
  if (matchedAssetPreset) {
    return { kind: kind ?? 'asset', category: matchedAssetPreset };
  }

  // Exact match against standard Expense categories
  const matchedExpPreset = EXPENSE_CATEGORIES.find(
    c => c.toLowerCase() === cleanRawCat.toLowerCase()
  );
  if (matchedExpPreset) {
    return { kind: kind ?? 'expense', category: matchedExpPreset };
  }

  // Keyword detection across Asset categories
  for (const [rx, cat] of ASSET_CATEGORY_KEYWORDS) {
    if (rx.test(textForCat)) {
      return { kind: kind ?? 'asset', category: cat };
    }
  }

  // Keyword detection across Expense categories
  for (const [rx, cat] of EXPENSE_CATEGORY_KEYWORDS) {
    if (rx.test(textForCat)) {
      return { kind: kind ?? 'expense', category: cat };
    }
  }

  // Fallback to sheet name
  if (/\b(expense|expenses|spend|bill|budget|outflow)\b/i.test(combinedKind)) {
    return { kind: 'expense', category: cleanRawCat || 'Other' };
  }
  if (/\b(asset|assets|investment|investments|portfolio|wealth)\b/i.test(combinedKind)) {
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

function autoMapColumns(headers: string[]): ColumnMapping {
  const find = (patterns: RegExp[]) => {
    for (const rx of patterns) {
      const idx = headers.findIndex(h => rx.test(h.trim()));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  return {
    nameCol: find([/^(name|title|item|investment|asset|particulars|description)$/i, /name|title|item|particulars|desc/i]),
    kindCol: find([/^(kind|bucket|asset\/expense|asset or expense|class)$/i, /asset.*expense|kind/i]),
    categoryCol: find([/^(category|asset class|sub.?category|group)$/i, /category|asset.?class/i]),
    typeCol: find([/^(type|tx.?type|action|transaction)$/i, /^type$/i]),
    dateCol: find([/^(date|month|period|as of|dated)$/i, /date|month/i]),
    amountCol: find([/^(amount|value|inr|rs|cost|price|total|current value)$/i, /amount|value|inr|cost/i]),
    recurringCol: find([/^(recurring|frequency|repeat|interval|schedule)$/i, /recurr|freq|repeat/i]),
    stockCol: find([/^(stock|symbol|ticker|stock name)$/i]),
    sharesCol: find([/^(shares|qty|quantity|units)$/i]),
    priceCol: find([/^(price per share|unit price|pps)$/i]),
    noteCol: find([/^(note|notes|remarks|comment)$/i]),
  };
}

export async function parseExcelWorkbook(file: File): Promise<SheetData[]> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });

  const sheets: SheetData[] = [];
  for (const name of wb.SheetNames) {
    const ws = wb.Sheets[name];
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    if (aoa.length < 2) continue;

    // Pick first row with >= 2 non-empty cells as header row
    let headerIdx = 0;
    for (let i = 0; i < Math.min(5, aoa.length); i++) {
      const nonEmpty = (aoa[i] || []).filter(c => String(c ?? '').trim() !== '').length;
      if (nonEmpty >= 2) {
        headerIdx = i;
        break;
      }
    }

    const headerRow = (aoa[headerIdx] || []).map((c, idx) => {
      if (c instanceof Date) return formatYMD(c.getFullYear(), c.getMonth() + 1, c.getDate()) ?? '';
      const s = String(c ?? '').trim();
      return s || `Column ${idx + 1}`;
    });

    const dataRows = aoa.slice(headerIdx + 1).filter(row =>
      (row || []).some(cell => String(cell ?? '').trim() !== '')
    );
    if (dataRows.length === 0) continue;

    const pivotDateColumns: { colIndex: number; header: string; isoDate: string }[] = [];
    headerRow.forEach((hdr, idx) => {
      const iso = parseFlexibleDate(hdr);
      if (iso) pivotDateColumns.push({ colIndex: idx, header: hdr, isoDate: iso });
    });

    const mapping = autoMapColumns(headerRow);
    // Fallback if name column wasn't found cleanly: pick first non-date column
    if (mapping.nameCol === -1) {
      mapping.nameCol = headerRow.findIndex((_, i) => !pivotDateColumns.some(d => d.colIndex === i));
    }

    const detectedLayout: SheetLayoutMode = pivotDateColumns.length >= 2 ? 'pivot' : 'rows';

    sheets.push({
      name,
      headers: headerRow,
      rawRows: dataRows,
      detectedLayout,
      pivotDateColumns,
      mapping,
    });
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

  if (layout === 'pivot') {
    const dateCols = sheet.pivotDateColumns;
    sheet.rawRows.forEach((row, rIdx) => {
      const name = cellStr(row, mapping.nameCol);
      if (!name) return;

      const rawKind = cellStr(row, mapping.kindCol);
      const rawCat = cellStr(row, mapping.categoryCol);
      const rawRec = cellStr(row, mapping.recurringCol);
      const rawType = cellStr(row, mapping.typeCol);
      const note = cellStr(row, mapping.noteCol);

      const { kind, category } = inferKindAndCategory(sheet.name, name, rawKind, rawCat);
      const rec = inferRecurrence(rawRec || rawKind);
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
          sourceRow: rIdx + 2,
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
  sheet.rawRows.forEach((row, rIdx) => {
    const name = cellStr(row, mapping.nameCol);
    const rawAmtCell = mapping.amountCol >= 0 ? row[mapping.amountCol] : '';
    const rawDateCell = mapping.dateCol >= 0 ? row[mapping.dateCol] : '';

    if (!name && String(rawAmtCell ?? '').trim() === '') return;

    const rawKind = cellStr(row, mapping.kindCol);
    const rawCat = cellStr(row, mapping.categoryCol);
    const rawType = cellStr(row, mapping.typeCol);
    const rawRec = cellStr(row, mapping.recurringCol);
    const stockName = cellStr(row, mapping.stockCol);
    const note = cellStr(row, mapping.noteCol);

    const parsedDate = parseFlexibleDate(rawDateCell) ?? (String(rawDateCell ?? '').trim() === '' ? defaultToday : '');
    const parsedAmt = parseFlexibleAmountInr(rawAmtCell) ?? 0;

    const rawShares = mapping.sharesCol >= 0 ? parseFloat(cellStr(row, mapping.sharesCol)) : NaN;
    const shares = isFinite(rawShares) && rawShares > 0 ? rawShares : null;
    const rawPrice = mapping.priceCol >= 0 ? parseFlexibleAmountInr(row[mapping.priceCol]) : null;

    const { kind, category } = inferKindAndCategory(sheet.name, name, rawKind, rawCat);
    const rec = inferRecurrence(rawRec || rawType || rawKind);
    const txType = inferTxType(rawType);

    rows.push({
      rowId: `${sheet.name}-${rIdx}`,
      selected: Boolean(name && parsedDate && parsedAmt > 0),
      sheetName: sheet.name,
      sourceRow: rIdx + 2,
      kind,
      name: name || 'Untitled',
      category,
      txType,
      isRecurring: kind === 'expense' ? rec.isRecurring : false,
      frequency: kind === 'expense' ? rec.frequency : null,
      date: parsedDate,
      rawDate: rawDateCell instanceof Date ? parsedDate : String(rawDateCell ?? ''),
      amountInr: parsedAmt,
      rawAmount: String(rawAmtCell ?? ''),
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
