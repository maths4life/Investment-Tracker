import { getReadySql, toDateString, toIsoString } from './neon.js';
import {
  computeMetrics,
  computeStockHoldings,
  daysSinceLastValueUpdate,
  type TxRow,
  type ExpenseRow,
  type ExpenseFrequency,
} from './calculations.js';

export interface InvestmentRow {
  id: number;
  user_id: string;
  name: string;
  category: string;
  created_at: string;
}

export interface NormalizedTxRow extends TxRow {
  user_id: string;
  investment_id: number;
  created_at: string;
}

export interface NormalizedExpenseRow extends ExpenseRow {
  user_id: string;
  created_at: string;
}

export function normalizeInvestmentRow(row: Record<string, any>): InvestmentRow {
  return {
    id: Number(row.id),
    user_id: String(row.user_id),
    name: String(row.name),
    category: String(row.category),
    created_at: toIsoString(row.created_at),
  };
}

export function normalizeTxRow(row: Record<string, any>): NormalizedTxRow {
  return {
    id: Number(row.id),
    user_id: String(row.user_id),
    investment_id: Number(row.investment_id),
    type: row.type as 'add' | 'withdraw' | 'value_update',
    date: toDateString(row.date),
    amount: Number(row.amount),
    note: row.note != null ? String(row.note) : null,
    stock_name: row.stock_name != null ? String(row.stock_name) : null,
    shares: row.shares != null ? Number(row.shares) : null,
    price_per_share: row.price_per_share != null ? Number(row.price_per_share) : null,
    created_at: toIsoString(row.created_at),
  };
}

export function normalizeExpenseRow(row: Record<string, any>): NormalizedExpenseRow {
  return {
    id: Number(row.id),
    user_id: String(row.user_id),
    title: String(row.title),
    category: String(row.category || 'Other'),
    amount: Number(row.amount),
    date: toDateString(row.date),
    is_recurring: Boolean(row.is_recurring),
    frequency: (row.frequency as ExpenseFrequency | null) ?? null,
    end_date: row.end_date != null ? toDateString(row.end_date) : null,
    note: row.note != null ? String(row.note) : null,
    created_at: toIsoString(row.created_at),
  };
}

export async function getAllExpensesForUser(
  userId: string = 'default-profile'
): Promise<NormalizedExpenseRow[]> {
  const sql = await getReadySql();
  const rows = await sql`
    SELECT id, user_id, title, category, amount,
           to_char(date, 'YYYY-MM-DD') AS date,
           is_recurring, frequency,
           CASE WHEN end_date IS NOT NULL THEN to_char(end_date, 'YYYY-MM-DD') ELSE NULL END AS end_date,
           note, created_at
    FROM expenses
    WHERE user_id = ${userId}
    ORDER BY date DESC, id DESC
  `;
  return rows.map(r => normalizeExpenseRow(r));
}

export async function getInvestmentWithMetrics(
  id: number,
  userId: string = 'default-profile',
  today: Date = new Date()
) {
  const sql = await getReadySql();
  const invRows = await sql`
    SELECT id, user_id, name, category, created_at
    FROM investments
    WHERE id = ${id} AND user_id = ${userId}
    LIMIT 1
  `;

  if (invRows.length === 0) return null;
  const inv = normalizeInvestmentRow(invRows[0]);

  const txs = await getAllTxsForInvestment(id, userId);
  const metrics = computeMetrics(txs, today);

  let holdings = null;
  if (inv.category === 'Stocks') {
    const priceRows = await sql`
      SELECT stock_name, price_per_share
      FROM holdings_prices
      WHERE investment_id = ${id} AND user_id = ${userId}
    `;

    const priceMap: Record<string, number> = {};
    for (const p of priceRows) {
      priceMap[String(p.stock_name)] = Number(p.price_per_share);
    }
    holdings = computeStockHoldings(txs, priceMap);
  }

  return {
    ...buildInvestmentSummary(inv, txs, today, metrics),
    holdings,
  };
}

export function buildInvestmentSummary(
  inv: InvestmentRow,
  txs: TxRow[],
  today: Date = new Date(),
  precomputedMetrics?: ReturnType<typeof computeMetrics>
) {
  const metrics = precomputedMetrics ?? computeMetrics(txs, today);
  const lastUpdated =
    txs
      .filter(t => t.type === 'value_update')
      .sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? null;
  const daysSince = daysSinceLastValueUpdate(txs, today);

  return {
    ...inv,
    ...metrics,
    lastUpdated,
    updateDue: metrics.currentValue > 0 && (daysSince === null || daysSince > 30),
    daysSinceUpdate: daysSince !== null ? Math.floor(daysSince) : null,
  };
}

export function resolveRangeFromDate(
  range: string,
  earliestDate: string,
  today: Date = new Date()
): string {
  let fromDate: string;
  if (range === '1M') {
    const d = new Date(today);
    d.setMonth(d.getMonth() - 1);
    fromDate = d.toISOString().slice(0, 10);
  } else if (range === '6M') {
    const d = new Date(today);
    d.setMonth(d.getMonth() - 6);
    fromDate = d.toISOString().slice(0, 10);
  } else if (range === '1Y') {
    const d = new Date(today);
    d.setFullYear(d.getFullYear() - 1);
    fromDate = d.toISOString().slice(0, 10);
  } else {
    fromDate = earliestDate;
  }
  return fromDate < earliestDate ? earliestDate : fromDate;
}

export async function getAllTxsForInvestment(
  id: number,
  userId: string = 'default-profile'
): Promise<NormalizedTxRow[]> {
  const sql = await getReadySql();
  const rows = await sql`
    SELECT id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
           amount, note, stock_name, shares, price_per_share, created_at
    FROM transactions
    WHERE investment_id = ${id} AND user_id = ${userId}
    ORDER BY date ASC, id ASC
  `;

  return rows.map(r => normalizeTxRow(r));
}

export async function getAllTxsForUser(
  userId: string = 'default-profile'
): Promise<Map<number, NormalizedTxRow[]>> {
  const sql = await getReadySql();
  const rows = await sql`
    SELECT id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
           amount, note, stock_name, shares, price_per_share, created_at
    FROM transactions
    WHERE user_id = ${userId}
    ORDER BY date ASC, id ASC
  `;

  const grouped = new Map<number, NormalizedTxRow[]>();
  for (const r of rows) {
    const tx = normalizeTxRow(r);
    const list = grouped.get(tx.investment_id);
    if (list) {
      list.push(tx);
    } else {
      grouped.set(tx.investment_id, [tx]);
    }
  }
  return grouped;
}
