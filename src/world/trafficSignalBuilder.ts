import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBusSignalLensTexture } from '../graphics/textures';

export interface SignalLensSet {
  rMat: THREE.MeshStandardMaterial;
  yMat: THREE.MeshStandardMaterial;
  gMat: THREE.MeshStandardMaterial;
}

export interface SignalSharedAssets {
  poleMat: THREE.MeshStandardMaterial;
  orangeHousingMat: THREE.MeshStandardMaterial;
  blackInnerVisorMat: THREE.MeshStandardMaterial;
  backplateMat: THREE.MeshStandardMaterial;
  whiteBorderMat: THREE.MeshStandardMaterial;
  redLensTex: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
  amberLensTex: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
  greenLensTex: { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture };
}

function toNonIndexedPart(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) {
    out.setAttribute(
      'uv',
      new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2)
    );
  }
  return out;
}

function mergeStaticParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map(toNonIndexedPart);
  const merged = mergeGeometries(normalized, false);
  for (const p of normalized) p.dispose();
  return merged;
}

export interface MastPlacement {
  lenses: SignalLensSet;
  px: number;
  py: number;
  pz: number;
  rotY: number;
}

interface MastTemplateGeometries {
  poleGeo: THREE.BufferGeometry;
  orangeGeo: THREE.BufferGeometry;
  blackVisorGeo: THREE.BufferGeometry;
  whiteBorderGeo: THREE.BufferGeometry;
  redLensGeo: THREE.BufferGeometry;
  yellowLensGeo: THREE.BufferGeometry;
  greenLensGeo: THREE.BufferGeometry;
}

let cachedMastTemplates: MastTemplateGeometries | null = null;

function appendSignalUnitParts(
  withBackplate: boolean,
  scale: number,
  ox: number,
  oy: number,
  oz: number,
  orangeParts: THREE.BufferGeometry[],
  blackParts: THREE.BufferGeometry[],
  whiteParts: THREE.BufferGeometry[],
  redParts: THREE.BufferGeometry[],
  yellowParts: THREE.BufferGeometry[],
  greenParts: THREE.BufferGeometry[]
): void {
  const pods: Array<[number, number, number, number, number, THREE.BufferGeometry[]]> = [
    [0.52, 0.56, 0.54, 0.215, 0.34, redParts],
    [0.02, 0.48, 0.45, 0.165, 0.28, yellowParts],
    [-0.45, 0.48, 0.45, 0.165, 0.28, greenParts],
  ];
  const boxDepth = 0.28;
  const xform = (g: THREE.BufferGeometry) => {
    g.scale(scale, scale, scale);
    g.translate(ox, oy, oz);
    return g;
  };

  if (withBackplate) {
    whiteParts.push(xform(new THREE.BoxGeometry(0.84, 1.72, 0.04)));
    blackParts.push(xform(new THREE.BoxGeometry(0.75, 1.63, 0.052)));
  }

  for (const [py, bw, bh, rad, visorLen, lensList] of pods) {
    const pod = new THREE.BoxGeometry(bw, bh, boxDepth);
    pod.translate(0, py, 0);
    orangeParts.push(xform(pod));

    for (const sx of [-1, 1]) {
      for (const dy of [-0.12, 0.12]) {
        const lug = new THREE.BoxGeometry(0.055, 0.065, 0.11);
        lug.translate(sx * (bw * 0.5 + 0.022), py + dy, 0.02);
        orangeParts.push(xform(lug));
      }
    }

    const faceZ = boxDepth * 0.5 + 0.005;
    for (const dir of [1, -1]) {
      const m = new THREE.Matrix4();
      if (dir < 0) m.makeRotationY(Math.PI);

      const lens = new THREE.CircleGeometry(rad, 14);
      lens.translate(0, 0, faceZ);
      lens.applyMatrix4(m);
      lens.translate(0, py, 0);
      lensList.push(xform(lens));

      const visorOuter = new THREE.CylinderGeometry(
        rad * 1.04,
        rad * 1.06,
        visorLen,
        12,
        1,
        true,
        Math.PI * 0.25,
        Math.PI * 1.5
      );
      visorOuter.rotateX(Math.PI / 2);
      visorOuter.translate(0, 0, faceZ + visorLen * 0.5);
      visorOuter.applyMatrix4(m);
      visorOuter.translate(0, py, 0);
      orangeParts.push(xform(visorOuter));

      const visorInner = new THREE.CylinderGeometry(
        rad * 0.99,
        rad * 1.01,
        visorLen,
        12,
        1,
        true,
        Math.PI * 0.25,
        Math.PI * 1.5
      );
      visorInner.rotateX(Math.PI / 2);
      visorInner.translate(0, 0, faceZ + visorLen * 0.5);
      visorInner.applyMatrix4(m);
      visorInner.translate(0, py, 0);
      blackParts.push(xform(visorInner));
    }
  }
}

function getMastTemplateGeometries(): MastTemplateGeometries {
  if (cachedMastTemplates) return cachedMastTemplates;

  const poleParts: THREE.BufferGeometry[] = [];
  const flange = new THREE.CylinderGeometry(0.28, 0.32, 0.18, 8);
  flange.translate(0, 0.09, 0);
  poleParts.push(flange);

  const vPole = new THREE.CylinderGeometry(0.14, 0.18, 6.2, 8);
  vPole.translate(0, 3.1, 0);
  poleParts.push(vPole);

  const arm = new THREE.BoxGeometry(3.8, 0.16, 0.16);
  arm.translate(1.75, 5.9, 0);
  poleParts.push(arm);

  const orangeParts: THREE.BufferGeometry[] = [];
  const blackParts: THREE.BufferGeometry[] = [];
  const whiteParts: THREE.BufferGeometry[] = [];
  const redParts: THREE.BufferGeometry[] = [];
  const yellowParts: THREE.BufferGeometry[] = [];
  const greenParts: THREE.BufferGeometry[] = [];

  appendSignalUnitParts(true, 1.08, 2.8, 5.45, 0, orangeParts, blackParts, whiteParts, redParts, yellowParts, greenParts);
  appendSignalUnitParts(false, 0.88, 0.38, 3.05, 0, orangeParts, blackParts, whiteParts, redParts, yellowParts, greenParts);

  cachedMastTemplates = {
    poleGeo: mergeStaticParts(poleParts),
    orangeGeo: mergeStaticParts(orangeParts),
    blackVisorGeo: mergeStaticParts(blackParts),
    whiteBorderGeo: mergeStaticParts(whiteParts),
    redLensGeo: mergeStaticParts(redParts),
    yellowLensGeo: mergeStaticParts(yellowParts),
    greenLensGeo: mergeStaticParts(greenParts),
  };
  return cachedMastTemplates;
}

export function createSignalSharedAssets(): SignalSharedAssets {
  return {
    poleMat: new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.72,
      roughness: 0.35,
    }),
    orangeHousingMat: new THREE.MeshStandardMaterial({
      color: '#c46216',
      roughness: 0.42,
      metalness: 0.14,
    }),
    blackInnerVisorMat: new THREE.MeshStandardMaterial({
      color: '#0a0c10',
      roughness: 0.85,
      side: THREE.DoubleSide,
    }),
    backplateMat: new THREE.MeshStandardMaterial({
      color: '#111419',
      roughness: 0.78,
    }),
    whiteBorderMat: new THREE.MeshStandardMaterial({
      color: '#f1f5f9',
      roughness: 0.32,
      emissive: '#ffffff',
      emissiveIntensity: 0.08,
    }),
    redLensTex: createBusSignalLensTexture('#ff4800'),
    amberLensTex: createBusSignalLensTexture('#ffaa00'),
    greenLensTex: createBusSignalLensTexture('#5effc0'),
  };
}

export function createIntersectionLensSet(shared: SignalSharedAssets): SignalLensSet {
  return {
    rMat: new THREE.MeshStandardMaterial({
      map: shared.redLensTex.map,
      emissiveMap: shared.redLensTex.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      roughness: 0.25,
    }),
    yMat: new THREE.MeshStandardMaterial({
      map: shared.amberLensTex.map,
      emissiveMap: shared.amberLensTex.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      roughness: 0.25,
    }),
    gMat: new THREE.MeshStandardMaterial({
      map: shared.greenLensTex.map,
      emissiveMap: shared.greenLensTex.emissiveMap,
      emissive: new THREE.Color('#ffffff'),
      emissiveIntensity: 0,
      roughness: 0.25,
    }),
  };
}

/**
 * Instanced & Merged Guayaquil 3-Pod Bus Traffic Signal Builder.
 * Batches all steel poles, orange housings/lugs/visors, black backplates/inner visors, and white
 * retro-reflective borders across the entire map into just 4 InstancedMesh draw calls, plus
 * 3 merged lens meshes per mast (~150 draw calls instead of ~3,437).
 */
export function buildBatchedTrafficSignals(
  group: THREE.Group,
  shared: SignalSharedAssets,
  placements: MastPlacement[]
): void {
  if (placements.length === 0) return;
  const tpl = getMastTemplateGeometries();
  const n = placements.length;

  const poleInst = new THREE.InstancedMesh(tpl.poleGeo, shared.poleMat, n);
  poleInst.castShadow = true;
  const orangeInst = new THREE.InstancedMesh(tpl.orangeGeo, shared.orangeHousingMat, n);
  const blackInst = new THREE.InstancedMesh(tpl.blackVisorGeo, shared.blackInnerVisorMat, n);
  const whiteInst = new THREE.InstancedMesh(tpl.whiteBorderGeo, shared.whiteBorderMat, n);

  const dummy = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const p = placements[i];
    dummy.position.set(p.px, p.py, p.pz);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(i, dummy.matrix);
    orangeInst.setMatrixAt(i, dummy.matrix);
    blackInst.setMatrixAt(i, dummy.matrix);
    whiteInst.setMatrixAt(i, dummy.matrix);

    const lensGroup = new THREE.Group();
    lensGroup.position.set(p.px, p.py, p.pz);
    lensGroup.rotation.y = p.rotY;
    lensGroup.add(
      new THREE.Mesh(tpl.redLensGeo, p.lenses.rMat),
      new THREE.Mesh(tpl.yellowLensGeo, p.lenses.yMat),
      new THREE.Mesh(tpl.greenLensGeo, p.lenses.gMat)
    );
    group.add(lensGroup);
  }
  poleInst.instanceMatrix.needsUpdate = true;
  orangeInst.instanceMatrix.needsUpdate = true;
  blackInst.instanceMatrix.needsUpdate = true;
  whiteInst.instanceMatrix.needsUpdate = true;
  group.add(poleInst, orangeInst, blackInst, whiteInst);
}

export function buildGuayaquilTrafficSignalMast(
  shared: SignalSharedAssets,
  lenses: SignalLensSet,
  px: number,
  py: number,
  pz: number,
  rotY: number
): THREE.Group {
  const tpl = getMastTemplateGeometries();
  const mast = new THREE.Group();
  mast.position.set(px, py, pz);
  mast.rotation.y = rotY;
  const poleMesh = new THREE.Mesh(tpl.poleGeo, shared.poleMat);
  poleMesh.castShadow = true;
  mast.add(
    poleMesh,
    new THREE.Mesh(tpl.orangeGeo, shared.orangeHousingMat),
    new THREE.Mesh(tpl.blackVisorGeo, shared.blackInnerVisorMat),
    new THREE.Mesh(tpl.whiteBorderGeo, shared.whiteBorderMat),
    new THREE.Mesh(tpl.redLensGeo, lenses.rMat),
    new THREE.Mesh(tpl.yellowLensGeo, lenses.yMat),
    new THREE.Mesh(tpl.greenLensGeo, lenses.gMat)
  );
  return mast;
}
