import { useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { formatINR } from '../ledger/engine';
import type { LedgerBalances } from '../ledger/types';
import { ACCENT_OPTIONS, AVATAR_CHOICES, useTheme, type ThemeMode } from '../theme/ThemeProvider';
import { trackEvent } from '../lib/analytics';
import { SPRINGS } from '../lib/motion';
import { Avatar, BottomSheet, Button, useToast } from './ui';
import { Mark } from './Mark';

export const ONBOARDED_KEY = 'rta_onboarded_v1';

export function OnboardingFlow({
  open,
  onClose,
  balances,
  onOpenSheets,
}: {
  open: boolean;
  onClose: () => void;
  balances: LedgerBalances;
  onOpenSheets: () => void;
}) {
  const { themeMode, setThemeMode, accent, setAccent, profile, setProfile, resolvedTheme } = useTheme();
  const { toast } = useToast();
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);
  const [nameDraft, setNameDraft] = useState(profile.displayName);

  const finish = (skipped = false) => {
    setProfile({ ...profile, displayName: nameDraft.trim() || 'ṚTA by KARM' });
    try {
      localStorage.setItem(ONBOARDED_KEY, '1');
    } catch {
      // Ignore storage errors
    }
    trackEvent(skipped ? 'onboarding_skipped' : 'onboarding_completed');
    onClose();
    if (!skipped) toast('Workspace personalised — you are ready to begin.');
    setStep(0);
  };

  const modes: Array<{ id: ThemeMode; label: string }> = [
    { id: 'dark', label: 'Night' },
    { id: 'light', label: 'Day' },
    { id: 'classic', label: 'Classic' },
    { id: 'system', label: 'System' },
  ];

  return (
    <BottomSheet
      open={open}
      onClose={() => finish(true)}
      title={step === 0 ? 'Welcome to ṚTA by KARM' : step === 1 ? 'Make it yours' : 'You are all set'}
      subtitle={`Step ${step + 1} of 3 · Skip anytime, guest mode ready`}
      maxWidthClass="max-w-md"
    >
      <div className="mb-4 flex gap-1.5" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? 'bg-signal-accent' : 'bg-signal-track'}`}
          />
        ))}
      </div>

      <AnimatePresence mode="wait">
        {step === 0 && (
          <motion.div
            key="ob-0"
            initial={reduced ? { opacity: 0 } : { opacity: 0, x: 14 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, x: -14 }}
            transition={reduced ? { duration: 0.14 } : SPRINGS.snappy}
            className="space-y-4"
          >
            <div className="rounded-2xl border border-signal-line bg-signal-hero p-4">
              <p className="text-xs font-semibold text-signal-accent">Live snapshot · No signup needed</p>
              <p className="mt-1 font-mono tabular-nums text-3xl font-bold text-signal-ink">
                {formatINR(balances.netInclConfirmedInterest)}
              </p>
              <p className="mt-1 text-xs text-signal-muted">
                Liquid {formatINR(balances.totalLiquid)} · Owed to you {formatINR(balances.debtorsPrincipal)} · You owe {formatINR(balances.creditorsPrincipal)}
              </p>
            </div>
            <ul className="space-y-2.5 text-sm text-signal-muted">
              <li className="flex items-start gap-2.5">
                <Mark name="check" className="mt-0.5 size-4 shrink-0 text-signal-accent" />
                <span>Log money in 3 taps, paste a bank/UPI SMS, or speak it.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Mark name="check" className="mt-0.5 size-4 shrink-0 text-signal-accent" />
                <span>Nothing posts silently — you always review every draft first.</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Mark name="check" className="mt-0.5 size-4 shrink-0 text-signal-accent" />
                <span>Works offline right now as a guest, with optional Google Cloud sync.</span>
              </li>
            </ul>
          </motion.div>
        )}

        {step === 1 && (
          <motion.div
            key="ob-1"
            initial={reduced ? { opacity: 0 } : { opacity: 0, x: 14 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, x: -14 }}
            transition={reduced ? { duration: 0.14 } : SPRINGS.snappy}
            className="space-y-4"
          >
            <div className="flex items-center gap-3">
              <Avatar emoji={profile.avatarEmoji} name={nameDraft || 'K'} size="lg" />
              <div className="min-w-0 flex-1">
                <label htmlFor="ob-name" className="block text-xs font-medium text-signal-muted mb-1">
                  Display name
                </label>
                <input
                  id="ob-name"
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Your name or ledger"
                  className="min-h-11 w-full rounded-xl border border-signal-line bg-signal-base px-3 text-sm text-signal-ink placeholder:text-signal-muted"
                />
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-signal-muted mb-2">Pick an avatar icon</p>
              <div className="flex flex-wrap gap-1.5">
                {AVATAR_CHOICES.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setProfile({ ...profile, avatarEmoji: em })}
                    className={`grid size-11 place-items-center rounded-xl border text-lg cursor-pointer transition-transform motion-safe:active:scale-95 ${
                      profile.avatarEmoji === em
                        ? 'border-signal-accent bg-signal-raised'
                        : 'border-signal-line bg-signal-base hover:bg-signal-raised'
                    }`}
                    aria-label={`Choose avatar ${em}`}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-signal-muted mb-2">Theme</p>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-signal-base p-1 border border-signal-line sm:grid-cols-4">
                {modes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setThemeMode(m.id)}
                    className={`min-h-11 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      themeMode === m.id ? 'bg-signal-accent text-signal-action' : 'text-signal-muted hover:text-signal-ink'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-signal-muted mb-2">Accent colour</p>
              <div className="grid grid-cols-5 gap-2">
                {ACCENT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAccent(opt.id)}
                    className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-xl border text-xs font-medium cursor-pointer ${
                      accent === opt.id ? 'border-signal-accent bg-signal-raised text-signal-ink' : 'border-signal-line text-signal-muted'
                    }`}
                  >
                    <span
                      className="size-4 rounded-full"
                      style={{ backgroundColor: resolvedTheme === 'dark' ? opt.darkSwatch : opt.lightSwatch }}
                    />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div
            key="ob-2"
            initial={reduced ? { opacity: 0 } : { opacity: 0, x: 14 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, x: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, x: -14 }}
            transition={reduced ? { duration: 0.14 } : SPRINGS.snappy}
            className="space-y-4"
          >
            <div className="rounded-2xl border border-signal-line bg-signal-base p-4 text-sm text-signal-muted space-y-2">
              <p className="font-semibold text-signal-ink">How you can back up (optional):</p>
              <p>Stay in local guest mode right now, or connect Google Sign-In for cloud sync &amp; Sheets export anytime from Tools &amp; Sync.</p>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => {
                finish(false);
                onOpenSheets();
              }}
            >
              <Mark name="sync" className="size-4" />
              Connect Google / Cloud Sync
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="mt-6 flex items-center justify-between gap-2">
        {step > 0 ? (
          <Button type="button" variant="ghost" onClick={() => setStep(step - 1)}>
            Back
          </Button>
        ) : (
          <Button type="button" variant="ghost" onClick={() => finish(true)}>
            Skip (Guest)
          </Button>
        )}
        {step < 2 ? (
          <Button type="button" variant="primary" haptic onClick={() => setStep(step + 1)}>
            Next
            <Mark name="right" className="size-4" />
          </Button>
        ) : (
          <Button type="button" variant="primary" haptic onClick={() => finish(false)}>
            Open workspace
            <Mark name="check" className="size-4" />
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
