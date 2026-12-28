import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export type CarModelVariant = 1 | 2 | 3 | 4 | 5;

export interface CarVariantSpec {
  id: CarModelVariant;
  label: string;
  glbUrl: string;
  scale: number;
  width: number;
  height: number;
  length: number;
  wheelR: number;
  frontLightPos: [number, number, number];
  rearLightPos: [number, number, number];
  roofTopY: number;
  noseZ: number;
  tailZ: number;
  plateYFront: number;
  plateYRear: number;
  bodyTints: string[];
}

export const CAR_VARIANT_SPECS: Record<CarModelVariant, CarVariantSpec> = {
  1: {
    id: 1,
    label: 'Compact Beetle',
    glbUrl: '/models/cars/Car_01.glb',
    scale: 1.04,
    width: 1.78,
    height: 1.7,
    length: 4.14,
    wheelR: 0.357,
    frontLightPos: [0.56, 0.72, 1.98],
    rearLightPos: [0.64, 0.68, -1.96],
    roofTopY: 1.66,
    noseZ: 2.04,
    tailZ: -2.02,
    plateYFront: 0.42,
    plateYRear: 0.56,
    bodyTints: ['#ffffff', '#e0f2fe', '#fef3c7', '#fecdd3'],
  },
  2: {
    id: 2,
    label: 'Cargo Transit Van',
    glbUrl: '/models/cars/Car_02.glb',
    scale: 0.85,
    width: 2.26,
    height: 1.84,
    length: 4.47,
    wheelR: 0.331,
    frontLightPos: [0.8, 0.82, 2.21],
    rearLightPos: [0.86, 0.78, -2.2],
    roofTopY: 1.84,
    noseZ: 2.22,
    tailZ: -2.21,
    plateYFront: 0.44,
    plateYRear: 0.58,
    bodyTints: ['#ffffff', '#e2e8f0'],
  },
  3: {
    id: 3,
    label: 'Metro Sedan',
    glbUrl: '/models/cars/Car_03.glb',
    scale: 0.94,
    width: 1.94,
    height: 1.48,
    length: 4.81,
    wheelR: 0.33,
    frontLightPos: [0.68, 0.64, 2.35],
    rearLightPos: [0.72, 0.74, -2.35],
    roofTopY: 1.48,
    noseZ: 2.38,
    tailZ: -2.38,
    plateYFront: 0.42,
    plateYRear: 0.62,
    bodyTints: ['#ffffff', '#dbeafe', '#e2e8f0'],
  },
  4: {
    id: 4,
    label: 'Heritage Wagon',
    glbUrl: '/models/cars/Car_04.glb',
    scale: 0.92,
    width: 2.05,
    height: 1.41,
    length: 4.81,
    wheelR: 0.318,
    frontLightPos: [0.72, 0.7, 2.36],
    rearLightPos: [0.76, 0.7, -2.36],
    roofTopY: 1.41,
    noseZ: 2.38,
    tailZ: -2.38,
    plateYFront: 0.43,
    plateYRear: 0.54,
    bodyTints: ['#ffffff', '#fef3c7', '#d1fae5', '#dbeafe'],
  },
  5: {
    id: 5,
    label: 'Executive SUV',
    glbUrl: '/models/cars/Car_05.glb',
    scale: 0.86,
    width: 2.31,
    height: 1.64,
    length: 4.34,
    wheelR: 0.37,
    frontLightPos: [0.78, 0.84, 2.13],
    rearLightPos: [0.86, 0.92, -2.14],
    roofTopY: 1.64,
    noseZ: 2.15,
    tailZ: -2.15,
    plateYFront: 0.52,
    plateYRear: 0.64,
    bodyTints: ['#ffffff', '#e0f2fe', '#fef9c3', '#f1f5f9'],
  },
};

export interface LoadedCarTemplate {
  spec: CarVariantSpec;
  scene: THREE.Group;
  normOffset: THREE.Vector3;
}

const templateCache = new Map<CarModelVariant, Promise<LoadedCarTemplate>>();
let gltfLoaderSingleton: GLTFLoader | null = null;

function computeNormalization(scene: THREE.Group): THREE.Vector3 {
  scene.updateMatrixWorld(true);
  const totalBox = new THREE.Box3();
  const wheelBox = new THREE.Box3();

  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const b = new THREE.Box3().setFromObject(obj);
    totalBox.union(b);
    if (obj.name.toLowerCase().includes('tire')) {
      wheelBox.union(b);
    }
  });

  if (wheelBox.isEmpty()) wheelBox.copy(totalBox);
  const wCtr = new THREE.Vector3();
  wheelBox.getCenter(wCtr);
  const zCtr = (totalBox.min.z + totalBox.max.z) * 0.5;
  return new THREE.Vector3(-wCtr.x, -wheelBox.min.y, -zCtr);
}

export function loadCarTemplate(variant: CarModelVariant): Promise<LoadedCarTemplate> {
  const existing = templateCache.get(variant);
  if (existing) return existing;

  if (!gltfLoaderSingleton) {
    gltfLoaderSingleton = new GLTFLoader();
  }
  const spec = CAR_VARIANT_SPECS[variant];
  const p = new Promise<LoadedCarTemplate>((resolve, reject) => {
    gltfLoaderSingleton!.load(
      spec.glbUrl,
      (gltf: GLTF) => {
        const scene = gltf.scene;
        const normOffset = computeNormalization(scene);
        resolve({ spec, scene, normOffset });
      },
      undefined,
      reject
    );
  });
  templateCache.set(variant, p);
  return p;
}

export interface AttachedGlbCarRigs {
  wheelSpins: THREE.Object3D[];
  frontSteerPivots: THREE.Object3D[];
  wheelRadius: number;
  paintMat: THREE.MeshPhysicalMaterial;
  interiorMats: THREE.MeshStandardMaterial[];
}

const sharedCarGlassMat = new THREE.MeshPhysicalMaterial({
  color: '#0c2034',
  emissive: '#06121e',
  emissiveIntensity: 0.12,
  roughness: 0.03,
  metalness: 0.18,
  clearcoat: 1.0,
  clearcoatRoughness: 0.03,
  envMapIntensity: 2.4,
  transparent: true,
  opacity: 0.36,
  depthWrite: false,
});

const sharedCarMirrorMat = new THREE.MeshStandardMaterial({
  color: '#e2e8f0',
  metalness: 0.96,
  roughness: 0.04,
  envMapIntensity: 2.4,
});

/**
 * Instantiates a cloned, ground-normalized, PBR-upgraded GLB car into `carRoot`,
 * attaching its 4 tires onto independent road-level steer & spin pivots while keeping
 * its body/cabin inside `chassisPivot` for suspension pitch/roll.
 */
export function attachGlbCarToSlot(
  tpl: LoadedCarTemplate,
  carRoot: THREE.Group,
  chassisPivot: THREE.Group,
  tintHex: string
): AttachedGlbCarRigs {
  const { spec, scene, normOffset } = tpl;
  const clone = scene.clone(true);

  const holder = new THREE.Group();
  holder.scale.setScalar(spec.scale);
  holder.position.copy(normOffset).multiplyScalar(spec.scale);
  holder.add(clone);

  // Isolate wheel extraction at identity origin so world coordinates & suspension tilt
  // on already-moving cars never offset or tilt the 4 extracted wheel pivots!
  const extractOrigin = new THREE.Group();
  extractOrigin.add(holder);
  extractOrigin.updateMatrixWorld(true);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(tintHex),
    roughness: 0.17,
    metalness: 0.34,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.75,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.5,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.72,
    metalness: 0.2,
    envMapIntensity: 1.05,
  });

  const interiorMats: THREE.MeshStandardMaterial[] = [];
  let capturedBodyMaps = false;
  let capturedTireMap = false;

  const tireNodes: THREE.Mesh[] = [];

  const upgradeMaterial = (rawMat: THREE.Material, isTireMesh: boolean): THREE.Material => {
    const std = rawMat as THREE.MeshStandardMaterial;
    const mName = (rawMat.name || '').toLowerCase();

    if (mName === 'glass') {
      return sharedCarGlassMat;
    }
    if (mName === 'mirror') {
      return sharedCarMirrorMat;
    }
    if (mName.includes('interior')) {
      const iMat = new THREE.MeshStandardMaterial({
        map: std.map ?? null,
        emissiveMap: std.map ?? null,
        emissive: new THREE.Color('#ffdca8'),
        emissiveIntensity: 0.05,
        roughness: 0.72,
        metalness: 0.08,
      });
      interiorMats.push(iMat);
      return iMat;
    }
    if (isTireMesh) {
      if (!capturedTireMap && std.map) {
        tireMat.map = std.map;
        tireMat.needsUpdate = true;
        capturedTireMap = true;
      }
      return tireMat;
    }
    if (!capturedBodyMaps) {
      if (std.map) paintMat.map = std.map;
      if (std.emissiveMap) paintMat.emissiveMap = std.emissiveMap;
      paintMat.needsUpdate = true;
      capturedBodyMaps = true;
    }
    return paintMat;
  };

  clone.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const isTire = mesh.name.toLowerCase().includes('tire');

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => upgradeMaterial(m, isTire));
    } else if (mesh.material) {
      mesh.material = upgradeMaterial(mesh.material, isTire);
    }

    const firstMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    // Only main painted body shell casts shadow (avoids hundreds of tiny glass/mirror/interior/tire shadow passes)
    mesh.castShadow = !isTire && firstMat === paintMat;
    mesh.receiveShadow = !isTire && firstMat === paintMat;

    if (isTire) {
      tireNodes.push(mesh);
    }
  });

  // Extract 4 tires onto independent road-level steer + spin pivots inside identity origin
  const wheelSpins: THREE.Object3D[] = [];
  const frontSteerPivots: THREE.Object3D[] = [];
  const extractedPivots: THREE.Group[] = [];

  for (const tire of tireNodes) {
    tire.frustumCulled = false;
    const box = new THREE.Box3().setFromObject(tire);
    const ctr = new THREE.Vector3();
    box.getCenter(ctr);

    const steerPivot = new THREE.Group();
    steerPivot.position.copy(ctr);
    const spinPivot = new THREE.Group();
    steerPivot.add(spinPivot);
    extractOrigin.add(steerPivot);
    steerPivot.updateMatrixWorld(true);
    spinPivot.attach(tire);

    extractedPivots.push(steerPivot);
    wheelSpins.push(spinPivot);
    if (ctr.z > 0) {
      frontSteerPivots.push(steerPivot);
    }
  }

  chassisPivot.add(holder);
  for (const sp of extractedPivots) {
    carRoot.add(sp);
  }

  return {
    wheelSpins,
    frontSteerPivots,
    wheelRadius: spec.wheelR,
    paintMat,
    interiorMats,
  };
}
