import { Router } from 'express';
import { getReadySql } from '../neon.js';
import { normalizeTxRow } from '../helpers.js';
import { UpdateTxSchema, validateTransactionRules } from '../validators.js';

const router = Router();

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

    const nextType = parsed.data.type ?? existing.type;
    const merged = {
      type: nextType,
      date: parsed.data.date ?? existing.date,
      amount: parsed.data.amount ?? existing.amount,
      note: 'note' in parsed.data ? parsed.data.note : existing.note,
      stock_name:
        nextType === 'value_update'
          ? null
          : 'stock_name' in parsed.data
          ? parsed.data.stock_name
          : existing.stock_name,
      shares:
        nextType === 'value_update'
          ? null
          : 'shares' in parsed.data
          ? parsed.data.shares
          : existing.shares,
      price_per_share:
        nextType === 'value_update'
          ? null
          : 'price_per_share' in parsed.data
          ? parsed.data.price_per_share
          : existing.price_per_share,
    };

    const bizError = await validateTransactionRules(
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
