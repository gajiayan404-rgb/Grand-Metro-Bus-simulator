import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxCollider } from '../types/game';
import { getTerrainHeight, WATER_Y } from './elevation';

export type BuildingStyle =
  | 'skyscraperGlass'
  | 'skyscraperModern'
  | 'heritageBrick'
  | 'suburbanStucco'
  | 'commercialMall';

export interface BuildingFacadeMaterials {
  skyscraperGlass: THREE.MeshStandardMaterial;
  skyscraperModern: THREE.MeshStandardMaterial;
  heritageBrick: THREE.MeshStandardMaterial;
  suburbanStucco: THREE.MeshStandardMaterial;
  commercialMall: THREE.MeshStandardMaterial;
  storefront: THREE.MeshStandardMaterial;
}

export interface ProceduralBuildingBuilder {
  placeBuilding: (
    x: number,
    z: number,
    w: number,
    d: number,
    h: number,
    style: BuildingStyle,
    pitchedRoof?: boolean,
    steppedCrown?: boolean
  ) => void;
  finalize: () => void;
  update: (elapsedSec: number, nightFactor: number, focusX?: number, focusZ?: number) => void;
}

interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  ry?: number;
  color?: THREE.Color;
}

function buildInstancedPool(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  transforms: InstanceTransform[],
  castShadow: boolean,
  receiveShadow: boolean
): THREE.InstancedMesh | null {
  if (transforms.length === 0) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.ry ?? 0, 0);
    dummy.scale.set(t.sx, t.sy, t.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (t.color) {
      mesh.setColorAt(i, t.color);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function createSideWallBoxPart(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  divX: number,
  divY: number
): { sideGeo: THREE.BufferGeometry; topGeo: THREE.BufferGeometry } {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;
  const tileY = Math.max(1, Math.round(h / divY));
  const tileX = Math.max(1, Math.round(w / divX));
  const tileZ = Math.max(1, Math.round(d / divX));

  // Build 4 exterior vertical walls as clean non-indexed triangles (skipping invisible bottom & roof caps)
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    n: [number, number, number],
    uMax: number,
    vMax: number
  ) => {
    positions.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3);
    for (let k = 0; k < 6; k++) normals.push(...n);
    uvs.push(0, vMax, 0, 0, uMax, 0, 0, vMax, uMax, 0, uMax, vMax);
  };

  // +X
  pushQuad([x + hw, y + hh, z + hd], [x + hw, y - hh, z + hd], [x + hw, y - hh, z - hd], [x + hw, y + hh, z - hd], [1, 0, 0], tileZ, tileY);
  // -X
  pushQuad([x - hw, y + hh, z - hd], [x - hw, y - hh, z - hd], [x - hw, y - hh, z + hd], [x - hw, y + hh, z + hd], [-1, 0, 0], tileZ, tileY);
  // +Z
  pushQuad([x - hw, y + hh, z + hd], [x - hw, y - hh, z + hd], [x + hw, y - hh, z + hd], [x + hw, y + hh, z + hd], [0, 0, 1], tileX, tileY);
  // -Z
  pushQuad([x + hw, y + hh, z - hd], [x + hw, y - hh, z - hd], [x - hw, y - hh, z - hd], [x - hw, y + hh, z - hd], [0, 0, -1], tileX, tileY);

  const sideGeo = new THREE.BufferGeometry();
  sideGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  sideGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  sideGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));

  // +Y Roof Cap plane
  const topPos = new Float32Array([
    x - hw, y + hh, z - hd,
    x - hw, y + hh, z + hd,
    x + hw, y + hh, z + hd,
    x - hw, y + hh, z - hd,
    x + hw, y + hh, z + hd,
    x + hw, y + hh, z - hd,
  ]);
  const topNorm = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]);
  const topUv = new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 1, 0, 1, 1]);
  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.BufferAttribute(topPos, 3));
  topGeo.setAttribute('normal', new THREE.BufferAttribute(topNorm, 3));
  topGeo.setAttribute('uv', new THREE.BufferAttribute(topUv, 2));

  return { sideGeo, topGeo };
}

/**
 * Procedural 3D Architectural Building System.
 * Renders multi-tiered podiums, corner & mid-bay structural pilasters, mechanical louver belts,
 * retail canopies/awnings, stepped rooftop cornices, HVAC penthouses, hip roofs, spires,
 * glowing night crown strips, and blinking aviation beacons via spatially chunked merged facade
 * meshes + batched InstancedMesh pools for minimal GPU draw calls & maximum frame pacing.
 */
export function createProceduralBuildingBuilder(
  group: THREE.Group,
  colliders: BoxCollider[],
  facadeMaterials: BuildingFacadeMaterials,
  isBlocked: (x: number, z: number, radius: number) => boolean,
  rand: () => number
): ProceduralBuildingBuilder {
  const roofMat = new THREE.MeshStandardMaterial({ color: '#2b3442', roughness: 0.86, metalness: 0.08 });
  const pilasterMat = new THREE.MeshStandardMaterial({ color: '#1e2736', roughness: 0.56, metalness: 0.42 });
  const corniceMat = new THREE.MeshStandardMaterial({ color: '#94a3b8', roughness: 0.72, metalness: 0.18 });
  const mechanicalMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.62, metalness: 0.34 });
  const terracottaRoofMat = new THREE.MeshStandardMaterial({ color: '#9a3412', roughness: 0.82 });
  const slateRoofMat = new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.78 });
  const awningMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.68, metalness: 0.08 });
  const crownLedMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#ffffff',
    emissiveIntensity: 0.08,
    roughness: 0.22,
  });
  crownLedMat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       #if defined( USE_COLOR )
         totalEmissiveRadiance *= vColor;
       #elif defined( USE_COLOR_ALPHA )
         totalEmissiveRadiance *= vColor.rgb;
       #endif`
    );
  };
  crownLedMat.customProgramCacheKey = () => 'procedural_crown_led_v1';

  const beaconMat = new THREE.MeshStandardMaterial({
    color: '#dc2626',
    emissive: '#ff1e1e',
    emissiveIntensity: 0.2,
    roughness: 0.2,
  });

  // Spatial grid buckets (420m sectors) for merged facade walls & flat roof caps -> fast frustum & distance culling
  type FacadeKey = BuildingStyle | 'storefront';
  const sectorWallBuckets = new Map<string, Map<FacadeKey, THREE.BufferGeometry[]>>();
  const sectorRoofBuckets = new Map<string, THREE.BufferGeometry[]>();
  const sectorVisibilityList: Array<{ mesh: THREE.Mesh; cx: number; cz: number }> = [];

  const addBoxVolume = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    style: FacadeKey,
    divX: number,
    divY: number
  ) => {
    const sectorKey = `${Math.floor(x / 420)}_${Math.floor(z / 420)}`;
    const { sideGeo, topGeo } = createSideWallBoxPart(x, y, z, w, h, d, divX, divY);
    let matMap = sectorWallBuckets.get(sectorKey);
    if (!matMap) {
      matMap = new Map();
      sectorWallBuckets.set(sectorKey, matMap);
    }
    let list = matMap.get(style);
    if (!list) {
      list = [];
      matMap.set(style, list);
    }
    list.push(sideGeo);

    let roofList = sectorRoofBuckets.get(sectorKey);
    if (!roofList) {
      roofList = [];
      sectorRoofBuckets.set(sectorKey, roofList);
    }
    roofList.push(topGeo);
  };

  const pilasterInstances: InstanceTransform[] = [];
  const beltInstances: InstanceTransform[] = [];
  const corniceInstances: InstanceTransform[] = [];
  const awningInstances: InstanceTransform[] = [];
  const hvacInstances: InstanceTransform[] = [];
  const spireInstances: InstanceTransform[] = [];
  const crownLedInstances: InstanceTransform[] = [];
  const beaconInstances: InstanceTransform[] = [];
  const terracottaConeInstances: InstanceTransform[] = [];
  const slateConeInstances: InstanceTransform[] = [];

  const awningPalette = [
    new THREE.Color('#7f1d1d'),
    new THREE.Color('#14532d'),
    new THREE.Color('#1e3a8a'),
    new THREE.Color('#78350f'),
  ];
  const crownLedPalette = [
    new THREE.Color('#38bdf8'),
    new THREE.Color('#fbbf24'),
    new THREE.Color('#22d3ee'),
    new THREE.Color('#34d399'),
    new THREE.Color('#a78bfa'),
  ];

  let finalized = false;

  return {
    placeBuilding(x, z, w, d, h, style, pitchedRoof = false, steppedCrown = false) {
      if (isBlocked(x, z, Math.max(w, d) * 0.5 + 8.5)) return;
      const baseY = getTerrainHeight(x, z);
      if (baseY < WATER_Y + 0.5) return;

      addBoxVolume(x, baseY + h * 0.5 - 0.1, z, w, h, d, style, 24, 26);

      const isTallUrban = style === 'skyscraperGlass' || style === 'skyscraperModern';
      const isHeritage = style === 'heritageBrick';
      const isMall = style === 'commercialMall';

      // 1. Ground-Floor Architectural Lobby Podium & Storefront Awning Canopy
      if (h >= 13 && (isTallUrban || isHeritage || isMall)) {
        const podiumH = isTallUrban ? 4.8 : 4.2;
        addBoxVolume(x, baseY + podiumH * 0.5 - 0.1, z, w + 0.9, podiumH, d + 0.9, 'storefront', 14, 6);

        corniceInstances.push({
          x,
          y: baseY + podiumH - 0.02,
          z,
          sx: w + 1.35,
          sy: 0.42,
          sz: d + 1.35,
        });

        if (isHeritage || isMall || rand() < 0.7) {
          const awnCol = isHeritage
            ? awningPalette[Math.floor(rand() * awningPalette.length)]
            : new THREE.Color('#1e293b');
          awningInstances.push({
            x,
            y: baseY + podiumH - 0.75,
            z,
            sx: w + 2.6,
            sy: 0.28,
            sz: d + 2.6,
            color: awnCol,
          });
        }
      }

      // 2. Sculpted Corner & Mid-Bay Structural Pilaster Fins on Urban Towers
      if (isTallUrban || (isHeritage && h >= 18)) {
        const finW = Math.min(1.5, Math.max(0.75, Math.min(w, d) * 0.055));
        const finH = h - 0.2;
        const hx = w * 0.5 - finW * 0.25;
        const hz = d * 0.5 - finW * 0.25;
        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            pilasterInstances.push({
              x: x + sx * hx,
              y: baseY + finH * 0.5 - 0.05,
              z: z + sz * hz,
              sx: finW,
              sy: finH,
              sz: finW,
            });
          }
        }
        if (w >= 27) {
          for (const sz of [-1, 1]) {
            pilasterInstances.push({
              x,
              y: baseY + finH * 0.5 - 0.05,
              z: z + sz * (d * 0.5 + 0.12),
              sx: finW * 0.85,
              sy: finH,
              sz: finW * 0.55,
            });
          }
        }
        if (d >= 27) {
          for (const sx of [-1, 1]) {
            pilasterInstances.push({
              x: x + sx * (w * 0.5 + 0.12),
              y: baseY + finH * 0.5 - 0.05,
              z,
              sx: finW * 0.55,
              sy: finH,
              sz: finW * 0.85,
            });
          }
        }
      }

      // 3. Mid-Rise Mechanical Louver Band on Tall Buildings
      if (isTallUrban && h >= 36) {
        beltInstances.push({
          x,
          y: baseY + h * 0.56,
          z,
          sx: w + 0.5,
          sy: 1.4,
          sz: d + 0.5,
        });
      }

      // 4. Rooftop Stepped Crown Tier + Illuminated LED Crown Trim + Mechanical Penthouse + Spire
      let topY = baseY + h - 0.1;
      if (steppedCrown && h > 34) {
        const tierW = w * 0.7;
        const tierD = d * 0.7;
        const tierH = Math.min(18, h * 0.22);
        addBoxVolume(x, topY + tierH * 0.5, z, tierW, tierH, tierD, style, 22, 24);

        const ledColor = crownLedPalette[Math.floor(rand() * crownLedPalette.length)];
        crownLedInstances.push({
          x,
          y: topY + 0.35,
          z,
          sx: w + 0.36,
          sy: 0.52,
          sz: d + 0.36,
          color: ledColor,
        });

        topY += tierH;

        crownLedInstances.push({
          x,
          y: topY + 0.28,
          z,
          sx: tierW + 0.34,
          sy: 0.45,
          sz: tierD + 0.34,
          color: ledColor,
        });

        hvacInstances.push({
          x: x - tierW * 0.14,
          y: topY + 1.4,
          z: z + tierD * 0.1,
          sx: tierW * 0.36,
          sy: 2.8,
          sz: tierD * 0.32,
        });

        if (h > 56) {
          const spireH = 9.5 + rand() * 5.0;
          spireInstances.push({
            x,
            y: topY + spireH * 0.5,
            z,
            sx: 0.52,
            sy: spireH,
            sz: 0.52,
          });
          beaconInstances.push({
            x,
            y: topY + spireH + 0.35,
            z,
            sx: 0.48,
            sy: 0.48,
            sz: 0.48,
          });
        }
      } else if (pitchedRoof) {
        corniceInstances.push({
          x,
          y: topY + 0.15,
          z,
          sx: w + 1.1,
          sy: 0.38,
          sz: d + 1.1,
        });
        const roofConeH = style === 'suburbanStucco' ? 3.8 : 4.4;
        const targetPool = style === 'suburbanStucco' && rand() < 0.38 ? slateConeInstances : terracottaConeInstances;
        targetPool.push({
          x,
          y: topY + roofConeH * 0.5,
          z,
          sx: w + 1.0,
          sy: roofConeH,
          sz: d + 1.0,
          ry: Math.PI / 4,
        });

        hvacInstances.push({
          x: x + w * 0.22,
          y: topY + roofConeH * 0.58,
          z: z - d * 0.18,
          sx: 1.1,
          sy: roofConeH * 0.5,
          sz: 1.1,
        });
      } else {
        corniceInstances.push({
          x,
          y: topY + 0.22,
          z,
          sx: w + 0.75,
          sy: 0.5,
          sz: d + 0.75,
        });
        if (isMall || h >= 18) {
          crownLedInstances.push({
            x,
            y: topY + 0.12,
            z,
            sx: w + 0.25,
            sy: 0.36,
            sz: d + 0.25,
            color: crownLedPalette[Math.floor(rand() * crownLedPalette.length)],
          });
        }
        hvacInstances.push({
          x: x + w * 0.16,
          y: topY + 1.05,
          z: z - d * 0.15,
          sx: Math.min(5.2, w * 0.24),
          sy: 2.1,
          sz: Math.min(4.6, d * 0.24),
        });
      }

      colliders.push({
        minX: x - w * 0.5,
        maxX: x + w * 0.5,
        minZ: z - d * 0.5,
        maxZ: z + d * 0.5,
        maxY: baseY + h,
        kind: 'building',
      });
    },

    finalize() {
      if (finalized) return;
      finalized = true;

      for (const [secKey, matMap] of sectorWallBuckets) {
        const [sxStr, szStr] = secKey.split('_');
        const cx = (Number(sxStr) + 0.5) * 420;
        const cz = (Number(szStr) + 0.5) * 420;
        for (const [styleKey, geos] of matMap) {
          if (geos.length === 0) continue;
          const merged = mergeGeometries(geos, false);
          for (const g of geos) g.dispose();
          const mesh = new THREE.Mesh(merged, facadeMaterials[styleKey]);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          group.add(mesh);
          sectorVisibilityList.push({ mesh, cx, cz });
        }
      }
      sectorWallBuckets.clear();

      for (const [secKey, rGeos] of sectorRoofBuckets) {
        if (rGeos.length === 0) continue;
        const [sxStr, szStr] = secKey.split('_');
        const cx = (Number(sxStr) + 0.5) * 420;
        const cz = (Number(szStr) + 0.5) * 420;
        const merged = mergeGeometries(rGeos, false);
        for (const g of rGeos) g.dispose();
        const mesh = new THREE.Mesh(merged, roofMat);
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        group.add(mesh);
        sectorVisibilityList.push({ mesh, cx, cz });
      }
      sectorRoofBuckets.clear();

      const boxGeo = new THREE.BoxGeometry(1, 1, 1);
      const unitHipGeo = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4);
      const spireGeo = new THREE.CylinderGeometry(0.18, 0.72, 1, 6);
      const beaconGeo = new THREE.SphereGeometry(1, 6, 6);

      const pools = [
        buildInstancedPool(boxGeo, pilasterMat, pilasterInstances, false, true),
        buildInstancedPool(boxGeo, pilasterMat, beltInstances, false, true),
        buildInstancedPool(boxGeo, corniceMat, corniceInstances, false, true),
        buildInstancedPool(boxGeo, awningMat, awningInstances, false, true),
        buildInstancedPool(boxGeo, mechanicalMat, hvacInstances, false, true),
        buildInstancedPool(unitHipGeo, terracottaRoofMat, terracottaConeInstances, true, false),
        buildInstancedPool(unitHipGeo, slateRoofMat, slateConeInstances, true, false),
        buildInstancedPool(spireGeo, corniceMat, spireInstances, false, false),
        buildInstancedPool(boxGeo, crownLedMat, crownLedInstances, false, false),
        buildInstancedPool(beaconGeo, beaconMat, beaconInstances, false, false),
      ];
      for (const p of pools) {
        if (p) group.add(p);
      }
    },

    update(elapsedSec: number, nightFactor: number, focusX?: number, focusZ?: number) {
      crownLedMat.emissiveIntensity = THREE.MathUtils.lerp(0.08, 1.85, nightFactor);
      const pulse = 0.55 + 0.45 * Math.sin(elapsedSec * 3.1);
      beaconMat.emissiveIntensity = THREE.MathUtils.lerp(0.35, 3.2, nightFactor) * pulse;
      if (focusX !== undefined && focusZ !== undefined) {
        const maxSq = 1050 * 1050;
        for (let i = 0; i < sectorVisibilityList.length; i++) {
          const s = sectorVisibilityList[i];
          const dx = s.cx - focusX;
          const dz = s.cz - focusZ;
          s.mesh.visible = dx * dx + dz * dz < maxSq;
        }
      }
    },
  };
}
