import { useState } from 'react';
import { Check, Copy, Download, Search } from './Mark';
import { GS_MODULES_A } from '../vault/gsModulesA';
import { GS_MODULES_B } from '../vault/gsModulesB';
import { WEB_AND_DOCS } from '../vault/webAndDocs';
import { VaultFile } from '../vault/types';

const ALL_FILES: VaultFile[] = [...GS_MODULES_A, ...GS_MODULES_B, ...WEB_AND_DOCS];

function triggerDownload(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ScriptVaultView() {
  const [selectedId, setSelectedId] = useState(ALL_FILES[0].id);
  const [category, setCategory] = useState<'all' | VaultFile['category']>('all');
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState(false);

  const visibleFiles = ALL_FILES.filter((f) => {
    if (category !== 'all' && f.category !== category) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return f.filename.toLowerCase().includes(q) || f.summary.toLowerCase().includes(q);
  });

  const activeFile = ALL_FILES.find((f) => f.id === selectedId) || visibleFiles[0] || ALL_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadBundle = () => {
    const bundle = JSON.stringify(
      {
        name: 'ṚTA by KARM Google Apps Script Bundle',
        fileCount: ALL_FILES.length,
        files: ALL_FILES.map((f) => ({ filename: f.filename, category: f.category, content: f.code })),
      },
      null,
      2,
    );
    triggerDownload('RTA_by_KARM_AppsScript_Bundle.json', bundle);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Google Apps Script Code Vault</h2>
          <p className="text-sm text-slate-500 mt-0.5">
            All 17 .gs modules, 3 mobile Web App HTML files, deployment checklist, and troubleshooting notes.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadBundle}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Download All ({ALL_FILES.length})
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter files..."
              aria-label="Filter Apps Script files"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(['all', 'Apps Script (.gs)', 'Web App (.html)', 'Docs'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                  category === cat ? 'bg-signal-accent text-signal-action font-semibold' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat === 'all' ? 'All' : cat}
              </button>
            ))}
          </div>
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
            {visibleFiles.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  setSelectedId(f.id);
                  setCopied(false);
                }}
                className={`w-full text-left py-2.5 px-2.5 rounded-md transition-colors cursor-pointer ${
                  activeFile.id === f.id ? 'bg-signal-cyan/10 text-signal-cyan' : 'hover:bg-slate-50 text-slate-800'
                }`}
              >
                <div className="text-xs font-mono font-semibold">{f.filename}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{f.summary}</div>
              </button>
            ))}
          </div>
        </aside>

        <section className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 px-4 py-3 border-b border-slate-200 bg-slate-50">
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-mono font-semibold text-slate-900">{activeFile.filename}</h3>
              <p className="text-xs text-slate-500 mt-0.5">{activeFile.summary}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-signal-cyan" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => triggerDownload(activeFile.filename, activeFile.code)}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-100 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </div>
          <pre className="p-4 text-xs font-mono [font-variant-ligatures:none] leading-relaxed text-slate-100 bg-slate-950 overflow-x-auto max-h-[600px] overflow-y-auto">
            <code>{activeFile.code}</code>
          </pre>
        </section>
      </div>
    </div>
  );
}
