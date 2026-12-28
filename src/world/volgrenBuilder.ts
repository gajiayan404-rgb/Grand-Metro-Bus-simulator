import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BUS_MODELS } from '../game/specs';
import type { BusId, BusLivery, BusState } from '../types/game';
import {
  createBusInstrumentCluster,
  createDestinationBoardTexture,
  type TextureLibrary,
} from '../graphics/textures';
import type { BusVisualRefs } from './busBuilder';

const VOLGREN_GLB_URL = '/models/volgren/volgren_optimus.glb';
const TEX_DIR = '/models/volgren/textures';

export type VolgrenBusId =
  | 'volgren_translink'
  | 'volgren_brisbane'
  | 'volgren_cityglider_blue'
  | 'volgren_cityglider_maroon'
  | 'volgren_cityglider_pride'
  | 'volgren_ptv'
  | 'volgren_tfnsw'
  | 'volgren_transperth'
  | 'volgren_adlmet'
  | 'volgren_stationlink'
  | 'volgren_blank';

interface VolgrenVariantDef {
  extTex: string;
  intTex: string;
  citygliderMaps: boolean;
  defaultLine: string;
  defaultDest: string;
  destColor: string;
  tintable?: boolean;
}

const VOLGREN_VARIANTS: Record<VolgrenBusId, VolgrenVariantDef> = {
  volgren_translink: {
    extTex: 'optimus_translink.webp',
    intTex: 'interior_default.webp',
    citygliderMaps: false,
    defaultLine: '130',
    defaultDest: 'QUEEN ST STATION',
    destColor: '#fde047',
  },
  volgren_brisbane: {
    extTex: 'optimus_brisbane.webp',
    intTex: 'interior_default.webp',
    citygliderMaps: false,
    defaultLine: '199',
    defaultDest: 'TENERIFFE FERRY',
    destColor: '#38bdf8',
  },
  volgren_cityglider_blue: {
    extTex: 'optimus_cityglider_blue.webp',
    intTex: 'interior_default.webp',
    citygliderMaps: true,
    defaultLine: '60',
    defaultDest: 'WEST END CITYGLIDER',
    destColor: '#38bdf8',
  },
  volgren_cityglider_maroon: {
    extTex: 'optimus_cityglider_maroon.webp',
    intTex: 'interior_default.webp',
    citygliderMaps: true,
    defaultLine: '61',
    defaultDest: 'COORPAROO MAROON',
    destColor: '#fb7185',
  },
  volgren_cityglider_pride: {
    extTex: 'optimus_cityglider_pride.webp',
    intTex: 'interior_default.webp',
    citygliderMaps: true,
    defaultLine: '60',
    defaultDest: 'PRIDE GLIDER EXPRESS',
    destColor: '#f472b6',
  },
  volgren_ptv: {
    extTex: 'optimus_ptv.webp',
    intTex: 'interior_ptv.webp',
    citygliderMaps: false,
    defaultLine: '903',
    defaultDest: 'MORDIALLOC SMARTBUS',
    destColor: '#fb923c',
  },
  volgren_tfnsw: {
    extTex: 'optimus_tfnsw.webp',
    intTex: 'interior_tfnsw.webp',
    citygliderMaps: false,
    defaultLine: '333',
    defaultDest: 'CIRCULAR QUAY - BONDI',
    destColor: '#38bdf8',
  },
  volgren_transperth: {
    extTex: 'optimus_transperth.webp',
    intTex: 'interior_transperth.webp',
    citygliderMaps: false,
    defaultLine: '950',
    defaultDest: 'ELIZABETH QUAY',
    destColor: '#4ade80',
  },
  volgren_adlmet: {
    extTex: 'optimus_adlmet.webp',
    intTex: 'interior_adlmet.webp',
    citygliderMaps: false,
    defaultLine: 'H20',
    defaultDest: 'GLENELG JETTY EXPRESS',
    destColor: '#facc15',
  },
  volgren_stationlink: {
    extTex: 'optimus_stationlink.webp',
    intTex: 'interior_default.webp',
    citygliderMaps: false,
    defaultLine: 'SL1',
    defaultDest: 'CROSS RIVER RAIL',
    destColor: '#22d3ee',
  },
  volgren_blank: {
    extTex: 'optimus_blank.webp',
    intTex: 'interior_default.webp',
    citygliderMaps: false,
    defaultLine: '101',
    defaultDest: 'VOLGREN OPTIMUS',
    destColor: '#4ade80',
    tintable: true,
  },
};

export function isVolgrenBusId(busId: BusId): busId is VolgrenBusId {
  return busId in VOLGREN_VARIANTS;
}

const gltfLoader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

let cachedGlbTemplatePromise: Promise<THREE.Group> | null = null;
const cachedTexturePromises = new Map<string, Promise<THREE.Texture>>();
const cachedTintedTextures = new Map<string, THREE.CanvasTexture>();

function loadGlbTemplate(): Promise<THREE.Group> {
  if (!cachedGlbTemplatePromise) {
    cachedGlbTemplatePromise = new Promise((resolve, reject) => {
      gltfLoader.load(
        VOLGREN_GLB_URL,
        (gltf) => resolve(gltf.scene),
        undefined,
        reject
      );
    });
  }
  return cachedGlbTemplatePromise;
}

function loadVolgrenTexture(filename: string, isSrgb: boolean): Promise<THREE.Texture> {
  const key = `${filename}|${isSrgb ? 'srgb' : 'lin'}`;
  const existing = cachedTexturePromises.get(key);
  if (existing) return existing;

  const p = new Promise<THREE.Texture>((resolve, reject) => {
    texLoader.load(
      `${TEX_DIR}/${filename}`,
      (tex) => {
        // volgren_optimus.glb preserves FBX OpenGL bottom-up UVs (v=1 at top of WebP),
        // except baked interior_ao.webp which is stored top-down relative to diffuse interior maps.
        tex.flipY = filename !== 'interior_ao.webp';
        tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
  cachedTexturePromises.set(key, p);
  return p;
}

/**
 * Multiply white painted panels of optimus_blank.webp while preserving window alphas, rubbers, vents, and logos.
 */
function buildTintedBlankTexture(baseTex: THREE.Texture, primaryHex: string): THREE.CanvasTexture {
  const key = primaryHex.toLowerCase();
  const hit = cachedTintedTextures.get(key);
  if (hit) return hit;

  const img = baseTex.image as HTMLImageElement | HTMLCanvasElement;
  const w = img.width || 2048;
  const h = img.height || 2048;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const tint = new THREE.Color(primaryHex);
  const tr = tint.r;
  const tg = tint.g;
  const tb = tint.b;

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a < 230) continue; // Keep tinted glass panes untouched
    const r = d[i];
    const g = d[i + 1];
    const b = d[i + 2];
    const minC = Math.min(r, g, b);
    const maxC = Math.max(r, g, b);
    // Only tint near-neutral light/white body paint areas, leave black trims/red badges intact
    if (minC > 165 && maxC - minC < 26) {
      d[i] = Math.round(r * tr);
      d[i + 1] = Math.round(g * tg);
      d[i + 2] = Math.round(b * tb);
    }
  }
  ctx.putImageData(imgData, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cachedTintedTextures.set(key, tex);
  return tex;
}

export function preloadVolgrenOptimus(busId: VolgrenBusId): void {
  if (
    typeof window === 'undefined' ||
    !window.location?.protocol?.startsWith('http')
  ) {
    return;
  }
  const v = VOLGREN_VARIANTS[busId];
  void loadGlbTemplate().catch(() => {});
  void loadVolgrenTexture(v.extTex, true).catch(() => {});
  void loadVolgrenTexture(v.intTex, true).catch(() => {});
  void loadVolgrenTexture('exterior_nrml.webp', false).catch(() => {});
  void loadVolgrenTexture('emission.webp', true).catch(() => {});
  void loadVolgrenTexture(v.citygliderMaps ? 'cityglider_rough.webp' : 'exterior_rough.webp', false).catch(() => {});
  void loadVolgrenTexture(v.citygliderMaps ? 'cityglider_metal.webp' : 'exterior_metal.webp', false).catch(() => {});
  void loadVolgrenTexture('interior_ao.webp', false).catch(() => {});
  void loadVolgrenTexture('wheels.webp', true).catch(() => {});
  void loadVolgrenTexture('wheels_rough.webp', false).catch(() => {});
}

function buildVolgrenSeatAnchors(): THREE.Vector3[] {
  const anchors: THREE.Vector3[] = [];
  // Front raised wheel-arch seats (Y=1.04) & mid-low floor seats (Y=0.84)
  for (const z of [2.5, 1.75, 1.0, 0.25, -0.5]) {
    const y = z > 2.1 ? 1.04 : 0.84;
    for (const x of [-0.94, -0.62, 0.62, 0.94]) {
      // Skip stairwell bay right by rear door (X < -0.5, Z in -1.5..-0.5) and front door (Z > 3.9)
      if (x < -0.4 && z < -0.2) continue;
      anchors.push(new THREE.Vector3(x, y, z));
    }
  }
  // Mid-step (Z=-1.55) & raised rear axle section (Z=-2.6..-4.4)
  for (const z of [-1.55, -2.55, -3.4, -4.25]) {
    const y = z > -2.0 ? 0.98 : z > -3.7 ? 1.32 : 1.48;
    for (const x of [-0.96, -0.62, 0.62, 0.96]) {
      anchors.push(new THREE.Vector3(x, y, z));
    }
  }
  // Center back bench seat
  anchors.push(new THREE.Vector3(0, 1.5, -5.1));
  return anchors;
}

export function buildVolgrenBus(
  busId: VolgrenBusId,
  livery: BusLivery,
  textures: TextureLibrary
): BusVisualRefs {
  const spec = BUS_MODELS[busId];
  const variant = VOLGREN_VARIANTS[busId];

  const root = new THREE.Group();
  root.name = `bus_${busId}`;

  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  // Crisp Ground Contact Shadow directly beneath Volgren undercarriage
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.88, 12.66),
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.024;
  contactShadow.renderOrder = 1;
  root.add(contactShadow);

  // Upper Front Windshield Destination LED Matrix Board
  let destTex = createDestinationBoardTexture(
    variant.defaultLine,
    variant.defaultDest,
    variant.destColor
  );
  const destScreenMat = new THREE.MeshBasicMaterial({
    map: destTex,
    transparent: false,
  });
  const destScreen = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.22), destScreenMat);
  destScreen.position.set(0, 2.47, 5.735);
  destScreen.rotation.x = -0.18;
  destScreen.renderOrder = 2;
  chassisGroup.add(destScreen);

  // Real Night Headlight SpotLights + Cabin PointLights (kept visible=true with intensity=0 when off so light count never recompiles shaders)
  const headSpotL = new THREE.SpotLight('#fff6dc', 0, 88, Math.PI * 0.23, 0.56, 1.2);
  headSpotL.position.set(0.89, 0.88, 5.88);
  headSpotL.target.position.set(0.95, -0.35, 36);
  chassisGroup.add(headSpotL, headSpotL.target);

  const headSpotR = new THREE.SpotLight('#fff6dc', 0, 88, Math.PI * 0.23, 0.56, 1.2);
  headSpotR.position.set(-0.89, 0.88, 5.88);
  headSpotR.target.position.set(-0.95, -0.35, 36);
  chassisGroup.add(headSpotR, headSpotR.target);

  const cabinPointLight = new THREE.PointLight('#fff1d6', 0, 11.5, 1.45);
  cabinPointLight.position.set(0, 2.48, -1.1);
  chassisGroup.add(cabinPointLight);

  const cabinFrontLight = new THREE.PointLight('#fff2da', 0, 7.2, 1.45);
  cabinFrontLight.position.set(0.15, 2.46, 3.85);
  chassisGroup.add(cabinFrontLight);

  // Overhead Recessed Cabin Ceiling Dome Diffuser Strips (glow naturally with cabin light)
  const ceilingLightMat = new THREE.MeshStandardMaterial({
    color: '#e2e8f0',
    emissive: new THREE.Color('#fef3c7'),
    emissiveIntensity: 0.1,
    roughness: 0.35,
  });
  const ceilingStripGeo = new THREE.BoxGeometry(0.16, 0.018, 1.45);
  for (const lz of [-4.1, -2.0, 0.2, 2.4, 4.3]) {
    for (const lx of [-0.34, 0.34]) {
      const strip = new THREE.Mesh(ceilingStripGeo, ceilingLightMat);
      strip.position.set(lx, 2.798, lz);
      chassisGroup.add(strip);
    }
  }

  // Driver Cab Realism: Live Volgren Digital Instrument Cluster + Fare Console + Overhead Convex Mirror
  const cockpitEyeTarget = new THREE.Vector3(0.72, 1.75, 4.82);
  const dashCluster = createBusInstrumentCluster('volgren');
  const dashBezelMat = new THREE.MeshStandardMaterial({
    color: '#181c24',
    roughness: 0.45,
    metalness: 0.2,
  });
  const dashBezelGeo = new THREE.BoxGeometry(0.42, 0.158, 0.018);
  const dashBezel = new THREE.Mesh(dashBezelGeo, dashBezelMat);
  dashBezel.position.set(0.715, 1.362, 5.456);
  dashBezel.lookAt(cockpitEyeTarget);
  chassisGroup.add(dashBezel);

  const dashScreenGeo = new THREE.PlaneGeometry(0.39, 0.138);
  const dashScreenMat = new THREE.MeshBasicMaterial({ map: dashCluster.texture });
  const dashScreen = new THREE.Mesh(dashScreenGeo, dashScreenMat);
  dashScreen.position.set(0.715, 1.362, 5.443);
  dashScreen.lookAt(cockpitEyeTarget);
  dashScreen.renderOrder = 2;
  chassisGroup.add(dashScreen);

  const mirrorHousingGeo = new THREE.BoxGeometry(0.24, 0.09, 0.024);
  const mirrorHousing = new THREE.Mesh(mirrorHousingGeo, dashBezelMat);
  mirrorHousing.position.set(0.14, 2.34, 5.66);
  mirrorHousing.lookAt(cockpitEyeTarget);
  chassisGroup.add(mirrorHousing);

  const mirrorGlassMat = new THREE.MeshPhysicalMaterial({
    color: '#94a3b8',
    metalness: 0.96,
    roughness: 0.06,
    clearcoat: 1.0,
    envMapIntensity: 1.8,
  });
  const mirrorGlassGeo = new THREE.PlaneGeometry(0.215, 0.072);
  const mirrorGlass = new THREE.Mesh(mirrorGlassGeo, mirrorGlassMat);
  mirrorGlass.position.set(0.14, 2.34, 5.646);
  mirrorGlass.lookAt(cockpitEyeTarget);
  chassisGroup.add(mirrorGlass);

  let lastDashDraw = -1;

  // Dynamic LED Lamp Glow Strips (strictly visible when lit so off-state never causes z-fighting)
  const makeGlowMat = (colorHex: string) =>
    new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

  const headGlowMat = makeGlowMat('#fef08a');
  const brakeGlowMat = makeGlowMat('#ef4444');
  const reverseGlowMat = makeGlowMat('#f8fafc');
  const leftBlinkMat = makeGlowMat('#fb923c');
  const rightBlinkMat = makeGlowMat('#fb923c');

  const addLampMesh = (
    w: number,
    h: number,
    mat: THREE.MeshBasicMaterial,
    x: number,
    y: number,
    z: number,
    rotY = 0
  ) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.visible = false;
    m.renderOrder = 4;
    chassisGroup.add(m);
    return m;
  };

  const headGlows = [
    addLampMesh(0.28, 0.095, headGlowMat, 0.88, 0.86, 5.875, 0.06),
    addLampMesh(0.28, 0.095, headGlowMat, -0.88, 0.86, 5.875, -0.06),
  ];
  const reverseGlows = [
    addLampMesh(0.11, 0.08, reverseGlowMat, 0.95, 1.01, -6.012, Math.PI),
    addLampMesh(0.11, 0.08, reverseGlowMat, -0.95, 1.01, -6.012, Math.PI),
  ];
  const brakeGlows = [
    addLampMesh(0.22, 0.14, brakeGlowMat, 1.09, 1.02, -6.002, Math.PI - 0.08),
    addLampMesh(0.22, 0.14, brakeGlowMat, -1.09, 1.02, -6.002, Math.PI + 0.08),
    addLampMesh(0.16, 0.09, brakeGlowMat, 1.08, 2.61, -5.975, Math.PI - 0.05),
    addLampMesh(0.16, 0.09, brakeGlowMat, -1.08, 2.61, -5.975, Math.PI + 0.05),
  ];
  const leftBlinkGlows = [
    addLampMesh(0.14, 0.075, leftBlinkMat, 1.06, 0.83, 5.825, 0.24),
    addLampMesh(0.12, 0.12, leftBlinkMat, 1.17, 1.05, -5.958, Math.PI - 0.22),
  ];
  const rightBlinkGlows = [
    addLampMesh(0.14, 0.075, rightBlinkMat, -1.06, 0.83, 5.825, -0.24),
    addLampMesh(0.12, 0.12, rightBlinkMat, -1.17, 1.05, -5.958, Math.PI + 0.22),
  ];

  // Runtime Animation Refs populated once cached GLB + WebP bundle resolves
  interface WheelRig {
    steerPivot: THREE.Group;
    spinPivot: THREE.Group;
    isFront: boolean;
  }
  const wheelRigs: WheelRig[] = [];
  let doorF1: THREE.Object3D | null = null;
  let doorF2: THREE.Object3D | null = null;
  let doorR: THREE.Object3D | null = null;
  let steeringWheel: THREE.Object3D | null = null;
  let extMat: THREE.MeshPhysicalMaterial | null = null;
  let winMat: THREE.MeshPhysicalMaterial | null = null;
  let wheelMat: THREE.MeshStandardMaterial | null = null;
  let lightMeshMat: THREE.MeshStandardMaterial | null = null;
  let intMat: THREE.MeshStandardMaterial | null = null;
  let steeringMat: THREE.MeshStandardMaterial | null = null;
  let hubCapGeo: THREE.CylinderGeometry | null = null;
  let hubCapMat: THREE.MeshStandardMaterial | null = null;
  let baseExtTex: THREE.Texture | null = null;
  let currentLivery: BusLivery = livery;
  let disposed = false;

  const seatAnchors = buildVolgrenSeatAnchors();

  const applyBlankLiveryIfReady = () => {
    if (!variant.tintable || !extMat || !baseExtTex || !baseExtTex.image) return;
    const tinted = buildTintedBlankTexture(baseExtTex, currentLivery.primary);
    extMat.map = tinted;
    extMat.needsUpdate = true;
  };

  const whenReady = Promise.all([
    loadGlbTemplate(),
    loadVolgrenTexture(variant.extTex, true),
    loadVolgrenTexture(variant.intTex, true),
    loadVolgrenTexture('exterior_nrml.webp', false),
    loadVolgrenTexture('emission.webp', true),
    loadVolgrenTexture(variant.citygliderMaps ? 'cityglider_rough.webp' : 'exterior_rough.webp', false),
    loadVolgrenTexture(variant.citygliderMaps ? 'cityglider_metal.webp' : 'exterior_metal.webp', false),
    loadVolgrenTexture('interior_ao.webp', false),
    loadVolgrenTexture('wheels.webp', true),
    loadVolgrenTexture('wheels_rough.webp', false),
  ])
    .then(([template, extTex, intTex, nrmlTex, emTex, roughTex, metalTex, intAoTex, wheelTex, wheelRoughTex]) => {
      if (disposed) return;

      baseExtTex = extTex;
      const modelRoot = template.clone(true);

      extMat = new THREE.MeshPhysicalMaterial({
        map: variant.tintable ? buildTintedBlankTexture(extTex, currentLivery.primary) : extTex,
        normalMap: nrmlTex,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: roughTex,
        roughness: 1.0,
        metalnessMap: metalTex,
        metalness: 0.78,
        clearcoat: 0.85,
        clearcoatRoughness: 0.14,
        envMapIntensity: 1.45,
        emissiveMap: emTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.85,
      });

      winMat = new THREE.MeshPhysicalMaterial({
        map: extTex,
        transparent: true,
        opacity: 0.46,
        roughness: 0.03,
        metalness: 0.18,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        ior: 1.52,
        reflectivity: 0.95,
        envMapIntensity: 2.3,
        depthWrite: false,
        side: THREE.DoubleSide,
      });

      intMat = new THREE.MeshStandardMaterial({
        map: intTex,
        aoMap: intAoTex,
        aoMapIntensity: 0.78,
        roughness: 0.76,
        metalness: 0.06,
        envMapIntensity: 0.78,
        emissive: new THREE.Color('#fff2d6'),
        emissiveMap: intTex,
        emissiveIntensity: 0,
      });

      steeringMat = new THREE.MeshStandardMaterial({
        color: '#252a33',
        map: intTex,
        aoMap: intAoTex,
        aoMapIntensity: 0.65,
        roughness: 0.42,
        metalness: 0.16,
        envMapIntensity: 1.15,
      });

      wheelMat = new THREE.MeshStandardMaterial({
        map: wheelTex,
        roughnessMap: wheelRoughTex,
        roughness: 0.92,
        metalness: 0.26,
        envMapIntensity: 1.05,
      });

      lightMeshMat = new THREE.MeshStandardMaterial({
        map: extTex,
        emissiveMap: emTex,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 1.25,
        roughness: 0.12,
        metalness: 0.1,
      });

      const wheelNames = new Set(['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']);
      const rebindTargets: THREE.Mesh[] = [];
      modelRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          rebindTargets.push(obj as THREE.Mesh);
        }
      });

      for (const m of rebindTargets) {
        if (m.name === 'Exterior' || m.name === 'Door_F1' || m.name === 'Door_F2' || m.name === 'Door_R') {
          m.material = extMat;
          m.castShadow = true;
          m.receiveShadow = true;
        } else if (m.name === 'Windows' || m.name.endsWith('_Win')) {
          m.material = winMat;
          m.renderOrder = 3;
          m.castShadow = false;
          m.receiveShadow = false;
        } else if (m.name === 'SteeringWheel') {
          m.material = steeringMat;
          m.castShadow = false;
          m.receiveShadow = true;
        } else if (m.name === 'Interior') {
          m.material = intMat;
          m.castShadow = false;
          m.receiveShadow = true;
        } else if (m.name === 'Lights') {
          m.material = lightMeshMat;
          m.castShadow = false;
          m.receiveShadow = false;
        } else if (wheelNames.has(m.name)) {
          m.material = wheelMat;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      }

      // Wrap each wheel into SteerPivot -> SpinPivot so front wheels turn & all 4 wheels roll cleanly
      for (const wName of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']) {
        const wObj = modelRoot.getObjectByName(wName);
        if (!wObj || !wObj.parent) continue;
        const parent = wObj.parent;
        const steerPivot = new THREE.Group();
        steerPivot.name = `${wName}_Steer`;
        steerPivot.position.copy(wObj.position);
        const spinPivot = new THREE.Group();
        spinPivot.name = `${wName}_Spin`;
        wObj.position.set(0, 0, 0);
        spinPivot.add(wObj);
        steerPivot.add(spinPivot);
        parent.add(steerPivot);
        wheelRigs.push({
          steerPivot,
          spinPivot,
          isFront: wName === 'Wheel_FL' || wName === 'Wheel_FR',
        });
      }

      // Wrap SteeringWheel in its tilted steering-column pivot so local Z rotation aligns with the column shaft
      const swObj = modelRoot.getObjectByName('SteeringWheel');
      if (swObj && swObj.parent) {
        const swParent = swObj.parent;
        const colPivot = new THREE.Group();
        colPivot.name = 'SteeringColumnPivot';
        colPivot.position.copy(swObj.position);
        colPivot.quaternion.copy(swObj.quaternion);
        swObj.position.set(0, 0, 0);
        swObj.quaternion.identity();
        colPivot.add(swObj);
        hubCapGeo = new THREE.CylinderGeometry(0.036, 0.04, 0.014, 18);
        hubCapMat = new THREE.MeshStandardMaterial({
          color: '#cbd5e1',
          metalness: 0.85,
          roughness: 0.24,
          envMapIntensity: 1.6,
        });
        const hubCap = new THREE.Mesh(hubCapGeo, hubCapMat);
        hubCap.rotation.x = Math.PI / 2;
        hubCap.position.set(0, 0, -0.022);
        swObj.add(hubCap);
        swParent.add(colPivot);
        steeringWheel = swObj;
      }

      doorF1 = modelRoot.getObjectByName('Door_F1') ?? null;
      doorF2 = modelRoot.getObjectByName('Door_F2') ?? null;
      doorR = modelRoot.getObjectByName('Door_R') ?? null;

      chassisGroup.add(modelRoot);
    })
    .catch((err) => {
      console.error(`Failed loading Volgren Optimus (${busId}):`, err);
    });

  return {
    root,
    chassisGroup,
    spec,
    cockpitEyeLocal: new THREE.Vector3(0.72, 1.75, 4.82),
    seatAnchors,
    doorEntryLocal: new THREE.Vector3(-1.45, 0, 4.95),
    whenReady,

    setLivery(nextLivery: BusLivery) {
      currentLivery = nextLivery;
      applyBlankLiveryIfReady();
    },

    setDestination(lineCode: string, text: string, colorHex = variant.destColor) {
      const nextTex = createDestinationBoardTexture(lineCode, text, colorHex);
      destScreenMat.map = nextTex;
      destScreenMat.needsUpdate = true;
      destTex.dispose();
      destTex = nextTex;
    },

    updateVisuals(state: BusState, elapsedSec: number, nightFactor: number, inMenu = false) {
      for (const w of wheelRigs) {
        w.spinPivot.rotation.x = state.wheelSpin;
        if (w.isFront) {
          w.steerPivot.rotation.y = state.steerAngle;
        }
      }

      if (steeringWheel) {
        steeringWheel.rotation.z = -state.steerAngle * 5.8;
      }

      // Authentic inward-gliding bifold doors matched to FBX animation keyframes
      const dp = state.doorProgress;
      if (doorF1) {
        doorF1.position.x = -1.1883 + dp * 0.65;
        doorF1.rotation.y = dp * (Math.PI * 0.5);
      }
      if (doorF2) {
        doorF2.position.x = -1.1883 + dp * 0.65;
        doorF2.rotation.y = -dp * (Math.PI * 0.5);
      }
      if (doorR) {
        doorR.position.x = -1.188 + dp * 0.799;
        doorR.rotation.y = dp * (Math.PI * 0.5);
      }

      // Headlights & external emissives (keep light.visible=true to prevent shader recompilations)
      const hlOn = state.headlights || state.highBeams;
      headSpotL.visible = true;
      headSpotR.visible = true;
      headSpotL.intensity = inMenu ? 0 : state.highBeams ? 120 : hlOn ? 72 : 0;
      headSpotR.intensity = inMenu ? 0 : state.highBeams ? 120 : hlOn ? 72 : 0;
      headSpotL.distance = state.highBeams ? 115 : 80;
      headSpotR.distance = state.highBeams ? 115 : 80;

      if (lightMeshMat) {
        lightMeshMat.emissiveIntensity = inMenu
          ? 1.1
          : state.highBeams
            ? 3.8
            : hlOn
              ? 2.4
              : 0.75;
      }
      if (extMat) {
        extMat.emissiveIntensity = inMenu
          ? 0.65
          : state.brake > 0.08
            ? 1.75
            : hlOn
              ? 1.25
              : 0.55;
      }

      headGlowMat.opacity = hlOn ? (state.highBeams ? 0.96 : 0.72) : 0;
      for (const m of headGlows) m.visible = !inMenu && hlOn;

      const isBraking = state.brake > 0.08 || state.handbrake;
      const tailOpacity = isBraking ? 0.95 : hlOn ? 0.45 : 0;
      brakeGlowMat.opacity = tailOpacity;
      for (const m of brakeGlows) m.visible = !inMenu && tailOpacity > 0.05;

      const revOn = state.gear === 'R' && !inMenu;
      reverseGlowMat.opacity = revOn ? 0.92 : 0;
      for (const m of reverseGlows) m.visible = revOn;

      const blinkOn = !inMenu && Math.floor(elapsedSec * 2.5) % 2 === 0;
      const leftOn = blinkOn && (state.leftBlinker || state.hazards);
      const rightOn = blinkOn && (state.rightBlinker || state.hazards);
      leftBlinkMat.opacity = leftOn ? 0.95 : 0;
      rightBlinkMat.opacity = rightOn ? 0.95 : 0;
      for (const m of leftBlinkGlows) m.visible = leftOn;
      for (const m of rightBlinkGlows) m.visible = rightOn;

      // Interior cabin illumination (lights overhead dome strips & warm cabin fill without washing dark trim)
      const cabOn = !inMenu && (state.interiorLights || (state.doorsOpen && nightFactor > 0.25));
      if (intMat) {
        intMat.emissiveIntensity = cabOn ? 0.14 : inMenu ? 0.04 : 0.0;
      }
      ceilingLightMat.emissiveIntensity = cabOn ? 1.55 : inMenu ? 0.9 : 0.15;
      cabinPointLight.visible = true;
      cabinPointLight.intensity = inMenu ? 1.15 : cabOn ? 2.45 : 0;
      cabinFrontLight.visible = true;
      cabinFrontLight.intensity = inMenu ? 1.25 : cabOn ? 2.25 : 0;

      if (elapsedSec - lastDashDraw > 0.065) {
        lastDashDraw = elapsedSec;
        dashCluster.update(state, blinkOn);
      }
    },

    dispose() {
      disposed = true;
      destTex.dispose();
      destScreenMat.dispose();
      dashCluster.dispose();
      dashBezelGeo.dispose();
      dashBezelMat.dispose();
      dashScreenGeo.dispose();
      dashScreenMat.dispose();
      mirrorHousingGeo.dispose();
      mirrorGlassGeo.dispose();
      mirrorGlassMat.dispose();
      ceilingStripGeo.dispose();
      ceilingLightMat.dispose();
      hubCapGeo?.dispose();
      hubCapMat?.dispose();
      (contactShadow.material as THREE.Material).dispose();
      headGlowMat.dispose();
      brakeGlowMat.dispose();
      reverseGlowMat.dispose();
      leftBlinkMat.dispose();
      rightBlinkMat.dispose();
      extMat?.dispose();
      winMat?.dispose();
      intMat?.dispose();
      steeringMat?.dispose();
      wheelMat?.dispose();
      lightMeshMat?.dispose();
    },
  };
}
