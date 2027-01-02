import { ACCENT_OPTIONS, AVATAR_CHOICES, useTheme, type AppLang, type ThemeMode } from '../theme/ThemeProvider';
import { readAnalyticsSnapshot } from '../lib/analytics';
import { getCopy } from '../lib/i18n';
import { Avatar, BottomSheet, Button, useToast } from './ui';
import { Mark } from './Mark';

export function ProfileSheet({
  open,
  onClose,
  userEmail,
  privacyMode,
  onTogglePrivacy,
  onOpenOnboarding,
  onOpenSheets,
}: {
  open: boolean;
  onClose: () => void;
  userEmail: string | null;
  privacyMode: boolean;
  onTogglePrivacy: () => void;
  onOpenOnboarding: () => void;
  onOpenSheets: () => void;
}) {
  const { themeMode, setThemeMode, accent, setAccent, lang, setLang, profile, setProfile, resolvedTheme } = useTheme();
  const { toast } = useToast();
  const copy = getCopy(lang);
  const analytics = open ? readAnalyticsSnapshot() : { counts: {}, lastEventAt: null };
  const totalActions = Object.values(analytics.counts).reduce((s, n) => s + (n ?? 0), 0);

  const modes: Array<{ id: ThemeMode; label: string }> = [
    { id: 'dark', label: 'Night' },
    { id: 'light', label: 'Day' },
    { id: 'classic', label: 'Classic' },
    { id: 'system', label: 'System' },
  ];

  const langs: Array<{ id: AppLang; label: string }> = [
    { id: 'en', label: 'English (UK)' },
    { id: 'hi', label: 'हिन्दी' },
  ];

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={copy.profile.title}
      subtitle={userEmail || copy.profile.subtitleLocal}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Avatar emoji={profile.avatarEmoji} name={profile.displayName} size="lg" />
          <div className="min-w-0 flex-1">
            <label htmlFor="profile-name" className="block text-xs font-medium text-signal-muted mb-1">
              {copy.profile.displayName}
            </label>
            <input
              id="profile-name"
              value={profile.displayName}
              onChange={(e) => setProfile({ ...profile, displayName: e.target.value })}
              className="min-h-11 w-full rounded-xl border border-signal-line bg-signal-base px-3 text-sm text-signal-ink"
            />
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-signal-muted mb-2">{copy.profile.avatarIcon}</p>
          <div className="flex flex-wrap gap-1.5">
            {AVATAR_CHOICES.map((em) => (
              <button
                key={em}
                type="button"
                aria-label={`Set avatar ${em}`}
                onClick={() => setProfile({ ...profile, avatarEmoji: em })}
                className={`grid size-11 place-items-center rounded-xl border text-lg cursor-pointer transition-transform motion-safe:active:scale-95 ${
                  profile.avatarEmoji === em
                    ? 'border-signal-accent bg-signal-raised'
                    : 'border-signal-line bg-signal-base hover:bg-signal-raised'
                }`}
              >
                {em}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setProfile({ ...profile, avatarEmoji: '' })}
              className={`min-h-11 rounded-xl border px-3 text-xs font-medium cursor-pointer ${
                !profile.avatarEmoji ? 'border-signal-accent bg-signal-raised text-signal-ink' : 'border-signal-line text-signal-muted'
              }`}
            >
              Initial
            </button>
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-signal-muted mb-2">{copy.profile.language}</p>
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-signal-line bg-signal-base p-1">
            {langs.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={lang === item.id}
                onClick={() => {
                  setLang(item.id);
                  toast(item.id === 'hi' ? 'भाषा बदलकर हिन्दी कर दी गई।' : 'Language switched to English (UK).', 'info');
                }}
                className={`min-h-11 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  lang === item.id ? 'bg-signal-accent text-signal-action' : 'text-signal-muted hover:text-signal-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-xs font-medium text-signal-muted mb-2">{copy.profile.themeMode}</p>
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-signal-line bg-signal-base p-1 sm:grid-cols-4">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={themeMode === m.id}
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
          <p className="text-xs font-medium text-signal-muted mb-2">{copy.profile.accentColour}</p>
          <div className="grid grid-cols-5 gap-2">
            {ACCENT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={accent === opt.id}
                onClick={() => {
                  setAccent(opt.id);
                  toast(`Accent switched to ${opt.label}`, 'info');
                }}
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

        <div className="flex items-center justify-between gap-3 rounded-2xl border border-signal-line bg-signal-base px-4 py-3">
          <div>
            <p className="text-sm font-semibold text-signal-ink">{copy.profile.privacyBlur}</p>
            <p className="text-xs text-signal-muted">{copy.profile.privacyDesc}</p>
          </div>
          <Button type="button" size="sm" variant={privacyMode ? 'primary' : 'secondary'} onClick={onTogglePrivacy}>
            {privacyMode ? copy.profile.on : copy.profile.off}
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              onClose();
              onOpenOnboarding();
            }}
          >
            <Mark name="assist" className="size-4" />
            {copy.profile.quickTour}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              onClose();
              onOpenSheets();
            }}
          >
            <Mark name="sync" className="size-4" />
            {copy.profile.cloudBackup}
          </Button>
        </div>

        <p className="text-center text-xs text-signal-muted">
          {totalActions} local interaction{totalActions === 1 ? '' : 's'} tracked strictly on this device.
        </p>
      </div>
    </BottomSheet>
  );
}
