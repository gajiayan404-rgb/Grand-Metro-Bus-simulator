import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoxCollider } from '../types/game';
import type { TextureLibrary } from '../graphics/textures';

export const CENTRAL_DEPOT_ANCHOR = {
  islandCenterX: -16.0,
  islandCenterZ: 68.0,
  busBayX: -10.6,
  busBayZ: 74.0,
  busBayHeading: 0,
};

/**
 * Returns true if (x, z) falls inside the Central Bus Depot driveway apron or island
 * so trees, streetlamps, bollards, side-props, and grass never protrude onto the depot.
 */
export function isInCentralDepotLot(x: number, z: number, margin = 0): boolean {
  return (
    x >= -26.0 - margin &&
    x <= -7.5 + margin &&
    z >= 32.0 - margin &&
    z <= 104.0 + margin
  );
}

function createCobblePaverTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const btx = b.getContext('2d')!;

  ctx.fillStyle = '#8b8f94';
  ctx.fillRect(0, 0, 512, 512);
  btx.fillStyle = '#505050';
  btx.fillRect(0, 0, 512, 512);

  const cols = 16;
  const rows = 8;
  const bw = 512 / cols;
  const bh = 512 / rows;
  let seed = 4123;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const px = col * bw + offset;
      const py = r * bh;
      const shade = 128 + Math.floor((rand() - 0.5) * 28);
      const warm = Math.floor((rand() - 0.5) * 10);
      ctx.fillStyle = `rgb(${shade + warm},${shade + 2},${shade - warm})`;
      ctx.fillRect(px + 1.5, py + 1.5, bw - 3, bh - 3);
      btx.fillStyle = `rgb(${180 + Math.floor((rand() - 0.5) * 35)},${180},${180})`;
      btx.fillRect(px + 1.5, py + 1.5, bw - 3, bh - 3);
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3.2, 24.0);
  map.anisotropy = 8;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3.2, 24.0);
  bumpMap.anisotropy = 4;
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

function createArchitecturalConcreteTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const b = document.createElement('canvas');
  b.width = 512;
  b.height = 512;
  const btx = b.getContext('2d')!;

  ctx.fillStyle = '#aeb3b9';
  ctx.fillRect(0, 0, 512, 512);
  btx.fillStyle = '#808080';
  btx.fillRect(0, 0, 512, 512);

  let seed = 8821;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 152 + Math.floor((rand() - 0.5) * 44);
    ctx.fillStyle = `rgb(${v},${v + 1},${v + 3})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 110 + Math.floor(rand() * 55);
    btx.fillStyle = `rgb(${bv},${bv},${bv})`;
    btx.fillRect(x, y, 2, 2);
  }

  // Faint cast-concrete formwork panel seams
  ctx.strokeStyle = 'rgba(71, 85, 105, 0.24)';
  ctx.lineWidth = 2;
  for (let p = 0; p < 512; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.anisotropy = 8;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(b);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 2);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

function createZigZagLineTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 512);

  // Curb-side outer yellow stripe + iconic zig-zag teeth along boarding zone
  ctx.fillStyle = '#eab308';
  ctx.fillRect(6, 0, 10, 512);

  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 11;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  const teeth = 4;
  const step = 512 / teeth;
  ctx.moveTo(20, 0);
  for (let i = 0; i < teeth; i++) {
    ctx.lineTo(114, i * step + step * 0.5);
    ctx.lineTo(20, (i + 1) * step);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 12);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createBusStopBadgeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 5;
  ctx.strokeRect(3, 3, 250, 122);

  // Classic European/Metro blue bus icon badge + route numbers
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(10, 10, 68, 54);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(22, 18, 44, 24);
  ctx.beginPath();
  ctx.arc(30, 52, 5, 0, Math.PI * 2);
  ctx.arc(58, 52, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 22px sans-serif';
  ctx.fillText('BUS', 88, 32);
  ctx.fillText('DEPOT', 88, 56);

  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 2;
  ctx.strokeRect(12, 72, 232, 46);
  ctx.font = 'bold 24px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('101 | 204 | 305', 128, 103);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTotemBoardTextures(): [
  THREE.CanvasTexture,
  THREE.CanvasTexture,
  THREE.CanvasTexture,
] {
  // Panel 1: Departures Timetable Board
  const makeBoard = (drawFn: (ctx: CanvasRenderingContext2D) => void) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 256, 512);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 252, 508);
    drawFn(ctx);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    return tex;
  };

  const t1 = makeBoard((ctx) => {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(10, 12, 236, 74);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('GRAND METRO DEPOT', 20, 38);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('DEPARTURES / SALIDAS', 20, 64);

    const routes = [
      ['101', 'METRO CORE LOOP', '06:00 - 23:45'],
      ['204', 'HARBOR EXPRESS', '06:15 - 23:30'],
      ['305', 'HIGHLAND SUMMIT', '07:00 - 22:00'],
      ['408', 'TOKYO SKYWAY', '06:30 - 23:00'],
    ];
    routes.forEach(([code, name, hrs], idx) => {
      const y = 112 + idx * 92;
      ctx.fillStyle = '#991b1b';
      ctx.fillRect(14, y, 54, 34);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 20px monospace';
      ctx.fillText(code, 22, y + 24);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText(name, 78, y + 22);
      ctx.fillStyle = '#475569';
      ctx.font = '13px monospace';
      ctx.fillText(hrs + ' · EVERY 10M', 16, y + 58);
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(14, y + 72, 228, 2);
    });
  });

  const t2 = makeBoard((ctx) => {
    ctx.fillStyle = '#991b1b';
    ctx.font = '900 22px sans-serif';
    ctx.fillText('METRO EXPRESS', 20, 48);
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('CENTRAL HUB CORRIDOR MAP', 20, 72);

    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(46, 118);
    ctx.lineTo(46, 448);
    ctx.moveTo(46, 220);
    ctx.lineTo(192, 160);
    ctx.moveTo(46, 330);
    ctx.lineTo(205, 360);
    ctx.stroke();

    for (const [x, y, label] of [
      [46, 118, 'HARBOR BRIDGE'],
      [46, 220, 'CENTRAL DEPOT *'],
      [46, 330, 'OLD TOWN PLAZA'],
      [46, 448, 'UNIVERSITY GATE'],
      [192, 160, 'SUNRISE TECH'],
      [205, 360, 'HIGHLAND PASS'],
    ] as const) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#991b1b';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px sans-serif';
      ctx.fillText(label, x + 14, y + 4);
    }
  });

  const t3 = makeBoard((ctx) => {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(14, 14, 228, 390);
    ctx.strokeStyle = '#b91c1c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(128, 30);
    ctx.lineTo(128, 380);
    ctx.moveTo(30, 210);
    ctx.lineTo(220, 210);
    ctx.moveTo(60, 100);
    ctx.lineTo(196, 310);
    ctx.stroke();

    ctx.fillStyle = '#b91c1c';
    ctx.font = '900 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('^ N', 200, 466);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('TRANSIT DISTRICT PLAN', 18, 464);
  });

  return [t1, t2, t3];
}

function createTeakWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8b5a36';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    ctx.fillStyle = y % 64 === 0 ? '#784826' : '#9a653d';
    ctx.fillRect(0, y, 256, 29);
    ctx.fillStyle = '#472a15';
    ctx.fillRect(0, y + 29, 256, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Builds a Stadium / Capsule 2D THREE.Shape centered on origin with semicircular Z endcaps */
function createCapsuleShape(halfX: number, halfStraightZ: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-halfX, -halfStraightZ);
  s.absarc(0, -halfStraightZ, halfX, Math.PI, 0, false);
  s.lineTo(halfX, halfStraightZ);
  s.absarc(0, halfStraightZ, halfX, 0, Math.PI, false);
  s.closePath();
  return s;
}

/**
 * Builds the architectural modern Central Bus Depot at (-16.0, 68) beside Grand Metro Ave:
 * rounded cobblestone island, yellow zig-zag boarding markings, sculpted pierced concrete
 * cantilever piers, slanted reflective curtain-wall terminal lounge, curved white rib skylight
 * pergola casting striped sunlight shadows, oak benches, and triple route-map totems.
 */
export function buildCentralBusDepot(
  textures: TextureLibrary,
  colliders: BoxCollider[],
  nightGlowMats: Array<{ mat: THREE.MeshStandardMaterial; day: number; night: number }>
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'central_bus_depot';
  group.position.set(CENTRAL_DEPOT_ANCHOR.islandCenterX, 0, CENTRAL_DEPOT_ANCHOR.islandCenterZ);

  const pavers = createCobblePaverTexture();
  const concrete = createArchitecturalConcreteTexture();
  const zigzagTex = createZigZagLineTexture();
  const badgeTex = createBusStopBadgeTexture();
  const [totemT1, totemT2, totemT3] = createTotemBoardTextures();
  const woodTex = createTeakWoodTexture();

  // Shared PBR Materials
  const asphaltApronMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    roughnessMap: textures.asphaltRoughness,
    bumpMap: textures.asphaltBump,
    bumpScale: 0.04,
    roughness: 0.88,
    envMapIntensity: 0.45,
  });

  const paverMat = new THREE.MeshStandardMaterial({
    map: pavers.map,
    bumpMap: pavers.bumpMap,
    bumpScale: 0.03,
    roughness: 0.84,
    metalness: 0.04,
    envMapIntensity: 0.55,
  });

  const curbStoneMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    roughness: 0.72,
    metalness: 0.06,
    envMapIntensity: 0.5,
  });

  const concreteMat = new THREE.MeshStandardMaterial({
    map: concrete.map,
    bumpMap: concrete.bumpMap,
    bumpScale: 0.025,
    color: '#c2c7ce',
    roughness: 0.78,
    metalness: 0.05,
    envMapIntensity: 0.55,
  });

  const glassCurtainMat = new THREE.MeshPhysicalMaterial({
    color: '#1e3242',
    roughness: 0.035,
    metalness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    ior: 1.52,
    reflectivity: 0.95,
    envMapIntensity: 2.3,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const pergolaGlassMat = new THREE.MeshStandardMaterial({
    color: '#9bb8cf',
    roughness: 0.16,
    metalness: 0.28,
    envMapIntensity: 1.5,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mullionMat = new THREE.MeshStandardMaterial({
    color: '#d8dee6',
    metalness: 0.78,
    roughness: 0.26,
    envMapIntensity: 1.35,
  });

  const whiteRibMat = new THREE.MeshStandardMaterial({
    color: '#f1f5f9',
    roughness: 0.38,
    metalness: 0.18,
    envMapIntensity: 0.95,
  });

  const oakBenchMat = new THREE.MeshStandardMaterial({
    map: woodTex,
    roughness: 0.56,
    metalness: 0.05,
  });

  const limeAccentMat = new THREE.MeshStandardMaterial({
    color: '#a3e635',
    emissive: '#84cc16',
    emissiveIntensity: 0.22,
    roughness: 0.3,
  });
  nightGlowMats.push({ mat: limeAccentMat, day: 0.22, night: 1.35 });

  const ceilingStripMat = new THREE.MeshStandardMaterial({
    color: '#fffbeb',
    emissive: '#fde68a',
    emissiveIntensity: 0.18,
    roughness: 0.25,
  });
  nightGlowMats.push({ mat: ceilingStripMat, day: 0.18, night: 1.95 });

  const badgeMat = new THREE.MeshStandardMaterial({
    map: badgeTex,
    emissive: '#e2e8f0',
    emissiveMap: badgeTex,
    emissiveIntensity: 0.08,
    roughness: 0.38,
  });
  nightGlowMats.push({ mat: badgeMat, day: 0.08, night: 0.65 });

  // =========================================================================
  // 1. TARMAC LOADING APRON & YELLOW ZIG-ZAG BOARDING MARKINGS
  // =========================================================================
  // Covers driveway between Central Ave (x=-7.5 -> local +8.5) and rear transit lane (x=-24.5 -> local -8.5)
  const apronMesh = new THREE.Mesh(new THREE.PlaneGeometry(17.0, 72.0), asphaltApronMat);
  apronMesh.rotation.x = -Math.PI / 2;
  apronMesh.position.set(0.0, 0.015, 0);
  apronMesh.receiveShadow = true;
  group.add(apronMesh);

  const westBorderCurb = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 72.0), curbStoneMat);
  westBorderCurb.position.set(-8.5, 0.07, 0);
  westBorderCurb.receiveShadow = true;
  group.add(westBorderCurb);

  // Iconic amber-yellow zig-zag bus loading strip along +X front curb (local x=+3.3 .. +4.7)
  const zigzagMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 52.0),
    new THREE.MeshBasicMaterial({
      map: zigzagTex,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  zigzagMesh.rotation.x = -Math.PI / 2;
  zigzagMesh.position.set(4.1, 0.028, 0);
  group.add(zigzagMesh);

  // =========================================================================
  // 2. ROUNDED GRANITE CURB & HERRINGBONE PAVER BOARDING ISLAND (56m x 6.6m)
  // =========================================================================
  const curbShape = createCapsuleShape(3.48, 24.5);
  const curbGeo = new THREE.ExtrudeGeometry(curbShape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.04,
    bevelSegments: 2,
    curveSegments: 24,
  });
  curbGeo.rotateX(Math.PI / 2);
  curbGeo.translate(0, 0.17, 0);
  const curbMesh = new THREE.Mesh(curbGeo, curbStoneMat);
  curbMesh.receiveShadow = true;
  group.add(curbMesh);

  const islandShape = createCapsuleShape(3.26, 24.45);
  const islandGeo = new THREE.ExtrudeGeometry(islandShape, {
    depth: 0.03,
    bevelEnabled: false,
    curveSegments: 24,
  });
  islandGeo.rotateX(-Math.PI / 2);
  // Tile UVs cleanly onto top paver face (world meters)
  const ipos = islandGeo.attributes.position as THREE.BufferAttribute;
  const iuv = islandGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < ipos.count; i++) {
    iuv.setXY(i, (ipos.getX(i) + 3.5) / 7.0, (ipos.getZ(i) + 28.0) / 56.0);
  }
  iuv.needsUpdate = true;
  islandGeo.translate(0, 0.165, 0);
  const islandMesh = new THREE.Mesh(islandGeo, paverMat);
  islandMesh.receiveShadow = true;
  group.add(islandMesh);

  // =========================================================================
  // 3. SCULPTED CAST-CONCRETE CANTILEVERED PIERS (4 PIERS + ARCHITECTURAL CUTOUTS)
  // =========================================================================
  const buildPierMesh = (hasCutoutHoles: boolean, zPos: number) => {
    const p = new THREE.Shape();
    // Side profile in (X=curb-to-back, Y=elevation) extruded symmetrically along Z
    p.moveTo(-2.15, 0.18);
    p.lineTo(0.35, 0.18);
    p.lineTo(0.58, 1.56);
    p.lineTo(-0.32, 2.05);
    p.lineTo(-0.5, 2.48);
    p.lineTo(3.85, 4.78);
    p.lineTo(3.85, 4.92);
    p.lineTo(-2.95, 4.92);
    p.lineTo(-2.55, 2.25);
    p.lineTo(-2.15, 0.18);

    if (hasCutoutHoles) {
      // Main sleek elongated trapezoidal cutout in cantilevered concrete web
      const h1 = new THREE.Path();
      h1.moveTo(0.05, 3.55);
      h1.lineTo(2.65, 4.22);
      h1.lineTo(2.65, 4.46);
      h1.lineTo(0.05, 4.25);
      h1.closePath();
      p.holes.push(h1);

      // Small rectangular rear light slit
      const h2 = new THREE.Path();
      h2.moveTo(-1.45, 3.65);
      h2.lineTo(-0.72, 3.65);
      h2.lineTo(-0.72, 4.05);
      h2.lineTo(-1.45, 4.05);
      h2.closePath();
      p.holes.push(h2);
    }

    const geo = new THREE.ExtrudeGeometry(p, {
      depth: 0.72,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -0.36);
    const m = new THREE.Mesh(geo, concreteMat);
    m.position.set(0, 0, zPos);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);

    // Floating cantilevered oak benches on BOTH +Z & -Z pedestal flanks + lime accent & Bus Stop signs
    if (hasCutoutHoles) {
      const benchGeo = new THREE.BoxGeometry(1.75, 0.09, 0.52);
      for (const side of [-1, 1]) {
        const bench = new THREE.Mesh(benchGeo, oakBenchMat);
        bench.position.set(-0.92, 0.56, zPos + side * 0.62);
        bench.castShadow = true;
        bench.receiveShadow = true;
        group.add(bench);

        // Blue Bus Stop route badge sign mounted high on concrete web
        const sign = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.46, 0.04), badgeMat);
        sign.position.set(1.25, 3.92, zPos + side * 0.4);
        group.add(sign);
      }
      // Subtle lime architectural glass accent tile
      const lime = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.76), limeAccentMat);
      lime.position.set(-0.4, 3.05, zPos);
      group.add(lime);
    }

    // Physical BoxCollider covering ONLY ground pedestal (road & +X overhang remain 100% open!)
    colliders.push({
      minX: CENTRAL_DEPOT_ANCHOR.islandCenterX - 2.3,
      maxX: CENTRAL_DEPOT_ANCHOR.islandCenterX + 0.68,
      minZ: CENTRAL_DEPOT_ANCHOR.islandCenterZ + zPos - 0.55,
      maxZ: CENTRAL_DEPOT_ANCHOR.islandCenterZ + zPos + 0.55,
      maxY: 5.1,
      kind: 'building',
    });
  };

  // Pier positions along 56m depot (South enclosed lounge piers at -24.5 & -11.5; North gallery piers at +6.5 & +23.5)
  buildPierMesh(false, -24.5);
  buildPierMesh(true, -11.5);
  buildPierMesh(true, 6.5);
  buildPierMesh(true, 23.5);

  // Solid cast-concrete roof deck + architectural upstand fin over South Waiting Hall pavilion (kept behind curb wing)
  const solidRoof = new THREE.Mesh(new THREE.BoxGeometry(5.5, 0.24, 16.4), concreteMat);
  solidRoof.position.set(-0.35, 4.98, -18.5);
  solidRoof.castShadow = true;
  solidRoof.receiveShadow = true;
  group.add(solidRoof);

  const roofUpstandFin = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 16.4), concreteMat);
  roofUpstandFin.position.set(-2.98, 5.16, -18.5);
  roofUpstandFin.castShadow = true;
  group.add(roofUpstandFin);

  // Interior bench & backlit ticket wall strip inside glass terminal hall
  const loungeFloor = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.04, 12.2), oakBenchMat);
  loungeFloor.position.set(-0.4, 0.19, -18.0);
  loungeFloor.receiveShadow = true;
  group.add(loungeFloor);

  const hallBench = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.44, 7.6), oakBenchMat);
  hallBench.position.set(-0.5, 0.42, -18.0);
  hallBench.castShadow = true;
  group.add(hallBench);

  const hallStrip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 11.2), ceilingStripMat);
  hallStrip.position.set(0.2, 4.82, -18.0);
  group.add(hallStrip);

  // =========================================================================
  // 4. SLANTED REFLECTIVE GLASS CURTAIN PAVILION & ALUMINUM MULLION GRID
  // =========================================================================
  const buildSlantedWall = (
    xBot: number,
    xTop: number,
    zStart: number,
    zEnd: number,
    rows: number,
    cols: number
  ) => {
    const yBot = 0.18;
    const yTop = 4.86;
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          xBot, yBot, zStart,
          xBot, yBot, zEnd,
          xTop, yTop, zEnd,
          xTop, yTop, zStart,
        ],
        3
      )
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    const glassMesh = new THREE.Mesh(g, glassCurtainMat);
    glassMesh.renderOrder = 2;
    group.add(glassMesh);

    // Merged silver aluminum mullions (vertical & horizontal subdivisions)
    const barGeos: THREE.BufferGeometry[] = [];
    const wallLen = zEnd - zStart;
    const slantDx = xTop - xBot;
    const slantDy = yTop - yBot;
    const slantLen = Math.hypot(slantDx, slantDy);
    const slantAngle = Math.atan2(slantDx, slantDy);
    const midX = (xBot + xTop) * 0.5;
    const midY = (yBot + yTop) * 0.5;

    for (let c = 0; c <= cols; c++) {
      const gz = zStart + (wallLen * c) / cols;
      const bar = new THREE.BoxGeometry(0.055, slantLen, 0.055).toNonIndexed();
      bar.rotateZ(-slantAngle);
      bar.translate(midX, midY, gz);
      barGeos.push(bar);
    }
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const hx = THREE.MathUtils.lerp(xBot, xTop, t);
      const hy = THREE.MathUtils.lerp(yBot, yTop, t);
      const bar = new THREE.BoxGeometry(0.055, 0.055, wallLen).toNonIndexed();
      bar.translate(hx, hy, (zStart + zEnd) * 0.5);
      barGeos.push(bar);
    }
    const mergedMullions = mergeGeometries(barGeos, false);
    for (const bg of barGeos) bg.dispose();
    if (mergedMullions) {
      const mMesh = new THREE.Mesh(mergedMullions, mullionMat);
      mMesh.castShadow = true;
      group.add(mMesh);
    }
  };

  // Closes -Z and +Z trapezoidal end walls of the leaning glass hall cleanly
  const buildEndGableGlass = (zPos: number, xFrontBot: number, xFrontTop: number, xBackBot: number, xBackTop: number) => {
    const yBot = 0.18;
    const yTop = 4.86;
    const g = new THREE.BufferGeometry();
    g.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [
          xBackBot, yBot, zPos,
          xFrontBot, yBot, zPos,
          xFrontTop, yTop, zPos,
          xBackTop, yTop, zPos,
        ],
        3
      )
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    const gm = new THREE.Mesh(g, glassCurtainMat);
    gm.renderOrder = 2;
    group.add(gm);

    const endBars: THREE.BufferGeometry[] = [];
    for (let r = 1; r < 4; r++) {
      const t = r / 4;
      const xb = THREE.MathUtils.lerp(xBackBot, xBackTop, t);
      const xf = THREE.MathUtils.lerp(xFrontBot, xFrontTop, t);
      const hy = THREE.MathUtils.lerp(yBot, yTop, t);
      const bar = new THREE.BoxGeometry(xf - xb, 0.05, 0.055).toNonIndexed();
      bar.translate((xb + xf) * 0.5, hy, zPos);
      endBars.push(bar);
    }
    const midBar = new THREE.BoxGeometry(0.055, Math.hypot(0.05, yTop - yBot), 0.055).toNonIndexed();
    midBar.translate((xBackBot + xFrontBot) * 0.5, (yBot + yTop) * 0.5, zPos);
    endBars.push(midBar);
    const mergedEnd = mergeGeometries(endBars, false);
    for (const eb of endBars) eb.dispose();
    if (mergedEnd) {
      const em = new THREE.Mesh(mergedEnd, mullionMat);
      em.castShadow = true;
      group.add(em);
    }
  };

  // Front leaning glass wall + Rear slanted glass wall + sealed -Z/+Z glazed end gables
  buildSlantedWall(1.42, 2.25, -24.1, -11.9, 4, 5);
  buildSlantedWall(-2.15, -2.85, -24.1, -11.9, 4, 5);
  buildEndGableGlass(-24.08, 1.42, 2.25, -2.15, -2.85);
  buildEndGableGlass(-11.92, 1.42, 2.25, -2.15, -2.85);

  // Collider enclosing glass waiting hall cleanly (island walk outside +X/+Z stays open!)
  colliders.push({
    minX: CENTRAL_DEPOT_ANCHOR.islandCenterX - 2.6,
    maxX: CENTRAL_DEPOT_ANCHOR.islandCenterX + 2.1,
    minZ: CENTRAL_DEPOT_ANCHOR.islandCenterZ - 24.4,
    maxZ: CENTRAL_DEPOT_ANCHOR.islandCenterZ - 11.4,
    maxY: 5.1,
    kind: 'building',
  });

  // =========================================================================
  // 5. FULL-SPAN TRANSLUCENT CURVED-RIB SKYLIGHT PERGOLA ROOF (54m LENGTH)
  // =========================================================================
  // Longitudinal concrete structural spine
  const spineBeam = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.34, 54.4), concreteMat);
  spineBeam.position.set(-1.35, 4.9, 0.2);
  spineBeam.castShadow = true;
  group.add(spineBeam);

  // Downward warm under-pergola LED strip glow
  const underLedStrip = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.04, 51.0), ceilingStripMat);
  underLedStrip.position.set(1.15, 4.78, 0.2);
  group.add(underLedStrip);

  // Longitudinal purlin bars supporting the translucent skylight canopy
  const purlinGeos: THREE.BufferGeometry[] = [];
  for (const px of [-2.35, -0.75, 0.85, 2.4, 3.85]) {
    const pGeo = new THREE.BoxGeometry(0.08, 0.1, 54.2).toNonIndexed();
    pGeo.translate(px, 4.96 + (px > 0.5 ? 0.04 : 0), 0.2);
    purlinGeos.push(pGeo);
  }
  const mergedPurlins = mergeGeometries(purlinGeos, false);
  for (const pg of purlinGeos) pg.dispose();
  if (mergedPurlins) {
    const pMesh = new THREE.Mesh(mergedPurlins, whiteRibMat);
    pMesh.castShadow = true;
    group.add(pMesh);
  }

  // Instanced curved white steel arch louver ribs casting signature striped sunlight shadows
  const ribShape = new THREE.Shape();
  ribShape.moveTo(-2.4, 0);
  ribShape.quadraticCurveTo(0.8, 0.26, 3.92, 0.04);
  ribShape.lineTo(3.92, 0.17);
  ribShape.quadraticCurveTo(0.8, 0.4, -2.4, 0.13);
  ribShape.closePath();

  const ribGeo = new THREE.ExtrudeGeometry(ribShape, {
    depth: 0.11,
    bevelEnabled: false,
    curveSegments: 10,
  });
  ribGeo.translate(0, 4.86, -0.055);
  const ribCount = 36;
  const ribInst = new THREE.InstancedMesh(ribGeo, whiteRibMat, ribCount);
  ribInst.castShadow = true;
  const ribDummy = new THREE.Object3D();
  for (let i = 0; i < ribCount; i++) {
    const rz = -26.4 + (i * 53.6) / (ribCount - 1);
    ribDummy.position.set(0, 0, rz);
    ribDummy.updateMatrix();
    ribInst.setMatrixAt(i, ribDummy.matrix);
  }
  ribInst.instanceMatrix.needsUpdate = true;
  group.add(ribInst);

  // Translucent blue-tinted skylight roof canopy running cleanly over pergola wing
  const skylightRoof = new THREE.Mesh(new THREE.BoxGeometry(6.35, 0.04, 53.8), pergolaGlassMat);
  skylightRoof.position.set(0.76, 5.12, 0.2);
  skylightRoof.renderOrder = 3;
  group.add(skylightRoof);

  // =========================================================================
  // 6. TRIPLE-PANEL TIMETABLE & EXPRESS ROUTE MAP TOTEMS (IMAGES 2 & 3)
  // =========================================================================
  const totemPostGeo = new THREE.CylinderGeometry(0.042, 0.042, 2.26, 10);
  const boardGeo = new THREE.BoxGeometry(0.74, 1.72, 0.04);
  const boardMats = [
    new THREE.MeshStandardMaterial({ map: totemT1, emissive: '#ffffff', emissiveMap: totemT1, emissiveIntensity: 0.08, roughness: 0.32 }),
    new THREE.MeshStandardMaterial({ map: totemT2, emissive: '#ffffff', emissiveMap: totemT2, emissiveIntensity: 0.08, roughness: 0.32 }),
    new THREE.MeshStandardMaterial({ map: totemT3, emissive: '#ffffff', emissiveMap: totemT3, emissiveIntensity: 0.08, roughness: 0.32 }),
  ];
  for (const bm of boardMats) {
    nightGlowMats.push({ mat: bm, day: 0.06, night: 0.28 });
  }

  for (const tz of [-2.4, 14.8]) {
    const totem = new THREE.Group();
    totem.position.set(0.55, 0.18, tz);
    for (const bx of [-0.78, 0, 0.78]) {
      const idx = bx < -0.2 ? 0 : bx < 0.2 ? 1 : 2;
      const board = new THREE.Mesh(boardGeo, boardMats[idx]);
      board.position.set(bx, 1.18, 0);
      board.castShadow = true;
      totem.add(board);
    }
    for (const px of [-1.18, -0.39, 0.39, 1.18]) {
      const post = new THREE.Mesh(totemPostGeo, mullionMat);
      post.position.set(px, 1.13, 0);
      post.castShadow = true;
      totem.add(post);
    }
    group.add(totem);

    // Compact collider strictly on totem pedestal so commuters & bus stay completely clear
    colliders.push({
      minX: CENTRAL_DEPOT_ANCHOR.islandCenterX + 0.55 - 1.25,
      maxX: CENTRAL_DEPOT_ANCHOR.islandCenterX + 0.55 + 1.25,
      minZ: CENTRAL_DEPOT_ANCHOR.islandCenterZ + tz - 0.18,
      maxZ: CENTRAL_DEPOT_ANCHOR.islandCenterZ + tz + 0.18,
      maxY: 2.5,
      kind: 'prop',
    });
  }

  return group;
}
