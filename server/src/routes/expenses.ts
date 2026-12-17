import { Router } from 'express';
import { getReadySql } from '../neon.js';
import { computeExpenseMetrics } from '../calculations.js';
import { getAllExpensesForUser, normalizeExpenseRow } from '../helpers.js';
import { CreateExpenseSchema, UpdateExpenseSchema } from '../validators.js';

const router = Router();

// GET /api/expenses
router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const expenses = await getAllExpensesForUser(userId);
    const summary = computeExpenseMetrics(expenses, new Date());
    res.json({ expenses, summary });
  } catch (err) {
    next(err);
  }
});

// POST /api/expenses
router.post('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const parsed = CreateExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const { title, category, amount, date, is_recurring, frequency, end_date, note } = parsed.data;
    const resolvedFreq = is_recurring ? frequency ?? 'monthly' : null;
    const resolvedEnd = is_recurring ? end_date ?? null : null;

    if (resolvedEnd && resolvedEnd < date) {
      res.status(400).json({ error: 'End date cannot be earlier than start date' });
      return;
    }

    const sql = await getReadySql();
    const rows = await sql`
      INSERT INTO expenses (
        user_id, title, category, amount, date, is_recurring, frequency, end_date, note
      )
      VALUES (
        ${userId}, ${title}, ${category}, ${amount}, ${date}::date,
        ${is_recurring}, ${resolvedFreq}, ${resolvedEnd}::date, ${note ?? null}
      )
      RETURNING id, user_id, title, category, amount,
                to_char(date, 'YYYY-MM-DD') AS date,
                is_recurring, frequency,
                CASE WHEN end_date IS NOT NULL THEN to_char(end_date, 'YYYY-MM-DD') ELSE NULL END AS end_date,
                note, created_at
    `;

    res.status(201).json(normalizeExpenseRow(rows[0]));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/expenses/:id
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
      SELECT id, user_id, title, category, amount,
             to_char(date, 'YYYY-MM-DD') AS date,
             is_recurring, frequency,
             CASE WHEN end_date IS NOT NULL THEN to_char(end_date, 'YYYY-MM-DD') ELSE NULL END AS end_date,
             note, created_at
      FROM expenses
      WHERE id = ${id} AND user_id = ${userId}
      LIMIT 1
    `;
    if (existingRows.length === 0) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const existing = normalizeExpenseRow(existingRows[0]);

    const parsed = UpdateExpenseSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Validation failed', details: parsed.error.flatten() });
      return;
    }

    const isRecurring = parsed.data.is_recurring ?? existing.is_recurring;
    const merged = {
      title: parsed.data.title ?? existing.title,
      category: parsed.data.category ?? existing.category,
      amount: parsed.data.amount ?? existing.amount,
      date: parsed.data.date ?? existing.date,
      is_recurring: isRecurring,
      frequency: isRecurring
        ? ('frequency' in parsed.data ? parsed.data.frequency ?? 'monthly' : existing.frequency ?? 'monthly')
        : null,
      end_date: isRecurring
        ? ('end_date' in parsed.data ? parsed.data.end_date ?? null : existing.end_date ?? null)
        : null,
      note: 'note' in parsed.data ? parsed.data.note ?? null : existing.note ?? null,
    };

    if (merged.end_date && merged.end_date < merged.date) {
      res.status(400).json({ error: 'End date cannot be earlier than start date' });
      return;
    }

    const updatedRows = await sql`
      UPDATE expenses
      SET title = ${merged.title},
          category = ${merged.category},
          amount = ${merged.amount},
          date = ${merged.date}::date,
          is_recurring = ${merged.is_recurring},
          frequency = ${merged.frequency},
          end_date = ${merged.end_date}::date,
          note = ${merged.note}
      WHERE id = ${id} AND user_id = ${userId}
      RETURNING id, user_id, title, category, amount,
                to_char(date, 'YYYY-MM-DD') AS date,
                is_recurring, frequency,
                CASE WHEN end_date IS NOT NULL THEN to_char(end_date, 'YYYY-MM-DD') ELSE NULL END AS end_date,
                note, created_at
    `;

    res.json(normalizeExpenseRow(updatedRows[0]));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/expenses
router.delete('/', async (req, res, next) => {
  try {
    const userId = req.userId;
    const sql = await getReadySql();
    await sql`
      DELETE FROM expenses
      WHERE user_id = ${userId}
    `;
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// DELETE /api/expenses/:id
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
      DELETE FROM expenses
      WHERE id = ${id} AND user_id = ${userId}
    `;

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
