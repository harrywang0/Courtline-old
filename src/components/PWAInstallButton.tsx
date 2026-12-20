import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return (
      <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
        {compact ? 'Installed' : 'Installed as App'}
      </span>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install Courtline app"
        className={
          compact
            ? 'inline-flex items-center justify-center gap-1.5 min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]'
            : 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]'
        }
      >
        <Download className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} aria-hidden="true" />
        {compact ? 'Install' : 'Install App'}
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowIOSGuide(true)}
        aria-label="Install Courtline app"
        className={
          compact
            ? 'inline-flex items-center justify-center gap-1.5 min-h-[32px] px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-white/10 bg-white dark:bg-[#161F2C] text-slate-700 dark:text-slate-200 hover:border-[#EA580C]/50 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]'
            : 'inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-white/15 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C]'
        }
      >
        <Smartphone className={compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} aria-hidden="true" />
        {compact ? 'Install' : isIOS ? 'Install on iOS' : 'Mobile App Setup'}
      </button>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <h3
                id="pwa-install-title"
                className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100"
              >
                Install Courtline
              </h3>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowIOSGuide(false)}
                className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5 leading-relaxed">
              <li>
                On iPhone or iPad Safari, tap the <strong>Share</strong> icon in the toolbar.
              </li>
              <li>
                Scroll down and select <strong>Add to Home Screen</strong>.
              </li>
              <li>
                On Android or Desktop Chrome, open the browser menu and select{' '}
                <strong>Install App</strong>.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-lg bg-[#EA580C] text-white text-sm font-semibold hover:bg-[#DC4F08] transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
