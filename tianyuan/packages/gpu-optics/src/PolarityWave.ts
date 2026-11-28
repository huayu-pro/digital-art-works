/**
 * Round 15 — the 阴阳墨浪 wave front.
 *
 * A polarity inversion is not a global switch: it is a front that sweeps
 * outward from the coordinate where the user asked for it. The front carries
 * the material inversion across the world, so no pixel ever sees a
 * discontinuity in time — only in space, along a moving, feathered edge.
 */

export interface PolarityWaveUniforms {
  /** Trigger coordinate in normalised field space, x in [0,1]. */
  readonly originX: number;
  /** Trigger coordinate in normalised field space, y in [0,1]. */
  readonly originY: number;
  /** Current front radius in aspect-corrected field units. */
  readonly radius: number;
  /** Half-width of the capillary bleed. */
  readonly feather: number;
  /** Polarity behind the front. */
  readonly from: number;
  /** Polarity ahead of the front. */
  readonly to: number;
}

/** Field aspect ratio: the optical field is 512x256. */
export const POLARITY_WAVE_ASPECT = 2;

export const DEFAULT_POLARITY_WAVE_FEATHER = 0.085;

/** The largest distance from `origin` to any field corner. */
export function polarityWaveMaxRadius(originX: number, originY: number, aspect = POLARITY_WAVE_ASPECT): number {
  const ox = Math.min(1, Math.max(0, originX));
  const oy = Math.min(1, Math.max(0, originY));
  const corners: readonly (readonly [number, number])[] = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ];
  let max = 0;
  for (const [cx, cy] of corners) {
    const dx = (cx - ox) * aspect;
    const dy = cy - oy;
    max = Math.max(max, Math.sqrt(dx * dx + dy * dy));
  }
  return max;
}

/**
 * Build the wave uniforms for the current frame.
 *
 * `progress` is the fraction of the 750 ms transition that has elapsed. When
 * the world is at rest (`progress >= 1`) the front has left the field and
 * every pixel reads the target polarity.
 */
export function computePolarityWave(
  options: {
    readonly originX: number;
    readonly originY: number;
    readonly progress: number;
    readonly from: number;
    readonly to: number;
    readonly feather?: number;
    readonly aspect?: number;
  },
  target?: PolarityWaveUniforms,
): PolarityWaveUniforms {
  const aspect = options.aspect ?? POLARITY_WAVE_ASPECT;
  const feather = options.feather ?? DEFAULT_POLARITY_WAVE_FEATHER;
  const progress = Math.min(1, Math.max(0, options.progress));
  const maxRadius = polarityWaveMaxRadius(options.originX, options.originY, aspect);
  const radius = progress * (maxRadius + feather);
  if (target !== undefined) {
    // The hot path reuses one object; the render loop must not allocate.
    (target as { originX: number }).originX = options.originX;
    (target as { originY: number }).originY = options.originY;
    (target as { radius: number }).radius = radius;
    (target as { feather: number }).feather = feather;
    (target as { from: number }).from = options.from;
    (target as { to: number }).to = options.to;
    return target;
  }
  return {
    originX: options.originX,
    originY: options.originY,
    radius,
    feather,
    from: options.from,
    to: options.to,
  };
}

/** A wave that leaves the whole field on the target polarity. */
export function settledPolarityWave(target: number, originX = 0.5, originY = 0.5): PolarityWaveUniforms {
  return computePolarityWave({
    originX,
    originY,
    progress: 1,
    from: target,
    to: target,
  });
}
