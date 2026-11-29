// UI scale / font size switcher. The whole app scales smoothly through CSS zoom on #app; the choice persists.

export const UI_SCALES = [0.9, 1, 1.1, 1.25, 1.4] as const;
const KEY = 'spacebox_ui_scale_v1';

export function nearestScale(v: number): number {
  let best: number = UI_SCALES[1];
  for (const s of UI_SCALES) if (Math.abs(s - v) < Math.abs(best - v)) best = s;
  return best;
}

/** Next smaller/larger preset; stays at the ends. */
export function stepScale(current: number, dir: -1 | 1): number {
  const i = UI_SCALES.indexOf(nearestScale(current) as (typeof UI_SCALES)[number]);
  return UI_SCALES[Math.max(0, Math.min(UI_SCALES.length - 1, i + dir))]!;
}

export function loadUiScale(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > 0 ? nearestScale(v) : 1;
  } catch {
    return 1;
  }
}

let current = 1;

export function getUiScale(): number {
  return current;
}

/** Applies the scale to the page and remembers it. */
export function applyUiScale(scale: number, persist = true): number {
  current = nearestScale(scale);
  const root = document.documentElement;
  root.style.setProperty('--ui-scale', String(current));
  root.style.setProperty('--ui-font-scale', String(current));
  const app = document.getElementById('app');
  if (app) (app.style as CSSStyleDeclaration & { zoom: string }).zoom = String(current);
  if (persist) {
    try { localStorage.setItem(KEY, String(current)); } catch { /* storage unavailable */ }
  }
  const label = document.getElementById('hdr-ui-scale-reset');
  if (label) label.textContent = `${Math.round(current * 100)}%`;
  window.dispatchEvent(new Event('resize'));
  return current;
}

/** Handles the View-menu / header actions; returns true if the action was a UI scale action. */
export function handleUiScaleAction(id: string): boolean {
  if (id === 'view:ui-scale-down') applyUiScale(stepScale(current, -1));
  else if (id === 'view:ui-scale-up') applyUiScale(stepScale(current, 1));
  else if (id === 'view:ui-scale-reset') applyUiScale(1);
  else if (id.startsWith('view:ui-scale-')) {
    const pct = Number(id.slice('view:ui-scale-'.length));
    if (!Number.isFinite(pct)) return false;
    applyUiScale(pct / 100);
  } else return false;
  return true;
}
