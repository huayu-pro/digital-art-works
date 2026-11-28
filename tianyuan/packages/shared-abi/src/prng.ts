const U64_MASK = (1n << 64n) - 1n;
const SPLITMIX_INCREMENT = 0x9e3779b97f4a7c15n;

function rotl64(value: bigint, amount: bigint): bigint {
  return ((value << amount) | (value >> (64n - amount))) & U64_MASK;
}

function splitMix64(state: bigint): readonly [bigint, bigint] {
  const next = (state + SPLITMIX_INCREMENT) & U64_MASK;
  let z = next;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & U64_MASK;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & U64_MASK;
  return [next, (z ^ (z >> 31n)) & U64_MASK];
}

/** Expand one 64-bit seed into four non-zero 64-bit generator words. */
export function seedXoshiro256(seed: bigint): readonly [bigint, bigint, bigint, bigint] {
  let state = seed & U64_MASK;
  const words: bigint[] = [];
  for (let i = 0; i < 4; i += 1) {
    let value: bigint;
    [state, value] = splitMix64(state);
    words.push(value);
  }
  const [w0, w1, w2, w3] = words;
  if (w0 === 0n && w1 === 0n && w2 === 0n && w3 === 0n) {
    return [SPLITMIX_INCREMENT, 0n, 0n, 0n];
  }
  return [w0!, w1!, w2!, w3!];
}

export class Xoshiro256PlusPlus {
  private s0: bigint;
  private s1: bigint;
  private s2: bigint;
  private s3: bigint;

  public constructor(seed: bigint) {
    [this.s0, this.s1, this.s2, this.s3] = seedXoshiro256(seed);
  }

  public nextU64(): bigint {
    const result = (rotl64((this.s0 + this.s3) & U64_MASK, 23n) + this.s0) & U64_MASK;
    const t = (this.s1 << 17n) & U64_MASK;
    this.s2 ^= this.s0;
    this.s3 ^= this.s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = rotl64(this.s3, 45n);
    return result;
  }

  public nextU32(): number {
    return Number(this.nextU64() >> 32n);
  }

  public nextWord16(): number {
    return Number((this.nextU64() >> 48n) & 0xffffn);
  }

  public getState(): readonly [bigint, bigint, bigint, bigint] {
    return [this.s0, this.s1, this.s2, this.s3];
  }
}

export const TIANYUAN_SEED = 0x5449414e5955414en;

export function generateU64Stream(seed: bigint, count: number): bigint[] {
  const rng = new Xoshiro256PlusPlus(seed);
  const values: bigint[] = new Array<bigint>(count);
  for (let i = 0; i < count; i += 1) {
    values[i] = rng.nextU64();
  }
  return values;
}

const U128_MASK = (1n << 128n) - 1n;
export const PCG64_MULTIPLIER = 0x2360ed051fc65da44385df649fccf645n;
export const PCG64_DEFAULT_STREAM = 0x5851f42d4c957f2dn;

function rotr64(value: bigint, amount: bigint): bigint {
  const r = amount & 63n;
  return ((value >> r) | ((value << ((64n - r) & 63n)) & U64_MASK)) & U64_MASK;
}

/**
 * Deterministic O'Neill PCG64 (PCG-XSL-RR-128/64) pseudorandom generator.
 * Bit-identical across TypeScript (BigInt) and Rust (u128).
 */
export class Pcg64 {
  private state: bigint;
  private inc: bigint;

  public constructor(seed: bigint, stream: bigint = PCG64_DEFAULT_STREAM) {
    this.inc = (((stream & U128_MASK) << 1n) | 1n) & U128_MASK;
    this.state = 0n;
    this.step();
    this.state = (this.state + (seed & U128_MASK)) & U128_MASK;
    this.step();
  }

  private step(): void {
    this.state = (this.state * PCG64_MULTIPLIER + this.inc) & U128_MASK;
  }

  public nextU64(): bigint {
    this.step();
    const xorshifted = ((this.state >> 64n) ^ this.state) & U64_MASK;
    const rot = (this.state >> 122n) & 63n;
    return rotr64(xorshifted, rot);
  }

  public nextU32(): number {
    return Number(this.nextU64() >> 32n);
  }

  /** Uniform f64 in [0, 1) with exact 53-bit significand precision. */
  public nextF64(): number {
    return Number(this.nextU64() >> 11n) * (1.0 / 9007199254740992.0);
  }

  /** Uniform f32 in [0, 1) with exact 24-bit significand precision. */
  public nextF32(): number {
    return Number(this.nextU64() >> 40n) * (1.0 / 16777216.0);
  }

  public getState(): readonly [bigint, bigint] {
    return [this.state, this.inc];
  }

  public static restore(state: bigint, inc: bigint): Pcg64 {
    const rng = new Pcg64(0n, 0n);
    rng.state = state & U128_MASK;
    rng.inc = ((inc & U128_MASK) | 1n) & U128_MASK;
    return rng;
  }
}

export function generatePcg64Stream(
  seed: bigint,
  count: number,
  stream: bigint = PCG64_DEFAULT_STREAM,
): bigint[] {
  const rng = new Pcg64(seed, stream);
  const values: bigint[] = new Array<bigint>(count);
  for (let i = 0; i < count; i += 1) {
    values[i] = rng.nextU64();
  }
  return values;
}