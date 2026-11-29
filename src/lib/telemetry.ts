import { runtime } from './runtime';
import { setHudState } from './store';

interface BatteryLike extends EventTarget {
  level: number;
  charging: boolean;
}

interface NavigatorWithHints extends Navigator {
  getBattery?: () => Promise<BatteryLike>;
  connection?: { downlink?: number; rtt?: number; effectiveType?: string };
  mozConnection?: { downlink?: number; rtt?: number; effectiveType?: string };
  webkitConnection?: { downlink?: number; rtt?: number; effectiveType?: string };
}

const BOOT_TIME = Date.now();

/** Live hardware + browser telemetry, ported from the original HUD. */
export function startTelemetry(): () => void {
  const nav = navigator as NavigatorWithHints;

  const cores = nav.hardwareConcurrency || 8;
  setHudState({ cpuCores: `${cores} THREADS` });

  const batteryListeners: Array<[BatteryLike, string, EventListener]> = [];
  if (nav.getBattery) {
    nav
      .getBattery()
      .then((battery) => {
        const updateBattery = () => {
          setHudState({
            batteryPct: `${Math.round(battery.level * 100)}%`,
            batteryStatus: battery.charging ? 'CHARGING // AC' : 'CELL DISCHARGE',
          });
        };
        updateBattery();
        const onLevel = () => updateBattery();
        const onCharging = () => updateBattery();
        battery.addEventListener('levelchange', onLevel);
        battery.addEventListener('chargingchange', onCharging);
        batteryListeners.push([battery, 'levelchange', onLevel], [battery, 'chargingchange', onCharging]);
      })
      .catch(() => {
        /* battery API unavailable */
      });
  }

  const conn = nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
  const updateNet = () => {
    const downlink = conn?.downlink ? conn.downlink.toFixed(1) : (85 + Math.random() * 14).toFixed(1);
    const rtt = conn?.rtt ? conn.rtt : Math.floor(14 + Math.random() * 9);
    const effType = conn?.effectiveType ? conn.effectiveType.toUpperCase() : '5G-UWB';
    setHudState({ netDownlink: `${downlink} Mbps`, netLatency: `${rtt} ms`, netType: effType });
  };
  updateNet();
  const netInterval = window.setInterval(updateNet, 3000);

  const updatePeriodicTelemetry = () => {
    const now = new Date();
    const elapsedSec = Math.floor((Date.now() - BOOT_TIME) / 1000);
    const hrs = String(Math.floor(elapsedSec / 3600)).padStart(2, '0');
    const mins = String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, '0');
    const secs = String(elapsedSec % 60).padStart(2, '0');

    let usedMB = 42 + Math.sin(elapsedSec * 0.25) * 6 + Math.random() * 2;
    let limitMB = 128;
    const perf = performance as Performance & {
      memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
    };
    if (perf.memory) {
      usedMB = perf.memory.usedJSHeapSize / (1024 * 1024);
      limitMB = perf.memory.jsHeapSizeLimit / (1024 * 1024);
    }
    const memPct = Math.min(95, Math.max(12, Math.round((usedMB / Math.min(limitMB, 256)) * 100)));
    const simLoad = Math.floor(14 + Math.abs(Math.sin(elapsedSec * 0.4)) * 18);

    setHudState((prev) => {
      const memHistory = [...prev.memHistory.slice(1), memPct];
      return {
        clock: now.toTimeString().split(' ')[0],
        dateLabel: now.toLocaleDateString('en-US', {
          weekday: 'short',
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        }),
        uptime: `${hrs}:${mins}:${secs}`,
        memValue: `${usedMB.toFixed(1)} MB`,
        memPct,
        memHistory,
        cpuLoad: simLoad,
        coreTemp: `${(33.8 + simLoad * 0.08).toFixed(1)}°C`,
      };
    });
  };

  updatePeriodicTelemetry();
  const telemetryInterval = window.setInterval(updatePeriodicTelemetry, 1000);

  return () => {
    window.clearInterval(telemetryInterval);
    window.clearInterval(netInterval);
    batteryListeners.forEach(([battery, event, handler]) => battery.removeEventListener(event, handler));
    void runtime;
  };
}
