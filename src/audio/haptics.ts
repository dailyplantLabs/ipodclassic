import type { HapticLevel } from '../types/music';
import { nativeBridge } from '../services/nativeBridge';

export type HapticKind = 'tick' | 'tap' | 'confirm';

const VIBRATE_PATTERNS: Record<Exclude<HapticLevel, 'off'>, Record<HapticKind, number | number[]>> = {
  light: {
    tick: 12,
    tap: 18,
    confirm: [16, 35, 22],
  },
  medium: {
    tick: 22,
    tap: 32,
    confirm: [26, 40, 38],
  },
  strong: {
    tick: 35,
    tap: 50,
    confirm: [40, 45, 58],
  },
};

let iosSwitchLabel: HTMLLabelElement | null = null;
let lastTickAt = 0;

function ensureIosTapticSwitch(): HTMLLabelElement | null {
  if (typeof document === 'undefined') return null;
  if (iosSwitchLabel && document.body.contains(iosSwitchLabel)) {
    return iosSwitchLabel;
  }
  const id = 'ipod-ios-haptic-switch';
  const label = document.createElement('label');
  label.htmlFor = id;
  label.setAttribute('aria-hidden', 'true');
  // Keep inside viewport so iOS Safari 17.4+ does not suppress Taptic feedback on offscreen elements
  label.style.position = 'fixed';
  label.style.right = '0px';
  label.style.bottom = '0px';
  label.style.width = '2px';
  label.style.height = '2px';
  label.style.opacity = '0.001';
  label.style.pointerEvents = 'none';
  label.style.zIndex = '-1';

  const input = document.createElement('input');
  input.id = id;
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');

  label.appendChild(input);
  document.body.appendChild(label);
  iosSwitchLabel = label;
  return label;
}

export function triggerHaptic(level: HapticLevel, kind: HapticKind = 'tick'): void {
  if (level === 'off') return;
  if (kind === 'tick') {
    const now = performance.now();
    if (now - lastTickAt < 35) return;
    lastTickAt = now;
  }

  try {
    // Prefer real native Taptic Engine / VibrationEffect when running inside the shell app
    if (nativeBridge.triggerHaptic(level, kind)) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      const ok = navigator.vibrate(VIBRATE_PATTERNS[level][kind]);
      if (ok) return;
    }
    // iOS Safari 17.4+ native Taptic Engine fallback via in-viewport hidden switch control
    if (typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent)) {
      ensureIosTapticSwitch()?.click();
    }
  } catch {
    // ignore unsupported environments
  }
}
