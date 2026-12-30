import { useState } from 'react';
import { ArrowUpRight, Plus, Search } from './Mark';
import {
  addParty,
  computeBalances,
  DateRange,
  filterByDateRange,
  formatINR,
  round2,
  summarizeJournalRange,
} from '../ledger/engine';
import { FutureMemoRecord, LedgerState, PartyRecord, VoucherDraft } from '../ledger/types';
import { DateRangeFilter } from './DateRangeFilter';

interface PartiesViewProps {
  state: LedgerState;
  onStateChange: (next: LedgerState) => void;
  onPromoteDraft: (draft: VoucherDraft) => void;
  initialSection?: 'parties' | 'memos';
}

type SubTab = 'parties' | 'journal' | 'vouchers' | 'memos' | 'audit';

export function PartiesView({ state, onStateChange, onPromoteDraft, initialSection = 'parties' }: PartiesViewProps) {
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
  const [formError, setFormError] = useState<string | null>(null);

  // Inline TBD interest resolution state
  const [showTbdForm, setShowTbdForm] = useState(false);
  const [tbdAmount, setTbdAmount] = useState('');
  const [tbdTreatment, setTbdTreatment] = useState<'ACCRUE_EQUITY' | 'ACCRUE_INCOME'>('ACCRUE_EQUITY');
  const [tbdNote, setTbdNote] = useState('');
  const [tbdError, setTbdError] = useState<string | null>(null);
  const [ledgerDateRange, setLedgerDateRange] = useState<DateRange>({ from: '', to: '' });

  const b = computeBalances(state);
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
    setFormError(null);
    setShowAdd(false);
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
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-lg bg-[#0f5132] text-white text-xs font-semibold hover:bg-[#0c4128] whitespace-nowrap shrink-0 cursor-pointer"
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
              <div className="flex items-end gap-2">
                <button type="submit" className="min-h-[40px] px-4 py-2 rounded-lg bg-[#0f5132] text-white text-sm font-semibold cursor-pointer">Save Party</button>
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
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:border-[#0f5132] focus:outline-none"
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
                          setShowTbdForm(false);
                          setTbdError(null);
                        }}
                        className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                          selectedPartyCode === p.partyCode ? 'bg-emerald-50/50' : ''
                        }`}
                      >
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{p.canonicalName}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {p.partyCode} · {p.mnemonic} · {p.type}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                          {p.principalReceivable > 0 ? formatINR(p.principalReceivable) : '₹0'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-red-700">
                          {p.principalPayable > 0 ? formatINR(p.principalPayable) : '₹0'}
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
                            formatINR(p.interestReceivable)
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
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedPartyCode(null);
                      setShowTbdForm(false);
                    }}
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Close
                  </button>
                </div>
                {selectedParty.notes && (
                  <p className="text-xs text-slate-600 mt-3">{selectedParty.notes}</p>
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
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#0f5132] text-white text-xs font-semibold hover:bg-[#0c4128] whitespace-nowrap shrink-0 cursor-pointer"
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
                              className="mt-0.5 accent-[#0f5132]"
                            />
                            <span>Opening Equity (prior-period pending interest → DR INT_REC / CR OBE_INT)</span>
                          </label>
                          <label className="flex items-start gap-2 text-xs text-slate-800 cursor-pointer">
                            <input
                              type="radio"
                              name="tbd-treatment"
                              checked={tbdTreatment === 'ACCRUE_INCOME'}
                              onChange={() => setTbdTreatment('ACCRUE_INCOME')}
                              className="mt-0.5 accent-[#0f5132]"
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
                            placeholder="e.g. Confirmed via call on 29 Dec"
                            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                        </div>
                        {tbdError && <p className="text-xs text-red-700 font-medium">{tbdError}</p>}
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="submit"
                            className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#0f5132] text-white text-xs font-semibold hover:bg-[#0c4128] inline-flex items-center gap-1.5 cursor-pointer"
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
                          {l.debit > 0 && <div className="text-emerald-700">DR {formatINR(l.debit)}</div>}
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
                      <td className={`py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${v.netChange < 0 ? 'text-red-700' : v.netChange > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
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

      {subTab === 'memos' && (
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
                  <span className="text-xs font-mono font-semibold text-emerald-700">
                    Promoted · {m.promotedVoucherId}
                  </span>
                ) : (
                  <>
                    <span className="text-[11px] text-slate-500">Never auto-posts</span>
                    <button
                      type="button"
                      onClick={() => handlePromoteMemo(m)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#0f5132] text-white text-xs font-semibold hover:bg-[#0c4128] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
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
      )}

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
