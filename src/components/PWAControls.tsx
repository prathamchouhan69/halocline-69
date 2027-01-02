import { useEffect, useRef, useState } from 'react';
import { Download, WifiOff, X } from './Mark';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    install,
  };
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const guideRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = guideRef.current;
    if (!dialog) return;
    if (showIOSGuide && !dialog.open) dialog.showModal();
    if (!showIOSGuide && dialog.open) dialog.close();
  }, [showIOSGuide]);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-signal-accent/35 bg-signal-raised px-2.5 text-left text-sm font-semibold text-signal-accent hover:bg-signal-accent/15'
            : 'inline-flex min-h-11 items-center gap-2 rounded-lg bg-signal-accent px-3.5 text-sm font-bold text-signal-action hover:bg-signal-accent-hover whitespace-nowrap'
        }
      >
        <Download className="size-[17px] shrink-0" />
        <span>Install app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-signal-line px-2.5 text-left text-sm font-medium text-signal-muted hover:bg-signal-raised hover:text-signal-ink'
              : 'inline-flex min-h-11 items-center gap-2 rounded-lg border border-signal-line px-3.5 text-sm font-semibold text-signal-ink hover:bg-signal-raised whitespace-nowrap'
          }
        >
          <Download className="size-[17px] shrink-0 text-signal-accent" />
          <span>Install on iOS</span>
        </button>

        <dialog
          ref={guideRef}
          aria-labelledby="ios-install-title"
          onClose={() => setShowIOSGuide(false)}
          onClick={(e) => {
            if (e.target === guideRef.current) setShowIOSGuide(false);
          }}
          className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-signal-line bg-signal-panel p-5 text-signal-ink shadow-2xl shadow-black/70 backdrop:bg-signal-base/85"
        >
          <div className="flex items-start justify-between gap-2">
            <h2 id="ios-install-title" className="font-display text-lg font-semibold">
              Install on iPhone / iPad
            </h2>
            <button
              type="button"
              aria-label="Close iOS install instructions"
              onClick={() => setShowIOSGuide(false)}
              className="grid size-9 place-items-center rounded-lg text-signal-muted hover:bg-signal-raised"
            >
              <X className="size-4" />
            </button>
          </div>
          <ol className="mt-3 space-y-2 text-sm text-signal-muted list-decimal list-inside">
            <li>Tap the <strong className="text-signal-ink">Share</strong> button in the Safari toolbar.</li>
            <li>Scroll down and tap <strong className="text-signal-ink">Add to Home Screen</strong>.</li>
            <li>Tap <strong className="text-signal-ink">Add</strong> to launch ṚTA by KARM like a native app.</li>
          </ol>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="mt-5 min-h-11 w-full rounded-lg bg-signal-accent text-sm font-bold text-signal-action hover:bg-signal-accent-hover"
          >
            Got it
          </button>
        </dialog>
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="no-print fixed bottom-[calc(74px+env(safe-area-inset-bottom))] left-4 right-4 z-50 flex items-center gap-2 rounded-xl border border-signal-amber/40 bg-signal-panel px-3.5 py-2.5 text-xs font-semibold text-signal-amber shadow-xl md:bottom-4 md:right-auto"
    >
      <WifiOff className="size-4 shrink-0" />
      <span>Offline mode — Local ledger &amp; shorthand entry remain available.</span>
    </div>
  );
}
