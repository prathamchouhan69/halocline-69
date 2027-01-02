import { useMemo } from 'react';
import { formatINR } from '../ledger/engine';
import {
  addDaysIso,
  buildInterestReminderDraft,
  formatReminderTiming,
  type MonthlyReminderAlert,
  type ReminderPrefs,
} from '../ledger/reminders';
import type { LedgerBalances, LedgerState, VoucherDraft } from '../ledger/types';
import { getCopy } from '../lib/i18n';
import { useTheme } from '../theme/ThemeProvider';
import { BottomSheet, Button, useToast } from './ui';
import { Mark } from './Mark';

const shortDateFmt = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function showDate(isoDate: string): string {
  const parsed = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) ? shortDateFmt.format(parsed) : isoDate;
}

const LEAD_OPTIONS: Array<0 | 1 | 3 | 7> = [0, 1, 3, 7];

type Props = {
  open: boolean;
  onClose: () => void;
  state: LedgerState;
  balances: LedgerBalances;
  todayIso: string;
  prefs: ReminderPrefs;
  active: MonthlyReminderAlert[];
  upcoming: MonthlyReminderAlert[];
  hiddenCount: number;
  onUpdatePrefs: (next: ReminderPrefs) => void;
  onReviewDraft: (draft: VoucherDraft) => void;
  onOpenMemos: () => void;
  onGenerateNextMemos: () => number;
};

export function RemindersDrawer({
  open,
  onClose,
  state,
  balances,
  todayIso,
  prefs,
  active,
  upcoming,
  hiddenCount,
  onUpdatePrefs,
  onReviewDraft,
  onOpenMemos,
  onGenerateNextMemos,
}: Props) {
  const { lang } = useTheme();
  const copy = getCopy(lang);
  const isHi = lang === 'hi';
  const { toast } = useToast();

  const browserSupported = typeof window !== 'undefined' && typeof Notification !== 'undefined';
  const permission = browserSupported ? Notification.permission : 'unsupported';

  const nextSnoozeDate = useMemo(() => addDaysIso(todayIso, 1), [todayIso]);

  const handleSnooze = (alert: MonthlyReminderAlert) => {
    onUpdatePrefs({
      ...prefs,
      snoozedUntil: {
        ...prefs.snoozedUntil,
        [alert.id]: nextSnoozeDate,
      },
    });
    toast(
      isHi
        ? `${alert.partyName} को 1 दिन के लिए टाला गया`
        : `Snoozed ${alert.partyName} until ${showDate(nextSnoozeDate)}`,
      'info',
    );
  };

  const handleDismiss = (alert: MonthlyReminderAlert) => {
    onUpdatePrefs({
      ...prefs,
      dismissedKeys: {
        ...prefs.dismissedKeys,
        [alert.id]: todayIso,
      },
    });
    toast(
      isHi
        ? `${alert.partyName} का रिमाइंडर हटाया गया`
        : `Dismissed ${alert.partyName} reminder`,
      'info',
    );
  };

  const handleRestoreHidden = () => {
    onUpdatePrefs({
      ...prefs,
      snoozedUntil: {},
      dismissedKeys: {},
    });
    toast(
      isHi ? 'सभी छिपे हुए रिमाइंडर वापस आ गए' : 'Restored hidden reminders',
      'success',
    );
  };

  const handleReview = (alert: MonthlyReminderAlert, settlement: 'PAID_CASH' | 'ACCRUED') => {
    const draft = buildInterestReminderDraft(alert, state, settlement);
    if (!draft) {
      toast(
        isHi ? 'इस आइटम के लिए पार्टी खाता नहीं मिला' : 'Party record not found for this reminder',
        'error',
      );
      return;
    }
    onClose();
    onReviewDraft(draft);
  };

  const handleEnableBrowserAlerts = async () => {
    if (!browserSupported) {
      toast(copy.reminders.browserUnsupported, 'info');
      return;
    }
    if (prefs.browserNotifications) {
      onUpdatePrefs({ ...prefs, browserNotifications: false });
      toast(isHi ? 'ब्राउज़र अलर्ट बंद किए गए' : 'Browser alerts turned off', 'info');
      return;
    }
    if (Notification.permission === 'granted') {
      onUpdatePrefs({ ...prefs, browserNotifications: true });
      toast(isHi ? 'ब्राउज़र अलर्ट चालू किए गए' : 'Browser alerts enabled', 'success');
      return;
    }
    if (Notification.permission === 'denied') {
      toast(copy.reminders.browserDenied, 'info');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      if (result === 'granted') {
        onUpdatePrefs({ ...prefs, browserNotifications: true });
        toast(isHi ? 'ब्राउज़र अलर्ट चालू किए गए' : 'Browser alerts enabled', 'success');
      } else {
        onUpdatePrefs({ ...prefs, browserNotifications: false });
        toast(
          result === 'denied' ? copy.reminders.browserDenied : copy.reminders.browserUnsupported,
          'info',
        );
      }
    } catch {
      toast(copy.reminders.browserUnsupported, 'info');
    }
  };

  const handleGenerate = () => {
    const created = onGenerateNextMemos();
    if (created > 0) {
      toast(
        isHi
          ? `${created} नए अगले चक्र के मेमो बनाए गए`
          : `Created ${created} next-cycle memo${created === 1 ? '' : 's'}`,
        'success',
      );
    } else {
      toast(copy.reminders.generateEmpty, 'info');
    }
  };

  const handleCopyWhatsApp = async (alert: MonthlyReminderAlert) => {
    const dueLabel = showDate(alert.dueDate);
    const amountLabel = formatINR(alert.amount);
    const message = isHi
      ? alert.role === 'Payable'
        ? `नमस्ते ${alert.partyName}, ${amountLabel} का ब्याज भुगतान ${dueLabel} को देय है। कृपया विवरण की पुष्टि करें। — ṚTA by KARM`
        : `नमस्ते ${alert.partyName}, ${amountLabel} की ब्याज राशि ${dueLabel} को देय है। कृपया सुविधा अनुसार भुगतान करें। — ṚTA by KARM`
      : alert.role === 'Payable'
        ? `Hello ${alert.partyName}, reminder regarding interest payment of ${amountLabel} due on ${dueLabel}. Please confirm receipt details. — ṚTA by KARM`
        : `Hello ${alert.partyName}, gentle reminder that interest of ${amountLabel} is due on ${dueLabel}. Please share confirmation once paid. — ṚTA by KARM`;
    try {
      await navigator.clipboard.writeText(message);
      toast(
        isHi
          ? `${alert.partyName} के लिए WhatsApp संदेश कॉपी हुआ`
          : `Copied WhatsApp reminder draft for ${alert.partyName}`,
        'success',
      );
    } catch {
      toast(
        isHi ? 'क्लिपबोर्ड पर कॉपी नहीं हो सका' : 'Could not copy to clipboard',
        'error',
      );
    }
  };

  const renderCard = (alert: MonthlyReminderAlert, isUrgent: boolean) => {
    const isOffLedger = alert.kind === 'OFF_LEDGER_DUE';
    const timing = formatReminderTiming(alert.daysUntilDue, isHi);
    const borderClass = isUrgent && !isOffLedger
      ? 'border-signal-amber/55 bg-signal-hero/45'
      : 'border-signal-line bg-signal-base';

    return (
      <article key={alert.id} className={`rounded-2xl border p-3.5 ${borderClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${
                  isOffLedger
                    ? 'border border-signal-line bg-signal-raised text-signal-muted'
                    : isUrgent
                      ? 'bg-signal-amber/20 text-signal-amber'
                      : 'bg-signal-raised text-signal-accent'
                }`}
              >
                <Mark name={isOffLedger ? 'note' : isUrgent ? 'warning' : 'calendar'} className="size-3.5" />
                {timing}
              </span>
              <span className="text-xs text-signal-muted">{showDate(alert.dueDate)}</span>
              {alert.sourceMemoId && (
                <span className="font-mono text-xs text-signal-muted">{alert.sourceMemoId}</span>
              )}
            </div>
            <h3 className="mt-2 font-display text-base font-bold text-signal-ink break-words">
              {alert.partyName}
            </h3>
          </div>
          <div className="text-right">
            <p className="font-mono tabular-nums text-lg font-semibold text-signal-ink">
              {formatINR(alert.amount)}
            </p>
            <p className="text-xs text-signal-muted">
              {isOffLedger
                ? (isHi ? 'ऑफ-लेजर' : 'Off-ledger')
                : alert.role === 'Payable'
                  ? (isHi ? 'देय ब्याज' : 'Payable interest')
                  : (isHi ? 'प्राप्य ब्याज' : 'Receivable interest')}
            </p>
          </div>
        </div>

        <div className="mt-2 space-y-1 text-xs text-signal-muted">
          {isOffLedger ? (
            <>
              <p className="font-medium text-signal-ink">{copy.reminders.offLedgerNote}</p>
              <p>
                {alert.billingDate && !/billing\s+date/i.test(alert.notes)
                  ? `${copy.reminders.billingDate}: ${showDate(alert.billingDate)} · `
                  : ''}
                {alert.notes.replace(/^Off-ledger note \(excluded from net position\)\.\s*/i, '')}
              </p>
            </>
          ) : (
            <>
              {alert.isRecurring && alert.dueDay && alert.rateMonthly ? (
                <p>
                  {isHi
                    ? `हर माह ${alert.dueDay} तारीख · ${alert.rateMonthly}%/माह`
                    : `Day ${alert.dueDay} · ${alert.rateMonthly}%/mo`}
                  {alert.nextCycleDate
                    ? ` · ${copy.reminders.nextCycle}: ${showDate(alert.nextCycleDate)}`
                    : ''}
                </p>
              ) : (
                <p>{alert.notes}</p>
              )}
              {alert.cashAfterPayment !== null && (
                <p className="font-mono tabular-nums text-signal-ink">
                  {copy.reminders.cashAfter}: {formatINR(balances.cash)} → {formatINR(alert.cashAfterPayment)}
                </p>
              )}
            </>
          )}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {isOffLedger ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                onClose();
                onOpenMemos();
              }}
            >
              <Mark name="note" className="size-3.5" />
              {copy.reminders.openMemos}
            </Button>
          ) : (
            <>
              <Button
                type="button"
                size="sm"
                variant="primary"
                haptic
                onClick={() => handleReview(alert, 'PAID_CASH')}
              >
                <Mark name="entry" className="size-3.5" />
                {alert.role === 'Payable' ? copy.reminders.reviewAndPay : copy.reminders.recordReceipt}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => handleReview(alert, 'ACCRUED')}
              >
                {copy.reminders.accrueOnly}
              </Button>
            </>
          )}
          <Button type="button" size="sm" variant="ghost" onClick={() => void handleCopyWhatsApp(alert)}>
            <Mark name="copy" className="size-3.5" />
            <span>{isHi ? 'WhatsApp कॉपी' : 'WhatsApp'}</span>
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => handleSnooze(alert)}>
            {copy.reminders.snooze1d}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => handleDismiss(alert)}>
            {copy.reminders.dismiss}
          </Button>
        </div>
      </article>
    );
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={copy.reminders.title}
      subtitle={copy.reminders.subtitle}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        {!prefs.enabled && (
          <p className="rounded-xl border border-signal-amber/45 bg-signal-hero/40 px-3.5 py-2.5 text-xs text-signal-ink">
            {copy.reminders.pausedNotice}
          </p>
        )}

        <section aria-labelledby="reminders-active-heading" className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 id="reminders-active-heading" className="text-xs font-semibold uppercase tracking-wide text-signal-muted">
              {copy.reminders.dueNow}
            </h3>
            <span className="font-mono text-xs text-signal-muted">{active.length}</span>
          </div>
          {active.length > 0 ? (
            <div className="space-y-3">{active.map((a) => renderCard(a, true))}</div>
          ) : (
            <p className="rounded-2xl border border-dashed border-signal-line bg-signal-base/70 px-4 py-4 text-sm text-signal-muted">
              {copy.reminders.emptyActive}
            </p>
          )}
        </section>

        {upcoming.length > 0 && (
          <section aria-labelledby="reminders-upcoming-heading" className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 id="reminders-upcoming-heading" className="text-xs font-semibold uppercase tracking-wide text-signal-muted">
                {copy.reminders.upcoming}
              </h3>
              <span className="font-mono text-xs text-signal-muted">{upcoming.length}</span>
            </div>
            <div className="space-y-3">{upcoming.map((a) => renderCard(a, false))}</div>
          </section>
        )}

        <section
          aria-labelledby="reminders-settings-heading"
          className="space-y-3 rounded-2xl border border-signal-line bg-signal-base/80 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="reminders-settings-heading" className="text-sm font-semibold text-signal-ink">
              {copy.reminders.settingsTitle}
            </h3>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.enabled}
              onClick={() => onUpdatePrefs({ ...prefs, enabled: !prefs.enabled })}
              className={`min-h-11 rounded-xl border px-3.5 text-xs font-semibold cursor-pointer ${
                prefs.enabled
                  ? 'border-signal-accent/45 bg-signal-raised text-signal-accent'
                  : 'border-signal-line bg-signal-panel text-signal-muted'
              }`}
            >
              {copy.reminders.enableAlerts}: {prefs.enabled ? copy.reminders.on : copy.reminders.off}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-signal-muted">{copy.reminders.leadTime}</span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={copy.reminders.leadTime}>
              {LEAD_OPTIONS.map((days) => {
                const selected = prefs.leadDays === days;
                return (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onUpdatePrefs({ ...prefs, leadDays: days })}
                    className={`min-h-11 min-w-11 rounded-xl border px-3 text-xs font-semibold cursor-pointer ${
                      selected
                        ? 'border-signal-accent bg-signal-accent text-signal-action'
                        : 'border-signal-line bg-signal-panel text-signal-ink hover:bg-signal-raised'
                    }`}
                  >
                    {days === 0 ? (isHi ? 'उसी दिन' : 'Same day') : `${days}d`}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-signal-line pt-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-signal-ink">{copy.reminders.browserAlerts}</p>
              <p className="mt-0.5 text-xs text-signal-muted">{copy.reminders.browserNote}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={prefs.browserNotifications && permission === 'granted' ? 'primary' : 'secondary'}
              disabled={!browserSupported || permission === 'denied'}
              onClick={handleEnableBrowserAlerts}
            >
              <Mark name="bell" className="size-3.5" />
              {!browserSupported
                ? copy.reminders.browserUnsupported
                : permission === 'denied'
                  ? copy.reminders.browserDenied
                  : prefs.browserNotifications && permission === 'granted'
                    ? copy.reminders.browserEnabled
                    : copy.reminders.browserEnable}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-signal-line pt-3">
            <Button type="button" size="sm" variant="secondary" onClick={handleGenerate}>
              <Mark name="calendar" className="size-3.5" />
              {copy.reminders.generateCycle}
            </Button>
            {hiddenCount > 0 && (
              <Button type="button" size="sm" variant="ghost" onClick={handleRestoreHidden}>
                {copy.reminders.restoreHidden} ({hiddenCount})
              </Button>
            )}
          </div>
        </section>

        <p className="text-xs leading-relaxed text-signal-muted">{copy.reminders.reviewNotice}</p>
      </div>
    </BottomSheet>
  );
}
