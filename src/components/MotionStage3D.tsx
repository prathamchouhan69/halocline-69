import { useEffect, useImperativeHandle, useRef, useState, forwardRef } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { LedgerBalances } from '../ledger/types';
import type { StageController, StageFinish, StageMode } from '../three/rtaStage';

export interface MotionStage3DHandle {
  resetCamera: () => void;
}

interface MotionStage3DProps {
  balances: LedgerBalances;
  mode?: StageMode;
  finish?: StageFinish;
  exploded?: number;
  speed?: number;
  compact?: boolean;
  theme?: 'dark' | 'light' | 'classic';
  className?: string;
}

function readDomTheme(): 'dark' | 'light' | 'classic' {
  if (typeof document === 'undefined') return 'dark';
  const attr =
    document.documentElement.getAttribute('data-theme') ||
    document.documentElement.dataset.theme ||
    '';
  if (attr === 'light' || attr === 'day') return 'light';
  if (attr === 'classic') return 'classic';
  return 'dark';
}

/**
 * SSR-safe, isolated WebGL container mounting our procedural Three.js stage.
 * Keeps React HUD updates decoupled from the WebGL lifecycle via refs.
 */
export const MotionStage3D = forwardRef<MotionStage3DHandle, MotionStage3DProps>(
  function MotionStage3D(
    {
      balances,
      mode = 'core',
      finish = 'obsidian',
      exploded = 0,
      speed = 1,
      compact = false,
      theme,
      className = '',
    },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement>(null);
    const controllerRef = useRef<StageController | null>(null);
    const latestBalances = useRef(balances);
    const reduced = useReducedMotion() ?? false;
    const [domTheme, setDomTheme] = useState<'dark' | 'light' | 'classic'>('dark');
    const stageTheme = theme ?? domTheme;

    useEffect(() => {
      if (theme || typeof document === 'undefined') return;
      setDomTheme(readDomTheme());
      const observer = new MutationObserver(() => setDomTheme(readDomTheme()));
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-theme', 'class'],
      });
      return () => observer.disconnect();
    }, [theme]);

    const latestConfig = useRef({
      mode,
      finish,
      exploded,
      speed,
      reducedMotion: reduced,
      compact,
      theme: stageTheme,
    });

    latestBalances.current = balances;
    latestConfig.current = {
      mode,
      finish,
      exploded,
      speed,
      reducedMotion: reduced,
      compact,
      theme: stageTheme,
    };

    useImperativeHandle(
      ref,
      () => ({
        resetCamera: () => controllerRef.current?.resetCamera(),
      }),
      [],
    );

    useEffect(() => {
      const container = mountRef.current;
      if (!container || typeof window === 'undefined') return;
      let cancelled = false;
      let ctrl: StageController | null = null;

      import('../three/rtaStage')
        .then(({ mountRtaStage }) => {
          if (cancelled || !mountRef.current) return;
          ctrl = mountRtaStage(mountRef.current, latestBalances.current, latestConfig.current);
          controllerRef.current = ctrl;
        })
        .catch(() => {
          // Graceful fallback if WebGL is disabled in a restricted browser
        });

      return () => {
        cancelled = true;
        ctrl?.dispose();
        controllerRef.current = null;
      };
    }, []);

    useEffect(() => {
      controllerRef.current?.updateData(balances);
    }, [balances]);

    useEffect(() => {
      controllerRef.current?.updateConfig({
        mode,
        finish,
        exploded,
        speed,
        reducedMotion: reduced,
        compact,
        theme: stageTheme,
      });
    }, [mode, finish, exploded, speed, reduced, compact, stageTheme]);

    return (
      <div
        ref={mountRef}
        aria-hidden="true"
        className={`relative h-full w-full overflow-hidden ${className}`}
      />
    );
  },
);
