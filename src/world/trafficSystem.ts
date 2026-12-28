import * as THREE from 'three';
import type { BusState, Vec2 } from '../types/game';
import type { TrafficObstacle } from '../game/busPhysics';
import {
  createHeadlightPoolTexture,
  createLicensePlateTexture,
  type TextureLibrary,
} from '../graphics/textures';
import { getSurfaceHeight, HIGHLAND_ROAD_NODES } from './elevation';
import { getIntersectionLightState, INTERSECTIONS } from './roadNetwork';
import {
  ALPS_GATE,
  ALPS_LOOP_POINTS,
  BARCELONA_GATE,
  BARCELONA_LOOP_POINTS,
  RIO_GATE,
  RIO_LOOP_POINTS,
  TOKYO_GATE,
  TOKYO_LOOP_POINTS,
} from './multiCityPaths';
import {
  attachGlbCarToSlot,
  CAR_VARIANT_SPECS,
  loadCarTemplate,
  type CarModelVariant,
  type CarVariantSpec,
} from './carModelLoader';

type VehicleStyle = 'sedan' | 'taxi' | 'suv' | 'van';

interface TrafficLoop {
  points: Vec2[]; // Closed continuous loop with corner fillets
  yPoints?: number[]; // Optional matching elevations for multi-level city viaducts
  speedLimitMs: number;
  laneOffset: number;
}

interface TrafficCar {
  mesh: THREE.Group;
  chassisPivot: THREE.Group;
  wheelMeshes: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  wheelRadius: number;
  brakeMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  leftBlinkMat: THREE.MeshStandardMaterial;
  rightBlinkMat: THREE.MeshStandardMaterial;
  beamPoolMat: THREE.MeshBasicMaterial;
  paintMat: THREE.MeshPhysicalMaterial | null;
  interiorMats: THREE.MeshStandardMaterial[];
  style: VehicleStyle;
  loopIndex: number;
  segIndex: number;
  segT: number;
  dirSign: 1 | -1;
  speedMs: number;
  maxSpeedMs: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  wheelSpin: number;
  dynPitch: number;
  dynRoll: number;
  radius: number;
}

export interface TrafficSystemRefs {
  group: THREE.Group;
  setDensity: (density: 'low' | 'medium' | 'high') => void;
  startStreaming: () => void;
  update: (dt: number, elapsedSec: number, nightFactor: number, bus: BusState) => void;
  getObstacles: () => TrafficObstacle[];
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** Smoothly round sharp corners of a closed polyline so cars curve naturally at intersections. */
function buildRoundedLoop(raw: Vec2[], cornerRadius = 11): Vec2[] {
  const out: Vec2[] = [];
  const n = raw.length;
  for (let i = 0; i < n; i++) {
    const prev = raw[(i - 1 + n) % n];
    const curr = raw[i];
    const next = raw[(i + 1) % n];

    const v1x = prev.x - curr.x;
    const v1z = prev.z - curr.z;
    const l1 = Math.hypot(v1x, v1z) || 1;

    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const l2 = Math.hypot(v2x, v2z) || 1;

    // Skip bevel if collinear
    const dot = (v1x * v2x + v1z * v2z) / (l1 * l2);
    if (dot < -0.98) {
      out.push(curr);
      continue;
    }

    const r = Math.min(cornerRadius, l1 * 0.35, l2 * 0.35);
    const p1 = { x: curr.x + (v1x / l1) * r, z: curr.z + (v1z / l1) * r };
    const p2 = { x: curr.x + (v2x / l2) * r, z: curr.z + (v2z / l2) * r };

    // 4-step quadratic Bezier arc around intersection corner
    for (let s = 0; s <= 4; s++) {
      const t = s / 4;
      const omt = 1 - t;
      out.push({
        x: omt * omt * p1.x + 2 * omt * t * curr.x + t * t * p2.x,
        z: omt * omt * p1.z + 2 * omt * t * curr.z + t * t * p2.z,
      });
    }
  }
  return out;
}

function buildTrafficLoops(): TrafficLoop[] {
  return [
    // 1. Downtown Inner Ring
    {
      points: buildRoundedLoop([
        { x: -400, z: -340 },
        { x: 420, z: -340 },
        { x: 420, z: 360 },
        { x: -400, z: 360 },
      ]),
      speedLimitMs: 52 / 3.6,
      laneOffset: 3.3,
    },
    // 2. Metro Main Cross-City + Waterfront Loop
    {
      points: buildRoundedLoop([
        { x: -760, z: 0 },
        { x: 780, z: 0 },
        { x: 780, z: 360 },
        { x: -760, z: 360 },
      ]),
      speedLimitMs: 54 / 3.6,
      laneOffset: 3.2,
    },
    // 3. Harbor Suspension Bridge & East Causeway Loop
    {
      points: buildRoundedLoop([
        { x: 0, z: 360 },
        { x: 0, z: 920 },
        { x: 420, z: 920 },
        { x: 420, z: 360 },
      ]),
      speedLimitMs: 64 / 3.6,
      laneOffset: 3.4,
    },
    // 4. Old Town & Emerald Park Scenic Loop
    {
      points: buildRoundedLoop([
        { x: -760, z: -340 },
        { x: -400, z: -340 },
        { x: -400, z: -500 },
        { x: -340, z: -680 },
        { x: -135, z: -740 },
        { x: 80, z: -690 },
        { x: 180, z: -540 },
        { x: 180, z: -340 },
        { x: 0, z: -340 },
        { x: 0, z: 0 },
        { x: -760, z: 0 },
      ]),
      speedLimitMs: 48 / 3.6,
      laneOffset: 2.9,
    },
    // 5. Sunrise Suburbs & Tech Loop
    {
      points: buildRoundedLoop([
        { x: 420, z: -180 },
        { x: 780, z: -180 },
        { x: 780, z: 360 },
        { x: 420, z: 360 },
      ]),
      speedLimitMs: 52 / 3.6,
      laneOffset: 3.0,
    },
    // 6. Highland Ridge Mountain Loop
    {
      points: buildRoundedLoop(
        [
          ...HIGHLAND_ROAD_NODES.map((n) => ({ x: n.x, z: n.z })),
          { x: 420, z: -340 },
        ],
        8
      ),
      speedLimitMs: 48 / 3.6,
      laneOffset: 2.9,
    },
    // 7. Tokyo Bay & Shuto Loop
    {
      points: TOKYO_LOOP_POINTS.slice(0, -1).map((p) => ({ x: p.x, z: p.z })),
      yPoints: TOKYO_LOOP_POINTS.slice(0, -1).map((p) => p.y),
      speedLimitMs: 68 / 3.6,
      laneOffset: 3.3,
    },
    // 8. Rio Copacabana & Candelaria Loop
    {
      points: RIO_LOOP_POINTS.slice(0, -1).map((p) => ({ x: p.x, z: p.z })),
      yPoints: RIO_LOOP_POINTS.slice(0, -1).map((p) => p.y),
      speedLimitMs: 68 / 3.6,
      laneOffset: 3.3,
    },
    // 9. Trans-World Intercity Highway (Tokyo Gate <-> Grand Metro <-> Rio Gate)
    {
      points: [
        { x: TOKYO_GATE.x, z: 0 },
        { x: -760, z: 0 },
        { x: 780, z: 0 },
        { x: RIO_GATE.x, z: 0 },
      ],
      speedLimitMs: 82 / 3.6,
      laneOffset: 3.5,
    },
    // 10. Barcelona Coast, Sagrada Familia & Maremagnum Loop
    {
      points: BARCELONA_LOOP_POINTS.slice(0, -1).map((p) => ({ x: p.x, z: p.z })),
      yPoints: BARCELONA_LOOP_POINTS.slice(0, -1).map((p) => p.y),
      speedLimitMs: 68 / 3.6,
      laneOffset: 3.3,
    },
    // 11. Mediterranean Skyway Bridge (Grand Metro Harbor <-> Barcelona Gate)
    {
      points: [
        { x: 0, z: 360 },
        { x: 0, z: 960 },
        { x: 0, z: 1600 },
        { x: BARCELONA_GATE.x, z: BARCELONA_GATE.z },
      ],
      speedLimitMs: 80 / 3.6,
      laneOffset: 3.4,
    },
    // 12. Alps Snow Village & Summit Mountain Circuit
    {
      points: ALPS_LOOP_POINTS.slice(0, -1).map((p) => ({ x: p.x, z: p.z })),
      yPoints: ALPS_LOOP_POINTS.slice(0, -1).map((p) => p.y),
      speedLimitMs: 64 / 3.6,
      laneOffset: 3.3,
    },
    // 13. North Alpine Suspension Viaduct (Grand Metro Center <-> Alps Gate)
    {
      points: [
        { x: 0, z: -500 },
        { x: 0, z: -960 },
        { x: 0, z: -1650 },
        { x: ALPS_GATE.x, z: ALPS_GATE.z },
      ],
      speedLimitMs: 82 / 3.6,
      laneOffset: 3.4,
    },
  ];
}

function extrudeCarProfile(shape: THREE.Shape, widthX: number, bevel = 0.08): THREE.BufferGeometry {
  const depth = Math.max(0.05, widthX - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

const CAR_PAINTS = [
  '#e2e8f0', // Pearl White
  '#1e293b', // Obsidian Slate
  '#1d4ed8', // Cobalt Blue
  '#b91c1c', // Crimson Metallic
  '#0f766e', // Deep Teal
  '#64748b', // Titanium Silver
  '#4338ca', // Indigo Pearl
  '#374151', // Gunmetal
];

interface StyleGeometries {
  body: THREE.BufferGeometry;
  cabin: THREE.BufferGeometry;
  wheelR: number;
  width: number;
  length: number;
  frontZ: number;
  rearZ: number;
  noseZ: number;
  tailZ: number;
  lightY: number;
  cabSideW: number;
  cabTopY: number;
}

function createStyleGeometries(): Record<VehicleStyle, StyleGeometries> {
  // 1. SEDAN / TAXI sculpted silhouette
  const sedanBody = new THREE.Shape();
  sedanBody.moveTo(-2.15, 0.28);
  sedanBody.lineTo(-1.72, 0.24);
  sedanBody.absarc(-1.32, 0.34, 0.42, Math.PI, 0, true);
  sedanBody.lineTo(0.95, 0.24);
  sedanBody.absarc(1.36, 0.34, 0.42, Math.PI, 0, true);
  sedanBody.lineTo(2.1, 0.26);
  sedanBody.quadraticCurveTo(2.26, 0.42, 2.18, 0.68);
  sedanBody.quadraticCurveTo(1.85, 0.88, 1.02, 0.94);
  sedanBody.lineTo(-1.55, 0.96);
  sedanBody.quadraticCurveTo(-2.08, 0.98, -2.18, 0.72);
  sedanBody.closePath();

  const sedanCabin = new THREE.Shape();
  sedanCabin.moveTo(-1.58, 0.92);
  sedanCabin.quadraticCurveTo(-1.18, 1.4, -0.78, 1.44);
  sedanCabin.lineTo(0.28, 1.44);
  sedanCabin.quadraticCurveTo(0.68, 1.25, 1.04, 0.92);
  sedanCabin.closePath();

  // 2. SUV sculpted silhouette
  const suvBody = new THREE.Shape();
  suvBody.moveTo(-2.22, 0.32);
  suvBody.lineTo(-1.78, 0.28);
  suvBody.absarc(-1.36, 0.39, 0.46, Math.PI, 0, true);
  suvBody.lineTo(0.96, 0.28);
  suvBody.absarc(1.42, 0.39, 0.46, Math.PI, 0, true);
  suvBody.lineTo(2.18, 0.32);
  suvBody.quadraticCurveTo(2.3, 0.56, 2.22, 0.96);
  suvBody.quadraticCurveTo(1.85, 1.12, 1.08, 1.14);
  suvBody.lineTo(-2.05, 1.14);
  suvBody.quadraticCurveTo(-2.25, 0.95, -2.22, 0.32);
  suvBody.closePath();

  const suvCabin = new THREE.Shape();
  suvCabin.moveTo(-1.98, 1.1);
  suvCabin.lineTo(-1.75, 1.66);
  suvCabin.lineTo(0.45, 1.68);
  suvCabin.quadraticCurveTo(0.84, 1.45, 1.12, 1.1);
  suvCabin.closePath();

  // 3. VAN / SPRINTER silhouette
  const vanBody = new THREE.Shape();
  vanBody.moveTo(-2.45, 0.28);
  vanBody.lineTo(-1.92, 0.25);
  vanBody.absarc(-1.48, 0.36, 0.44, Math.PI, 0, true);
  vanBody.lineTo(1.06, 0.25);
  vanBody.absarc(1.5, 0.36, 0.44, Math.PI, 0, true);
  vanBody.lineTo(2.38, 0.28);
  vanBody.quadraticCurveTo(2.5, 0.55, 2.42, 1.02);
  vanBody.quadraticCurveTo(2.15, 1.55, 1.58, 2.12);
  vanBody.lineTo(-2.28, 2.12);
  vanBody.quadraticCurveTo(-2.48, 2.02, -2.45, 0.28);
  vanBody.closePath();

  const vanCabin = new THREE.Shape();
  vanCabin.moveTo(0.88, 1.24);
  vanCabin.lineTo(1.52, 2.02);
  vanCabin.lineTo(2.08, 1.38);
  vanCabin.lineTo(1.75, 1.18);
  vanCabin.closePath();

  const sedanGeo = {
    body: extrudeCarProfile(sedanBody, 1.84, 0.08),
    cabin: extrudeCarProfile(sedanCabin, 1.54, 0.07),
    wheelR: 0.34,
    width: 1.84,
    length: 4.4,
    frontZ: 1.36,
    rearZ: -1.32,
    noseZ: 2.24,
    tailZ: -2.2,
    lightY: 0.66,
    cabSideW: 1.62,
    cabTopY: 1.44,
  };

  return {
    sedan: sedanGeo,
    taxi: sedanGeo,
    suv: {
      body: extrudeCarProfile(suvBody, 1.94, 0.09),
      cabin: extrudeCarProfile(suvCabin, 1.64, 0.08),
      wheelR: 0.39,
      width: 1.94,
      length: 4.55,
      frontZ: 1.42,
      rearZ: -1.36,
      noseZ: 2.28,
      tailZ: -2.26,
      lightY: 0.82,
      cabSideW: 1.72,
      cabTopY: 1.68,
    },
    van: {
      body: extrudeCarProfile(vanBody, 2.02, 0.09),
      cabin: extrudeCarProfile(vanCabin, 1.78, 0.04),
      wheelR: 0.36,
      width: 2.02,
      length: 4.95,
      frontZ: 1.5,
      rearZ: -1.48,
      noseZ: 2.48,
      tailZ: -2.48,
      lightY: 0.72,
      cabSideW: 1.82,
      cabTopY: 2.12,
    },
  };
}

function createVehicleMesh(
  style: VehicleStyle,
  isTaxi: boolean,
  variantSpec: CarVariantSpec,
  colorHex: string,
  geos: StyleGeometries,
  textures: TextureLibrary,
  plateCode: string,
  sharedDark: THREE.MeshStandardMaterial,
  sharedChrome: THREE.MeshStandardMaterial,
  sharedGlass: THREE.MeshPhysicalMaterial,
  sharedTire: THREE.MeshStandardMaterial,
  sharedRim: THREE.MeshStandardMaterial,
  sharedShadowMat: THREE.MeshBasicMaterial,
  headlightPoolTex: THREE.Texture
): {
  group: THREE.Group;
  chassisPivot: THREE.Group;
  placeholderGroup: THREE.Group;
  wheelMeshes: THREE.Object3D[];
  frontWheelPivots: THREE.Object3D[];
  brakeMat: THREE.MeshStandardMaterial;
  headMat: THREE.MeshStandardMaterial;
  leftBlinkMat: THREE.MeshStandardMaterial;
  rightBlinkMat: THREE.MeshStandardMaterial;
  beamPoolMat: THREE.MeshBasicMaterial;
} {
  const g = new THREE.Group();
  const chassisPivot = new THREE.Group();
  const placeholderGroup = new THREE.Group();
  chassisPivot.add(placeholderGroup);
  g.add(chassisPivot);
  const isVan = style === 'van';

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(variantSpec.width * 1.18, variantSpec.length * 1.08),
    sharedShadowMat
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.024;
  shadow.renderOrder = 1;
  g.add(shadow);

  // Nighttime Ground Headlight Pool ahead of the car
  const beamPoolMat = new THREE.MeshBasicMaterial({
    map: headlightPoolTex,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beamPool = new THREE.Mesh(
    new THREE.PlaneGeometry(variantSpec.width * 1.55, 5.4),
    beamPoolMat
  );
  beamPool.rotation.x = -Math.PI / 2;
  beamPool.position.set(0, 0.036, variantSpec.noseZ + 2.55);
  g.add(beamPool);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: isTaxi ? '#eab308' : colorHex,
    roughness: isVan ? 0.28 : 0.14,
    metalness: isVan ? 0.3 : 0.55,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.8,
  });

  // Fallback placeholder body & wheels (replaced seamlessly once GLB resolves)
  const bodyMesh = new THREE.Mesh(geos.body, paintMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  placeholderGroup.add(bodyMesh);

  const cabinMesh = new THREE.Mesh(geos.cabin, isVan ? sharedGlass : paintMat);
  cabinMesh.castShadow = true;
  placeholderGroup.add(cabinMesh);

  if (!isVan) {
    const winBand = new THREE.Mesh(
      new THREE.BoxGeometry(geos.cabSideW - 0.04, 0.36, style === 'suv' ? 2.38 : 1.92),
      sharedGlass
    );
    winBand.position.set(0, geos.cabTopY - 0.27, style === 'suv' ? -0.45 : -0.35);
    placeholderGroup.add(winBand);

    const ws = new THREE.Mesh(new THREE.BoxGeometry(geos.cabSideW - 0.12, 0.44, 0.56), sharedGlass);
    ws.position.set(0, geos.cabTopY - 0.24, 0.72);
    ws.rotation.x = 0.78;
    placeholderGroup.add(ws);
  }

  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(geos.width * 0.48, 0.22, 0.06),
    sharedDark
  );
  grille.position.set(0, geos.lightY - 0.04, geos.noseZ - 0.02);
  placeholderGroup.add(grille);

  for (const sx of [-1, 1]) {
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.12), paintMat);
    mir.position.set(sx * (geos.width * 0.5 + 0.04), geos.lightY + 0.34, 0.62);
    placeholderGroup.add(mir);
  }

  if (style === 'suv') {
    for (const sx of [-0.58, 0.58]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1.85), sharedChrome);
      rail.position.set(sx, geos.cabTopY + 0.04, -0.65);
      placeholderGroup.add(rail);
    }
  }

  const wheelMeshes: THREE.Object3D[] = [];
  const frontWheelPivots: THREE.Object3D[] = [];
  const tireW = 0.23;

  for (const wz of [geos.frontZ, geos.rearZ]) {
    const isFront = wz === geos.frontZ;
    for (const sx of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(sx * (geos.width * 0.46), geos.wheelR, wz);

      const spin = new THREE.Group();
      pivot.add(spin);

      const tire = new THREE.Mesh(
        new THREE.CylinderGeometry(geos.wheelR, geos.wheelR, tireW, 20),
        [sharedTire, sharedDark, sharedDark]
      );
      tire.rotation.z = Math.PI / 2;
      tire.castShadow = true;
      spin.add(tire);

      const rimFace = new THREE.Mesh(new THREE.CircleGeometry(geos.wheelR * 0.96, 18), sharedRim);
      rimFace.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      rimFace.position.x = sx * (tireW * 0.5 + 0.006);
      spin.add(rimFace);

      placeholderGroup.add(pivot);
      wheelMeshes.push(spin);
      if (isFront) frontWheelPivots.push(pivot);
    }
  }

  // Persistent High-Detail Accessories on chassisPivot (survive GLB swap!):
  // 1. Crisp License Plates matched to exact GLB bumpers
  const plateMat = new THREE.MeshBasicMaterial({ map: createLicensePlateTexture(plateCode) });
  const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1), plateMat);
  frontPlate.position.set(0, variantSpec.plateYFront, variantSpec.noseZ + 0.012);
  chassisPivot.add(frontPlate);

  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1), plateMat);
  rearPlate.rotation.y = Math.PI;
  rearPlate.position.set(0, variantSpec.plateYRear, variantSpec.tailZ - 0.012);
  chassisPivot.add(rearPlate);

  // 2. Taxi Checker Side Strips & Illuminated Roof Sign
  if (isTaxi) {
    const checkerMat = new THREE.MeshStandardMaterial({ map: textures.taxiStripMap, roughness: 0.4 });
    for (const sx of [-1, 1]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.1, 1.9), checkerMat);
      strip.position.set(sx * (variantSpec.width * 0.46), 0.72, -0.05);
      chassisPivot.add(strip);
    }
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.54, 0.16, 0.22),
      new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#facc15',
        emissiveIntensity: 2.0,
      })
    );
    sign.position.set(0, variantSpec.roofTopY + 0.08, -0.08);
    chassisPivot.add(sign);
  }

  // 3. Real Glow Headlights, Rear Brake Lamps & Amber Corner Turn Signals
  const headMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#fff6d6',
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.85,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: '#991b1b',
    emissive: '#ef4444',
    emissiveIntensity: 0.35,
    transparent: true,
    opacity: 0.88,
  });
  const leftBlinkMat = new THREE.MeshStandardMaterial({
    color: '#d97706',
    emissive: '#f59e0b',
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0.9,
  });
  const rightBlinkMat = new THREE.MeshStandardMaterial({
    color: '#d97706',
    emissive: '#f59e0b',
    emissiveIntensity: 0,
    transparent: true,
    opacity: 0.9,
  });

  const [fx, fy, fz] = variantSpec.frontLightPos;
  const [rx, ry, rz] = variantSpec.rearLightPos;
  for (const sx of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.CircleGeometry(0.065, 10), headMat);
    hl.position.set(sx * fx, fy, fz);
    chassisPivot.add(hl);

    const bl = new THREE.Mesh(new THREE.CircleGeometry(0.065, 10), brakeMat);
    bl.rotation.y = Math.PI;
    bl.position.set(sx * rx, ry, rz);
    chassisPivot.add(bl);

    const bMat = sx > 0 ? leftBlinkMat : rightBlinkMat;
    const fBlink = new THREE.Mesh(new THREE.CircleGeometry(0.042, 8), bMat);
    fBlink.position.set(sx * (fx + 0.08), fy - 0.04, fz - 0.01);
    chassisPivot.add(fBlink);

    const rBlink = new THREE.Mesh(new THREE.CircleGeometry(0.042, 8), bMat);
    rBlink.rotation.y = Math.PI;
    rBlink.position.set(sx * (rx + 0.06), ry + 0.04, rz + 0.01);
    chassisPivot.add(rBlink);
  }

  return {
    group: g,
    chassisPivot,
    placeholderGroup,
    wheelMeshes,
    frontWheelPivots,
    brakeMat,
    headMat,
    leftBlinkMat,
    rightBlinkMat,
    beamPoolMat,
  };
}

export function createTrafficSystem(
  textures: TextureLibrary,
  opts?: { deferStream?: boolean }
): TrafficSystemRefs {
  const group = new THREE.Group();
  const loops = buildTrafficLoops();
  const styleGeos = createStyleGeometries();

  const sharedDark = new THREE.MeshStandardMaterial({ color: '#11161f', roughness: 0.72 });
  const sharedChrome = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.16, metalness: 0.9 });
  const sharedGlass = new THREE.MeshPhysicalMaterial({
    color: '#0d192a',
    roughness: 0.03,
    metalness: 0.28,
    clearcoat: 1.0,
    envMapIntensity: 2.3,
  });
  const sharedTire = new THREE.MeshStandardMaterial({ map: textures.tireTreadMap, roughness: 0.85 });
  const sharedRim = new THREE.MeshStandardMaterial({
    map: textures.alloyRimMap,
    roughness: 0.3,
    metalness: 0.75,
  });
  const sharedShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const headlightPoolTex = createHeadlightPoolTexture();

  const cars: TrafficCar[] = [];
  const obstacles: TrafficObstacle[] = [];
  const streamJobs: Array<{
    variant: CarModelVariant;
    glbUrl: string;
    tintHex: string;
    placeholderGroup: THREE.Group;
    carEntry: TrafficCar;
  }> = [];
  const maxPool = 78;
  let activeCount = 54;

  const glbPool: Array<{ variant: CarModelVariant; isTaxi: boolean; style: VehicleStyle }> = [
    { variant: 3, isTaxi: false, style: 'sedan' },
    { variant: 5, isTaxi: false, style: 'suv' },
    { variant: 3, isTaxi: true, style: 'taxi' },
    { variant: 1, isTaxi: false, style: 'sedan' },
    { variant: 2, isTaxi: false, style: 'van' },
    { variant: 4, isTaxi: false, style: 'suv' },
  ];

  const isBrowserHttp =
    typeof window !== 'undefined' &&
    typeof Image !== 'undefined' &&
    Boolean(window.location?.protocol?.startsWith('http'));

  for (let i = 0; i < maxPool; i++) {
    const slotCfg = glbPool[i % glbPool.length];
    const variantSpec = CAR_VARIANT_SPECS[slotCfg.variant];
    const tintHex = slotCfg.isTaxi
      ? '#fde047'
      : variantSpec.bodyTints[i % variantSpec.bodyTints.length];
    const color = CAR_PAINTS[(i * 3) % CAR_PAINTS.length];
    const plate = `GM ${100 + i * 17}`;
    const built = createVehicleMesh(
      slotCfg.style,
      slotCfg.isTaxi,
      variantSpec,
      color,
      styleGeos[slotCfg.style],
      textures,
      plate,
      sharedDark,
      sharedChrome,
      sharedGlass,
      sharedTire,
      sharedRim,
      sharedShadowMat,
      headlightPoolTex
    );

    const loopIndex = i % loops.length;
    const loop = loops[loopIndex];
    const segIndex = (i * 3) % loop.points.length;
    const dirSign: 1 | -1 = i % 2 === 0 ? 1 : -1;
    const pA = loop.points[segIndex];
    const pB = loop.points[(segIndex + 1) % loop.points.length];
    const initHeading = Math.atan2((pB.x - pA.x) * dirSign, (pB.z - pA.z) * dirSign);

    const initY = loop.yPoints ? loop.yPoints[segIndex] : getSurfaceHeight(pA.x, pA.z);
    group.add(built.group);
    const carEntry: TrafficCar = {
      mesh: built.group,
      chassisPivot: built.chassisPivot,
      wheelMeshes: built.wheelMeshes,
      frontWheelPivots: built.frontWheelPivots,
      wheelRadius: variantSpec.wheelR,
      brakeMat: built.brakeMat,
      headMat: built.headMat,
      leftBlinkMat: built.leftBlinkMat,
      rightBlinkMat: built.rightBlinkMat,
      beamPoolMat: built.beamPoolMat,
      paintMat: null,
      interiorMats: [],
      style: slotCfg.style,
      loopIndex,
      segIndex,
      segT: ((i * 0.29) % 0.8) + 0.1,
      dirSign,
      speedMs: loop.speedLimitMs * 0.8,
      maxSpeedMs: loop.speedLimitMs * (0.86 + (i % 4) * 0.06),
      x: pA.x,
      y: initY,
      z: pA.z,
      heading: initHeading,
      wheelSpin: 0,
      dynPitch: 0,
      dynRoll: 0,
      radius: Math.max(1.9, variantSpec.length * 0.44),
    };
    cars.push(carEntry);
    obstacles.push({ x: 0, z: 0, radius: carEntry.radius });
    streamJobs.push({
      variant: slotCfg.variant,
      glbUrl: variantSpec.glbUrl,
      tintHex,
      placeholderGroup: built.placeholderGroup,
      carEntry,
    });
  }

  let streamStarted = false;
  const startStreaming = () => {
    if (streamStarted || !isBrowserHttp) return;
    streamStarted = true;
    for (const job of streamJobs) {
      loadCarTemplate(job.variant)
        .then((tpl) => {
          job.placeholderGroup.visible = false;
          const rig = attachGlbCarToSlot(
            tpl,
            job.carEntry.mesh,
            job.carEntry.chassisPivot,
            job.tintHex
          );
          job.carEntry.wheelMeshes = rig.wheelSpins;
          job.carEntry.frontWheelPivots = rig.frontSteerPivots;
          job.carEntry.wheelRadius = rig.wheelRadius;
          job.carEntry.paintMat = rig.paintMat;
          job.carEntry.interiorMats = rig.interiorMats;
        })
        .catch((err) => {
          console.error(`Failed to load ${job.glbUrl}:`, err);
        });
    }
  };
  if (!opts?.deferStream) {
    startStreaming();
  }

  const updatePositionsAndRender = (
    dt: number,
    elapsedSec: number,
    nightFactor: number,
    bus: BusState
  ) => {
    for (let i = 0; i < cars.length; i++) {
      const car = cars[i];
      const active = i < activeCount;
      car.mesh.visible = active;
      if (!active) {
        obstacles[i].x = 99999;
        obstacles[i].z = 99999;
        continue;
      }

      const loop = loops[car.loopIndex];
      const pts = loop.points;
      const nPts = pts.length;
      const a = pts[car.segIndex];
      const b = pts[(car.segIndex + 1) % nPts];

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz) || 1;
      const vx = (dx / segLen) * car.dirSign;
      const vz = (dz / segLen) * car.dirSign;

      // Right-hand lane normal
      const rx = -vz;
      const rz = vx;
      const laneX = a.x + dx * car.segT + rx * loop.laneOffset;
      const laneZ = a.z + dz * car.segT + rz * loop.laneOffset;

      let targetSpeed = car.maxSpeedMs;

      // 1. Traffic lights check
      for (const inter of INTERSECTIONS) {
        if (!inter.hasTrafficLight) continue;
        const toIntX = inter.x - laneX;
        const toIntZ = inter.z - laneZ;
        const forwardDot = toIntX * vx + toIntZ * vz;
        const lateralDist = Math.abs(toIntX * rx + toIntZ * rz);
        if (forwardDot > 9 && forwardDot < 25 && lateralDist < inter.size * 0.65) {
          const light = getIntersectionLightState(inter, elapsedSec);
          const isNS = Math.abs(vz) > Math.abs(vx);
          const color = isNS ? light.ns : light.ew;
          if (color === 'red' || color === 'yellow') {
            targetSpeed = 0;
            break;
          }
        }
      }

      // 2. Player bus ahead check
      if (targetSpeed > 0) {
        const bx = bus.x - laneX;
        const bz = bus.z - laneZ;
        const fwd = bx * vx + bz * vz;
        const lat = Math.abs(bx * rx + bz * rz);
        if (fwd > 0 && fwd < 20 && lat < 3.6) {
          targetSpeed = fwd < 10.5 ? 0 : Math.min(targetSpeed, Math.max(0, bus.speedMs * 0.9));
        }
      }

      // 3. Other AI cars ahead check
      if (targetSpeed > 0) {
        for (let j = 0; j < activeCount; j++) {
          if (i === j) continue;
          const other = cars[j];
          const ox = other.x - laneX;
          const oz = other.z - laneZ;
          const fwd = ox * vx + oz * vz;
          const lat = Math.abs(ox * rx + oz * rz);
          if (fwd > 0 && fwd < 14 && lat < 2.2) {
            targetSpeed = fwd < 7.5 ? 0 : Math.min(targetSpeed, other.speedMs);
          }
        }
      }

      const accelRate = targetSpeed < car.speedMs ? 12 : 4.5;
      car.speedMs += (targetSpeed - car.speedMs) * Math.min(1, dt * accelRate);
      if (car.speedMs < 0.05 && targetSpeed === 0) car.speedMs = 0;

      // Advance smoothly around continuous closed loop!
      car.segT += ((car.speedMs * dt) / segLen) * car.dirSign;
      while (car.segT >= 1) {
        car.segIndex = (car.segIndex + 1) % nPts;
        car.segT -= 1;
      }
      while (car.segT < 0) {
        car.segIndex = (car.segIndex - 1 + nPts) % nPts;
        car.segT += 1;
      }

      const na = pts[car.segIndex];
      const nextIdx = (car.segIndex + 1) % nPts;
      const nb = pts[nextIdx];
      const ndx = nb.x - na.x;
      const ndz = nb.z - na.z;
      const nLen = Math.hypot(ndx, ndz) || 1;
      const nvx = (ndx / nLen) * car.dirSign;
      const nvz = (ndz / nLen) * car.dirSign;

      car.x = na.x + ndx * car.segT + -nvz * loop.laneOffset;
      car.z = na.z + ndz * car.segT + nvx * loop.laneOffset;

      const targetHeading = Math.atan2(nvx, nvz);
      const dHead = normalizeAngle(targetHeading - car.heading);
      car.heading = normalizeAngle(car.heading + dHead * Math.min(1, dt * 8.5));

      const dxBus = car.x - bus.x;
      const dzBus = car.z - bus.z;
      const busDistSq = dxBus * dxBus + dzBus * dzBus;
      const isNearVisible = busDistSq < 340 * 340;
      const isDetailNear = busDistSq < 135 * 135;

      car.mesh.visible = isNearVisible;

      if (isNearVisible) {
        const refY = loop.yPoints
          ? loop.yPoints[car.segIndex] +
            (loop.yPoints[nextIdx] - loop.yPoints[car.segIndex]) * car.segT
          : car.y;
        car.y = getSurfaceHeight(car.x, car.z, refY);
        car.mesh.position.set(car.x, car.y, car.z);

        const fH = getSurfaceHeight(car.x + nvx * 1.4, car.z + nvz * 1.4, car.y);
        const rH = getSurfaceHeight(car.x - nvx * 1.4, car.z - nvz * 1.4, car.y);
        const pitch = Math.atan2(rH - fH, 2.8);
        car.mesh.rotation.set(pitch, car.heading, 0, 'YXZ');

        if (isDetailNear) {
          // Spin all 4 wheels using exact GLB tire radius & turn front wheels into curves!
          car.wheelSpin += (car.speedMs / car.wheelRadius) * dt;
          for (const wm of car.wheelMeshes) {
            wm.rotation.x = car.wheelSpin;
          }
          const frontSteer = THREE.MathUtils.clamp(dHead * 1.8, -0.42, 0.42);
          for (const fp of car.frontWheelPivots) {
            fp.rotation.y = frontSteer;
          }

          // Dynamic chassis suspension pitch (brake nose dive / acceleration squat) & cornering roll
          const speedDelta = THREE.MathUtils.clamp((targetSpeed - car.speedMs) / 6, -1, 1);
          const targetDynPitch = speedDelta < -0.1 ? -speedDelta * 0.028 : -speedDelta * 0.015;
          const targetDynRoll = THREE.MathUtils.clamp(dHead * (car.speedMs * 0.14), -0.042, 0.042);
          car.dynPitch += (targetDynPitch - car.dynPitch) * Math.min(1, dt * 8);
          car.dynRoll += (targetDynRoll - car.dynRoll) * Math.min(1, dt * 8);
          car.chassisPivot.rotation.set(car.dynPitch, 0, car.dynRoll);
        }

        // Dynamic brake lamps, headlight beams, Emissor textures, interior glow & corner turn blinkers
        const isBraking = car.speedMs < 0.8 || targetSpeed < car.speedMs - 1;
        car.brakeMat.emissiveIntensity = isBraking
          ? 3.4
          : THREE.MathUtils.lerp(0.28, 1.4, nightFactor);
        car.headMat.emissiveIntensity = THREE.MathUtils.lerp(0.45, 3.2, nightFactor);
        car.beamPoolMat.opacity = nightFactor * 0.36;

        if (car.paintMat) {
          car.paintMat.emissiveIntensity = isBraking
            ? 1.6
            : THREE.MathUtils.lerp(0.38, 1.5, nightFactor);
        }
        const intGlow = THREE.MathUtils.lerp(0.03, 0.26, nightFactor);
        for (const im of car.interiorMats) {
          im.emissiveIntensity = intGlow;
        }

        const blinkOn = Math.floor(elapsedSec * 2.6 + i * 0.3) % 2 === 0;
        car.leftBlinkMat.emissiveIntensity = dHead > 0.02 && blinkOn ? 3.4 : 0;
        car.rightBlinkMat.emissiveIntensity = dHead < -0.02 && blinkOn ? 3.4 : 0;
      }

      obstacles[i].x = car.x;
      obstacles[i].z = car.z;
      obstacles[i].radius = car.radius;
    }
  };

  return {
    group,
    startStreaming,
    setDensity(density) {
      activeCount = density === 'low' ? 32 : density === 'medium' ? 54 : 78;
    },
    update: updatePositionsAndRender,
    getObstacles() {
      return obstacles.slice(0, activeCount);
    },
  };
}
