import { useEffect, useRef, useState } from 'react';
import { formatINR } from '../ledger/engine';
import { formatPartyWhatsAppText, type PartyStatement } from '../ledger/extras';
import { Check, Copy, Printer, X } from './Mark';

interface StatementModalProps {
  statement: PartyStatement | null;
  onClose: () => void;
}

export function StatementModal({ statement, onClose }: StatementModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (statement && !dialog.open) {
      setCopied(false);
      dialog.showModal();
      closeRef.current?.focus();
    } else if (!statement && dialog.open) {
      dialog.close();
    }
  }, [statement]);

  if (!statement) {
    return <dialog ref={dialogRef} className="hidden" aria-hidden="true" />;
  }

  const whatsappText = formatPartyWhatsAppText(statement);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(whatsappText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="statement-modal-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="ledger-skin printable-statement-dialog m-auto w-[calc(100%-2rem)] max-w-3xl rounded-2xl border border-signal-line bg-signal-panel p-0 text-signal-ink shadow-2xl shadow-black/70 backdrop:bg-signal-base/85 max-h-[90vh] overflow-y-auto"
    >
      <div className="no-print flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 bg-slate-50">
        <div className="min-w-0 flex-1">
          <h2 id="statement-modal-title" className="text-base font-semibold text-slate-900 truncate">
            Statement — {statement.party.canonicalName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Copy WhatsApp-ready summary or print / save as PDF.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer whitespace-nowrap"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-signal-cyan" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy WhatsApp'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close statement dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <article className="printable-statement-sheet p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">ṚTA by KARM (ऋत) · Account Statement</p>
            <h3 className="text-xl font-semibold text-slate-900 mt-1">{statement.party.canonicalName}</h3>
            <p className="text-xs font-mono text-slate-500 mt-0.5">
              {statement.party.partyCode} · {statement.party.mnemonic} · {statement.party.type}
              {statement.party.phone ? ` · ${statement.party.phone}` : ''}
            </p>
          </div>
          <div className="text-xs font-mono text-slate-500 sm:text-right">
            <div>Generated: {statement.generatedDate}</div>
            <div>
              Period: {statement.range.from || 'Opening'} → {statement.range.to || 'Latest'}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-slate-500">Principal Receivable</div>
            <div className="text-base font-mono font-semibold text-slate-900 mt-1 tabular-nums">
              {formatINR(statement.party.principalReceivable)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-slate-500">Principal Payable</div>
            <div className="text-base font-mono font-semibold text-red-700 mt-1 tabular-nums">
              {formatINR(statement.party.principalPayable)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-slate-500">Pending Interest</div>
            <div className={`text-base font-mono font-semibold mt-1 tabular-nums ${statement.party.tbdInterest ? 'text-amber-700' : 'text-slate-900'}`}>
              {statement.party.tbdInterest ? 'TBD (₹0)' : formatINR(statement.party.interestReceivable)}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-slate-500">Interest Payable</div>
            <div className="text-base font-mono font-semibold text-slate-900 mt-1 tabular-nums">
              {formatINR(statement.party.interestPayable)}
            </div>
          </div>
        </div>

        <div>
          <h4 className="text-xs font-semibold text-slate-700 mb-2">
            Posted Journal Lines ({statement.lines.length})
          </h4>
          {statement.lines.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 border border-dashed border-slate-200 rounded-lg text-center">
              No posted ledger lines in this period.
            </p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="py-2 px-3 text-left font-medium">Date</th>
                    <th className="py-2 px-3 text-left font-medium">Voucher</th>
                    <th className="py-2 px-3 text-left font-medium">Particulars</th>
                    <th className="py-2 px-3 text-right font-medium">Debit</th>
                    <th className="py-2 px-3 text-right font-medium">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {statement.lines.map((line) => (
                    <tr key={line.journalLineId}>
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{line.date}</td>
                      <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">{line.voucherId}</td>
                      <td className="py-2 px-3 text-slate-800">{line.remark}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {line.debit > 0 ? formatINR(line.debit) : '—'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {line.credit > 0 ? formatINR(line.credit) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50 font-semibold">
                    <td colSpan={3} className="py-2 px-3 text-slate-700">Period Totals</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINR(statement.totalDebit)}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">{formatINR(statement.totalCredit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        <div className="no-print">
          <label htmlFor="wa-preview" className="block text-xs font-semibold text-slate-700 mb-1.5">
            WhatsApp-Ready Summary Preview
          </label>
          <textarea
            id="wa-preview"
            readOnly
            rows={7}
            value={whatsappText}
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-mono text-slate-800"
          />
        </div>
      </article>
    </dialog>
  );
}
