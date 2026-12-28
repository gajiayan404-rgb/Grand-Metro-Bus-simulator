import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxCollider, Vec2 } from '../types/game';
import type { TextureLibrary } from '../graphics/textures';
import {
  createBillboardTexture,
  createLaneArrowTexture,
} from '../graphics/textures';
import {
  buildGBusStopSystem,
  computeGBusStopPlacement,
} from './gbusStopBuilder';
import {
  createHighwayStreetLightSystem,
  createVolumetricShaftMaterial,
} from './streetLightSystem';
import {
  getAlpsBridgeHeight,
  getBarcelonaBridgeHeight,
  getRioBridgeHeight,
  getSurfaceHeight,
  getTerrainHeight,
  getTokyoBridgeHeight,
  HIGHLAND_ROAD_NODES,
  METRO_HALF_SIZE,
  pointToSegmentDistSq,
  WATER_Y,
} from './elevation';
import { getMultiCityColliders } from './multiCityNav';
import { ALPS_GATE, BARCELONA_GATE, RIO_GATE, TOKYO_GATE } from './multiCityPaths';
import {
  BUS_STOPS,
  DEPOT_REPAIR_ZONE,
  getIntersectionLightState,
  INTERSECTIONS,
  ROAD_SEGMENTS,
} from './roadNetwork';
import { buildStreetProps } from './streetPropsBuilder';
import { buildCollectionPacks } from './collectionPackBuilder';
import { createGasStationSystem, type GasStationSystemRefs } from './gasStationSystem';
import { buildRealtimeGrassSystem } from './realtimeGrassSystem';
import { createAnimatedWaterMaterial } from '../graphics/waterShader';
import { createProceduralBuildingBuilder } from './proceduralBuildings';
import {
  buildBatchedTrafficSignals,
  createIntersectionLensSet,
  createSignalSharedAssets,
  type MastPlacement,
} from './trafficSignalBuilder';

export interface CityWorldRefs {
  group: THREE.Group;
  colliders: BoxCollider[];
  stopBeaconRings: THREE.Mesh[];
  gasStations: GasStationSystemRefs;
  isCityReadyAt: (x: number, z?: number) => boolean;
  startStreaming: () => void;
  prioritizeCity: (city: 'tokyo' | 'rio' | 'barcelona' | 'alps' | 'skyline' | 'pacific') => void;
  mergeMultiCityColliders: () => void;
  syncStopElevations: () => void;
  update: (
    dt: number,
    elapsedSec: number,
    nightFactor: number,
    wetness?: number,
    focusX?: number,
    focusZ?: number
  ) => void;
}

function seeded(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function isNearAnyRoad(x: number, z: number, margin: number): boolean {
  const p: Vec2 = { x, z };
  for (const road of ROAD_SEGMENTS) {
    const halfW = road.width * 0.5 + margin;
    const halfWSq = halfW * halfW;
    for (let i = 0; i < road.points.length - 1; i++) {
      const res = pointToSegmentDistSq(p, road.points[i], road.points[i + 1]);
      if (res.distSq < halfWSq) return true;
    }
  }
  return false;
}

function isNearAnyStop(x: number, z: number, margin: number): boolean {
  for (const s of BUS_STOPS) {
    if (Math.hypot(x - s.x, z - s.z) < margin) return true;
  }
  return false;
}

interface TrafficLightVisual {
  intersectionIndex: number;
  nsRed: THREE.MeshStandardMaterial;
  nsYellow: THREE.MeshStandardMaterial;
  nsGreen: THREE.MeshStandardMaterial;
  ewRed: THREE.MeshStandardMaterial;
  ewYellow: THREE.MeshStandardMaterial;
  ewGreen: THREE.MeshStandardMaterial;
}

export function buildCityWorld(
  textures: TextureLibrary,
  onCityStreamed?: (city: 'tokyo' | 'rio' | 'barcelona' | 'alps' | 'skyline' | 'pacific') => void,
  opts?: { deferStream?: boolean }
): CityWorldRefs {
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const rand = seeded(13379);

  // =========================================================================
  // 1. HIGH-RES TERRAIN MESH WITH BIOME VERTEX COLORS
  // =========================================================================
  const segs = 192;
  const terrainGeo = new THREE.PlaneGeometry(
    METRO_HALF_SIZE * 2,
    METRO_HALF_SIZE * 2,
    segs,
    segs
  );
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const col = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = getTerrainHeight(vx, vz);
    posAttr.setY(i, vy - 0.14);

    // Sunlit biome vertex tinting multiplied cleanly against grassMap albedo (no double-dark crush!)
    if (vy < WATER_Y + 0.5) {
      // Warm sunlit coastal sand / lakebed
      col.set('#d9cfad');
    } else if (vy > 12) {
      // Highland alpine granite & moss
      const t = Math.min(1, (vy - 12) / 24);
      col.set('#b8cca4').lerp(new THREE.Color('#c2c6cc'), t * 0.72);
    } else if (vy > 2) {
      col.set('#bcd2aa').lerp(new THREE.Color('#ccd4ba'), 0.38);
    } else if (Math.abs(vx) < 420 && vz > -380 && vz < 420) {
      // Urban core manicured green turf parks & medians
      col.set('#c4d6b8');
    } else if (vz > 740) {
      // Coastal beach sand & palm turf
      col.set('#c8d9b4').lerp(new THREE.Color('#dfd5b6'), Math.max(0, (vz - 950) / 140) * 0.5);
    } else {
      col.set('#bed4ae');
    }
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = textures.terrainMat;
  // Macroscopic world-space anti-tiling grass shading variation across grassy terrain biomes
  if (!terrainMat.userData.grassMacroHook) {
    terrainMat.userData.grassMacroHook = true;
    terrainMat.onBeforeCompile = (shader) => {
      shader.vertexShader =
        'varying vec3 vTerrainWPos;\n' +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
           vTerrainWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader =
        'varying vec3 vTerrainWPos;\n' +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float waveA = sin(vTerrainWPos.x * 0.043) * cos(vTerrainWPos.z * 0.039);
           float waveB = sin((vTerrainWPos.x + vTerrainWPos.z) * 0.017) * cos((vTerrainWPos.x - vTerrainWPos.z) * 0.021);
           float macroTone = 0.94 + waveA * 0.07 + waveB * 0.06;
           diffuseColor.rgb *= vec3(macroTone * 0.98, macroTone * 1.03, macroTone * 0.94);`
        );
    };
    terrainMat.customProgramCacheKey = () => 'terrain_realtime_grass_v1';
  }
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // =========================================================================
  // 2. ANIMATED GLSL HARBOR OCEAN, STRAITS & EMERALD LAKE
  // =========================================================================
  const waterSys = createAnimatedWaterMaterial(textures);
  const waterMat = waterSys.material;
  const addOceanTile = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const geo = new THREE.PlaneGeometry(w, d, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const su = w / 85;
    const sv = d / 85;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
    const mesh = new THREE.Mesh(geo, waterMat);
    mesh.position.set((minX + maxX) * 0.5, WATER_Y, (minZ + maxZ) * 0.5);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  // Center Metro + Channels (carved clear of Tokyo [-5205..-2065], Rio [1665..4365], Barcelona [-1380..1840, z>2245] & Alps [-860..1820, z<-2380])
  addOceanTile(-2065, 1840, -1890, 2245);
  addOceanTile(-2065, -865, -5600, -1890);
  addOceanTile(-865, 1840, -5600, -3825);
  addOceanTile(1840, 4365, -3600, -765);
  addOceanTile(-2065, -1380, 2245, 5600);
  addOceanTile(1840, 4365, 2245, 5600);
  addOceanTile(-2065, 4365, 4705, 5600);
  // Outer oceans framing Tokyo, Rio & Barcelona landmasses without flooding bayside tunnels
  addOceanTile(-7200, -5205, -5600, 5600);
  addOceanTile(-5205, -2065, -5600, -1425);
  addOceanTile(-5205, -2065, 1505, 5600);
  addOceanTile(4365, 7200, -5600, 5600);
  addOceanTile(1665, 4365, -5600, -3600);
  addOceanTile(1665, 4365, 1385, 2245);

  // Harbor Concrete Seawalls along channel edges & West/East/South strait bulkheads
  const seawallMat = new THREE.MeshStandardMaterial({
    color: '#6b7280',
    roughness: 0.85,
  });
  const addSeawall = (x: number, z: number, w: number, d: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 3.0, d), seawallMat);
    m.position.set(x, -1.45, z);
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
  };
  addSeawall(0, 502, 1612, 4.5);
  addSeawall(10, 756, 1140, 4.5);
  // Split South peninsula seawall around x in [-12..12] cleanly for Barcelona Mediterranean Skyway portal
  addSeawall(-286, 1028, 548, 4.5);
  addSeawall(295, 1028, 566, 4.5);
  addSeawall(-558, 892, 4.5, 274);
  addSeawall(578, 892, 4.5, 274);
  // West & East strait perimeter seawalls (open cleanly at z in [-12..12] for bridge portals)
  addSeawall(-796, -195, 4.5, 365);
  addSeawall(-796, 255, 4.5, 488);
  addSeawall(816, -195, 4.5, 365);
  addSeawall(816, 255, 4.5, 488);

  // =========================================================================
  // 3. PAVED ROADS, SIDEWALKS, INTERSECTIONS & STOP BAYS
  // =========================================================================
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkMap,
    roughnessMap: textures.asphaltRoughness,
    bumpMap: textures.sidewalkBump,
    bumpScale: 0.032,
    roughness: 0.84,
    metalness: 0.05,
    envMapIntensity: 0.58,
  });

  // Helper to build a continuous road ribbon following exact surface elevation
  const buildRoadRibbon = (
    points: Vec2[],
    width: number,
    isBridge: boolean,
    hasSidewalks: boolean,
    isMountain: boolean
  ) => {
    const stepLen = 7.5;
    const sampled: Vec2[] = [];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      const segDist = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(segDist / stepLen));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        sampled.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
      }
    }
    sampled.push(points[points.length - 1]);

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const swPositions: number[] = [];
    const swUvs: number[] = [];
    const swIndices: number[] = [];

    let accDist = 0;
    const halfW = width * 0.5;
    const swWidth = 3.2;

    for (let i = 0; i < sampled.length; i++) {
      const p = sampled[i];
      const prev = sampled[Math.max(0, i - 1)];
      const next = sampled[Math.min(sampled.length - 1, i + 1)];
      if (i > 0) accDist += Math.hypot(p.x - prev.x, p.z - prev.z);

      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const tLen = Math.hypot(tx, tz) || 1;
      const nx = -tz / tLen;
      const nz = tx / tLen;

      const y = getSurfaceHeight(p.x, p.z) + 0.02;

      positions.push(p.x - nx * halfW, y, p.z - nz * halfW);
      positions.push(p.x + nx * halfW, y, p.z + nz * halfW);
      uvs.push(0, accDist / 16, 1, accDist / 16);

      if (i < sampled.length - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      }
    }

    if (hasSidewalks) {
      for (const side of [-1, 1]) {
        const sideOffset = swPositions.length / 3;
        let swDist = 0;
        for (let i = 0; i < sampled.length; i++) {
          const p = sampled[i];
          const prev = sampled[Math.max(0, i - 1)];
          const next = sampled[Math.min(sampled.length - 1, i + 1)];
          if (i > 0) swDist += Math.hypot(p.x - prev.x, p.z - prev.z);

          const tx = next.x - prev.x;
          const tz = next.z - prev.z;
          const tLen = Math.hypot(tx, tz) || 1;
          const nx = -tz / tLen;
          const nz = tx / tLen;
          const sy = getSurfaceHeight(p.x, p.z) + 0.14;

          const inner = halfW * side;
          const outer = (halfW + swWidth) * side;
          const aOff = side > 0 ? inner : outer;
          const bOff = side > 0 ? outer : inner;
          swPositions.push(p.x + nx * aOff, sy, p.z + nz * aOff);
          swPositions.push(p.x + nx * bOff, sy, p.z + nz * bOff);
          swUvs.push(0, swDist / 8, 1, swDist / 8);

          if (i < sampled.length - 1) {
            const midX = (p.x + next.x) * 0.5 + nx * (inner + outer) * 0.5;
            const midZ = (p.z + next.z) * 0.5 + nz * (inner + outer) * 0.5;
            const insideInt = INTERSECTIONS.some(
              (int) =>
                Math.abs(midX - int.x) < int.size * 0.56 &&
                Math.abs(midZ - int.z) < int.size * 0.56
            );
            if (!insideInt) {
              const vBase = sideOffset + i * 2;
              swIndices.push(vBase, vBase + 1, vBase + 2, vBase + 1, vBase + 3, vBase + 2);
            }
          }
        }
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    roadGeo.setIndex(indices);
    roadGeo.computeVertexNormals();
    const roadMesh = new THREE.Mesh(roadGeo, textures.roadMat);
    roadMesh.receiveShadow = true;
    if (isBridge) roadMesh.castShadow = true;
    group.add(roadMesh);

    if (hasSidewalks && swIndices.length > 0) {
      const swGeo = new THREE.BufferGeometry();
      swGeo.setAttribute('position', new THREE.Float32BufferAttribute(swPositions, 3));
      swGeo.setAttribute('uv', new THREE.Float32BufferAttribute(swUvs, 2));
      swGeo.setIndex(swIndices);
      swGeo.computeVertexNormals();
      const swMesh = new THREE.Mesh(swGeo, sidewalkMat);
      swMesh.receiveShadow = true;
      group.add(swMesh);
    }

    // Bridge concrete deck underside & guardrails or Mountain guardrails (merged into 1-2 static meshes!)
    if (isBridge || isMountain) {
      const railMat = new THREE.MeshStandardMaterial({
        color: isBridge ? '#cbd5e1' : '#94a3b8',
        metalness: 0.65,
        roughness: 0.38,
      });
      const deckMat = new THREE.MeshStandardMaterial({
        color: '#475569',
        roughness: 0.85,
      });

      const slabGeos: THREE.BufferGeometry[] = [];
      const railGeos: THREE.BufferGeometry[] = [];
      const tmpRot = new THREE.Euler(0, 0, 0, 'YXZ');
      const tmpMat4 = new THREE.Matrix4();
      const tmpPos = new THREE.Vector3();
      const tmpQuat = new THREE.Quaternion();
      const tmpScale = new THREE.Vector3(1, 1, 1);

      for (let i = 0; i < sampled.length - 1; i++) {
        const a = sampled[i];
        const b = sampled[i + 1];
        const mx = (a.x + b.x) * 0.5;
        const mz = (a.z + b.z) * 0.5;
        const ay = getSurfaceHeight(a.x, a.z);
        const by = getSurfaceHeight(b.x, b.z);
        const my = (ay + by) * 0.5;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        const yaw = Math.atan2(dx, dz);
        const pitch = Math.atan2(by - ay, len);
        tmpRot.set(-pitch, yaw, 0, 'YXZ');
        tmpQuat.setFromEuler(tmpRot);

        if (isBridge && i % 2 === 0) {
          const g = new THREE.BoxGeometry(width + 1.8, 1.15, len * 2.05);
          tmpPos.set(mx, my - 0.6, mz);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          g.applyMatrix4(tmpMat4);
          slabGeos.push(g);
        }

        const nx = -dz / len;
        const nz = dx / len;
        for (const side of [-1, 1]) {
          const rx = mx + nx * (halfW + 0.35) * side;
          const rz = mz + nz * (halfW + 0.35) * side;
          if (isMountain && my < 2.2) continue;
          const g = new THREE.BoxGeometry(0.28, 0.88, len + 0.3);
          tmpPos.set(rx, my + 0.44, rz);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          g.applyMatrix4(tmpMat4);
          railGeos.push(g);
        }
      }

      if (slabGeos.length > 0) {
        const mergedSlabs = mergeGeometries(slabGeos, false);
        for (const g of slabGeos) g.dispose();
        const slabMesh = new THREE.Mesh(mergedSlabs, deckMat);
        slabMesh.castShadow = true;
        slabMesh.receiveShadow = true;
        group.add(slabMesh);
      }
      if (railGeos.length > 0) {
        const mergedRails = mergeGeometries(railGeos, false);
        for (const g of railGeos) g.dispose();
        const railMesh = new THREE.Mesh(mergedRails, railMat);
        railMesh.castShadow = false;
        railMesh.receiveShadow = true;
        group.add(railMesh);
      }
    }
  };

  for (const road of ROAD_SEGMENTS) {
    if (road.isExternalCity) continue;
    buildRoadRibbon(
      road.points,
      road.width,
      Boolean(road.isBridge),
      road.hasSidewalks,
      Boolean(road.isMountain)
    );
  }

  // Intersection Clean Asphalt Boxes + Pedestrian Crosswalks + Corner Sidewalk Islands + Tactile Strips
  const crosswalkMat = new THREE.MeshStandardMaterial({
    map: textures.crosswalkMap,
    transparent: true,
    roughness: 0.82,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const tactileYellowMat = new THREE.MeshStandardMaterial({
    color: '#eab308',
    roughness: 0.72,
  });
  const stopLineMat = new THREE.MeshBasicMaterial({
    color: '#f1f5f9',
    transparent: true,
    opacity: 0.9,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const laneArrowMat = new THREE.MeshBasicMaterial({
    map: createLaneArrowTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });

  const cornerBlockMats: THREE.Matrix4[] = [];
  const crosswalkMats: THREE.Matrix4[] = [];
  const stopBarMats: THREE.Matrix4[] = [];
  const arrowMats: THREE.Matrix4[] = [];
  const tactileMats: THREE.Matrix4[] = [];
  const padMats: THREE.Matrix4[] = [];
  const iDummy = new THREE.Object3D();

  for (const inter of INTERSECTIONS) {
    const iy = getSurfaceHeight(inter.x, inter.z) + 0.036;
    iDummy.position.set(inter.x, iy, inter.z);
    iDummy.rotation.set(-Math.PI / 2, 0, 0);
    iDummy.scale.set(inter.size, inter.size, 1);
    iDummy.updateMatrix();
    padMats.push(iDummy.matrix.clone());

    const baseSurf = getSurfaceHeight(inter.x, inter.z);
    const cOff = inter.size * 0.5 + 1.55;
    for (const cx of [-cOff, cOff]) {
      for (const cz of [-cOff, cOff]) {
        iDummy.position.set(inter.x + cx, baseSurf + 0.04, inter.z + cz);
        iDummy.rotation.set(0, 0, 0);
        iDummy.scale.set(1, 1, 1);
        iDummy.updateMatrix();
        cornerBlockMats.push(iDummy.matrix.clone());
      }
    }

    if (inter.hasTrafficLight) {
      const offset = inter.size * 0.5 + 1.8;
      for (const [ox, oz, rot, sx, sz] of [
        [0, -offset, 0, 0, -offset - 2.3],
        [0, offset, 0, 0, offset + 2.3],
        [-offset, 0, Math.PI / 2, -offset - 2.3, 0],
        [offset, 0, Math.PI / 2, offset + 2.3, 0],
      ] as const) {
        iDummy.position.set(inter.x + ox, iy + 0.014, inter.z + oz);
        iDummy.rotation.set(-Math.PI / 2, 0, rot, 'XYZ');
        iDummy.scale.set(1, 1, 1);
        iDummy.updateMatrix();
        crosswalkMats.push(iDummy.matrix.clone());

        iDummy.position.set(
          inter.x + sx + (rot === 0 ? (oz < 0 ? -3.2 : 3.2) : 0),
          iy + 0.018,
          inter.z + sz + (rot !== 0 ? (ox < 0 ? 3.2 : -3.2) : 0)
        );
        iDummy.rotation.set(-Math.PI / 2, 0, rot, 'XYZ');
        iDummy.updateMatrix();
        stopBarMats.push(iDummy.matrix.clone());

        const arrowRz = rot === 0 ? (oz < 0 ? Math.PI : 0) : (ox < 0 ? -Math.PI / 2 : Math.PI / 2);
        const ax = rot === 0 ? inter.x + (oz < 0 ? -3.2 : 3.2) : inter.x + sx + (ox < 0 ? -5.0 : 5.0);
        const az = rot === 0 ? inter.z + sz + (oz < 0 ? -5.0 : 5.0) : inter.z + (ox < 0 ? 3.2 : -3.2);
        iDummy.position.set(ax, iy + 0.019, az);
        iDummy.rotation.set(-Math.PI / 2, 0, arrowRz, 'XYZ');
        iDummy.updateMatrix();
        arrowMats.push(iDummy.matrix.clone());

        const tacSide = Math.max(8.35, inter.size * 0.5 + 0.2);
        for (const sign of [-1, 1]) {
          if (rot === 0) {
            iDummy.position.set(inter.x + sign * tacSide, baseSurf + 0.15, inter.z + oz);
            iDummy.rotation.set(0, 0, 0);
          } else {
            iDummy.position.set(inter.x + ox, baseSurf + 0.15, inter.z + sign * tacSide);
            iDummy.rotation.set(0, Math.PI / 2, 0);
          }
          iDummy.updateMatrix();
          tactileMats.push(iDummy.matrix.clone());
        }
      }
    }
  }

  const addIntInstanced = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[],
    receiveShadow = false
  ) => {
    if (matrices.length === 0) return;
    const im = new THREE.InstancedMesh(geo, mat, matrices.length);
    im.receiveShadow = receiveShadow;
    for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
    im.instanceMatrix.needsUpdate = true;
    group.add(im);
  };
  addIntInstanced(new THREE.PlaneGeometry(1, 1), textures.intersectionMat, padMats, true);
  addIntInstanced(new THREE.BoxGeometry(3.2, 0.2, 3.2), sidewalkMat, cornerBlockMats, true);
  addIntInstanced(new THREE.PlaneGeometry(11.5, 3.2), crosswalkMat, crosswalkMats);
  addIntInstanced(new THREE.PlaneGeometry(5.6, 0.42), stopLineMat, stopBarMats);
  addIntInstanced(new THREE.PlaneGeometry(1.8, 3.8), laneArrowMat, arrowMats);
  addIntInstanced(new THREE.BoxGeometry(0.55, 0.03, 2.8), tactileYellowMat, tactileMats);

  // =========================================================================
  // 4. GRAND HARBOR CABLE-STAYED SUSPENSION BRIDGE & EAST CAUSEWAY PIERS
  // =========================================================================
  const pylonMat = new THREE.MeshStandardMaterial({
    color: '#94a0ad',
    roughness: 0.56,
    metalness: 0.22,
    envMapIntensity: 0.72,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.8,
    roughness: 0.25,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#ef4444',
    emissive: '#ef4444',
    emissiveIntensity: 2.2,
  });
  const cableMatrices: THREE.Matrix4[] = [];
  const cableUp = new THREE.Vector3(0, 1, 0);
  const cablePos = new THREE.Vector3();
  const cableDir = new THREE.Vector3();
  const cableQuat = new THREE.Quaternion();
  const cableScale = new THREE.Vector3();
  const cableM4 = new THREE.Matrix4();
  const pushBridgeCable = (start: THREE.Vector3, end: THREE.Vector3) => {
    const dist = start.distanceTo(end);
    if (dist < 0.1) return;
    cablePos.copy(start).add(end).multiplyScalar(0.5);
    cableDir.copy(end).sub(start).normalize();
    cableQuat.setFromUnitVectors(cableUp, cableDir);
    cableScale.set(1, dist, 1);
    cableM4.compose(cablePos, cableQuat, cableScale);
    cableMatrices.push(cableM4.clone());
  };

  // Twin Suspension Towers at z = 535 and z = 715 along x = 0
  for (const pz of [535, 715]) {
    const baseDeckY = getSurfaceHeight(0, pz);
    for (const side of [-1, 1]) {
      const px = side * 9.5;
      // Caisson pier down into water
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.4, 18, 5.2), seawallMat);
      pier.position.set(px, baseDeckY - 9, pz);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);

      // Tall tapered tower leg
      const tower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 44, 2.4), pylonMat);
      tower.position.set(px, baseDeckY + 20, pz);
      tower.castShadow = true;
      group.add(tower);

      // Aviation beacon on spire top
      const bSphere = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), beaconMat);
      bSphere.position.set(px, baseDeckY + 42.5, pz);
      group.add(bSphere);

      colliders.push({
        minX: px - 1.2,
        maxX: px + 1.2,
        minZ: pz - 1.5,
        maxZ: pz + 1.5,
        maxY: baseDeckY + 42,
        kind: 'pillar',
      });
    }
    // Upper crossbeams connecting the A-frame legs
    const beam1 = new THREE.Mesh(new THREE.BoxGeometry(20.5, 2.2, 2.2), pylonMat);
    beam1.position.set(0, baseDeckY + 27, pz);
    beam1.castShadow = true;
    group.add(beam1);
    const beam2 = new THREE.Mesh(new THREE.BoxGeometry(20.5, 2.2, 2.2), pylonMat);
    beam2.position.set(0, baseDeckY + 39, pz);
    beam2.castShadow = true;
    group.add(beam2);

    // Harp stay cables fan out along the deck!
    const topY = baseDeckY + 38;
    for (const dir of [-1, 1]) {
      for (let k = 1; k <= 5; k++) {
        const dz = dir * (k * 18);
        const anchorZ = pz + dz;
        const anchorY = getSurfaceHeight(0, anchorZ);
        for (const side of [-1, 1]) {
          const start = new THREE.Vector3(side * 9.3, topY - k * 1.4, pz);
          const end = new THREE.Vector3(side * 8.1, anchorY + 0.4, anchorZ);
          pushBridgeCable(start, end);
        }
      }
    }
  }

  // East Harbor Causeway concrete support piers
  for (let ez = 505; ez <= 755; ez += 50) {
    const dy = getSurfaceHeight(420, ez);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(11, 14, 2.5), seawallMat);
    pier.position.set(420, dy - 7.5, ez);
    pier.castShadow = true;
    group.add(pier);
  }

  // West Intercity Bridge (Tokyo Bay Skyway): Suspension towers + girder piers
  const addIntercityBridgeArchitecture = (
    startX: number,
    endX: number,
    heightFn: (x: number, z: number) => number | null,
    towerXs: number[],
    titleWest: string,
    titleEast: string
  ) => {
    const span = Math.abs(endX - startX);
    const dir = startX < endX ? 1 : -1;
    for (let d = 95; d < span - 70; d += 110) {
      const px = startX + dir * d;
      const py = heightFn(px, 0) ?? 0;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, py + 12, 13.5), seawallMat);
      pier.position.set(px, py * 0.5 - 6.2, 0);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);
    }
    for (const tx of towerXs) {
      const baseDeckY = heightFn(tx, 0) ?? 4;
      for (const side of [-1, 1]) {
        const tz = side * 9.5;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(5.0, 18, 3.2), seawallMat);
        pier.position.set(tx, baseDeckY - 9, tz);
        pier.castShadow = true;
        group.add(pier);

        const tower = new THREE.Mesh(new THREE.BoxGeometry(2.4, 38, 1.9), pylonMat);
        tower.position.set(tx, baseDeckY + 17, tz);
        tower.castShadow = true;
        group.add(tower);

        const spireBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 8), beaconMat);
        spireBeacon.position.set(tx, baseDeckY + 36.5, tz);
        group.add(spireBeacon);

        colliders.push({
          minX: tx - 1.4,
          maxX: tx + 1.4,
          minZ: tz - 1.2,
          maxZ: tz + 1.2,
          maxY: baseDeckY + 36,
          kind: 'pillar',
        });
      }
      const cross = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.0, 20.5), pylonMat);
      cross.position.set(tx, baseDeckY + 30, 0);
      cross.castShadow = true;
      group.add(cross);

      for (const dirSign of [-1, 1]) {
        for (let k = 1; k <= 4; k++) {
          const anchorX = tx + dirSign * k * 24;
          const anchorY = heightFn(anchorX, 0) ?? 0;
          for (const side of [-1, 1]) {
            const start = new THREE.Vector3(tx, baseDeckY + 31 - k * 1.4, side * 9.3);
            const end = new THREE.Vector3(anchorX, anchorY + 0.4, side * 8.1);
            pushBridgeCable(start, end);
          }
        }
      }
    }

    // Highway Portal Overhead Gantries near both bridge ends (High clearance: 7.4m+)
    for (const [gx, labelA, labelB] of [
      [startX + dir * 32, titleWest, 'INTERCITY EXPRESSWAY'],
      [endX - dir * 32, titleEast, 'INTERCITY EXPRESSWAY'],
    ] as const) {
      const gy = heightFn(gx, 0) ?? 0;
      const gantryMat = new THREE.MeshStandardMaterial({
        map: createBillboardTexture(labelA, labelB, '#0f172a', '#1e3a8a', '#38bdf8'),
        emissive: '#ffffff',
        emissiveMap: createBillboardTexture(labelA, labelB, '#0f172a', '#1e3a8a', '#38bdf8'),
        emissiveIntensity: 0.42,
      });
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 8.2, 8), pylonMat);
        leg.position.set(gx, gy + 4.1, side * 9.6);
        group.add(leg);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 19.6), pylonMat);
      truss.position.set(gx, gy + 8.0, 0);
      group.add(truss);
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.3, 12.2), gantryMat);
      signBoard.position.set(gx, gy + 7.4, 0);
      group.add(signBoard);
    }
  };

  addIntercityBridgeArchitecture(
    TOKYO_GATE.x,
    -760,
    getTokyoBridgeHeight,
    [-1920, -1550, -1180],
    'TOKYO BAY · SHUTO LOOP',
    '<- TO TOKYO BAY EXPRESSWAY'
  );
  addIntercityBridgeArchitecture(
    780,
    RIO_GATE.x,
    getRioBridgeHeight,
    [1100, 1400],
    'RIO COAST · COPACABANA ->',
    '<- GRAND METRO CENTER'
  );

  // South Intercity Bridge (Mediterranean Skyway to Barcelona Sagrada & Port Vell)
  {
    const startZ = 960;
    const endZ = BARCELONA_GATE.z;
    const span = Math.abs(endZ - startZ);
    for (let d = 95; d < span - 70; d += 120) {
      const pz = startZ + d;
      const py = getBarcelonaBridgeHeight(0, pz) ?? 0;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(13.5, py + 12, 3.2), seawallMat);
      pier.position.set(0, py * 0.5 - 6.2, pz);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);
    }
    for (const tz of [1380, 1860]) {
      const baseDeckY = getBarcelonaBridgeHeight(0, tz) ?? 10;
      for (const side of [-1, 1]) {
        const tx = side * 9.5;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 20, 5.0), seawallMat);
        pier.position.set(tx, baseDeckY - 10, tz);
        pier.castShadow = true;
        group.add(pier);

        const tower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 40, 2.4), pylonMat);
        tower.position.set(tx, baseDeckY + 18, tz);
        tower.castShadow = true;
        group.add(tower);

        const spireBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), beaconMat);
        spireBeacon.position.set(tx, baseDeckY + 38.5, tz);
        group.add(spireBeacon);

        colliders.push({
          minX: tx - 1.2,
          maxX: tx + 1.2,
          minZ: tz - 1.4,
          maxZ: tz + 1.4,
          maxY: baseDeckY + 38,
          kind: 'pillar',
        });
      }
      const cross = new THREE.Mesh(new THREE.BoxGeometry(20.5, 2.0, 2.2), pylonMat);
      cross.position.set(0, baseDeckY + 32, tz);
      cross.castShadow = true;
      group.add(cross);

      for (const dirSign of [-1, 1]) {
        for (let k = 1; k <= 4; k++) {
          const anchorZ = tz + dirSign * k * 24;
          const anchorY = getBarcelonaBridgeHeight(0, anchorZ) ?? 6;
          for (const side of [-1, 1]) {
            const start = new THREE.Vector3(side * 9.3, baseDeckY + 33 - k * 1.4, tz);
            const end = new THREE.Vector3(side * 8.1, anchorY + 0.4, anchorZ);
            pushBridgeCable(start, end);
          }
        }
      }
    }
    for (const [gz, labelA, labelB] of [
      [startZ + 82, 'BARCELONA SAGRADA · PORT v', 'MEDITERRANEAN SKYWAY'],
      [endZ - 48, '<- GRAND METRO HARBOR', 'MEDITERRANEAN SKYWAY'],
    ] as const) {
      const gy = getBarcelonaBridgeHeight(0, gz) ?? 4;
      const gantryMat = new THREE.MeshStandardMaterial({
        map: createBillboardTexture(labelA, labelB, '#0f172a', '#1e3a8a', '#38bdf8'),
        emissive: '#ffffff',
        emissiveMap: createBillboardTexture(labelA, labelB, '#0f172a', '#1e3a8a', '#38bdf8'),
        emissiveIntensity: 0.42,
      });
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 8.2, 8), pylonMat);
        leg.position.set(side * 9.6, gy + 4.1, gz);
        group.add(leg);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.7, 0.7), pylonMat);
      truss.position.set(0, gy + 8.0, gz);
      group.add(truss);
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.3, 0.5), gantryMat);
      signBoard.position.set(0, gy + 7.4, gz);
      group.add(signBoard);
    }
  }

  // North Intercity Bridge (North Alpine Suspension Viaduct to Alps Snow Village & Summit)
  {
    const startZ = -960;
    const endZ = ALPS_GATE.z;
    const span = Math.abs(endZ - startZ);
    for (let d = 110; d < span - 75; d += 125) {
      const pz = startZ - d;
      const py = getAlpsBridgeHeight(0, pz) ?? 0;
      const pier = new THREE.Mesh(new THREE.BoxGeometry(13.5, py + 12, 3.2), seawallMat);
      pier.position.set(0, py * 0.5 - 6.2, pz);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);
    }
    for (const tz of [-1440, -1960]) {
      const baseDeckY = getAlpsBridgeHeight(0, tz) ?? 20;
      for (const side of [-1, 1]) {
        const tx = side * 9.5;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(3.2, 28, 5.0), seawallMat);
        pier.position.set(tx, baseDeckY - 14, tz);
        pier.castShadow = true;
        group.add(pier);

        const tower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 44, 2.4), pylonMat);
        tower.position.set(tx, baseDeckY + 20, tz);
        tower.castShadow = true;
        group.add(tower);

        const spireBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 8), beaconMat);
        spireBeacon.position.set(tx, baseDeckY + 42.5, tz);
        group.add(spireBeacon);

        colliders.push({
          minX: tx - 1.2,
          maxX: tx + 1.2,
          minZ: tz - 1.4,
          maxZ: tz + 1.4,
          maxY: baseDeckY + 42,
          kind: 'pillar',
        });
      }
      const cross = new THREE.Mesh(new THREE.BoxGeometry(20.5, 2.0, 2.2), pylonMat);
      cross.position.set(0, baseDeckY + 35, tz);
      cross.castShadow = true;
      group.add(cross);

      for (const dirSign of [-1, 1]) {
        for (let k = 1; k <= 4; k++) {
          const anchorZ = tz + dirSign * k * 24;
          const anchorY = getAlpsBridgeHeight(0, anchorZ) ?? 20;
          for (const side of [-1, 1]) {
            const start = new THREE.Vector3(side * 9.3, baseDeckY + 36 - k * 1.4, tz);
            const end = new THREE.Vector3(side * 8.1, anchorY + 0.4, anchorZ);
            pushBridgeCable(start, end);
          }
        }
      }
    }
    if (cableMatrices.length > 0) {
      const cableInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.08, 1, 5), cableMat, cableMatrices.length);
      for (let ci = 0; ci < cableMatrices.length; ci++) cableInst.setMatrixAt(ci, cableMatrices[ci]);
      cableInst.instanceMatrix.needsUpdate = true;
      group.add(cableInst);
    }
    // Framed Alpine Mountain Avalanche Gallery / Portal Gate at the Alps highway entrance
    {
      const portalY = 57.3;
      const galleryMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.84 });
      const beamMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.72 });
      const snowShoulderMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.88 });
      const portalZ = -2375;
      const portalLen = 84;
      for (const side of [-1, 1]) {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(3.2, 22, portalLen), galleryMat);
        wall.position.set(side * 14.5, portalY + 6.5, portalZ);
        wall.castShadow = true;
        wall.receiveShadow = true;
        group.add(wall);

        const cliffShoulder = new THREE.Mesh(new THREE.BoxGeometry(22, 24, portalLen + 20), snowShoulderMat);
        cliffShoulder.position.set(side * 27.0, portalY + 5.0, portalZ);
        cliffShoulder.receiveShadow = true;
        group.add(cliffShoulder);
      }
      const roof = new THREE.Mesh(new THREE.BoxGeometry(32.2, 2.2, 26), beamMat);
      roof.position.set(0, portalY + 15.8, -2398);
      roof.receiveShadow = true;
      group.add(roof);
    }
    for (const [gz, labelA, labelB] of [
      [startZ - 76, 'ALPS SNOW VILLAGE ^', 'NORTH ALPINE VIADUCT'],
      [endZ + 52, '<- GRAND METRO PARKWAY', 'ALPINE GLACIER GATE'],
    ] as const) {
      const gy = getAlpsBridgeHeight(0, gz) ?? 30;
      const gantryMat = new THREE.MeshStandardMaterial({
        map: createBillboardTexture(labelA, labelB, '#0c4a6e', '#0f172a', '#7dd3fc'),
        emissive: '#ffffff',
        emissiveMap: createBillboardTexture(labelA, labelB, '#0c4a6e', '#0f172a', '#7dd3fc'),
        emissiveIntensity: 0.42,
      });
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 8.2, 8), pylonMat);
        leg.position.set(side * 9.6, gy + 4.1, gz);
        group.add(leg);
      }
      const truss = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.7, 0.7), pylonMat);
      truss.position.set(0, gy + 8.0, gz);
      group.add(truss);
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(12.2, 2.3, 0.5), gantryMat);
      signBoard.position.set(0, gy + 7.4, gz);
      group.add(signBoard);
    }
  }

  // =========================================================================
  // 5. WORKING 4-WAY GUAYAQUIL BUS TRAFFIC LIGHTS AT INTERSECTIONS
  // =========================================================================
  const trafficLights: TrafficLightVisual[] = [];
  const poleMat = new THREE.MeshStandardMaterial({
    color: '#1e293b',
    metalness: 0.72,
    roughness: 0.35,
  });
  const signalShared = createSignalSharedAssets();
  const signalPlacements: MastPlacement[] = [];

  INTERSECTIONS.forEach((inter, idx) => {
    if (!inter.hasTrafficLight) return;
    const iy = getSurfaceHeight(inter.x, inter.z);
    const offset = inter.size * 0.52 + 1.2;

    const nsLenses = createIntersectionLensSet(signalShared);
    const ewLenses = createIntersectionLensSet(signalShared);

    signalPlacements.push(
      { lenses: nsLenses, px: inter.x - offset, py: iy, pz: inter.z + offset, rotY: 0 },
      { lenses: nsLenses, px: inter.x + offset, py: iy, pz: inter.z - offset, rotY: Math.PI },
      { lenses: ewLenses, px: inter.x + offset, py: iy, pz: inter.z + offset, rotY: Math.PI / 2 },
      { lenses: ewLenses, px: inter.x - offset, py: iy, pz: inter.z - offset, rotY: -Math.PI / 2 }
    );

    trafficLights.push({
      intersectionIndex: idx,
      nsRed: nsLenses.rMat,
      nsYellow: nsLenses.yMat,
      nsGreen: nsLenses.gMat,
      ewRed: ewLenses.rMat,
      ewYellow: ewLenses.yMat,
      ewGreen: ewLenses.gMat,
    });
  });
  buildBatchedTrafficSignals(group, signalShared, signalPlacements);

  // =========================================================================
  // 6. GBUS STOP SHELTERS (3D GLB INSTANCED) & GLOWING STOP ZONES
  // =========================================================================
  const stopBayMat = new THREE.MeshStandardMaterial({
    map: textures.stopBayMap,
    transparent: true,
    roughness: 0.65,
    depthWrite: false,
  });
  const glassShelterMat = new THREE.MeshPhysicalMaterial({
    color: '#2c4f70',
    transparent: true,
    opacity: 0.42,
    roughness: 0.14,
    metalness: 0.12,
    envMapIntensity: 0.85,
  });
  const nightGlowMats: Array<{ mat: THREE.MeshStandardMaterial; day: number; night: number }> = [];
  const stopBeaconRings: THREE.Mesh[] = [];
  const stopGroupList: Array<{ stop: (typeof BUS_STOPS)[number]; group: THREE.Group }> = [];
  const stopBayMatrices: THREE.Matrix4[] = [];
  const stopDummy = new THREE.Object3D();

  for (const stop of BUS_STOPS) {
    const sy = stop.roadY ?? getSurfaceHeight(stop.x, stop.z);
    const stopGroup = new THREE.Group();
    stopGroup.position.set(stop.x, sy, stop.z);
    stopGroup.rotation.y = stop.heading;

    // Road painted BUS STOP bay decal (scaled per bay width/length in single InstancedMesh)
    stopDummy.position.set(stop.x, sy + 0.04, stop.z);
    stopDummy.rotation.set(-Math.PI / 2, stop.heading, 0, 'YXZ');
    stopDummy.scale.set(stop.bayWidth, stop.bayLength, 1);
    stopDummy.updateMatrix();
    stopBayMatrices.push(stopDummy.matrix.clone());

    // Pulsing glowing zone border ring (highlighted when this stop is next!)
    const ringGeo = new THREE.RingGeometry(2.6, 3.15, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#22c55e',
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.y = 0.08;
    ringMesh.userData.stopId = stop.id;
    stopGroup.add(ringMesh);
    stopBeaconRings.push(ringMesh);
    stopGroupList.push({ stop, group: stopGroup });

    // Slim curb-set collider around shelter back wall & ticket kiosk (well clear of road bays)
    const pl = computeGBusStopPlacement(stop);
    const sinH = Math.sin(stop.heading);
    const cosH = Math.cos(stop.heading);
    const backCx = stop.x + (pl.curbOffset - 3.25) * cosH;
    const backCz = stop.z - (pl.curbOffset - 3.25) * sinH;
    const spanX = Math.abs(0.95 * cosH) + Math.abs(5.6 * sinH);
    const spanZ = Math.abs(0.95 * sinH) + Math.abs(5.6 * cosH);
    colliders.push({
      minX: backCx - spanX * 0.5,
      maxX: backCx + spanX * 0.5,
      minZ: backCz - spanZ * 0.5,
      maxZ: backCz + spanZ * 0.5,
      maxY: pl.baseY + 3.4,
      kind: 'prop',
    });

    group.add(stopGroup);
  }

  let stopBayIm: THREE.InstancedMesh | null = null;
  if (stopBayMatrices.length > 0) {
    stopBayIm = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(1, 1),
      stopBayMat,
      stopBayMatrices.length
    );
    stopBayIm.frustumCulled = false;
    for (let i = 0; i < stopBayMatrices.length; i++) {
      stopBayIm.setMatrixAt(i, stopBayMatrices[i]);
    }
    stopBayIm.instanceMatrix.needsUpdate = true;
    group.add(stopBayIm);
  }

  const gbusStopSys = buildGBusStopSystem(BUS_STOPS);
  group.add(gbusStopSys.group);

  // =========================================================================
  // 7. DISTRICT BUILDINGS & PROCEDURAL CITY ARCHITECTURE
  // =========================================================================
  const facadeMaterials = {
    skyscraperGlass: new THREE.MeshStandardMaterial({
      map: textures.facades.skyscraperGlass.map,
      emissiveMap: textures.facades.skyscraperGlass.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughnessMap: textures.facades.skyscraperGlass.roughnessMap,
      roughness: 0.65,
      metalness: 0.35,
    }),
    skyscraperModern: new THREE.MeshStandardMaterial({
      map: textures.facades.skyscraperModern.map,
      emissiveMap: textures.facades.skyscraperModern.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughnessMap: textures.facades.skyscraperModern.roughnessMap,
      roughness: 0.7,
      metalness: 0.25,
    }),
    heritageBrick: new THREE.MeshStandardMaterial({
      map: textures.facades.heritageBrick.map,
      emissiveMap: textures.facades.heritageBrick.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughnessMap: textures.facades.heritageBrick.roughnessMap,
      roughness: 0.85,
      metalness: 0.05,
    }),
    suburbanStucco: new THREE.MeshStandardMaterial({
      map: textures.facades.suburbanStucco.map,
      emissiveMap: textures.facades.suburbanStucco.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughnessMap: textures.facades.suburbanStucco.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
    }),
    commercialMall: new THREE.MeshStandardMaterial({
      map: textures.facades.commercialMall.map,
      emissiveMap: textures.facades.commercialMall.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughnessMap: textures.facades.commercialMall.roughnessMap,
      roughness: 0.65,
      metalness: 0.25,
    }),
    storefront: new THREE.MeshStandardMaterial({
      map: textures.facades.storefront.map,
      emissiveMap: textures.facades.storefront.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0.0,
      roughnessMap: textures.facades.storefront.roughnessMap,
      roughness: 0.45,
      metalness: 0.3,
    }),
  };

  const buildingBuilder = createProceduralBuildingBuilder(
    group,
    colliders,
    facadeMaterials,
    (bx, bz, margin) => isNearAnyRoad(bx, bz, margin) || isNearAnyStop(bx, bz, 18),
    rand
  );
  const placeBuilding = buildingBuilder.placeBuilding;

  // Reserved landmark plots for high-detail Skyline PBR towers (skip procedural box buildings on these plazas)
  const skylinePlacements: Array<{
    nodeName: string;
    x: number;
    z: number;
    yaw: number;
    w: number;
    d: number;
    h: number;
  }> = [
    { nodeName: 'Low-poly Building 6 cylinder tall by JJ', x: 210, z: 180, yaw: 0.25, w: 59, d: 60, h: 180 },
    { nodeName: 'Low-poly Building 3 tall by JJ', x: -200, z: -170, yaw: 0, w: 66, d: 39, h: 76 },
    { nodeName: 'Low-poly Building 4 extra wide by JJ', x: -220, z: 210, yaw: 0, w: 94, d: 57, h: 53 },
    { nodeName: 'Low-poly Building 5 cylinder by JJ', x: 210, z: -170, yaw: 0.4, w: 36, d: 36, h: 95 },
    { nodeName: 'Low-poly city block1', x: 600, z: 180, yaw: 0, w: 234, d: 126, h: 38 },
    { nodeName: 'Low-poly Building 2 wide by JJ', x: -580, z: 190, yaw: Math.PI * 0.5, w: 34, d: 79, h: 35 },
    { nodeName: 'Low-poly Building 7 tall by JJ', x: -670, z: -145, yaw: 0.15, w: 27, d: 31, h: 93 },
    { nodeName: 'Low-poly Building 1 by JJ', x: 210, z: 830, yaw: 0, w: 33, d: 35, h: 52 },
  ];
  for (const sp of skylinePlacements) {
    colliders.push({
      minX: sp.x - sp.w * 0.5,
      maxX: sp.x + sp.w * 0.5,
      minZ: sp.z - sp.d * 0.5,
      maxZ: sp.z + sp.d * 0.5,
      maxY: sp.h,
      kind: 'building',
    });
  }
  const isReservedSkylinePlot = (x: number, z: number, margin: number): boolean =>
    skylinePlacements.some(
      (sp) => Math.abs(x - sp.x) < sp.w * 0.5 + margin && Math.abs(z - sp.z) < sp.d * 0.5 + margin
    ) ||
    (Math.abs(x + 210) < 92 + margin && Math.abs(z - 832) < 39 + margin);

  // Collider for Sketchfab landmark: Pacific Electric Lofts (Harbor Marina Waterfront West)
  colliders.push({
    minX: -301.5,
    maxX: -118.5,
    minZ: 793.5,
    maxZ: 870.5,
    maxY: 34.5,
    kind: 'building',
  });

  // Populate Downtown Skyscrapers (grid blocks inside x: [-360..380], z: [-300..320])
  for (let bx = -335; bx <= 345; bx += 68) {
    for (let bz = -280; bz <= 290; bz += 68) {
      // Leave Central Metro Terminal plaza open around (-45..45, 45..95)
      if (Math.abs(bx) < 62 && bz > 15 && bz < 120) continue;
      if (isReservedSkylinePlot(bx, bz, 28)) continue;
      if (rand() < 0.12) continue;
      const distCenter = Math.hypot(bx, bz);
      const h =
        distCenter < 220
          ? 48 + rand() * 68
          : 26 + rand() * 44;
      const w = 26 + rand() * 14;
      const d = 26 + rand() * 14;
      const style = rand() < 0.58 ? 'skyscraperGlass' : 'skyscraperModern';
      placeBuilding(
        bx + (rand() - 0.5) * 10,
        bz + (rand() - 0.5) * 10,
        w,
        d,
        h,
        style,
        false,
        true
      );
    }
  }

  // Populate Old Town Brick Mid-rises (x: [-730..-430], z: [-310..320])
  for (let bx = -715; bx <= -445; bx += 54) {
    for (let bz = -295; bz <= 310; bz += 54) {
      if (Math.abs(bx + 545) < 42 && Math.abs(bz + 34) < 42) continue; // Clocktower Plaza
      if (isReservedSkylinePlot(bx, bz, 24)) continue;
      if (rand() < 0.16) continue;
      placeBuilding(
        bx + (rand() - 0.5) * 8,
        bz + (rand() - 0.5) * 8,
        22 + rand() * 12,
        22 + rand() * 12,
        14 + rand() * 20,
        rand() < 0.78 ? 'heritageBrick' : 'commercialMall',
        rand() < 0.45,
        false
      );
    }
  }

  // Populate Sunrise Suburbs & Tech Hub (x: [465..745], z: [-305..320])
  for (let bx = 468; bx <= 740; bx += 52) {
    for (let bz = -295; bz <= 315; bz += 52) {
      if (Math.hypot(bx - DEPOT_REPAIR_ZONE.x, bz - DEPOT_REPAIR_ZONE.z) < 55) continue;
      if (isReservedSkylinePlot(bx, bz, 24)) continue;
      if (rand() < 0.18) continue;
      const isTech = bz < 0;
      placeBuilding(
        bx + (rand() - 0.5) * 10,
        bz + (rand() - 0.5) * 10,
        isTech ? 26 + rand() * 10 : 14 + rand() * 8,
        isTech ? 24 + rand() * 10 : 14 + rand() * 8,
        isTech ? 18 + rand() * 16 : 8 + rand() * 7,
        isTech ? 'commercialMall' : 'suburbanStucco',
        !isTech,
        isTech
      );
    }
  }

  // Coastal Marina Shops & Apartments along Harbor Peninsula (x: [-420..450], z: [795..985])
  for (let bx = -400; bx <= 440; bx += 62) {
    for (const bz of [825, 975]) {
      if (Math.abs(bx) < 60 || Math.abs(bx - 420) < 55) continue;
      if (isReservedSkylinePlot(bx, bz, 24)) continue;
      if (rand() < 0.22) continue;
      placeBuilding(
        bx + (rand() - 0.5) * 10,
        bz,
        24 + rand() * 10,
        20 + rand() * 8,
        12 + rand() * 18,
        rand() < 0.5 ? 'commercialMall' : 'suburbanStucco',
        rand() < 0.35,
        false
      );
    }
  }

  // Finalize batched GPU InstancedMesh pools for all procedural architectural building details
  buildingBuilder.finalize();

  // =========================================================================
  // 8. ICONIC LANDMARKS (Terminal Canopy, Clocktower, Ferris Wheel, Lighthouse, University, Depot)
  // =========================================================================

  // A. Central Metro Terminal Canopy at (-19, 68) overhanging bay cleanly
  {
    const hub = new THREE.Group();
    hub.position.set(-19, 0, 68);
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(24, 0.7, 36),
      new THREE.MeshStandardMaterial({ color: '#0f172a', metalness: 0.6, roughness: 0.3 })
    );
    roof.position.y = 7.4;
    roof.castShadow = true;
    hub.add(roof);

    const glassSkylight = new THREE.Mesh(
      new THREE.BoxGeometry(16, 0.85, 30),
      glassShelterMat
    );
    glassSkylight.position.y = 7.45;
    hub.add(glassSkylight);

    const hubTrimMat = new THREE.MeshStandardMaterial({
      color: '#0369a1',
      emissive: '#0ea5e9',
      emissiveIntensity: 0.08,
      roughness: 0.35,
    });
    nightGlowMats.push({ mat: hubTrimMat, day: 0.08, night: 1.55 });
    const neonTrim = new THREE.Mesh(
      new THREE.BoxGeometry(24.3, 0.25, 36.3),
      hubTrimMat
    );
    neonTrim.position.y = 7.15;
    hub.add(neonTrim);

    for (const pz of [-15, -5, 5, 15]) {
      const colMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 7.2, 10), pylonMat);
      colMesh.position.set(-9.5, 3.6, pz);
      colMesh.castShadow = true;
      hub.add(colMesh);
      colliders.push({
        minX: -29.2,
        maxX: -27.8,
        minZ: 68 + pz - 0.7,
        maxZ: 68 + pz + 0.7,
        maxY: 7.5,
        kind: 'pillar',
      });
    }
    const hubSignMat = new THREE.MeshStandardMaterial({
      map: createBillboardTexture('CENTRAL HUB', 'GRAND METRO TRANSIT', '#0c4a6e', '#0f172a', '#38bdf8'),
      emissive: '#334155',
      emissiveIntensity: 0.05,
      roughness: 0.42,
    });
    nightGlowMats.push({ mat: hubSignMat, day: 0.05, night: 0.75 });
    const signBoard = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 2.2, 14),
      hubSignMat
    );
    signBoard.position.set(11.8, 7.6, 0);
    hub.add(signBoard);
    group.add(hub);
  }

  // B. Old Town Heritage Clocktower (-545, -36)
  {
    const ct = new THREE.Group();
    ct.position.set(-545, 0, -38);
    const tower = new THREE.Mesh(
      new THREE.BoxGeometry(10, 36, 10),
      facadeMaterials.heritageBrick
    );
    tower.position.y = 18;
    tower.castShadow = true;
    ct.add(tower);

    const spire = new THREE.Mesh(
      new THREE.ConeGeometry(7.6, 13, 4),
      new THREE.MeshStandardMaterial({ color: '#1e3a3a', roughness: 0.6, metalness: 0.3 })
    );
    spire.rotation.y = Math.PI / 4;
    spire.position.y = 42.5;
    spire.castShadow = true;
    ct.add(spire);

    const dialMat = new THREE.MeshStandardMaterial({
      color: '#fef3c7',
      emissive: '#fbbf24',
      emissiveIntensity: 0.85,
    });
    for (const [dx, dz, ry] of [
      [0, 5.1, 0],
      [0, -5.1, Math.PI],
      [5.1, 0, Math.PI / 2],
      [-5.1, 0, -Math.PI / 2],
    ] as const) {
      const dial = new THREE.Mesh(new THREE.CircleGeometry(2.4, 24), dialMat);
      dial.position.set(dx, 30, dz);
      dial.rotation.y = ry;
      ct.add(dial);
    }
    group.add(ct);
    colliders.push({ minX: -550, maxX: -540, minZ: -43, maxZ: -33, maxY: 45, kind: 'building' });
  }

  // C. Emerald University Hall (-220, -400)
  {
    const uni = new THREE.Group();
    uni.position.set(-220, 0, -400);
    const hall = new THREE.Mesh(
      new THREE.BoxGeometry(58, 16, 26),
      facadeMaterials.suburbanStucco
    );
    hall.position.y = 8;
    hall.castShadow = true;
    uni.add(hall);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(9.5, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: '#0f766e', metalness: 0.4, roughness: 0.4 })
    );
    dome.position.y = 16;
    uni.add(dome);
    for (let cx = -20; cx <= 20; cx += 8) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 14, 10), pylonMat);
      pillar.position.set(cx, 7, 14.5);
      pillar.castShadow = true;
      uni.add(pillar);
    }
    group.add(uni);
    colliders.push({ minX: -249, maxX: -191, minZ: -415, maxZ: -385, maxY: 25, kind: 'building' });
  }

  // D. Giant Animated Bayfront Ferris Wheel (-215, 422)
  const ferrisWheelGroup = new THREE.Group();
  ferrisWheelGroup.position.set(-215, 0, 422);
  {
    const legMat = poleMat;
    for (const side of [-1, 1]) {
      const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 34, 8), legMat);
      leg1.position.set(-7, 15.5, side * 5);
      leg1.rotation.z = -0.22;
      leg1.castShadow = true;
      ferrisWheelGroup.add(leg1);
      const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 34, 8), legMat);
      leg2.position.set(7, 15.5, side * 5);
      leg2.rotation.z = 0.22;
      leg2.castShadow = true;
      ferrisWheelGroup.add(leg2);
    }
    const wheelRim = new THREE.Group();
    wheelRim.position.y = 30;
    wheelRim.name = 'ferris_rotor';
    const rimMesh = new THREE.Mesh(
      new THREE.TorusGeometry(24, 0.55, 8, 48),
      new THREE.MeshStandardMaterial({
        color: '#f43f5e',
        emissive: '#e11d48',
        emissiveIntensity: 1.4,
      })
    );
    wheelRim.add(rimMesh);

    const gondolaMat = new THREE.MeshStandardMaterial({
      color: '#38bdf8',
      emissive: '#0284c7',
      emissiveIntensity: 0.9,
    });
    for (let g = 0; g < 16; g++) {
      const ang = (g / 16) * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 48, 6), pylonMat);
      spoke.rotation.z = ang;
      if (g < 8) wheelRim.add(spoke);

      const pod = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.4, 2.6), gondolaMat);
      pod.position.set(Math.cos(ang) * 24, Math.sin(ang) * 24, 0);
      wheelRim.add(pod);
    }
    ferrisWheelGroup.add(wheelRim);
    group.add(ferrisWheelGroup);
    colliders.push({ minX: -225, maxX: -205, minZ: 414, maxZ: 430, maxY: 56, kind: 'prop' });
  }

  // E. Coastal Lighthouse with Rotating Sweeping Beam (-520, 980)
  let lighthouseRotor: THREE.Group | null = null;
  {
    const lh = new THREE.Group();
    const ly = getTerrainHeight(-520, 980);
    lh.position.set(-520, ly, 980);

    const bands = 5;
    for (let b = 0; b < bands; b++) {
      const rBot = 4.6 - b * 0.45;
      const rTop = 4.6 - (b + 1) * 0.45;
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(rTop, rBot, 5.8, 16),
        new THREE.MeshStandardMaterial({
          color: b % 2 === 0 ? '#f8fafc' : '#dc2626',
          roughness: 0.6,
        })
      );
      seg.position.y = b * 5.8 + 2.9;
      seg.castShadow = true;
      lh.add(seg);
    }

    const lantern = new THREE.Mesh(
      new THREE.CylinderGeometry(2.3, 2.3, 3.6, 16),
      new THREE.MeshStandardMaterial({
        color: '#fef08a',
        emissive: '#facc15',
        emissiveIntensity: 3.0,
      })
    );
    lantern.position.y = 30.8;
    lh.add(lantern);

    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(3.0, 3.4, 16),
      new THREE.MeshStandardMaterial({ color: '#1e293b' })
    );
    cap.position.y = 34.3;
    lh.add(cap);

    lighthouseRotor = new THREE.Group();
    lighthouseRotor.position.y = 30.8;
    const beamGeo = new THREE.CylinderGeometry(0.95, 9.5, 95, 32, 6, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 47.5);
    const beamMat = createVolumetricShaftMaterial({
      colorTop: '#fef9c3',
      colorBottom: '#fde047',
      baseOpacity: 0.18,
      rainOpacityBoost: 0.6,
      fresnelPower: 2.35,
      nearFadeStart: 4.0,
      nearFadeEnd: 12.0,
      farFadeStart: 450.0,
      farFadeEnd: 950.0,
      groundFadeDry: 0.28,
      groundFadeWet: 0.2,
      steepSuppression: 0.35,
      heightFalloffPower: 1.15,
    });
    const beam1 = new THREE.Mesh(beamGeo, beamMat);
    const beam2 = new THREE.Mesh(beamGeo, beamMat);
    beam2.rotation.y = Math.PI;
    lighthouseRotor.add(beam1, beam2);
    lh.add(lighthouseRotor);

    group.add(lh);
    colliders.push({ minX: -525, maxX: -515, minZ: 975, maxZ: 985, maxY: ly + 36, kind: 'building' });
  }

  // F. Sunrise Bus Depot & Refuel/Repair Station (610, -210)
  {
    const depot = new THREE.Group();
    depot.position.set(DEPOT_REPAIR_ZONE.x, 0, DEPOT_REPAIR_ZONE.z);
    const canopy = new THREE.Mesh(
      new THREE.BoxGeometry(28, 0.9, 16),
      new THREE.MeshStandardMaterial({ color: '#064e3b', roughness: 0.5 })
    );
    canopy.position.y = 6.2;
    canopy.castShadow = true;
    depot.add(canopy);

    const glowStripMat = new THREE.MeshStandardMaterial({
      color: '#34d399',
      emissive: '#10b981',
      emissiveIntensity: 0.45,
    });
    nightGlowMats.push({ mat: glowStripMat, day: 0.45, night: 2.35 });
    const glowStrip = new THREE.Mesh(
      new THREE.BoxGeometry(28.3, 0.35, 16.3),
      glowStripMat
    );
    glowStrip.position.y = 5.85;
    depot.add(glowStrip);

    const depotSignMat = new THREE.MeshStandardMaterial({
      map: createBillboardTexture('BUS DEPOT', 'AUTO REFUEL & HULL REPAIR', '#022c22', '#064e3b', '#34d399'),
      emissive: '#10b981',
      emissiveIntensity: 0.12,
    });
    nightGlowMats.push({ mat: depotSignMat, day: 0.12, night: 1.05 });
    const depotSign = new THREE.Mesh(
      new THREE.BoxGeometry(16, 2.4, 0.4),
      depotSignMat
    );
    depotSign.position.set(0, 7.2, 8.1);
    depot.add(depotSign);

    for (const px of [-12, 12]) {
      for (const pz of [-6, 6]) {
        const pMesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.2, 0.9), pylonMat);
        pMesh.position.set(px, 3.1, pz);
        pMesh.castShadow = true;
        depot.add(pMesh);
      }
    }
    // Glowing green ground bay circle
    const bayPad = new THREE.Mesh(
      new THREE.RingGeometry(8.5, 9.8, 36),
      new THREE.MeshBasicMaterial({
        color: '#10b981',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      })
    );
    bayPad.rotation.x = -Math.PI / 2;
    bayPad.position.y = 0.06;
    depot.add(bayPad);
    group.add(depot);
  }

  // G. Harbor Sailboats & Marina Piers (with warm cabin glow & mast anchor lights at night)
  const boatCabinMat = new THREE.MeshStandardMaterial({
    color: '#fef3c7',
    emissive: '#fbbf24',
    emissiveIntensity: 0.08,
    roughness: 0.3,
  });
  const boatNavRedMat = new THREE.MeshStandardMaterial({
    color: '#f87171',
    emissive: '#ef4444',
    emissiveIntensity: 0.15,
    roughness: 0.25,
  });
  const boatNavWhiteMat = new THREE.MeshStandardMaterial({
    color: '#f8fafc',
    emissive: '#e0f2fe',
    emissiveIntensity: 0.15,
    roughness: 0.2,
  });
  nightGlowMats.push(
    { mat: boatCabinMat, day: 0.08, night: 1.75 },
    { mat: boatNavRedMat, day: 0.15, night: 2.3 },
    { mat: boatNavWhiteMat, day: 0.15, night: 2.4 }
  );
  const boats: THREE.Group[] = [];
  for (const [bx, bz, rot] of [
    [-120, 625, 0.6],
    [165, 650, -0.4],
    [260, 595, 1.1],
    [-310, 680, -0.9],
    [80, 1085, 0.2],
    [245, 1095, -0.25],
  ] as const) {
    const boat = new THREE.Group();
    boat.position.set(bx, WATER_Y + 0.15, bz);
    boat.rotation.y = rot;
    const hull = new THREE.Mesh(
      new THREE.BoxGeometry(4.2, 1.8, 12.5),
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 })
    );
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.75, 4.2), boatCabinMat);
    cabin.position.set(0, 1.15, 0.6);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 13, 6), pylonMat);
    mast.position.y = 7;
    const mastBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 6), boatNavWhiteMat);
    mastBeacon.position.y = 13.6;
    const sternLight = new THREE.Mesh(new THREE.SphereGeometry(0.18, 6, 6), boatNavRedMat);
    sternLight.position.set(0, 1.1, -6.15);
    const sail = new THREE.Mesh(
      new THREE.ConeGeometry(4.2, 10.5, 3),
      new THREE.MeshStandardMaterial({ color: '#e0f2fe', roughness: 0.7 })
    );
    sail.position.set(0, 6.8, -0.8);
    sail.scale.set(0.18, 1, 1);
    boat.add(hull, cabin, mast, mastBeacon, sternLight, sail);
    group.add(boat);
    boats.push(boat);
  }

  // H. City Billboards
  const billboardConfigs: Array<[number, number, number, string, string, string, string, string]> = [
    [28, -95, -0.4, 'METRO EXPO', 'ZERO EMISSION TRANSIT', '#0f172a', '#1e3a8a', '#38bdf8'],
    [-365, 120, 1.2, 'OLD TOWN', 'ARTISAN MARKET & CAFE', '#451a03', '#7c2d12', '#fbbf24'],
    [220, 325, 0.1, 'HARBOR BAY', 'SCENIC BRIDGE TOURS', '#083344', '#164e63', '#22d3ee'],
    [455, -110, -1.4, 'ECOVOLT EV', 'CHARGE AT SUNRISE DEPOT', '#052e16', '#065f46', '#34d399'],
  ];
  for (const [x, z, ry, t1, t2, c1, c2, acc] of billboardConfigs) {
    const by = getTerrainHeight(x, z);
    const bb = new THREE.Group();
    bb.position.set(x, by, z);
    bb.rotation.y = ry;
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 9, 8), poleMat);
    stand.position.y = 4.5;
    const faceTex = createBillboardTexture(t1, t2, c1, c2, acc);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      emissive: '#ffffff',
      emissiveMap: faceTex,
      emissiveIntensity: 0.14,
    });
    nightGlowMats.push({ mat: faceMat, day: 0.14, night: 1.15 });
    const board = new THREE.Mesh(new THREE.BoxGeometry(14, 7, 0.6), faceMat);
    board.position.y = 10.5;
    board.castShadow = true;
    bb.add(stand, board);
    group.add(bb);
  }

  // J. Majestic Snow-Capped Alpine Mountain Backdrop (Northern Horizon)
  {
    const mtnRockMat = new THREE.MeshStandardMaterial({
      map: textures.rockMap,
      color: '#6b7583',
      roughness: 0.92,
    });
    const mtnSnowMat = new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.72,
      metalness: 0.05,
    });
    const peaks: Array<[number, number, number, number]> = [
      [-780, -1090, 190, 155],
      [-420, -1120, 220, 185],
      [-260, -1135, 195, 175],
      [270, -1125, 200, 180],
      [480, -1110, 210, 185],
      [780, -1085, 210, 175],
      [1060, -840, 190, 150],
    ];
    for (const [px, pz, rad, height] of peaks) {
      const mtn = new THREE.Mesh(new THREE.ConeGeometry(rad, height, 7), mtnRockMat);
      mtn.position.set(px, height * 0.42, pz);
      mtn.rotation.y = px * 0.01;
      group.add(mtn);

      const capH = height * 0.44;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(rad * 0.45, capH, 7), mtnSnowMat);
      cap.position.set(px, height * 0.42 + height * 0.5 - capH * 0.48, pz);
      cap.rotation.y = px * 0.01;
      group.add(cap);
    }
  }

  // I. Highland Summit Scenic Overlook Deck (610, -885)
  {
    const ov = new THREE.Group();
    const ovy = getTerrainHeight(610, -883);
    ov.position.set(610, ovy, -883);
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(24, 0.7, 10),
      new THREE.MeshStandardMaterial({ color: '#78553a', roughness: 0.85 })
    );
    deck.position.y = 0.35;
    deck.receiveShadow = true;
    deck.castShadow = true;
    ov.add(deck);

    const railBeam = new THREE.Mesh(new THREE.BoxGeometry(23.6, 0.18, 0.2), pylonMat);
    railBeam.position.set(0, 1.45, -4.7);
    ov.add(railBeam);
    for (let rx = -11; rx <= 11; rx += 5.5) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 1.2, 6), pylonMat);
      post.position.set(rx, 0.9, -4.7);
      ov.add(post);
    }
    const vistaSign = new THREE.Mesh(
      new THREE.BoxGeometry(10, 2.2, 0.35),
      new THREE.MeshStandardMaterial({
        map: createBillboardTexture('HIGHLAND SUMMIT', 'ELEV. 265M · PANORAMIC VISTA', '#064e3b', '#0f172a', '#34d399'),
        emissive: '#065f46',
        emissiveIntensity: 0.45,
      })
    );
    vistaSign.position.set(0, 3.1, -4.5);
    ov.add(vistaSign);
    group.add(ov);
  }

  // =========================================================================
  // 9. INSTANCED HIGHWAY ROAD LIGHTS (EXACT BLENDER COBRA POLES + LIGHT POOLS)
  // =========================================================================
  const lampPositions: Array<{ x: number; y: number; z: number; yaw: number }> = [];
  for (const road of ROAD_SEGMENTS) {
    if (road.isExternalCity) continue;
    const step = road.isBridge ? 34 : 42;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const count = Math.floor(dist / step);
      const nx = -(b.z - a.z) / dist;
      const nz = (b.x - a.x) / dist;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      for (let k = 1; k < count; k++) {
        const t = k / count;
        const side = k % 2 === 0 ? 1 : -1;
        const lx = a.x + (b.x - a.x) * t + nx * (road.width * 0.5 + 1.4) * side;
        const lz = a.z + (b.z - a.z) * t + nz * (road.width * 0.5 + 1.4) * side;
        // Skip lamps inside intersections or close to bus stops
        const inInt = INTERSECTIONS.some(
          (int) => Math.hypot(lx - int.x, lz - int.z) < int.size * 0.8
        );
        if (inInt || isNearAnyStop(lx, lz, 9.5)) continue;
        const ly = getSurfaceHeight(lx, lz);
        lampPositions.push({
          x: lx,
          y: ly,
          z: lz,
          yaw: side > 0 ? yaw + Math.PI / 2 : yaw - Math.PI / 2,
        });
      }
    }
  }

  const streetLights = createHighwayStreetLightSystem(lampPositions);
  group.add(streetLights.group);

  const dummy = new THREE.Object3D();

  // =========================================================================
  // 10. INSTANCED TREES (Oaks, Coastal Palms & Highland Alpine Pines)
  // =========================================================================
  const oakSpots: Array<{ x: number; y: number; z: number; s: number }> = [];
  const palmSpots: Array<{ x: number; y: number; z: number; s: number }> = [];
  const pineSpots: Array<{ x: number; y: number; z: number; s: number }> = [];

  for (let i = 0; i < 650; i++) {
    const tx = (rand() - 0.5) * 2050;
    const tz = (rand() - 0.5) * 2050;
    if (isNearAnyRoad(tx, tz, 13)) continue;
    if (isNearAnyStop(tx, tz, 20)) continue;

    // Avoid inside building colliders
    const insideBldg = colliders.some(
      (c) => tx > c.minX - 4 && tx < c.maxX + 4 && tz > c.minZ - 4 && tz < c.maxZ + 4
    );
    if (insideBldg) continue;

    const ty = getTerrainHeight(tx, tz);
    if (ty < WATER_Y + 0.7) continue;

    const scale = 0.8 + rand() * 0.65;
    if (tz > 340) {
      palmSpots.push({ x: tx, y: ty, z: tz, s: scale });
    } else if (ty > 4.0 || (tx > 220 && tz < -360)) {
      pineSpots.push({ x: tx, y: ty, z: tz, s: scale * 1.15 });
    } else {
      oakSpots.push({ x: tx, y: ty, z: tz, s: scale });
    }
  }

  // Park & Scenic Highland trees explicitly clustered near Emerald Lake & Mountain Switchbacks
  for (let a = 0; a < 36; a++) {
    const ang = (a / 36) * Math.PI * 2;
    const rad = 98 + rand() * 48;
    const tx = -135 + Math.cos(ang) * rad;
    const tz = -585 + Math.sin(ang) * rad;
    if (!isNearAnyRoad(tx, tz, 12)) {
      oakSpots.push({ x: tx, y: getTerrainHeight(tx, tz), z: tz, s: 1.0 + rand() * 0.5 });
    }
  }
  for (const node of HIGHLAND_ROAD_NODES) {
    for (let k = 0; k < 5; k++) {
      const tx = node.x + (rand() - 0.5) * 90;
      const tz = node.z + (rand() - 0.5) * 90;
      if (!isNearAnyRoad(tx, tz, 13)) {
        pineSpots.push({ x: tx, y: getTerrainHeight(tx, tz), z: tz, s: 1.05 + rand() * 0.65 });
      }
    }
  }

  const createOrganicCanopyGeo = (radius: number): THREE.BufferGeometry => {
    const g = new THREE.IcosahedronGeometry(radius, 1);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const lobe = 1 + 0.16 * Math.sin(x * 2.9 + y * 2.3) * Math.cos(z * 2.7 - x * 1.9);
      pos.setXYZ(i, x * lobe, y * (0.94 + 0.12 * Math.sin(z * 2.2)), z * lobe);
    }
    g.computeVertexNormals();
    return g;
  };

  const trunkMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    color: '#6b4f3a',
    roughness: 0.96,
    metalness: 0.02,
    envMapIntensity: 0.2,
  });
  const oakLeafMat = new THREE.MeshStandardMaterial({
    map: textures.leafCanopyMap,
    color: '#ffffff',
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });
  const palmLeafMat = new THREE.MeshStandardMaterial({
    map: textures.leafCanopyMap,
    color: '#ffffff',
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.24,
  });
  const pineLeafMat = new THREE.MeshStandardMaterial({
    map: textures.leafCanopyMap,
    color: '#ffffff',
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });
  const treeColor = new THREE.Color();
  const oakPalette = ['#23542a', '#30662a', '#3c6f27', '#4e6f24', '#2a5c32'];
  const pinePalette = ['#18422b', '#204f31', '#143825', '#275935'];
  const palmPalette = ['#317434', '#3d8236', '#2a622e'];

  if (oakSpots.length > 0) {
    const oakTrunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.44, 4.0, 8),
      trunkMat,
      oakSpots.length
    );
    const oakCrown = new THREE.InstancedMesh(
      createOrganicCanopyGeo(2.25),
      oakLeafMat,
      oakSpots.length
    );
    const oakCrownTop = new THREE.InstancedMesh(
      createOrganicCanopyGeo(1.68),
      oakLeafMat,
      oakSpots.length
    );
    const oakCrownSide = new THREE.InstancedMesh(
      createOrganicCanopyGeo(1.52),
      oakLeafMat,
      oakSpots.length
    );
    oakSpots.forEach((p, i) => {
      const ang = i * 0.7;
      dummy.position.set(p.x, p.y + 1.95 * p.s, p.z);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      oakTrunk.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 4.25 * p.s, p.z);
      dummy.scale.set(p.s * 1.15, p.s * 0.86, p.s * 1.08);
      dummy.updateMatrix();
      oakCrown.setMatrixAt(i, dummy.matrix);

      dummy.position.set(
        p.x + Math.cos(ang) * 0.65 * p.s,
        p.y + 5.65 * p.s,
        p.z + Math.sin(ang) * 0.55 * p.s
      );
      dummy.scale.set(p.s * 0.96, p.s * 0.9, p.s * 0.98);
      dummy.updateMatrix();
      oakCrownTop.setMatrixAt(i, dummy.matrix);

      dummy.position.set(
        p.x - Math.cos(ang) * 0.95 * p.s,
        p.y + 4.55 * p.s,
        p.z - Math.sin(ang) * 0.85 * p.s
      );
      dummy.scale.set(p.s * 0.92, p.s * 0.82, p.s * 0.9);
      dummy.updateMatrix();
      oakCrownSide.setMatrixAt(i, dummy.matrix);

      treeColor.set(oakPalette[i % oakPalette.length]);
      oakCrown.setColorAt(i, treeColor);
      oakCrownTop.setColorAt(i, treeColor.clone().offsetHSL(0.015, 0, 0.04));
      oakCrownSide.setColorAt(i, treeColor.clone().offsetHSL(-0.01, 0, -0.04));
    });
    oakTrunk.castShadow = true;
    oakCrown.castShadow = true;
    oakCrown.receiveShadow = true;
    oakCrownTop.castShadow = false;
    oakCrownSide.castShadow = false;
    group.add(oakTrunk, oakCrown, oakCrownTop, oakCrownSide);
  }

  if (palmSpots.length > 0) {
    const palmTrunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.18, 0.34, 7.2, 7),
      trunkMat,
      palmSpots.length
    );
    const palmCrown = new THREE.InstancedMesh(
      new THREE.ConeGeometry(3.4, 2.0, 7),
      palmLeafMat,
      palmSpots.length
    );
    const palmTop = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.3, 1.4, 7),
      palmLeafMat,
      palmSpots.length
    );
    palmSpots.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 3.5 * p.s, p.z);
      dummy.rotation.set(0.06, i * 1.1, 0.04);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      palmTrunk.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 7.1 * p.s, p.z);
      dummy.rotation.set(0, i * 1.1, Math.PI);
      dummy.updateMatrix();
      palmCrown.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 7.7 * p.s, p.z);
      dummy.rotation.set(0, i * 1.1 + 0.5, 0);
      dummy.updateMatrix();
      palmTop.setMatrixAt(i, dummy.matrix);

      treeColor.set(palmPalette[i % palmPalette.length]);
      palmCrown.setColorAt(i, treeColor);
      palmTop.setColorAt(i, treeColor);
    });
    palmTrunk.castShadow = true;
    palmCrown.castShadow = true;
    group.add(palmTrunk, palmCrown, palmTop);
  }

  if (pineSpots.length > 0) {
    const pineTrunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.22, 0.38, 3.2, 6),
      trunkMat,
      pineSpots.length
    );
    const pineTier1 = new THREE.InstancedMesh(
      new THREE.ConeGeometry(2.6, 4.4, 8),
      pineLeafMat,
      pineSpots.length
    );
    const pineTier2 = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.9, 4.0, 8),
      pineLeafMat,
      pineSpots.length
    );
    pineSpots.forEach((p, i) => {
      dummy.position.set(p.x, p.y + 1.5 * p.s, p.z);
      dummy.rotation.set(0, i * 0.5, 0);
      dummy.scale.setScalar(p.s);
      dummy.updateMatrix();
      pineTrunk.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 4.4 * p.s, p.z);
      dummy.updateMatrix();
      pineTier1.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 6.9 * p.s, p.z);
      dummy.updateMatrix();
      pineTier2.setMatrixAt(i, dummy.matrix);

      treeColor.set(pinePalette[i % pinePalette.length]);
      pineTier1.setColorAt(i, treeColor);
      pineTier2.setColorAt(i, treeColor.clone().offsetHSL(0, 0, 0.04));
    });
    pineTrunk.castShadow = true;
    pineTier1.castShadow = true;
    pineTier2.castShadow = true;
    group.add(pineTrunk, pineTier1, pineTier2);
  }

  // Sidewalk reflective bollards along urban avenues
  const bollardSpots = lampPositions.filter((_, idx) => idx % 2 === 0);
  if (bollardSpots.length > 0) {
    const bollardInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.11, 0.13, 0.85, 8),
      poleMat,
      bollardSpots.length
    );
    const bollardBand = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.12, 0.12, 0.12, 8),
      new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#f59e0b',
        emissiveIntensity: 0.65,
      }),
      bollardSpots.length
    );
    bollardSpots.forEach((bp, i) => {
      const tanX = Math.cos(bp.yaw) * 2.2;
      const tanZ = -Math.sin(bp.yaw) * 2.2;
      dummy.position.set(bp.x + tanX, bp.y + 0.48, bp.z + tanZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bollardInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(bp.x + tanX, bp.y + 0.78, bp.z + tanZ);
      dummy.updateMatrix();
      bollardBand.setMatrixAt(i, dummy.matrix);
    });
    bollardInst.castShadow = true;
    group.add(bollardInst, bollardBand);
  }

  // Add all modular urban street props (gantries, metro portals, kiosks, phone booths, signs, park lamps, etc.)
  const streetProps = buildStreetProps(textures, colliders);
  group.add(streetProps.group);

  // Add animated collection assets (hot air balloons, flying seagulls, grazing deer, mountain tunnel, container port, neon signs, picnic tables)
  const collectionPacks = buildCollectionPacks(colliders, textures);
  group.add(collectionPacks.group);

  // Add working Full-Service Gas Stations across city highways (gas_station_5 GLB + fuel/service bays)
  const gasStations = createGasStationSystem(textures, colliders, {
    deferStream: opts?.deferStream,
  });
  group.add(gasStations.group);

  // Real-time wind-animated 3D grass field across Grand Metro's grassy parks, verges & lawns
  const realtimeGrass = buildRealtimeGrassSystem(colliders);
  group.add(realtimeGrass.group);

  // Merge compiled Tokyo/Rio/Barcelona/Alps city colliders once multiCityNav data has loaded
  let multiCityCollidersMerged = false;
  const mergeMultiCityColliders = () => {
    if (multiCityCollidersMerged) return;
    const ext = getMultiCityColliders();
    if (ext.length === 0) return;
    multiCityCollidersMerged = true;
    for (const c of ext) {
      colliders.push(c);
    }
  };
  mergeMultiCityColliders();

  const loadedCities = new Set<string>();
  const cityNightGlowUniform = { value: 0 };
  const cityGlbRoots: Array<{ root: THREE.Object3D; cx: number; cz: number; maxDist: number }> = [];

  // Stream compiled multi-city GLBs (Tokyo Bay, Rio de Janeiro Coast, and Skyline Buildings)
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    const gltfLoader = new GLTFLoader();
    const tuneCityMaterial = (mat: THREE.Material, isSkyline = false) => {
      const m = mat as THREE.MeshStandardMaterial;
      m.side = THREE.DoubleSide;
      if (m.name && m.name.toLowerCase().includes('add')) {
        m.transparent = true;
        m.depthWrite = false;
        m.blending = THREE.AdditiveBlending;
      } else if (m.transparent) {
        m.depthWrite = false;
      }
      if (m.alphaTest > 0) {
        m.alphaTest = Math.min(m.alphaTest, 0.35);
      }
      if (m.map) {
        m.map.wrapS = THREE.RepeatWrapping;
        m.map.wrapT = THREE.RepeatWrapping;
        m.map.anisotropy = 8;
        m.map.needsUpdate = true;
      }
      if (m.isMeshStandardMaterial || (m as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial) {
        m.envMapIntensity = Math.min(m.envMapIntensity ?? 0.45, isSkyline ? 0.38 : 0.44);
        if (m.roughness < 0.52) m.roughness = isSkyline ? 0.68 : 0.6;
        if (m.metalness > 0.35) m.metalness = isSkyline ? 0.16 : 0.24;

        // Selective procedural night-window emissive illumination on vertical GLB city facades
        if (m.map && !m.transparent && !m.emissiveMap && !m.userData.nightWindowInjected) {
          m.userData.nightWindowInjected = true;
          const prevCompile = m.onBeforeCompile;
          m.onBeforeCompile = (shader, renderer) => {
            if (prevCompile) prevCompile(shader, renderer);
            shader.uniforms.uCityNightGlow = cityNightGlowUniform;
            shader.vertexShader =
              'varying vec3 vCityWorldPos;\nvarying vec3 vCityWorldNormal;\n' +
              shader.vertexShader.replace(
                '#include <project_vertex>',
                `#include <project_vertex>
                 #ifdef USE_INSTANCING
                   vCityWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
                   vCityWorldNormal = normalize((modelMatrix * instanceMatrix * vec4(objectNormal, 0.0)).xyz);
                 #else
                   vCityWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
                   vCityWorldNormal = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);
                 #endif`
              );
            shader.fragmentShader =
              'uniform float uCityNightGlow;\nvarying vec3 vCityWorldPos;\nvarying vec3 vCityWorldNormal;\n' +
              shader.fragmentShader.replace(
                '#include <emissivemap_fragment>',
                `#include <emissivemap_fragment>
                 float nightStrength = smoothstep(0.05, 0.72, clamp(uCityNightGlow, 0.0, 1.0));
                 if (nightStrength > 0.002 && vCityWorldPos.y > 4.2) {
                   float wallMask = 1.0 - smoothstep(0.14, 0.30, abs(vCityWorldNormal.y));
                   float isFoliage = step(diffuseColor.r * 1.15, diffuseColor.g) * step(diffuseColor.b * 1.10, diffuseColor.g);
                   float isBrightStone = smoothstep(0.68, 0.86, min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)));
                   float bayCoord = abs(vCityWorldNormal.x) > abs(vCityWorldNormal.z) ? vCityWorldPos.z : vCityWorldPos.x;
                   float floorIdx = floor(vCityWorldPos.y / 2.35);
                   float bayIdx = floor(bayCoord / 1.85);
                   float fx = fract(bayCoord / 1.85);
                   float fy = fract(vCityWorldPos.y / 2.35);
                   float paneMask = smoothstep(0.18, 0.28, fx) * (1.0 - smoothstep(0.72, 0.82, fx)) *
                                    smoothstep(0.22, 0.32, fy) * (1.0 - smoothstep(0.70, 0.80, fy));
                   float cellSeed = fract(sin(dot(vec2(mod(floorIdx, 96.0), mod(bayIdx, 96.0)), vec2(12.9898, 78.233))) * 43758.5453);
                   float isLit = step(0.58, cellSeed);
                   float toneMix = fract(cellSeed * 7.31);
                   vec3 winColor = mix(vec3(1.0, 0.76, 0.40), vec3(0.62, 0.86, 1.0), step(0.72, toneMix));
                   float luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
                   float glassBias = mix(0.32, 1.05, 1.0 - smoothstep(0.14, 0.50, luma));
                   float elevFade = smoothstep(4.2, 8.0, vCityWorldPos.y);
                   totalEmissiveRadiance += winColor * wallMask * (1.0 - isFoliage) * (1.0 - isBrightStone) * paneMask * isLit * glassBias * elevFade * nightStrength * 0.68;
                 }`
              );
          };
          const prevKey = m.customProgramCacheKey?.() ?? '';
          m.customProgramCacheKey = () => `${prevKey}|glb_night_win_v1`;
        }
      }
    };
    const applyCityMeshFlags = (rootObj: THREE.Object3D, isSkyline = false) => {
      rootObj.updateMatrixWorld(true);
      rootObj.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.computeBoundingSphere();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const hasAlpha = mats.some((mt) => mt && (mt.transparent || mt.alphaTest > 0));
          mesh.castShadow = !hasAlpha;
          mesh.receiveShadow = true;
          mats.forEach((mt) => mt && tuneCityMaterial(mt, isSkyline));
        }
      });
    };
    let startStreamingFn: () => void = () => {};
    let prioritizeCityFn: (
      city: 'tokyo' | 'rio' | 'barcelona' | 'alps' | 'skyline' | 'pacific'
    ) => void = () => {};

    type CityGlbKey = 'tokyo' | 'rio' | 'barcelona' | 'alps';
    const cityConfigs: Record<
      CityGlbKey,
      { url: string; name: string; cx: number; cz: number }
    > = {
      rio: { url: '/models/cities/rio_city.glb', name: 'rio_city_root', cx: 2350, cz: 0 },
      tokyo: { url: '/models/cities/tokyo_city.glb', name: 'tokyo_city_root', cx: -2800, cz: 0 },
      alps: { url: '/models/cities/alps_city.glb', name: 'alps_city_root', cx: 450, cz: -2950 },
      barcelona: {
        url: '/models/cities/barcelona_city.glb',
        name: 'barcelona_city_root',
        cx: 150,
        cz: 2750,
      },
    };
    const cityQueue: CityGlbKey[] = ['rio', 'tokyo', 'alps', 'barcelona'];
    const startedOrDoneCities = new Set<CityGlbKey>();
    let activeCityLoad = false;

    const loadNextCity = () => {
      if (activeCityLoad) return;
      while (cityQueue.length > 0) {
        const cityKey = cityQueue.shift()!;
        if (startedOrDoneCities.has(cityKey)) continue;
        startedOrDoneCities.add(cityKey);
        activeCityLoad = true;
        const cfg = cityConfigs[cityKey];
        gltfLoader.load(
          cfg.url,
          (gltf) => {
            gltf.scene.name = cfg.name;
            applyCityMeshFlags(gltf.scene, false);
            // Start hidden when outside initial visible horizon so D3D11 never hitches compiling 68MB external cities mid-drive in Grand Metro
            gltf.scene.visible = Math.hypot(cfg.cx, cfg.cz) < 1850;
            group.add(gltf.scene);
            cityGlbRoots.push({ root: gltf.scene, cx: cfg.cx, cz: cfg.cz, maxDist: 1850 });
            loadedCities.add(cityKey);
            onCityStreamed?.(cityKey);
            activeCityLoad = false;
            loadNextCity();
          },
          undefined,
          (err) => {
            console.error(`Failed to load city GLB ${cfg.url}:`, err);
            activeCityLoad = false;
            loadNextCity();
          }
        );
        return;
      }
    };

    let streamingStarted = false;
    startStreamingFn = () => {
      gasStations.startStreaming();
      if (streamingStarted) return;
      streamingStarted = true;

      // Stream lightweight Grand Metro landmarks first (1.7 MB + 4.9 MB) before sequential big city GLBs
      gltfLoader.load(
        '/models/cities/skyline_buildings.glb',
        (gltf) => {
          const templateMap = new Map<string, THREE.Object3D>();
          gltf.scene.traverse((obj) => {
            if (obj.name) {
              templateMap.set(obj.name, obj);
              templateMap.set(obj.name.replace(/_/g, ' '), obj);
            }
          });
          for (const sp of skylinePlacements) {
            const sanitized = THREE.PropertyBinding.sanitizeNodeName(sp.nodeName);
            const tpl = templateMap.get(sp.nodeName) ?? templateMap.get(sanitized);
            if (!tpl) {
              console.warn(`Skyline node missing in GLB: ${sp.nodeName}`);
              continue;
            }
            const clone = tpl.clone(true);
            clone.position.set(sp.x, getTerrainHeight(sp.x, sp.z) - 0.1, sp.z);
            clone.rotation.set(0, sp.yaw, 0);
            applyCityMeshFlags(clone, true);
            group.add(clone);
          }
          loadedCities.add('skyline');
          onCityStreamed?.('skyline');
        },
        undefined,
        (err) => console.error('Failed to load skyline_buildings.glb:', err)
      );

      // Load Sketchfab Landmark: Pacific Electric Lofts (with PBR Albedo + Normal + ORM maps)
      gltfLoader.load(
        '/models/sketchfab/pacific_electric_lofts.glb',
        (gltf) => {
          const box = new THREE.Box3().setFromObject(gltf.scene);
          const center = new THREE.Vector3();
          box.getCenter(center);
          const pivot = new THREE.Group();
          pivot.name = 'sketchfab_pacific_electric_lofts';
          gltf.scene.position.set(-center.x, -box.min.y, -center.z);
          pivot.add(gltf.scene);
          pivot.rotation.y = Math.PI * 0.5;
          pivot.position.set(-210, getTerrainHeight(-210, 832) - 0.1, 832);
          applyCityMeshFlags(pivot, true);
          pivot.visible = Math.hypot(-210, 832) < 1200;
          group.add(pivot);
          cityGlbRoots.push({ root: pivot, cx: -210, cz: 832, maxDist: 1200 });
          loadedCities.add('pacific');
          onCityStreamed?.('pacific');
        },
        undefined,
        (err) => console.error('Failed to load pacific_electric_lofts.glb:', err)
      );

      loadNextCity();
    };

    prioritizeCityFn = (cityKey) => {
      if (cityKey === 'tokyo' || cityKey === 'rio' || cityKey === 'barcelona' || cityKey === 'alps') {
        if (!startedOrDoneCities.has(cityKey)) {
          const idx = cityQueue.indexOf(cityKey);
          if (idx > 0) {
            cityQueue.splice(idx, 1);
            cityQueue.unshift(cityKey);
          }
        }
        startStreamingFn();
      }
    };

    if (!opts?.deferStream) {
      startStreamingFn();
    }
    var startStreamingRef: (() => void) | undefined = startStreamingFn;
    var prioritizeCityRef:
      | ((city: 'tokyo' | 'rio' | 'barcelona' | 'alps' | 'skyline' | 'pacific') => void)
      | undefined = prioritizeCityFn;
  } else {
    loadedCities.add('tokyo');
    loadedCities.add('rio');
    loadedCities.add('barcelona');
    loadedCities.add('alps');
    loadedCities.add('skyline');
    loadedCities.add('pacific');
  }

  // =========================================================================
  // 11. REAL-TIME WORLD UPDATE (Water, Traffic Lights, Ferris Wheel, Night Emissives)
  // =========================================================================
  return {
    group,
    colliders,
    stopBeaconRings,
    gasStations,
    mergeMultiCityColliders,
    syncStopElevations() {
      gbusStopSys.syncElevations();
      for (let i = 0; i < stopGroupList.length; i++) {
        const entry = stopGroupList[i];
        const sy = entry.stop.roadY ?? getSurfaceHeight(entry.stop.x, entry.stop.z);
        entry.group.position.y = sy;
        if (stopBayIm) {
          stopDummy.position.set(entry.stop.x, sy + 0.04, entry.stop.z);
          stopDummy.rotation.set(-Math.PI / 2, entry.stop.heading, 0, 'YXZ');
          stopDummy.scale.set(entry.stop.bayWidth, entry.stop.bayLength, 1);
          stopDummy.updateMatrix();
          stopBayIm.setMatrixAt(i, stopDummy.matrix);
        }
      }
      if (stopBayIm) stopBayIm.instanceMatrix.needsUpdate = true;
    },
    startStreaming() {
      startStreamingRef?.();
    },
    prioritizeCity(city) {
      prioritizeCityRef?.(city);
    },
    isCityReadyAt(x: number, z = 0) {
      if (x < -1900) return loadedCities.has('tokyo');
      if (x > 1600 && z < 1540) return loadedCities.has('rio');
      if (z > 1540) return loadedCities.has('barcelona');
      if (z < -1800) return loadedCities.has('alps');
      return true;
    },
    update(dt, elapsedSec, nightFactor, wetness = 0, focusX = 0, focusZ = 0) {
      // Animate multi-directional GLSL water ripples, coastal tint & nocturnal glint
      waterSys.update(elapsedSec, nightFactor, wetness);

      // Update architectural procedural building LED crowns, aviation beacons & distant sector culling
      buildingBuilder.update(elapsedSec, nightFactor, focusX, focusZ);
      cityNightGlowUniform.value = nightFactor;

      // Distance-cull heavy external city GLBs so unused million-triangle districts render zero draw calls
      for (let i = 0; i < cityGlbRoots.length; i++) {
        const cg = cityGlbRoots[i];
        const dx = cg.cx - focusX;
        const dz = cg.cz - focusZ;
        cg.root.visible = dx * dx + dz * dz < cg.maxDist * cg.maxDist;
      }

      // Rotate Ferris Wheel gently
      const rotor = ferrisWheelGroup.getObjectByName('ferris_rotor');
      if (rotor) {
        rotor.rotation.z = elapsedSec * 0.14;
      }

      // Rotate Lighthouse Beacon & update volumetric beam shader
      if (lighthouseRotor) {
        lighthouseRotor.rotation.y = elapsedSec * 0.95;
        const beamChild = lighthouseRotor.children[0] as THREE.Mesh | undefined;
        const beamMat = beamChild?.material as THREE.ShaderMaterial | undefined;
        if (beamMat?.uniforms) {
          beamMat.uniforms.uIntensity.value = THREE.MathUtils.lerp(0.18, 1.0, nightFactor);
          beamMat.uniforms.uWetness.value = wetness;
          beamMat.uniforms.uTime.value = elapsedSec;
        }
      }

      // Gentle harbor sailboat bobbing
      for (let i = 0; i < boats.length; i++) {
        boats[i].rotation.z = Math.sin(elapsedSec * 1.4 + i) * 0.04;
        boats[i].position.y = WATER_Y + 0.15 + Math.sin(elapsedSec * 1.7 + i * 2) * 0.12;
      }

      // Update Guayaquil Bus Traffic Light glow phases
      for (const tl of trafficLights) {
        const state = getIntersectionLightState(INTERSECTIONS[tl.intersectionIndex], elapsedSec);
        tl.nsRed.emissiveIntensity = state.ns === 'red' ? 4.2 : 0;
        tl.nsYellow.emissiveIntensity = state.ns === 'yellow' ? 4.2 : 0;
        tl.nsGreen.emissiveIntensity = state.ns === 'green' ? 4.2 : 0;

        tl.ewRed.emissiveIntensity = state.ew === 'red' ? 4.2 : 0;
        tl.ewYellow.emissiveIntensity = state.ew === 'yellow' ? 4.2 : 0;
        tl.ewGreen.emissiveIntensity = state.ew === 'green' ? 4.2 : 0;
      }

      // Update Building lit windows, stop/terminal trims & Highway Street Lights smoothly
      const windowGlow = nightFactor > 0.04 ? THREE.MathUtils.smoothstep(nightFactor, 0.04, 0.72) * 1.68 : 0.0;
      facadeMaterials.skyscraperGlass.emissiveIntensity = windowGlow;
      facadeMaterials.skyscraperModern.emissiveIntensity = windowGlow * 0.96;
      facadeMaterials.heritageBrick.emissiveIntensity = windowGlow * 0.92;
      facadeMaterials.suburbanStucco.emissiveIntensity = windowGlow * 0.88;
      facadeMaterials.commercialMall.emissiveIntensity = windowGlow * 1.18;
      facadeMaterials.storefront.emissiveIntensity =
        nightFactor > 0.03 ? THREE.MathUtils.smoothstep(nightFactor, 0.03, 0.65) * 1.55 : 0.0;

      for (const entry of nightGlowMats) {
        entry.mat.emissiveIntensity = THREE.MathUtils.lerp(entry.day, entry.night, nightFactor);
      }
      gbusStopSys.update(nightFactor);

      streetLights.update(dt, elapsedSec, nightFactor, wetness, focusX, focusZ);
      streetProps.update(nightFactor, wetness, focusX, focusZ);
      collectionPacks.update(dt, elapsedSec, nightFactor, focusX, focusZ);
      realtimeGrass.update(elapsedSec, nightFactor, wetness, focusX, focusZ);
    },
  };
}
