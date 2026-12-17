import { useState, useMemo } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  AlertTriangle,
  Check,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Send,
  Sparkles,
} from 'lucide-react';
import Modal from './Modal';
import { importExcel } from '../lib/api';
import { formatINR } from '../lib/format';
import {
  CATEGORIES,
  EXPENSE_CATEGORIES,
  type ExpenseFrequency,
  type TransactionType,
} from '../types';
import {
  downloadSampleExcelTemplate,
  extractPreviewRows,
  parseExcelWorkbook,
  type ColumnMapping,
  type ParsedPreviewRow,
  type RowKind,
  type SheetData,
  type SheetLayoutMode,
  buildSheetData,
} from '../lib/excelParser';

interface ExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}

export default function ExcelImportModal({
  open,
  onClose,
  onImported,
}: ExcelImportModalProps) {
  const [fileName, setFileName] = useState('');
  const [sheets, setSheets] = useState<SheetData[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<string>('__ALL__');
  const [layoutOverride, setLayoutOverride] = useState<SheetLayoutMode | 'auto'>('auto');
  const [previewRows, setPreviewRows] = useState<ParsedPreviewRow[]>([]);
  const [parseError, setParseError] = useState('');
  const [parsing, setParsing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showMappingControls, setShowMappingControls] = useState(false);
  const [importing, setImporting] = useState(false);
  const [resultMsg, setResultMsg] = useState('');

  const activeSheet = useMemo(() => {
    if (sheets.length === 0) return null;
    if (selectedSheet === '__ALL__') return sheets[0];
    return sheets.find(s => s.name === selectedSheet) ?? sheets[0];
  }, [sheets, selectedSheet]);

  const rebuildPreview = (
    loadedSheets: SheetData[],
    targetSheet: string,
    modeChoice: SheetLayoutMode | 'auto',
    overrideMapping?: ColumnMapping
  ) => {
    const targets =
      targetSheet === '__ALL__'
        ? loadedSheets
        : loadedSheets.filter(s => s.name === targetSheet);

    const combined: ParsedPreviewRow[] = [];
    for (const s of targets) {
      const mode = modeChoice === 'auto' ? s.detectedLayout : modeChoice;
      const map = overrideMapping && targetSheet !== '__ALL__' ? overrideMapping : s.mapping;
      combined.push(...extractPreviewRows(s, mode, map));
    }
    setPreviewRows(combined);
  };

  const processFile = async (file: File) => {
    setParseError('');
    setResultMsg('');
    setFileName(file.name);
    setParsing(true);

    try {
      const parsedSheets = await parseExcelWorkbook(file);
      if (parsedSheets.length === 0) {
        setParseError('No sheets with rows were found in this workbook.');
        setSheets([]);
        setPreviewRows([]);
        return;
      }
      setSheets(parsedSheets);
      const initialTarget = parsedSheets.length === 1 ? parsedSheets[0].name : '__ALL__';
      setSelectedSheet(initialTarget);
      setLayoutOverride('auto');
      setShowMappingControls(false);
      rebuildPreview(parsedSheets, initialTarget, 'auto');
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to parse Excel file.');
      setSheets([]);
      setPreviewRows([]);
    } finally {
      setParsing(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processFile(file);
  };

  const handleSheetChange = (nextSheet: string) => {
    setSelectedSheet(nextSheet);
    rebuildPreview(sheets, nextSheet, layoutOverride);
  };

  const handleLayoutChange = (nextLayout: SheetLayoutMode | 'auto') => {
    setLayoutOverride(nextLayout);
    rebuildPreview(sheets, selectedSheet, nextLayout);
  };

  const handleMappingChange = (field: keyof ColumnMapping, colIdx: number) => {
    if (!activeSheet) return;
    const updatedSheets = sheets.map(s =>
      s.name === activeSheet.name
        ? { ...s, mapping: { ...s.mapping, [field]: colIdx } }
        : s
    );
    setSheets(updatedSheets);
    rebuildPreview(updatedSheets, selectedSheet, layoutOverride, {
      ...activeSheet.mapping,
      [field]: colIdx,
    });
  };

  const handleHeaderRowChange = (newHeaderRowIdx: number) => {
    if (!activeSheet) return;
    const rebuilt = buildSheetData(activeSheet.name, activeSheet.allRows, newHeaderRowIdx);
    if (!rebuilt) return;
    const updatedSheets = sheets.map(s => (s.name === activeSheet.name ? rebuilt : s));
    setSheets(updatedSheets);
    rebuildPreview(updatedSheets, selectedSheet, layoutOverride, rebuilt.mapping);
  };

  const updateRow = (rowId: string, patch: Partial<ParsedPreviewRow>) => {
    setPreviewRows(prev =>
      prev.map(r => (r.rowId === rowId ? { ...r, ...patch } : r))
    );
  };

  const selectedRows = previewRows.filter(r => r.selected);
  const validSelected = selectedRows.filter(r => r.name.trim() && r.date && r.amountInr > 0);
  const invalidSelectedCount = selectedRows.length - validSelected.length;

  const { assetCount, assetTotalInr, expenseCount, expenseTotalInr, recurringExpenseCount, topCategories } =
    useMemo(() => {
      let assets = 0;
      let assetSum = 0;
      let expenses = 0;
      let expenseSum = 0;
      let recurring = 0;
      const catCounts = new Map<string, number>();

      for (const r of validSelected) {
        const cat = r.category.trim() || 'Other';
        catCounts.set(cat, (catCounts.get(cat) ?? 0) + 1);
        if (r.kind === 'asset') {
          assets++;
          assetSum += r.amountInr;
        } else {
          expenses++;
          expenseSum += r.amountInr;
          if (r.isRecurring) recurring++;
        }
      }

      const sortedCats = [...catCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5);

      return {
        assetCount: assets,
        assetTotalInr: assetSum,
        expenseCount: expenses,
        expenseTotalInr: expenseSum,
        recurringExpenseCount: recurring,
        topCategories: sortedCats,
      };
    }, [validSelected]);

  const handleImport = async () => {
    if (validSelected.length === 0) return;
    setImporting(true);
    setParseError('');
    try {
      const assets = validSelected
        .filter(r => r.kind === 'asset')
        .map(r => ({
          name: r.name.trim(),
          category: r.category.trim() || 'Other',
          type: r.txType,
          date: r.date,
          amount: Math.round(r.amountInr * 100),
          note: r.note || null,
          stock_name: r.stockName || null,
          shares: r.shares,
          price_per_share: r.pricePerShareInr ? Math.round(r.pricePerShareInr * 100) : null,
        }));

      const expenses = validSelected
        .filter(r => r.kind === 'expense')
        .map(r => ({
          title: r.name.trim(),
          category: r.category.trim() || 'Other',
          amount: Math.round(r.amountInr * 100),
          date: r.date,
          is_recurring: r.isRecurring,
          frequency: r.isRecurring ? r.frequency ?? 'monthly' : null,
          note: r.note || null,
        }));

      const res = await importExcel({ assets, expenses });
      setResultMsg(
        `Confirmed & sent ${res.transactionsAdded} asset entries (${res.investmentsCreated} new holdings) and ${res.expensesAdded} expenses.`
      );
      window.dispatchEvent(new CustomEvent('portfolio-refresh-sidebar'));
      onImported();
      setTimeout(() => {
        setResultMsg('');
        onClose();
      }, 1200);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Failed to import Excel rows.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Import from Excel / CSV" width="max-w-5xl">
      <div className="space-y-4 max-h-[80vh] overflow-y-auto pr-1">
        {/* Upload & Sample Template Dropzone */}
        <div
          onDragOver={e => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-dashed transition-colors ${
            dragging
              ? 'bg-primary/5 border-primary'
              : 'bg-fill/70 border-divider'
          }`}
        >
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-lg bg-surface border border-divider text-text shrink-0">
              <FileSpreadsheet size={18} />
            </div>
            <div>
              <p className="text-xs font-semibold text-text">
                {parsing
                  ? `Auto-fetching entries from ${fileName}...`
                  : fileName
                  ? `Loaded: ${fileName}`
                  : 'Drop any Excel (.xlsx, .xls) or CSV file here, or upload'}
              </p>
              <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                Automatically detects sheets, headers, assets, crypto, categories, dates, and expenses for you to review, confirm, and send.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={downloadSampleExcelTemplate}
              className="btn text-xs gap-1.5"
              disabled={parsing || importing}
            >
              <Download size={13} />
              <span>Sample Excel</span>
            </button>
            <label className="btn btn-primary text-xs gap-1.5 cursor-pointer">
              <Upload size={13} />
              <span>{fileName ? 'Choose another' : 'Upload File'}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.xlsm,.xlsb,.ods,.csv"
                className="hidden"
                onChange={handleFileChange}
                disabled={parsing || importing}
              />
            </label>
          </div>
        </div>

        {parseError && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-negative text-xs flex items-center gap-2">
            <AlertTriangle size={14} className="shrink-0" />
            <span>{parseError}</span>
          </div>
        )}

        {resultMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-positive text-xs flex items-center gap-2">
            <Check size={14} className="shrink-0" />
            <span>{resultMsg}</span>
          </div>
        )}

        {/* Auto-Fetched Summary Banner */}
        {sheets.length > 0 && activeSheet && (
          <div className="p-3.5 rounded-xl border border-divider bg-surface space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Sparkles size={14} className="text-primary shrink-0" />
                <span className="font-semibold text-text">
                  Auto-fetched {previewRows.length} {previewRows.length === 1 ? 'entry' : 'entries'}
                </span>
                <span className="text-muted">
                  from {sheets.length} {sheets.length === 1 ? 'sheet' : 'sheets'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => setShowMappingControls(v => !v)}
                className="btn text-[11px] py-1 px-2.5 gap-1.5"
              >
                <SlidersHorizontal size={12} />
                <span>Adjust Columns</span>
                {showMappingControls || previewRows.length === 0 ? (
                  <ChevronUp size={12} />
                ) : (
                  <ChevronDown size={12} />
                )}
              </button>
            </div>

            {previewRows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {assetCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-emerald-500/10 text-positive border border-emerald-500/20 font-medium">
                    Assets: <strong>{assetCount}</strong> ({formatINR(Math.round(assetTotalInr * 100))})
                  </span>
                )}
                {expenseCount > 0 && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 font-medium">
                    Expenses: <strong>{expenseCount}</strong> ({formatINR(Math.round(expenseTotalInr * 100))})
                    {recurringExpenseCount > 0 && ` · ${recurringExpenseCount} recurring`}
                  </span>
                )}
                {topCategories.map(([cat, count]) => (
                  <span
                    key={cat}
                    className="px-2 py-0.5 rounded-md bg-fill text-muted border border-divider"
                  >
                    {cat} ({count})
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Sheet / Layout / Column Override Controls */}
        {sheets.length > 0 && activeSheet && (showMappingControls || previewRows.length === 0) && (
          <div className="space-y-3 p-3.5 rounded-xl border border-divider bg-surface">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <label className="block text-[11px] font-medium text-muted mb-1">Sheet</label>
                <select
                  className="select text-xs py-1.5"
                  value={selectedSheet}
                  onChange={e => handleSheetChange(e.target.value)}
                >
                  {sheets.length > 1 && <option value="__ALL__">All Sheets ({sheets.length})</option>}
                  {sheets.map(s => (
                    <option key={s.name} value={s.name}>
                      {s.name} ({s.rawRows.length} rows)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-muted mb-1">Sheet Layout</label>
                <select
                  className="select text-xs py-1.5"
                  value={layoutOverride}
                  onChange={e => handleLayoutChange(e.target.value as SheetLayoutMode | 'auto')}
                >
                  <option value="auto">
                    Auto-detect ({activeSheet.detectedLayout === 'pivot' ? 'Dates Across Columns' : 'Row per Entry'})
                  </option>
                  <option value="rows">Row per Entry</option>
                  <option value="pivot">Dates Across Columns (Matrix)</option>
                </select>
              </div>

              {selectedSheet !== '__ALL__' && activeSheet.allRows.length > 1 && (
                <div>
                  <label className="block text-[11px] font-medium text-muted mb-1">Header Row</label>
                  <select
                    className="select text-xs py-1.5"
                    value={activeSheet.headerRowIndex}
                    onChange={e => handleHeaderRowChange(Number(e.target.value))}
                  >
                    {activeSheet.allRows.slice(0, 25).map((row, idx) => {
                      const nonEmpty = row.filter(
                        c => c !== null && c !== undefined && String(c).trim() !== ''
                      ).length;
                      const previewCell = row.find(
                        c => c !== null && c !== undefined && String(c).trim() !== ''
                      );
                      const snippet = previewCell ? String(previewCell).trim().slice(0, 18) : 'empty';
                      return (
                        <option key={idx} value={idx}>
                          Row {idx + 1} ({nonEmpty} cols: {snippet})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              {selectedSheet !== '__ALL__' && (
                <>
                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">Name Column</label>
                    <select
                      className="select text-xs py-1.5"
                      value={activeSheet.mapping.nameCol}
                      onChange={e => handleMappingChange('nameCol', Number(e.target.value))}
                    >
                      <option value={-1}>— None —</option>
                      {activeSheet.headers.map((h, i) => (
                        <option key={i} value={i}>{h}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">Asset / Expense Col</label>
                    <select
                      className="select text-xs py-1.5"
                      value={activeSheet.mapping.kindCol}
                      onChange={e => handleMappingChange('kindCol', Number(e.target.value))}
                    >
                      <option value={-1}>Auto-infer</option>
                      {activeSheet.headers.map((h, i) => (
                        <option key={i} value={i}>{h}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-medium text-muted mb-1">Category Col</label>
                    <select
                      className="select text-xs py-1.5"
                      value={activeSheet.mapping.categoryCol}
                      onChange={e => handleMappingChange('categoryCol', Number(e.target.value))}
                    >
                      <option value={-1}>Auto-infer</option>
                      {activeSheet.headers.map((h, i) => (
                        <option key={i} value={i}>{h}</option>
                      ))}
                    </select>
                  </div>

                  {(layoutOverride === 'rows' ||
                    (layoutOverride === 'auto' && activeSheet.detectedLayout === 'rows')) && (
                    <>
                      <div>
                        <label className="block text-[11px] font-medium text-muted mb-1">Date Column</label>
                        <select
                          className="select text-xs py-1.5"
                          value={activeSheet.mapping.dateCol}
                          onChange={e => handleMappingChange('dateCol', Number(e.target.value))}
                        >
                          <option value={-1}>Today</option>
                          {activeSheet.headers.map((h, i) => (
                            <option key={i} value={i}>{h}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-muted mb-1">
                          Amount / Invested Col
                        </label>
                        <select
                          className="select text-xs py-1.5"
                          value={activeSheet.mapping.amountCol}
                          onChange={e => handleMappingChange('amountCol', Number(e.target.value))}
                        >
                          <option value={-1}>— Pick column —</option>
                          {activeSheet.headers.map((h, i) => (
                            <option key={i} value={i}>{h}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-muted mb-1">
                          Current Value Col (optional)
                        </label>
                        <select
                          className="select text-xs py-1.5"
                          value={activeSheet.mapping.currentValueCol}
                          onChange={e => handleMappingChange('currentValueCol', Number(e.target.value))}
                        >
                          <option value={-1}>— None —</option>
                          {activeSheet.headers.map((h, i) => (
                            <option key={i} value={i}>{h}</option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {/* Fallback when sheets loaded but no rows matched */}
        {sheets.length > 0 && activeSheet && previewRows.length === 0 && (
          <div className="space-y-3 p-3.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/20 text-xs">
            <div className="font-medium text-amber-800 dark:text-amber-300">
              Loaded sheet &ldquo;{activeSheet.name}&rdquo; ({activeSheet.allRows.length} raw rows),
              but couldn&rsquo;t auto-detect entries from header row {activeSheet.headerRowIndex + 1}.
            </div>
            <div className="text-muted">
              Try picking a different <strong>Header Row</strong>, switching <strong>Sheet Layout</strong>{' '}
              between <em>Row per Entry</em> and <em>Dates Across Columns</em>, or manually selecting your{' '}
              <strong>Amount / Invested Col</strong> above. Here are the first raw rows found in this sheet:
            </div>
            {activeSheet.allRows.length > 0 && (() => {
              const previewSlice = activeSheet.allRows.slice(0, 6);
              const maxCols = Math.min(8, Math.max(1, ...previewSlice.map(r => r.length)));
              return (
                <div className="overflow-x-auto rounded-lg border border-divider bg-background">
                  <table className="table-base text-[11px]">
                    <tbody>
                      {previewSlice.map((rawRow, rIdx) => (
                        <tr
                          key={rIdx}
                          className={
                            rIdx === activeSheet.headerRowIndex ? 'bg-primary/10 font-semibold' : ''
                          }
                        >
                          <td className="text-muted font-mono whitespace-nowrap w-14">
                            Row {rIdx + 1}
                          </td>
                          {Array.from({ length: maxCols }).map((_, cIdx) => {
                            const cell = rawRow[cIdx];
                            return (
                              <td key={cIdx} className="max-w-[140px] truncate">
                                {cell === null || cell === undefined || String(cell).trim() === ''
                                  ? '—'
                                  : String(cell).trim()}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            })()}
          </div>
        )}

        {/* Editable Preview Table */}
        {previewRows.length > 0 && (
          <div className="border border-divider rounded-xl overflow-hidden">
            <div className="px-3.5 py-2.5 bg-fill/60 border-b border-divider flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-3">
                <span className="font-semibold text-text">
                  Preview ({previewRows.length} rows detected)
                </span>
                <span className="text-muted">
                  Selected: <strong className="text-text">{assetCount}</strong> assets ·{' '}
                  <strong className="text-text">{expenseCount}</strong> expenses
                </span>
                {invalidSelectedCount > 0 && (
                  <span className="text-amber-600 dark:text-amber-400 font-medium">
                    {invalidSelectedCount} selected row(s) missing date or amount
                  </span>
                )}
              </div>
              <button
                type="button"
                className="text-xs text-muted hover:text-text underline"
                onClick={() => {
                  const allSelected = previewRows.every(r => r.selected);
                  setPreviewRows(prev => prev.map(r => ({ ...r, selected: !allSelected })));
                }}
              >
                {previewRows.every(r => r.selected) ? 'Uncheck all' : 'Check all'}
              </button>
            </div>

            <div className="overflow-x-auto max-h-[340px]">
              <table className="table-base text-xs">
                <thead>
                  <tr>
                    <th className="w-8" />
                    <th>Kind</th>
                    <th>Name / Title</th>
                    <th>Category</th>
                    <th>Type / Recurrence</th>
                    <th>Date</th>
                    <th className="text-right">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {previewRows.map(row => {
                    const needsAttention =
                      row.selected && (!row.date || row.amountInr <= 0 || !row.name.trim());
                    return (
                      <tr
                        key={row.rowId}
                        className={needsAttention ? 'bg-amber-50/70 dark:bg-amber-950/20' : ''}
                      >
                        <td>
                          <input
                            type="checkbox"
                            checked={row.selected}
                            onChange={e => updateRow(row.rowId, { selected: e.target.checked })}
                          />
                        </td>
                        <td>
                          <select
                            className="select py-1 px-1.5 text-xs w-24"
                            value={row.kind}
                            onChange={e => {
                              const nextKind = e.target.value as RowKind;
                              updateRow(row.rowId, {
                                kind: nextKind,
                                category:
                                  nextKind === 'expense'
                                    ? EXPENSE_CATEGORIES.includes(row.category as any)
                                      ? row.category
                                      : 'Other'
                                    : CATEGORIES.includes(row.category as any)
                                    ? row.category
                                    : 'Other',
                              });
                            }}
                          >
                            <option value="asset">Asset</option>
                            <option value="expense">Expense</option>
                          </select>
                        </td>
                        <td>
                          <input
                            className="input py-1 px-2 text-xs min-w-[140px]"
                            value={row.name}
                            onChange={e => updateRow(row.rowId, { name: e.target.value })}
                          />
                        </td>
                        <td>
                          <input
                            list={row.kind === 'asset' ? 'excel-asset-cats' : 'excel-expense-cats'}
                            className="input py-1 px-2 text-xs w-32"
                            value={row.category}
                            onChange={e => updateRow(row.rowId, { category: e.target.value })}
                          />
                        </td>
                        <td>
                          {row.kind === 'asset' ? (
                            <select
                              className="select py-1 px-1.5 text-xs w-32"
                              value={row.txType}
                              onChange={e =>
                                updateRow(row.rowId, {
                                  txType: e.target.value as TransactionType,
                                })
                              }
                            >
                              <option value="add">Add / Invested</option>
                              <option value="value_update">Current Value</option>
                              <option value="withdraw">Withdraw</option>
                            </select>
                          ) : (
                            <select
                              className="select py-1 px-1.5 text-xs w-32"
                              value={row.isRecurring ? row.frequency ?? 'monthly' : 'once'}
                              onChange={e => {
                                const v = e.target.value;
                                if (v === 'once') {
                                  updateRow(row.rowId, {
                                    isRecurring: false,
                                    frequency: null,
                                  });
                                } else {
                                  updateRow(row.rowId, {
                                    isRecurring: true,
                                    frequency: v as ExpenseFrequency,
                                  });
                                }
                              }}
                            >
                              <option value="once">One-time</option>
                              <option value="weekly">Weekly</option>
                              <option value="monthly">Monthly</option>
                              <option value="quarterly">Quarterly</option>
                              <option value="yearly">Yearly</option>
                            </select>
                          )}
                        </td>
                        <td>
                          <input
                            type="date"
                            className={`input py-1 px-1.5 text-xs w-32 ${
                              !row.date ? 'border-amber-500' : ''
                            }`}
                            value={row.date}
                            title={row.rawDate ? `Original cell: "${row.rawDate}"` : undefined}
                            onChange={e => updateRow(row.rowId, { date: e.target.value })}
                          />
                          {row.rawDate && row.rawDate !== row.date && (
                            <div className="text-[10px] text-muted mt-0.5 truncate max-w-[125px]">
                              from "{row.rawDate}"
                            </div>
                          )}
                        </td>
                        <td className="text-right">
                          <input
                            type="number"
                            min="0"
                            step="any"
                            className="input py-1 px-2 text-xs text-right w-28 tabular-nums"
                            value={row.amountInr || ''}
                            onChange={e =>
                              updateRow(row.rowId, {
                                amountInr: parseFloat(e.target.value) || 0,
                              })
                            }
                          />
                          {row.amountInr > 0 && (
                            <div className="text-[10px] text-muted mt-0.5">
                              {formatINR(Math.round(row.amountInr * 100))}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <datalist id="excel-asset-cats">
              {CATEGORIES.map(c => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <datalist id="excel-expense-cats">
              {EXPENSE_CATEGORIES.map(c => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-divider">
          <span className="text-xs text-muted">
            {validSelected.length > 0
              ? `Ready to send ${assetCount} assets & ${expenseCount} expenses. Check rows above to confirm.`
              : 'Existing holdings match by name; new categories like Crypto are created automatically.'}
          </span>
          <div className="flex items-center gap-2">
            <button type="button" className="btn" onClick={onClose} disabled={importing}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary gap-1.5"
              onClick={handleImport}
              disabled={importing || parsing || validSelected.length === 0}
            >
              <Send size={13} />
              <span>
                {importing
                  ? 'Sending...'
                  : `Confirm & Send (${validSelected.length})`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
