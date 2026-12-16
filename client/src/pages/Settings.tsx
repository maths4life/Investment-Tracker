import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { Download, Upload, Info, Check, AlertCircle, FileSpreadsheet } from 'lucide-react';
import { getSettings, updateSettings, exportJSON, exportCSV, importJSON } from '../lib/api';
import { useApi } from '../hooks/useApi';
import { CATEGORIES } from '../types';
import type { Settings as SettingsType } from '../types';
import Modal from '../components/Modal';

const ExcelImportModal = lazy(() => import('../components/ExcelImportModal'));

export default function Settings() {
  const { data: settings, loading, refetch } = useApi<SettingsType>(getSettings);

  const [allocations, setAllocations] = useState<Record<string, number>>({});
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [savingAlloc, setSavingAlloc] = useState(false);

  // Dismissible notice state
  const [noticeDismissed, setNoticeDismissed] = useState(true);

  // Import & error state
  const [importConfirmOpen, setImportConfirmOpen] = useState(false);
  const [importBackupData, setImportBackupData] = useState<unknown>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<string | null>(null);
  const [allocError, setAllocError] = useState<string | null>(null);
  const [excelOpen, setExcelOpen] = useState(false);

  const allocationCategories = useMemo(() => {
    const keys = new Set<string>(CATEGORIES);
    for (const k of Object.keys(allocations)) {
      if (k.trim()) keys.add(k);
    }
    return Array.from(keys);
  }, [allocations]);

  useEffect(() => {
    if (settings) {
      if (settings.target_allocation) {
        try {
          const parsed = JSON.parse(settings.target_allocation);
          setAllocations(parsed);
        } catch {
          setAllocations({});
        }
      }
      setNoticeDismissed(settings.first_run_dismissed === 'true');
    }
  }, [settings]);

  const handleDismissNotice = async () => {
    setNoticeDismissed(true);
    try {
      await updateSettings({ first_run_dismissed: 'true' });
      refetch();
    } catch {
      // Keep UI dismissed cleanly even if network call fails
    }
  };

  const handleAllocationChange = (cat: string, val: string) => {
    const num = parseFloat(val) || 0;
    setAllocations(prev => ({
      ...prev,
      [cat]: num,
    }));
    setSaveSuccess(false);
  };

  const totalTargetPct = Object.values(allocations).reduce((acc, curr) => acc + (curr || 0), 0);

  const handleSaveAllocations = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAlloc(true);
    setAllocError(null);
    try {
      await updateSettings({
        target_allocation: JSON.stringify(allocations),
      });
      setSaveSuccess(true);
      refetch();
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err: unknown) {
      setAllocError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSavingAlloc(false);
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    setImportSuccess(null);

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      try {
        const parsed = JSON.parse(content);
        if (!parsed || !parsed.investments || !parsed.transactions) {
          setImportError('Invalid backup file: Missing required investments or transactions keys.');
          return;
        }
        setImportBackupData(parsed);
        setImportFileName(file.name);
        setImportConfirmOpen(true);
      } catch {
        setImportError('Failed to parse file: Selected file is not valid JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const executeImport = async () => {
    if (!importBackupData) return;
    setImporting(true);
    setImportError(null);
    try {
      const res = await importJSON(importBackupData);
      setImportConfirmOpen(false);
      setImportBackupData(null);
      setImportSuccess(`Import completed successfully: Restored ${res.invested} investments and ${res.transactions} transactions.`);
      refetch();
    } catch (err: unknown) {
      setImportError(err instanceof Error ? err.message : 'Import failed');
      setImportConfirmOpen(false);
    } finally {
      setImporting(false);
    }
  };

  if (loading && !settings) {
    return <div className="text-muted text-sm">Loading settings...</div>;
  }

  return (
    <div className="space-y-8 pb-16 md:pb-0 max-w-2xl">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-text mb-1">Settings</h1>
        <p className="text-xs text-muted">Manage target allocations, database backup, and restore.</p>
      </div>

      {/* Dismissible Notice */}
      {!noticeDismissed && (
        <div className="flex items-start justify-between gap-3 p-3.5 bg-fill border border-divider rounded-xl">
          <div className="flex items-start gap-2.5">
            <Info size={16} strokeWidth={1.5} className="text-muted shrink-0 mt-0.5" />
            <div className="text-xs text-text leading-relaxed">
              <p className="font-medium mb-0.5">Neon Cloud Database Storage</p>
              <p className="text-muted">
                Your portfolio data is securely stored in your Neon PostgreSQL cloud database. Your investments, transactions, and settings automatically persist across devices and deployments.
              </p>
            </div>
          </div>
          <button
            onClick={handleDismissNotice}
            className="text-xs text-muted hover:text-text px-2 py-0.5 hover:bg-surface rounded border border-transparent hover:border-divider shrink-0 transition-colors"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Target Allocations Form */}
      <section className="card p-5 space-y-4">
        <div className="border-b border-divider pb-2">
          <h2 className="section-heading">Target Allocation</h2>
          <p className="text-xs text-muted mt-0.5">
            Set your desired portfolio allocation percentages by asset category.
          </p>
        </div>

        <form onSubmit={handleSaveAllocations} className="space-y-3">
          {allocError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-negative text-xs rounded-lg flex items-center gap-2">
              <AlertCircle size={14} strokeWidth={1.5} className="shrink-0" />
              <span>{allocError}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {allocationCategories.map(category => (
              <div key={category} className="flex items-center justify-between gap-2 p-2.5 border border-divider rounded-lg bg-surface">
                <span className="text-xs font-medium text-text">{category}</span>
                <div className="flex items-center gap-1.5 w-24">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={allocations[category] ?? ''}
                    onChange={(e) => handleAllocationChange(category, e.target.value)}
                    className="input py-1 px-2 text-right text-xs"
                    placeholder="0"
                  />
                  <span className="text-xs text-muted">%</span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2">
            <div className="text-xs">
              <span className="text-muted">Total allocated: </span>
              <span className={`font-medium tabular-nums ${totalTargetPct === 100 ? 'text-positive' : totalTargetPct > 100 ? 'text-negative' : 'text-text'}`}>
                {totalTargetPct}%
              </span>
              {totalTargetPct !== 100 && (
                <span className="text-muted ml-1.5">
                  ({totalTargetPct < 100 ? `${(100 - totalTargetPct).toFixed(1)}% unassigned` : `${(totalTargetPct - 100).toFixed(1)}% over 100%`})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {saveSuccess && (
                <span className="inline-flex items-center gap-1 text-xs text-positive">
                  <Check size={14} strokeWidth={2} /> Saved
                </span>
              )}
              <button
                type="submit"
                disabled={savingAlloc}
                className="btn btn-primary"
              >
                {savingAlloc ? 'Saving...' : 'Save targets'}
              </button>
            </div>
          </div>
        </form>
      </section>

      <div className="border-t border-divider" />

      {/* Data Backup & Restore */}
      <section className="card p-5 space-y-4">
        <div className="border-b border-divider pb-2">
          <h2 className="section-heading">Data Backup & Restore</h2>
          <p className="text-xs text-muted mt-0.5">
            Export a full JSON backup, download transactions in CSV format, or restore from a previous JSON file.
          </p>
        </div>

        {importSuccess && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-positive text-xs rounded-lg flex items-center gap-2">
            <Check size={14} strokeWidth={2} className="shrink-0" />
            <span>{importSuccess}</span>
          </div>
        )}

        {importError && (
          <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-negative text-xs rounded-lg flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={1.5} className="shrink-0" />
            <span>{importError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Export JSON */}
          <div className="card p-4 flex flex-col justify-between space-y-3">
            <div>
              <p className="text-xs font-medium text-text mb-1">JSON Backup</p>
              <p className="text-xs text-muted leading-relaxed">
                Complete database export including investments, all transactions, holdings, and settings.
              </p>
            </div>
            <button
              onClick={exportJSON}
              className="btn w-full justify-center text-xs"
            >
              <Download size={13} strokeWidth={1.5} />
              Export JSON
            </button>
          </div>

          {/* Export CSV */}
          <div className="card p-4 flex flex-col justify-between space-y-3">
            <div>
              <p className="text-xs font-medium text-text mb-1">CSV Transactions</p>
              <p className="text-xs text-muted leading-relaxed">
                Spreadsheet-friendly export of all transaction records with calculated rupee amounts.
              </p>
            </div>
            <button
              onClick={exportCSV}
              className="btn w-full justify-center text-xs"
            >
              <Download size={13} strokeWidth={1.5} />
              Export CSV
            </button>
          </div>

          {/* Import JSON */}
          <div className="card p-4 flex flex-col justify-between space-y-3">
            <div>
              <p className="text-xs font-medium text-text mb-1">Restore Database</p>
              <p className="text-xs text-muted leading-relaxed">
                Replace current database records with a valid backup file.
              </p>
            </div>
            <label className="btn w-full justify-center text-xs cursor-pointer text-center">
              <Upload size={13} strokeWidth={1.5} />
              Import JSON
              <input
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={handleFileSelect}
              />
            </label>
          </div>

          {/* Import Excel / CSV */}
          <div className="card p-4 flex flex-col justify-between space-y-3">
            <div>
              <p className="text-xs font-medium text-text mb-1">Import Excel / CSV</p>
              <p className="text-xs text-muted leading-relaxed">
                Merge assets & expenses from .xlsx/.csv sheets with smart date detection.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExcelOpen(true)}
              className="btn w-full justify-center text-xs"
            >
              <FileSpreadsheet size={13} strokeWidth={1.5} />
              Import Excel
            </button>
          </div>
        </div>
      </section>

      {/* Confirmation Modal for Import */}
      <Modal
        open={importConfirmOpen}
        onClose={() => { setImportConfirmOpen(false); setImportBackupData(null); }}
        title="Confirm Database Replace"
      >
        <div className="space-y-4">
          <p className="text-sm text-text leading-relaxed">
            Are you sure you want to restore data from <strong className="font-semibold">{importFileName}</strong>?
          </p>
          <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 rounded-lg text-xs text-negative leading-relaxed">
            <strong>Warning:</strong> This action will permanently delete all current investments, transactions, and settings in your database and replace them with the backup data.
          </div>
          <div className="flex gap-2 justify-end pt-2">
            <button
              className="btn"
              onClick={() => { setImportConfirmOpen(false); setImportBackupData(null); }}
              disabled={importing}
            >
              Cancel
            </button>
            <button
              className="btn btn-danger"
              onClick={executeImport}
              disabled={importing}
            >
              {importing ? 'Restoring...' : 'Replace All Data'}
            </button>
          </div>
        </div>
      </Modal>

      {excelOpen && (
        <Suspense fallback={null}>
          <ExcelImportModal
            open={excelOpen}
            onClose={() => setExcelOpen(false)}
            onImported={() => setImportSuccess('Excel data imported successfully!')}
          />
        </Suspense>
      )}
    </div>
  );
}
