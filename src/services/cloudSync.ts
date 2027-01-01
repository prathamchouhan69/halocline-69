import {
  collection,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import { computeBalances } from '../ledger/engine';
import type {
  AuditLogEntry,
  CorrectionRecord,
  FutureMemoRecord,
  JournalLine,
  LedgerControls,
  LedgerState,
  PartyRecord,
  PendingTransferRecord,
  ReconciliationRecord,
  UnreconciledDiffRecord,
  VoucherRecord,
} from '../ledger/types';
import type { LinkedSheetMeta } from './sheetsSync';
import { db, handleFirestoreError, OperationType } from './firebase';

const MAX_BATCH_OPS = 400;
const QUERY_LIMIT = 500;
const ID_SAFE_RE = /[^a-zA-Z0-9_-]/g;

export function sanitizeId(raw: string, fallback = 'item'): string {
  const cleaned = String(raw || '').replace(ID_SAFE_RE, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
  return cleaned || fallback;
}

export function clampStr(val: unknown, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

function hashContent(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(7, '0');
}

export function buildAuditId(_index: number, entry: AuditLogEntry): string {
  const stamp = sanitizeId((entry.timestamp || '').slice(0, 24), 't');
  const sig = hashContent(`${entry.timestamp}|${entry.action}|${entry.promptId}|${entry.voucherId}|${entry.user}|${entry.details}`);
  return sanitizeId(`AUD-${stamp}-${sig}`, `AUD-${sig}`);
}

export function toFirestoreControls(c: LedgerControls) {
  return {
    cashLimit: Number(c.cashLimit) || 0,
    axisLimit: Number(c.axisLimit) || 0,
    ucoLimit: Number(c.ucoLimit) || 0,
    dailyCloseRequired: Boolean(c.dailyCloseRequired),
    lastVoucherSeq: Math.max(0, Number(c.lastVoucherSeq) || 0),
    lastJournalSeq: Math.max(0, Number(c.lastJournalSeq) || 0),
    lastPromptSeq: Math.max(0, Number(c.lastPromptSeq) || 0),
    lastTransferSeq: Math.max(0, Number(c.lastTransferSeq) || 0),
    lastDiffSeq: Math.max(0, Number(c.lastDiffSeq) || 0),
    lastRecSeq: Math.max(0, Number(c.lastRecSeq) || 0),
    lastCorrectionSeq: Math.max(0, Number(c.lastCorrectionSeq) || 0),
    lastReconcileDate: clampStr(c.lastReconcileDate, 32),
    dashboardRefreshedAt: clampStr(c.dashboardRefreshedAt, 64),
    openingDate: clampStr(c.openingDate, 16),
  };
}

export function toFirestoreLinkedSheet(meta: LinkedSheetMeta) {
  return {
    spreadsheetId: clampStr(meta.spreadsheetId, 128),
    title: clampStr(meta.title, 200),
    spreadsheetUrl: clampStr(meta.spreadsheetUrl, 500),
    lastSyncedAt: clampStr(meta.lastSyncedAt, 64),
  };
}

export function toFirestoreParty(ownerId: string, p: PartyRecord) {
  const partyCode = sanitizeId(p.partyCode, 'P');
  const out: Record<string, unknown> = {
    ownerId,
    partyCode,
    mnemonic: clampStr(p.mnemonic || partyCode, 64),
    canonicalName: clampStr(p.canonicalName || partyCode, 120),
    aliases: (Array.isArray(p.aliases) ? p.aliases : []).slice(0, 20).map((a) => clampStr(a, 80)),
    phone: clampStr(p.phone, 32),
    type: p.type === 'Debtor' || p.type === 'Creditor' || p.type === 'Both' ? p.type : 'Both',
    status: p.status === 'Settled' ? 'Settled' : 'Active',
    alert: clampStr(p.alert, 300),
    tbdInterest: Boolean(p.tbdInterest),
    notes: clampStr(p.notes, 600),
  };
  if (typeof p.interestRateMonthly === 'number' && Number.isFinite(p.interestRateMonthly)) {
    out.interestRateMonthly = p.interestRateMonthly;
  }
  if (typeof p.dueDay === 'number' && Number.isFinite(p.dueDay)) {
    out.dueDay = p.dueDay;
  }
  return out;
}

export function toFirestoreVoucher(ownerId: string, v: VoucherRecord) {
  const voucherId = sanitizeId(v.voucherId, 'V');
  return {
    ownerId,
    voucherId,
    date: /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : new Date().toISOString().slice(0, 10),
    time: clampStr(v.time || '00:00:00', 16),
    promptId: clampStr(v.promptId, 64),
    mode: v.mode,
    partyCode: clampStr(v.partyCode, 64),
    fromParty: clampStr(v.fromParty, 120),
    toParty: clampStr(v.toParty, 120),
    totalAmount: Number(v.totalAmount) || 0,
    principal: Number(v.principal) || 0,
    interest: Number(v.interest) || 0,
    expense: Number(v.expense) || 0,
    source: clampStr(v.source, 32),
    destination: clampStr(v.destination, 32),
    status: v.status === 'REVERSED' ? 'REVERSED' : 'POSTED',
    aiRemark: clampStr(v.aiRemark, 500),
    userRemark: clampStr(v.userRemark, 500),
    netBefore: Number(v.netBefore) || 0,
    netAfter: Number(v.netAfter) || 0,
    netChange: Number(v.netChange) || 0,
    warning: clampStr(v.warning, 500),
    reversedFlag: Boolean(v.reversedFlag),
    reversalOf: clampStr(v.reversalOf, 64),
    originalVoucherId: clampStr(v.originalVoucherId, 64),
    reference: clampStr(v.reference, 120),
    idempotencyKey: clampStr(v.idempotencyKey || voucherId, 160),
  };
}

export function toFirestoreJournalLine(ownerId: string, j: JournalLine) {
  const journalLineId = sanitizeId(j.journalLineId, 'J');
  return {
    ownerId,
    journalLineId,
    voucherId: clampStr(j.voucherId, 64),
    date: /^\d{4}-\d{2}-\d{2}$/.test(j.date) ? j.date : new Date().toISOString().slice(0, 10),
    time: clampStr(j.time || '00:00:00', 16),
    lineNo: Math.max(1, Number(j.lineNo) || 1),
    accountCode: clampStr(j.accountCode || 'UNKNOWN', 64),
    accountName: clampStr(j.accountName, 120),
    partyCode: clampStr(j.partyCode, 64),
    debit: Math.max(0, Number(j.debit) || 0),
    credit: Math.max(0, Number(j.credit) || 0),
    principal: Number(j.principal) || 0,
    interest: Number(j.interest) || 0,
    expense: Number(j.expense) || 0,
    source: clampStr(j.source, 32),
    destination: clampStr(j.destination, 32),
    remark: clampStr(j.remark, 500),
    status: 'POSTED' as const,
    reversalFlag: Boolean(j.reversalFlag),
    originalJournalLineId: clampStr(j.originalJournalLineId, 64),
    reference: clampStr(j.reference, 120),
  };
}

export function toFirestorePendingTransfer(ownerId: string, t: PendingTransferRecord) {
  return {
    ownerId,
    transferId: sanitizeId(t.transferId, 'PT'),
    date: clampStr(t.date, 16),
    source: clampStr(t.source ?? '', 16),
    destination: clampStr(t.destination ?? '', 16),
    amount: Math.max(0.01, Number(t.amount) || 0.01),
    beneficiary: clampStr(t.beneficiary, 120),
    partyCode: clampStr(t.partyCode ?? '', 64),
    mode: t.mode,
    status: t.status,
    draftVoucherId: clampStr(t.draftVoucherId, 64),
    finalVoucherId: clampStr(t.finalVoucherId, 64),
    remark: clampStr(t.remark, 500),
    rawPrompt: clampStr(t.rawPrompt, 600),
  };
}

export function toFirestoreReconciliation(ownerId: string, r: ReconciliationRecord) {
  return {
    ownerId,
    recId: sanitizeId(r.recId, 'REC'),
    date: clampStr(r.date, 16),
    account: r.account,
    calculatedClosing: Number(r.calculatedClosing) || 0,
    actualClosing: Number(r.actualClosing) || 0,
    difference: Number(r.difference) || 0,
    status: r.status,
    resolutionType: clampStr(r.resolutionType, 64),
    linkedVoucherId: clampStr(r.linkedVoucherId, 64),
    remark: clampStr(r.remark, 500),
  };
}

export function toFirestoreUnreconciledDiff(ownerId: string, d: UnreconciledDiffRecord) {
  return {
    ownerId,
    diffId: sanitizeId(d.diffId, 'DIFF'),
    date: clampStr(d.date, 16),
    account: d.account,
    calculated: Number(d.calculated) || 0,
    actual: Number(d.actual) || 0,
    difference: Number(d.difference) || 0,
    status: d.status,
    reason: clampStr(d.reason, 300),
    linkedVoucherId: clampStr(d.linkedVoucherId, 64),
    notes: clampStr(d.notes, 500),
  };
}

export function toFirestoreFutureMemo(ownerId: string, m: FutureMemoRecord) {
  const out: Record<string, unknown> = {
    ownerId,
    memoId: sanitizeId(m.memoId, 'MEMO'),
    type: m.type,
    party: clampStr(m.party, 120),
    amount: Math.max(0, Number(m.amount) || 0),
    dueDate: clampStr(m.dueDate, 16),
    status: m.status,
    notes: clampStr(m.notes, 600),
  };
  if (m.billingDate) out.billingDate = clampStr(m.billingDate, 16);
  if (m.promotedVoucherId) out.promotedVoucherId = clampStr(m.promotedVoucherId, 64);
  return out;
}

export function toFirestoreCorrection(ownerId: string, c: CorrectionRecord) {
  return {
    ownerId,
    correctionId: sanitizeId(c.correctionId, 'COR'),
    originalVoucherId: clampStr(c.originalVoucherId, 64),
    reversalVoucherId: clampStr(c.reversalVoucherId, 64),
    newVoucherId: clampStr(c.newVoucherId, 64),
    reason: clampStr(c.reason, 500),
    timestamp: clampStr(c.timestamp, 64),
    user: clampStr(c.user || 'owner', 120),
  };
}

export function toFirestoreAuditEntry(ownerId: string, auditId: string, a: AuditLogEntry) {
  return {
    ownerId,
    auditId,
    timestamp: clampStr(a.timestamp, 64),
    action: clampStr(a.action, 80),
    promptId: clampStr(a.promptId, 64),
    voucherId: clampStr(a.voucherId, 64),
    user: clampStr(a.user || 'owner', 120),
    details: clampStr(a.details, 1000),
  };
}

export function isStarterUntouchedState(state: LedgerState): boolean {
  return (
    state.vouchers.length === 1 &&
    state.vouchers[0]?.mode === 'OPENING' &&
    state.pendingTransfers.length === 0 &&
    state.reconciliations.length === 0 &&
    state.corrections.length === 0
  );
}

// Tracks last pushed/pulled doc JSON per user session to minimize Firestore writes.
const lastSnapshotByUid = new Map<string, Map<string, string>>();

function getUidCache(uid: string): Map<string, string> {
  let cache = lastSnapshotByUid.get(uid);
  if (!cache) {
    cache = new Map<string, string>();
    lastSnapshotByUid.set(uid, cache);
  }
  return cache;
}

export function clearCloudCache(uid?: string): void {
  if (uid) lastSnapshotByUid.delete(uid);
  else lastSnapshotByUid.clear();
}

export interface CloudWorkspaceMeta {
  exists: boolean;
  linkedSheet: LinkedSheetMeta | null;
  updatedAtIso: string | null;
}

export async function fetchCloudWorkspaceMeta(uid: string): Promise<CloudWorkspaceMeta> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) {
      return { exists: false, linkedSheet: null, updatedAtIso: null };
    }
    const data = snap.data() as Record<string, unknown>;
    const ls = data.linkedSheet as LinkedSheetMeta | undefined;
    const ts = data.updatedAt as { toDate?: () => Date } | undefined;
    return {
      exists: true,
      linkedSheet:
        ls && typeof ls.spreadsheetId === 'string'
          ? {
              spreadsheetId: ls.spreadsheetId,
              title: ls.title || 'Linked Sheet',
              spreadsheetUrl: ls.spreadsheetUrl || '',
              lastSyncedAt: ls.lastSyncedAt || '',
            }
          : null,
      updatedAtIso: ts?.toDate ? ts.toDate().toISOString() : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

interface PendingOp {
  apply: (batch: WriteBatch) => void;
  cacheKey: string;
  cacheValue: string | null;
}

async function commitOps(ops: PendingOp[], uid: string, path: string): Promise<void> {
  const cache = getUidCache(uid);
  for (let i = 0; i < ops.length; i += MAX_BATCH_OPS) {
    const chunk = ops.slice(i, i + MAX_BATCH_OPS);
    const batch = writeBatch(db);
    for (const op of chunk) op.apply(batch);
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
    for (const op of chunk) {
      if (op.cacheValue === null) cache.delete(op.cacheKey);
      else cache.set(op.cacheKey, op.cacheValue);
    }
  }
}

export async function pushLedgerToCloud(
  uid: string,
  state: LedgerState,
  linkedSheet: LinkedSheetMeta | null,
  options?: { isReset?: boolean },
): Promise<{ writtenDocs: number; syncedAt: string }> {
  const cache = getUidCache(uid);
  const existingMeta = await fetchCloudWorkspaceMeta(uid);
  const workspaceExists = existingMeta.exists;

  // On explicit reset, wipe cached diff knowledge and delete old subcollection docs first
  if (options?.isReset && workspaceExists) {
    await deleteAllSubcollections(uid);
    cache.clear();
  }

  const ops: PendingOp[] = [];
  const rootRef = doc(db, 'users', uid);
  const rootPayloadBase: Record<string, unknown> = {
    ownerId: uid,
    controls: toFirestoreControls(state.controls),
    categories: (Array.isArray(state.categories) ? state.categories : []).slice(0, 40).map((c) => clampStr(c, 80)),
    schemaVersion: 1,
  };
  const rootDigest = JSON.stringify({ ...rootPayloadBase, linkedSheet: linkedSheet ? toFirestoreLinkedSheet(linkedSheet) : null });

  if (!workspaceExists || options?.isReset) {
    const createData: Record<string, unknown> = {
      ...rootPayloadBase,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (linkedSheet) createData.linkedSheet = toFirestoreLinkedSheet(linkedSheet);
    ops.push({
      apply: (b) => b.set(rootRef, createData),
      cacheKey: `root`,
      cacheValue: rootDigest,
    });
  } else if (cache.get('root') !== rootDigest) {
    const updateData: Record<string, unknown> = {
      controls: rootPayloadBase.controls,
      categories: rootPayloadBase.categories,
      updatedAt: serverTimestamp(),
      linkedSheet: linkedSheet ? toFirestoreLinkedSheet(linkedSheet) : deleteField(),
    };
    ops.push({
      apply: (b) => b.update(rootRef, updateData),
      cacheKey: `root`,
      cacheValue: rootDigest,
    });
  }

  const queueCollection = (
    subName: string,
    items: Array<{ id: string; data: Record<string, unknown>; immutable?: boolean; allowedUpdateKeys?: string[] }>,
  ) => {
    for (const item of items) {
      const cacheKey = `${subName}/${item.id}`;
      const digest = JSON.stringify(item.data);
      const prevDigest = cache.get(cacheKey);
      if (prevDigest === digest) continue;

      const ref = doc(db, 'users', uid, subName, item.id);
      if (!prevDigest) {
        const createPayload = item.immutable
          ? { ...item.data, createdAt: serverTimestamp() }
          : { ...item.data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
        ops.push({
          apply: (b) => b.set(ref, createPayload),
          cacheKey,
          cacheValue: digest,
        });
      } else if (!item.immutable && item.allowedUpdateKeys) {
        const patch: Record<string, unknown> = { updatedAt: serverTimestamp() };
        for (const key of item.allowedUpdateKeys) {
          if (key in item.data) patch[key] = item.data[key];
        }
        ops.push({
          apply: (b) => b.update(ref, patch),
          cacheKey,
          cacheValue: digest,
        });
      }
    }
  };

  queueCollection(
    'parties',
    state.parties.map((p) => {
      const data = toFirestoreParty(uid, p);
      return {
        id: data.partyCode as string,
        data,
        allowedUpdateKeys: [
          'mnemonic', 'canonicalName', 'aliases', 'phone', 'type', 'status',
          'alert', 'tbdInterest', 'notes', 'interestRateMonthly', 'dueDay',
        ],
      };
    }),
  );

  queueCollection(
    'vouchers',
    state.vouchers.map((v) => {
      const data = toFirestoreVoucher(uid, v);
      return {
        id: data.voucherId as string,
        data,
        allowedUpdateKeys: ['status', 'reversedFlag'],
      };
    }),
  );

  queueCollection(
    'journal',
    state.journal.map((j) => {
      const data = toFirestoreJournalLine(uid, j);
      return { id: data.journalLineId as string, data, immutable: true };
    }),
  );

  queueCollection(
    'pendingTransfers',
    state.pendingTransfers.map((t) => {
      const data = toFirestorePendingTransfer(uid, t);
      return {
        id: data.transferId as string,
        data,
        allowedUpdateKeys: ['status', 'finalVoucherId', 'remark'],
      };
    }),
  );

  queueCollection(
    'reconciliations',
    state.reconciliations.map((r) => {
      const data = toFirestoreReconciliation(uid, r);
      return {
        id: data.recId as string,
        data,
        allowedUpdateKeys: ['status', 'resolutionType', 'linkedVoucherId', 'remark'],
      };
    }),
  );

  queueCollection(
    'unreconciled',
    state.unreconciled.map((d) => {
      const data = toFirestoreUnreconciledDiff(uid, d);
      return {
        id: data.diffId as string,
        data,
        allowedUpdateKeys: ['status', 'reason', 'linkedVoucherId', 'notes'],
      };
    }),
  );

  queueCollection(
    'futureMemos',
    state.futureMemos.map((m) => {
      const data = toFirestoreFutureMemo(uid, m);
      return {
        id: data.memoId as string,
        data,
        allowedUpdateKeys: ['status', 'promotedVoucherId', 'notes'],
      };
    }),
  );

  queueCollection(
    'corrections',
    state.corrections.map((c) => {
      const data = toFirestoreCorrection(uid, c);
      return { id: data.correctionId as string, data, immutable: true };
    }),
  );

  queueCollection(
    'auditLog',
    state.auditLog.map((a, idx) => {
      const auditId = buildAuditId(idx, a);
      const data = toFirestoreAuditEntry(uid, auditId, a);
      return { id: auditId, data, immutable: true };
    }),
  );

  if (ops.length > 0) {
    if ((!workspaceExists || options?.isReset) && ops.length > MAX_BATCH_OPS) {
      await commitOps([ops[0]], uid, `users/${uid}`);
      await commitOps(ops.slice(1), uid, `users/${uid}`);
    } else {
      await commitOps(ops, uid, `users/${uid}`);
    }
  }

  return {
    writtenDocs: ops.length,
    syncedAt: new Date().toISOString(),
  };
}

const SUBCOLLECTIONS = [
  'parties',
  'vouchers',
  'journal',
  'pendingTransfers',
  'reconciliations',
  'unreconciled',
  'futureMemos',
  'corrections',
  'auditLog',
] as const;

async function loadAllDocs(uid: string, sub: (typeof SUBCOLLECTIONS)[number]): Promise<Array<{ id: string; data: Record<string, unknown>; ref: QueryDocumentSnapshot['ref'] }>> {
  const path = `users/${uid}/${sub}`;
  const out: Array<{ id: string; data: Record<string, unknown>; ref: QueryDocumentSnapshot['ref'] }> = [];
  let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  try {
    for (let page = 0; page < 50; page++) {
      const q: Query<DocumentData> = cursor
        ? query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), startAfter(cursor), limit(QUERY_LIMIT))
        : query(collection(db, 'users', uid, sub), where('ownerId', '==', uid), limit(QUERY_LIMIT));
      const snap: QuerySnapshot<DocumentData> = await getDocs(q);
      for (const d of snap.docs) {
        out.push({ id: d.id, data: d.data() as Record<string, unknown>, ref: d.ref });
      }
      if (snap.docs.length < QUERY_LIMIT) break;
      cursor = snap.docs[snap.docs.length - 1];
    }
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function deleteAllSubcollections(uid: string): Promise<void> {
  const ops: PendingOp[] = [];
  for (const sub of SUBCOLLECTIONS) {
    const docs = await loadAllDocs(uid, sub);
    for (const d of docs) {
      ops.push({
        apply: (b) => b.delete(d.ref),
        cacheKey: `${sub}/${d.id}`,
        cacheValue: null,
      });
    }
  }
  if (ops.length > 0) {
    await commitOps(ops, uid, `users/${uid}`);
  }
}

export async function pullLedgerFromCloud(
  uid: string,
  fallbackState: LedgerState,
): Promise<{
  state: LedgerState;
  linkedSheet: LinkedSheetMeta | null;
  summary: string;
} | null> {
  const rootPath = `users/${uid}`;
  let rootSnap;
  try {
    rootSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, rootPath);
  }
  if (!rootSnap.exists()) return null;

  const rootData = rootSnap.data() as Record<string, unknown>;
  const loadSub = (sub: (typeof SUBCOLLECTIONS)[number]) => loadAllDocs(uid, sub);

  const [
    partyDocs,
    voucherDocs,
    journalDocs,
    pendingDocs,
    recDocs,
    diffDocs,
    memoDocs,
    correctionDocs,
    auditDocs,
  ] = await Promise.all(SUBCOLLECTIONS.map(loadSub));

  const parties: PartyRecord[] = partyDocs
    .map(({ data: r }) => ({
      partyCode: String(r.partyCode || ''),
      mnemonic: String(r.mnemonic || ''),
      canonicalName: String(r.canonicalName || ''),
      aliases: Array.isArray(r.aliases) ? r.aliases.map(String) : [],
      phone: String(r.phone || ''),
      type: (r.type === 'Debtor' || r.type === 'Creditor' || r.type === 'Both' ? r.type : 'Both') as PartyRecord['type'],
      status: (r.status === 'Settled' ? 'Settled' : 'Active') as PartyRecord['status'],
      alert: String(r.alert || ''),
      tbdInterest: Boolean(r.tbdInterest),
      notes: String(r.notes || ''),
      ...(typeof r.interestRateMonthly === 'number' ? { interestRateMonthly: r.interestRateMonthly } : {}),
      ...(typeof r.dueDay === 'number' ? { dueDay: r.dueDay } : {}),
    }))
    .sort((a, b) => a.partyCode.localeCompare(b.partyCode));

  const vouchers: VoucherRecord[] = voucherDocs
    .map(({ data: r }) => ({
      voucherId: String(r.voucherId || ''),
      date: String(r.date || ''),
      time: String(r.time || '00:00:00'),
      promptId: String(r.promptId || ''),
      mode: String(r.mode || 'R') as VoucherRecord['mode'],
      partyCode: String(r.partyCode || ''),
      fromParty: String(r.fromParty || ''),
      toParty: String(r.toParty || ''),
      totalAmount: Number(r.totalAmount) || 0,
      principal: Number(r.principal) || 0,
      interest: Number(r.interest) || 0,
      expense: Number(r.expense) || 0,
      source: String(r.source || ''),
      destination: String(r.destination || ''),
      status: (r.status === 'REVERSED' ? 'REVERSED' : 'POSTED') as VoucherRecord['status'],
      aiRemark: String(r.aiRemark || ''),
      userRemark: String(r.userRemark || ''),
      netBefore: Number(r.netBefore) || 0,
      netAfter: Number(r.netAfter) || 0,
      netChange: Number(r.netChange) || 0,
      warning: String(r.warning || ''),
      reversedFlag: Boolean(r.reversedFlag),
      reversalOf: String(r.reversalOf || ''),
      originalVoucherId: String(r.originalVoucherId || ''),
      reference: String(r.reference || ''),
      idempotencyKey: String(r.idempotencyKey || r.voucherId || ''),
    }))
    .sort((a, b) => a.voucherId.localeCompare(b.voucherId));

  const journal: JournalLine[] = journalDocs
    .map(({ data: r }) => ({
      journalLineId: String(r.journalLineId || ''),
      voucherId: String(r.voucherId || ''),
      date: String(r.date || ''),
      time: String(r.time || '00:00:00'),
      lineNo: Number(r.lineNo) || 1,
      accountCode: String(r.accountCode || ''),
      accountName: String(r.accountName || ''),
      partyCode: String(r.partyCode || ''),
      debit: Number(r.debit) || 0,
      credit: Number(r.credit) || 0,
      principal: Number(r.principal) || 0,
      interest: Number(r.interest) || 0,
      expense: Number(r.expense) || 0,
      source: String(r.source || ''),
      destination: String(r.destination || ''),
      remark: String(r.remark || ''),
      status: 'POSTED' as const,
      reversalFlag: Boolean(r.reversalFlag),
      originalJournalLineId: String(r.originalJournalLineId || ''),
      reference: String(r.reference || ''),
    }))
    .sort((a, b) => a.journalLineId.localeCompare(b.journalLineId));

  const pendingTransfers: PendingTransferRecord[] = pendingDocs.map(({ data: r }) => ({
    transferId: String(r.transferId || ''),
    date: String(r.date || ''),
    source: (r.source === 'CASH' || r.source === 'AXIS' || r.source === 'UCO' ? r.source : null),
    destination: (r.destination === 'CASH' || r.destination === 'AXIS' || r.destination === 'UCO' ? r.destination : null),
    amount: Number(r.amount) || 0,
    beneficiary: String(r.beneficiary || ''),
    partyCode: r.partyCode ? String(r.partyCode) : null,
    mode: (r.mode === 'R' || r.mode === 'G' || r.mode === 'P' || r.mode === 'B' || r.mode === 'T' ? r.mode : 'P'),
    status: (r.status === 'SUCCEEDED' || r.status === 'FAILED' ? r.status : 'PENDING'),
    draftVoucherId: String(r.draftVoucherId || ''),
    finalVoucherId: String(r.finalVoucherId || ''),
    remark: String(r.remark || ''),
    rawPrompt: String(r.rawPrompt || ''),
  }));

  const reconciliations: ReconciliationRecord[] = recDocs.map(({ data: r }) => ({
    recId: String(r.recId || ''),
    date: String(r.date || ''),
    account: (r.account === 'CASH' || r.account === 'AXIS' || r.account === 'UCO' ? r.account : 'CASH'),
    calculatedClosing: Number(r.calculatedClosing) || 0,
    actualClosing: Number(r.actualClosing) || 0,
    difference: Number(r.difference) || 0,
    status: (r.status === 'UNRECONCILED' ? 'UNRECONCILED' : 'RECONCILED'),
    resolutionType: String(r.resolutionType || ''),
    linkedVoucherId: String(r.linkedVoucherId || ''),
    remark: String(r.remark || ''),
  }));

  const unreconciled: UnreconciledDiffRecord[] = diffDocs.map(({ data: r }) => ({
    diffId: String(r.diffId || ''),
    date: String(r.date || ''),
    account: (r.account === 'CASH' || r.account === 'AXIS' || r.account === 'UCO' ? r.account : 'CASH'),
    calculated: Number(r.calculated) || 0,
    actual: Number(r.actual) || 0,
    difference: Number(r.difference) || 0,
    status: (r.status === 'RESOLVED' ? 'RESOLVED' : 'UNRESOLVED'),
    reason: String(r.reason || ''),
    linkedVoucherId: String(r.linkedVoucherId || ''),
    notes: String(r.notes || ''),
  }));

  const futureMemos: FutureMemoRecord[] = memoDocs.map(({ data: r }) => ({
    memoId: String(r.memoId || ''),
    type: (r.type === 'OFF_LEDGER_CONTINGENT' ? 'OFF_LEDGER_CONTINGENT' : 'FUTURE_DUE'),
    party: String(r.party || ''),
    amount: Number(r.amount) || 0,
    dueDate: String(r.dueDate || ''),
    ...(r.billingDate ? { billingDate: String(r.billingDate) } : {}),
    status: (r.status === 'PROMOTED' ? 'PROMOTED' : 'MEMO_ONLY'),
    ...(r.promotedVoucherId ? { promotedVoucherId: String(r.promotedVoucherId) } : {}),
    notes: String(r.notes || ''),
  }));

  const corrections: CorrectionRecord[] = correctionDocs.map(({ data: r }) => ({
    correctionId: String(r.correctionId || ''),
    originalVoucherId: String(r.originalVoucherId || ''),
    reversalVoucherId: String(r.reversalVoucherId || ''),
    newVoucherId: String(r.newVoucherId || ''),
    reason: String(r.reason || ''),
    timestamp: String(r.timestamp || ''),
    user: String(r.user || 'owner'),
  }));

  const auditLog: AuditLogEntry[] = auditDocs
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(({ data: r }) => ({
      timestamp: String(r.timestamp || ''),
      action: String(r.action || ''),
      promptId: String(r.promptId || ''),
      voucherId: String(r.voucherId || ''),
      user: String(r.user || 'owner'),
      details: String(r.details || ''),
    }));

  const rawControls = (rootData.controls || {}) as Partial<LedgerControls>;
  const linkedSheetRaw = rootData.linkedSheet as LinkedSheetMeta | undefined;
  const linkedSheet: LinkedSheetMeta | null =
    linkedSheetRaw && typeof linkedSheetRaw.spreadsheetId === 'string'
      ? {
          spreadsheetId: linkedSheetRaw.spreadsheetId,
          title: linkedSheetRaw.title || 'Linked Sheet',
          spreadsheetUrl: linkedSheetRaw.spreadsheetUrl || '',
          lastSyncedAt: linkedSheetRaw.lastSyncedAt || '',
        }
      : null;

  const nextState: LedgerState = {
    ...fallbackState,
    parties: parties.length ? parties : fallbackState.parties,
    categories: Array.isArray(rootData.categories) ? rootData.categories.map(String) : fallbackState.categories,
    vouchers,
    journal,
    pendingTransfers,
    reconciliations,
    unreconciled,
    futureMemos,
    corrections,
    auditLog,
    controls: {
      ...fallbackState.controls,
      ...rawControls,
    },
    postedIdempotencyKeys: vouchers.map((v) => v.idempotencyKey).filter(Boolean),
  };

  const bal = computeBalances(nextState);
  if (!bal.isBalanced) {
    throw new Error(`Cloud ledger is out of balance (DR ${bal.totalJournalDebit} vs CR ${bal.totalJournalCredit}). Local copy kept unchanged.`);
  }

  // Prime in-memory diff cache so subsequent pushes only write changed docs
  const cache = getUidCache(uid);
  cache.clear();
  cache.set(
    'root',
    JSON.stringify({
      ownerId: uid,
      controls: toFirestoreControls(nextState.controls),
      categories: nextState.categories.slice(0, 40).map((c) => clampStr(c, 80)),
      schemaVersion: 1,
      linkedSheet: linkedSheet ? toFirestoreLinkedSheet(linkedSheet) : null,
    }),
  );
  nextState.parties.forEach((p) => {
    const d = toFirestoreParty(uid, p);
    cache.set(`parties/${d.partyCode as string}`, JSON.stringify(d));
  });
  nextState.vouchers.forEach((v) => {
    const d = toFirestoreVoucher(uid, v);
    cache.set(`vouchers/${d.voucherId as string}`, JSON.stringify(d));
  });
  nextState.journal.forEach((j) => {
    const d = toFirestoreJournalLine(uid, j);
    cache.set(`journal/${d.journalLineId as string}`, JSON.stringify(d));
  });
  nextState.pendingTransfers.forEach((t) => {
    const d = toFirestorePendingTransfer(uid, t);
    cache.set(`pendingTransfers/${d.transferId as string}`, JSON.stringify(d));
  });
  nextState.reconciliations.forEach((r) => {
    const d = toFirestoreReconciliation(uid, r);
    cache.set(`reconciliations/${d.recId as string}`, JSON.stringify(d));
  });
  nextState.unreconciled.forEach((d) => {
    const fd = toFirestoreUnreconciledDiff(uid, d);
    cache.set(`unreconciled/${fd.diffId as string}`, JSON.stringify(fd));
  });
  nextState.futureMemos.forEach((m) => {
    const fd = toFirestoreFutureMemo(uid, m);
    cache.set(`futureMemos/${fd.memoId as string}`, JSON.stringify(fd));
  });
  nextState.corrections.forEach((c) => {
    const fd = toFirestoreCorrection(uid, c);
    cache.set(`corrections/${fd.correctionId as string}`, JSON.stringify(fd));
  });
  nextState.auditLog.forEach((a, idx) => {
    const auditId = buildAuditId(idx, a);
    cache.set(`auditLog/${auditId}`, JSON.stringify(toFirestoreAuditEntry(uid, auditId, a)));
  });

  return {
    state: nextState,
    linkedSheet,
    summary: `Loaded ${vouchers.length} vouchers, ${journal.length} journal lines, and ${nextState.parties.length} parties from Cloud.`,
  };
}
