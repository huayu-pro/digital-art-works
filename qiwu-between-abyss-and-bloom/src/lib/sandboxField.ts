import Matter from 'matter-js';
import {
  ENTANGLED_CONCEPT_PAIRS,
  type EntangledConceptPairSpec,
  type SandboxBodySpec,
} from '@/data/exhibition';
import { clamp, lerp, smoothstep } from '@/lib/math';

export interface SandboxBodyEntry {
  body: Matter.Body;
  spec: SandboxBodySpec;
  w: number;
  h: number;
  r: number;
  /** 局部坐标系下的有机凸多边形顶点（A 组黑曜石/墨石不规则多面体使用） */
  polyLocal?: Array<{ x: number; y: number }>;
}

export interface ResonanceLink {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  strength: number;
}

export type EntanglementStatus = 'entangled' | 'taut' | 'adrift';

export interface EntangledFilament {
  pair: EntangledConceptPairSpec;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  distance: number;
  maxThreshold: number;
  stretchRatio: number;
  status: EntanglementStatus;
  tremorAmp: number;
}

export interface FilamentSnapEvent {
  pair: EntangledConceptPairSpec;
  midX: number;
  midY: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export interface InvisibleVortexNode {
  id: 'attractor' | 'repulsor';
  x: number;
  y: number;
  radius: number;
  activeInfluence: number;
  phase: number;
}

export interface InterferenceRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  startRadius: number;
  maxRadius: number;
  intensity: number;
  crossPole: boolean;
  accentHex: string;
  secondaryHex: string;
  angleOffset: number;
  subtle?: boolean;
}

export interface EmergentFieldOptions {
  width: number;
  height: number;
  scale: number;
  liminalBlend: number;
  abyssBlend: number;
  bloomBlend: number;
  draggedBody: Matter.Body | null;
  dtSec: number;
}

const MAX_RESONANCE_LINKS = 6;
const MAX_BLOOM_ANGULAR_SPEED = 0.095;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const int = Number.parseInt(clean, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function getEffectiveRadius(entry: SandboxBodyEntry): number {
  if (entry.spec.kind === 'tablet') {
    return Math.hypot(entry.w, entry.h) * 0.36;
  }
  return entry.r;
}

/**
 * 设计五 (1)：计算并驱动 3 组哲学概念纠缠对（Entangled Concept Pairs）
 * - 当二者距离进入阈值内，之间自动生长出一根随张力拉长、震颤或断裂的极细光丝
 * - 当被外力拉出阈值瞬间触发断裂事件（FilamentSnapEvent），释放微火花与回缩弦波
 */
export function stepEntangledConceptPairs(
  entries: readonly SandboxBodyEntry[],
  prevConnectedIds: Set<string>,
  opts: {
    width: number;
    height: number;
    scale: number;
    tension: number;
    simTime: number;
    draggedBody: Matter.Body | null;
  },
): {
  filaments: EntangledFilament[];
  snaps: FilamentSnapEvent[];
} {
  const { width, height, scale, tension, draggedBody } = opts;
  const byId = new Map<string, SandboxBodyEntry>();
  for (let i = 0; i < entries.length; i++) {
    byId.set(entries[i].spec.id, entries[i]);
  }

  const maxThreshold = clamp(Math.min(width, height) * 0.62, 240 * scale, 420 * scale);
  const idealEqDist = 148 * scale;
  const filaments: EntangledFilament[] = [];
  const snaps: FilamentSnapEvent[] = [];

  for (let i = 0; i < ENTANGLED_CONCEPT_PAIRS.length; i++) {
    const pair = ENTANGLED_CONCEPT_PAIRS[i];
    const entryA = byId.get(pair.abyssBodyId);
    const entryB = byId.get(pair.bloomBodyId);
    if (!entryA || !entryB) continue;

    const ax = entryA.body.position.x;
    const ay = entryA.body.position.y;
    const bx = entryB.body.position.x;
    const by = entryB.body.position.y;

    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy);
    const stretchRatio = dist / Math.max(maxThreshold, 1);

    if (dist <= maxThreshold && dist > 4) {
      prevConnectedIds.add(pair.id);
      const nx = dx / dist;
      const ny = dy / dist;
      const status: EntanglementStatus = stretchRatio >= 0.72 ? 'taut' : 'entangled';

      // 纠缠弦微弹力：远于平衡距离时轻柔互牵，使纠缠对在场内保持有机呼吸联结
      const deltaDist = dist - idealEqDist;
      const springK = tension > 0.65 ? 0.000048 : tension < 0.3 ? 0.000024 : 0.000062;
      const pullMag = clamp(deltaDist * springK, -0.00018, 0.00024);

      if (entryA.body !== draggedBody) {
        Matter.Body.applyForce(entryA.body, entryA.body.position, {
          x: nx * pullMag * entryA.body.mass,
          y: ny * pullMag * entryA.body.mass,
        });
      }
      if (entryB.body !== draggedBody) {
        Matter.Body.applyForce(entryB.body, entryB.body.position, {
          x: -nx * pullMag * entryB.body.mass,
          y: -ny * pullMag * entryB.body.mass,
        });
      }

      const relSpeed = Math.hypot(
        entryA.body.velocity.x - entryB.body.velocity.x,
        entryA.body.velocity.y - entryB.body.velocity.y,
      );
      const tremorAmp =
        status === 'taut'
          ? lerp(3.2, 8.5, clamp((stretchRatio - 0.72) / 0.28, 0, 1)) + Math.min(relSpeed * 0.8, 3.5)
          : lerp(1.2, 2.8, stretchRatio) + Math.min(relSpeed * 0.45, 2.0);

      filaments.push({
        pair,
        ax,
        ay,
        bx,
        by,
        distance: dist,
        maxThreshold,
        stretchRatio,
        status,
        tremorAmp,
      });
    } else {
      if (prevConnectedIds.has(pair.id)) {
        prevConnectedIds.delete(pair.id);
        snaps.push({
          pair,
          midX: (ax + bx) * 0.5,
          midY: (ay + by) * 0.5,
          ax,
          ay,
          bx,
          by,
        });
      }
      filaments.push({
        pair,
        ax,
        ay,
        bx,
        by,
        distance: dist,
        maxThreshold,
        stretchRatio,
        status: 'adrift',
        tremorAmp: 0,
      });
    }
  }

  return { filaments, snaps };
}

/**
 * 设计五 (2)：不可见空间微力场锚点（1~2 个随 tension 缓慢游移的静默引力/排斥漩涡）
 * 使漂浮的词句与光核自然形成局部绕行或聚散，呈现有机的生命节律
 */
export function applyInvisibleVortices(
  entries: readonly SandboxBodyEntry[],
  opts: {
    width: number;
    height: number;
    scale: number;
    tension: number;
    simTime: number;
    draggedBody: Matter.Body | null;
  },
): InvisibleVortexNode[] {
  const { width, height, scale, tension, simTime, draggedBody } = opts;
  const tempo = lerp(0.16, 0.34, tension);

  // 漩涡 I：静默回旋引力涡（李萨如慢轨游移）
  const v1x = width * (0.36 + 0.14 * Math.sin(simTime * tempo + 0.4));
  const v1y = height * (0.48 + 0.14 * Math.cos(simTime * tempo * 0.82 + 1.1));
  const v1Radius = Math.min(width, height) * 0.32;

  // 漩涡 II：静默散射微斥涡
  const v2x = width * (0.66 + 0.13 * Math.cos(simTime * tempo * 0.91 + 2.3));
  const v2y = height * (0.52 + 0.13 * Math.sin(simTime * tempo * 0.74 + 0.7));
  const v2Radius = Math.min(width, height) * 0.27;

  const vortices: InvisibleVortexNode[] = [
    {
      id: 'attractor',
      x: v1x,
      y: v1y,
      radius: v1Radius,
      activeInfluence: 0,
      phase: simTime * 0.48,
    },
    {
      id: 'repulsor',
      x: v2x,
      y: v2y,
      radius: v2Radius,
      activeInfluence: 0,
      phase: -simTime * 0.54,
    },
  ];

  // 深渊沉底态降低漩涡扰动以保沉静，临界与破茧态充分激活有机绕行
  const vortexActivity = lerp(0.28, 1.0, smoothstep(0.22, 0.58, tension));

  for (let i = 0; i < entries.length; i++) {
    const { body } = entries[i];
    if (body === draggedBody) continue;
    const m = body.mass;

    // 作用漩涡 I（切向公转绕行 + 柔和轨道势井）
    const dx1 = body.position.x - v1x;
    const dy1 = body.position.y - v1y;
    const d1 = Math.hypot(dx1, dy1);
    if (d1 > 6 && d1 < v1Radius) {
      const u1 = 1 - d1 / v1Radius;
      const bell = 4 * u1 * (1 - u1);
      vortices[0].activeInfluence = Math.max(vortices[0].activeInfluence, bell);
      const nx = dx1 / d1;
      const ny = dy1 / d1;
      const tx = -ny;
      const ty = nx;
      const radialInward = d1 > 64 * scale ? -0.000048 * bell : 0.000052 * (1 - d1 / (64 * scale));
      const swirl = 0.000095 * bell;
      Matter.Body.applyForce(body, body.position, {
        x: (nx * radialInward + tx * swirl) * m * vortexActivity,
        y: (ny * radialInward + ty * swirl) * m * vortexActivity,
      });
    }

    // 作用漩涡 II（轻柔散射绕行 + 防聚团分流）
    const dx2 = body.position.x - v2x;
    const dy2 = body.position.y - v2y;
    const d2 = Math.hypot(dx2, dy2);
    if (d2 > 6 && d2 < v2Radius) {
      const u2 = 1 - d2 / v2Radius;
      vortices[1].activeInfluence = Math.max(vortices[1].activeInfluence, u2);
      const nx = dx2 / d2;
      const ny = dy2 / d2;
      const tx = ny;
      const ty = -nx;
      const outward = u2 * u2 * 0.000076;
      const swirl = u2 * 0.000072;
      Matter.Body.applyForce(body, body.position, {
        x: (nx * outward + tx * swirl) * m * vortexActivity,
        y: (ny * outward + ty * swirl) * m * vortexActivity,
      });
    }
  }

  return vortices;
}

/**
 * 渲染哲学概念纠缠光丝（随张力拉长、驻波震颤，逼近断裂阈值时泛起炽焰微光）
 */
export function drawEntangledFilaments(
  ctx: CanvasRenderingContext2D,
  filaments: readonly EntangledFilament[],
  simTime: number,
  tension: number,
): void {
  if (filaments.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';

  for (let i = 0; i < filaments.length; i++) {
    const f = filaments[i];
    if (f.status === 'adrift') continue;

    const dx = f.bx - f.ax;
    const dy = f.by - f.ay;
    const dist = Math.max(f.distance, 1);
    const nx = -dy / dist;
    const ny = dx / dist;

    const isTaut = f.status === 'taut';
    const freq = isTaut ? 24.0 : 8.5;
    const wave = Math.sin(simTime * freq + i * 2.1) * f.tremorAmp;
    const mx = (f.ax + f.bx) * 0.5 + nx * wave;
    const my = (f.ay + f.by) * 0.5 + ny * wave;

    const alpha = isTaut
      ? lerp(0.68, 0.35, clamp((f.stretchRatio - 0.72) / 0.28, 0, 1))
      : lerp(0.56, 0.36, f.stretchRatio);

    const grad = ctx.createLinearGradient(f.ax, f.ay, f.bx, f.by);
    grad.addColorStop(0, `rgba(155, 160, 171, ${(alpha * 0.85).toFixed(3)})`);
    grad.addColorStop(
      0.5,
      isTaut
        ? `rgba(255, 68, 26, ${(alpha * 1.1).toFixed(3)})`
        : tension > 0.6
          ? `rgba(242, 184, 114, ${alpha.toFixed(3)})`
          : `rgba(237, 235, 228, ${(alpha * 0.9).toFixed(3)})`,
    );
    grad.addColorStop(1, `rgba(242, 184, 114, ${(alpha * 0.92).toFixed(3)})`);

    // 主纠缠光丝
    ctx.setLineDash(isTaut ? [3, 3] : []);
    ctx.lineWidth = isTaut ? 0.75 : 1.05;
    ctx.strokeStyle = grad;
    ctx.beginPath();
    ctx.moveTo(f.ax, f.ay);
    ctx.quadraticCurveTo(mx, my, f.bx, f.by);
    ctx.stroke();

    // 紧绷态副谐波震颤丝
    if (isTaut) {
      const subMx = (f.ax + f.bx) * 0.5 - nx * wave * 0.75;
      const subMy = (f.ay + f.by) * 0.5 - ny * wave * 0.75;
      ctx.setLineDash([]);
      ctx.lineWidth = 0.5;
      ctx.strokeStyle = `rgba(255, 68, 26, ${(alpha * 0.48).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(f.ax, f.ay);
      ctx.quadraticCurveTo(subMx, subMy, f.bx, f.by);
      ctx.stroke();
    }

    // 弦心微星节点
    ctx.setLineDash([]);
    ctx.fillStyle = isTaut ? '#FF441A' : '#F2B872';
    ctx.beginPath();
    ctx.arc(mx, my, isTaut ? 2.2 : 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * 渲染不可见微力场漩涡的极微弱流线暗示（仅当刚体途经受偏转时浮现 0.05~0.11 透明度的极细断弧）
 */
export function drawInvisibleVortexHints(
  ctx: CanvasRenderingContext2D,
  vortices: readonly InvisibleVortexNode[],
): void {
  ctx.save();
  for (let i = 0; i < vortices.length; i++) {
    const v = vortices[i];
    if (v.activeInfluence < 0.08) continue;
    const alpha = clamp(v.activeInfluence * 0.12, 0.02, 0.12);
    ctx.strokeStyle =
      v.id === 'attractor'
        ? `rgba(242, 184, 114, ${alpha.toFixed(3)})`
        : `rgba(155, 160, 171, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 0.65;
    ctx.setLineDash([4, 9]);
    ctx.beginPath();
    ctx.arc(v.x, v.y, v.radius * 0.46, v.phase, v.phase + Math.PI * 1.15);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 概念间微力场（Emergent Pairwise Interaction）
 */
export function applyEmergentPairwiseForces(
  entries: readonly SandboxBodyEntry[],
  opts: EmergentFieldOptions,
): ResonanceLink[] {
  const {
    width,
    height,
    scale,
    liminalBlend,
    abyssBlend,
    bloomBlend,
    draggedBody,
    dtSec,
  } = opts;

  const links: ResonanceLink[] = [];
  const count = entries.length;
  const frameScale = clamp(dtSec * 60, 0.25, 2);

  for (let i = 0; i < count; i++) {
    const { body, spec } = entries[i];

    const baseFriction = spec.group === 'abyss' ? 0.34 : 0.1;
    const abyssFriction = spec.group === 'abyss' ? 0.72 : 0.56;
    body.friction = lerp(baseFriction, abyssFriction, abyssBlend);
    body.frictionStatic = lerp(0.45, 0.92, abyssBlend);

    const baseRestitution = spec.group === 'abyss' ? 0.32 : 0.56;
    body.restitution = lerp(baseRestitution, 0.08, abyssBlend);

    if (abyssBlend > 0.06 && body !== draggedBody) {
      const depthWeight = smoothstep(height * 0.5, height * 0.88, body.position.y);
      if (depthWeight > 0.01) {
        const speed = Math.hypot(body.velocity.x, body.velocity.y);
        const lowSpeedSettle = 1 - smoothstep(0.25, 2.2, speed);
        const linDamp = Math.pow(
          1 - abyssBlend * depthWeight * (0.045 + lowSpeedSettle * 0.095),
          frameScale,
        );
        const angDamp = Math.pow(1 - abyssBlend * depthWeight * 0.16, frameScale);
        Matter.Body.setVelocity(body, {
          x: body.velocity.x * linDamp,
          y: body.velocity.y * (0.5 + 0.5 * linDamp),
        });
        Matter.Body.setAngularVelocity(body, body.angularVelocity * angDamp);
      }
    }

    if (bloomBlend > 0.05) {
      const glideDamp = Math.pow(0.992, frameScale);
      const nextAng = clamp(
        body.angularVelocity * glideDamp,
        -MAX_BLOOM_ANGULAR_SPEED,
        MAX_BLOOM_ANGULAR_SPEED,
      );
      if (Math.abs(nextAng - body.angularVelocity) > 0.00001) {
        Matter.Body.setAngularVelocity(body, nextAng);
      }
    }
  }

  const crossMaxDist = Math.min(width, height) * 0.4;

  for (let i = 0; i < count; i++) {
    const a = entries[i];
    const rA = getEffectiveRadius(a);

    for (let j = i + 1; j < count; j++) {
      const b = entries[j];
      const rB = getEffectiveRadius(b);

      const dx = b.body.position.x - a.body.position.x;
      const dy = b.body.position.y - a.body.position.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.5) continue;

      const nx = dx / dist;
      const ny = dy / dist;
      const rSum = rA + rB;
      const isCrossPole = a.spec.group !== b.spec.group;

      if (liminalBlend > 0.01) {
        if (isCrossPole) {
          if (dist < crossMaxDist) {
            const eqDist = Math.max(rSum + 44 * scale, 118 * scale);
            const innerGuard = eqDist * 0.78;
            const reducedMass = (2 * a.body.mass * b.body.mass) / (a.body.mass + b.body.mass);

            let radialAccel = 0;
            if (dist > eqDist) {
              const span = Math.max(crossMaxDist - eqDist, 1);
              const u = clamp((dist - eqDist) / span, 0, 1);
              radialAccel = 4 * u * (1 - u) * 0.000072 * liminalBlend;
            } else if (dist < innerGuard) {
              const u = clamp((innerGuard - dist) / Math.max(innerGuard, 1), 0, 1);
              radialAccel = -Math.pow(u, 1.35) * 0.00012 * liminalBlend;
            }

            const orbitBand = Math.exp(-Math.pow((dist - eqDist) / (78 * scale), 2));
            const swirlSign = (i + j) % 2 === 0 ? 1 : -1;
            const tx = -ny * swirlSign;
            const ty = nx * swirlSign;
            const tangentialAccel = 0.000088 * orbitBand * liminalBlend;

            const fx = (nx * radialAccel + tx * tangentialAccel) * reducedMass;
            const fy = (ny * radialAccel + ty * tangentialAccel) * reducedMass;

            if (a.body !== draggedBody) {
              Matter.Body.applyForce(a.body, a.body.position, { x: fx, y: fy });
            }
            if (b.body !== draggedBody) {
              Matter.Body.applyForce(b.body, b.body.position, { x: -fx, y: -fy });
            }

            if (orbitBand > 0.34 && dist > rSum * 0.88) {
              links.push({
                ax: a.body.position.x,
                ay: a.body.position.y,
                bx: b.body.position.x,
                by: b.body.position.y,
                strength: orbitBand * liminalBlend,
              });
            }
          }
        } else {
          const repelRange = Math.max(rSum + 66 * scale, 140 * scale);
          if (dist < repelRange) {
            const u = 1 - dist / repelRange;
            const repelAccel = u * u * 0.000155 * liminalBlend;
            const reducedMass = (2 * a.body.mass * b.body.mass) / (a.body.mass + b.body.mass);
            const fx = nx * repelAccel * reducedMass;
            const fy = ny * repelAccel * reducedMass;

            if (a.body !== draggedBody) {
              Matter.Body.applyForce(a.body, a.body.position, { x: -fx, y: -fy });
            }
            if (b.body !== draggedBody) {
              Matter.Body.applyForce(b.body, b.body.position, { x: fx, y: fy });
            }
          }
        }
      }

      if (abyssBlend > 0.08 && dist < rSum + 18 * scale) {
        if (a.body !== draggedBody && b.body !== draggedBody) {
          const proximity = 1 - dist / (rSum + 18 * scale);
          const visc = clamp(proximity * abyssBlend * 0.08 * frameScale, 0, 0.16);
          const rvx = b.body.velocity.x - a.body.velocity.x;
          const rvy = b.body.velocity.y - a.body.velocity.y;
          Matter.Body.setVelocity(a.body, {
            x: a.body.velocity.x + rvx * visc * 0.5,
            y: a.body.velocity.y + rvy * visc * 0.35,
          });
          Matter.Body.setVelocity(b.body, {
            x: b.body.velocity.x - rvx * visc * 0.5,
            y: b.body.velocity.y - rvy * visc * 0.35,
          });
        }
      }

      if (bloomBlend > 0.08 && dist < rSum + 26 * scale) {
        const u = 1 - dist / (rSum + 26 * scale);
        const softPush = u * u * 0.000065 * bloomBlend;
        const reducedMass = (2 * a.body.mass * b.body.mass) / (a.body.mass + b.body.mass);
        const fx = nx * softPush * reducedMass;
        const fy = ny * softPush * reducedMass;
        if (a.body !== draggedBody) {
          Matter.Body.applyForce(a.body, a.body.position, { x: -fx, y: -fy });
        }
        if (b.body !== draggedBody) {
          Matter.Body.applyForce(b.body, b.body.position, { x: fx, y: fy });
        }
      }
    }
  }

  if (links.length > MAX_RESONANCE_LINKS) {
    links.sort((p, q) => q.strength - p.strength);
    links.length = MAX_RESONANCE_LINKS;
  }

  return links;
}

export function applyDragAngularMomentum(
  body: Matter.Body,
  localOffset: { x: number; y: number },
  ptrVx: number,
  ptrVy: number,
  bloomBlend: number,
): void {
  if (bloomBlend <= 0.15) return;
  const speed = Math.hypot(ptrVx, ptrVy);
  if (speed < 0.6) return;

  const cross = localOffset.x * ptrVy - localOffset.y * ptrVx;
  const leverDist = Math.hypot(localOffset.x, localOffset.y);
  const centerFallback = leverDist < 10 ? ptrVx * 0.00085 - ptrVy * 0.00045 : 0;
  const torqueDelta = clamp(
    (cross * 0.000058 + centerFallback) * bloomBlend,
    -0.014,
    0.014,
  );

  Matter.Body.setAngularVelocity(
    body,
    clamp(body.angularVelocity + torqueDelta, -0.085, 0.085),
  );
}

export function applyFlingAngularMomentum(
  body: Matter.Body,
  localOffset: { x: number; y: number } | null,
  ptrVx: number,
  ptrVy: number,
  tension: number,
): void {
  const bloomBlend = smoothstep(0.58, 0.68, tension);
  if (bloomBlend <= 0.08) return;

  const speed = Math.hypot(ptrVx, ptrVy);
  if (speed < 1.1) return;

  const rx = localOffset?.x ?? 0;
  const ry = localOffset?.y ?? 0;
  const cross = rx * ptrVy - ry * ptrVx;
  const leverDist = Math.hypot(rx, ry);
  const centerFallback = leverDist < 12 ? ptrVx * 0.0024 - ptrVy * 0.0012 : 0;
  const spinImpulse = clamp(
    (cross * 0.00024 + centerFallback) * bloomBlend,
    -0.082,
    0.082,
  );

  Matter.Body.setAngularVelocity(
    body,
    clamp(body.angularVelocity + spinImpulse, -MAX_BLOOM_ANGULAR_SPEED, MAX_BLOOM_ANGULAR_SPEED),
  );
}

export function createInterferenceRipple(
  x: number,
  y: number,
  intensity: number,
  crossPole: boolean,
  tension: number,
  subtle = false,
): InterferenceRipple {
  const clamped = clamp(intensity, 0.18, 1);
  const accentHex =
    tension < 0.3
      ? '#9BA0AB'
      : crossPole
        ? tension > 0.62
          ? '#FF441A'
          : '#F2B872'
        : '#F2B872';
  const secondaryHex =
    tension < 0.3
      ? '#EDEBE4'
      : crossPole
        ? '#1238B5'
        : '#EDEBE4';

  return {
    x,
    y,
    age: 0,
    maxAge: subtle ? 0.65 : lerp(0.88, 1.38, clamped),
    startRadius: subtle ? 5 : 7,
    maxRadius: subtle ? lerp(36, 56, clamped) : lerp(78, 162, clamped),
    intensity: subtle ? clamped * 0.45 : clamped,
    crossPole,
    accentHex,
    secondaryHex,
    angleOffset: Math.random() * Math.PI * 0.5,
    subtle,
  };
}

export function drawResonanceLinks(
  ctx: CanvasRenderingContext2D,
  links: readonly ResonanceLink[],
  tension: number,
): void {
  if (links.length === 0) return;

  ctx.save();
  ctx.lineWidth = 0.55;
  ctx.setLineDash([2.5, 6]);

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
    const alpha = clamp(link.strength * 0.16, 0, 0.16);
    if (alpha < 0.015) continue;

    const grad = ctx.createLinearGradient(link.ax, link.ay, link.bx, link.by);
    grad.addColorStop(0, `rgba(155, 160, 171, ${(alpha * 0.72).toFixed(3)})`);
    grad.addColorStop(
      0.5,
      tension > 0.52
        ? `rgba(255, 68, 26, ${(alpha * 0.85).toFixed(3)})`
        : `rgba(242, 184, 114, ${alpha.toFixed(3)})`,
    );
    grad.addColorStop(1, `rgba(237, 235, 228, ${(alpha * 0.78).toFixed(3)})`);

    ctx.strokeStyle = grad;
    ctx.beginPath();
    ctx.moveTo(link.ax, link.ay);
    ctx.lineTo(link.bx, link.by);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawInterferenceRipples(
  ctx: CanvasRenderingContext2D,
  ripples: InterferenceRipple[],
  dtSec: number,
): void {
  if (ripples.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';

  for (let i = ripples.length - 1; i >= 0; i--) {
    const rp = ripples[i];
    rp.age += dtSec;
    if (rp.age >= rp.maxAge) {
      ripples.splice(i, 1);
      continue;
    }

    const p = clamp(rp.age / rp.maxAge, 0, 1);
    const eased = 1 - Math.pow(1 - p, 2.35);
    const radius = lerp(rp.startRadius, rp.maxRadius, eased);
    const fade = Math.pow(1 - p, 1.55);
    const baseAlpha = (0.34 + rp.intensity * 0.42) * fade;

    ctx.setLineDash([]);
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = hexToRgba(rp.accentHex, baseAlpha);
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
    ctx.stroke();

    if (!rp.subtle) {
      const innerR = Math.max(4, radius * 0.72);
      ctx.setLineDash([2.5, 5.5]);
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = hexToRgba(
        rp.crossPole ? rp.secondaryHex : '#EDEBE4',
        baseAlpha * (rp.crossPole ? 0.82 : 0.56),
      );
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, innerR, rp.angleOffset, rp.angleOffset + Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.lineWidth = 0.75;
      ctx.strokeStyle = hexToRgba('#EDEBE4', baseAlpha * 0.78);
      const tickBaseAngle = rp.angleOffset + p * 0.28;
      const tickLen = 3.5;
      ctx.beginPath();
      for (let k = 0; k < 4; k++) {
        const a = tickBaseAngle + (k * Math.PI) / 2;
        const cosA = Math.cos(a);
        const sinA = Math.sin(a);
        ctx.moveTo(rp.x + cosA * (radius - 1), rp.y + sinA * (radius - 1));
        ctx.lineTo(rp.x + cosA * (radius + tickLen), rp.y + sinA * (radius + tickLen));
      }
      ctx.stroke();

      if (p < 0.26) {
        const crossAlpha = (1 - p / 0.26) * (0.45 + rp.intensity * 0.4);
        ctx.strokeStyle = hexToRgba('#EDEBE4', crossAlpha);
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.moveTo(rp.x - 4, rp.y);
        ctx.lineTo(rp.x + 4, rp.y);
        ctx.moveTo(rp.x, rp.y - 4);
        ctx.lineTo(rp.x, rp.y + 4);
        ctx.stroke();
      }
    }
  }

  ctx.restore();
}
