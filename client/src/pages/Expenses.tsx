import { useState, useMemo, useEffect, lazy, Suspense } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Plus,
  Repeat,
  Receipt,
  CalendarClock,
  Edit2,
  Trash2,
  FileSpreadsheet,
  TrendingDown,
  AlertCircle,
} from 'lucide-react';
import { useApi } from '../hooks/useApi';
import {
  getExpenses,
  createExpense,
  updateExpense,
  deleteExpense,
  deleteAllExpenses,
} from '../lib/api';
import Modal from '../components/Modal';

const ExcelImportModal = lazy(() => import('../components/ExcelImportModal'));
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseFrequency,
  type ExpensesResponse,
} from '../types';
import {
  formatINR,
  formatCompact,
  formatDate,
  formatMonth,
  today,
  categoryColor,
} from '../lib/format';
import { useTheme } from '../context/ThemeContext';

const FREQ_LABELS: Record<ExpenseFrequency, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

export default function Expenses() {
  const { theme } = useTheme();
  const { data, loading, error, refetch } = useApi<ExpensesResponse>(getExpenses);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'recurring' | 'once'>('all');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const expenses = data?.expenses ?? [];
  const summary = data?.summary;

  const availableCategories = useMemo(() => {
    const set = new Set<string>(EXPENSE_CATEGORIES);
    for (const e of expenses) {
      if (e.category) set.add(e.category);
    }
    return Array.from(set);
  }, [expenses]);

  const filtered = useMemo(() => {
    return expenses.filter(e => {
      if (typeFilter === 'recurring' && !e.is_recurring) return false;
      if (typeFilter === 'once' && e.is_recurring) return false;
      if (categoryFilter && e.category !== categoryFilter) return false;
      if (
        search &&
        !e.title.toLowerCase().includes(search.toLowerCase()) &&
        !(e.note ?? '').toLowerCase().includes(search.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [expenses, typeFilter, categoryFilter, search]);

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1F1F23' : '#E5E7EB';
  const tickFill = isDark ? '#9CA3AF' : '#6B7280';
  const tooltipBg = isDark ? '#18181B' : '#FFFFFF';
  const tooltipBorder = isDark ? '#27272A' : '#E5E7EB';

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteExpense(deleteTarget.id);
      setDeleteTarget(null);
      refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete expense');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteAll = async () => {
    setDeletingAll(true);
    setActionError(null);
    try {
      await deleteAllExpenses();
      setDeleteAllOpen(false);
      refetch();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete all expenses');
      setDeleteAllOpen(false);
    } finally {
      setDeletingAll(false);
    }
  };

  if (loading && !data) {
    return <div className="text-muted text-sm">Loading expenses...</div>;
  }

  if (error && !data) {
    return (
      <div className="card p-6 border-red-200 dark:border-red-900/50">
        <p className="text-sm text-negative mb-3">Failed to load expenses: {error}</p>
        <button type="button" onClick={refetch} className="btn">
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-16 md:pb-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text">Expenses</h1>
          <p className="text-sm text-muted mt-0.5">
            Track one-time spending and automatically project recurring bills & EMIs
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {expenses.length > 0 && (
            <button
              type="button"
              onClick={() => setDeleteAllOpen(true)}
              className="btn btn-danger gap-1.5"
            >
              <Trash2 size={14} />
              <span>Delete All</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setExcelOpen(true)}
            className="btn gap-1.5"
          >
            <FileSpreadsheet size={14} />
            <span>Import Excel</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
            className="btn btn-primary gap-1.5"
          >
            <Plus size={14} />
            <span>Add Expense</span>
          </button>
        </div>
      </div>

      {/* Action Error */}
      {actionError && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-negative text-xs flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertCircle size={14} />
            {actionError}
          </span>
          <button type="button" onClick={() => setActionError(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* 4 KPI Stat Cards */}
      {summary && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="card p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-medium text-muted">Total Expenses (To Date)</span>
              <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/50 text-negative">
                <TrendingDown size={16} />
              </div>
            </div>
            <div className="mt-3 text-2xl font-bold text-text tabular-nums">
              {formatINR(summary.totalExpensesToDate)}
            </div>
            <div className="mt-2.5 flex items-center justify-between text-xs text-muted">
              <span>One-time {formatCompact(summary.totalOneTimeToDate)}</span>
              <span>Recurring {formatCompact(summary.totalRecurringToDate)}</span>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-medium text-muted">Monthly Recurring Burn</span>
              <div className="p-2 rounded-lg bg-fill text-text">
                <Repeat size={16} />
              </div>
            </div>
            <div className="mt-3 text-2xl font-bold text-text tabular-nums">
              {formatINR(summary.monthlyRecurringBurn)}
            </div>
            <div className="mt-2.5 text-xs text-muted">
              {summary.activeRecurringCount} active recurring{' '}
              {summary.activeRecurringCount === 1 ? 'bill' : 'bills'}
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-medium text-muted">Projected Annual Recurring</span>
              <div className="p-2 rounded-lg bg-fill text-text">
                <Receipt size={16} />
              </div>
            </div>
            <div className="mt-3 text-2xl font-bold text-text tabular-nums">
              {formatINR(summary.annualRecurringProjected)}
            </div>
            <div className="mt-2.5 text-xs text-muted">Run-rate over 12 months</div>
          </div>

          <div className="card p-5">
            <div className="flex items-start justify-between">
              <span className="text-xs font-medium text-muted">Upcoming / Scheduled</span>
              <div className="p-2 rounded-lg bg-fill text-text">
                <CalendarClock size={16} />
              </div>
            </div>
            <div className="mt-3 text-2xl font-bold text-text tabular-nums">
              {formatINR(summary.upcomingScheduled)}
            </div>
            <div className="mt-2.5 text-xs text-muted">
              {summary.totalCount} total expense {summary.totalCount === 1 ? 'entry' : 'entries'}
            </div>
          </div>
        </div>
      )}

      {/* Charts & Breakdown Row */}
      {summary && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="card p-5 lg:col-span-2">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-text">Monthly Expense Trend</h2>
                <p className="text-xs text-muted mt-0.5">
                  One-time vs recurring occurrences by month
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-blue-500" />
                  Recurring
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-rose-500" />
                  One-time
                </span>
              </div>
            </div>

            {summary.monthlySeries.length === 0 ? (
              <div className="h-[240px] flex items-center justify-center text-xs text-muted">
                Add expenses or import your Excel file to view monthly spending
              </div>
            ) : (
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.monthlySeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={gridStroke} />
                    <XAxis
                      dataKey="month"
                      tickFormatter={formatMonth}
                      tick={{ fontSize: 11, fill: tickFill }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={v => formatCompact(Number(v))}
                      tick={{ fontSize: 11, fill: tickFill }}
                      axisLine={false}
                      tickLine={false}
                      width={60}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: tooltipBorder,
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                      labelFormatter={l => formatMonth(String(l))}
                      formatter={(val: number, name: string) => [
                        formatINR(val),
                        name === 'recurring' ? 'Recurring' : 'One-time',
                      ]}
                    />
                    <Bar dataKey="recurring" stackId="exp" fill="#3B82F6" radius={[0, 0, 0, 0]} />
                    <Bar dataKey="oneTime" stackId="exp" fill="#F43F5E" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="card p-5">
            <h2 className="text-base font-semibold text-text">By Category</h2>
            <p className="text-xs text-muted mt-0.5 mb-4">Cumulative spend & monthly burn</p>

            {summary.byCategory.length === 0 ? (
              <div className="py-12 text-center text-xs text-muted">No expense categories yet</div>
            ) : (
              <div className="space-y-3">
                {summary.byCategory.map(cat => {
                  const pct =
                    summary.totalExpensesToDate > 0
                      ? (cat.totalToDate / summary.totalExpensesToDate) * 100
                      : 0;
                  return (
                    <div key={cat.category}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="inline-flex items-center gap-2 font-medium text-text">
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: categoryColor(cat.category) }}
                          />
                          {cat.category}
                        </span>
                        <span className="tabular-nums text-text font-medium">
                          {formatINR(cat.totalToDate)}
                        </span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-fill overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(100, Math.max(3, pct))}%`,
                            backgroundColor: categoryColor(cat.category),
                          }}
                        />
                      </div>
                      {cat.monthlyRecurring > 0 && (
                        <p className="text-[11px] text-muted mt-0.5 tabular-nums">
                          {formatINR(cat.monthlyRecurring)} / mo recurring
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Filters & Table */}
      <div className="card overflow-hidden">
        <div className="p-4 border-b border-divider flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="input max-w-xs text-xs py-1.5"
              placeholder="Search expense..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <select
              className="select w-auto text-xs py-1.5"
              value={typeFilter}
              onChange={e => setTypeFilter(e.target.value as 'all' | 'recurring' | 'once')}
            >
              <option value="all">All types</option>
              <option value="recurring">Recurring only</option>
              <option value="once">One-time only</option>
            </select>
            <select
              className="select w-auto text-xs py-1.5"
              value={categoryFilter}
              onChange={e => setCategoryFilter(e.target.value)}
            >
              <option value="">All categories</option>
              {availableCategories.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <span className="text-xs text-muted">{filtered.length} shown</span>
        </div>

        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">
            {expenses.length === 0
              ? 'No expenses recorded yet. Click "Add Expense" or "Import Excel" to get started.'
              : 'No expenses match your filters.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Schedule</th>
                  <th>Date</th>
                  <th className="text-right">Amount</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(exp => (
                  <tr key={exp.id}>
                    <td>
                      <div className="font-medium text-text">{exp.title}</div>
                      {exp.note && (
                        <div className="text-xs text-muted truncate max-w-xs">{exp.note}</div>
                      )}
                    </td>
                    <td>
                      <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: categoryColor(exp.category) }}
                        />
                        {exp.category}
                      </span>
                    </td>
                    <td>
                      {exp.is_recurring ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                          <Repeat size={11} />
                          {FREQ_LABELS[exp.frequency ?? 'monthly']}
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-fill text-muted">
                          One-time
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-muted">
                      <div>{formatDate(exp.date)}</div>
                      {exp.end_date && (
                        <div className="text-[11px]">Ends {formatDate(exp.end_date)}</div>
                      )}
                    </td>
                    <td className="text-right font-medium text-negative tabular-nums">
                      {formatINR(exp.amount)}
                    </td>
                    <td className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing(exp);
                            setModalOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-muted hover:text-text hover:bg-fill"
                          title="Edit expense"
                        >
                          <Edit2 size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(exp)}
                          className="p-1.5 rounded-lg text-muted hover:text-negative hover:bg-fill"
                          title="Delete expense"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Expense Modal */}
      <ExpenseModal
        open={modalOpen}
        initialExpense={editing}
        categories={availableCategories}
        onClose={() => setModalOpen(false)}
        onSaved={refetch}
      />

      {/* Delete Confirmation Modal */}
      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete Expense"
      >
        <div className="space-y-4">
          <p className="text-sm text-text">
            Delete <strong>{deleteTarget?.title}</strong>?
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => setDeleteTarget(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={deleting}
              onClick={handleDelete}
            >
              {deleting ? 'Deleting...' : 'Delete'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Delete All Confirmation Modal */}
      <Modal
        open={deleteAllOpen}
        onClose={() => setDeleteAllOpen(false)}
        title="Delete All Expenses"
      >
        <div className="space-y-4">
          <p className="text-sm text-text leading-relaxed">
            Delete all <strong>{expenses.length}</strong> expense{' '}
            {expenses.length === 1 ? 'entry' : 'entries'}? This will permanently remove all
            one-time and recurring expense records. This cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="btn"
              onClick={() => setDeleteAllOpen(false)}
              disabled={deletingAll}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={deletingAll}
              onClick={handleDeleteAll}
            >
              {deletingAll ? 'Deleting...' : 'Delete All Expenses'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Excel Importer */}
      {excelOpen && (
        <Suspense fallback={null}>
          <ExcelImportModal
            open={excelOpen}
            onClose={() => setExcelOpen(false)}
            onImported={refetch}
          />
        </Suspense>
      )}
    </div>
  );
}

interface ExpenseModalProps {
  open: boolean;
  initialExpense: Expense | null;
  categories: string[];
  onClose: () => void;
  onSaved: () => void;
}

function ExpenseModal({
  open,
  initialExpense,
  categories,
  onClose,
  onSaved,
}: ExpenseModalProps) {
  const [title, setTitle] = useState(initialExpense?.title ?? '');
  const [category, setCategory] = useState(initialExpense?.category ?? 'Housing');
  const [amountStr, setAmountStr] = useState(
    initialExpense ? String(initialExpense.amount / 100) : ''
  );
  const [date, setDate] = useState(initialExpense?.date ?? today());
  const [isRecurring, setIsRecurring] = useState(initialExpense?.is_recurring ?? false);
  const [frequency, setFrequency] = useState<ExpenseFrequency>(
    initialExpense?.frequency ?? 'monthly'
  );
  const [endDate, setEndDate] = useState(initialExpense?.end_date ?? '');
  const [note, setNote] = useState(initialExpense?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(initialExpense?.title ?? '');
    setCategory(initialExpense?.category ?? 'Housing');
    setAmountStr(initialExpense ? String(initialExpense.amount / 100) : '');
    setDate(initialExpense?.date ?? today());
    setIsRecurring(initialExpense?.is_recurring ?? false);
    setFrequency(initialExpense?.frequency ?? 'monthly');
    setEndDate(initialExpense?.end_date ?? '');
    setNote(initialExpense?.note ?? '');
    setErrMsg('');
  }, [open, initialExpense]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const inr = parseFloat(amountStr);
    if (!title.trim() || !isFinite(inr) || inr <= 0 || !date) {
      setErrMsg('Please enter a valid title, positive amount, and date.');
      return;
    }

    setSaving(true);
    setErrMsg('');
    try {
      const payload = {
        title: title.trim(),
        category: category.trim() || 'Other',
        amount: Math.round(inr * 100),
        date,
        is_recurring: isRecurring,
        frequency: isRecurring ? frequency : null,
        end_date: isRecurring && endDate ? endDate : null,
        note: note.trim() || null,
      };
      if (initialExpense) {
        await updateExpense(initialExpense.id, payload);
      } else {
        await createExpense(payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialExpense ? 'Edit Expense' : 'Add Expense'}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errMsg && (
          <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 text-negative text-xs">
            {errMsg}
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-muted mb-1">Title</label>
          <input
            className="input"
            placeholder="e.g. House Rent, Health Insurance, Groceries"
            value={title}
            onChange={e => setTitle(e.target.value)}
            required
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Category</label>
            <input
              list="expense-cat-presets"
              className="input"
              value={category}
              onChange={e => setCategory(e.target.value)}
              required
            />
            <datalist id="expense-cat-presets">
              {categories.map(c => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted mb-1">Amount (₹)</label>
            <input
              type="number"
              min="0.01"
              step="any"
              className="input"
              placeholder="15000"
              value={amountStr}
              onChange={e => setAmountStr(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 items-center">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">
              {isRecurring ? 'Start Date' : 'Date'}
            </label>
            <input
              type="date"
              className="input"
              value={date}
              onChange={e => setDate(e.target.value)}
              required
            />
          </div>
          <label className="flex items-center gap-2 pt-5 cursor-pointer text-xs font-medium text-text">
            <input
              type="checkbox"
              checked={isRecurring}
              onChange={e => setIsRecurring(e.target.checked)}
            />
            <span>Recurring expense</span>
          </label>
        </div>

        {isRecurring && (
          <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-fill/60 border border-divider">
            <div>
              <label className="block text-xs font-medium text-muted mb-1">Frequency</label>
              <select
                className="select"
                value={frequency}
                onChange={e => setFrequency(e.target.value as ExpenseFrequency)}
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-muted mb-1">End Date (optional)</label>
              <input
                type="date"
                className="input"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-muted mb-1">Note (optional)</label>
          <input
            className="input"
            placeholder="Any additional details"
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving...' : initialExpense ? 'Save Changes' : 'Add Expense'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
