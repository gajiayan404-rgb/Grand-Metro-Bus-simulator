import * as THREE from 'three';
import type { BoxCollider } from '../types/game';
import { createBillboardTexture, type TextureLibrary } from '../graphics/textures';
import { getSurfaceHeight, getTerrainHeight, WATER_Y } from './elevation';

export interface CollectionPackRefs {
  group: THREE.Group;
  update: (
    dt: number,
    elapsedSec: number,
    nightFactor: number,
    focusX?: number,
    focusZ?: number
  ) => void;
}

interface BalloonEntity {
  group: THREE.Group;
  burnerMat: THREE.MeshStandardMaterial;
  centerX: number;
  centerZ: number;
  baseY: number;
  radius: number;
  speed: number;
  phase: number;
}

interface SeagullEntity {
  group: THREE.Group;
  wingL: THREE.Mesh;
  wingR: THREE.Mesh;
  centerX: number;
  centerZ: number;
  baseY: number;
  radius: number;
  speed: number;
  phase: number;
}

interface ParkAnimalEntity {
  group: THREE.Group;
  headPivot: THREE.Group;
  phase: number;
}

export function buildCollectionPacks(
  colliders: BoxCollider[],
  textures?: TextureLibrary
): CollectionPackRefs {
  const group = new THREE.Group();
  const culledPacks: Array<{ obj: THREE.Object3D; x: number; z: number; maxDistSq: number }> = [];

  const metalMat = new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.65, roughness: 0.35 });
  const darkMetalMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.7, roughness: 0.4 });
  const concreteMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.88 });
  const woodMat = new THREE.MeshStandardMaterial({ color: '#7c5338', roughness: 0.86 });
  const rockMat = new THREE.MeshStandardMaterial({ color: '#5b636e', roughness: 0.92 });

  // =========================================================================
  // 1. ANIMATED HOT AIR BALLOONS ("Air balloons" pack)
  // =========================================================================
  const balloons: BalloonEntity[] = [];
  const balloonSpecs: Array<[number, number, number, number, string, string]> = [
    [-140, -580, 68, 45, '#ef4444', '#fbbf24'],
    [160, 560, 74, 58, '#0284c7', '#f8fafc'],
    [540, -680, 88, 52, '#10b981', '#fde047'],
    [-520, -240, 72, 42, '#a855f7', '#38bdf8'],
    [40, 880, 78, 50, '#f97316', '#fef08a'],
  ];

  for (let i = 0; i < balloonSpecs.length; i++) {
    const [cx, cz, by, rad, c1, c2] = balloonSpecs[i];
    const bGroup = new THREE.Group();

    const envMat1 = new THREE.MeshStandardMaterial({ color: c1, roughness: 0.65 });
    const envMat2 = new THREE.MeshStandardMaterial({ color: c2, roughness: 0.65 });
    const env = new THREE.Mesh(new THREE.SphereGeometry(6.5, 16, 12), envMat1);
    env.scale.set(1, 1.28, 1);
    env.position.y = 9.5;
    env.castShadow = true;
    bGroup.add(env);

    const stripeRing = new THREE.Mesh(new THREE.TorusGeometry(6.35, 0.72, 8, 20), envMat2);
    stripeRing.rotation.x = Math.PI / 2;
    stripeRing.position.y = 9.5;
    bGroup.add(stripeRing);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 1.8, 2.2, 12), envMat2);
    neck.position.y = 2.6;
    bGroup.add(neck);

    const basket = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 2.4), woodMat);
    basket.position.y = -1.6;
    bGroup.add(basket);

    for (const sx of [-1.0, 1.0]) {
      for (const sz of [-1.0, 1.0]) {
        const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 3.2, 4), darkMetalMat);
        rope.position.set(sx, 0.1, sz);
        bGroup.add(rope);
      }
    }

    const burnerMat = new THREE.MeshStandardMaterial({
      color: '#fb923c',
      emissive: '#f97316',
      emissiveIntensity: 1.8,
    });
    const burner = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), burnerMat);
    burner.position.y = 0.85;
    bGroup.add(burner);

    group.add(bGroup);
    balloons.push({
      group: bGroup,
      burnerMat,
      centerX: cx,
      centerZ: cz,
      baseY: by,
      radius: rad,
      speed: 0.065 + i * 0.012,
      phase: i * 1.4,
    });
  }

  // =========================================================================
  // 2. ANIMATED HARBOR SEAGULLS & PARK WILDLIFE ("Lowpoly Animal" pack)
  // =========================================================================
  const seagulls: SeagullEntity[] = [];
  const birdWhiteMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.7 });
  const birdWingGeo = new THREE.BoxGeometry(1.1, 0.06, 0.36);

  for (let i = 0; i < 12; i++) {
    const sg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.75), birdWhiteMat);
    const wingL = new THREE.Mesh(birdWingGeo, birdWhiteMat);
    wingL.position.set(0.55, 0.04, 0);
    const wingR = new THREE.Mesh(birdWingGeo, birdWhiteMat);
    wingR.position.set(-0.55, 0.04, 0);
    sg.add(body, wingL, wingR);
    group.add(sg);

    seagulls.push({
      group: sg,
      wingL,
      wingR,
      centerX: i % 2 === 0 ? -40 : 210,
      centerZ: i % 2 === 0 ? 640 : 940,
      baseY: 16 + (i % 4) * 4.5,
      radius: 38 + (i % 5) * 14,
      speed: 0.24 + (i % 3) * 0.05,
      phase: i * 0.75,
    });
  }

  // Grazing Park Deer in Emerald Park & Highland Meadows
  const animals: ParkAnimalEntity[] = [];
  const deerMat = new THREE.MeshStandardMaterial({ color: '#a86b3e', roughness: 0.85 });
  const animalSpots: Array<[number, number, number]> = [
    [-250, -560, 0.6],
    [-262, -574, -1.1],
    [-55, -660, 1.4],
    [-42, -650, -0.4],
    [480, -640, 0.8],
    [495, -652, -2.0],
    [535, -770, 0.3],
    [-290, -510, 2.2],
  ];
  for (let i = 0; i < animalSpots.length; i++) {
    const [ax, az, rot] = animalSpots[i];
    const ay = getTerrainHeight(ax, az);
    const ag = new THREE.Group();
    ag.position.set(ax, ay, az);
    ag.rotation.y = rot;

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.42, 0.95), deerMat);
    torso.position.y = 0.68;
    torso.castShadow = true;
    ag.add(torso);

    for (const lx of [-0.14, 0.14]) {
      for (const lz of [-0.32, 0.32]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.54, 0.1), deerMat);
        leg.position.set(lx, 0.27, lz);
        ag.add(leg);
      }
    }
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.82, 0.44);
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.38, 0.18), deerMat);
    neck.position.set(0, 0.18, 0.08);
    neck.rotation.x = 0.35;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.32), deerMat);
    head.position.set(0, 0.35, 0.18);
    headPivot.add(neck, head);
    ag.add(headPivot);
    group.add(ag);
    culledPacks.push({ obj: ag, x: ax, z: az, maxDistSq: 360 * 360 });
    animals.push({ group: ag, headPivot, phase: i * 1.3 });
  }

  // =========================================================================
  // 3. HIGHLAND RIDGE CONCRETE MOUNTAIN TUNNEL ("Modular tunnels" pack)
  // Built cleanly over segment (610, -875, y=26.5) -> (430, -870, y=22.0)
  // Internal clear width = 16.4m (road=13m), internal arch height = 6.4m (bus=3.55m)!
  // =========================================================================
  {
    const ax = 610;
    const az = -875;
    const ay = 26.5;
    const bx = 430;
    const bz = -870;
    const by = 22.0;

    const midX = (ax + bx) * 0.5;
    const midZ = (az + bz) * 0.5;
    const midY = (ay + by) * 0.5;
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const pitch = Math.atan2(by - ay, segLen);

    const tunnelLen = 46;
    const clearHalfW = 8.2; // Road is ±6.5m, guardrails ±6.85m, walls outside at ±8.2m!
    const wallThick = 1.6;
    const roofH = 6.4;

    const tGroup = new THREE.Group();
    tGroup.position.set(midX, midY, midZ);
    tGroup.rotation.set(-pitch, yaw, 0, 'YXZ');

    const innerWallMat = new THREE.MeshStandardMaterial({
      color: '#475569',
      roughness: 0.85,
    });
    const portalMat = new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      roughness: 0.78,
    });
    const hillShellMat = textures
      ? textures.terrainMat
      : new THREE.MeshStandardMaterial({
          color: '#4e7741',
          roughness: 0.94,
        });

    // Left & Right Concrete Tunnel Walls (outside road edges so ZERO collision on road!)
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(
        new THREE.BoxGeometry(wallThick, roofH + 1.2, tunnelLen),
        innerWallMat
      );
      wall.position.set(side * (clearHalfW + wallThick * 0.5), roofH * 0.5 - 0.2, 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      tGroup.add(wall);
    }

    // Tunnel Concrete Ceiling Slab & Grassy Ridge Overburden Mound
    const ceil = new THREE.Mesh(
      new THREE.BoxGeometry((clearHalfW + wallThick) * 2, 1.3, tunnelLen),
      innerWallMat
    );
    ceil.position.set(0, roofH + 0.65, 0);
    ceil.castShadow = true;
    tGroup.add(ceil);

    const hillOver = new THREE.Mesh(
      new THREE.CylinderGeometry(11.2, 13.5, tunnelLen - 3, 12, 1, false, 0, Math.PI),
      hillShellMat
    );
    hillOver.rotation.z = Math.PI / 2;
    hillOver.rotation.y = Math.PI / 2;
    hillOver.scale.set(1.15, 0.55, 1);
    hillOver.position.set(0, roofH + 1.0, 0);
    tGroup.add(hillOver);

    // Concrete Entrance & Exit Portals + Yellow/Black Clearance Header
    for (const endSign of [-1, 1]) {
      const pz = endSign * (tunnelLen * 0.5);
      const lintel = new THREE.Mesh(
        new THREE.BoxGeometry((clearHalfW + wallThick) * 2 + 0.8, 1.8, 1.2),
        portalMat
      );
      lintel.position.set(0, roofH + 0.6, pz);
      tGroup.add(lintel);

      const clearanceBar = new THREE.Mesh(
        new THREE.BoxGeometry(clearHalfW * 2, 0.35, 1.3),
        new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.5 })
      );
      clearanceBar.position.set(0, roofH - 0.1, pz);
      tGroup.add(clearanceBar);
    }

    // Glowing Interior Amber Sodium Ceiling Lights inside Tunnel
    const tLampMat = new THREE.MeshStandardMaterial({
      color: '#fde68a',
      emissive: '#f59e0b',
      emissiveIntensity: 2.8,
    });
    for (let lz = -tunnelLen * 0.4; lz <= tunnelLen * 0.4; lz += 8.5) {
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 0.6), tLampMat);
      fixture.position.set(0, roofH - 0.08, lz);
      tGroup.add(fixture);
    }

    group.add(tGroup);
    culledPacks.push({ obj: tGroup, x: midX, z: midZ, maxDistSq: 720 * 720 });
  }

  // =========================================================================
  // 4. HARBOR SHIPPING CONTAINER YARD & PORT CRANE ("Cargo_ Containers" + "Factory Modular kit")
  // Located cleanly off-road at East Harbor Mainland Shore (x: 475..595, z: 405..475)
  // =========================================================================
  {
    const port = new THREE.Group();
    const padX = 535;
    const padZ = 440;
    port.position.set(padX, 0, padZ);

    const concretePad = new THREE.Mesh(new THREE.BoxGeometry(115, 0.3, 66), concreteMat);
    concretePad.position.y = 0.08;
    concretePad.receiveShadow = true;
    port.add(concretePad);

    const containerColors = ['#dc2626', '#0284c7', '#eab308', '#15803d', '#ea580c', '#1e3a8a'];
    const cGeo = new THREE.BoxGeometry(12.2, 2.6, 2.5);
    const placements: Array<[number, number, number, number, number]> = [
      [-36, 1.4, -14, 0, 0],
      [-36, 1.4, -10.5, 0, 1],
      [-36, 4.0, -14, 0, 2],
      [-20, 1.4, -14, 0, 3],
      [-20, 1.4, -10.5, 0, 4],
      [-20, 4.0, -10.5, 0, 5],
      [18, 1.4, 12, 0.1, 1],
      [18, 1.4, 16, 0.1, 0],
      [18, 4.0, 12, 0.1, 2],
      [34, 1.4, -12, 0, 4],
      [34, 1.4, -8.5, 0, 3],
    ];
    for (const [cx, cy, cz, ry, ci] of placements) {
      const box = new THREE.Mesh(
        cGeo,
        new THREE.MeshStandardMaterial({ color: containerColors[ci % containerColors.length], roughness: 0.58 })
      );
      box.position.set(cx, cy, cz);
      box.rotation.y = ry;
      box.castShadow = true;
      box.receiveShadow = true;
      port.add(box);
    }

    // Port Gantry Crane
    const craneMat = new THREE.MeshStandardMaterial({ color: '#ea580c', roughness: 0.45 });
    for (const lx of [-8, 8]) {
      for (const lz of [-6, 6]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, 16, 0.9), craneMat);
        leg.position.set(lx, 8, lz);
        leg.castShadow = true;
        port.add(leg);
      }
    }
    const boom = new THREE.Mesh(new THREE.BoxGeometry(34, 1.4, 14), craneMat);
    boom.position.set(4, 16.5, 0);
    boom.castShadow = true;
    port.add(boom);

    // Wooden Crates & Steel Drums ("Crates and barrels" pack)
    const crateGeo = new THREE.BoxGeometry(1.3, 1.3, 1.3);
    const barrelGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.15, 10);
    for (let k = 0; k < 6; k++) {
      const crate = new THREE.Mesh(crateGeo, woodMat);
      crate.position.set(-4 + (k % 3) * 1.6, 0.8 + (k >= 3 ? 1.3 : 0), 14);
      crate.castShadow = true;
      port.add(crate);
    }
    for (let b = 0; b < 5; b++) {
      const barrel = new THREE.Mesh(
        barrelGeo,
        new THREE.MeshStandardMaterial({ color: b % 2 === 0 ? '#0284c7' : '#dc2626', roughness: 0.5 })
      );
      barrel.position.set(3 + b * 1.1, 0.72, 16);
      port.add(barrel);
    }

    group.add(port);
    culledPacks.push({ obj: port, x: padX, z: padZ, maxDistSq: 680 * 680 });
    colliders.push({
      minX: padX - 45,
      maxX: padX + 45,
      minZ: padZ - 24,
      maxZ: padZ + 24,
      maxY: 18,
      kind: 'building',
    });
  }

  // =========================================================================
  // 5. NEON PROJECTING STOREFRONT SIGNS ("Hong Kong / Asian Signboards" pack)
  // =========================================================================
  const signMaterials: THREE.MeshStandardMaterial[] = [];
  const neonSignSpecs: Array<[number, number, number, string, string, string, string, string]> = [
    [-26, 18, 0, 'METRO', '24H EXPRESS', '#0f172a', '#1e3a8a', '#38bdf8'],
    [26, -18, Math.PI, 'SKYLINE', 'HOTEL & CAFE', '#3b0764', '#701a75', '#f472b6'],
    [-535, 20, Math.PI / 2, 'OLD TOWN', 'BAKERY', '#451a03', '#7c2d12', '#fbbf24'],
    [-465, -20, -Math.PI / 2, 'ARCADE', 'MARKET PLAZA', '#052e16', '#065f46', '#34d399'],
    [450, 22, 0, 'TECH HUB', 'CYBER MART', '#083344', '#164e63', '#22d3ee'],
    [-125, 895, 0, 'MARINA', 'SEAFOOD GRILL', '#0c4a6e', '#0369a1', '#fde047'],
  ];
  for (const [sx, sz, ry, t1, t2, c1, c2, acc] of neonSignSpecs) {
    const sy = getSurfaceHeight(sx, sz);
    const tex = createBillboardTexture(t1, t2, c1, c2, acc);
    const sMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.45,
      roughness: 0.3,
    });
    signMaterials.push(sMat);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 7.5, 6), darkMetalMat);
    pole.position.set(sx, sy + 3.75, sz);
    const board = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.2, 0.24), sMat);
    board.position.set(sx, sy + 6.2, sz);
    board.rotation.y = ry;
    group.add(pole, board);
    culledPacks.push({ obj: pole, x: sx, z: sz, maxDistSq: 460 * 460 });
    culledPacks.push({ obj: board, x: sx, z: sz, maxDistSq: 460 * 460 });
  }

  // =========================================================================
  // 6. HIGHLAND BOULDERS, LOGS & LAKESIDE PICNIC TABLES
  // (Real-time animated 3D grass blades replace old stylized ConeGeometry tufts)
  // =========================================================================
  const picnicSpots: Array<[number, number, number]> = [
    [-215, -595, 0.3],
    [-212, -578, -0.2],
    [-60, -645, 1.1],
    [120, 945, 0],
    [136, 945, 0],
    [605, -880, 0],
  ];
  for (const [px, pz, ry] of picnicSpots) {
    const py = getTerrainHeight(px, pz);
    if (py < WATER_Y + 0.4) continue;
    const pt = new THREE.Group();
    pt.position.set(px, py, pz);
    pt.rotation.y = ry;

    const top = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 1.1), woodMat);
    top.position.y = 0.74;
    const bench1 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.36), woodMat);
    bench1.position.set(0, 0.44, 0.78);
    const bench2 = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 0.36), woodMat);
    bench2.position.set(0, 0.44, -0.78);
    const umbrellaPole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), metalMat);
    umbrellaPole.position.y = 1.2;
    const umbrellaTop = new THREE.Mesh(
      new THREE.ConeGeometry(1.45, 0.55, 8),
      new THREE.MeshStandardMaterial({ color: px > 0 ? '#0ea5e9' : '#f59e0b', roughness: 0.75 })
    );
    umbrellaTop.position.y = 2.35;
    pt.add(top, bench1, bench2, umbrellaPole, umbrellaTop);
    group.add(pt);
    culledPacks.push({ obj: pt, x: px, z: pz, maxDistSq: 380 * 380 });
  }

  // Highland Boulders + Wood Logs (InstancedMesh)
  const rockSpots: Array<[number, number, number]> = [];
  const logSpots: Array<[number, number, number]> = [];

  for (let i = 0; i < 45; i++) {
    const rx = 280 + ((i * 97) % 520);
    const rz = -940 + ((i * 61) % 520);
    const ry = getTerrainHeight(rx, rz);
    if (ry > 3.5) {
      rockSpots.push([rx, ry, rz]);
      if (i % 2 === 0) logSpots.push([rx + 4, getTerrainHeight(rx + 4, rz), rz]);
    }
  }

  const dummy = new THREE.Object3D();
  if (rockSpots.length > 0) {
    const rInst = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1.5, 0), rockMat, rockSpots.length);
    rockSpots.forEach(([x, y, z], i) => {
      const s = 0.7 + (i % 5) * 0.35;
      dummy.position.set(x, y + 0.35 * s, z);
      dummy.rotation.set(i * 0.4, i * 0.9, 0);
      dummy.scale.set(s * 1.2, s * 0.75, s);
      dummy.updateMatrix();
      rInst.setMatrixAt(i, dummy.matrix);
    });
    rInst.castShadow = true;
    group.add(rInst);
  }
  if (logSpots.length > 0) {
    const lInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.32, 3.2, 7), woodMat, logSpots.length);
    logSpots.forEach(([x, y, z], i) => {
      dummy.position.set(x, y + 0.22, z);
      dummy.rotation.set(Math.PI / 2, i * 1.1, 0.1);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      lInst.setMatrixAt(i, dummy.matrix);
    });
    group.add(lInst);
  }

  return {
    group,
    update(_dt, elapsedSec, nightFactor, focusX, focusZ) {
      // 1. Hot air balloons gently drifting & bobbing with burner pulse
      for (const b of balloons) {
        const a = elapsedSec * b.speed + b.phase;
        const bx = b.centerX + Math.cos(a) * b.radius;
        const bz = b.centerZ + Math.sin(a) * b.radius;
        if (focusX !== undefined && focusZ !== undefined) {
          const dx = bx - focusX;
          const dz = bz - focusZ;
          b.group.visible = dx * dx + dz * dz < 880 * 880;
          if (!b.group.visible) continue;
        }
        b.group.position.set(
          bx,
          b.baseY + Math.sin(elapsedSec * 0.55 + b.phase) * 3.8,
          bz
        );
        b.group.rotation.y = -a;
        const pulse = Math.sin(elapsedSec * 1.8 + b.phase) > 0.45 ? 3.2 : 0.6;
        b.burnerMat.emissiveIntensity = pulse;
      }

      // 2. Seagulls circling & flapping wings
      for (const s of seagulls) {
        if (focusX !== undefined && focusZ !== undefined) {
          const dx = s.centerX - focusX;
          const dz = s.centerZ - focusZ;
          s.group.visible = dx * dx + dz * dz < 560 * 560;
          if (!s.group.visible) continue;
        }
        const a = elapsedSec * s.speed + s.phase;
        const sx = s.centerX + Math.cos(a) * s.radius;
        const sz = s.centerZ + Math.sin(a) * s.radius;
        s.group.position.set(sx, s.baseY + Math.sin(elapsedSec * 1.4 + s.phase) * 1.4, sz);
        s.group.rotation.y = -a;
        const flap = Math.sin(elapsedSec * 9.5 + s.phase) * 0.55;
        s.wingL.rotation.z = flap;
        s.wingR.rotation.z = -flap;
      }

      // 3. Park animals grazing animation
      for (const an of animals) {
        if (!an.group.visible) continue;
        const graze = Math.sin(elapsedSec * 1.3 + an.phase) * 0.28 + 0.28;
        an.headPivot.rotation.x = graze;
      }

      // 4. Distance-cull non-instanced distant collection props
      if (focusX !== undefined && focusZ !== undefined) {
        for (let i = 0; i < culledPacks.length; i++) {
          const cp = culledPacks[i];
          const dx = cp.x - focusX;
          const dz = cp.z - focusZ;
          cp.obj.visible = dx * dx + dz * dz < cp.maxDistSq;
        }
      }

      // 5. Neon storefront signs glow warmly at dusk/night
      const glow = 0.35 + nightFactor * 1.55;
      for (const sm of signMaterials) {
        sm.emissiveIntensity = glow;
      }
    },
  };
}
