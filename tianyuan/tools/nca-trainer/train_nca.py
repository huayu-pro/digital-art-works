#!/usr/bin/env python3
"""
TIANYUAN Round 07 — 16-Channel Self-Healing Neural Cellular Automata Trainer
Mordvintsev et al. (2020) Growing + Persistent + Regenerating Damage-Pool NCA.

Architecture (exact match to packages/gpu-nca/src/shaders/nca_step.wgsl):
  - State: 16 channels (4 visible RGBA + 12 hidden communication channels)
  - Perception: fixed 3x3 Identity / SobelX(/8) / SobelY(/8) -> 48 channels
  - Update MLP: Conv1x1(48 -> 96) + ReLU -> Conv1x1(96 -> 16, zero-initialized)
  - Total parameters: 48*96 + 96 + 96*16 + 16 = 6,256 (~25 KB .nca.bin)
  - Stochastic async update mask: p = 0.5
  - Pre & post 3x3 max-pool Alive Masking: max(alpha) > 0.1
"""

from __future__ import annotations

import argparse
import math
import os
import struct
import time
import zlib
from pathlib import Path
from typing import Callable

import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F

NCA_CHANNELS = 16
NCA_VISIBLE_CHANNELS = 4
NCA_PERCEPTION_CHANNELS = 48
NCA_HIDDEN_DIM = 96
NCA_PARAM_COUNT = 6256
NCA_WEIGHTS_MAGIC = 0x4E434131  # "NCA1"
NCA_WEIGHTS_VERSION = 1


def _make_coords(size: int) -> tuple[np.ndarray, np.ndarray]:
    lin = np.linspace(-1.0, 1.0, size, dtype=np.float32)
    yy, xx = np.meshgrid(lin, lin, indexing="ij")
    return xx, yy


def make_song_caisson_target(size: int = 64) -> torch.Tensor:
    """宋代八角莲花藻井: Song Dynasty octagonal lotus caisson in mineral pigments."""
    xx, yy = _make_coords(size)
    r = np.sqrt(xx * xx + yy * yy)
    theta = np.arctan2(yy, xx)

    # Octagonal radius metric: max(|x|, |y|, (|x|+|y|)/sqrt(2))
    oct_r = np.maximum(
        np.maximum(np.abs(xx), np.abs(yy)),
        (np.abs(xx) + np.abs(yy)) * (1.0 / math.sqrt(2.0)),
    )

    rgba = np.zeros((4, size, size), dtype=np.float32)

    # 1. Outer octagonal timber coffer frame (Pine Soot + Gold rim), generous zero-moat
    outer_frame = (oct_r <= 0.62) & (oct_r >= 0.49)
    outer_gold = (oct_r <= 0.62) & (oct_r >= 0.57)
    inner_gold = (oct_r <= 0.52) & (oct_r >= 0.47)

    # 2. Inner recessed well (deep Azurite)
    well = r <= 0.48

    # 3. 8-fold lotus petals & 8 radial timber ribs
    cos8 = np.cos(8.0 * theta)
    petal_env = 0.29 + 0.13 * np.maximum(0.0, cos8)
    petals = (r <= petal_env) & (r >= 0.13)
    petal_vein = (np.abs(np.sin(4.0 * theta)) < 0.14) & (r <= 0.49) & (r >= 0.11)

    # 4. Central Cinnabar boss with gold core
    boss = r <= 0.15
    core = r <= 0.065

    # Paint layers (premultiplied-friendly [0..1] RGBA)
    alpha = np.zeros((size, size), dtype=np.float32)
    rgb = np.zeros((3, size, size), dtype=np.float32)

    # Deep Azurite well base
    mask = well
    rgb[:, mask] = np.array([[0.16], [0.40], [0.58]], dtype=np.float32)
    alpha[mask] = 1.0

    # Outer pine-soot octagonal frame
    mask = outer_frame
    rgb[:, mask] = np.array([[0.12], [0.11], [0.10]], dtype=np.float32)
    alpha[mask] = 1.0

    # Gold leaf rims & radial ribs
    mask = outer_gold | inner_gold | petal_vein
    rgb[:, mask] = np.array([[0.90], [0.76], [0.30]], dtype=np.float32)
    alpha[mask] = 1.0

    # Xuan-white / pale-azurite lotus petals
    mask = petals
    rgb[:, mask] = np.array([[0.88], [0.85], [0.76]], dtype=np.float32)
    alpha[mask] = 1.0

    # Cinnabar boss & gold center
    rgb[:, boss] = np.array([[0.82], [0.22], [0.14]], dtype=np.float32)
    alpha[boss] = 1.0
    rgb[:, core] = np.array([[0.95], [0.84], [0.38]], dtype=np.float32)
    alpha[core] = 1.0

    rgba[:3] = rgb * alpha[None, :, :]
    rgba[3] = alpha
    return torch.from_numpy(rgba)


def make_stele_lattice_target(size: int = 64) -> torch.Tensor:
    """北宋碑额几何回纹: Northern Song stele header interlocking Huiwen key-fret lattice."""
    xx, yy = _make_coords(size)
    ax = np.abs(xx)
    ay = np.abs(yy)
    cheb = np.maximum(ax, ay)

    alpha = np.zeros((size, size), dtype=np.float32)
    rgb = np.zeros((3, size, size), dtype=np.float32)

    # Solid stele slab backing with generous zero-moat
    slab = cheb <= 0.60
    rgb[:, slab] = np.array([[0.13], [0.12], [0.11]], dtype=np.float32)
    alpha[slab] = 1.0

    # Concentric Song key-fret (Huiwen) channels in Xuan paper / Gold
    ring1 = (cheb <= 0.57) & (cheb >= 0.49)
    ring2 = (cheb <= 0.42) & (cheb >= 0.35)
    ring3 = (cheb <= 0.28) & (cheb >= 0.21)
    cross_x = (ax <= 0.05) & (ay <= 0.57)
    cross_y = (ay <= 0.05) & (ax <= 0.57)

    # Notches to create authentic interlocking meander topology
    notch_h = (ay < 0.11) & (ax > 0.28) & (ax < 0.49)
    notch_v = (ax < 0.11) & (ay > 0.28) & (ay < 0.49)
    fret = (ring1 | ring2 | ring3 | cross_x | cross_y) & ~(notch_h | notch_v)

    rgb[:, fret] = np.array([[0.86], [0.81], [0.66]], dtype=np.float32)
    alpha[fret] = 1.0

    # Central Cinnabar seal cartouche + 4 corner azurite studs
    seal = cheb <= 0.14
    seal_inner = cheb <= 0.065
    corners = (np.abs(ax - 0.45) <= 0.05) & (np.abs(ay - 0.45) <= 0.05)
    rgb[:, seal] = np.array([[0.80], [0.20], [0.13]], dtype=np.float32)
    rgb[:, seal_inner] = np.array([[0.93], [0.80], [0.34]], dtype=np.float32)
    rgb[:, corners] = np.array([[0.22], [0.54], [0.72]], dtype=np.float32)

    rgba = np.zeros((4, size, size), dtype=np.float32)
    rgba[:3] = rgb * alpha[None, :, :]
    rgba[3] = alpha
    return torch.from_numpy(rgba)


def make_taiji_manifold_target(size: int = 64) -> torch.Tensor:
    """对偶拓扑环面: Dual topological torus / Taiji harmonic manifold."""
    xx, yy = _make_coords(size)
    r = np.sqrt(xx * xx + yy * yy)

    alpha = np.zeros((size, size), dtype=np.float32)
    rgb = np.zeros((3, size, size), dtype=np.float32)

    outer_disc = r <= 0.59
    outer_ring = (r <= 0.59) & (r >= 0.52)

    # Dual Yin-Yang / Torus lobes centered at (0, +/- 0.26)
    d_top = np.sqrt(xx * xx + (yy + 0.26) ** 2)
    d_bot = np.sqrt(xx * xx + (yy - 0.26) ** 2)

    yang_side = (xx >= 0.0) & outer_disc
    yang_side = (yang_side | (d_top <= 0.26)) & ~(d_bot <= 0.26) & outer_disc
    yin_side = outer_disc & ~yang_side

    # Dual harmonic eyes
    eye_top = d_top <= 0.10
    eye_bot = d_bot <= 0.10

    rgb[:, yin_side] = np.array([[0.15], [0.42], [0.64]], dtype=np.float32)
    rgb[:, yang_side] = np.array([[0.84], [0.24], [0.16]], dtype=np.float32)
    rgb[:, eye_top] = np.array([[0.15], [0.42], [0.64]], dtype=np.float32)
    rgb[:, eye_bot] = np.array([[0.84], [0.24], [0.16]], dtype=np.float32)
    rgb[:, outer_ring] = np.array([[0.91], [0.78], [0.34]], dtype=np.float32)

    alpha[outer_disc] = 1.0
    rgba = np.zeros((4, size, size), dtype=np.float32)
    rgba[:3] = rgb * alpha[None, :, :]
    rgba[3] = alpha
    return torch.from_numpy(rgba)


TARGETS: dict[str, Callable[[int], torch.Tensor]] = {
    "song_caisson": make_song_caisson_target,
    "stele_lattice": make_stele_lattice_target,
    "taiji_manifold": make_taiji_manifold_target,
}


class NcaModel(nn.Module):
    """Exact 16-channel Mordvintsev NCA with 6,256 learnable parameters."""

    def __init__(self, fire_rate: float = 0.5, alive_threshold: float = 0.1) -> None:
        super().__init__()
        self.fire_rate = fire_rate
        self.alive_threshold = alive_threshold

        # Fixed 3x3 perception filters: Identity, SobelX / 8, SobelY / 8
        ident = torch.tensor([[0.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 0.0]])
        sobel_x = torch.tensor([[-1.0, 0.0, 1.0], [-2.0, 0.0, 2.0], [-1.0, 0.0, 1.0]]) / 8.0
        sobel_y = sobel_x.t().contiguous()
        kernels = torch.stack([ident, sobel_x, sobel_y], dim=0)  # [3, 3, 3]
        # Repeat for 16 channels -> [48, 1, 3, 3] grouped depthwise conv
        weight = kernels.repeat(NCA_CHANNELS, 1, 1).unsqueeze(1).contiguous()
        self.register_buffer("perception_weight", weight)

        self.fc1 = nn.Conv2d(NCA_PERCEPTION_CHANNELS, NCA_HIDDEN_DIM, kernel_size=1, bias=True)
        self.fc2 = nn.Conv2d(NCA_HIDDEN_DIM, NCA_CHANNELS, kernel_size=1, bias=True)
        nn.init.zeros_(self.fc2.weight)
        nn.init.zeros_(self.fc2.bias)

        total_params = sum(p.numel() for p in self.parameters())
        assert total_params == NCA_PARAM_COUNT, f"Expected {NCA_PARAM_COUNT}, got {total_params}"

    def perceive(self, x: torch.Tensor) -> torch.Tensor:
        return F.conv2d(x, self.perception_weight, padding=1, groups=NCA_CHANNELS)

    def alive_mask(self, x: torch.Tensor) -> torch.Tensor:
        alpha = x[:, 3:4, :, :]
        return F.max_pool2d(alpha, kernel_size=3, stride=1, padding=1) > self.alive_threshold

    def forward(self, x: torch.Tensor, fire_rate: float | None = None) -> torch.Tensor:
        rate = self.fire_rate if fire_rate is None else fire_rate
        pre_life = self.alive_mask(x)

        y = self.perceive(x)
        dx = self.fc2(F.relu(self.fc1(y)))

        if rate < 1.0:
            rand_mask = (torch.rand_like(x[:, :1, :, :]) < rate).to(x.dtype)
            x = x + dx * rand_mask
        else:
            x = x + dx

        post_life = self.alive_mask(x)
        life = (pre_life & post_life).to(x.dtype)
        return x * life


def make_seed(batch_size: int, height: int, width: int, device: torch.device) -> torch.Tensor:
    seed = torch.zeros((batch_size, NCA_CHANNELS, height, width), dtype=torch.float32, device=device)
    seed[:, 3:, height // 2, width // 2] = 1.0
    return seed


def apply_damage_batch(x: torch.Tensor, rng: np.random.Generator) -> torch.Tensor:
    """Apply biological damage to at most 2 grown items per batch (keeping 5+ persistent)."""
    out = x.clone()
    b, _, h, w = out.shape
    cx, cy = w // 2, h // 2
    yy, xx = np.ogrid[:h, :w]

    damaged = 0
    for i in range(b):
        alive_pixels = int((out[i, 3] > 0.1).sum().item())
        if alive_pixels < 45:
            continue
        if damaged == 0:
            # Explicit 50% half-plane amputation (trains full half-body regeneration)
            side = int(rng.integers(0, 4))
            if side == 0:
                out[i, :, :, cx:] = 0.0
            elif side == 1:
                out[i, :, :, :cx] = 0.0
            elif side == 2:
                out[i, :, cy:, :] = 0.0
            else:
                out[i, :, :cy, :] = 0.0
            damaged += 1
        elif damaged == 1:
            # Random circular excision
            rcx = float(rng.uniform(0.30 * w, 0.70 * w))
            rcy = float(rng.uniform(0.30 * h, 0.70 * h))
            rad = float(rng.uniform(0.20 * w, 0.34 * w))
            mask = torch.from_numpy(((xx - rcx) ** 2 + (yy - rcy) ** 2) <= rad * rad).to(out.device)
            out[i, :, mask] = 0.0
            damaged += 1
            break
    return out


def compute_iou(a: torch.Tensor, b: torch.Tensor, threshold: float = 0.5) -> float:
    ma = a[3] > threshold
    mb = b[3] > threshold
    inter = (ma & mb).sum().item()
    union = (ma | mb).sum().item()
    return float(inter) / max(1.0, float(union))


@torch.no_grad()
def verify_self_healing_160x90(model: NcaModel, target_64: torch.Tensor) -> tuple[float, float]:
    """Run exact acceptance test on 160x90 grid: 120 steady -> right 50% zero -> 240 heal."""
    model.eval()
    h, w = 90, 160
    x = make_seed(1, h, w, target_64.device)
    for _ in range(120):
        x = model(x)
    steady = x[0].clone()

    damaged = x.clone()
    damaged[:, :, :, w // 2 :] = 0.0

    healed = damaged
    for _ in range(240):
        healed = model(healed)

    iou = compute_iou(steady[:4], healed[0, :4], threshold=0.5)
    rmse = float(torch.sqrt(F.mse_loss(steady[:4], healed[0, :4])).item())
    return iou, rmse


def export_nca_bin(model: NcaModel, out_path: Path, target_w: int = 64, target_h: int = 64) -> None:
    """Export compact 25,088-byte .nca.bin with W1[96,48], b1[96], W2_T[96,16], b2[16]."""
    w1_raw = model.fc1.weight.detach().cpu().numpy().reshape(NCA_HIDDEN_DIM, NCA_PERCEPTION_CHANNELS).astype("<f4")
    # Reorder perception columns from PyTorch grouped-conv [id(c0),sx(c0),sy(c0),...]
    # to WGSL vec4-aligned [id(0..15), sx(0..15), sy(0..15)] for zero-swizzle dot products.
    perm = [c * 3 + 0 for c in range(NCA_CHANNELS)] + [c * 3 + 1 for c in range(NCA_CHANNELS)] + [c * 3 + 2 for c in range(NCA_CHANNELS)]
    w1 = np.ascontiguousarray(w1_raw[:, perm], dtype="<f4")
    b1 = model.fc1.bias.detach().cpu().numpy().reshape(NCA_HIDDEN_DIM).astype("<f4")
    # Transpose W2 from [16, 96] to [96, 16] so WGSL processes 4 hidden units -> 4 vec4 outputs directly.
    w2_t = model.fc2.weight.detach().cpu().numpy().reshape(NCA_CHANNELS, NCA_HIDDEN_DIM).T.astype("<f4")
    b2 = model.fc2.bias.detach().cpu().numpy().reshape(NCA_CHANNELS).astype("<f4")

    payload = w1.tobytes() + b1.tobytes() + w2_t.tobytes() + b2.tobytes()
    assert len(payload) == NCA_PARAM_COUNT * 4, f"Unexpected payload size: {len(payload)}"
    crc = zlib.crc32(payload) & 0xFFFFFFFF

    header = struct.pack(
        "<12I4I",
        NCA_WEIGHTS_MAGIC,
        NCA_WEIGHTS_VERSION,
        NCA_CHANNELS,
        NCA_PERCEPTION_CHANNELS,
        NCA_HIDDEN_DIM,
        NCA_PARAM_COUNT,
        target_w,
        target_h,
        crc,
        80,
        45,
        0,
        0,
        0,
        0,
        0,
    )
    assert len(header) == 64
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(header + payload)


def train_target(
    name: str,
    out_dir: Path,
    steps: int = 1200,
    pool_size: int = 128,
    batch_size: int = 6,
    seed: int = 42,
) -> None:
    t0 = time.perf_counter()
    torch.manual_seed(seed)
    rng = np.random.default_rng(seed)
    device = torch.device("cpu")

    size = 44
    target = TARGETS[name](size).to(device)
    target_batch = target.unsqueeze(0).expand(batch_size, -1, -1, -1)

    model = NcaModel(fire_rate=0.5, alive_threshold=0.1).to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=3e-3)
    scheduler = torch.optim.lr_scheduler.MultiStepLR(
        optimizer, milestones=[int(steps * 0.65), int(steps * 0.85)], gamma=0.3
    )

    pool = make_seed(pool_size, size, size, device)
    warmup_steps = min(250, steps // 4)

    for step in range(steps):
        model.train()
        if step < warmup_steps:
            x0 = make_seed(batch_size, size, size, device)
            idx = None
        else:
            idx = rng.choice(pool_size, size=batch_size, replace=False)
            x0 = pool[idx].clone()
            with torch.no_grad():
                losses_per_item = ((x0[:, :4] - target_batch) ** 2).mean(dim=(1, 2, 3))
                worst = int(torch.argmax(losses_per_item).item())
                x0[worst] = make_seed(1, size, size, device)[0]
                x0 = apply_damage_batch(x0, rng)

        n_rollout = int(rng.integers(48, 64)) if step < warmup_steps else int(rng.integers(56, 76))
        x = x0
        for _ in range(n_rollout):
            x = model(x)

        vis_loss = F.mse_loss(x[:, :4], target_batch)
        overflow_loss = (
            ((x[:, :4] - x[:, :4].clamp(0.0, 1.0)) ** 2).mean()
            + ((x - x.clamp(-1.5, 1.5)) ** 2).mean()
        )
        loss = vis_loss + 0.5 * overflow_loss

        optimizer.zero_grad()
        loss.backward()
        for p in model.parameters():
            if p.grad is not None:
                p.grad.data.div_(p.grad.data.norm() + 1e-8)
        optimizer.step()
        scheduler.step()

        if idx is not None:
            pool[idx] = x.detach().clamp(-4.0, 4.0)
        elif step == warmup_steps - 1:
            # Seed the persistent pool with grown states from the end of Stage 1
            with torch.no_grad():
                grown = x.detach().clamp(-4.0, 4.0)
                for p_i in range(pool_size):
                    pool[p_i] = grown[p_i % batch_size]

        if (step + 1) % 200 == 0 or step == steps - 1:
            elapsed = time.perf_counter() - t0
            print(f"[{name}] step {step + 1:4d}/{steps} | loss={vis_loss.item():.5f} | {elapsed:.1f}s", flush=True)

    iou, rmse = verify_self_healing_160x90(model, target)
    out_file = out_dir / f"{name}.nca.bin"
    export_nca_bin(model, out_file, size, size)
    print(
        f"[{name}] exported {out_file} ({out_file.stat().st_size} bytes) | "
        f"160x90 50%-damage IoU={iou:.4f}, RMSE={rmse:.4f}"
    )
    min_iou = 0.85 if name == "song_caisson" else 0.75
    if iou < min_iou:
        raise RuntimeError(f"[{name}] failed 160x90 self-healing IoU check: {iou:.4f} < {min_iou}")


def main() -> None:
    torch.set_num_threads(min(8, os.cpu_count() or 4))
    parser = argparse.ArgumentParser(description="Train 16-ch Damage-Pool NCA weights for TIANYUAN.")
    parser.add_argument("--target", choices=[*TARGETS.keys(), "all"], default="all")
    parser.add_argument("--steps", type=int, default=1100)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "packages" / "gpu-nca" / "weights",
    )
    args = parser.parse_args()

    selected = list(TARGETS.keys()) if args.target == "all" else [args.target]
    for i, name in enumerate(selected):
        train_target(name, args.out, steps=args.steps, seed=1337 + i * 97)


if __name__ == "__main__":
    main()
