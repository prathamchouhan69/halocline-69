import { useState } from 'react';
import { ArrowUpRight, Check, Copy, Download, Pencil, Plus, Printer, Search } from './Mark';
import {
  addParty,
  computeBalances,
  DateRange,
  exportSheetCsv,
  filterByDateRange,
  formatINR,
  round2,
  summarizeJournalRange,
  updateParty,
} from '../ledger/engine';
import { buildAccountPassbook, buildPartyStatement, formatPartyWhatsAppText } from '../ledger/extras';
import {
  buildOverdueQueue,
  computePartyMonthlyInterest,
  generateDueInterestMemos,
  getNextDueDate,
} from '../ledger/upgrades';
import { FutureMemoRecord, LedgerState, LiquidAccountCode, PartyRecord, VoucherDraft } from '../ledger/types';
import { trackEvent } from '../lib/analytics';
import { AnimatedINR, useToast } from './ui';
import { DateRangeFilter } from './DateRangeFilter';
import { StatementModal } from './StatementModal';

interface PartiesViewProps {
  state: LedgerState;
  onStateChange: (next: LedgerState) => void;
  onPromoteDraft: (draft: VoucherDraft) => void;
  initialSection?: 'parties' | 'memos';
}

type SubTab = 'parties' | 'passbooks' | 'journal' | 'vouchers' | 'memos' | 'audit';

function downloadCsv(filename: string, csv: string) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function PartiesView({ state, onStateChange, onPromoteDraft, initialSection = 'parties' }: PartiesViewProps) {
  const { toast } = useToast();
  const [subTab, setSubTab] = useState<SubTab>(initialSection);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Active' | 'Settled'>('all');
  const [selectedPartyCode, setSelectedPartyCode] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMnemonic, setNewMnemonic] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newType, setNewType] = useState<'Debtor' | 'Creditor' | 'Both'>('Debtor');
  const [newAliases, setNewAliases] = useState('');
  const [newRate, setNewRate] = useState('');
  const [newDueDay, setNewDueDay] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Edit existing party profile state
  const [editingPartyCode, setEditingPartyCode] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editMnemonic, setEditMnemonic] = useState('');
  const [editType, setEditType] = useState<'Debtor' | 'Creditor' | 'Both'>('Debtor');
  const [editPhone, setEditPhone] = useState('');
  const [editAliases, setEditAliases] = useState('');
  const [editRate, setEditRate] = useState('');
  const [editDueDay, setEditDueDay] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [editSavedMsg, setEditSavedMsg] = useState<string | null>(null);

  // Inline TBD interest resolution state
  const [showTbdForm, setShowTbdForm] = useState(false);
  const [tbdAmount, setTbdAmount] = useState('');
  const [tbdTreatment, setTbdTreatment] = useState<'ACCRUE_EQUITY' | 'ACCRUE_INCOME'>('ACCRUE_EQUITY');
  const [tbdNote, setTbdNote] = useState('');
  const [tbdError, setTbdError] = useState<string | null>(null);
  const [ledgerDateRange, setLedgerDateRange] = useState<DateRange>({ from: '', to: '' });
  const [passbookAccount, setPassbookAccount] = useState<LiquidAccountCode>('CASH');
  const [passbookRange, setPassbookRange] = useState<DateRange>({ from: '', to: '' });
  const [statementOpenFor, setStatementOpenFor] = useState<string | null>(null);
  const [waCopiedFor, setWaCopiedFor] = useState<string | null>(null);
  const [calcPartyCode, setCalcPartyCode] = useState('P0016');
  const [calcPrincipal, setCalcPrincipal] = useState('90000');
  const [calcRate, setCalcRate] = useState('3');
  const [calcDueDay, setCalcDueDay] = useState('2');
  const [memoFeedback, setMemoFeedback] = useState<string | null>(null);
  const [copiedReminderId, setCopiedReminderId] = useState<string | null>(null);

  const b = computeBalances(state);
  const passbook = buildAccountPassbook(state, passbookAccount, passbookRange);
  const activeStatement = statementOpenFor ? buildPartyStatement(state, statementOpenFor, ledgerDateRange) : null;
  const filteredVouchers = filterByDateRange([...state.vouchers].reverse(), ledgerDateRange);
  const filteredJournal = filterByDateRange([...state.journal].reverse(), ledgerDateRange);
  const journalPeriod = summarizeJournalRange(filteredJournal);
  const filteredParties = b.partyBalances.filter((p) => {
    if (statusFilter !== 'all' && p.status !== statusFilter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      p.canonicalName.toLowerCase().includes(q) ||
      p.partyCode.toLowerCase().includes(q) ||
      p.mnemonic.toLowerCase().includes(q) ||
      p.aliases.some((a) => a.toLowerCase().includes(q))
    );
  });

  const selectedParty = selectedPartyCode
    ? b.partyBalances.find((p) => p.partyCode === selectedPartyCode)
    : null;
  const partyLines = selectedParty
    ? state.journal.filter((l) => l.partyCode === selectedParty.partyCode).reverse()
    : [];

  const handleAddParty = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addParty(
      {
        canonicalName: newName,
        mnemonic: newMnemonic,
        phone: newPhone,
        aliases: newAliases,
        type: newType,
        interestRateMonthly: newRate.trim() !== '' ? Number(newRate) : null,
        dueDay: newDueDay.trim() !== '' ? Number(newDueDay) : null,
      },
      state,
    );
    if (!res.ok) {
      setFormError(res.error || 'Could not add party.');
      return;
    }
    onStateChange(res.state);
    setNewName('');
    setNewMnemonic('');
    setNewPhone('');
    setNewAliases('');
    setNewRate('');
    setNewDueDay('');
    setFormError(null);
    setShowAdd(false);
  };

  const startEditParty = (party: PartyRecord) => {
    setEditingPartyCode(party.partyCode);
    setEditName(party.canonicalName);
    setEditMnemonic(party.mnemonic);
    setEditType(party.type);
    setEditPhone(party.phone || '');
    setEditAliases(party.aliases.filter((a) => a.toLowerCase() !== party.canonicalName.toLowerCase()).join(', '));
    setEditRate(party.interestRateMonthly != null ? String(party.interestRateMonthly) : '');
    setEditDueDay(party.dueDay != null ? String(party.dueDay) : '');
    setEditNotes(party.notes || '');
    setEditError(null);
    setEditSavedMsg(null);
    setShowTbdForm(false);
  };

  const handleSaveEditParty = (e: React.FormEvent, partyCode: string) => {
    e.preventDefault();
    const res = updateParty(
      partyCode,
      {
        canonicalName: editName,
        mnemonic: editMnemonic,
        type: editType,
        phone: editPhone,
        aliases: editAliases,
        notes: editNotes,
        interestRateMonthly: editRate.trim() !== '' ? Number(editRate) : null,
        dueDay: editDueDay.trim() !== '' ? Number(editDueDay) : null,
      },
      state,
    );
    if (!res.ok) {
      setEditError(res.error || 'Could not update party.');
      return;
    }
    onStateChange(res.state);
    setEditingPartyCode(null);
    setEditError(null);
    setEditSavedMsg('Party profile saved.');
    setTimeout(() => setEditSavedMsg((prev) => (prev === 'Party profile saved.' ? null : prev)), 2500);
  };

  const handlePromoteMemo = (memo: FutureMemoRecord) => {
    const isBittuInterest = memo.memoId === 'MEMO-0001' || memo.type === 'FUTURE_DUE';
    const bittuParty = state.parties.find((p) => p.partyCode === 'P0016');
    const draft: VoucherDraft = isBittuInterest
      ? {
          draftId: `PROMO-${memo.memoId}`,
          rawPrompt: `Promote ${memo.memoId}: ${memo.party} ₹${memo.amount} due ${memo.dueDate}`,
          mode: 'IP',
          date: memo.dueDate || state.controls.openingDate,
          partyCode: bittuParty?.partyCode || 'P0016',
          partyName: bittuParty?.canonicalName || memo.party,
          fromPartyCode: null,
          toPartyCode: null,
          amount: memo.amount,
          source: null,
          destination: null,
          splits: [
            {
              kind: 'INTEREST',
              amount: memo.amount,
              interestTreatment: 'EXPENSE_ACCRUED',
            },
          ],
          remark: `Promoted memo ${memo.memoId}: ${memo.party} interest due ${memo.dueDate}`,
          voucherModes: ['IP'],
          passThrough: null,
          reference: memo.memoId,
          originalVoucherId: null,
          closeCounts: null,
          netPositionWarning: null,
          missingFields: [],
          sourceMemoId: memo.memoId,
        }
      : {
          draftId: `PROMO-${memo.memoId}`,
          rawPrompt: `Promote ${memo.memoId}: ${memo.party} ₹${memo.amount}`,
          mode: 'B',
          date: state.controls.openingDate,
          partyCode: bittuParty?.partyCode || 'P0016',
          partyName: bittuParty?.canonicalName || 'Bittu',
          fromPartyCode: null,
          toPartyCode: null,
          amount: memo.amount,
          source: 'AXIS',
          destination: null,
          splits: [{ kind: 'PRINCIPAL', amount: memo.amount }],
          remark: `Promoted off-ledger memo ${memo.memoId}: ${memo.party} (${memo.billingDate ? `billing ${memo.billingDate}, ` : ''}due ${memo.dueDate}) — review party/account/amount before posting`,
          voucherModes: ['B'],
          passThrough: null,
          reference: memo.memoId,
          originalVoucherId: null,
          closeCounts: null,
          netPositionWarning: null,
          missingFields: [],
          sourceMemoId: memo.memoId,
        };
    onPromoteDraft(draft);
  };

  const handleSubmitTbd = (e: React.FormEvent, party: PartyRecord) => {
    e.preventDefault();
    const amt = round2(Number(tbdAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setTbdError('Enter a valid positive INR amount.');
      return;
    }
    const draft: VoucherDraft = {
      draftId: `TBD-${party.partyCode}-${Date.now()}`,
      rawPrompt: `Confirm TBD interest for ${party.canonicalName}: ₹${amt} (${tbdTreatment === 'ACCRUE_EQUITY' ? 'Opening Equity' : 'Fresh Income'})`,
      mode: 'I',
      date: state.controls.openingDate,
      partyCode: party.partyCode,
      partyName: party.canonicalName,
      fromPartyCode: null,
      toPartyCode: null,
      amount: amt,
      source: null,
      destination: null,
      splits: [{ kind: 'INTEREST', amount: amt, interestTreatment: tbdTreatment }],
      remark:
        tbdNote.trim() ||
        `Confirmed TBD pending interest for ${party.canonicalName} (${tbdTreatment === 'ACCRUE_EQUITY' ? 'Opening Equity' : 'Fresh Interest Income'})`,
      voucherModes: ['I'],
      passThrough: null,
      reference: `TBD-${party.partyCode}`,
      originalVoucherId: null,
      closeCounts: null,
      netPositionWarning: null,
      missingFields: [],
      resolveTbdPartyCode: party.partyCode,
    };
    setShowTbdForm(false);
    setTbdAmount('');
    setTbdNote('');
    setTbdError(null);
    onPromoteDraft(draft);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {(
            [
              ['parties', 'Parties'],
              ['passbooks', 'Passbooks'],
              ['vouchers', 'Vouchers'],
              ['journal', 'Journal'],
              ['memos', 'Memos'],
              ['audit', 'Audit Log'],
            ] as Array<[SubTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === 'parties' && (
          <button
            type="button"
            onClick={() => {
              setShowAdd((v) => !v);
              setFormError(null);
            }}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Party
          </button>
        )}
      </div>

      {subTab === 'parties' && (
        <>
          {showAdd && (
            <form onSubmit={handleAddParty} className="bg-white border border-slate-300 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label htmlFor="np-name" className="block text-xs font-medium text-slate-600 mb-1">Canonical Name</label>
                <input id="np-name" required value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. Suresh Verma" />
              </div>
              <div>
                <label htmlFor="np-code" className="block text-xs font-medium text-slate-600 mb-1">Short Mnemonic</label>
                <input id="np-code" required value={newMnemonic} onChange={(e) => setNewMnemonic(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase" placeholder="e.g. SURESH" />
              </div>
              <div>
                <label htmlFor="np-type" className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                <select id="np-type" value={newType} onChange={(e) => setNewType(e.target.value as 'Debtor' | 'Creditor' | 'Both')} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white">
                  <option value="Debtor">Debtor</option>
                  <option value="Creditor">Creditor</option>
                  <option value="Both">Both</option>
                </select>
              </div>
              <div>
                <label htmlFor="np-phone" className="block text-xs font-medium text-slate-600 mb-1">Phone (optional)</label>
                <input id="np-phone" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" placeholder="Unique phone check" />
              </div>
              <div>
                <label htmlFor="np-aliases" className="block text-xs font-medium text-slate-600 mb-1">Aliases (comma-separated)</label>
                <input id="np-aliases" value={newAliases} onChange={(e) => setNewAliases(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" placeholder="e.g. suri, verma ji" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="np-rate" className="block text-xs font-medium text-slate-600 mb-1">Rate % / mo</label>
                  <input id="np-rate" type="number" step="0.01" min="0" max="100" value={newRate} onChange={(e) => setNewRate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" placeholder="e.g. 2" />
                </div>
                <div>
                  <label htmlFor="np-due" className="block text-xs font-medium text-slate-600 mb-1">Due Day (1–31)</label>
                  <input id="np-due" type="number" min="1" max="31" value={newDueDay} onChange={(e) => setNewDueDay(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" placeholder="e.g. 5" />
                </div>
              </div>
              <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
                <button type="submit" className="min-h-[40px] px-4 py-2 rounded-lg bg-signal-accent text-signal-action hover:bg-signal-accent-hover text-sm font-semibold cursor-pointer">Save Party</button>
                <button type="button" onClick={() => setShowAdd(false)} className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-600 cursor-pointer">Cancel</button>
              </div>
              {formError && <p className="sm:col-span-2 lg:col-span-3 text-xs text-red-700 font-medium">{formError}</p>}
            </form>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search party name, code, or alias..."
                aria-label="Search parties"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-signal-accent focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              {(['all', 'Active', 'Settled'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    statusFilter === s ? 'bg-white text-slate-900' : 'text-slate-600'
                  }`}
                >
                  {s === 'all' ? 'All' : s}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className={`${selectedParty ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-xl overflow-hidden`}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                      <th className="py-2.5 px-4 text-left font-medium">Party</th>
                      <th className="py-2.5 px-3 text-right font-medium">Prin. Rec.</th>
                      <th className="py-2.5 px-3 text-right font-medium">Prin. Pay.</th>
                      <th className="py-2.5 px-3 text-right font-medium">Pending Int.</th>
                      <th className="py-2.5 px-4 text-left font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredParties.map((p) => (
                      <tr
                        key={p.partyCode}
                        onClick={() => {
                          setSelectedPartyCode(p.partyCode);
                          setEditingPartyCode(null);
                          setEditSavedMsg(null);
                          setShowTbdForm(false);
                          setTbdError(null);
                        }}
                        className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                          selectedPartyCode === p.partyCode ? 'bg-signal-cyan/10' : ''
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{p.canonicalName}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {p.partyCode} · {p.mnemonic} · {p.type}
                            {p.interestRateMonthly != null ? (
                              <>
                                {' · '}
                                <span className="text-slate-700 font-semibold">
                                  {p.interestRateMonthly}%/mo
                                </span>
                                {p.principalReceivable > 0 && (
                                  <span className="text-slate-500">
                                    {' '}
                                    (~{formatINR(computePartyMonthlyInterest(p.principalReceivable, p.interestRateMonthly))}/mo)
                                  </span>
                                )}
                              </>
                            ) : (p.type === 'Debtor' || p.type === 'Both') && p.principalReceivable > 0 ? (
                              <>
                                {' · '}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedPartyCode(p.partyCode);
                                    startEditParty(p);
                                    window.setTimeout(() => document.getElementById('ep-rate')?.focus(), 50);
                                  }}
                                  className="text-signal-accent font-semibold underline decoration-dotted hover:opacity-85 whitespace-nowrap cursor-pointer"
                                >
                                  Set rate
                                </button>
                              </>
                            ) : null}
                            {p.dueDay != null ? ` · Due ${p.dueDay}` : ''}
                          </div>
                          {p.notes && (
                            <div className="mt-0.5 max-w-[38ch] truncate text-xs text-slate-600" title={p.notes}>
                              {p.notes}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                          <AnimatedINR value={p.principalReceivable > 0 ? p.principalReceivable : 0} />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700">
                          <AnimatedINR value={p.principalPayable > 0 ? p.principalPayable : 0} />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {p.tbdInterest ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedPartyCode(p.partyCode);
                                setShowTbdForm(true);
                                setTbdError(null);
                              }}
                              className="text-amber-700 font-semibold underline decoration-dotted hover:text-amber-900 cursor-pointer"
                            >
                              TBD (Resolve)
                            </button>
                          ) : (
                            <AnimatedINR value={p.interestReceivable} />
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-xs">
                          <span className={p.alert === 'OVERDUE' ? 'text-red-700 font-semibold' : p.tbdInterest ? 'text-amber-700 font-medium' : 'text-slate-600'}>
                            {p.status}
                            {p.alert ? ` · ${p.alert}` : ''}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedParty && (
              <aside className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">{selectedParty.canonicalName}</h3>
                    <div className="text-xs font-mono text-slate-500 mt-0.5">
                      {selectedParty.partyCode} · {selectedParty.status}
                      {selectedParty.alert ? ` · ${selectedParty.alert}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {editingPartyCode !== selectedParty.partyCode && (
                      <button
                        type="button"
                        onClick={() => startEditParty(selectedParty)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPartyCode(null);
                        setEditingPartyCode(null);
                        setShowTbdForm(false);
                      }}
                      className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>

                {editSavedMsg && (
                  <p className="mt-3 rounded-lg border border-signal-cyan/40 bg-signal-cyan/10 px-3 py-2 text-xs font-medium text-signal-ink">
                    {editSavedMsg}
                  </p>
                )}

                {editingPartyCode === selectedParty.partyCode ? (
                  <form onSubmit={(e) => handleSaveEditParty(e, selectedParty.partyCode)} className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="ep-name" className="block text-xs font-medium text-slate-600 mb-1">Canonical Name</label>
                        <input id="ep-name" required value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" />
                      </div>
                      <div>
                        <label htmlFor="ep-mnemonic" className="block text-xs font-medium text-slate-600 mb-1">Mnemonic</label>
                        <input id="ep-mnemonic" required value={editMnemonic} onChange={(e) => setEditMnemonic(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono uppercase" />
                      </div>
                      <div>
                        <label htmlFor="ep-type" className="block text-xs font-medium text-slate-600 mb-1">Type</label>
                        <select id="ep-type" value={editType} onChange={(e) => setEditType(e.target.value as 'Debtor' | 'Creditor' | 'Both')} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm">
                          <option value="Debtor">Debtor</option>
                          <option value="Creditor">Creditor</option>
                          <option value="Both">Both</option>
                        </select>
                      </div>
                      <div>
                        <label htmlFor="ep-phone" className="block text-xs font-medium text-slate-600 mb-1">Phone</label>
                        <input id="ep-phone" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono" placeholder="Optional unique phone" />
                      </div>
                      <div>
                        <label htmlFor="ep-rate" className="block text-xs font-medium text-slate-600 mb-1">Interest Rate (% / mo)</label>
                        <input id="ep-rate" type="number" step="0.01" min="0" max="100" value={editRate} onChange={(e) => setEditRate(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono" placeholder="e.g. 2" />
                      </div>
                      <div>
                        <label htmlFor="ep-due" className="block text-xs font-medium text-slate-600 mb-1">Due Day (1–31)</label>
                        <input id="ep-due" type="number" min="1" max="31" value={editDueDay} onChange={(e) => setEditDueDay(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono" placeholder="e.g. 5" />
                      </div>
                    </div>
                    <div>
                      <label htmlFor="ep-aliases" className="block text-xs font-medium text-slate-600 mb-1">Aliases (comma-separated)</label>
                      <input id="ep-aliases" value={editAliases} onChange={(e) => setEditAliases(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm" placeholder="e.g. amit, chacha" />
                    </div>
                    <div>
                      <label htmlFor="ep-notes" className="block text-xs font-medium text-slate-600 mb-1">Notes</label>
                      <textarea id="ep-notes" rows={2} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                    </div>
                    {editError && <p className="text-xs font-medium text-red-700">{editError}</p>}
                    <div className="flex items-center gap-2 pt-1">
                      <button type="submit" className="min-h-[38px] px-4 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover cursor-pointer">
                        Save Changes
                      </button>
                      <button type="button" onClick={() => { setEditingPartyCode(null); setEditError(null); }} className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer">
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500">
                      <span>Phone: {selectedParty.phone || '—'}</span>
                      <span>
                        · Rate:{' '}
                        {selectedParty.interestRateMonthly != null ? (
                          <span className="font-semibold text-slate-800">
                            {selectedParty.interestRateMonthly}%/mo
                            {selectedParty.principalReceivable > 0
                              ? ` (${formatINR(computePartyMonthlyInterest(selectedParty.principalReceivable, selectedParty.interestRateMonthly))}/mo)`
                              : ''}
                          </span>
                        ) : (selectedParty.type === 'Debtor' || selectedParty.type === 'Both') && selectedParty.principalReceivable > 0 ? (
                          <button
                            type="button"
                            onClick={() => {
                              startEditParty(selectedParty);
                              window.setTimeout(() => document.getElementById('ep-rate')?.focus(), 50);
                            }}
                            className="text-signal-accent font-semibold underline decoration-dotted hover:opacity-85 whitespace-nowrap cursor-pointer"
                          >
                            Set rate
                          </button>
                        ) : (
                          '—'
                        )}
                      </span>
                      <span>· Due: {selectedParty.dueDay != null ? `Day ${selectedParty.dueDay}` : '—'}</span>
                    </div>
                    {selectedParty.aliases.length > 0 && (
                      <div className="text-xs text-slate-500">
                        Aliases: <span className="font-mono">{selectedParty.aliases.join(', ')}</span>
                      </div>
                    )}
                    {selectedParty.notes && (
                      <p className="text-xs text-slate-600">{selectedParty.notes}</p>
                    )}
                  </div>
                )}

                {selectedParty.tbdInterest && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-amber-900">Unresolved TBD Interest</div>
                        <div className="text-[11px] text-amber-800">Opens a balanced accrual draft — never auto-posts.</div>
                      </div>
                      {!showTbdForm && (
                        <button
                          type="button"
                          onClick={() => setShowTbdForm(true)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Resolve TBD Interest
                        </button>
                      )}
                    </div>

                    {showTbdForm && (
                      <form onSubmit={(e) => handleSubmitTbd(e, selectedParty)} className="space-y-2.5 pt-2 border-t border-amber-200">
                        <div>
                          <label htmlFor="tbd-amount" className="block text-xs font-medium text-slate-700 mb-1">
                            Confirmed Interest Amount (₹)
                          </label>
                          <input
                            id="tbd-amount"
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            value={tbdAmount}
                            onChange={(e) => setTbdAmount(e.target.value)}
                            placeholder="e.g. 1500"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono"
                          />
                        </div>
                        <fieldset className="space-y-1.5">
                          <legend className="text-xs font-medium text-slate-700 mb-1">Accounting Treatment</legend>
                          <label className="flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="radio"
                              name="tbd-treatment"
                              checked={tbdTreatment === 'ACCRUE_EQUITY'}
                              onChange={() => setTbdTreatment('ACCRUE_EQUITY')}
                              className="mt-0.5 accent-signal-accent"
                            />
                            <span>Opening Equity (prior-period pending interest → DR INT_REC / CR OBE_INT)</span>
                          </label>
                          <label className="flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="radio"
                              name="tbd-treatment"
                              checked={tbdTreatment === 'ACCRUE_INCOME'}
                              onChange={() => setTbdTreatment('ACCRUE_INCOME')}
                              className="mt-0.5 accent-signal-accent"
                            />
                            <span>Fresh Interest Income (earned now → DR INT_REC / CR INT_INC)</span>
                          </label>
                        </fieldset>
                        <div>
                          <label htmlFor="tbd-note" className="block text-xs font-medium text-slate-700 mb-1">
                            Note (optional)
                          </label>
                          <input
                            id="tbd-note"
                            value={tbdNote}
                            onChange={(e) => setTbdNote(e.target.value)}
                            placeholder="e.g. Confirmed via call on 31 Dec"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                        </div>
                        {tbdError && <p className="text-xs text-red-700 font-medium">{tbdError}</p>}
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="submit"
                            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            Open Draft Preview
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowTbdForm(false)}
                            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const stmt = buildPartyStatement(state, selectedParty.partyCode, ledgerDateRange);
                      if (!stmt) return;
                      void navigator.clipboard.writeText(formatPartyWhatsAppText(stmt)).then(() => {
                        setWaCopiedFor(selectedParty.partyCode);
                        setTimeout(() => setWaCopiedFor((prev) => (prev === selectedParty.partyCode ? null : prev)), 1800);
                      });
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    {waCopiedFor === selectedParty.partyCode ? <Check className="w-3.5 h-3.5 text-signal-cyan" /> : <Copy className="w-3.5 h-3.5" />}
                    {waCopiedFor === selectedParty.partyCode ? 'Copied Summary' : 'Copy WhatsApp'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatementOpenFor(selectedParty.partyCode)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Statement
                  </button>
                </div>

                <h4 className="text-xs font-semibold text-slate-700 mt-4 mb-2">Journal History ({partyLines.length} lines)</h4>
                {partyLines.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">No posted Journal rows yet (settled at ₹0 with history retained).</p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                    {partyLines.map((l) => (
                      <div key={l.journalLineId} className="py-2.5 flex justify-between gap-2 text-xs">
                        <div>
                          <div className="font-mono text-slate-500">{l.voucherId} · {l.date}</div>
                          <div className="text-slate-800 mt-0.5">{l.remark}</div>
                        </div>
                        <div className="font-mono tabular-nums text-right shrink-0">
                          {l.debit > 0 && <div className="text-signal-cyan">DR {formatINR(l.debit)}</div>}
                          {l.credit > 0 && <div className="text-red-700">CR {formatINR(l.credit)}</div>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </aside>
            )}
          </div>
        </>
      )}

      {subTab === 'passbooks' && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Account Passbooks</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Running balance derived strictly from posted Journal rows for Cash, Axis, and UCO.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                downloadCsv(
                  `RTA_by_KARM_Passbook_${passbookAccount}.csv`,
                  exportSheetCsv(
                    passbook.entries.map((e) => ({
                      Date: e.date,
                      VoucherID: e.voucherId,
                      Remark: e.remark,
                      MoneyIn_DR: e.debit,
                      MoneyOut_CR: e.credit,
                      RunningBalance: e.runningBalance,
                    })),
                  ),
                )
              }
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                { code: 'CASH', label: 'Cash in Hand', bal: b.cash, limit: state.controls.cashLimit },
                { code: 'AXIS', label: 'Axis Bank', bal: b.axis, limit: state.controls.axisLimit },
                { code: 'UCO', label: 'UCO Bank', bal: b.uco, limit: state.controls.ucoLimit },
              ] as const
            ).map((acct) => {
              const active = passbookAccount === acct.code;
              return (
                <button
                  key={acct.code}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPassbookAccount(acct.code)}
                  className={`rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                    active
                      ? 'border-signal-accent bg-signal-cyan/10'
                      : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-xs font-medium text-slate-500">{acct.label}</div>
                  <div className={`text-lg font-mono font-semibold tabular-nums mt-1 ${acct.bal < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                    <AnimatedINR value={acct.bal} />
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">Limit {formatINR(acct.limit)}</div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1 pb-3 border-b border-slate-100">
            <DateRangeFilter
              range={passbookRange}
              onChange={setPassbookRange}
              anchorDate={state.controls.openingDate}
              idPrefix="passbook"
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
              <span>Open <strong className="text-slate-900"><AnimatedINR value={passbook.openingBalance} /></strong></span>
              <span>In <strong className="text-signal-cyan"><AnimatedINR value={passbook.totalIn} /></strong></span>
              <span>Out <strong className="text-red-700"><AnimatedINR value={passbook.totalOut} /></strong></span>
              <span>Close <strong className="text-slate-900"><AnimatedINR value={passbook.closingBalance} /></strong></span>
            </div>
          </div>

          {passbook.entries.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No {passbookAccount} movements in this date range.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3 text-left font-medium">Date</th>
                    <th className="py-2 px-3 text-left font-medium">Voucher</th>
                    <th className="py-2 px-3 text-left font-medium">Particulars</th>
                    <th className="py-2 px-3 text-right font-medium">In (DR)</th>
                    <th className="py-2 px-3 text-right font-medium">Out (CR)</th>
                    <th className="py-2 pl-3 text-right font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {passbook.entries.map((entry) => (
                    <tr key={entry.journalLineId}>
                      <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 whitespace-nowrap">{entry.date}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-700 whitespace-nowrap">{entry.voucherId}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-800">{entry.remark}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-signal-cyan whitespace-nowrap">
                        {entry.debit > 0 ? formatINR(entry.debit) : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-xs text-red-700 whitespace-nowrap">
                        {entry.credit > 0 ? formatINR(entry.credit) : '—'}
                      </td>
                      <td className={`py-2.5 pl-3 text-right font-mono tabular-nums text-xs font-semibold whitespace-nowrap ${entry.runningBalance < 0 ? 'text-red-700' : 'text-slate-900'}`}>
                        {formatINR(entry.runningBalance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <StatementModal statement={activeStatement} onClose={() => setStatementOpenFor(null)} />

      {subTab === 'vouchers' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <DateRangeFilter
              range={ledgerDateRange}
              onChange={setLedgerDateRange}
              anchorDate={state.controls.openingDate}
              idPrefix="parties-vouchers"
            />
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {filteredVouchers.length} of {state.vouchers.length} vouchers
            </span>
          </div>
          {filteredVouchers.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No vouchers match this date range.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs text-slate-500">
                    <th className="py-2.5 px-4 text-left font-medium">Voucher ID</th>
                    <th className="py-2.5 px-3 text-left font-medium">Mode</th>
                    <th className="py-2.5 px-3 text-left font-medium">Date</th>
                    <th className="py-2.5 px-3 text-right font-medium">Amount</th>
                    <th className="py-2.5 px-3 text-right font-medium">Net Change</th>
                    <th className="py-2.5 px-4 text-left font-medium">Status / Remark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredVouchers.map((v) => (
                    <tr key={v.voucherId}>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-900 whitespace-nowrap">{v.voucherId}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-700">{v.mode}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-500 whitespace-nowrap">{v.date}</td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">{formatINR(v.totalAmount)}</td>
                      <td className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${v.netChange < 0 ? 'text-red-700' : v.netChange > 0 ? 'text-signal-cyan' : 'text-slate-500'}`}>
                        {v.netChange === 0 ? '₹0' : formatINR(v.netChange)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">
                        <span className="font-medium">{v.status}</span> · {v.aiRemark}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'journal' && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <DateRangeFilter
              range={ledgerDateRange}
              onChange={setLedgerDateRange}
              anchorDate={state.controls.openingDate}
              idPrefix="parties-journal"
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums text-slate-600">
              <span>{journalPeriod.count} lines</span>
              <span>DR <strong className="text-slate-900">{formatINR(journalPeriod.totalDebit)}</strong></span>
              <span>CR <strong className="text-slate-900">{formatINR(journalPeriod.totalCredit)}</strong></span>
            </div>
          </div>
          {filteredJournal.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No journal lines match this date range.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                    <th className="py-2.5 px-3 text-left font-medium">Date</th>
                    <th className="py-2.5 px-3 text-left font-medium">Line ID</th>
                    <th className="py-2.5 px-3 text-left font-medium">Voucher</th>
                    <th className="py-2.5 px-3 text-left font-medium">Account</th>
                    <th className="py-2.5 px-3 text-right font-medium">Debit</th>
                    <th className="py-2.5 px-3 text-right font-medium">Credit</th>
                    <th className="py-2.5 px-3 text-left font-medium">Remark</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredJournal.map((l) => (
                    <tr key={l.journalLineId}>
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{l.date}</td>
                      <td className="py-2 px-3 font-mono text-slate-500 whitespace-nowrap">{l.journalLineId}</td>
                      <td className="py-2 px-3 font-mono text-slate-700 whitespace-nowrap">{l.voucherId}</td>
                      <td className="py-2 px-3 text-slate-900">{l.accountName}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">{l.debit > 0 ? formatINR(l.debit) : '—'}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">{l.credit > 0 ? formatINR(l.credit) : '—'}</td>
                      <td className="py-2 px-3 text-slate-600">{l.remark}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subTab === 'memos' && (() => {
        const queue = buildOverdueQueue(b.partyBalances, state.futureMemos, state.controls.openingDate);
        const monthlyAmt = computePartyMonthlyInterest(Number(calcPrincipal), Number(calcRate));
        const selectedCalcParty = b.partyBalances.find((p) => p.partyCode === calcPartyCode);

        const handleGenerateDueMemos = () => {
          const generated = generateDueInterestMemos(state, b.partyBalances, state.controls.openingDate);
          if (generated.length === 0) {
            const msg = 'All parties with monthly rates already have a due memo for their upcoming cycle.';
            setMemoFeedback(msg);
            toast('No new due memos needed right now.', 'info');
            return;
          }
          onStateChange({
            ...state,
            futureMemos: [...generated, ...state.futureMemos],
          });
          const msg = `Added ${generated.length} draft memo${generated.length === 1 ? '' : 's'} (MEMO_ONLY — nothing posted).`;
          setMemoFeedback(msg);
          toast(msg);
        };

        const handleAddCalcMemo = () => {
          if (monthlyAmt <= 0) {
            setMemoFeedback('Enter a valid principal and monthly interest rate first.');
            toast('Enter a valid principal and rate first.', 'error');
            return;
          }
          const dueDayNum = Math.max(1, Math.min(31, Number(calcDueDay) || 1));
          const dueDate = getNextDueDate(state.controls.openingDate, dueDayNum);
          const nextMemoSeq = state.futureMemos.reduce((max, m) => {
            const match = /^MEMO-(\d+)$/i.exec(m.memoId || '');
            return match ? Math.max(max, Number(match[1])) : max;
          }, 0) + 1;
          const memoId = `MEMO-${String(nextMemoSeq).padStart(4, '0')}`;
          const partyName = selectedCalcParty?.canonicalName || 'Interest Memo';
          const newMemo: FutureMemoRecord = {
            memoId,
            type: 'FUTURE_DUE',
            party: partyName,
            amount: monthlyAmt,
            dueDate,
            status: 'MEMO_ONLY',
            notes: `Calculator memo (${calcRate}%/mo on ${formatINR(Number(calcPrincipal))}). Never auto-posts.`,
          };
          onStateChange({
            ...state,
            futureMemos: [newMemo, ...state.futureMemos],
          });
          setMemoFeedback(`Created ${memoId} for ${partyName} (${formatINR(monthlyAmt)} due ${dueDate}).`);
          toast(`Added ${memoId} for ${partyName}`);
        };

        const handleCopyReminder = async (id: string, text: string) => {
          try {
            await navigator.clipboard.writeText(text);
            setCopiedReminderId(id);
            trackEvent('reminder_copied');
            toast('WhatsApp reminder copied!');
            setTimeout(() => setCopiedReminderId((cur) => (cur === id ? null : cur)), 2000);
          } catch {
            setMemoFeedback('Clipboard unavailable — copy from party statement instead.');
            toast('Clipboard unavailable.', 'error');
          }
        };

        return (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Collections &amp; Due Memos</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  All memos and reminders stay off-ledger until you explicitly promote and confirm them.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGenerateDueMemos}
                className="min-h-[38px] rounded-lg bg-signal-accent px-3.5 text-xs font-semibold text-signal-action hover:bg-signal-accent-hover cursor-pointer"
              >
                Generate monthly due memos
              </button>
            </div>

            {memoFeedback && (
              <p role="status" className="rounded-lg border border-signal-cyan/40 bg-slate-50 px-3.5 py-2 text-xs text-slate-800">
                {memoFeedback}
              </p>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">Collection &amp; reminder queue</h3>
                  <span className="text-xs font-mono text-slate-500">{queue.length} items</span>
                </div>
                {queue.length === 0 ? (
                  <p className="text-xs text-slate-500">No overdue parties or upcoming due memos.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {queue.map((item) => (
                      <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-900">{item.title}</div>
                          <div className={`mt-0.5 ${item.urgency === 'high' ? 'text-red-700 font-medium' : item.urgency === 'medium' ? 'text-amber-700 font-medium' : 'text-slate-500'}`}>
                            {item.subtitle}
                          </div>
                        </div>
                        <span className="font-mono font-semibold text-slate-900">{formatINR(item.amount)}</span>
                        <button
                          type="button"
                          onClick={() => void handleCopyReminder(item.id, item.reminderText)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          {copiedReminderId === item.id ? <Check className="w-3.5 h-3.5 text-signal-cyan" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedReminderId === item.id ? 'Copied' : 'Copy WA'}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
                <h3 className="text-sm font-semibold text-slate-900">Monthly interest calculator</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                  <select
                    aria-label="Calculator party"
                    value={calcPartyCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      setCalcPartyCode(code);
                      const found = b.partyBalances.find((p) => p.partyCode === code);
                      if (found) {
                        const base = found.principalPayable > 0 ? found.principalPayable : found.principalReceivable;
                        if (base > 0) setCalcPrincipal(String(base));
                        if (found.interestRateMonthly) setCalcRate(String(found.interestRateMonthly));
                        if (found.dueDay) setCalcDueDay(String(found.dueDay));
                      }
                    }}
                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 sm:col-span-2"
                  >
                    {b.partyBalances.filter((p) => p.status === 'Active').map((p) => (
                      <option key={p.partyCode} value={p.partyCode}>
                        {p.canonicalName} ({p.type})
                      </option>
                    ))}
                  </select>
                  <label className="space-y-1 text-slate-600">
                    <span>Principal (₹)</span>
                    <input
                      type="number"
                      value={calcPrincipal}
                      onChange={(e) => setCalcPrincipal(e.target.value)}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-slate-900"
                    />
                  </label>
                  <label className="space-y-1 text-slate-600">
                    <span>Monthly rate (%)</span>
                    <input
                      type="number"
                      step="0.1"
                      value={calcRate}
                      onChange={(e) => setCalcRate(e.target.value)}
                      className="min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 font-mono text-slate-900"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs">
                  <div>
                    <div className="text-slate-500">Monthly interest</div>
                    <div className="text-base font-mono font-semibold text-slate-900">{formatINR(monthlyAmt)}</div>
                  </div>
                  <div className="text-right font-mono text-slate-600">
                    <div>3 mo: {formatINR(round2(monthlyAmt * 3))}</div>
                    <div>12 mo: {formatINR(round2(monthlyAmt * 12))}</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-600">
                    <span>Due day</span>
                    <input
                      type="number"
                      min="1"
                      max="31"
                      value={calcDueDay}
                      onChange={(e) => setCalcDueDay(e.target.value)}
                      className="min-h-[36px] w-16 rounded-lg border border-slate-300 bg-white px-2 font-mono text-slate-900"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddCalcMemo}
                    className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Add as Due Memo
                  </button>
                </div>
              </section>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {state.futureMemos.map((m) => (
                <div key={m.memoId} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {m.memoId} · {m.type === 'FUTURE_DUE' ? 'Future Due Memo' : 'Off-Ledger Contingent'}
                    </div>
                    <div className="flex items-baseline justify-between gap-2 mt-1">
                      <h3 className="text-base font-semibold text-slate-900">{m.party}</h3>
                      <span className="text-lg font-mono tabular-nums font-semibold text-slate-900">{formatINR(m.amount)}</span>
                    </div>
                    <div className="text-xs text-slate-600 mt-2">
                      {m.billingDate ? `Billing ${m.billingDate} · ` : ''}Due {m.dueDate} ·{' '}
                      {m.status === 'PROMOTED' ? 'Promoted into ledger' : 'Excluded from net position'}
                    </div>
                    <p className="text-xs text-slate-500 mt-2">{m.notes}</p>
                  </div>
                  <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                    {m.status === 'PROMOTED' ? (
                      <span className="text-xs font-mono font-semibold text-signal-cyan">
                        Promoted · {m.promotedVoucherId}
                      </span>
                    ) : (
                      <>
                        <span className="text-[11px] text-slate-500">Never auto-posts</span>
                        <button
                          type="button"
                          onClick={() => handlePromoteMemo(m)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-signal-accent text-signal-action text-xs font-semibold hover:bg-signal-accent-hover inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          Promote to Draft
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {subTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
          {state.auditLog.map((a, idx) => (
            <div key={idx} className="p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono font-semibold text-slate-900">{a.action}</span>
                <span className="font-mono text-slate-400">{a.timestamp}</span>
              </div>
              <div className="text-slate-600 mt-1 font-mono break-all">
                {a.voucherId ? `${a.voucherId} · ` : ''}
                {a.details}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
