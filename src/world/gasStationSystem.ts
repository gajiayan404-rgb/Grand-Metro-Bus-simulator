import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BoxCollider, BusState, DistrictId } from '../types/game';
import type { TextureLibrary } from '../graphics/textures';

export interface GasStationDef {
  id: string;
  name: string;
  district: DistrictId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  dieselPrice: string;
  gas91Price: string;
  gas95Price: string;
  bayWorldX: number;
  bayWorldZ: number;
}

export interface GasStationUpdateResult {
  inFuelZone: boolean;
  inServiceZone: boolean;
  refueling: boolean;
  servicing: boolean;
  completedNow: boolean;
  serviceCompletedNow: boolean;
  enteredNow: boolean;
  enteredServiceNow: boolean;
  stationName: string;
  fuelPct: number;
  hullPct: number;
  costDeducted: number;
}

export interface GasStationSystemRefs {
  group: THREE.Group;
  stations: readonly GasStationDef[];
  startStreaming: () => void;
  update: (
    dt: number,
    elapsedSec: number,
    nightFactor: number,
    bus: BusState,
    inMenu: boolean,
    playerCash: number
  ) => GasStationUpdateResult;
}

function toWorldXZ(cx: number, cz: number, yaw: number, lx: number, lz: number): { x: number; z: number } {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    x: cx + lx * cos + lz * sin,
    z: cz - lx * sin + lz * cos,
  };
}

function makeStationSite(
  id: string,
  name: string,
  district: DistrictId,
  x: number,
  y: number,
  z: number,
  yaw: number,
  dieselPrice: string,
  gas91Price: string,
  gas95Price: string
): GasStationDef {
  // Primary central canopy coach bay center (station-local x=-7.7, z=-10.3 after glb -PI/2 rotation)
  const bay = toWorldXZ(x, z, yaw, -7.7, -10.3);
  return {
    id,
    name,
    district,
    x,
    y,
    z,
    yaw,
    dieselPrice,
    gas91Price,
    gas95Price,
    bayWorldX: bay.x,
    bayWorldZ: bay.z,
  };
}

/**
 * Six roadside full-service Al-Drees Gas Station & Plaza complexes distributed across
 * Downtown, Harbor, Old Town, Suburbs, Coastal Promenade, and Highland Foothills on verified flat lots.
 * Local -X faces the adjacent city highway so both drive-through fuel lanes and the plaza service bay align parallel to road flow.
 */
export const GAS_STATIONS: readonly GasStationDef[] = [
  makeStationSite('gs_downtown', 'Central Metro Plaza', 'downtown', 125, 0, 45.5, -Math.PI / 2, '3.29', '3.39', '3.69'),
  makeStationSite('gs_harbor_ave', 'Harbor Express Station', 'harbor', 46.5, 0, 310, 0, '3.35', '3.45', '3.75'),
  makeStationSite('gs_oldtown', 'Old Town West Plaza', 'oldtown', -625, 0, 45.5, -Math.PI / 2, '3.19', '3.29', '3.59'),
  makeStationSite('gs_sunrise', 'Sunrise Parkway Station', 'suburbs', 465.5, 0, 320, 0, '3.25', '3.35', '3.65'),
  makeStationSite('gs_coastal', 'Ocean Promenade Station', 'harbor', -65, 0, 875.5, Math.PI / 2, '3.42', '3.52', '3.82'),
  makeStationSite('gs_highlands', 'Highland Ridge Station', 'highlands', 275, 0, -384.5, Math.PI / 2, '3.31', '3.41', '3.71'),
];

function createForecourtTarmacTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Deep clean slate tarmac base
  ctx.fillStyle = '#2d333d';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle asphalt mineral grain
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 34 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Faint concrete/tarmac expansion joints (realistic travel plaza slabs)
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.36)';
  ctx.lineWidth = 2;
  for (const pos of [0, 128, 256, 384]) {
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, 512);
    ctx.moveTo(0, pos);
    ctx.lineTo(512, pos);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createPriceSignTexture(
  stationName: string,
  dieselPrice: string,
  gas91Price: string,
  gas95Price: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#091529';
  ctx.fillRect(0, 0, 256, 512);

  // Royal Blue & White Architectural Header matching Gas_station_5 canopy livery
  ctx.fillStyle = '#0f258a';
  ctx.fillRect(10, 14, 236, 102);
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 14, 236, 102);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 34px "Segoe UI", sans-serif';
  ctx.fillText('AL-DREES', 128, 52);
  ctx.fillStyle = '#93c5fd';
  ctx.font = '800 17px "Segoe UI", sans-serif';
  ctx.fillText(stationName.toUpperCase().slice(0, 20), 128, 92);

  // Auto Diesel LED Panel
  ctx.fillStyle = '#041410';
  ctx.fillRect(16, 130, 224, 106);
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 130, 224, 106);
  ctx.fillStyle = '#7dd3fc';
  ctx.font = '800 19px "Segoe UI", sans-serif';
  ctx.fillText('AUTO DIESEL', 128, 156);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '900 46px "Consolas", monospace';
  ctx.fillText(`$${dieselPrice}`, 128, 204);

  // Green 91 LED Panel (matches GLB 91 green decals)
  ctx.fillStyle = '#051a0c';
  ctx.fillRect(16, 248, 224, 92);
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 248, 224, 92);
  ctx.fillStyle = '#86efac';
  ctx.font = '800 18px "Segoe UI", sans-serif';
  ctx.fillText('UNLEADED 91', 128, 272);
  ctx.fillStyle = '#4ade80';
  ctx.font = '900 40px "Consolas", monospace';
  ctx.fillText(`$${gas91Price}`, 128, 314);

  // Red 95 LED Panel (matches GLB 95 red decals)
  ctx.fillStyle = '#1d070a';
  ctx.fillRect(16, 352, 224, 92);
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 352, 224, 92);
  ctx.fillStyle = '#fca5a5';
  ctx.font = '800 18px "Segoe UI", sans-serif';
  ctx.fillText('PREMIUM 95', 128, 376);
  ctx.fillStyle = '#f87171';
  ctx.font = '900 40px "Consolas", monospace';
  ctx.fillText(`$${gas95Price}`, 128, 418);

  // Bottom 24H Fleet Tag
  ctx.fillStyle = '#0f258a';
  ctx.fillRect(16, 456, 224, 44);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 20px "Segoe UI", sans-serif';
  ctx.fillText('FUEL & SERVICE OPEN', 128, 478);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBayDecalTexture(
  title: string,
  subtitle: string,
  borderHex: string,
  fillRgba: string,
  titleHex: string,
  subHex: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 512);

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 10;
  ctx.setLineDash([28, 16]);
  ctx.strokeRect(16, 16, 224, 480);

  ctx.setLineDash([]);
  ctx.fillStyle = fillRgba;
  ctx.fillRect(20, 20, 216, 472);

  // Directional entry arrows at both ends (drive-through either way)
  ctx.fillStyle = borderHex;
  for (const [ay, dir] of [[84, -1], [428, 1]] as const) {
    ctx.beginPath();
    ctx.moveTo(128, ay + dir * 24);
    ctx.lineTo(156, ay - dir * 10);
    ctx.lineTo(100, ay - dir * 10);
    ctx.closePath();
    ctx.fill();
  }

  ctx.fillStyle = titleHex;
  ctx.font = '900 30px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 128, 224);
  ctx.fillStyle = subHex;
  ctx.font = '800 20px "Segoe UI", sans-serif';
  ctx.fillText(subtitle, 128, 274);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function addRotatedBoxCollider(
  colliders: BoxCollider[],
  cx: number,
  cz: number,
  yaw: number,
  minLx: number,
  maxLx: number,
  minLz: number,
  maxLz: number,
  maxY: number,
  kind: BoxCollider['kind']
): void {
  const corners = [
    toWorldXZ(cx, cz, yaw, minLx, minLz),
    toWorldXZ(cx, cz, yaw, maxLx, minLz),
    toWorldXZ(cx, cz, yaw, maxLx, maxLz),
    toWorldXZ(cx, cz, yaw, minLx, maxLz),
  ];
  colliders.push({
    minX: Math.min(...corners.map((p) => p.x)),
    maxX: Math.max(...corners.map((p) => p.x)),
    minZ: Math.min(...corners.map((p) => p.z)),
    maxZ: Math.max(...corners.map((p) => p.z)),
    maxY,
    kind,
  });
}

export function createGasStationSystem(
  textures: TextureLibrary,
  colliders: BoxCollider[],
  opts?: { deferStream?: boolean }
): GasStationSystemRefs {
  const group = new THREE.Group();
  const fuelBayDecalTex = createBayDecalTexture(
    'FUEL BAY',
    'SLOW TO REFUEL',
    '#22c55e',
    'rgba(34, 197, 94, 0.16)',
    '#4ade80',
    '#fef08a'
  );
  const serviceBayDecalTex = createBayDecalTexture(
    'SERVICE BAY',
    'HULL & TIRE CARE',
    '#38bdf8',
    'rgba(56, 189, 248, 0.16)',
    '#7dd3fc',
    '#e0f2fe'
  );

  // Clean PBR forecourt pavement (bespoke travel-plaza slate tarmac without street centerlines)
  const forecourtTarmacTex = createForecourtTarmacTexture();
  const rampTarmacTex = forecourtTarmacTex.clone();
  rampTarmacTex.repeat.set(1, 5);
  rampTarmacTex.needsUpdate = true;

  const apronMat = new THREE.MeshPhysicalMaterial({
    map: forecourtTarmacTex,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.72,
    metalness: 0.08,
    clearcoat: 0.16,
  });
  const rampMat = new THREE.MeshPhysicalMaterial({
    map: rampTarmacTex,
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.74,
    metalness: 0.08,
    clearcoat: 0.14,
  });
  const sidewalkTrimMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkMap,
    roughness: 0.78,
    metalness: 0.06,
  });
  const canopyLedMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    emissive: '#fff4de',
    emissiveIntensity: 0.9,
    roughness: 0.15,
  });
  const serviceKioskMat = new THREE.MeshPhysicalMaterial({
    color: '#0f258a',
    roughness: 0.28,
    metalness: 0.28,
    clearcoat: 0.72,
  });
  const serviceScreenMat = new THREE.MeshStandardMaterial({
    color: '#082f49',
    emissive: '#38bdf8',
    emissiveIntensity: 1.1,
    roughness: 0.2,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.75,
    roughness: 0.28,
  });

  // Shared GLB materials tracked so day/night lighting can animate storefront windows & displays smoothly
  const glassMaterials: THREE.MeshStandardMaterial[] = [];
  const screenMaterials: THREE.MeshStandardMaterial[] = [];
  const signMaterials: THREE.MeshStandardMaterial[] = [];

  const stationHandles: Array<{
    def: GasStationDef;
    root: THREE.Group;
    fuelBayMat: THREE.MeshBasicMaterial;
    serviceBayMat: THREE.MeshBasicMaterial;
    beaconMesh: THREE.Mesh;
    beaconMat: THREE.MeshBasicMaterial;
    glbClone: THREE.Object3D | null;
  }> = [];

  // Single pooled canopy PointLight at group level so distance-culling stations never alters scene light count (prevents D3D11 shader recompile stalls)
  const gasCanopyLight = new THREE.PointLight('#fff0d6', 0, 56, 1.85);
  gasCanopyLight.visible = true;
  group.add(gasCanopyLight);

  for (const st of GAS_STATIONS) {
    const stGroup = new THREE.Group();
    stGroup.position.set(st.x, st.y, st.z);
    stGroup.rotation.y = st.yaw;
    group.add(stGroup);

    // 1. Clean Full-Site Tarmac Forecourt Apron + Continuous Highway Curb-Cut Apron (-X facing main road)
    const forecourtPad = new THREE.Mesh(new THREE.BoxGeometry(58.0, 0.06, 58.0), apronMat);
    forecourtPad.position.set(0, -0.021, 0);
    forecourtPad.receiveShadow = true;
    stGroup.add(forecourtPad);

    // Continuous full-frontage curb-cut asphalt bridge (-X) sitting cleanly below road crown (y=+0.008 vs road +0.02)
    // so zero green grass verge peeks between highway edge and station forecourt
    const frontageApron = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.06, 56.0), rampMat);
    frontageApron.position.set(-33.8, -0.022, 0);
    frontageApron.receiveShadow = true;
    stGroup.add(frontageApron);

    // Pedestrian concrete walkway apron directly alongside the L-shaped convenience plaza storefronts
    const backWalk = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.1, 37.5), sidewalkTrimMat);
    backWalk.position.set(14.8, 0.04, -2.0);
    backWalk.receiveShadow = true;
    stGroup.add(backWalk);

    const sideWalk = new THREE.Mesh(new THREE.BoxGeometry(36.0, 0.1, 4.2), sidewalkTrimMat);
    sideWalk.position.set(-1.5, 0.04, 14.4);
    sideWalk.receiveShadow = true;
    stGroup.add(sideWalk);

    // 2. Recessed Canopy Downlight LED Arrays under GLB Canopy ceiling (y=7.20m)
    for (const stripLx of [-20.1, -11.4, -7.7, -3.8]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.05, 17.5), canopyLedMat);
      strip.position.set(stripLx, 7.18, -10.3);
      stGroup.add(strip);
    }

    // 3. Working Interactive Drive-Through Fuel Bays (Lane 1 Street Express + Lane 2 Central Dual-Pump)
    const fuelBayMat = new THREE.MeshBasicMaterial({
      map: fuelBayDecalTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    for (const bayLx of [-20.1, -7.7]) {
      const bayPlane = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 15.6), fuelBayMat);
      bayPlane.rotation.x = -Math.PI / 2;
      bayPlane.position.set(bayLx, 0.035, -10.3);
      stGroup.add(bayPlane);
    }

    // Overhead status ring above Center Fuel Bay indicating live status
    const beaconMat = new THREE.MeshBasicMaterial({
      color: '#22c55e',
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const beaconMesh = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.9, 28), beaconMat);
    beaconMesh.rotation.x = -Math.PI / 2;
    beaconMesh.position.set(-7.7, 0.055, -10.3);
    stGroup.add(beaconMesh);

    // 4. Working Plaza Express Service & Tire Care Bay (directly beside storefront courtyard)
    const serviceBayMat = new THREE.MeshBasicMaterial({
      map: serviceBayDecalTex,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const servicePlane = new THREE.Mesh(new THREE.PlaneGeometry(5.0, 14.5), serviceBayMat);
    servicePlane.rotation.x = -Math.PI / 2;
    servicePlane.position.set(8.2, 0.035, -6.0);
    stGroup.add(servicePlane);

    // Interactive Air / Tire & Diagnostic Kiosk Cabinet right on Plaza Sidewalk next to Service Bay
    const diagBase = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.85, 1.15), serviceKioskMat);
    diagBase.position.set(13.8, 0.96, -6.0);
    diagBase.castShadow = true;
    stGroup.add(diagBase);
    const diagCap = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 1.3), steelMat);
    diagCap.position.set(13.8, 1.96, -6.0);
    stGroup.add(diagCap);
    const diagScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.52), serviceScreenMat);
    diagScreen.rotation.y = -Math.PI / 2;
    diagScreen.position.set(13.31, 1.32, -6.0);
    stGroup.add(diagScreen);

    // 5. Tall Roadside AL-DREES Digital Fuel Price & Service Pylon (canted slightly to face oncoming highway drivers)
    const signTex = createPriceSignTexture(st.name, st.dieselPrice, st.gas91Price, st.gas95Price);
    const pylonGroup = new THREE.Group();
    pylonGroup.position.set(-28.0, 0, -25.0);
    pylonGroup.rotation.y = Math.PI * 0.34;
    stGroup.add(pylonGroup);

    for (const px of [-0.65, 0.65]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.28, 8.8, 0.28), steelMat);
      pole.position.set(0, 4.4, px);
      pole.castShadow = true;
      pylonGroup.add(pole);
    }
    const boardMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: '#ffffff',
      emissiveIntensity: 0.62,
      roughness: 0.26,
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.42, 5.4, 2.7), boardMat);
    board.position.set(0, 6.1, 0);
    board.castShadow = true;
    pylonGroup.add(board);

    // 6. Precision BoxColliders strictly around Plaza Wings, Pump Islands, Cashier Kiosk, and Price Totem
    //    Keeps Express Fuel Lane [-24.5..-15.6], Center Fuel Bay [-12.3..-3.1], and Plaza Service Bay [+1.8..+15.8] 100% open!
    addRotatedBoxCollider(colliders, st.x, st.z, st.yaw, 17.0, 27.15, -20.1, 26.7, 9.6, 'building');
    addRotatedBoxCollider(colliders, st.x, st.z, st.yaw, -19.95, 27.15, 16.5, 26.7, 9.6, 'building');
    addRotatedBoxCollider(colliders, st.x, st.z, st.yaw, -15.4, -12.6, -19.85, -0.7, 3.8, 'prop');
    addRotatedBoxCollider(colliders, st.x, st.z, st.yaw, -2.75, 0.05, -19.85, -0.7, 3.8, 'prop');
    addRotatedBoxCollider(colliders, st.x, st.z, st.yaw, -10.3, -5.4, -26.3, -23.5, 3.6, 'prop');
    addRotatedBoxCollider(colliders, st.x, st.z, st.yaw, -29.0, -26.7, -26.0, -23.6, 8.8, 'prop');

    stationHandles.push({
      def: st,
      root: stGroup,
      fuelBayMat,
      serviceBayMat,
      beaconMesh,
      beaconMat,
      glbClone: null,
    });
  }

  // Stream & optimize-tune the compiled gas_station_5.glb ONCE and instance cleanly across all sites
  const isBrowserHttp =
    typeof window !== 'undefined' &&
    typeof Image !== 'undefined' &&
    Boolean(window.location?.protocol?.startsWith('http'));

  let streamStarted = false;
  const startStreaming = () => {
    if (streamStarted || !isBrowserHttp) return;
    streamStarted = true;
    new GLTFLoader().load(
      '/models/props/gas_station_5.glb',
      (gltf) => {
        gltf.scene.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.castShadow =
              mesh.name.includes('Canopy_04_-_DefaultASAS') ||
              mesh.name.includes('Plaza_04_-_Default33443');
            mesh.receiveShadow = true;

            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const rawMat of mats) {
              if (!rawMat) continue;
              const m = rawMat as THREE.MeshStandardMaterial;
              m.envMapIntensity = 0.72;
              if (m.map) {
                m.map.anisotropy = 4;
                m.map.needsUpdate = true;
              }
              if (
                mesh.name.startsWith('Canopy_04_-_SDSD') ||
                mesh.name.startsWith('Sign_') ||
                mesh.name.startsWith('PlazaGlass_')
              ) {
                m.polygonOffset = true;
                m.polygonOffsetFactor = -1;
                m.polygonOffsetUnits = -1;
              }
              if (mesh.name.startsWith('PlazaGlass_')) {
                m.roughness = 0.09;
                m.metalness = 0.84;
                m.emissive = new THREE.Color('#ffd082');
                m.emissiveIntensity = 0.03;
                if (!glassMaterials.includes(m)) glassMaterials.push(m);
              } else if (mesh.name.includes('14_-_Default')) {
                m.emissive = new THREE.Color('#22c55e');
                m.emissiveIntensity = 0.65;
                if (!screenMaterials.includes(m)) screenMaterials.push(m);
              } else if (mesh.name.startsWith('Sign_') || mesh.name.includes('SDDD')) {
                m.emissive = m.color.clone().multiplyScalar(0.28);
                m.emissiveIntensity = 0.4;
                if (!signMaterials.includes(m)) signMaterials.push(m);
              }
            }
          }
        });

        for (const h of stationHandles) {
          const clone = gltf.scene.clone(true);
          // Rotate +Z GLB facade to -X road side so drive-through pump bays run parallel to the main highway
          clone.rotation.y = -Math.PI / 2;
          clone.position.set(0, 0.018, 0);
          h.glbClone = clone;
          h.root.add(clone);
        }
      },
      undefined,
      (err) => console.error('Failed to load gas_station_5.glb:', err)
    );
  };
  if (!opts?.deferStream) {
    startStreaming();
  }

  let wasInFuel = false;
  let wasInService = false;
  let wasTankFull = false;
  let wasHullFull = false;
  let feeAccum = 0;

  return {
    group,
    stations: GAS_STATIONS,
    startStreaming,
    update(dt, elapsedSec, nightFactor, bus, inMenu, playerCash) {
      const result: GasStationUpdateResult = {
        inFuelZone: false,
        inServiceZone: false,
        refueling: false,
        servicing: false,
        completedNow: false,
        serviceCompletedNow: false,
        enteredNow: false,
        enteredServiceNow: false,
        stationName: '',
        fuelPct: bus.fuel,
        hullPct: bus.hull,
        costDeducted: 0,
      };

      // Dynamic day/night station illumination across shared materials (HDR-balanced to avoid bloom blowout)
      canopyLedMat.emissiveIntensity = THREE.MathUtils.lerp(0.55, 1.55, nightFactor);
      serviceScreenMat.emissiveIntensity = THREE.MathUtils.lerp(0.65, 1.45, nightFactor);
      for (const gm of glassMaterials) {
        gm.emissiveIntensity = THREE.MathUtils.lerp(0.02, 0.42, nightFactor);
      }
      for (const sm of screenMaterials) {
        sm.emissiveIntensity = THREE.MathUtils.lerp(0.4, 1.25, nightFactor);
      }
      for (const sgn of signMaterials) {
        sgn.emissiveIntensity = THREE.MathUtils.lerp(0.15, 0.75, nightFactor);
      }

      let activeFuelStation: (typeof stationHandles)[number] | null = null;
      let activeServiceStation: (typeof stationHandles)[number] | null = null;
      let nearestCanopyStation: GasStationDef | null = null;
      let nearestCanopyDistSq = 180 * 180;

      for (const h of stationHandles) {
        const dx = bus.x - h.def.x;
        const dz = bus.z - h.def.z;
        const distSq = dx * dx + dz * dz;

        // Distance-cull heavy station complexes (> 680m away) for silky open-world frame pacing
        h.root.visible = !inMenu && distSq < 680 * 680;
        if (h.glbClone) {
          h.glbClone.visible = !inMenu && distSq < 420 * 420;
        }

        if (!inMenu && distSq < nearestCanopyDistSq) {
          nearestCanopyDistSq = distSq;
          nearestCanopyStation = h.def;
        }

        if (!inMenu && distSq < 60 * 60 && Math.abs(bus.y - h.def.y) < 2.2) {
          const cos = Math.cos(h.def.yaw);
          const sin = Math.sin(h.def.yaw);
          const lx = dx * cos - dz * sin;
          const lz = dx * sin + dz * cos;

          const inExpressLane = Math.abs(lx - -20.1) < 4.4 && Math.abs(lz - -10.3) < 11.5;
          const inCenterLane = Math.abs(lx - -7.7) < 4.6 && Math.abs(lz - -10.3) < 11.5;
          const inPlazaService = Math.abs(lx - 8.2) < 4.6 && Math.abs(lz - -6.0) < 10.5;

          if (inExpressLane || inCenterLane) {
            activeFuelStation = h;
          } else if (inPlazaService) {
            activeServiceStation = h;
          }
        }

        h.fuelBayMat.opacity =
          activeFuelStation === h
            ? 0.86 + Math.sin(elapsedSec * 6.2) * 0.14
            : 0.54 + Math.sin(elapsedSec * 2.4) * 0.12;
        h.serviceBayMat.opacity =
          activeServiceStation === h
            ? 0.86 + Math.sin(elapsedSec * 6.2) * 0.14
            : 0.52 + Math.sin(elapsedSec * 2.2) * 0.12;

        if (activeFuelStation === h) {
          h.beaconMat.color.setHex(bus.fuel >= 99.8 ? 0x38bdf8 : bus.speedKmh < 16 ? 0xfbbf24 : 0x22c55e);
          const pulse = 1.0 + Math.sin(elapsedSec * 6.5) * 0.14;
          h.beaconMesh.scale.set(pulse, pulse, 1);
          h.beaconMat.opacity = 0.78;
        } else {
          h.beaconMat.color.setHex(0x22c55e);
          h.beaconMesh.scale.set(1, 1, 1);
          h.beaconMat.opacity = 0.34;
        }
      }

      if (nearestCanopyStation) {
        const cos = Math.cos(nearestCanopyStation.yaw);
        const sin = Math.sin(nearestCanopyStation.yaw);
        gasCanopyLight.position.set(
          nearestCanopyStation.x + -12.5 * cos + -10.3 * sin,
          nearestCanopyStation.y + 6.4,
          nearestCanopyStation.z - -12.5 * sin + -10.3 * cos
        );
        gasCanopyLight.intensity = THREE.MathUtils.lerp(0.8, 6.8, nightFactor);
      } else {
        gasCanopyLight.intensity = 0;
      }

      if (activeFuelStation) {
        result.inFuelZone = true;
        result.stationName = activeFuelStation.def.name;
        result.enteredNow = !wasInFuel;

        if (bus.speedKmh < 16) {
          if (bus.fuel < 99.8) {
            result.refueling = true;
            const prevFuel = bus.fuel;
            bus.fuel = Math.min(100, bus.fuel + dt * 20);
            const addedFuel = bus.fuel - prevFuel;
            const dieselRate = Number.parseFloat(activeFuelStation.def.dieselPrice) || 3.29;
            feeAccum += addedFuel * (dieselRate * 0.045);
            if (feeAccum >= 1 && playerCash >= 1) {
              const charge = Math.min(playerCash, Math.floor(feeAccum));
              feeAccum -= charge;
              result.costDeducted = charge;
            }
            if (bus.fuel >= 99.8 && !wasTankFull) {
              result.completedNow = true;
            }
          }
          wasTankFull = bus.fuel >= 99.8;
        }
        result.fuelPct = bus.fuel;
      } else if (activeServiceStation) {
        result.inServiceZone = true;
        result.stationName = activeServiceStation.def.name;
        result.enteredServiceNow = !wasInService;

        if (bus.speedKmh < 16) {
          if (bus.hull < 99.8) {
            result.servicing = true;
            const prevHull = bus.hull;
            bus.hull = Math.min(100, bus.hull + dt * 16);
            const repaired = bus.hull - prevHull;
            feeAccum += repaired * 0.25;
            if (feeAccum >= 1 && playerCash >= 1) {
              const charge = Math.min(playerCash, Math.floor(feeAccum));
              feeAccum -= charge;
              result.costDeducted = charge;
            }
            if (bus.hull >= 99.8 && !wasHullFull) {
              result.serviceCompletedNow = true;
            }
          }
          wasHullFull = bus.hull >= 99.8;
        }
        result.hullPct = bus.hull;
      } else {
        wasTankFull = false;
        wasHullFull = false;
        feeAccum = 0;
      }

      wasInFuel = result.inFuelZone;
      wasInService = result.inServiceZone;
      return result;
    },
  };
}
