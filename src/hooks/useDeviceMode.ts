import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { DeviceMode } from '../types/ui';

function detectModeByWidth(width: number): DeviceMode {
  if (width >= 1024) return 'desktop';
  if (width >= 768) return 'tablet';
  return 'mobile';
}

export interface DeviceEnvironment {
  mode: DeviceMode;
  detectedMode: DeviceMode;
  viewportWidth: number;
  lastPointerType: 'mouse' | 'touch' | 'pen';
  keyboardInset: number;
}

export function useDeviceMode(): DeviceEnvironment {
  const deviceModeSetting = useAppStore((s) => s.deviceModeSetting);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [lastPointerType, setLastPointerType] = useState<'mouse' | 'touch' | 'pen'>('mouse');
  const [keyboardInset, setKeyboardInset] = useState<number>(0);

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
    };

    const handlePointer = (e: PointerEvent) => {
      if (e.pointerType === 'pen' || e.pointerType === 'touch' || e.pointerType === 'mouse') {
        setLastPointerType(e.pointerType);
      }
    };

    let vvRaf: number | null = null;
    const handleVisualViewport = () => {
      if (vvRaf !== null) return;
      vvRaf = requestAnimationFrame(() => {
        vvRaf = null;
        const vv = window.visualViewport;
        if (!vv) return;
        const rawDiff = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        const nextInset = rawDiff > 80 ? rawDiff : 0;
        setKeyboardInset((prev) => (Math.abs(prev - nextInset) < 8 ? prev : nextInset));
      });
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('pointerdown', handlePointer, { passive: true });
    window.visualViewport?.addEventListener('resize', handleVisualViewport);
    window.visualViewport?.addEventListener('scroll', handleVisualViewport);

    return () => {
      if (vvRaf !== null) cancelAnimationFrame(vvRaf);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('pointerdown', handlePointer);
      window.visualViewport?.removeEventListener('resize', handleVisualViewport);
      window.visualViewport?.removeEventListener('scroll', handleVisualViewport);
    };
  }, []);

  const detectedMode = detectModeByWidth(viewportWidth);
  const mode = deviceModeSetting === 'auto' ? detectedMode : deviceModeSetting;

  return {
    mode,
    detectedMode,
    viewportWidth,
    lastPointerType,
    keyboardInset,
  };
}
