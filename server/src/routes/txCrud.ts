import { Router } from 'express';
import { z } from 'zod';
import { getReadySql } from '../neon.js';
import { computeMetrics } from '../calculations.js';
import { getAllTxsForInvestment, normalizeTxRow } from '../helpers.js';

const router = Router();

const TX_TYPES = ['add', 'withdraw', 'value_update'] as const;

const UpdateTxSchema = z.object({
  type: z.enum(TX_TYPES).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  amount: z.number().positive().optional(),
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

// PATCH /api/transactions/:id
router.patch('/:id', async (req, res, next) => {
  try {
    const userId = req.userId;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }

    const sql = await getReadySql();
    const existingRows = await sql`
      SELECT id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
             amount, note, stock_name, shares, price_per_share, created_at
      FROM transactions
      WHERE id = ${id} AND user_id = ${userId}
      LIMIT 1
    `;

    if (existingRows.length === 0) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const existing = normalizeTxRow(existingRows[0]);

    const parsed = UpdateTxSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const merged = {
      type: parsed.data.type ?? existing.type,
      date: parsed.data.date ?? existing.date,
      amount: parsed.data.amount ?? existing.amount,
      note: 'note' in parsed.data ? parsed.data.note : existing.note,
      stock_name: 'stock_name' in parsed.data ? parsed.data.stock_name : existing.stock_name,
      shares: 'shares' in parsed.data ? parsed.data.shares : existing.shares,
      price_per_share:
        'price_per_share' in parsed.data ? parsed.data.price_per_share : existing.price_per_share,
    };

    const bizError = await validateBusinessRules(
      merged.type,
      merged.date,
      merged.amount,
      existing.investment_id,
      userId,
      id
    );
    if (bizError) {
      res.status(422).json({ error: bizError });
      return;
    }

    const updatedRows = await sql`
      UPDATE transactions
      SET type = ${merged.type},
          date = ${merged.date}::date,
          amount = ${merged.amount},
          note = ${merged.note ?? null},
          stock_name = ${merged.stock_name ?? null},
          shares = ${merged.shares ?? null},
          price_per_share = ${merged.price_per_share ?? null}
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING id, user_id, investment_id, type, to_char(date, 'YYYY-MM-DD') AS date,
                amount, note, stock_name, shares, price_per_share, created_at
    `;

    res.json(normalizeTxRow(updatedRows[0]));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/transactions/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const userId = req.userId;
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }

    const sql = await getReadySql();
    await sql`
      DELETE FROM transactions
      WHERE id = ${id} AND user_id = ${userId}
    `;

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
