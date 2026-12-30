import { useCallback, useLayoutEffect, useState } from 'react';
import {
  ACTIVE_SEASONAL_THEME,
  BASE_META_COLORS,
  SEASONAL_META_COLORS,
  SEASONAL_STORAGE_KEY,
  isSeasonalSurface
} from './seasonalConfig';

function readSnowPreference() {
  try {
    const saved = localStorage.getItem(SEASONAL_STORAGE_KEY);
    if (saved === '0' || saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function updateMetaThemeColor(active) {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const isDark = document.documentElement.dataset.theme === 'dark';
  const palette = active ? SEASONAL_META_COLORS : BASE_META_COLORS;
  meta.setAttribute('content', isDark ? palette.dark : palette.light);
}

export function useSeasonalTheme({ surface, themePreference }) {
  const [snowEnabled, setSnowEnabled] = useState(readSnowPreference);
  const active = isSeasonalSurface(surface);

  useLayoutEffect(() => {
    const root = document.documentElement;
    if (active) {
      root.dataset.seasonal = ACTIVE_SEASONAL_THEME;
      root.dataset.seasonalSurface = surface;
    } else {
      delete root.dataset.seasonal;
      delete root.dataset.seasonalSurface;
    }

    updateMetaThemeColor(active);

    if (themePreference !== 'system' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => updateMetaThemeColor(active);
    if (media.addEventListener) {
      media.addEventListener('change', onChange);
      return () => media.removeEventListener('change', onChange);
    }
    media.addListener(onChange);
    return () => media.removeListener(onChange);
  }, [active, surface, themePreference]);

  useLayoutEffect(() => {
    return () => {
      const root = document.documentElement;
      delete root.dataset.seasonal;
      delete root.dataset.seasonalSurface;
      updateMetaThemeColor(false);
    };
  }, []);

  const toggleSnow = useCallback(() => {
    setSnowEnabled(prev => {
      const next = !prev;
      try {
        localStorage.setItem(SEASONAL_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Tanpa localStorage pilihan hanya berlaku selama sesi ini
      }
      return next;
    });
  }, []);

  return {
    active,
    themeId: active ? ACTIVE_SEASONAL_THEME : null,
    surface,
    snowEnabled,
    toggleSnow
  };
}
