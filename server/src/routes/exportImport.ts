import { Router } from 'express';
import { z } from 'zod';
import { getReadySql, toIsoString } from '../neon.js';
import {
  getAllExpensesForUser,
  normalizeInvestmentRow,
  normalizeTxRow,
} from '../helpers.js';
import {
  DATE_REGEX,
  EXPENSE_FREQUENCIES,
  TX_TYPES,
  optionalPositivePaiseSchema,
  positivePaiseSchema,
} from '../validators.js';

const router = Router();

/**
 * Escapes CSV cell values and neutralizes leading spreadsheet formula characters (=, +, -, @, \t, \r).
 */
export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

// GET /api/export/json
router.get('/json', async (req, res, next) => {
  try {
    const userId = req.userId;
    const sql = await getReadySql();

    const [invRows, txRows, setRows, hpRows, expenses] = await Promise.all([
      sql`SELECT id, user_id, name, category, created_at FROM investments WHERE user_id = ${userId} ORDER BY id ASC`,
      sql`
        SELECT id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
               amount, note, stock_name, shares, price_per_share, created_at
        FROM transactions
        WHERE user_id = ${userId}
        ORDER BY id ASC
      `,
      sql`SELECT user_id, key, value FROM settings WHERE user_id = ${userId}`,
      sql`SELECT user_id, investment_id, stock_name, price_per_share, updated_at FROM holdings_prices WHERE user_id = ${userId}`,
      getAllExpensesForUser(userId),
    ]);

    const investments = invRows.map(r => normalizeInvestmentRow(r));
    const transactions = txRows.map(r => normalizeTxRow(r));
    const settings = setRows.map(r => ({
      user_id: String(r.user_id),
      key: String(r.key),
      value: String(r.value),
    }));
    const holdingsPrices = hpRows.map(r => ({
      user_id: String(r.user_id),
      investment_id: Number(r.investment_id),
      stock_name: String(r.stock_name),
      price_per_share: Number(r.price_per_share),
      updated_at: toIsoString(r.updated_at),
    }));

    res.setHeader('Content-Type', 'application/json');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="investment-tracker-backup-${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.json({
      version: 1,
      exportedAt: new Date().toISOString(),
      investments,
      transactions,
      settings,
      holdingsPrices,
      expenses,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/export/csv
router.get('/csv', async (req, res, next) => {
  try {
    const userId = req.userId;
    const sql = await getReadySql();

    const transactions = await sql`
      SELECT t.id, t.type, to_char(t.date, 'YYYY-MM-DD') AS date, t.amount, t.note,
             t.stock_name, t.shares, t.price_per_share, t.created_at,
             i.name AS investment_name, i.category AS category
      FROM transactions t
      JOIN investments i ON i.id = t.investment_id
      WHERE t.user_id = ${userId}
      ORDER BY t.date DESC, t.id DESC
    `;

    const headers = [
      'id',
      'investment_name',
      'category',
      'type',
      'date',
      'amount_paise',
      'amount_inr',
      'note',
      'stock_name',
      'shares',
      'price_per_share',
      'created_at',
    ];
    const rows = transactions.map((t: Record<string, unknown>) => [
      Number(t.id),
      String(t.investment_name || ''),
      String(t.category || ''),
      t.type,
      t.date,
      Number(t.amount),
      (Number(t.amount) / 100).toFixed(2),
      t.note ?? '',
      t.stock_name ?? '',
      t.shares ?? '',
      t.price_per_share != null ? (Number(t.price_per_share) / 100).toFixed(2) : '',
      toIsoString(t.created_at),
    ]);

    const csv = [headers, ...rows]
      .map(row => row.map(cell => escapeCsvCell(cell)).join(','))
      .join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="investment-tracker-${new Date().toISOString().slice(0, 10)}.csv"`
    );
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

// Schema for JSON import (strict validation prior to wiping existing data)
const ImportSchema = z.object({
  version: z.number(),
  investments: z.array(
    z.object({
      id: z.number().optional(),
      name: z.string().trim().min(1).max(200),
      category: z.string().trim().min(1).max(60),
      created_at: z.string().optional(),
    })
  ),
  transactions: z.array(
    z.object({
      id: z.number().optional(),
      investment_id: z.number(),
      type: z.enum(TX_TYPES),
      date: z.string().regex(DATE_REGEX),
      amount: positivePaiseSchema,
      note: z.string().max(500).nullable().optional(),
      stock_name: z.string().max(100).nullable().optional(),
      shares: z.number().finite().positive().nullable().optional(),
      price_per_share: optionalPositivePaiseSchema,
      created_at: z.string().optional(),
    })
  ),
  settings: z
    .array(z.object({ key: z.string().min(1).max(100), value: z.string().max(10000) }))
    .optional(),
  holdingsPrices: z
    .array(
      z.object({
        investment_id: z.number(),
        stock_name: z.string().min(1).max(100),
        price_per_share: positivePaiseSchema,
        updated_at: z.string().optional(),
      })
    )
    .optional(),
  expenses: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        category: z.string().trim().min(1).max(60),
        amount: positivePaiseSchema,
        date: z.string().regex(DATE_REGEX),
        is_recurring: z.boolean().optional(),
        frequency: z.enum(EXPENSE_FREQUENCIES).nullable().optional(),
        end_date: z.string().regex(DATE_REGEX).nullable().optional(),
        note: z.string().max(500).nullable().optional(),
        created_at: z.string().optional(),
      })
    )
    .optional(),
});

// POST /api/import/json
router.post('/json', async (req, res, next) => {
  try {
    const userId = req.userId;
    const parsed = ImportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid backup file format', details: parsed.error.flatten() });
      return;
    }

    const data = parsed.data;
    const backupInvIds = new Set(
      data.investments.map(i => i.id).filter((id): id is number => typeof id === 'number')
    );

    if (backupInvIds.size > 0) {
      const invalidTx = data.transactions.find(t => !backupInvIds.has(t.investment_id));
      if (invalidTx) {
        res.status(400).json({
          error: `Backup contains transaction referencing missing investment_id ${invalidTx.investment_id}`,
        });
        return;
      }
    }

    const sql = await getReadySql();

    // Clear existing data for this profile after full validation succeeded
    await sql.transaction(txn => [
      txn`DELETE FROM holdings_prices WHERE user_id = ${userId}`,
      txn`DELETE FROM transactions WHERE user_id = ${userId}`,
      txn`DELETE FROM investments WHERE user_id = ${userId}`,
      txn`DELETE FROM expenses WHERE user_id = ${userId}`,
      txn`DELETE FROM settings WHERE user_id = ${userId}`,
    ]);

    const investmentIdMap = new Map<number, number>();
    for (const inv of data.investments) {
      const inserted = inv.created_at
        ? await sql`
            INSERT INTO investments (user_id, name, category, created_at)
            VALUES (${userId}, ${inv.name}, ${inv.category}, ${inv.created_at}::timestamptz)
            RETURNING id
          `
        : await sql`
            INSERT INTO investments (user_id, name, category)
            VALUES (${userId}, ${inv.name}, ${inv.category})
            RETURNING id
          `;
      const newId = Number(inserted[0].id);
      if (typeof inv.id === 'number') {
        investmentIdMap.set(inv.id, newId);
      }
    }

    const txQueries = data.transactions.map(t => {
      const mappedInvId = investmentIdMap.get(t.investment_id) ?? t.investment_id;
      return t.created_at
        ? sql`
            INSERT INTO transactions (
              user_id, investment_id, type, date, amount, note, stock_name, shares, price_per_share, created_at
            )
            VALUES (
              ${userId}, ${mappedInvId}, ${t.type}, ${t.date}::date, ${t.amount},
              ${t.note ?? null}, ${t.stock_name ?? null}, ${t.shares ?? null},
              ${t.price_per_share ?? null}, ${t.created_at}::timestamptz
            )
          `
        : sql`
            INSERT INTO transactions (
              user_id, investment_id, type, date, amount, note, stock_name, shares, price_per_share
            )
            VALUES (
              ${userId}, ${mappedInvId}, ${t.type}, ${t.date}::date, ${t.amount},
              ${t.note ?? null}, ${t.stock_name ?? null}, ${t.shares ?? null},
              ${t.price_per_share ?? null}
            )
          `;
    });

    const settingQueries = (data.settings || []).map(s => sql`
      INSERT INTO settings (user_id, key, value)
      VALUES (${userId}, ${s.key}, ${s.value})
      ON CONFLICT (user_id, key)
      DO UPDATE SET value = EXCLUDED.value
    `);

    const hpQueries = (data.holdingsPrices || []).map(h => {
      const mappedInvId = investmentIdMap.get(h.investment_id) ?? h.investment_id;
      return h.updated_at
        ? sql`
            INSERT INTO holdings_prices (user_id, investment_id, stock_name, price_per_share, updated_at)
            VALUES (${userId}, ${mappedInvId}, ${h.stock_name}, ${h.price_per_share}, ${h.updated_at}::timestamptz)
            ON CONFLICT (user_id, investment_id, stock_name)
            DO UPDATE SET price_per_share = EXCLUDED.price_per_share, updated_at = EXCLUDED.updated_at
          `
        : sql`
            INSERT INTO holdings_prices (user_id, investment_id, stock_name, price_per_share)
            VALUES (${userId}, ${mappedInvId}, ${h.stock_name}, ${h.price_per_share})
            ON CONFLICT (user_id, investment_id, stock_name)
            DO UPDATE SET price_per_share = EXCLUDED.price_per_share
          `;
    });

    const expQueries = (data.expenses || []).map(e => {
      const isRec = Boolean(e.is_recurring);
      const freq = isRec ? e.frequency ?? 'monthly' : null;
      const endDt = isRec ? e.end_date ?? null : null;
      return sql`
        INSERT INTO expenses (
          user_id, title, category, amount, date, is_recurring, frequency, end_date, note
        )
        VALUES (
          ${userId}, ${e.title}, ${e.category}, ${e.amount}, ${e.date}::date,
          ${isRec}, ${freq}, ${endDt}::date, ${e.note ?? null}
        )
      `;
    });

    const batch = [...txQueries, ...settingQueries, ...hpQueries, ...expQueries];
    for (let i = 0; i < batch.length; i += 100) {
      await sql.transaction(batch.slice(i, i + 100));
    }

    res.json({
      success: true,
      invested: data.investments.length,
      transactions: data.transactions.length,
      expenses: data.expenses?.length ?? 0,
    });
  } catch (err) {
    next(err);
  }
});

// Schema for smart Excel import (merges assets + expenses without wiping existing records)
const ExcelImportSchema = z.object({
  assets: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        category: z.string().trim().min(1).max(60),
        type: z.enum(TX_TYPES),
        date: z.string().regex(DATE_REGEX),
        amount: positivePaiseSchema,
        note: z.string().max(500).nullable().optional(),
        stock_name: z.string().max(100).nullable().optional(),
        shares: z.number().finite().positive().nullable().optional(),
        price_per_share: optionalPositivePaiseSchema,
      })
    )
    .default([]),
  expenses: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        category: z.string().trim().min(1).max(60).default('Other'),
        amount: positivePaiseSchema,
        date: z.string().regex(DATE_REGEX),
        is_recurring: z.boolean().default(false),
        frequency: z.enum(EXPENSE_FREQUENCIES).nullable().optional(),
        end_date: z.string().regex(DATE_REGEX).nullable().optional(),
        note: z.string().max(500).nullable().optional(),
      })
    )
    .default([]),
});

// POST /api/import/excel
router.post('/excel', async (req, res, next) => {
  try {
    const userId = req.userId;
    const parsed = ExcelImportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Excel import data', details: parsed.error.flatten() });
      return;
    }

    const { assets, expenses } = parsed.data;
    if (assets.length === 0 && expenses.length === 0) {
      res.status(400).json({ error: 'No valid asset or expense rows to import.' });
      return;
    }

    const sql = await getReadySql();

    const existingInvRows = await sql`
      SELECT id, name
      FROM investments
      WHERE user_id = ${userId}
    `;

    const invByKey = new Map<string, number>();
    for (const row of existingInvRows) {
      invByKey.set(String(row.name).trim().toLowerCase(), Number(row.id));
    }

    let investmentsCreated = 0;
    const txQueries = [];

    for (const item of assets) {
      const lookupKey = item.name.toLowerCase();
      let investmentId = invByKey.get(lookupKey);

      if (!investmentId) {
        const inserted = await sql`
          INSERT INTO investments (user_id, name, category)
          VALUES (${userId}, ${item.name}, ${item.category})
          RETURNING id
        `;
        investmentId = Number(inserted[0].id);
        invByKey.set(lookupKey, investmentId);
        investmentsCreated += 1;
      }

      txQueries.push(sql`
        INSERT INTO transactions (
          user_id, investment_id, type, date, amount, note, stock_name, shares, price_per_share
        )
        VALUES (
          ${userId}, ${investmentId}, ${item.type}, ${item.date}::date, ${item.amount},
          ${item.note ?? null}, ${item.stock_name ?? null}, ${item.shares ?? null},
          ${item.price_per_share ?? null}
        )
      `);
    }

    const expQueries = expenses.map(e => {
      const isRec = Boolean(e.is_recurring);
      const freq = isRec ? e.frequency ?? 'monthly' : null;
      const endDt = isRec ? e.end_date ?? null : null;
      return sql`
        INSERT INTO expenses (
          user_id, title, category, amount, date, is_recurring, frequency, end_date, note
        )
        VALUES (
          ${userId}, ${e.title}, ${e.category}, ${e.amount}, ${e.date}::date,
          ${isRec}, ${freq}, ${endDt}::date, ${e.note ?? null}
        )
      `;
    });

    const batch = [...txQueries, ...expQueries];
    for (let i = 0; i < batch.length; i += 100) {
      await sql.transaction(batch.slice(i, i + 100));
    }

    res.status(201).json({
      success: true,
      investmentsCreated,
      transactionsAdded: txQueries.length,
      expensesAdded: expQueries.length,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
