"use client";

import { useSyncExternalStore } from "react";

const themeKey = "lhr-theme";
const themeEvent = "lhr-theme-change";
const darkQuery = "(prefers-color-scheme: dark)";

function isDark() {
  const theme = document.documentElement.dataset.theme;
  return theme ? theme === "dark" : window.matchMedia(darkQuery).matches;
}

function subscribe(update: () => void) {
  const system = window.matchMedia(darkQuery);
  function syncStorage(event: StorageEvent) {
    if (event.key !== themeKey && event.key !== null) return;
    if (event.newValue === "dark" || event.newValue === "light") {
      document.documentElement.dataset.theme = event.newValue;
    } else {
      delete document.documentElement.dataset.theme;
    }
    update();
  }
  system.addEventListener("change", update);
  window.addEventListener(themeEvent, update);
  window.addEventListener("storage", syncStorage);
  return () => {
    system.removeEventListener("change", update);
    window.removeEventListener(themeEvent, update);
    window.removeEventListener("storage", syncStorage);
  };
}

export function ThemeSwitch() {
  const dark = useSyncExternalStore(subscribe, isDark, () => false);

  function toggle() {
    const theme = isDark() ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(themeKey, theme);
    } catch {
      // The selection still works on this page if browser storage is unavailable.
    }
    window.dispatchEvent(new Event(themeEvent));
  }

  return (
    <button type="button" className="theme-switch" role="switch" aria-label="Dark mode" aria-checked={dark} onClick={toggle}>
      <span className="theme-switch-icons" aria-hidden="true">
        <span>☀</span>
        <span>☾</span>
      </span>
    </button>
  );
}
