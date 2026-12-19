import type { HapticLevel } from '../types/music';

export type HapticKind = 'tick' | 'tap' | 'confirm';

const VIBRATE_PATTERNS: Record<Exclude<HapticLevel, 'off'>, Record<HapticKind, number | number[]>> = {
  light: {
    tick: 4,
    tap: 8,
    confirm: [8, 28, 12],
  },
  medium: {
    tick: 8,
    tap: 14,
    confirm: [12, 32, 18],
  },
  strong: {
    tick: 14,
    tap: 22,
    confirm: [18, 36, 26],
  },
};

let iosSwitchLabel: HTMLLabelElement | null = null;

function triggerIosTapticFallback(): void {
  if (typeof document === 'undefined') return;
  if (!iosSwitchLabel) {
    const id = 'ipod-ios-haptic-switch';
    const label = document.createElement('label');
    label.htmlFor = id;
    label.setAttribute('aria-hidden', 'true');
    label.style.position = 'fixed';
    label.style.left = '-9999px';
    label.style.top = '-9999px';
    label.style.width = '1px';
    label.style.height = '1px';
    label.style.opacity = '0';
    label.style.pointerEvents = 'none';

    const input = document.createElement('input');
    input.id = id;
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');

    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitchLabel = label;
  }
  iosSwitchLabel.click();
}

export function triggerHaptic(level: HapticLevel, kind: HapticKind = 'tick'): void {
  if (level === 'off') return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const ok = navigator.vibrate(VIBRATE_PATTERNS[level][kind]);
      if (ok) return;
    }
    // iOS Safari 17.4+ native Taptic Engine fallback via hidden switch input
    if (typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
      triggerIosTapticFallback();
    }
  } catch {
    // ignore unsupported environments
  }
}
