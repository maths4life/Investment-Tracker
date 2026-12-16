import { Router } from 'express';
import { z } from 'zod';
import { getReadySql } from '../neon.js';
import { computeMetrics } from '../calculations.js';
import { getAllTxsForInvestment, normalizeTxRow } from '../helpers.js';

const router = Router({ mergeParams: true });

const TX_TYPES = ['add', 'withdraw', 'value_update'] as const;

const CreateTxSchema = z.object({
  type: z.enum(TX_TYPES),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amount: z.number().positive('Amount must be positive'),
  note: z.string().max(500).optional().nullable(),
  stock_name: z.string().max(100).optional().nullable(),
  shares: z.number().positive().optional().nullable(),
  price_per_share: z.number().positive().optional().nullable(),
});

async function validateBusinessRules(
  type: string,
  date: string,
  amount: number,
  investmentId: number,
  userId: string,
  excludeTxId?: number
): Promise<string | null> {
  const today = new Date();
  today.setHours(23, 59, 59, 999);
  const txDate = new Date(date + 'T00:00:00');
  if (txDate > today) return 'Transaction date cannot be in the future.';
  if (amount <= 0) return 'Amount must be positive.';

  if (type === 'withdraw') {
    let txs = await getAllTxsForInvestment(investmentId, userId);
    if (excludeTxId) txs = txs.filter(t => t.id !== excludeTxId);
    const txsUpToDate = txs.filter(t => t.date <= date);
    const metrics = computeMetrics(txsUpToDate, new Date(date + 'T23:59:59'));
    if (amount > metrics.currentValue) {
      const inr = (metrics.currentValue / 100).toFixed(2);
      return `Withdrawal (₹${(amount / 100).toFixed(2)}) exceeds current value as of that date (₹${inr}).`;
    }
  }
  return null;
}

// GET /api/investments/:id/transactions
router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const investmentId = parseInt((req.params as { id?: string }).id ?? '', 10);
    if (isNaN(investmentId)) {
      res.status(400).json({ error: 'Invalid investment id' });
      return;
    }

    const sql = await getReadySql();
    const invRows = await sql`
      SELECT id FROM investments
      WHERE id = ${investmentId} AND user_id = ${userId}
      LIMIT 1
    `;
    if (invRows.length === 0) {
      res.status(404).json({ error: 'Investment not found' });
      return;
    }

    const { type, from, to, stock, q } = req.query as Record<string, string>;

    const conditions: string[] = ['investment_id = $1', 'user_id = $2'];
    const params: unknown[] = [investmentId, userId];
    let idx = 3;

    if (type && TX_TYPES.includes(type as (typeof TX_TYPES)[number])) {
      conditions.push(`type = $${idx++}`);
      params.push(type);
    }
    if (from) {
      conditions.push(`date >= $${idx++}::date`);
      params.push(from);
    }
    if (to) {
      conditions.push(`date <= $${idx++}::date`);
      params.push(to);
    }
    if (stock) {
      conditions.push(`stock_name ILIKE $${idx++}`);
      params.push(`%${stock}%`);
    }
    if (q) {
      conditions.push(`note ILIKE $${idx++}`);
      params.push(`%${q}%`);
    }

    const queryText = `
      SELECT id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
             amount, note, stock_name, shares, price_per_share, created_at
      FROM transactions
      WHERE ${conditions.join(' AND ')}
      ORDER BY date DESC, id DESC
    `;

    const rows = await sql.query(queryText, params);
    res.json(rows.map(r => normalizeTxRow(r)));
  } catch (err) {
    next(err);
  }
});

// POST /api/investments/:id/transactions
router.post('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const investmentId = parseInt((req.params as { id?: string }).id ?? '', 10);
    if (isNaN(investmentId)) {
      res.status(400).json({ error: 'Invalid investment id' });
      return;
    }

    const sql = await getReadySql();
    const invRows = await sql`
      SELECT id FROM investments
      WHERE id = ${investmentId} AND user_id = ${userId}
      LIMIT 1
    `;
    if (invRows.length === 0) {
      res.status(404).json({ error: 'Investment not found' });
      return;
    }

    const parsed = CreateTxSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { type, date, amount, note, stock_name, shares, price_per_share } = parsed.data;

    const bizError = await validateBusinessRules(type, date, amount, investmentId, userId);
    if (bizError) {
      res.status(422).json({ error: bizError });
      return;
    }

    const rows = await sql`
      INSERT INTO transactions (
        user_id, investment_id, type, date, amount, note, stock_name, shares, price_per_share
      )
      VALUES (
        ${userId}, ${investmentId}, ${type}, ${date}::date, ${amount},
        ${note ?? null}, ${stock_name ?? null}, ${shares ?? null}, ${price_per_share ?? null}
      )
      RETURNING id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
                amount, note, stock_name, shares, price_per_share, created_at
    `;

    res.status(201).json(normalizeTxRow(rows[0]));
  } catch (err) {
    next(err);
  }
});

export default router;
