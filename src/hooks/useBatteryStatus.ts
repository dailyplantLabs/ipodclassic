import { useEffect, useState } from 'react';

export interface BatteryStatus {
  level: number; // 0..1
  charging: boolean;
  supported: boolean;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithBattery extends Navigator {
  getBattery?: () => Promise<BatteryManagerLike>;
}

export function useBatteryStatus(): BatteryStatus {
  const [status, setStatus] = useState<BatteryStatus>({
    level: 0.85,
    charging: false,
    supported: false,
  });

  useEffect(() => {
    const nav = navigator as NavigatorWithBattery;
    if (typeof nav.getBattery !== 'function') return;

    let battery: BatteryManagerLike | null = null;
    let cancelled = false;

    const sync = () => {
      if (!battery || cancelled) return;
      const lvl = Number.isFinite(battery.level)
        ? Math.max(0, Math.min(1, battery.level))
        : 0.85;
      setStatus({
        level: lvl,
        charging: Boolean(battery.charging),
        supported: true,
      });
    };

    nav
      .getBattery()
      .then((bat) => {
        if (cancelled) return;
        battery = bat;
        sync();
        bat.addEventListener('levelchange', sync);
        bat.addEventListener('chargingchange', sync);
      })
      .catch(() => {
        // unsupported or blocked
      });

    return () => {
      cancelled = true;
      if (battery) {
        battery.removeEventListener('levelchange', sync);
        battery.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  return status;
}
