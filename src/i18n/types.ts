import type { ChronosEpoch } from '@/lib/chronosResonance';
import type { MindscapeMode, ResiduePole } from '@/store/useMindscapeStore';

export type LocaleCode = 'zh-Hans' | 'zh-Hant' | 'ja' | 'en' | 'fr';

export interface LocaleOption {
  code: LocaleCode;
  shortLabel: string;
  nativeName: string;
  htmlLang: string;
}

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'zh-Hans', shortLabel: '简', nativeName: '简体中文', htmlLang: 'zh-Hans' },
  { code: 'zh-Hant', shortLabel: '繁', nativeName: '繁體中文', htmlLang: 'zh-Hant' },
  { code: 'ja', shortLabel: '日', nativeName: '日本語', htmlLang: 'ja' },
  { code: 'en', shortLabel: 'EN', nativeName: 'English', htmlLang: 'en' },
  { code: 'fr', shortLabel: 'FR', nativeName: 'Français', htmlLang: 'fr' },
] as const;

export function isEastAsianLocale(locale: LocaleCode): boolean {
  return locale === 'zh-Hans' || locale === 'zh-Hant' || locale === 'ja';
}

export interface BilingualQuote {
  primary: string;
  companion: string;
}

export interface LocalizedChapter {
  title: string;
  subtitle: string;
  coordinate: string;
  ariaJump: string;
}

export interface LocalizedPlate {
  code: string;
  title: string;
  subtitle: string;
  lineage: string;
  frameMark: string;
  archivalCode: string;
  virtualExposure: string;
  developerTemp: string;
  exposureMeta: string;
  curatorialNote: string;
  doubleExposurePrimary: string;
  doubleExposureCompanion: string;
}

export interface LocalizedSeason {
  shortLabel: string;
  label: string;
  codeLabel: string;
  lineage: string;
  yearsRange: string;
  solarTerm: string;
  milestone: string;
  poeticPrimary: string;
  poeticCompanion: string;
}

export interface LocalizedWhisper {
  solarTerm: string;
  primary: string;
  companion: string;
}

export interface LocalizedFolio {
  tag: string;
  heading: string;
  subtitle: string;
  quotePrimary: string;
  quoteCompanion: string;
  thesis: string;
  counterpoint: string;
  vesselSeal: string;
}

export interface LocalizedSousRature {
  coordinate: string;
  erasedPrimary: string;
  finalPrimary: string;
  erasedCompanion: string;
  finalCompanion: string;
}

export interface LocalizedArchitectNote {
  title: string;
  sub: string;
  body: string;
  bodyCompanion: string;
  coordinate: string;
}

export type SolarCutKey =
  | 'BEFORE_DAWN'
  | 'FIRST_MIST'
  | 'MORNING_LIGHT'
  | 'SOLAR_ZENITH'
  | 'OBLIQUE_SUN'
  | 'LIMINAL_DUSK'
  | 'DEEP_NOCTURNE';

export interface I18nDictionary {
  locale: LocaleCode;
  meta: {
    title: string;
    description: string;
  };
  common: {
    brandName: string;
    brandRoman: string;
    brandTagline: string;
    quoteOpen: string;
    quoteClose: string;
    resonate: string;
    returnTop: string;
    modes: Record<MindscapeMode, { shortTag: string; label: string; fullLabel: string }>;
    liminalResidueLabels: Record<Exclude<ResiduePole, 'NONE'>, string>;
    chapters: readonly [LocalizedChapter, LocalizedChapter, LocalizedChapter, LocalizedChapter];
  };
  preloader: {
    ariaLabel: string;
    poem: string;
    subline: string;
  };
  hud: {
    sealAria: string;
    navAria: string;
    languageSwitcherAria: string;
    dialAria: string;
    dialExpandAria: (tension: string) => string;
    dialCollapse: string;
    dialCollapseAria: string;
    dialSliderAria: string;
    dialLockedSuffix: string;
    dialModes: {
      abyss: string;
      liminal: string;
      bloom: string;
      abyssTitle: string;
      liminalTitle: string;
      bloomTitle: string;
      lock: string;
      locked: string;
      lockTitle: string;
      unlockedTitle: string;
      lockAria: string;
      unlockAria: string;
    };
    dialCenter: {
      breathe: string;
      still: string;
    };
    sound: {
      awake: string;
      silent: string;
      enableAria: string;
      disableAria: string;
    };
    breath: {
      prefix: string;
      tags: {
        inhale: string;
        exhale: string;
        silence: string;
        sensing: string;
        space: string;
        consent: string;
        dormant: string;
      };
      enableAria: string;
      disableAria: string;
      title: string;
      spaceHint: string;
      micHint: string;
      consentAria: string;
      consentBody: string;
      consentSub: string;
      enableMic: string;
      enableSpace: string;
      dismiss: string;
      errors: {
        noMicApi: string;
        noAudioCtx: string;
        permissionDenied: string;
      };
    };
    noumenal: {
      enterAria: string;
      exitAria: string;
      title: string;
      badge: string;
    };
    gaze: {
      dispersion: string;
      still: string;
    };
    imprintStar: {
      aria: string;
      buttonAria: (seq: number, text: string) => string;
      returnLiminal: string;
    };
    cursor: {
      xray: string;
      release: string;
      breathe: string;
      repulse: string;
      gaze: string;
      still: string;
    };
  };
  chronos: {
    epochs: Record<
      ChronosEpoch,
      {
        solarCode: string;
        epochLabel: string;
        epochSub: string;
        whisper: string;
        whisperCompanion: string;
      }
    >;
    solarCuts: Record<SolarCutKey, { code: string; label: string }>;
  };
  gates: {
    gate1: { coordinate: string; sublabel: string };
    gate2: { coordinate: string; sublabel: string };
    anchors: Record<
      'cloud-light' | 'wutong-bird' | 'growth-rings',
      { code: string; label: string; aria: string }
    >;
  };
  act1: {
    ariaLabel: string;
    eyebrow: string;
    silverPrefix: string;
    silverStates: Record<'TRACED' | 'UNFIXED' | 'SUBMERGED' | 'RADIANT', string>;
    meridianBase: string;
    residueMeridian: Record<Exclude<ResiduePole, 'NONE'>, string>;
    chronosPrefix: string;
    verticalSubtitle: string;
    leftWingNote: string;
    modeFootnotes: {
      aftermath: string;
      abyss: string;
      bloom: string;
      liminal: string;
    };
    rightCoordModes: {
      abyss: string;
      bloom: string;
      aftermath: string;
      liminal: string;
    };
    heroStatementLines: readonly [string, string];
    heroStatementCompanion: string;
    gazeParadox: {
      coord: string;
      stillnessPrimary: string;
      stillnessCompanion: string;
    };
    bottomPrompts: {
      charging: { primary: string; sub: string };
      ignitedLocked: { primary: string; sub: (t: string) => string };
      ignited: { primary: string; sub: (t: string) => string };
      drifting: { primary: string; sub: (t: string) => string };
      idle: { primary: string; sub: string };
    };
    monolith: {
      backRight: readonly string[];
      backLeft: readonly string[];
      frontTitle: string;
      frontSub: string;
      canvasLine: string;
      topoLabels: Record<MindscapeMode, string>;
    };
  };
  act2: {
    ariaLabel: string;
    eyebrow: string;
    heading: string;
    subtitle: string;
    chapterSealWord: string;
    gazeParadox: {
      coord: string;
      primary: string;
      companion: string;
      stillnessPrimary: string;
      stillnessCompanion: string;
    };
    constellationHint: string;
    doubleExpHint: string;
    ledgerTitle: string;
    ledgerBody: string;
    ledgerSub: string;
    threadLabels: {
      t0104: string;
      t0203: string;
    };
    plateStatuses: {
      doubleExp: string;
      fixed: string;
      developing: string;
      afterimage: string;
      resonating: string;
      etched: string;
      traced: string;
      latent: string;
    };
    doubleExpHeader: string;
    doubleExpSub: string;
    resonanceLabel: string;
    expandBtn: string;
    collapseBtn: string;
    doubleExpBtn: string;
    doubleExpActiveBtn: string;
    doubleExpTitle: string;
    plateAria: (title: string) => string;
    plates: Record<'plate-01' | 'plate-02' | 'plate-03' | 'plate-04', LocalizedPlate>;
  };
  act3: {
    ariaLabel: string;
    eyebrow: string;
    heading: string;
    subtitle: string;
    chapterSealWord: string;
    fragmentsBadge: (tension: string) => string;
    hysteresisBadge: string;
    stageScaleLabel: string;
    consoleTitle: string;
    consoleKeys: {
      bloom: { label: string; sub: string };
      liminal: { label: string; sub: string };
      abyss: { label: string; sub: string };
      scatter: { label: string; sub: string };
    };
    entangledAria: string;
    entangledHeader: string;
    entangledIntro: string;
    entangledStatus: Record<'taut' | 'entangled' | 'adrift', string>;
    vorticesFooter: string;
    collisionResonance: string;
    sphereLabel: string;
    prismLabel: string;
    gazeParadox: {
      coord: string;
      primary: string;
      companion: string;
      stillnessPrimary: string;
      stillnessCompanion: string;
    };
    glyphMorph: {
      phasePrefix: string;
      particlesSuffix: string;
      switchToClarity: string;
      switchToBreath: string;
      releaseBtn: string;
      condenseBtn: string;
      ariaTemplate: (word: string) => string;
      pairs: Record<
        'breath' | 'clarity',
        { fromGlyph: string; toGlyph: string; fromTag: string; toTag: string }
      >;
    };
    bodies: Record<string, { word: string; sub: string }>;
    entangledPairs: Record<
      'pair-order-drift' | 'pair-edge-lumen' | 'pair-hush-ember',
      { title: string; sub: string; note: string }
    >;
  };
  act4: {
    ariaLabel: string;
    eyebrow: string;
    heading: string;
    subtitle: string;
    chapterSealWord: string;
    yearBadge: (year: string) => string;
    timeAxisLabel: string;
    yearHeading: (year: string, seasonLabel: string) => string;
    rulerAria: string;
    rulerValueText: (year: number, seasonLabel: string) => string;
    canvasAria: (year: number, seasonLabel: string) => string;
    seasons: Record<'winter' | 'spring' | 'summer' | 'autumn', LocalizedSeason>;
    compass: {
      aria: string;
      title: string;
      incidenceSuffix: string;
      revealedTag: string;
      idlePrompt: string;
    };
    whispers: Record<3 | 8 | 14 | 19 | 24, LocalizedWhisper>;
    ringsGazeParadox: {
      coord: string;
      stillnessPrimary: string;
      stillnessCompanion: string;
    };
    vessels: {
      eyebrow: string;
      heading: string;
      subtitle: string;
      intro: string;
    };
    folios: Record<'folio-01' | 'folio-02' | 'folio-03', LocalizedFolio>;
    shardUi: {
      ariaTemplate: (heading: string) => string;
      seamBtn: string;
      vesselBtn: string;
      seamTitle: string;
      vesselTitle: string;
      statusReconciledSeam: string;
      statusReconciledVessel: string;
      statusDeveloping: string;
      statusLatent: string;
      resetBtn: string;
    };
  };
  oulipo: {
    ariaLabel: string;
    eyebrow: string;
    combinationPrefix: string;
    combinationOf: string;
    tapHint: string;
    trackAriaTemplate: (label: string, current: string) => string;
    trackMeta: readonly [{ code: string; label: string }, { code: string; label: string }, { code: string; label: string }];
    tracks: readonly [
      readonly BilingualQuote[],
      readonly BilingualQuote[],
      readonly BilingualQuote[],
    ];
    joinPrimary: (a: string, b: string, c: string) => string;
    joinCompanion: (a: string, b: string, c: string) => string;
  };
  colophon: {
    eyebrow: string;
    verticalSpine: string;
    verticalSub: string;
    telemetryCodes: {
      duration: string;
      equilibrium: string;
      entropy: string;
      resonance: string;
      solar: string;
    };
    durationNote: string;
    equilibriumNote: (poleLabel: string, minT: string, maxT: string) => string;
    resonanceNote: (plates: number, folios: number, years: number) => string;
    resonanceValue: (memories: string, collisions: string) => string;
    constellationTrace: (count: number) => string;
    constellationAria: string;
    verseTabOulipo: string;
    verseTabConstellation: string;
    verticalColophonSign: string;
    inkCinnabar: string;
    inkCold: string;
    impressBtn: string;
    reimpressBtn: string;
    exportPngBtn: string;
    exportingBtn: string;
    exportSvgBtn: string;
    showProofBtn: string;
    hideProofBtn: string;
    exportedPrefix: string;
    svgFormatLabel: string;
    proofEyebrow: string;
    proofDesc: (seedHex: string) => string;
    proofAlt: (code: string) => string;
    horizonQuote: string;
    returnLiminalBtn: string;
    resetRoamBtn: string;
    sealStyles: {
      yin: readonly [string, string, string];
      yang: readonly [string, string, string];
    };
    sealTitle: (style: string, seed: string) => string;
    sealAria: (style: string, seed: string, impressed: boolean) => string;
    entropyVerdicts: Record<
      'STILL_WATER' | 'DRIFTING_DUSK' | 'RESTLESS_WIND',
      { codeLabel: string; name: string; poeticNote: string }
    >;
    equilibriumPoles: Record<MindscapeMode, string>;
    stars: {
      originTitle: string;
      originDetail: (minT: string, maxT: string) => string;
      horizonTitles: Record<MindscapeMode, string>;
      horizonDetail: (meanT: string, sec: number) => string;
      platesTitle: string;
      platesDoubleTitle: string;
      platesFallbackName: string;
      platesDoubleDetail: (names: string) => string;
      platesLitDetail: (count: number, names: string) => string;
      platesIdleDetail: string;
      afterimageTitle: string;
      afterimageDetail: (count: number) => string;
      entangleTitle: string;
      entangleHitDetail: (count: number, pairLabel: string) => string;
      entangleIdleDetail: (pairLabel: string) => string;
      vesselTitle: string;
      vesselLitDetail: (count: number) => string;
      vesselIdleDetail: string;
      ringsTitle: string;
      ringsDetail: (count: number, latestYear: string) => string;
    };
    ephemera: {
      headerTitle: string;
      folioBadge: string;
      verticalTitle: string;
      verticalSign: string;
      constellationHeader: (count: number) => string;
      inscribedVersePrefix: string;
      stubHeader: string;
      archiveNoCode: string;
      sealGlobalNote: (style: string) => string;
      scaleLabels: { abyss: string; threshold: string; bloom: string };
      footerMotto: string;
    };
  };
  editorial: {
    glossAria: (right: string, left: string) => string;
    glosses: Record<
      | 'hero-threshold'
      | 'plates-clarity'
      | 'plates-ledger'
      | 'sandbox-gravity'
      | 'rings-unfinished'
      | 'colophon-seal',
      { rightLine: string; leftLine: string }
    >;
    marginalia: Record<
      'marginalia-act-1' | 'marginalia-act-2' | 'marginalia-act-3' | 'marginalia-act-4',
      { code: string; primary: string; companion: string }
    >;
    marginaliaAria: (text: string) => string;
    marginaliaMobileClose: string;
    sousRature: Record<
      'rature-sensitivity' | 'rature-blur' | 'rature-gravity' | 'rature-rings',
      LocalizedSousRature
    >;
    sousRaturePalimpsest: string;
    sousRatureDraft: string;
    sousRatureAria: (finalText: string, erasedText: string) => string;
    quantumGaze: {
      repulsionTag: (entropy: string) => string;
      crystallizedTag: (stillness: string) => string;
      stillnessHeader: string;
      stillnessSub: string;
    };
    silenceHomage: {
      eyebrow: string;
      primary: string;
      companion: string;
      attribution: string;
    };
  };
  noumenal: {
    scanPrefix: string;
    goldenAxis: string;
    conjugateAxis: string;
    horizonDatum: string;
    sectionPrefix: string;
    blueprintTag: string;
    noteAria: (fig: string, title: string) => string;
    notes: Record<
      'FIG.01' | 'FIG.02' | 'FIG.03' | 'FIG.04' | 'FIG.05' | 'FIG.06' | 'FIG.07',
      LocalizedArchitectNote
    >;
  };
  fragments: Record<string, BilingualQuote>;
}
