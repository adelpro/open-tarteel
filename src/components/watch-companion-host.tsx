'use client';

import { useEffect } from 'react';

import type { Language } from '@/constants/language';
import { useOfflineDownload } from '@/hooks/use-offline-download';
// Side-effect import: the bridge module binds the native host transport and the
// watch command listener when it loads. It must load on every page, because the
// watch can send commands while the player is not on screen. A failed import
// path drops those commands and the watch waits with no reply.
import {
  canTransferToWatch,
  publishWatchTheme,
  syncWatchLibrary,
} from '@/services/watch-companions/native-download-bridge';

/** Keeps the phone-to-watch bridge alive from any page of the app. */
export default function WatchCompanionHost({ locale }: { locale: Language }) {
  const { hydrated, records } = useOfflineDownload();

  useEffect(() => {
    if (!hydrated) return;
    const syncLibrary = () => {
      if (canTransferToWatch()) {
        void syncWatchLibrary(locale);
        // The watch needs the theme as soon as the host answers.
        publishWatchTheme();
      }
    };
    window.addEventListener('open-tarteel-native-ready', syncLibrary);
    syncLibrary();
    return () =>
      window.removeEventListener('open-tarteel-native-ready', syncLibrary);
  }, [hydrated, locale, records]);

  // Mirror palette and light/dark changes to the watch while the app is open.
  useEffect(() => {
    const root = document.documentElement;
    const observer = new MutationObserver(() => publishWatchTheme());
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-theme', 'class'],
    });
    return () => observer.disconnect();
  }, []);

  return null;
}
