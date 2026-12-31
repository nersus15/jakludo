export const ACTIVE_SEASONAL_THEME = 'winter-christmas';

export const SEASONAL_SURFACES = new Set(['hub', 'ludo', 'echo', 'quiz']);

export const SEASONAL_STORAGE_KEY = 'playgo_seasonal_snow';

export const SEASONAL_META_COLORS = {
  light: '#eef4f8',
  dark: '#0f1923'
};

export const BASE_META_COLORS = {
  light: '#f5ecdc',
  dark: '#1a1512'
};

export function isSeasonalSurface(surface) {
  return Boolean(ACTIVE_SEASONAL_THEME && SEASONAL_SURFACES.has(surface));
}
