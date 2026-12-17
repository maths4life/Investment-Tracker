import { useState, useEffect, lazy, Suspense } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, MoreHorizontal, Trash2, ChevronDown, FileSpreadsheet, AlertCircle } from 'lucide-react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { getInvestments, createInvestment, deleteInvestment, deleteAllInvestments } from '../lib/api';
import { useApi } from '../hooks/useApi';
import Modal from '../components/Modal';
import { formatINR, formatPL, formatReturn, formatXIRR, formatDate, plClass, returnClass } from '../lib/format';
import { CATEGORIES, type Category, type InvestmentWithMetrics } from '../types';

const ExcelImportModal = lazy(() => import('../components/ExcelImportModal'));

type SortKey = 'name' | 'currentValue' | 'profitLoss' | 'returnPct' | 'lastUpdated';

export default function Investments() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: investments, loading, error, refetch } = useApi<InvestmentWithMetrics[]>(getInvestments);
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [categoryFilter, setCategoryFilter] = useState<Category | ''>(
    () => (searchParams.get('category') as Category | null) ?? ''
  );
  const [sortKey, setSortKey] = useState<SortKey>('currentValue');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [addOpen, setAddOpen] = useState(() => searchParams.get('add') === '1');
  const [excelOpen, setExcelOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<InvestmentWithMetrics | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setSearch(searchParams.get('q') ?? '');
    setCategoryFilter((searchParams.get('category') as Category | null) ?? '');
    if (searchParams.get('add') === '1') {
      setAddOpen(true);
    }
  }, [searchParams]);

  // Keep sidebar Asset Classes synchronized whenever investments load/change
  useEffect(() => {
    if (investments) {
      window.dispatchEvent(
        new CustomEvent('portfolio-investments-updated', { detail: investments })
      );
    }
  }, [investments]);

  if (loading) return <div className="text-muted text-sm">Loading...</div>;
  if (error) return <div className="text-negative text-sm">Error: {error}</div>;
  if (!investments) return null;

  const filtered = investments
    .filter(inv => {
      if (categoryFilter && inv.category !== categoryFilter) return false;
      if (search && !inv.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    })
    .sort((a, b) => {
      let va: number | string = a[sortKey] ?? 0;
      let vb: number | string = b[sortKey] ?? 0;
      if (typeof va === 'string' && typeof vb === 'string') {
        return sortDir === 'asc' ? va.localeCompare(vb) : vb.localeCompare(va);
      }
      return sortDir === 'asc' ? (va as number) - (vb as number) : (vb as number) - (va as number);
    });

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await deleteInvestment(deleteTarget.id);
      setDeleteTarget(null);
      refetch();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : 'Delete failed');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteAll = async () => {
    setDeletingAll(true);
    setActionError(null);
    try {
      await deleteAllInvestments();
      setDeleteAllOpen(false);
      refetch();
    } catch (e: unknown) {
      setActionError(e instanceof Error ? e.message : 'Delete all failed');
      setDeleteAllOpen(false);
    } finally {
      setDeletingAll(false);
    }
  };

  const SortIcon = ({ k }: { k: SortKey }) => (
    sortKey === k ? <ChevronDown size={12} className={`inline ml-0.5 ${sortDir === 'asc' ? 'rotate-180' : ''}`} /> : null
  );

  return (
    <div className="space-y-6 pb-16 md:pb-0">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-bold tracking-tight text-text">Investments</h1>
        <div className="flex flex-wrap items-center gap-2">
          {investments.length > 0 && (
            <button type="button" className="btn btn-danger gap-1.5" onClick={() => setDeleteAllOpen(true)}>
              <Trash2 size={14} strokeWidth={1.5} />
              Delete All
            </button>
          )}
          <button type="button" className="btn gap-1.5" onClick={() => setExcelOpen(true)}>
            <FileSpreadsheet size={14} strokeWidth={1.5} />
            Import Excel
          </button>
          <button className="btn btn-primary" onClick={() => setAddOpen(true)}>
            <Plus size={14} strokeWidth={1.5} />
            Add investment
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

      {/* Filters */}
      <div className="flex gap-2 flex-wrap">
        <input
          className="input max-w-xs"
          placeholder="Search by name..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
        <select className="select w-auto" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value as Category | '')}>
          <option value="">All categories</option>
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>

      {/* Table */}
      {filtered.length === 0 ? (
        <p className="text-muted text-sm">
          {investments.length === 0 ? 'No investments yet. Add your first investment or import from Excel.' : 'No matches found.'}
        </p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th className="cursor-pointer" onClick={() => toggleSort('name')}>Name <SortIcon k="name" /></th>
                <th>Category</th>
                <th className="cursor-pointer text-right" onClick={() => toggleSort('currentValue')}>Current value <SortIcon k="currentValue" /></th>
                <th className="text-right">Total added</th>
                <th className="cursor-pointer text-right" onClick={() => toggleSort('profitLoss')}>P&L <SortIcon k="profitLoss" /></th>
                <th className="cursor-pointer text-right" onClick={() => toggleSort('returnPct')}>Return <SortIcon k="returnPct" /></th>
                <th className="text-right">XIRR</th>
                <th className="cursor-pointer text-right" onClick={() => toggleSort('lastUpdated')}>Last updated <SortIcon k="lastUpdated" /></th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map(inv => (
                <tr key={inv.id}>
                  <td>
                    <div className="flex items-center gap-1.5">
                      {inv.updateDue && <span className="w-1.5 h-1.5 rounded-full bg-negative shrink-0" title="Update due" />}
                      <Link to={`/investments/${inv.id}`} className="font-medium hover:underline">
                        {inv.name}
                      </Link>
                    </div>
                  </td>
                  <td className="text-muted">{inv.category}</td>
                  <td className="text-right tabular-nums font-medium">{formatINR(inv.currentValue)}</td>
                  <td className="text-right tabular-nums text-muted">{formatINR(inv.totalAdded)}</td>
                  <td className={`text-right tabular-nums ${plClass(inv.profitLoss)}`}>
                    {formatPL(inv.profitLoss)}
                  </td>
                  <td className={`text-right tabular-nums ${returnClass(inv.returnPct)}`}>
                    {formatReturn(inv.returnPct)}
                  </td>
                  <td className={`text-right tabular-nums ${returnClass(inv.xirr)}`}>
                    {formatXIRR(inv.xirr)}
                  </td>
                  <td className="text-right text-muted">{inv.lastUpdated ? formatDate(inv.lastUpdated) : '—'}</td>
                  <td>
                    <DropdownMenu.Root>
                      <DropdownMenu.Trigger asChild>
                        <button className="p-1 rounded hover:bg-fill text-muted hover:text-text">
                          <MoreHorizontal size={15} strokeWidth={1.5} />
                        </button>
                      </DropdownMenu.Trigger>
                      <DropdownMenu.Portal>
                        <DropdownMenu.Content
                          className="bg-surface border border-divider rounded-xl shadow-lg py-1 min-w-36 z-30"
                          align="end"
                        >
                          <DropdownMenu.Item asChild>
                            <Link
                              to={`/investments/${inv.id}`}
                              className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-fill cursor-pointer"
                            >
                              View detail
                            </Link>
                          </DropdownMenu.Item>
                          <DropdownMenu.Separator className="my-1 border-t border-divider" />
                          <DropdownMenu.Item asChild>
                            <button
                              className="flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-fill cursor-pointer text-negative w-full"
                              onClick={() => setDeleteTarget(inv)}
                            >
                              <Trash2 size={13} strokeWidth={1.5} />
                              Delete
                            </button>
                          </DropdownMenu.Item>
                        </DropdownMenu.Content>
                      </DropdownMenu.Portal>
                    </DropdownMenu.Root>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Investment Modal */}
      <AddInvestmentModal
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          if (searchParams.has('add')) {
            const next = new URLSearchParams(searchParams);
            next.delete('add');
            setSearchParams(next, { replace: true });
          }
        }}
        onCreated={refetch}
      />

      {/* Delete Confirmation Modal */}
      <Modal open={!!deleteTarget} onClose={() => setDeleteTarget(null)} title="Delete investment">
        <p className="text-sm text-muted mb-4">
          Delete <strong className="text-text">{deleteTarget?.name}</strong>? This will permanently remove all {' '}
          transaction history. This cannot be undone.
        </p>
        <div className="flex gap-2 justify-end">
          <button className="btn" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button className="btn btn-danger" onClick={handleDelete} disabled={deleting}>
            {deleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </Modal>

      {/* Delete All Confirmation Modal */}
      <Modal open={deleteAllOpen} onClose={() => setDeleteAllOpen(false)} title="Delete All Holdings">
        <div className="space-y-4">
          <p className="text-sm text-text leading-relaxed">
            Delete all <strong>{investments.length}</strong>{' '}
            {investments.length === 1 ? 'holding' : 'holdings'}? This will permanently remove all
            investments, transactions, and stock price records. This cannot be undone.
          </p>
          <div className="flex gap-2 justify-end">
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
              onClick={handleDeleteAll}
              disabled={deletingAll}
            >
              {deletingAll ? 'Deleting...' : 'Delete All Holdings'}
            </button>
          </div>
        </div>
      </Modal>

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

// ─── Add Investment Modal ────────────────────────────────────────────────────

interface AddInvestmentModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

function AddInvestmentModal({ open, onClose, onCreated }: AddInvestmentModalProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState<string>('Mutual Funds');
  const [customCategory, setCustomCategory] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setName('');
      setCategory('Mutual Funds');
      setCustomCategory('');
      setError('');
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedCategory = category === '__CUSTOM__' ? customCategory.trim() : category;
    if (!name.trim()) { setError('Name is required'); return; }
    if (!resolvedCategory) { setError('Category name is required'); return; }
    setSubmitting(true);
    setError('');
    try {
      await createInvestment({ name: name.trim(), category: resolvedCategory });
      setName('');
      setCategory('Mutual Funds');
      setCustomCategory('');
      onClose();
      onCreated();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to create');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal open={open} onClose={() => { onClose(); setError(''); }} title="Add investment">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="label">Name</label>
          <input className="input" value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Nifty 50 Index Fund or Bitcoin Wallet" />
          {error && <p className="field-error">{error}</p>}
        </div>
        <div>
          <label className="label">Category</label>
          <select className="select" value={category} onChange={e => setCategory(e.target.value)}>
            {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            <option value="__CUSTOM__">+ Custom asset class...</option>
          </select>
        </div>
        {category === '__CUSTOM__' && (
          <div>
            <label className="label">Custom Asset Class</label>
            <input
              className="input"
              value={customCategory}
              onChange={e => setCustomCategory(e.target.value)}
              placeholder="e.g. Real Estate, Bonds, ESOPs"
            />
          </div>
        )}
        <div className="flex gap-2 justify-end pt-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Creating...' : 'Add investment'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

