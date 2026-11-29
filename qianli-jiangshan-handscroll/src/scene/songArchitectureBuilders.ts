import * as THREE from 'three';

export interface SongArchMaterialSet {
  readonly darkTimber: THREE.RawShaderMaterial;
  readonly vermilionWood: THREE.RawShaderMaterial;
  readonly roofTile: THREE.RawShaderMaterial;
  readonly thatchRoof: THREE.RawShaderMaterial;
  readonly plasterWall: THREE.RawShaderMaterial;
  readonly stoneBase: THREE.RawShaderMaterial;
  readonly lanternWindow: THREE.RawShaderMaterial;
  readonly scholarRobe: THREE.RawShaderMaterial;
  readonly boatCanopy: THREE.RawShaderMaterial;
}

/**
 * Generates an authentic Northern Song concave hip-and-gable roof with upturned flying eaves (飞檐起翘).
 * Pivot sits at bottom-center (y = 0 at eave base) for exact stacking on column tops.
 */
export function createCurvedSongRoofGeometry(
  width: number,
  depth: number,
  height: number,
  ridgeRatio = 0.42,
  cornerLift = 0.24,
  segX = 16,
  segZ = 16
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const ridgeHalfW = halfW * ridgeRatio;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    const ax = Math.abs(x);
    const az = Math.abs(z);

    // Distance from central ridge segment [-ridgeHalfW .. +ridgeHalfW] along X
    const dxRidge = Math.max(0, ax - ridgeHalfW) / Math.max(0.001, halfW - ridgeHalfW);
    const dzRidge = az / Math.max(0.001, halfD);
    const radial = Math.min(1, Math.max(dxRidge, dzRidge));

    // Concave Song sweep: steep near ridge, gently flaring out toward eaves
    const slopeY = Math.pow(1 - radial, 1.52) * height;

    // Corner flying-eave upturn (飞檐起翘) strongest at outer four corners
    const cornerFactor = Math.pow((ax / halfW) * (az / halfD), 1.65);
    const liftY = cornerFactor * cornerLift;

    pos.setY(i, slopeY + liftY);
  }

  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates an authentic hexagonal/octagonal Song pavilion upturned roof (攒尖顶).
 */
export function createPavilionRoofGeometry(
  radius: number,
  height: number,
  sides = 6,
  cornerLift = 0.22
): THREE.BufferGeometry {
  const rings = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let r = 0; r <= rings; r++) {
    const frac = r / rings; // 0 = apex, 1 = eave tip
    const rad = frac * radius;
    const baseY = Math.pow(1 - frac, 1.55) * height;

    for (let s = 0; s <= sides; s++) {
      const ang = (s / sides) * Math.PI * 2;
      const isCorner = s % 1 === 0 ? 1 : 0;
      const lift = Math.pow(frac, 2.4) * cornerLift * isCorner;
      positions.push(Math.cos(ang) * rad, baseY + lift, Math.sin(ang) * rad);
      uvs.push(s / sides, frac);
    }
  }

  const stride = sides + 1;
  for (let r = 0; r < rings; r++) {
    for (let s = 0; s < sides; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted Northern Song wooden sampan / fishing skiff hull with upturned prow & stern */
export function createBoatHullGeometry(length = 2.6, width = 0.62, depth = 0.26): THREE.BufferGeometry {
  const segL = 12;
  const segW = 6;
  const geo = new THREE.PlaneGeometry(length, width, segL, segW);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const halfL = length * 0.5;
  const halfW = width * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const u = x / halfL; // -1..1 along hull
    const v = z / halfW; // -1..1 across beam

    // Taper width sharply toward bow and stern
    const beamScale = Math.max(0.06, Math.cos(u * Math.PI * 0.48));
    const nz = z * beamScale;

    // Curved gunwale & upturned bow/stern sheer
    const sheerY = Math.pow(Math.abs(u), 2.2) * depth * 1.15;
    const hullDepth = (1 - v * v) * depth * beamScale;
    const ny = sheerY - hullDepth + depth * 0.55;

    pos.setXYZ(i, x, ny, nz);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Hero Landmark 1: 长虹卧波十字亭桥 (16.5-unit multi-bay arched timber bridge + double-eave cross pavilion)
 * Bottom-center pivot at water level y = 0.0.
 */
export function createCrossPavilionBridge(mats: SongArchMaterialSet): THREE.Group {
  const group = new THREE.Group();
  const span = 16.8;
  const deckW = 1.38;
  const baseDeckY = 1.32;
  const archRise = 0.36;

  const deckYAt = (lx: number): number => {
    const t = Math.max(-1, Math.min(1, lx / (span * 0.5)));
    return baseDeckY + (1 - t * t) * archRise;
  };

  // 1) Arched timber bridge deck planks
  const deckSegs = 28;
  const deckGeo = new THREE.BoxGeometry(span, 0.16, deckW, deckSegs, 1, 1);
  const dPos = deckGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < dPos.count; i++) {
    const lx = dPos.getX(i);
    dPos.setY(i, dPos.getY(i) + deckYAt(lx));
  }
  deckGeo.computeVertexNormals();
  group.add(new THREE.Mesh(deckGeo, mats.darkTimber));

  // 2) Continuous curved railings along north & south edges
  for (const side of [-1, 1]) {
    const railGeo = new THREE.BoxGeometry(span, 0.09, 0.08, deckSegs, 1, 1);
    const rPos = railGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < rPos.count; i++) {
      const lx = rPos.getX(i);
      rPos.setY(i, rPos.getY(i) + deckYAt(lx) + 0.52);
    }
    railGeo.computeVertexNormals();
    const rail = new THREE.Mesh(railGeo, mats.vermilionWood);
    rail.position.z = side * (deckW * 0.46);
    group.add(rail);
  }

  // 3) Grounded timber pilings & railing newel posts across 15 bays
  const pileGeo = new THREE.CylinderGeometry(0.065, 0.08, 3.6, 6);
  const braceGeo = new THREE.BoxGeometry(0.08, 0.08, deckW * 0.92);
  const postGeo = new THREE.BoxGeometry(0.07, 0.56, 0.07);
  const bays = 14;
  for (let i = 0; i <= bays; i++) {
    const lx = -span * 0.47 + (i / bays) * span * 0.94;
    const dy = deckYAt(lx);

    for (const side of [-1, 1]) {
      const pile = new THREE.Mesh(pileGeo, mats.darkTimber);
      pile.position.set(lx, dy - 1.82, side * (deckW * 0.40));
      group.add(pile);

      // Skip railing posts directly inside the central pavilion doorway
      if (Math.abs(lx) > 1.75) {
        const post = new THREE.Mesh(postGeo, mats.vermilionWood);
        post.position.set(lx, dy + 0.30, side * (deckW * 0.46));
        group.add(post);
      }
    }

    const brace = new THREE.Mesh(braceGeo, mats.darkTimber);
    brace.position.set(lx, dy - 0.36, 0);
    group.add(brace);
  }

  // 4) Central elevated wooden pier deck for the Cross-Pavilion
  const centerY = deckYAt(0);
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.24, 3.25), mats.darkTimber);
  pierDeck.position.set(0, centerY + 0.04, 0);
  group.add(pierDeck);

  // Extra heavy corner pilings supporting central pavilion
  for (const px of [-1.6, 0, 1.6]) {
    for (const pz of [-1.35, 1.35]) {
      const cp = new THREE.Mesh(pileGeo, mats.darkTimber);
      cp.position.set(px, centerY - 1.75, pz);
      group.add(cp);
    }
  }

  // 5) Lower pavilion vermilion colonnade + warm glowing lattice interior
  const colGeo = new THREE.CylinderGeometry(0.08, 0.09, 1.55, 8);
  for (const cx of [-1.45, -0.55, 0.55, 1.45]) {
    for (const cz of [-1.15, 1.15]) {
      const col = new THREE.Mesh(colGeo, mats.vermilionWood);
      col.position.set(cx, centerY + 0.92, cz);
      group.add(col);
    }
  }

  const lowerCore = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.28, 1.7), mats.plasterWall);
  lowerCore.position.set(0, centerY + 0.78, 0);
  group.add(lowerCore);

  // Glowing 2100K paper-lattice doorway/windows
  const lowerWin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.86, 1.82), mats.lanternWindow);
  lowerWin.position.set(0, centerY + 0.82, 0);
  group.add(lowerWin);

  // 6) Lower upturned flying-eave roof (下层飞檐)
  const lowerRoof = new THREE.Mesh(
    createCurvedSongRoofGeometry(4.7, 3.8, 0.96, 0.45, 0.34, 14, 14),
    mats.roofTile
  );
  lowerRoof.position.set(0, centerY + 1.56, 0);
  group.add(lowerRoof);

  // 7) Upper second-story gallery + glowing clerestory windows
  const upperCore = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.92, 1.55), mats.vermilionWood);
  upperCore.position.set(0, centerY + 2.52, 0);
  group.add(upperCore);

  const upperWin = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.48, 1.64), mats.lanternWindow);
  upperWin.position.set(0, centerY + 2.56, 0);
  group.add(upperWin);

  // 8) Upper sweeping upturned double-eave roof (重檐歇山顶) + ridge beam + finial
  const upperRoof = new THREE.Mesh(
    createCurvedSongRoofGeometry(3.85, 2.95, 1.15, 0.48, 0.38, 14, 14),
    mats.roofTile
  );
  upperRoof.position.set(0, centerY + 2.92, 0);
  group.add(upperRoof);

  const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.14, 0.14), mats.darkTimber);
  ridgeBeam.position.set(0, centerY + 4.08, 0);
  group.add(ridgeBeam);

  // 9) Tiny Song scholar silhouettes strolling on the bridge
  const bodyGeo = new THREE.CylinderGeometry(0.06, 0.11, 0.42, 6);
  const headGeo = new THREE.SphereGeometry(0.065, 6, 6);
  const walkers = [-5.4, -3.2, 2.8, 4.9, 6.2];
  for (const wx of walkers) {
    const wy = deckYAt(wx);
    const body = new THREE.Mesh(bodyGeo, mats.scholarRobe);
    body.position.set(wx, wy + 0.30, 0.08);
    const head = new THREE.Mesh(headGeo, mats.plasterWall);
    head.position.set(wx, wy + 0.56, 0.08);
    group.add(body, head);
  }

  return group;
}

/**
 * Hero Landmark 2: 观瀑八角亭 / 临水雅亭 (Multi-part hexagonal Song viewing pavilion)
 * Bottom-center pivot at y = 0 (stone base extends -0.6 downward to embed solidly into slopes).
 */
export function createOctagonalPavilion(mats: SongArchMaterialSet, scale = 1.0): THREE.Group {
  const group = new THREE.Group();

  // Terraced stone foundation extending slightly below 0 so it never floats on rocky crags
  const stonePlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.68, 0.95, 6), mats.stoneBase);
  stonePlinth.position.y = -0.15;
  group.add(stonePlinth);

  const floorSlab = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.44, 0.16, 6), mats.darkTimber);
  floorSlab.position.y = 0.36;
  group.add(floorSlab);

  // 6 vermilion columns + balustrade rails
  const colGeo = new THREE.CylinderGeometry(0.065, 0.075, 1.36, 6);
  const railGeo = new THREE.BoxGeometry(1.12, 0.08, 0.07);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const cx = Math.cos(a) * 1.12;
    const cz = Math.sin(a) * 1.12;
    const col = new THREE.Mesh(colGeo, mats.vermilionWood);
    col.position.set(cx, 1.10, cz);
    group.add(col);

    const aMid = ((i + 0.5) / 6) * Math.PI * 2;
    const rail = new THREE.Mesh(railGeo, mats.vermilionWood);
    rail.position.set(Math.cos(aMid) * 0.97, 0.80, Math.sin(aMid) * 0.97);
    rail.rotation.y = -aMid + Math.PI * 0.5;
    group.add(rail);
  }

  // Warm interior lantern & gazing scholar silhouette
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), mats.lanternWindow);
  lantern.position.set(0, 1.48, 0);
  group.add(lantern);

  const scholarBody = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 0.46, 6), mats.scholarRobe);
  scholarBody.position.set(0.18, 0.68, 0.12);
  const scholarHead = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 6), mats.plasterWall);
  scholarHead.position.set(0.18, 0.97, 0.12);
  group.add(scholarBody, scholarHead);

  // Sweeping concave hexagonal upturned Song roof + finial
  const roof = new THREE.Mesh(createPavilionRoofGeometry(2.05, 1.18, 6, 0.28), mats.roofTile);
  roof.position.y = 1.66;
  group.add(roof);

  const finial = new THREE.Mesh(new THREE.ConeGeometry(0.10, 0.34, 6), mats.darkTimber);
  finial.position.y = 2.96;
  group.add(finial);

  group.scale.setScalar(scale);
  return group;
}

/**
 * Hero Landmark 3: 千仞主峰云中寺 (Multi-hall terraced Northern Song mountain monastery complex)
 */
export function createMountainMonastery(mats: SongArchMaterialSet): THREE.Group {
  const group = new THREE.Group();

  // Two-tier stepped stone retaining terrace embedded deeply into mountain crag + front stone steps
  const lowerTerrace = new THREE.Mesh(new THREE.BoxGeometry(7.3, 2.9, 4.9), mats.stoneBase);
  lowerTerrace.position.set(0, -1.55, 0.15);
  const upperTerrace = new THREE.Mesh(new THREE.BoxGeometry(6.6, 0.68, 4.3), mats.stoneBase);
  upperTerrace.position.set(0, 0.16, 0.0);
  const parapetRail = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.14, 0.12), mats.vermilionWood);
  parapetRail.position.set(0, 0.62, 2.08);
  group.add(lowerTerrace, upperTerrace, parapetRail);

  // Ascending stone staircase leading up to front mountain gatehouse
  for (let s = 0; s < 4; s++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.24, 0.55), mats.stoneBase);
    step.position.set(0, 0.28 - s * 0.22, 2.25 + s * 0.34);
    group.add(step);
  }

  // Main Hall (大雄宝殿) - double-eave upturned roof
  const mainWall = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.35, 2.2), mats.plasterWall);
  mainWall.position.set(0, 1.15, -0.55);
  group.add(mainWall);

  const mainDoors = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.85, 2.28), mats.lanternWindow);
  mainDoors.position.set(0, 1.05, -0.55);
  group.add(mainDoors);

  // Front vermilion colonnade
  const colGeo = new THREE.CylinderGeometry(0.07, 0.08, 1.38, 6);
  for (const cx of [-1.55, -0.55, 0.55, 1.55]) {
    const col = new THREE.Mesh(colGeo, mats.vermilionWood);
    col.position.set(cx, 1.16, 0.65);
    group.add(col);
  }

  const lowerRoof = new THREE.Mesh(
    createCurvedSongRoofGeometry(4.6, 3.4, 0.88, 0.48, 0.32, 12, 12),
    mats.roofTile
  );
  lowerRoof.position.set(0, 1.78, -0.45);
  group.add(lowerRoof);

  const upperCore = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.72, 1.48), mats.vermilionWood);
  upperCore.position.set(0, 2.65, -0.48);
  group.add(upperCore);

  const upperWin = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.36, 1.55), mats.lanternWindow);
  upperWin.position.set(0, 2.68, -0.48);
  group.add(upperWin);

  const upperRoof = new THREE.Mesh(
    createCurvedSongRoofGeometry(3.55, 2.45, 0.96, 0.50, 0.34, 12, 12),
    mats.roofTile
  );
  upperRoof.position.set(0, 2.94, -0.48);
  group.add(upperRoof);

  // Left & right side monastic wings
  for (const side of [-1, 1]) {
    const wingWall = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.95, 2.3), mats.plasterWall);
    wingWall.position.set(side * 2.45, 0.95, 0.25);
    const wingWin = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.46, 2.36), mats.lanternWindow);
    wingWin.position.set(side * 2.45, 0.96, 0.25);
    const wingRoof = new THREE.Mesh(
      createCurvedSongRoofGeometry(2.15, 2.95, 0.66, 0.42, 0.22, 10, 10),
      mats.roofTile
    );
    wingRoof.position.set(side * 2.45, 1.38, 0.25);
    group.add(wingWall, wingWin, wingRoof);
  }

  // Front mountain gatehouse
  const gateWall = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.88, 0.85), mats.vermilionWood);
  gateWall.position.set(0, 0.92, 1.65);
  const gateRoof = new THREE.Mesh(
    createCurvedSongRoofGeometry(2.65, 1.45, 0.58, 0.46, 0.22, 10, 10),
    mats.roofTile
  );
  gateRoof.position.set(0, 1.32, 1.65);
  group.add(gateWall, gateRoof);

  return group;
}

/**
 * Hero Landmark 4: 溪村茅舍与临水亭榭 (Rural Northern Song courtyard cottages + thatched roofs)
 */
export function createLakesideVillageCluster(mats: SongArchMaterialSet, variant = 0): THREE.Group {
  const group = new THREE.Group();

  const specs = variant === 0
    ? [
        { x: 0, z: 0, w: 1.9, d: 1.35, h: 0.95, ry: 0.18, thatch: false },
        { x: 2.15, z: -0.45, w: 1.45, d: 1.1, h: 0.82, ry: -0.24, thatch: true },
        { x: -1.85, z: 0.35, w: 1.55, d: 1.15, h: 0.85, ry: 0.32, thatch: true },
      ]
    : [
        { x: 0, z: 0, w: 1.75, d: 1.25, h: 0.88, ry: -0.14, thatch: true },
        { x: -2.0, z: -0.35, w: 1.5, d: 1.1, h: 0.82, ry: 0.26, thatch: false },
        { x: 1.75, z: 0.42, w: 1.35, d: 1.0, h: 0.78, ry: -0.32, thatch: true },
      ];

  for (const s of specs) {
    const house = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(s.w + 0.2, 0.85, s.d + 0.2), mats.stoneBase);
    base.position.y = -0.28;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), mats.plasterWall);
    wall.position.y = s.h * 0.5 + 0.12;
    const win = new THREE.Mesh(new THREE.BoxGeometry(s.w * 0.48, s.h * 0.42, s.d + 0.06), mats.lanternWindow);
    win.position.y = s.h * 0.52 + 0.12;
    const roof = new THREE.Mesh(
      createCurvedSongRoofGeometry(s.w + 0.72, s.d + 0.68, 0.68, 0.45, 0.18, 10, 10),
      s.thatch ? mats.thatchRoof : mats.roofTile
    );
    roof.position.y = s.h + 0.08;
    house.add(base, wall, win, roof);
    house.position.set(s.x, 0, s.z);
    house.rotation.y = s.ry;
    group.add(house);
  }

  return group;
}

/**
 * Hero Landmark 5: 乌篷渔舟 (Multi-part animated 3D Northern Song fishing skiff with oarsman & bow lantern)
 */
export function createFishingSkiff(mats: SongArchMaterialSet): THREE.Group {
  const group = new THREE.Group();

  const hull = new THREE.Mesh(createBoatHullGeometry(2.55, 0.64, 0.25), mats.darkTimber);
  group.add(hull);

  // Woven arched bamboo canopy (乌篷)
  const canopyGeo = new THREE.CylinderGeometry(0.28, 0.30, 0.96, 10, 1, true, 0, Math.PI);
  canopyGeo.rotateZ(Math.PI * 0.5);
  const canopy = new THREE.Mesh(canopyGeo, mats.boatCanopy);
  canopy.position.set(-0.12, 0.14, 0);
  group.add(canopy);

  // Standing oarsman silhouette with bamboo sculling pole
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.10, 0.40, 6), mats.scholarRobe);
  body.position.set(0.68, 0.32, 0.02);
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.09, 8), mats.thatchRoof);
  hat.position.set(0.68, 0.56, 0.02);
  const oar = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.35, 4), mats.darkTimber);
  oar.position.set(0.88, 0.16, 0.16);
  oar.rotation.z = -0.58;
  oar.rotation.x = 0.25;
  group.add(body, hat, oar);

  // Warm 2100K bow lantern hanging from curved pole
  const lanternPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.44, 4), mats.darkTimber);
  lanternPole.position.set(-0.98, 0.34, 0);
  lanternPole.rotation.z = 0.32;
  const lanternOrb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), mats.lanternWindow);
  lanternOrb.position.set(-1.08, 0.46, 0);
  group.add(lanternPole, lanternOrb);

  return group;
}

/** Delicate Song scholar-pine umbrella canopy pad geometry (graceful thin ruffled cloud-tuft) */
export function createSongPineCanopyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(0.68, 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x);
    const lobe = 1.0 + 0.22 * Math.sin(ang * 3.0 + 0.7) + 0.14 * Math.cos(ang * 5.0 - 0.4) + 0.08 * Math.sin(ang * 7.0);
    x *= lobe * 1.18;
    z *= lobe * 0.94;
    y = y < 0 ? y * 0.16 : Math.pow(Math.max(0, y), 0.82) * 0.34;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Stylized Song white-crane geometry (outstretched wings) for soaring mountain valley flocks */
export function createCraneGeometry(): THREE.BufferGeometry {
  const vertices = new Float32Array([
    // Body triangle
    0.0, 0.0, -0.32,
    -0.06, 0.0, 0.25,
    0.06, 0.0, 0.25,
    // Left outstretched wing
    -0.04, 0.0, -0.08,
    -0.58, 0.14, 0.04,
    -0.04, 0.0, 0.14,
    // Right outstretched wing
    0.04, 0.0, -0.08,
    0.04, 0.0, 0.14,
    0.58, 0.14, 0.04,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}
