import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxCollider } from '../types/game';
import { getTerrainHeight, pointToSegmentDistSq, WATER_Y } from './elevation';
import { BUS_STOPS, INTERSECTIONS, ROAD_SEGMENTS } from './roadNetwork';
import { isInCentralDepotLot } from './centralDepotBuilder';
import { GAS_STATIONS } from './gasStationSystem';

const GRASS_TEX_URLS = [
  '/models/grass/grass_plate1.webp',
  '/models/grass/grass_plate2.webp',
  '/models/grass/grass_plate3.webp',
] as const;

export interface RealtimeGrassRefs {
  group: THREE.Group;
  update: (
    elapsedSec: number,
    nightFactor: number,
    wetness: number,
    focusX: number,
    focusZ: number
  ) => void;
}

/**
 * Builds an interlocking 3-vane curved grass clump matching the 3-segment bend
 * from FInal.fbx (y = 0 -> 0.33 -> 0.67 -> 1.0, arch z = 0 -> 0.0 -> 0.1 -> 0.3).
 */
function buildCurvedGrassClumpGeometry(width = 1.45, height = 0.54): THREE.BufferGeometry {
  const buildVane = (angleY: number, tiltX: number): THREE.BufferGeometry => {
    const hw = width * 0.5;
    // 3 stacked horizontal quad strips curving upward and gently outward
    const ySteps = [0, 0.33, 0.67, 1.0];
    const bendZ = [0, 0.02, 0.09, 0.24];
    const pos: number[] = [];
    const nrm: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];

    for (let row = 0; row <= 3; row++) {
      const v = ySteps[row];
      const py = v * height;
      const pz = bendZ[row] * height;
      // Normal pitches slightly upward toward sunlight for lush ambient fill
      const ny = 0.55 + v * 0.25;
      const nz = Math.sqrt(Math.max(0.05, 1 - ny * ny));
      pos.push(-hw, py, pz, hw, py, pz);
      nrm.push(0, ny, nz, 0, ny, nz);
      uvs.push(0, v, 1, v);
      if (row < 3) {
        const b = row * 2;
        idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx);
    g.rotateX(tiltX);
    g.rotateY(angleY);
    return g;
  };

  // Three intersecting curved blades at 0/60/120 deg look dense & voluminous from every camera angle
  const v0 = buildVane(0, 0.04);
  const v1 = buildVane(Math.PI / 3, -0.03);
  const v2 = buildVane((Math.PI * 2) / 3, 0.03);
  return mergeGeometries([v0, v1, v2], false)!;
}

function seededHash(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function isInsideGasStationPad(x: number, z: number): boolean {
  for (let i = 0; i < GAS_STATIONS.length; i++) {
    const st = GAS_STATIONS[i];
    const dx = x - st.x;
    const dz = z - st.z;
    if (dx * dx + dz * dz > 58 * 58) continue;
    const cos = Math.cos(st.yaw);
    const sin = Math.sin(st.yaw);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (lx > -41.0 && lx < 30.5 && Math.abs(lz) < 30.5) return true;
  }
  return false;
}

function isGrassValidPoint(x: number, z: number, colliders: BoxCollider[]): number | null {
  if (Math.abs(x) > 1020 || Math.abs(z) > 1060) return null;
  // Keep Harbor coastal beach sand clear south of marina promenade
  if (z > 970) return null;

  const y = getTerrainHeight(x, z);
  // Strictly on grassy biomes: above water/sand (+0.52m) and below rocky alpine peaks (+14.2m)
  if (y < WATER_Y + 0.52 || y > 14.2) return null;

  // Exclude Central Metro Bus Depot island/apron & Sunrise Bus Depot pad
  if (isInCentralDepotLot(x, z, 1.5)) return null;
  if (Math.hypot(x - 610, z + 210) < 21) return null;

  // Exclude road surfaces & sidewalks
  for (let i = 0; i < ROAD_SEGMENTS.length; i++) {
    const road = ROAD_SEGMENTS[i];
    if (road.isExternalCity) continue;
    const clear = road.width * 0.5 + (road.hasSidewalks ? 3.55 : 1.45);
    const clearSq = clear * clear;
    for (let j = 0; j < road.points.length - 1; j++) {
      const res = pointToSegmentDistSq({ x, z }, road.points[j], road.points[j + 1]);
      if (res.distSq < clearSq) return null;
    }
  }

  for (let i = 0; i < INTERSECTIONS.length; i++) {
    const inter = INTERSECTIONS[i];
    const r = inter.size * 0.62 + 1.5;
    if ((x - inter.x) * (x - inter.x) + (z - inter.z) * (z - inter.z) < r * r) return null;
  }

  for (let i = 0; i < BUS_STOPS.length; i++) {
    const stop = BUS_STOPS[i];
    if ((x - stop.x) * (x - stop.x) + (z - stop.z) * (z - stop.z) < 11.5 * 11.5) return null;
  }

  if (isInsideGasStationPad(x, z)) return null;

  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (x >= c.minX - 0.9 && x <= c.maxX + 0.9 && z >= c.minZ - 0.9 && z <= c.maxZ + 0.9) {
      return null;
    }
  }

  return y;
}

interface GrassClumpSample {
  x: number;
  y: number;
  z: number;
  scaleXZ: number;
  scaleY: number;
  rotY: number;
  variant: 0 | 1 | 2;
  color: THREE.Color;
}

interface GrassCell {
  cx: number;
  cz: number;
  meshes: THREE.InstancedMesh[];
}

/**
 * Spatial-chunked, GPU wind-animated 3D grass field using FInal.fbx curved blade
 * geometry and optimized Plate1/Plate2/Plate3 WebP cutout foliage sheets.
 */
export function buildRealtimeGrassSystem(colliders: BoxCollider[]): RealtimeGrassRefs {
  const group = new THREE.Group();
  group.name = 'realtime_grass_field';

  const clumpGeo = buildCurvedGrassClumpGeometry(1.62, 0.44);
  const uniforms = {
    uTime: { value: 0 },
    uWindAmp: { value: 1.0 },
    uFocus: { value: new THREE.Vector3(0, 0, 0) },
  };

  const makePlateMaterial = (urlIdx: number) => {
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.72,
      metalness: 0.02,
      alphaTest: 0.34,
      side: THREE.DoubleSide,
      envMapIntensity: 0.42,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrassTime = uniforms.uTime;
      shader.uniforms.uGrassWind = uniforms.uWindAmp;
      shader.uniforms.uGrassFocus = uniforms.uFocus;
      shader.vertexShader =
        'uniform float uGrassTime;\nuniform float uGrassWind;\nuniform vec3 uGrassFocus;\nvarying float vBladeTip;\n' +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
             vBladeTip = clamp(uv.y, 0.0, 1.0);
             vec3 wOrigin = vec3(0.0);
             #ifdef USE_INSTANCING
               wOrigin = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
             #else
               wOrigin = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
             #endif
             float camDist = length(wOrigin.xz - uGrassFocus.xz);
             float distFade = 1.0 - smoothstep(115.0, 168.0, camDist);
             transformed *= distFade;
             float phase = uGrassTime * 2.25 + wOrigin.x * 0.28 + wOrigin.z * 0.23;
             float gust = sin(phase) * 0.075 + sin(phase * 1.85 + wOrigin.x * 0.55) * 0.036;
             float sway = gust * (vBladeTip * vBladeTip) * uGrassWind;
             transformed.x += sway;
             transformed.z += sway * 0.52;`
        );
      shader.fragmentShader =
        'varying float vBladeTip;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
             // Harmonize blade albedo with sunlit TopSeamless turf at base and vibrant fresh tips
             vec3 baseMul = vec3(1.18, 1.32, 1.02);
             vec3 tipMul = vec3(1.62, 1.82, 1.36);
             diffuseColor.rgb *= mix(baseMul, tipMul, smoothstep(0.0, 0.88, vBladeTip));`
          )
          .replace(
            '#include <normal_fragment_begin>',
            `#include <normal_fragment_begin>
             // Uniform upward sky-lit foliage normal prevents dark inverted backfaces on DoubleSide blades
             normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
             nonPerturbedNormal = normal;`
          );
    };
    mat.customProgramCacheKey = () => `realtime_grass_v2_${urlIdx}`;
    return mat;
  };

  const plateMats = [makePlateMaterial(0), makePlateMaterial(1), makePlateMaterial(2)];

  // Collect candidate clumps strictly on grassy parklands, roadside verges & lawns
  const seenKeys = new Set<string>();
  const samples: GrassClumpSample[] = [];
  const palette = [
    new THREE.Color('#dff2c8'),
    new THREE.Color('#d2ebbc'),
    new THREE.Color('#e6efc2'),
    new THREE.Color('#c7e4b2'),
  ];

  const pushCandidate = (x: number, z: number, heightBoost = 1.0, widthBoost = 1.0) => {
    const k = `${Math.round(x * 0.9)}_${Math.round(z * 0.9)}`;
    if (seenKeys.has(k)) return;
    seenKeys.add(k);

    const y = isGrassValidPoint(x, z, colliders);
    if (y === null) return;

    const h1 = seededHash(x * 0.73, z * 0.91);
    const h2 = seededHash(z * 1.13 + 7, x * 0.67 - 3);
    const baseCol = palette[Math.floor(h1 * palette.length) % palette.length].clone();
    if (y > 4) {
      baseCol.lerp(new THREE.Color('#b8cc9e'), Math.min(0.65, (y - 4) / 10));
    }

    samples.push({
      x,
      y: y - 0.145,
      z,
      scaleXZ: (0.95 + h2 * 0.65) * widthBoost,
      scaleY: (0.76 + h1 * 0.54) * heightBoost,
      rotY: h1 * Math.PI * 2,
      variant: Math.floor(h2 * 3) % 3 as 0 | 1 | 2,
      color: baseCol,
    });
  };

  // Helper to spawn an organic cluster (main tuft + overlapping companion tuft)
  const pushOrganicCluster = (cx: number, cz: number, heightBoost = 1.0, companions = 1, spread = 1.35) => {
    pushCandidate(cx, cz, heightBoost, 1.08);
    for (let c = 1; c <= companions; c++) {
      const a = seededHash(cx + c * 17, cz - c * 13) * Math.PI * 2;
      const r = 0.65 + seededHash(cz + c * 23, cx + c * 5) * spread;
      pushCandidate(cx + Math.cos(a) * r, cz + Math.sin(a) * r, heightBoost * 0.9, 0.96);
    }
  };

  // 1. Dense, manicured 3D roadside grass along every Grand Metro avenue & parkway
  for (let rIdx = 0; rIdx < ROAD_SEGMENTS.length; rIdx++) {
    const road = ROAD_SEGMENTS[rIdx];
    if (road.isExternalCity || road.isBridge) continue;
    const minOff = road.width * 0.5 + (road.hasSidewalks ? 3.85 : 1.75);

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist < 1) continue;
      const nx = -(b.z - a.z) / dist;
      const nz = (b.x - a.x) / dist;
      const step = 3.8;
      const steps = Math.max(1, Math.floor(dist / step));

      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const bx = a.x + (b.x - a.x) * t;
        const bz = a.z + (b.z - a.z) * t;
        for (const side of [-1, 1]) {
          for (let band = 0; band < 2; band++) {
            const j = seededHash(bx + band * 11, bz + side * 19);
            const off = minOff + band * 2.9 + j * 2.1;
            const alongJitter = (seededHash(bz + band * 5, bx - side * 7) - 0.5) * 2.4;
            const px = bx + nx * off * side + ((b.x - a.x) / dist) * alongJitter;
            const pz = bz + nz * off * side + ((b.z - a.z) / dist) * alongJitter;
            pushCandidate(px, pz, band === 0 ? 0.9 : 1.04, 1.06);
          }
        }
      }
    }
  }

  // 2. Emerald Central Park & Lakefront Meadows + Urban Block Green Lawns
  const addLawnGrid = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    step: number,
    heightBoost = 1.05,
    companions = 1
  ) => {
    for (let x = minX; x <= maxX; x += step) {
      for (let z = minZ; z <= maxZ; z += step) {
        if (seededHash(x * 0.37, z * 0.41) < 0.2) continue; // Natural irregular clearings
        const jx = (seededHash(x * 1.1, z * 0.7) - 0.5) * step * 0.82;
        const jz = (seededHash(z * 1.3, x * 0.5) - 0.5) * step * 0.82;
        pushOrganicCluster(x + jx, z + jz, heightBoost, companions, 1.45);
      }
    }
  };

  // Emerald Lake ring & parklands (replaces old ConeGeometry stylized grass)
  addLawnGrid(-340, 140, -760, -370, 5.8, 1.12, 2);
  // Central Financial & Midtown lawns / terminal park
  addLawnGrid(-370, 385, -310, 325, 10.5, 0.95, 1);
  // Old Town Heritage greens
  addLawnGrid(-740, -425, -310, 325, 10.5, 0.96, 1);
  // Sunrise Suburbs front & side yards
  addLawnGrid(445, 760, -310, 325, 10.2, 0.95, 1);
  // Harbor Parkway waterfront lawns
  addLawnGrid(-360, 380, 375, 488, 8.2, 1.0, 1);
  addLawnGrid(-450, 440, 775, 955, 9.8, 1.0, 1);
  // Highland green foothills
  addLawnGrid(185, 760, -890, -370, 9.2, 1.08, 1);

  // Partition clumps into spatial 105m x 105m cells (only cells within 210m render)
  const CELL_SIZE = 105;
  const cellMap = new Map<string, [GrassClumpSample[], GrassClumpSample[], GrassClumpSample[]]>();
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    const gx = Math.floor(s.x / CELL_SIZE);
    const gz = Math.floor(s.z / CELL_SIZE);
    const key = `${gx}_${gz}`;
    let buckets = cellMap.get(key);
    if (!buckets) {
      buckets = [[], [], []];
      cellMap.set(key, buckets);
    }
    buckets[s.variant].push(s);
  }

  const dummy = new THREE.Object3D();
  const cells: GrassCell[] = [];
  for (const [key, buckets] of cellMap.entries()) {
    const [gx, gz] = key.split('_').map(Number);
    const cx = (gx + 0.5) * CELL_SIZE;
    const cz = (gz + 0.5) * CELL_SIZE;
    const cellMeshes: THREE.InstancedMesh[] = [];

    for (let v = 0; v < 3; v++) {
      const list = buckets[v];
      if (list.length === 0) continue;
      const im = new THREE.InstancedMesh(clumpGeo, plateMats[v], list.length);
      im.castShadow = false;
      im.receiveShadow = true;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        dummy.position.set(s.x, s.y, s.z);
        dummy.rotation.set(0, s.rotY, 0);
        dummy.scale.set(s.scaleXZ, s.scaleY, s.scaleXZ);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        im.setColorAt(i, s.color);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.visible = false;
      group.add(im);
      cellMeshes.push(im);
    }
    if (cellMeshes.length > 0) {
      cells.push({ cx, cz, meshes: cellMeshes });
    }
  }

  // Stream Plate1/Plate2/Plate3 WebP textures cleanly without blocking startup
  let texLoaded = false;
  const loadGrassPlates = () => {
    if (
      texLoaded ||
      typeof window === 'undefined' ||
      typeof window.location?.protocol !== 'string' ||
      !window.location.protocol.startsWith('http')
    ) {
      return;
    }
    texLoaded = true;
    const tl = new THREE.TextureLoader();
    GRASS_TEX_URLS.forEach((url, idx) => {
      tl.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.anisotropy = 4;
        tex.needsUpdate = true;
        plateMats[idx].map = tex;
        plateMats[idx].needsUpdate = true;
      });
    });
  };
  loadGrassPlates();

  const ACTIVE_CELL_DIST_SQ = 195 * 195;

  return {
    group,
    update(elapsedSec, nightFactor, wetness, focusX, focusZ) {
      uniforms.uTime.value = elapsedSec;
      uniforms.uWindAmp.value = 1.0 + wetness * 0.75;
      uniforms.uFocus.value.set(focusX, 0, focusZ);

      const rough = THREE.MathUtils.lerp(0.74, 0.42, wetness);
      const envInt = THREE.MathUtils.lerp(0.42, 0.56, 1 - nightFactor * 0.6);
      for (let i = 0; i < 3; i++) {
        plateMats[i].roughness = rough;
        plateMats[i].envMapIntensity = envInt;
      }

      for (let i = 0; i < cells.length; i++) {
        const c = cells[i];
        const dx = c.cx - focusX;
        const dz = c.cz - focusZ;
        const show = dx * dx + dz * dz < ACTIVE_CELL_DIST_SQ;
        for (let m = 0; m < c.meshes.length; m++) {
          if (c.meshes[m].visible !== show) c.meshes[m].visible = show;
        }
      }
    },
  };
}
