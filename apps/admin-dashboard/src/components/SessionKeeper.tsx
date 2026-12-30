'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

const REFRESH_MS = 30_000;
const TOUCH_INTERVAL_MS = 60_000;
/** Without activity the data stops refreshing, and later the session ends. */
const STOP_REFRESH_AFTER_MS = 10 * 60_000;
const SESSION_IDLE_MS = 30 * 60_000;

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;

/**
 * Keeps the screen up to date and tells the server about real activity. Refreshing does not
 * renew the session, so a forgotten tab ends at the sign-in page instead of showing data.
 */
export function SessionKeeper() {
  const router = useRouter();

  useEffect(() => {
    let lastActivity = Date.now();
    let lastTouch = Date.now();

    function onActivity(): void {
      lastActivity = Date.now();
      if (lastActivity - lastTouch >= TOUCH_INTERVAL_MS) {
        lastTouch = lastActivity;
        // If it fails, the next activity tries again.
        fetch('/api/actividad', { method: 'POST' }).catch(() => undefined);
      }
    }

    const timer = window.setInterval(() => {
      const idle = Date.now() - lastActivity;
      const isBeingUsed = document.visibilityState === 'visible' && idle < STOP_REFRESH_AFTER_MS;
      if (isBeingUsed || idle > SESSION_IDLE_MS) {
        router.refresh();
      }
    }, REFRESH_MS);

    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, onActivity, { passive: true });
    }
    return () => {
      window.clearInterval(timer);
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, onActivity);
      }
    };
  }, [router]);

  return null;
}
