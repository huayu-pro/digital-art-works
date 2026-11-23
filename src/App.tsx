import { useCallback, useRef, useState } from 'react';
import { ConsciousnessSandbox } from '@/components/acts/ConsciousnessSandbox';
import { HeroThreshold } from '@/components/acts/HeroThreshold';
import { MemoryPlates } from '@/components/acts/MemoryPlates';
import { TwentyFiveYearsPulse } from '@/components/acts/TwentyFiveYearsPulse';
import { InkPathAnchor } from '@/components/editorial/InkPathAnchor';
import { MonumentalStencilGate } from '@/components/editorial/MonumentalStencilGate';
import { CoordinateHUD } from '@/components/hud/CoordinateHUD';
import { OpticalCursor } from '@/components/hud/OpticalCursor';
import { AtmosphereCanvas } from '@/components/stage/AtmosphereCanvas';
import { NoumenalBlueprintOverlay } from '@/components/stage/NoumenalBlueprintOverlay';
import { SilenceHomageOverlay } from '@/components/stage/SilenceHomageOverlay';
import { ThresholdPreloader } from '@/components/stage/ThresholdPreloader';
import { useI18n } from '@/i18n';
import { useAmbientAudio } from '@/hooks/useAmbientAudio';
import { useHoldToBreathe } from '@/hooks/useHoldToBreathe';
import { useLenisScroll } from '@/hooks/useLenisScroll';
import { useTensionEngine } from '@/hooks/useTensionEngine';

/**
 * 「栖梧 / QIWU」数字精神装置总装
 * - 全幅 94vw~100vw 无边框四幕剧 + 五语国际诗学呼吸过渡
 */
export function App() {
  const { locale, isTransitioning, t } = useI18n();
  const mainRef = useRef<HTMLElement | null>(null);
  const [preloaderLocked, setPreloaderLocked] = useState(true);

  useTensionEngine(preloaderLocked);
  useHoldToBreathe(mainRef);
  useAmbientAudio();
  const { scrollToAct, scrollToTop, refreshTriggers } = useLenisScroll(preloaderLocked);

  const handleRevealStart = useCallback(() => {
    setPreloaderLocked(false);
  }, []);

  const handlePreloaderComplete = useCallback(() => {
    refreshTriggers();
  }, [refreshTriggers]);

  return (
    <div
      data-locale={locale}
      className="relative isolate min-h-screen w-full text-[var(--ink-primary)]"
    >
      <AtmosphereCanvas />
      <NoumenalBlueprintOverlay />
      <SilenceHomageOverlay />

      <CoordinateHUD
        onSelectAct={scrollToAct}
        onReturnTop={scrollToTop}
        isRevealed={!preloaderLocked}
      />

      <OpticalCursor />

      <ThresholdPreloader
        onRevealStart={handleRevealStart}
        onComplete={handlePreloaderComplete}
      />

      <main
        ref={mainRef}
        data-locale-transition={isTransitioning ? 'true' : 'false'}
        className="locale-breath-stage relative flex flex-col"
      >
        <HeroThreshold />
        <MonumentalStencilGate
          glyph="息"
          coordinate={t.gates.gate1.coordinate}
          sublabel={t.gates.gate1.sublabel}
          align="right"
        />
        <InkPathAnchor variant="cloud-light" />
        <MemoryPlates />
        <MonumentalStencilGate
          glyph="渡"
          coordinate={t.gates.gate2.coordinate}
          sublabel={t.gates.gate2.sublabel}
          align="left"
        />
        <InkPathAnchor variant="wutong-bird" />
        <ConsciousnessSandbox />
        <InkPathAnchor variant="growth-rings" />
        <TwentyFiveYearsPulse onReturnTop={scrollToTop} />
      </main>
    </div>
  );
}

export default App;
