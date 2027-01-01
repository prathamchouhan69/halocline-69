/** Privacy-first local event tracker (never leaves device or logs sensitive amounts). */

export type AnalyticsEventName =
  | 'onboarding_completed'
  | 'onboarding_skipped'
  | 'entry_posted'
  | 'quick_entry_used'
  | 'sms_parsed'
  | 'reminder_copied'
  | 'share_card_copied'
  | 'theme_changed'
  | 'tab_viewed'
  | 'daily_close_recorded';

export interface AnalyticsSnapshot {
  counts: Partial<Record<AnalyticsEventName, number>>;
  lastEventAt: string | null;
}

const STORAGE_KEY = 'rta_local_analytics_v1';

export function readAnalyticsSnapshot(): AnalyticsSnapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { counts: {}, lastEventAt: null };
    const parsed = JSON.parse(raw) as Partial<AnalyticsSnapshot>;
    return {
      counts: parsed.counts && typeof parsed.counts === 'object' ? parsed.counts : {},
      lastEventAt: typeof parsed.lastEventAt === 'string' ? parsed.lastEventAt : null,
    };
  } catch {
    return { counts: {}, lastEventAt: null };
  }
}

export function trackEvent(name: AnalyticsEventName, _meta?: Record<string, string | number | boolean>): void {
  if (typeof window === 'undefined') return;
  try {
    const snap = readAnalyticsSnapshot();
    const next: AnalyticsSnapshot = {
      counts: {
        ...snap.counts,
        [name]: (snap.counts[name] ?? 0) + 1,
      },
      lastEventAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore quota errors
  }
}
