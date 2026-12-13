export type MarginSetting = 'off' | 'low' | 'normal';

export const MARGIN_SETTING_KEY = 'printget-universal-margin';
export const MARGIN_SETTING_UPDATED_EVENT = 'printget-margin-updated';

export function loadUniversalMargin(): MarginSetting {
  try {
    const raw = localStorage.getItem(MARGIN_SETTING_KEY);
    if (raw === 'off' || raw === 'low' || raw === 'normal') return raw;
  } catch {
    // ignore storage errors
  }
  return 'normal';
}

export function saveUniversalMargin(value: MarginSetting): void {
  try {
    localStorage.setItem(MARGIN_SETTING_KEY, value);
    window.dispatchEvent(new CustomEvent(MARGIN_SETTING_UPDATED_EVENT, { detail: value }));
  } catch {
    // ignore storage errors
  }
}
