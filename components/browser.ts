"use client";
// Small browser-only helpers used by the screen.
import { useEffect } from "react";

// Remembered settings (last city, agent name). Some privacy settings make site storage throw
// instead of returning nothing, so a failure just means "nothing remembered".
export function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function remember(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // not remembered; the app still works
  }
}

// Phones keep tabs open for hours. When the tab comes back after 10 minutes or more in the
// background, call onBack so the screen can load fresh data. Quick app switches don't count.
const AWAY_LONG_ENOUGH_MS = 10 * 60_000;

export function useComeBack(onBack: () => void): void {
  useEffect(() => {
    let hiddenAt: number | null = null;
    function onChange() {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= AWAY_LONG_ENOUGH_MS) onBack();
      hiddenAt = null;
    }
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [onBack]);
}
