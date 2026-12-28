import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BusLivery, BusState } from '../types/game';
import { BUS_MODELS } from '../game/specs';
import {
  createBusInstrumentCluster,
  createDestinationBoardTexture,
  type TextureLibrary,
} from '../graphics/textures';
import type { BusVisualRefs } from './busBuilder';

const SCANIA_GLB_URL = '/models/scania/scania_touring_2026.glb';

// Normalization offset mapping raw GLB bounds (min=[-1.189,-0.81,-12.003], max=[1.478,3.034,2.85])
// into centered ground-contact coach coordinates (X=0 centered, Y=0 tire floor, Z=+7.427 front)
const NORM_OFFSET = new THREE.Vector3(-0.1455, 0.81, 4.5765);
const WHEEL_AXIS_X = 0.1455;
const REAR_BOGEY_MID_Z = -7.737;
const STEER_COLUMN_TILT_RAD = (27 * Math.PI) / 180;

interface WheelRig {
  steerPivot: THREE.Group;
  spinPivot: THREE.Group;
  isFront: boolean;
}

let cachedScaniaGltfPromise: Promise<GLTF> | null = null;

function loadScaniaGlb(): Promise<GLTF> {
  if (!cachedScaniaGltfPromise) {
    cachedScaniaGltfPromise = new Promise<GLTF>((resolve, reject) => {
      new GLTFLoader().load(SCANIA_GLB_URL, resolve, undefined, reject);
    });
  }
  return cachedScaniaGltfPromise;
}

export function preloadScaniaTouring(): void {
  if (
    typeof window !== 'undefined' &&
    typeof window.location?.protocol === 'string' &&
    window.location.protocol.startsWith('http')
  ) {
    void loadScaniaGlb().catch(() => {});
  }
}

/**
 * Splits a combined multi-wheel mesh cleanly in identity-root world space into individual
 * centered sub-meshes, grounding each tire cleanly on its own (steerPivot -> spinPivot) rig.
 */
function extractSplitWheelRigs(
  sourceMesh: THREE.Mesh,
  chassisGroup: THREE.Group,
  isFront: boolean,
  offset: THREE.Vector3,
  disposables: THREE.BufferGeometry[],
  createdMaterials: THREE.Material[]
): WheelRig[] {
  const geo = sourceMesh.geometry;
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const normAttr = geo.attributes.normal as THREE.BufferAttribute | undefined;
  const uvAttr = geo.attributes.uv as THREE.BufferAttribute | undefined;
  const index = geo.index;

  const partCount = isFront ? 2 : 4;
  const posLists: number[][] = Array.from({ length: partCount }, () => []);
  const normLists: number[][] = Array.from({ length: partCount }, () => []);
  const uvLists: number[][] = Array.from({ length: partCount }, () => []);
  const boxes = Array.from({ length: partCount }, () => new THREE.Box3());

  const matWorld = sourceMesh.matrixWorld;
  const normalMat = new THREE.Matrix3().getNormalMatrix(matWorld);
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(posAttr.count / 3);
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const nTemp = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = index ? index.getX(t * 3) : t * 3;
    const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

    v0.fromBufferAttribute(posAttr, i0).applyMatrix4(matWorld);
    v1.fromBufferAttribute(posAttr, i1).applyMatrix4(matWorld);
    v2.fromBufferAttribute(posAttr, i2).applyMatrix4(matWorld);

    const cx = (v0.x + v1.x + v2.x) / 3;
    const cz = (v0.z + v1.z + v2.z) / 3;
    const partIdx = isFront
      ? cx > WHEEL_AXIS_X
        ? 0
        : 1
      : (cx > WHEEL_AXIS_X ? 0 : 1) + (cz > REAR_BOGEY_MID_Z ? 0 : 2);

    const pOut = posLists[partIdx];
    const nOut = normLists[partIdx];
    const uOut = uvLists[partIdx];
    const verts = [v0, v1, v2];
    const ids = [i0, i1, i2];

    for (let k = 0; k < 3; k++) {
      const v = verts[k];
      const idx = ids[k];
      pOut.push(v.x, v.y, v.z);
      boxes[partIdx].expandByPoint(v);
      if (normAttr) {
        nTemp.fromBufferAttribute(normAttr, idx).applyMatrix3(normalMat).normalize();
        nOut.push(nTemp.x, nTemp.y, nTemp.z);
      }
      if (uvAttr) {
        uOut.push(uvAttr.getX(idx), uvAttr.getY(idx));
      }
    }
  }

  const origMat = Array.isArray(sourceMesh.material)
    ? sourceMesh.material[0]
    : sourceMesh.material;
  const wheelMat = origMat.clone();
  createdMaterials.push(wheelMat);

  const rigs: WheelRig[] = [];
  for (let p = 0; p < partCount; p++) {
    if (posLists[p].length === 0) continue;

    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.Float32BufferAttribute(posLists[p], 3));
    if (normLists[p].length > 0) {
      partGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normLists[p], 3));
    } else {
      partGeo.computeVertexNormals();
    }
    if (uvLists[p].length > 0) {
      partGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvLists[p], 2));
    }

    const wc = boxes[p].getCenter(new THREE.Vector3());
    partGeo.translate(-wc.x, -wc.y, -wc.z);
    disposables.push(partGeo);

    const steerPivot = new THREE.Group();
    steerPivot.position.set(wc.x + offset.x, wc.y + offset.y, wc.z + offset.z);
    const spinPivot = new THREE.Group();
    steerPivot.add(spinPivot);

    const wMesh = new THREE.Mesh(partGeo, wheelMat);
    wMesh.castShadow = true;
    wMesh.receiveShadow = true;
    wMesh.frustumCulled = false;
    spinPivot.add(wMesh);

    chassisGroup.add(steerPivot);
    rigs.push({ steerPivot, spinPivot, isFront });
  }

  sourceMesh.visible = false;
  return rigs;
}

/**
 * Extracts and centers the steering wheel mesh inside a 27-degree tilted pivot rig
 * so wheel spin tracks steering input in-plane with zero wobble.
 */
function buildSteeringWheelRig(
  swMesh: THREE.Mesh,
  chassisGroup: THREE.Group,
  offset: THREE.Vector3,
  disposables: THREE.BufferGeometry[]
): THREE.Group {
  const swGeo = swMesh.geometry.clone();
  swGeo.applyMatrix4(swMesh.matrixWorld);
  swGeo.computeBoundingBox();
  const ctr = swGeo.boundingBox!.getCenter(new THREE.Vector3());
  swGeo.translate(-ctr.x, -ctr.y, -ctr.z);
  swGeo.rotateX(STEER_COLUMN_TILT_RAD);
  disposables.push(swGeo);

  const steerPivot = new THREE.Group();
  steerPivot.position.set(ctr.x + offset.x, ctr.y + offset.y, ctr.z + offset.z);

  const tiltGroup = new THREE.Group();
  tiltGroup.rotation.x = -STEER_COLUMN_TILT_RAD;
  steerPivot.add(tiltGroup);

  const spinGroup = new THREE.Group();
  tiltGroup.add(spinGroup);

  const wheelMesh = new THREE.Mesh(swGeo, swMesh.material);
  wheelMesh.castShadow = true;
  wheelMesh.receiveShadow = true;
  wheelMesh.frustumCulled = false;
  spinGroup.add(wheelMesh);

  chassisGroup.add(steerPivot);
  swMesh.visible = false;
  return spinGroup;
}

function tuneScaniaMaterial(mat: THREE.MeshStandardMaterial): void {
  const name = mat.name.toLowerCase();

  for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.emissiveMap]) {
    if (tex) {
      tex.anisotropy = 8;
    }
  }
  mat.envMapIntensity = Math.max(mat.envMapIntensity ?? 1.0, 1.32);

  // Preserve original glass tint while giving glass & chrome crisp HDRI specular response
  if (name.includes('sun_net')) {
    // Keep top sunshade band very subtle so COCKPIT 1P driver sky sightline remains clear
    mat.transparent = true;
    mat.opacity = 0.08;
    mat.roughness = 0.25;
    mat.metalness = 0.05;
    mat.depthWrite = false;
    mat.side = THREE.FrontSide;
  } else if (name.includes('gl_glass 30%')) {
    mat.normalMap = null;
    mat.roughnessMap = null;
    mat.metalnessMap = null;
    mat.transparent = true;
    mat.opacity = 0.13;
    mat.roughness = 0.05;
    mat.metalness = 0.14;
    mat.depthWrite = false;
    mat.envMapIntensity = 1.95;
    mat.side = THREE.DoubleSide;
  } else if (name.includes('withopacitymap')) {
    mat.normalMap = null;
    mat.roughnessMap = null;
    mat.metalnessMap = null;
    mat.transparent = true;
    mat.opacity = 0.32;
    mat.roughness = 0.06;
    mat.depthWrite = false;
    mat.envMapIntensity = 1.75;
  } else if (name.includes('gl_glass')) {
    mat.normalMap = null;
    mat.roughnessMap = null;
    mat.metalnessMap = null;
    mat.transparent = true;
    mat.opacity = 0.22;
    mat.roughness = 0.05;
    mat.metalness = 0.16;
    mat.depthWrite = false;
    mat.envMapIntensity = 2.05;
    mat.side = THREE.DoubleSide;
  } else if (name === 'glass covers' || name === 'glas_clear') {
    mat.transparent = true;
    mat.opacity = 0.18;
    mat.roughness = 0.06;
    mat.metalness = 0.12;
    mat.depthWrite = false;
    mat.envMapIntensity = 2.2;
  } else if (name.includes('chrome_mirror') || name === 'chrome_clear') {
    mat.roughness = 0.065;
    mat.metalness = 0.98;
    mat.envMapIntensity = 2.35;
  } else if (name.includes('tire') || name.includes('rubber') || name.includes('tyre')) {
    mat.roughness = Math.max(mat.roughness, 0.86);
    mat.metalness = 0.04;
    mat.envMapIntensity = 0.45;
  } else if (name.includes('paint') || name.includes('body') || name.includes('white') || name.includes('scania')) {
    mat.roughness = Math.min(mat.roughness, 0.22);
    mat.metalness = Math.max(mat.metalness, 0.16);
    mat.envMapIntensity = 1.55;
  } else if (
    name.includes('seat') ||
    name.includes('steeringwheel') ||
    name.includes('plastic') ||
    name.includes('wood') ||
    name.includes('controllunit') ||
    name.includes('door_panel') ||
    name.includes('driver panel')
  ) {
    // Lift pitch-black unmapped interior plastics so PBR contours & IBL rim speculars read naturally
    if (!mat.map && mat.color.r < 0.045 && mat.color.g < 0.045 && mat.color.b < 0.045) {
      mat.color.setRGB(
        Math.max(0.036, mat.color.r),
        Math.max(0.038, mat.color.g),
        Math.max(0.044, mat.color.b)
      );
    }
    if (name.includes('seat')) {
      mat.metalness = Math.min(mat.metalness, 0.22);
      mat.roughness = mat.roughnessMap ? Math.min(mat.roughness, 0.84) : 0.72;
      mat.envMapIntensity = 1.38;
    } else if (name.includes('steeringwheel')) {
      mat.metalness = Math.min(mat.metalness, 0.25);
      mat.roughness = mat.roughnessMap ? Math.min(mat.roughness, 0.56) : 0.36;
      mat.envMapIntensity = 1.48;
    } else if (name.includes('wood')) {
      mat.metalness = Math.min(mat.metalness, 0.08);
      mat.roughness = 0.64;
      mat.envMapIntensity = 1.15;
    } else {
      mat.metalness = Math.min(mat.metalness, 0.18);
      mat.roughness = name.includes('gloss') ? 0.3 : 0.48;
      mat.envMapIntensity = 1.42;
    }
  }

  mat.needsUpdate = true;
}

function buildFallbackSeatAnchors(): THREE.Vector3[] {
  const anchors: THREE.Vector3[] = [];
  const rowZ = [4.95, 4.18, 3.4, 2.62, 1.84, 1.06, -0.23, -1.0, -1.78, -2.56, -3.34, -4.12, -4.9, -5.68, -6.46];
  for (const z of rowZ) {
    for (const x of [-0.9, -0.44, 0.44, 0.9]) {
      anchors.push(new THREE.Vector3(x, 2.06, z));
    }
  }
  return anchors;
}

export function buildScaniaTouringBus(textures: TextureLibrary): BusVisualRefs {
  const spec = BUS_MODELS.scania_touring;
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const disposablesGeo: THREE.BufferGeometry[] = [];
  const disposablesMat: THREE.Material[] = [];

  // Tight feathered ground contact AO beneath the 14.85m 6x2 coach body
  const shadowGeo = new THREE.PlaneGeometry(3.04, spec.length * 1.07);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.set(0, 0.024, 0);
  shadowPlane.renderOrder = 1;
  root.add(shadowPlane);
  disposablesGeo.push(shadowGeo);
  disposablesMat.push(shadowMat);

  // Live amber LED route & destination matrix mounted inside the upper panoramic windshield bay
  let matrixTex = createDestinationBoardTexture('305', 'SCENIC TOURING EXPRESS', '#f59e0b');
  const matrixGeo = new THREE.PlaneGeometry(1.52, 0.21);
  const matrixMat = new THREE.MeshLambertMaterial({
    map: matrixTex,
    emissive: '#ffffff',
    emissiveMap: matrixTex,
    emissiveIntensity: 1.4,
  });
  const matrixMesh = new THREE.Mesh(matrixGeo, matrixMat);
  matrixMesh.position.set(0, 2.98, 6.84);
  matrixMesh.rotation.x = -0.24;
  chassisGroup.add(matrixMesh);
  disposablesGeo.push(matrixGeo);
  disposablesMat.push(matrixMat);

  // Rear auxiliary high-visibility brake / reverse / L-R turn signal accent lenses
  const leftBlinkerMat = new THREE.MeshLambertMaterial({
    color: '#d97706',
    emissive: '#ff8c00',
    emissiveIntensity: 0,
  });
  const rightBlinkerMat = leftBlinkerMat.clone();
  const reverseAccentMat = new THREE.MeshLambertMaterial({
    color: '#e2e8f0',
    emissive: '#ffffff',
    emissiveIntensity: 0,
  });
  disposablesMat.push(leftBlinkerMat, rightBlinkerMat, reverseAccentMat);

  const indGeo = new THREE.BoxGeometry(0.16, 0.06, 0.03);
  const revGeo = new THREE.BoxGeometry(0.16, 0.055, 0.03);
  disposablesGeo.push(indGeo, revGeo);

  // Rear & front L (+X) / R (-X) turn indicators flush inside Aero light housings + reverse lamps
  for (const [x, isLeft, yPos, zPos] of [
    [1.14, true, 1.03, 7.16],
    [-1.14, false, 1.03, 7.16],
    [1.14, true, 1.24, -7.40],
    [-1.14, false, 1.24, -7.40],
  ] as Array<[number, boolean, number, number]>) {
    const indMesh = new THREE.Mesh(indGeo, isLeft ? leftBlinkerMat : rightBlinkerMat);
    indMesh.position.set(x, yPos, zPos);
    chassisGroup.add(indMesh);
  }
  for (const rx of [-0.80, 0.80]) {
    const revMesh = new THREE.Mesh(revGeo, reverseAccentMat);
    revMesh.position.set(rx, 0.65, -7.32);
    chassisGroup.add(revMesh);
  }

  // Real physical spotlights for Scania Aero Headlamps & warm overhead cabin interior lighting
  const headSpotL = new THREE.SpotLight('#eef6ff', 0, 90, 0.54, 0.5, 1.0);
  headSpotL.position.set(0.95, 1.13, 7.3);
  headSpotL.target.position.set(1.1, 0.0, 48.0);
  chassisGroup.add(headSpotL, headSpotL.target);

  const headSpotR = new THREE.SpotLight('#eef6ff', 0, 90, 0.54, 0.5, 1.0);
  headSpotR.position.set(-0.95, 1.13, 7.3);
  headSpotR.target.position.set(-1.1, 0.0, 48.0);
  chassisGroup.add(headSpotR, headSpotR.target);

  const cabinPointLight = new THREE.PointLight('#fff1d0', 0, 15.5, 1.2);
  cabinPointLight.position.set(0, 2.98, -1.2);
  chassisGroup.add(cabinPointLight);

  const cabinFrontLight = new THREE.PointLight('#fff2da', 0, 11.5, 1.25);
  cabinFrontLight.position.set(0.05, 2.74, 4.95);
  chassisGroup.add(cabinFrontLight);

  // Live Scania OptiCockpit Digital Instrument Cluster centered behind steering wheel
  const cockpitEyeTarget = new THREE.Vector3(0.635, 2.02, 6.38);
  const dashCluster = createBusInstrumentCluster('scania');
  const dashScreenGeo = new THREE.PlaneGeometry(0.285, 0.105);
  const dashScreenMat = new THREE.MeshBasicMaterial({ map: dashCluster.texture });
  const dashScreen = new THREE.Mesh(dashScreenGeo, dashScreenMat);
  dashScreen.position.set(0.628, 1.712, 6.818);
  dashScreen.lookAt(cockpitEyeTarget);
  dashScreen.renderOrder = 2;
  chassisGroup.add(dashScreen);
  disposablesGeo.push(dashScreenGeo);
  disposablesMat.push(dashScreenMat);

  let lastDashDraw = -1;

  // Runtime references populated upon async GLB load
  let disposed = false;
  let resolveReady!: () => void;
  const whenReady = new Promise<void>((res) => {
    resolveReady = res;
  });
  let wheelRigs: WheelRig[] = [];
  let steeringSpinGroup: THREE.Group | null = null;
  let doorMixer: THREE.AnimationMixer | null = null;
  let doorAction: THREE.AnimationAction | null = null;
  let rearDoorObj: THREE.Object3D | null = null;
  let rearDoorBasePos = new THREE.Vector3();

  // References to original Scania emissive materials (preserving original colors 100%)
  const headlightMats: THREE.MeshStandardMaterial[] = [];
  const foglightMats: THREE.MeshStandardMaterial[] = [];
  const taillightMats: THREE.MeshStandardMaterial[] = [];
  const reverseMeshMats: THREE.MeshStandardMaterial[] = [];
  const interiorMats: Array<THREE.MeshStandardMaterial | THREE.MeshLambertMaterial> = [];
  const dashScreenMats: Array<THREE.MeshStandardMaterial | THREE.MeshLambertMaterial> = [];
  const sideMarkerMats: THREE.MeshStandardMaterial[] = [];

  const seatAnchors: THREE.Vector3[] = buildFallbackSeatAnchors();

  const isBrowserHttp =
    typeof window !== 'undefined' &&
    typeof Image !== 'undefined' &&
    Boolean(window.location?.protocol?.startsWith('http'));

  if (isBrowserHttp) {
    loadScaniaGlb()
      .then((gltf) => {
      if (disposed) {
        resolveReady();
        return;
      }

      const scaniaRoot = gltf.scene.clone(true);

      // Extract in pure identity origin before applying NORM_OFFSET
      const extractOrigin = new THREE.Group();
      extractOrigin.add(scaniaRoot);
      extractOrigin.updateMatrixWorld(true);

      const seenMaterials = new Set<THREE.Material>();
      const extractedSeats: THREE.Vector3[] = [];
      let frontWheelMesh: THREE.Mesh | null = null;
      let backWheelMesh: THREE.Mesh | null = null;
      let steeringWheelMesh: THREE.Mesh | null = null;

      interface MergeBucket {
        mat: THREE.Material;
        geos: THREE.BufferGeometry[];
        castShadow: boolean;
      }
      const mergeBuckets = new Map<string, MergeBucket>();
      const isDynamicOrSpecial = (obj: THREE.Object3D): boolean => {
        let cur: THREE.Object3D | null = obj;
        while (cur && cur !== scaniaRoot) {
          const n = cur.name.toLowerCase();
          if (
            n.includes('door') ||
            n.includes('wheel') ||
            n.includes('none030') ||
            n.includes('none.030') ||
            n.includes('rearfogreverselight') ||
            n.includes('plane') ||
            n.includes('shadow') ||
            n.includes('bakery')
          ) {
            return true;
          }
          cur = cur.parent;
        }
        return false;
      };
      const isExteriorShellShadowMesh = (obj: THREE.Object3D): boolean => {
        const n = obj.name.toLowerCase();
        return (
          n === 'front_sides001_1' ||
          n === 'frontpanel001_1' ||
          n === 'wheel arch higer003_1' ||
          n === 'roof_higer_colourdevided001_2' ||
          n === 'optimized-rearparts_01003_2' ||
          n === 'front_door004_8' ||
          n === 'reardoor002_8'
        );
      };

      scaniaRoot.traverse((obj) => {
        const lowerName = obj.name.toLowerCase();

        // Hide baked ground planes & lightmap metadata dummy helpers
        if (
          lowerName === 'plane' ||
          lowerName === 'busshadowplane' ||
          lowerName === 'bakeryprefablightmapdata'
        ) {
          obj.visible = false;
          return;
        }

        if (obj.name === 'RearDoor003') {
          rearDoorObj = obj;
          rearDoorBasePos.copy(obj.position);
        }

        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;

        if (obj.name === 'front_wheel_lp003') {
          frontWheelMesh = mesh;
        } else if (obj.name === 'back_wheel_lp005') {
          backWheelMesh = mesh;
        } else if (obj.name === 'SteeringWheel_lp001') {
          steeringWheelMesh = mesh;
        }

        // Collect real passenger seat cushion anchors inside the coach cabin
        if (obj.name.startsWith('passengers_seat_bus_LOD0')) {
          const b = new THREE.Box3().setFromObject(mesh);
          const ctr = b.getCenter(new THREE.Vector3()).add(NORM_OFFSET);
          const sz = b.getSize(new THREE.Vector3());
          const cushionY = b.min.y + NORM_OFFSET.y + 0.44;
          if (sz.x > 0.8 && sz.x < 1.25) {
            extractedSeats.push(new THREE.Vector3(ctr.x - 0.23, cushionY, ctr.z - 0.02));
            extractedSeats.push(new THREE.Vector3(ctr.x + 0.23, cushionY, ctr.z - 0.02));
          } else if (sz.x >= 2.0) {
            for (const dx of [-0.88, -0.44, 0, 0.44, 0.88]) {
              extractedSeats.push(new THREE.Vector3(ctr.x + dx, cushionY, ctr.z - 0.02));
            }
          }
        }

        // Clone material specifically for reverse lamp so locker latches don't light up in R
        if (obj.name === 'rearfogreverselight001' && !Array.isArray(mesh.material)) {
          const revClone = (mesh.material as THREE.MeshStandardMaterial).clone();
          revClone.emissive = new THREE.Color('#ffffff');
          revClone.emissiveIntensity = 0.05;
          mesh.material = revClone;
          disposablesMat.push(revClone);
          reverseMeshMats.push(revClone);
        }

        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        let hasGlassMat = false;
        let hasSunNet = false;
        for (const m of mats) {
          if (!m) continue;
          const std = m as THREE.MeshStandardMaterial;
          const mn = std.name.toLowerCase();
          if (mn.includes('glass') || mn === 'glas_clear' || mn.includes('withopacitymap')) {
            hasGlassMat = true;
          }
          if (mn.includes('sun_net')) {
            hasSunNet = true;
          }

          if (!seenMaterials.has(std)) {
            seenMaterials.add(std);
            tuneScaniaMaterial(std);
            if (mn === 'headlightlowbeam') {
              std.emissive = new THREE.Color('#eef6ff');
              headlightMats.push(std);
            } else if (mn === 'foglight') {
              std.emissive = new THREE.Color('#fff5d6');
              foglightMats.push(std);
            } else if (mn === 'taillight_acrylic_texture') {
              std.emissive = new THREE.Color('#ff0000');
              taillightMats.push(std);
            } else if (mn === 'm_orange') {
              std.emissive = new THREE.Color('#ff7b00');
              sideMarkerMats.push(std);
            } else if (
              mn.includes('ambient_interior') ||
              mn.includes('led_white_interior') ||
              mn.includes('led_red_inteiror')
            ) {
              interiorMats.push(std);
            } else if (
              mn === 'driver panel with screen' ||
              mn === 'touring_controllunit_lp' ||
              mn === 'drivers_door_panel'
            ) {
              dashScreenMats.push(std);
            }
          }
        }

        if (hasGlassMat || hasSunNet) {
          mesh.renderOrder = hasSunNet ? 3 : 2;
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          return;
        }

        const allowShadow = isExteriorShellShadowMesh(obj);
        mesh.castShadow = allowShadow;
        mesh.receiveShadow = allowShadow;

        // Batch static single-material opaque Scania submeshes by material to cut ~200 draw calls
        if (!Array.isArray(mesh.material) && mesh.material && !isDynamicOrSpecial(obj)) {
          const mat = mesh.material;
          let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
          g.applyMatrix4(mesh.matrixWorld);
          for (const attrName of Object.keys(g.attributes)) {
            if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
              g.deleteAttribute(attrName);
            }
          }
          if (!g.attributes.normal) g.computeVertexNormals();
          if (!g.attributes.uv) {
            g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
          }
          let bucket = mergeBuckets.get(mat.uuid);
          if (!bucket) {
            bucket = { mat, geos: [], castShadow: false };
            mergeBuckets.set(mat.uuid, bucket);
          }
          bucket.geos.push(g);
          if (allowShadow) bucket.castShadow = true;
          mesh.visible = false;
        }
      });

      for (const bucket of mergeBuckets.values()) {
        if (bucket.geos.length === 0) continue;
        if (bucket.geos.length === 1) {
          const single = new THREE.Mesh(bucket.geos[0], bucket.mat);
          single.castShadow = bucket.castShadow;
          single.receiveShadow = bucket.castShadow;
          disposablesGeo.push(single.geometry);
          scaniaRoot.add(single);
        } else {
          const mergedGeo = mergeGeometries(bucket.geos, false);
          for (const g of bucket.geos) g.dispose();
          if (mergedGeo) {
            const mMesh = new THREE.Mesh(mergedGeo, bucket.mat);
            mMesh.castShadow = bucket.castShadow;
            mMesh.receiveShadow = bucket.castShadow;
            disposablesGeo.push(mergedGeo);
            scaniaRoot.add(mMesh);
          }
        }
      }

      // Split all 6 wheels into independent steer/spin pivots before shifting scaniaRoot
      const extractedRigs: WheelRig[] = [];
      if (frontWheelMesh) {
        extractedRigs.push(
          ...extractSplitWheelRigs(
            frontWheelMesh,
            chassisGroup,
            true,
            NORM_OFFSET,
            disposablesGeo,
            disposablesMat
          )
        );
      }
      if (backWheelMesh) {
        extractedRigs.push(
          ...extractSplitWheelRigs(
            backWheelMesh,
            chassisGroup,
            false,
            NORM_OFFSET,
            disposablesGeo,
            disposablesMat
          )
        );
      }
      wheelRigs = extractedRigs;

      // Center steering wheel in its 27-degree tilted plane for zero-wobble spin
      if (steeringWheelMesh) {
        steeringSpinGroup = buildSteeringWheelRig(
          steeringWheelMesh,
          chassisGroup,
          NORM_OFFSET,
          disposablesGeo
        );
      }

      // Apply normalized placement to main body hierarchy & mount into chassisGroup
      extractOrigin.remove(scaniaRoot);
      scaniaRoot.position.copy(NORM_OFFSET);
      chassisGroup.add(scaniaRoot);

      // Hook built-in Scania 'FrontDoor' GLTF clip for smooth progress-driven plug door motion
      const frontDoorClip =
        THREE.AnimationClip.findByName(gltf.animations, 'FrontDoor') ?? gltf.animations[0];
      if (frontDoorClip) {
        doorMixer = new THREE.AnimationMixer(scaniaRoot);
        doorAction = doorMixer.clipAction(frontDoorClip);
        doorAction.play();
        doorAction.time = 0;
        doorMixer.update(0);
      }

      // Populate extracted interior passenger seat cushions (alternating front-to-back)
      if (extractedSeats.length > 0) {
        extractedSeats.sort((a, b) => b.z - a.z || a.x - b.x);
        seatAnchors.splice(0, seatAnchors.length, ...extractedSeats);
      }
      resolveReady();
    })
    .catch((err) => {
      console.error('Failed to load Scania Touring 2026 model:', err);
      resolveReady();
    });
  } else {
    resolveReady();
  }

  return {
    root,
    chassisGroup,
    spec,
    whenReady,
    cockpitEyeLocal: new THREE.Vector3(0.635, 2.02, 6.38),
    seatAnchors,
    doorEntryLocal: new THREE.Vector3(-1.46, 0, 6.35),

    setLivery(_newLiv: BusLivery) {
      // Preserve authentic factory Scania Touring 2026 colors without tinting
    },

    setDestination(lineCode: string, text: string, colorHex = '#f59e0b') {
      matrixTex.dispose();
      matrixTex = createDestinationBoardTexture(lineCode, text, colorHex);
      matrixMat.map = matrixTex;
      matrixMat.emissiveMap = matrixTex;
      matrixMat.needsUpdate = true;
    },

    updateVisuals(state: BusState, elapsedSec: number, nightFactor: number, inMenu = false) {
      for (const w of wheelRigs) {
        w.spinPivot.rotation.x = state.wheelSpin;
        if (w.isFront) {
          w.steerPivot.rotation.y = state.steerAngle;
        }
      }

      if (steeringSpinGroup) {
        steeringSpinGroup.rotation.y = -state.steerAngle * 5.6;
      }

      const dp = state.doorProgress;
      if (doorMixer && doorAction) {
        const dur = doorAction.getClip().duration;
        doorAction.time = THREE.MathUtils.clamp(dp * (dur - 0.02), 0, dur - 0.02);
        doorMixer.update(0);
      }
      if (rearDoorObj) {
        const swingOut = Math.sin(dp * Math.PI * 0.5) * 0.22;
        rearDoorObj.position.set(
          rearDoorBasePos.x - swingOut,
          rearDoorBasePos.y,
          rearDoorBasePos.z - dp * 0.78
        );
        rearDoorObj.rotation.y = dp * 0.07;
      }

      const hlOn = state.headlights || state.highBeams;
      headSpotL.visible = true;
      headSpotR.visible = true;
      headSpotL.intensity = inMenu ? 0 : state.highBeams ? 132 : hlOn ? 78 : 0;
      headSpotR.intensity = inMenu ? 0 : state.highBeams ? 132 : hlOn ? 78 : 0;
      headSpotL.distance = state.highBeams ? 120 : 84;
      headSpotR.distance = state.highBeams ? 120 : 84;

      const hlEmissive = state.highBeams ? 3.8 : hlOn ? 2.2 : 0.45;
      for (const m of headlightMats) m.emissiveIntensity = hlEmissive;

      const fogEmissive = state.highBeams ? 2.4 : hlOn && nightFactor > 0.35 ? 1.4 : 0.1;
      for (const m of foglightMats) m.emissiveIntensity = fogEmissive;

      const isBraking = state.brake > 0.08 || state.handbrake || state.speedKmh < 1.2;
      const tailEmissive = state.brake > 0.08 ? 3.4 : hlOn || isBraking ? 1.45 : 0.32;
      for (const m of taillightMats) m.emissiveIntensity = tailEmissive;

      const revIntensity = state.gear === 'R' ? 3.2 : 0;
      reverseAccentMat.emissiveIntensity = revIntensity;
      for (const m of reverseMeshMats) m.emissiveIntensity = state.gear === 'R' ? 3.0 : 0.05;

      const markerEmissive = hlOn ? 0.75 + nightFactor * 0.35 : 0.1;
      for (const m of sideMarkerMats) m.emissiveIntensity = markerEmissive;

      const blinkOn = Math.floor(elapsedSec * 2.5) % 2 === 0;
      leftBlinkerMat.emissiveIntensity = (state.leftBlinker || state.hazards) && blinkOn ? 3.6 : 0;
      rightBlinkerMat.emissiveIntensity = (state.rightBlinker || state.hazards) && blinkOn ? 3.6 : 0;

      const cabOn = state.interiorLights || (state.doorsOpen && nightFactor > 0.25);
      cabinPointLight.visible = true;
      cabinPointLight.intensity = inMenu ? 1.35 : cabOn ? 3.2 : 0;
      cabinFrontLight.visible = true;
      cabinFrontLight.intensity = inMenu ? 1.45 : cabOn ? 2.85 : 0;
      for (const m of interiorMats) {
        m.emissiveIntensity = cabOn
          ? THREE.MathUtils.lerp(0.42, 1.4, Math.max(0.4, nightFactor))
          : inMenu
            ? 0.65
            : 0.14;
      }
      for (const m of dashScreenMats) {
        m.emissiveIntensity = state.engineRunning ? 1.15 : 0.25;
      }
      if (elapsedSec - lastDashDraw > 0.065) {
        lastDashDraw = elapsedSec;
        dashCluster.update(state, blinkOn);
      }
    },

    dispose() {
      disposed = true;
      matrixTex.dispose();
      dashCluster.dispose();
      for (const g of disposablesGeo) g.dispose();
      for (const m of disposablesMat) m.dispose();
    },
  };
}
