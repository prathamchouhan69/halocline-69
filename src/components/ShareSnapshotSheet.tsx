import { formatINR } from '../ledger/engine';
import type { LedgerBalances } from '../ledger/types';
import { trackEvent } from '../lib/analytics';
import { useTheme } from '../theme/ThemeProvider';
import { BottomSheet, Button, useToast } from './ui';
import { Mark } from './Mark';

export function ShareSnapshotSheet({
  open,
  onClose,
  balances,
  asOfDate,
}: {
  open: boolean;
  onClose: () => void;
  balances: LedgerBalances;
  asOfDate: string;
}) {
  const { profile } = useTheme();
  const { toast } = useToast();

  const shareText = [
    `${profile.displayName} — Ledger Snapshot (${asOfDate})`,
    `• Net position (incl. confirmed int.): ${formatINR(balances.netInclConfirmedInterest)}`,
    `• Liquid (Cash + Bank): ${formatINR(balances.totalLiquid)}`,
    `• Owed to you (Debtors): ${formatINR(balances.debtorsPrincipal)}`,
    `• You owe (Creditors): ${formatINR(balances.creditorsPrincipal)}`,
    `• Confirmed interest rec.: ${formatINR(balances.confirmedInterestReceivable)}`,
    balances.isBalanced ? 'Status: Balanced double-entry' : 'Status: Needs check',
  ].join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      trackEvent('share_card_copied');
      toast('Snapshot copied — ready to paste anywhere.');
    } catch {
      toast('Could not access clipboard on this device.', 'error');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator === 'undefined' || !navigator.share) {
      await handleCopy();
      return;
    }
    try {
      await navigator.share({ title: `${profile.displayName} — Snapshot`, text: shareText });
      trackEvent('share_card_copied');
    } catch {
      // User dismissed native share sheet
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Share snapshot"
      subtitle="Clean summary card without exposing individual names"
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <div className="rounded-3xl border border-signal-accent/35 bg-linear-to-br from-signal-hero via-signal-panel to-signal-raised p-5">
          <p className="text-xs font-semibold text-signal-accent">
            {profile.avatarEmoji ? `${profile.avatarEmoji} ` : ''}{profile.displayName} · {asOfDate}
          </p>
          <p className="mt-2 font-mono tabular-nums text-3xl font-bold text-signal-ink">
            {formatINR(balances.netInclConfirmedInterest)}
          </p>
          <p className="mt-0.5 text-xs text-signal-muted">Net position including confirmed interest</p>
          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-signal-line pt-3 text-xs">
            <div>
              <span className="block text-signal-muted">Liquid</span>
              <span className="font-mono tabular-nums font-semibold text-signal-ink">{formatINR(balances.totalLiquid)}</span>
            </div>
            <div>
              <span className="block text-signal-muted">Owed to you</span>
              <span className="font-mono tabular-nums font-semibold text-signal-ink">{formatINR(balances.debtorsPrincipal)}</span>
            </div>
            <div>
              <span className="block text-signal-muted">You owe</span>
              <span className="font-mono tabular-nums font-semibold text-signal-ink">{formatINR(balances.creditorsPrincipal)}</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="secondary" haptic onClick={() => void handleCopy()}>
            <Mark name="copy" className="size-4" />
            Copy text
          </Button>
          <Button type="button" variant="primary" haptic onClick={() => void handleNativeShare()}>
            <Mark name="share" className="size-4" />
            Share card
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}
