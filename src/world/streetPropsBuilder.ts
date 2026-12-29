import * as THREE from 'three';
import type { BoxCollider, Vec2 } from '../types/game';
import {
  createHighwaySignTexture,
  createStreetSignTexture,
  type TextureLibrary,
} from '../graphics/textures';
import { getSurfaceHeight, pointToSegmentDistSq } from './elevation';
import { BUS_STOPS, DEPOT_REPAIR_ZONE, INTERSECTIONS, ROAD_SEGMENTS } from './roadNetwork';
import { isInCentralDepotLot } from './centralDepotBuilder';
import { createLampCoronaMaterial } from './streetLightSystem';

export interface StreetPropsRefs {
  group: THREE.Group;
  update: (nightFactor: number, wetness?: number, focusX?: number, focusZ?: number) => void;
}

function isSafeSidewalkSpot(x: number, z: number, minRoadEdgeClear = 1.6): boolean {
  const p: Vec2 = { x, z };
  for (const road of ROAD_SEGMENTS) {
    const clear = road.width * 0.5 + minRoadEdgeClear;
    for (let i = 0; i < road.points.length - 1; i++) {
      const res = pointToSegmentDistSq(p, road.points[i], road.points[i + 1]);
      if (res.distSq < clear * clear) return false;
    }
  }
  for (const inter of INTERSECTIONS) {
    if (Math.hypot(x - inter.x, z - inter.z) < inter.size * 0.78) return false;
  }
  if (isInCentralDepotLot(x, z, 2.0)) return false;
  for (const s of BUS_STOPS) {
    if (Math.hypot(x - s.x, z - s.z) < 12) return false;
  }
  return true;
}

export function buildStreetProps(
  textures: TextureLibrary,
  colliders: BoxCollider[]
): StreetPropsRefs {
  const group = new THREE.Group();
  const culledProps: Array<{ obj: THREE.Object3D; x: number; z: number; maxDistSq: number }> = [];

  const steelMat = new THREE.MeshStandardMaterial({
    color: '#64748b',
    metalness: 0.65,
    roughness: 0.35,
  });
  const darkIronMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.6,
    roughness: 0.42,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.85,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: '#8c5a32',
    roughness: 0.85,
  });
  const redMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.45 });
  const blueMat = new THREE.MeshStandardMaterial({ color: '#0284c7', roughness: 0.45 });
  const greenCabMat = new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.55 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: '#eab308', roughness: 0.45 });
  const orangeMat = new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.42 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.45 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#93c5fd',
    transparent: true,
    opacity: 0.38,
    roughness: 0.08,
  });

  // =========================================================================
  // 1. OVERHEAD HIGHWAY DIRECTIONAL GANTRY BRIDGES (Green & Blue Signs)
  // =========================================================================
  const gantrySpecs: Array<{
    x: number;
    z: number;
    rotY: number;
    span: number;
    leftTitle: string;
    leftSub: string;
    rightTitle: string;
    rightSub: string;
  }> = [
    {
      x: 0,
      z: 225,
      rotY: 0,
      span: 19,
      leftTitle: 'HARBOR BRIDGE',
      leftSub: 'MARINA · LIGHTHOUSE',
      rightTitle: 'WATERFRONT',
      rightSub: 'FERRIS WHEEL · PIER',
    },
    {
      x: 0,
      z: -165,
      rotY: 0,
      span: 19,
      leftTitle: 'EMERALD PARK',
      leftSub: 'UNIVERSITY CAMPUS',
      rightTitle: 'HIGHLAND RIDGE',
      rightSub: 'SCENIC SUMMIT 265M',
    },
    {
      x: -220,
      z: 0,
      rotY: Math.PI / 2,
      span: 19,
      leftTitle: 'OLD TOWN',
      leftSub: 'CLOCKTOWER · MARKET',
      rightTitle: 'CENTRAL HUB',
      rightSub: 'SKYLINE PLAZA',
    },
    {
      x: 240,
      z: 0,
      rotY: Math.PI / 2,
      span: 19,
      leftTitle: 'SUNRISE TECH',
      leftSub: 'BUS REPAIR DEPOT',
      rightTitle: 'EAST CAUSEWAY',
      rightSub: 'COASTAL PROMENADE',
    },
  ];

  for (const gSpec of gantrySpecs) {
    const gy = getSurfaceHeight(gSpec.x, gSpec.z);
    const g = new THREE.Group();
    g.position.set(gSpec.x, gy, gSpec.z);
    g.rotation.y = gSpec.rotY;

    const halfS = gSpec.span * 0.5;
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 7.6, 8), steelMat);
      leg.position.set(sx * halfS, 3.8, 0);
      leg.castShadow = true;
      g.add(leg);
    }
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(gSpec.span + 0.6, 0.34, 0.34), steelMat);
    topBeam.position.y = 7.45;
    topBeam.castShadow = true;
    g.add(topBeam);
    const botBeam = new THREE.Mesh(new THREE.BoxGeometry(gSpec.span + 0.4, 0.24, 0.24), steelMat);
    botBeam.position.y = 5.95;
    g.add(botBeam);

    const leftSignMat = new THREE.MeshStandardMaterial({
      map: createHighwaySignTexture(gSpec.leftTitle, gSpec.leftSub, '#15803d', '↑'),
      roughness: 0.35,
    });
    const rightSignMat = new THREE.MeshStandardMaterial({
      map: createHighwaySignTexture(gSpec.rightTitle, gSpec.rightSub, '#1d4ed8', '↗'),
      roughness: 0.35,
    });

    const leftSign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 0.14), leftSignMat);
    leftSign.position.set(-3.4, 6.75, 0);
    const rightSign = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 0.14), rightSignMat);
    rightSign.position.set(3.4, 6.75, 0);
    g.add(leftSign, rightSign);
    group.add(g);
    culledProps.push({ obj: g, x: gSpec.x, z: gSpec.z, maxDistSq: 560 * 560 });
  }

  // =========================================================================
  // 2. METRO UNDERGROUND STATION ENTRANCES (Stairs, Canopy & M Badge)
  // =========================================================================
  const metroSignTex = createStreetSignTexture('metro');
  const metroSignMat = new THREE.MeshBasicMaterial({ map: metroSignTex });
  const metroSpots: Array<[number, number, number]> = [
    [13.5, -42, 0],
    [-13.5, -245, Math.PI],
    [-255, -352, -Math.PI / 2],
    [-165, 373, Math.PI / 2],
  ];
  for (const [mx, mz, rotY] of metroSpots) {
    if (!isSafeSidewalkSpot(mx, mz, 1.8)) continue;
    const my = getSurfaceHeight(mx, mz) + 0.16;
    const m = new THREE.Group();
    m.position.set(mx, my, mz);
    m.rotation.y = rotY;

    // Concrete portal surround & descending stairs
    const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.4, 4.4), concreteMat);
    wallL.position.set(-1.35, 0.7, 0);
    const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.4, 4.4), concreteMat);
    wallR.position.set(1.35, 0.7, 0);
    const wallBack = new THREE.Mesh(new THREE.BoxGeometry(2.94, 1.6, 0.28), concreteMat);
    wallBack.position.set(0, 0.8, -2.1);
    const darkPit = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 3.6), darkIronMat);
    darkPit.position.set(0, 0.04, 0);
    m.add(wallL, wallR, wallBack, darkPit);

    for (let st = 0; st < 5; st++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.14, 0.42), steelMat);
      step.position.set(0, 0.25 - st * 0.04, 1.2 - st * 0.55);
      m.add(step);
    }

    // Steel canopy & glass roof
    for (const px of [-1.25, 1.25]) {
      for (const pz of [-1.9, 1.8]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.8, 8), steelMat);
        post.position.set(px, 1.4, pz);
        m.add(post);
      }
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.14, 4.3), whiteMat);
    roof.position.set(0, 2.85, -0.05);
    roof.castShadow = true;
    m.add(roof);

    const mSign = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), metroSignMat);
    mSign.position.set(0, 2.85, 2.12);
    m.add(mSign);

    group.add(m);
    culledProps.push({ obj: m, x: mx, z: mz, maxDistSq: 420 * 420 });
    colliders.push({
      minX: mx - 1.6,
      maxX: mx + 1.6,
      minZ: mz - 2.3,
      maxZ: mz + 2.3,
      maxY: my + 3.0,
      kind: 'prop',
    });
  }

  // =========================================================================
  // 3. STREET KIOSKS (Green Stall + Red/White Awning) & RED PHONE BOOTHS
  // =========================================================================
  const awningMat = new THREE.MeshStandardMaterial({
    map: textures.kioskAwningMap,
    roughness: 0.65,
  });
  const kioskSpots: Array<[number, number, number]> = [
    [-512, -13, 0],
    [-773, 95, Math.PI / 2],
    [22, 118, -Math.PI / 2],
    [-190, 374, 0],
    [195, 934, 0],
    [434, 85, -Math.PI / 2],
  ];
  for (const [kx, kz, rotY] of kioskSpots) {
    if (!isSafeSidewalkSpot(kx, kz, 1.8)) continue;
    const ky = getSurfaceHeight(kx, kz) + 0.16;
    const k = new THREE.Group();
    k.position.set(kx, ky, kz);
    k.rotation.y = rotY;

    const body = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.35, 2.1), greenCabMat);
    body.position.y = 1.18;
    body.castShadow = true;
    const counter = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.14, 0.55), woodMat);
    counter.position.set(0, 1.05, 1.12);
    const windowRecess = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.88, 0.1), darkIronMat);
    windowRecess.position.set(0, 1.56, 1.03);
    const awning = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.16, 0.95), awningMat);
    awning.position.set(0, 2.15, 1.32);
    awning.rotation.x = 0.32;
    awning.castShadow = true;
    k.add(body, counter, windowRecess, awning);
    group.add(k);
    culledProps.push({ obj: k, x: kx, z: kz, maxDistSq: 420 * 420 });

    colliders.push({
      minX: kx - 1.5,
      maxX: kx + 1.5,
      minZ: kz - 1.2,
      maxZ: kz + 1.2,
      maxY: ky + 2.5,
      kind: 'prop',
    });
  }

  // Red Telephone Booths
  const phoneSpots: Array<[number, number]> = [
    [-516, -13],
    [13.5, 42],
    [-412, -130],
    [433, -95],
    [-772, -110],
    [85, 933],
  ];
  for (const [px, pz] of phoneSpots) {
    if (!isSafeSidewalkSpot(px, pz, 1.4)) continue;
    const py = getSurfaceHeight(px, pz) + 0.16;
    const pb = new THREE.Group();
    pb.position.set(px, py, pz);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.35, 0.95), redMat);
    frame.position.y = 1.18;
    frame.castShadow = true;
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.98, 1.65, 0.72), glassMat);
    pane.position.y = 1.25;
    const pane2 = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.65, 0.98), glassMat);
    pane2.position.y = 1.25;
    pb.add(frame, pane, pane2);
    group.add(pb);
    culledProps.push({ obj: pb, x: px, z: pz, maxDistSq: 380 * 380 });
  }

  // =========================================================================
  // 4. SEWER MANHOLES & SPEED BUMPS ON ROADS (Zero Z-Fighting!)
  // =========================================================================
  const manholeGeo = new THREE.CylinderGeometry(0.46, 0.46, 0.025, 16);
  const manholeMat = new THREE.MeshStandardMaterial({
    color: '#1e242c',
    metalness: 0.65,
    roughness: 0.55,
  });
  const manholeSpots: Vec2[] = [
    { x: 2.5, z: 32 },
    { x: -2.8, z: -120 },
    { x: -210, z: 2.2 },
    { x: 185, z: -2.2 },
    { x: -510, z: 2.1 },
    { x: 422.5, z: 140 },
    { x: 2.4, z: 265 },
    { x: 560, z: -182 },
    { x: -165, z: -338 },
    { x: 110, z: 922 },
  ];
  const manholeInst = new THREE.InstancedMesh(manholeGeo, manholeMat, manholeSpots.length);
  const dummy = new THREE.Object3D();
  manholeSpots.forEach((p, i) => {
    dummy.position.set(p.x, getSurfaceHeight(p.x, p.z) + 0.026, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    manholeInst.setMatrixAt(i, dummy.matrix);
  });
  group.add(manholeInst);

  // Yellow & Black Striped Speed Bumps (gently on Old Town & Park/Suburb streets)
  const bumpMat = new THREE.MeshStandardMaterial({
    map: textures.speedBumpMap,
    roughness: 0.6,
  });
  const speedBumps: Array<{ x: number; z: number; rotY: number; w: number }> = [
    { x: -620, z: 0, rotY: Math.PI / 2, w: 14.8 },
    { x: -760, z: -95, rotY: 0, w: 12.2 },
    { x: -185, z: -500, rotY: Math.PI / 2, w: 12.2 },
    { x: 780, z: 85, rotY: 0, w: 12.2 },
    { x: -265, z: 920, rotY: Math.PI / 2, w: 13.0 },
  ];
  for (const sb of speedBumps) {
    const sy = getSurfaceHeight(sb.x, sb.z);
    const bump = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.42, sb.w, 8, 1, false, 0, Math.PI),
      bumpMat
    );
    bump.rotation.z = Math.PI / 2;
    bump.rotation.y = sb.rotY;
    bump.scale.set(1, 1, 0.22); // Low smooth 7cm profile so bus rolls smoothly
    bump.position.set(sb.x, sy + 0.02, sb.z);
    group.add(bump);
  }

  // =========================================================================
  // 5. INSTANCED URBAN STREET FURNITURE (Benches, Mailboxes, Cabinets, Bins, Signs, Cones, Fences)
  // =========================================================================
  const benchSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  const mailboxSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  const cabinetSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  const binSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  const woodPoleSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  const fenceSpots: Array<{ x: number; y: number; z: number; ry: number }> = [];
  const parkLampSpots: Array<{ x: number; y: number; z: number }> = [];

  for (const road of ROAD_SEGMENTS) {
    if (road.isBridge || road.isMountain || !road.hasSidewalks) continue;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / dist;
      const dz = (b.z - a.z) / dist;
      const nx = -dz;
      const nz = dx;
      const yaw = Math.atan2(dx, dz);

      for (let d = 32; d < dist - 32; d += 58) {
        const side = Math.floor(d / 58) % 2 === 0 ? 1 : -1;
        const px = a.x + dx * d + nx * (road.width * 0.5 + 2.35) * side;
        const pz = a.z + dz * d + nz * (road.width * 0.5 + 2.35) * side;
        if (!isSafeSidewalkSpot(px, pz, 1.5)) continue;
        const py = getSurfaceHeight(px, pz) + 0.16;
        const faceRoadYaw = side > 0 ? yaw - Math.PI / 2 : yaw + Math.PI / 2;

        const kind = Math.floor((d + i * 17) % 6);
        if (kind === 0) benchSpots.push({ x: px, y: py, z: pz, ry: faceRoadYaw });
        else if (kind === 1) binSpots.push({ x: px, y: py, z: pz, ry: faceRoadYaw });
        else if (kind === 2) mailboxSpots.push({ x: px, y: py, z: pz, ry: faceRoadYaw });
        else if (kind === 3) cabinetSpots.push({ x: px, y: py, z: pz, ry: faceRoadYaw });
        else if (kind === 4 && (road.id.includes('oldtown') || road.id.includes('suburb'))) {
          woodPoleSpots.push({ x: px, y: py, z: pz, ry: yaw });
        } else {
          parkLampSpots.push({ x: px, y: py, z: pz });
        }
      }
    }
  }

  // Sidewalk corner pedestrian guardrails near main Downtown intersections
  for (const inter of INTERSECTIONS) {
    if (!inter.hasTrafficLight) continue;
    const iy = getSurfaceHeight(inter.x, inter.z) + 0.16;
    const off = inter.size * 0.55 + 3.2;
    for (const [fx, fz, ry] of [
      [inter.x - off, inter.z - off + 2.2, Math.PI / 2],
      [inter.x + off, inter.z + off - 2.2, Math.PI / 2],
      [inter.x - off + 2.2, inter.z + off, 0],
      [inter.x + off - 2.2, inter.z - off, 0],
    ] as const) {
      fenceSpots.push({ x: fx, y: iy, z: fz, ry });
    }
  }

  // Instanced Benches
  if (benchSpots.length > 0) {
    const bSeat = new THREE.InstancedMesh(new THREE.BoxGeometry(0.55, 0.08, 1.8), woodMat, benchSpots.length);
    const bBack = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.45, 1.8), woodMat, benchSpots.length);
    const bLegs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.52, 0.44, 1.65), darkIronMat, benchSpots.length);
    benchSpots.forEach((p, i) => {
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, p.y + 0.46, p.z);
      dummy.updateMatrix();
      bSeat.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x - Math.cos(p.ry) * 0.24, p.y + 0.72, p.z + Math.sin(p.ry) * 0.24);
      dummy.updateMatrix();
      bBack.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 0.22, p.z);
      dummy.updateMatrix();
      bLegs.setMatrixAt(i, dummy.matrix);
    });
    group.add(bSeat, bBack, bLegs);
  }

  // Instanced Blue Mailboxes
  if (mailboxSpots.length > 0) {
    const mbInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.48, 1.05, 0.48), blueMat, mailboxSpots.length);
    const mbCap = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.48, 10, 1, false, 0, Math.PI),
      blueMat,
      mailboxSpots.length
    );
    mailboxSpots.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 0.52, p.z);
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mbInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 1.05, p.z);
      dummy.rotation.set(0, p.ry, Math.PI / 2);
      dummy.updateMatrix();
      mbCap.setMatrixAt(i, dummy.matrix);
    });
    group.add(mbInst, mbCap);
  }

  // Instanced Green Electrical Utility Cabinets
  if (cabinetSpots.length > 0) {
    const cabInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.85, 1.35, 0.65),
      greenCabMat,
      cabinetSpots.length
    );
    cabinetSpots.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 0.68, p.z);
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      cabInst.setMatrixAt(i, dummy.matrix);
    });
    cabInst.castShadow = true;
    group.add(cabInst);
  }

  // Instanced Recycling Bin Trios (Blue, Yellow, Green)
  if (binSpots.length > 0) {
    const binB = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.78, 0.36), blueMat, binSpots.length);
    const binY = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.78, 0.36), yellowMat, binSpots.length);
    const binG = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, 0.78, 0.36), greenCabMat, binSpots.length);
    binSpots.forEach((p, i) => {
      const tx = -Math.sin(p.ry) * 0.42;
      const tz = -Math.cos(p.ry) * 0.42;
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(1, 1, 1);

      dummy.position.set(p.x - tx, p.y + 0.39, p.z - tz);
      dummy.updateMatrix();
      binB.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 0.39, p.z);
      dummy.updateMatrix();
      binY.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x + tx, p.y + 0.39, p.z + tz);
      dummy.updateMatrix();
      binG.setMatrixAt(i, dummy.matrix);
    });
    group.add(binB, binY, binG);
  }

  // Instanced Wooden Utility Poles with Crossbars
  if (woodPoleSpots.length > 0) {
    const wpPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.19, 8.2, 8), woodMat, woodPoleSpots.length);
    const wpArm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.14, 0.14), woodMat, woodPoleSpots.length);
    woodPoleSpots.forEach((p, i) => {
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, p.y + 4.1, p.z);
      dummy.updateMatrix();
      wpPole.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 7.6, p.z);
      dummy.updateMatrix();
      wpArm.setMatrixAt(i, dummy.matrix);
    });
    wpPole.castShadow = true;
    group.add(wpPole, wpArm);
  }

  // Classic Black Park / Pedestrian Lamps with Nighttime Corona
  let parkGlobeMat: THREE.MeshStandardMaterial | null = null;
  let parkCoronaMat: THREE.ShaderMaterial | null = null;
  let parkCoronaInst: THREE.InstancedMesh | null = null;
  if (parkLampSpots.length > 0) {
    const plPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.12, 3.6, 8), darkIronMat, parkLampSpots.length);
    parkGlobeMat = new THREE.MeshStandardMaterial({
      color: '#fef9c3',
      emissive: '#ffd57a',
      emissiveIntensity: 0.08,
      roughness: 0.18,
    });
    const plGlobe = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.2, 10, 10),
      parkGlobeMat,
      parkLampSpots.length
    );
    parkCoronaMat = createLampCoronaMaterial(1.45);
    parkCoronaInst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1.0, 1.0),
      parkCoronaMat,
      parkLampSpots.length
    );
    parkLampSpots.forEach((p, i) => {
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.position.set(p.x, p.y + 1.8, p.z);
      dummy.updateMatrix();
      plPole.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 3.7, p.z);
      dummy.updateMatrix();
      plGlobe.setMatrixAt(i, dummy.matrix);
      parkCoronaInst!.setMatrixAt(i, dummy.matrix);
    });
    parkCoronaInst.computeBoundingSphere();
    group.add(plPole, plGlobe, parkCoronaInst);
  }

  // Corner Pedestrian Steel Guardrails
  if (fenceSpots.length > 0) {
    const fMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.6, 0.92, 0.08), steelMat, fenceSpots.length);
    fenceSpots.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 0.46, p.z);
      dummy.rotation.set(0, p.ry, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      fMesh.setMatrixAt(i, dummy.matrix);
    });
    group.add(fMesh);
  }

  // =========================================================================
  // 6. ROADWORK CONES, CONCRETE & RED/WHITE BARRIERS & STREET SIGNS (Around Depot & Bridges)
  // =========================================================================
  const stopSignMat = new THREE.MeshBasicMaterial({ map: createStreetSignTexture('stop'), transparent: true });
  const warnSignMat = new THREE.MeshBasicMaterial({ map: createStreetSignTexture('warn'), transparent: true });
  const busSignMat = new THREE.MeshBasicMaterial({ map: createStreetSignTexture('bus'), transparent: true });

  const signPlacements: Array<[number, number, number, THREE.Material]> = [
    [-11.5, 48, 0, busSignMat],
    [11.5, 385, Math.PI, warnSignMat],
    [408, 440, 0, warnSignMat],
    [-412, -330, 0, stopSignMat],
    [-748, -328, 0, stopSignMat],
    [432, -330, Math.PI, warnSignMat],
  ];
  for (const [sx, sz, ry, sMat] of signPlacements) {
    const sy = getSurfaceHeight(sx, sz) + 0.16;
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.7, 6), steelMat);
    post.position.set(sx, sy + 1.35, sz);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.75), sMat);
    face.position.set(sx, sy + 2.45, sz + (ry === 0 ? 0.05 : -0.05));
    face.rotation.y = ry;
    group.add(post, face);
  }

  // Depot Shoulder Cones & Red/White Road Barriers (neatly flanking Depot bay without blocking entry!)
  const coneGeo = new THREE.ConeGeometry(0.24, 0.72, 10);
  const coneSpots: Vec2[] = [
    { x: DEPOT_REPAIR_ZONE.x - 16, z: DEPOT_REPAIR_ZONE.z - 8 },
    { x: DEPOT_REPAIR_ZONE.x - 14, z: DEPOT_REPAIR_ZONE.z - 8 },
    { x: DEPOT_REPAIR_ZONE.x + 14, z: DEPOT_REPAIR_ZONE.z - 8 },
    { x: DEPOT_REPAIR_ZONE.x + 16, z: DEPOT_REPAIR_ZONE.z - 8 },
  ];
  const coneInst = new THREE.InstancedMesh(coneGeo, orangeMat, coneSpots.length);
  coneSpots.forEach((c, i) => {
    dummy.position.set(c.x, getSurfaceHeight(c.x, c.z) + 0.36, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    coneInst.setMatrixAt(i, dummy.matrix);
  });
  group.add(coneInst);

  // Red/White plastic roadwork barriers along Depot rear wall & bridge approach shoulders
  for (const [bx, bz, isRed] of [
    [DEPOT_REPAIR_ZONE.x - 5, DEPOT_REPAIR_ZONE.z - 12, true],
    [DEPOT_REPAIR_ZONE.x - 2.6, DEPOT_REPAIR_ZONE.z - 12, false],
    [DEPOT_REPAIR_ZONE.x + 2.6, DEPOT_REPAIR_ZONE.z - 12, true],
    [DEPOT_REPAIR_ZONE.x + 5, DEPOT_REPAIR_ZONE.z - 12, false],
  ] as const) {
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(2.1, 0.85, 0.45),
      isRed ? redMat : whiteMat
    );
    bar.position.set(bx, getSurfaceHeight(bx, bz) + 0.42, bz);
    bar.castShadow = true;
    group.add(bar);
  }

  return {
    group,
    update(nightFactor, wetness = 0, focusX, focusZ) {
      const active = THREE.MathUtils.clamp(Math.max(nightFactor, wetness * 0.25), 0, 1);
      if (parkGlobeMat) {
        parkGlobeMat.emissiveIntensity = THREE.MathUtils.lerp(0.08, 3.2, active);
      }
      if (parkCoronaMat && parkCoronaInst) {
        parkCoronaInst.visible = active > 0.015;
        parkCoronaMat.uniforms.uIntensity.value = active * 0.85;
        parkCoronaMat.uniforms.uWetness.value = wetness;
      }
      if (focusX !== undefined && focusZ !== undefined) {
        for (let i = 0; i < culledProps.length; i++) {
          const cp = culledProps[i];
          const dx = cp.x - focusX;
          const dz = cp.z - focusZ;
          cp.obj.visible = dx * dx + dz * dz < cp.maxDistSq;
        }
      }
    },
  };
}
