import { useState } from 'react';
import { Download, Share, Smartphone, WifiOff, RefreshCw } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall.ts';
import { Button, Modal } from './ui/Primitives.tsx';

export function PWAInstallButton({
  variant = 'secondary',
  showAlwaysGuide = false,
  className = '',
}: {
  variant?: 'primary' | 'secondary' | 'ghost';
  showAlwaysGuide?: boolean;
  className?: string;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return showAlwaysGuide ? (
      <span className="text-xs font-medium text-[#0F6A4B] dark:text-[#3ECF9B]">
        Installed on this device
      </span>
    ) : null;
  }

  if (isInstallable) {
    return (
      <Button
        variant={variant}
        size="sm"
        className={className}
        onClick={() => void install()}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        Install app
      </Button>
    );
  }

  if (isIOS || showAlwaysGuide) {
    return (
      <>
        <Button
          variant={variant}
          size="sm"
          className={className}
          onClick={() => setShowGuide(true)}
        >
          <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
          {isIOS ? 'Install on iOS' : 'How to install'}
        </Button>

        <Modal
          open={showGuide}
          onClose={() => setShowGuide(false)}
          title="Install KwartaKo as a web app"
          description="KwartaKo is an installable Progressive Web App (PWA). It is not distributed through the Apple App Store or Google Play."
          size="sm"
          footer={<Button onClick={() => setShowGuide(false)}>Done</Button>}
        >
          <div className="space-y-4 text-sm text-[#3E4742] dark:text-[#C5CCC8]">
            <div>
              <h3 className="flex items-center gap-1.5 font-semibold text-[#161A18] dark:text-[#F2F0EA]">
                <Share className="h-4 w-4 text-[#0F6A4B] dark:text-[#3ECF9B]" aria-hidden="true" />
                iPhone and iPad (Safari)
              </h3>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed">
                <li>Open KwartaKo directly in Safari.</li>
                <li>Tap the Share button in the bottom toolbar.</li>
                <li>Scroll down and tap Add to Home Screen, then tap Add.</li>
              </ol>
            </div>
            <div className="border-t border-[#ECE8DE] pt-3.5 dark:border-[#29302C]">
              <h3 className="font-semibold text-[#161A18] dark:text-[#F2F0EA]">Android (Chrome or Edge)</h3>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed">
                <li>Open KwartaKo in Chrome or Edge.</li>
                <li>Tap the menu icon and select Install app or Add to Home screen.</li>
              </ol>
            </div>
            <div className="border-t border-[#ECE8DE] pt-3.5 dark:border-[#29302C]">
              <h3 className="font-semibold text-[#161A18] dark:text-[#F2F0EA]">Windows / Desktop (Chrome or Edge)</h3>
              <ol className="mt-1.5 list-decimal space-y-1 pl-5 text-[13px] leading-relaxed">
                <li>Click the install icon at the right edge of the browser address bar.</li>
                <li>Confirm Install to launch KwartaKo in its own window and pin it to your taskbar.</li>
              </ol>
            </div>
            <p className="text-xs text-[#6B7570] dark:text-[#8B948F]">
              Note: Browser install prompts only appear when KwartaKo is opened directly over HTTPS (outside an embedded preview frame).
            </p>
          </div>
        </Modal>
      </>
    );
  }

  return null;
}

export function OfflineBanner({ onRetry, syncError }: { onRetry?: () => void; syncError?: string | null }) {
  const isOnline = useOnlineStatus();
  if (isOnline && !syncError) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EED9B3] bg-[#FBF4E6] px-4 py-2 text-xs text-[#8A4709] dark:border-[#4A3818] dark:bg-[#261E11] dark:text-[#FBD38D]"
    >
      <div className="flex items-center gap-2">
        <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {!isOnline
            ? 'You are offline. Changes cannot be saved until your connection returns. Unsaved input stays in open forms.'
            : syncError}
        </span>
      </div>
      {isOnline && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
        >
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
          Retry sync
        </button>
      )}
    </div>
  );
}
