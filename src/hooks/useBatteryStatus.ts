import { useEffect, useState } from 'react';
import { nativeBridge } from '../services/nativeBridge';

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
    let receivedNative = false;
    const unsubscribeNative = nativeBridge.subscribe((event) => {
      if (event.type === 'battery') {
        receivedNative = true;
        setStatus({
          level: Math.max(0, Math.min(1, event.level)),
          charging: Boolean(event.charging),
          supported: true,
        });
      }
    });

    if (nativeBridge.isNative()) {
      nativeBridge.requestSync();
    }

    const nav = navigator as NavigatorWithBattery;
    let battery: BatteryManagerLike | null = null;
    let cancelled = false;

    const sync = () => {
      if (!battery || cancelled || receivedNative) return;
      const lvl = Number.isFinite(battery.level)
        ? Math.max(0, Math.min(1, battery.level))
        : 0.85;
      setStatus({
        level: lvl,
        charging: Boolean(battery.charging),
        supported: true,
      });
    };

    if (typeof nav.getBattery === 'function') {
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
    }

    return () => {
      cancelled = true;
      unsubscribeNative();
      if (battery) {
        battery.removeEventListener('levelchange', sync);
        battery.removeEventListener('chargingchange', sync);
      }
    };
  }, []);

  return status;
}
