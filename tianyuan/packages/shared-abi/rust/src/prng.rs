const SPLITMIX_INCREMENT: u64 = 0x9e37_79b9_7f4a_7c15;

#[inline]
fn split_mix64(state: &mut u64) -> u64 {
    *state = state.wrapping_add(SPLITMIX_INCREMENT);
    let mut z = *state;
    z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    z ^ (z >> 31)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Xoshiro256PlusPlus {
    s0: u64,
    s1: u64,
    s2: u64,
    s3: u64,
}

impl Xoshiro256PlusPlus {
    pub fn from_seed(seed: u64) -> Self {
        let mut state = seed;
        let s0 = split_mix64(&mut state);
        let s1 = split_mix64(&mut state);
        let s2 = split_mix64(&mut state);
        let s3 = split_mix64(&mut state);
        if (s0 | s1 | s2 | s3) == 0 {
            Self {
                s0: SPLITMIX_INCREMENT,
                s1,
                s2,
                s3,
            }
        } else {
            Self { s0, s1, s2, s3 }
        }
    }

    pub fn next_u64(&mut self) -> u64 {
        let result = self.s0.wrapping_add(self.s3).rotate_left(23).wrapping_add(self.s0);
        let t = self.s1 << 17;
        self.s2 ^= self.s0;
        self.s3 ^= self.s1;
        self.s1 ^= self.s2;
        self.s0 ^= self.s3;
        self.s2 ^= t;
        self.s3 = self.s3.rotate_left(45);
        result
    }

    pub fn next_u32(&mut self) -> u32 {
        (self.next_u64() >> 32) as u32
    }

    pub fn next_u16(&mut self) -> u16 {
        (self.next_u64() >> 48) as u16
    }

    pub fn state(&self) -> [u64; 4] {
        [self.s0, self.s1, self.s2, self.s3]
    }

    pub fn restore(state: [u64; 4]) -> Self {
        Self {
            s0: state[0],
            s1: state[1],
            s2: state[2],
            s3: state[3],
        }
    }
}

pub const TIANYUAN_SEED: u64 = 0x5449_414e_5955_414e;

pub const PCG64_MULTIPLIER: u128 = 0x2360_ed05_1fc6_5da4_4385_df64_9fcc_f645;
pub const PCG64_DEFAULT_STREAM: u128 = 0x5851_f42d_4c95_7f2d;

/// Deterministic O'Neill PCG64 (PCG-XSL-RR-128/64) pseudorandom generator.
/// Bit-identical across Rust (`u128`) and TypeScript (`BigInt`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Pcg64 {
    state: u128,
    inc: u128,
}

impl Pcg64 {
    pub fn from_seed(seed: u128, stream: u128) -> Self {
        let inc = (stream << 1) | 1;
        let mut rng = Self { state: 0, inc };
        rng.step();
        rng.state = rng.state.wrapping_add(seed);
        rng.step();
        rng
    }

    #[inline]
    fn step(&mut self) {
        self.state = self.state.wrapping_mul(PCG64_MULTIPLIER).wrapping_add(self.inc);
    }

    #[inline]
    pub fn next_u64(&mut self) -> u64 {
        self.step();
        let xorshifted = ((self.state >> 64) ^ self.state) as u64;
        let rot = (self.state >> 122) as u32;
        xorshifted.rotate_right(rot)
    }

    #[inline]
    pub fn next_u32(&mut self) -> u32 {
        (self.next_u64() >> 32) as u32
    }

    #[inline]
    pub fn next_f64(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) * (1.0 / 9_007_199_254_740_992.0)
    }

    pub fn state(&self) -> (u128, u128) {
        (self.state, self.inc)
    }

    pub fn restore(state: u128, inc: u128) -> Self {
        Self { state, inc: inc | 1 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seed_expansion_is_non_zero() {
        let rng = Xoshiro256PlusPlus::from_seed(TIANYUAN_SEED);
        assert_ne!(rng.state(), [0; 4]);
    }

    #[test]
    fn state_restore_is_exact() {
        let mut rng = Xoshiro256PlusPlus::from_seed(TIANYUAN_SEED);
        for _ in 0..7 {
            let _ = rng.next_u64();
        }
        let state = rng.state();
        let expected: Vec<u64> = (0..32).map(|_| rng.next_u64()).collect();
        let mut restored = Xoshiro256PlusPlus::restore(state);
        let actual: Vec<u64> = (0..32).map(|_| restored.next_u64()).collect();
        assert_eq!(actual, expected);
    }

    #[test]
    fn succession_advances_state() {
        let mut rng = Xoshiro256PlusPlus::from_seed(TIANYUAN_SEED);
        let before = rng.state();
        let first = rng.next_u64();
        let after = rng.state();
        assert_ne!(before, after);
        let second = rng.next_u64();
        assert_ne!(first, second);
    }

    #[test]
    fn pcg64_is_deterministic_and_restorable() {
        let mut a = Pcg64::from_seed(TIANYUAN_SEED as u128, PCG64_DEFAULT_STREAM);
        let mut b = Pcg64::from_seed(TIANYUAN_SEED as u128, PCG64_DEFAULT_STREAM);
        let first_a: Vec<u64> = (0..16).map(|_| a.next_u64()).collect();
        let first_b: Vec<u64> = (0..16).map(|_| b.next_u64()).collect();
        assert_eq!(first_a, first_b);
        let (st, inc) = a.state();
        let tail_a: Vec<u64> = (0..16).map(|_| a.next_u64()).collect();
        let mut restored = Pcg64::restore(st, inc);
        let tail_r: Vec<u64> = (0..16).map(|_| restored.next_u64()).collect();
        assert_eq!(tail_a, tail_r);
        let f = restored.next_f64();
        assert!((0.0..1.0).contains(&f));
    }
}