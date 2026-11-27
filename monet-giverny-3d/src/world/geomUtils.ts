import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Normalize attributes and merge an array of BufferGeometries cleanly into 1 Draw Call.
 */
export function mergeMeshParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    throw new Error('mergeMeshParts received empty array');
  }
  const normalized = parts.map((g) => {
    const clean = g.index ? g.toNonIndexed() : g.clone();
    if (!clean.getAttribute('normal')) {
      clean.computeVertexNormals();
    }
    if (!clean.getAttribute('uv')) {
      const count = clean.getAttribute('position').count;
      clean.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    // Strip extra mismatched attributes (e.g. tangent/color) if not universal
    for (const key of Object.keys(clean.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        clean.deleteAttribute(key);
      }
    }
    return clean;
  });

  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) {
    throw new Error('mergeGeometries failed to merge parts');
  }
  return merged;
}

/**
 * Create a custom V-notched water lily pad BufferGeometry lying in XZ plane around Y=0.
 */
export function createLilyPadGeometry(segments = 24): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];

  // 28-degree V-notch opening
  const startAngle = 0.24;
  const endAngle = Math.PI * 2 - 0.24;
  const step = (endAngle - startAngle) / segments;

  for (let i = 0; i < segments; i++) {
    const a0 = startAngle + i * step;
    const a1 = startAngle + (i + 1) * step;

    // Slight organic scalloped radius + slightly upturned outer rim
    const r0 = 0.5 * (1 + 0.04 * Math.sin(a0 * 5));
    const r1 = 0.5 * (1 + 0.04 * Math.sin(a1 * 5));

    const x0 = Math.cos(a0) * r0;
    const z0 = Math.sin(a0) * r0;
    const x1 = Math.cos(a1) * r1;
    const z1 = Math.sin(a1) * r1;
    const rimY0 = 0.018 + 0.008 * Math.sin(a0 * 3);
    const rimY1 = 0.018 + 0.008 * Math.sin(a1 * 3);

    // Triangle (center -> outer0 -> outer1), upward normal
    positions.push(0, 0.004, 0, x1, rimY1, z1, x0, rimY0, z0);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(0.5, 0.5, 0.5 + x1, 0.5 + z1, 0.5 + x0, 0.5 + z0);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}
