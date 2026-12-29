import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BusStopDef } from '../types/game';
import { getSurfaceHeight, pointToSegmentDistSq } from './elevation';
import { ROAD_SEGMENTS } from './roadNetwork';

const GLB_URL = '/models/props/gbus_stop.glb';
const TEX_DIR = '/models/gbus_stop/textures';

interface TexManifestEntry {
  map?: string;
  roughnessMap?: string;
  roughnessScalar?: number;
  metalnessMap?: string;
  metalnessScalar?: number;
  normalMap?: string;
}

export interface GBusStopSystemRefs {
  group: THREE.Group;
  syncElevations: () => void;
  update: (nightFactor: number) => void;
}

export interface GBusStopPlacement {
  stop: BusStopDef;
  curbOffset: number;
  baseY: number;
  scaleX: number;
  scaleYZ: number;
  hasSidewalk: boolean;
}

export function computeGBusStopPlacement(stop: BusStopDef): GBusStopPlacement {
  const sinH = Math.sin(stop.heading);
  const cosH = Math.cos(stop.heading);
  const roadBaseY = stop.roadY ?? getSurfaceHeight(stop.x, stop.z);

  let hasSidewalk = false;
  let nearestRoadHalfW = 7.5;
  let stopSideOffset = 6.0;

  if (!stop.district || ['downtown', 'oldtown', 'central_park', 'suburbs', 'harbor'].includes(stop.district)) {
    let bestDistSq = Infinity;
    for (const r of ROAD_SEGMENTS) {
      if (r.isExternalCity) continue;
      for (let i = 0; i < r.points.length - 1; i++) {
        const res = pointToSegmentDistSq({ x: stop.x, z: stop.z }, r.points[i], r.points[i + 1]);
        if (res.distSq < bestDistSq) {
          bestDistSq = res.distSq;
          hasSidewalk = r.hasSidewalks;
          nearestRoadHalfW = r.width * 0.5;
          stopSideOffset = Math.sqrt(res.distSq);
        }
      }
    }
  }

  // Sidewalk inner edge distance on -X curb side from stop center
  const computedCurbEdge = hasSidewalk ? -(nearestRoadHalfW - stopSideOffset) : -2.2;
  let curbOffset = hasSidewalk ? Math.min(-2.7, computedCurbEdge - 0.55) : -2.42;
  let scaleX = 1.0;
  let scaleYZ = 1.0;

  if (stop.id === 'stop_central_hub') {
    curbOffset = -2.75;
  } else if (stop.id === 'stop_tokyo_shuto') {
    curbOffset = -2.35;
  } else if (stop.id === 'stop_barc_olympic') {
    // Tight viaduct guardrail ledge (4.70m from bay center): nestle pad cleanly inside ledge
    curbOffset = -1.68;
    scaleX = 0.83;
    scaleYZ = 0.88;
  }

  let baseY =
    stop.id === 'stop_central_hub'
      ? roadBaseY + 0.185
      : hasSidewalk
        ? roadBaseY + 0.145
        : roadBaseY + 0.04;
  if (!hasSidewalk) {
    // On terrain/mountain shoulders, clamp gently so back glass never sinks nor front pad floats
    const backX = stop.x + (curbOffset - 2.1 * scaleX) * cosH;
    const backZ = stop.z - (curbOffset - 2.1 * scaleX) * sinH;
    const backY = getSurfaceHeight(backX, backZ);
    if (Math.abs(backY - roadBaseY) < 0.85) {
      baseY = Math.max(roadBaseY + 0.03, Math.min(roadBaseY + 0.28, (roadBaseY + backY) * 0.5 + 0.04));
    }
  }

  return { stop, curbOffset, baseY, scaleX, scaleYZ, hasSidewalk };
}

/**
 * Loads the normalized GBus Stop model + optimized WebP PBR maps and renders
 * all world bus stops cleanly via shared per-part GPU InstancedMeshes.
 */
export function buildGBusStopSystem(stops: BusStopDef[]): GBusStopSystemRefs {
  const group = new THREE.Group();
  group.name = 'gbus_stop_instanced_system';

  const placements = stops.map(computeGBusStopPlacement);
  const dummy = new THREE.Object3D();

  const buildMatrixForStop = (pl: GBusStopPlacement): THREE.Matrix4 => {
    const { stop, curbOffset, baseY, scaleX, scaleYZ } = pl;
    if (stop.id === 'stop_central_hub') {
      dummy.position.set(stop.x, -40, stop.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(0.0001);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    }
    const sinH = Math.sin(stop.heading);
    const cosH = Math.cos(stop.heading);
    dummy.position.set(stop.x + curbOffset * cosH, baseY, stop.z - curbOffset * sinH);
    dummy.rotation.set(0, stop.heading, 0, 'YXZ');
    dummy.scale.set(scaleX, scaleYZ, scaleYZ);
    dummy.updateMatrix();
    return dummy.matrix.clone();
  };

  const baseMatrices = placements.map(buildMatrixForStop);
  const instMeshes: THREE.InstancedMesh[] = [];
  const nightTargets: Array<{ mat: THREE.MeshStandardMaterial; day: number; night: number }> = [];
  let disposed = false;

  const gltfLoader = new GLTFLoader();
  const texLoader = new THREE.TextureLoader();
  const texCache = new Map<string, Promise<THREE.Texture>>();

  const loadTex = (filename: string | undefined, isSrgb: boolean): Promise<THREE.Texture | null> => {
    if (!filename) return Promise.resolve(null);
    const key = `${filename}|${isSrgb ? 1 : 0}`;
    const cached = texCache.get(key);
    if (cached) return cached;
    const p = new Promise<THREE.Texture>((resolve, reject) => {
      texLoader.load(
        `${TEX_DIR}/${filename}`,
        (t) => {
          t.flipY = true;
          t.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = 4;
          t.needsUpdate = true;
          resolve(t);
        },
        undefined,
        reject
      );
    });
    texCache.set(key, p);
    return p;
  };

  const init = async () => {
    try {
      const [gltf, manifest] = await Promise.all([
        gltfLoader.loadAsync(GLB_URL),
        fetch(`${TEX_DIR}/manifest.json`).then((r) => r.json()) as Promise<Record<string, TexManifestEntry>>,
      ]);
      if (disposed) return;

      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          meshes.push(obj as THREE.Mesh);
        }
      });

      const partList = await Promise.all(
        meshes.map(async (srcMesh) => {
          const matName = srcMesh.name.replace('part_', '');
          if (matName === 'soil_bed') {
            const mat = new THREE.MeshStandardMaterial({
              color: '#3b2d22',
              roughness: 0.95,
              metalness: 0.0,
            });
            return { geo: srcMesh.geometry, mat, isGlass: false, isCutout: false };
          }

          const ent = manifest[matName] || {};
          const [map, roughnessMap, metalnessMap, normalMap] = await Promise.all([
            loadTex(ent.map, true),
            loadTex(ent.roughnessMap, false),
            loadTex(ent.metalnessMap, false),
            loadTex(ent.normalMap, false),
          ]);

          const isGlass = matName === 'lambert7SG';
          const isCutout = matName === 'Fence1' || matName === 'grass1';
          const isCeilingLight = matName === 'lambert16SG';
          const isSystemLed = matName === 'lambert9SG';
          const isSignBacklit = matName === 'lambert14SG' || matName === 'lambert13SG' || matName === 'machine1';

          if (isGlass) {
            const mat = new THREE.MeshPhysicalMaterial({
              map,
              roughness: 0.1,
              metalness: 0.2,
              clearcoat: 1.0,
              clearcoatRoughness: 0.06,
              envMapIntensity: 2.1,
              transparent: true,
              depthWrite: false,
              side: THREE.DoubleSide,
            });
            return { geo: srcMesh.geometry, mat, isGlass: true, isCutout: false };
          }

          const metalVal =
            metalnessMap != null
              ? 1.0
              : Math.min(0.75, ent.metalnessScalar ?? 0.1);
          const roughVal =
            roughnessMap != null
              ? 1.0
              : Math.max(0.18, ent.roughnessScalar ?? 0.65);

          const mat = new THREE.MeshStandardMaterial({
            map,
            roughnessMap,
            roughness: roughVal,
            metalnessMap,
            metalness: metalVal,
            normalMap,
            envMapIntensity: metalVal > 0.5 ? 1.35 : 0.9,
            alphaTest: isCutout ? 0.22 : 0,
            side: isCutout ? THREE.DoubleSide : THREE.FrontSide,
          });

          if (isCeilingLight || isSystemLed || isSignBacklit) {
            mat.emissive = new THREE.Color('#ffffff');
            mat.emissiveMap = map;
            mat.emissiveIntensity = isCeilingLight ? 0.14 : isSystemLed ? 0.22 : 0.0;
            nightTargets.push({
              mat,
              day: isCeilingLight ? 0.14 : isSystemLed ? 0.22 : 0.0,
              night: isCeilingLight ? 2.8 : isSystemLed ? 1.25 : 0.55,
            });
          }

          return { geo: srcMesh.geometry, mat, isGlass: false, isCutout };
        })
      );

      if (disposed) return;

      // Render opaque solids & alphaTest cutouts before transparent shelter glass
      partList.sort((a, b) => Number(a.isGlass) - Number(b.isGlass));

      for (const part of partList) {
        const matKey = part.mat.name || '';
        const noShadow =
          part.isGlass ||
          part.isCutout ||
          matKey === 'lambert3SG' ||
          matKey === 'lambert15SG' ||
          matKey === 'soil_bed';
        const im = new THREE.InstancedMesh(part.geo, part.mat, baseMatrices.length);
        im.castShadow = !noShadow;
        im.receiveShadow = !part.isGlass;
        im.frustumCulled = false;
        if (part.isGlass) im.renderOrder = 2;
        for (let i = 0; i < baseMatrices.length; i++) {
          im.setMatrixAt(i, baseMatrices[i]);
        }
        im.instanceMatrix.needsUpdate = true;
        group.add(im);
        instMeshes.push(im);
      }
    } catch (err) {
      console.error('Failed loading GBus Stop GLB:', err);
    }
  };

  void init();

  return {
    group,
    syncElevations() {
      for (let i = 0; i < stops.length; i++) {
        const nextPl = computeGBusStopPlacement(stops[i]);
        baseMatrices[i] = buildMatrixForStop(nextPl);
      }
      for (const im of instMeshes) {
        for (let i = 0; i < baseMatrices.length; i++) {
          im.setMatrixAt(i, baseMatrices[i]);
        }
        im.instanceMatrix.needsUpdate = true;
      }
    },
    update(nightFactor: number) {
      for (let i = 0; i < nightTargets.length; i++) {
        const nt = nightTargets[i];
        nt.mat.emissiveIntensity = THREE.MathUtils.lerp(nt.day, nt.night, nightFactor);
      }
    },
  };
}
