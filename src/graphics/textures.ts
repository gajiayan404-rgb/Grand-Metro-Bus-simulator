import * as THREE from 'three';
import type { BusState } from '../types/game';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface FacadeTextureSet {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface TextureLibrary {
  asphaltMap: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkBump: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  leafCanopyMap: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  waterNormal: THREE.CanvasTexture;
  crosswalkMap: THREE.CanvasTexture;
  stopBayMap: THREE.CanvasTexture;
  terrainMat: THREE.MeshStandardMaterial;
  facades: {
    skyscraperGlass: FacadeTextureSet;
    skyscraperModern: FacadeTextureSet;
    heritageBrick: FacadeTextureSet;
    suburbanStucco: FacadeTextureSet;
    commercialMall: FacadeTextureSet;
    storefront: FacadeTextureSet;
  };
  busSeatsMap: THREE.CanvasTexture;
  busFloorMap: THREE.CanvasTexture;
  tireTreadMap: THREE.CanvasTexture;
  alloyRimMap: THREE.CanvasTexture;
  taxiStripMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  speedBumpMap: THREE.CanvasTexture;
  kioskAwningMap: THREE.CanvasTexture;
  roadMat: THREE.MeshPhysicalMaterial;
  intersectionMat: THREE.MeshPhysicalMaterial;
  wetRoadUpdate: (wetness: number) => void;
  ensureWorldTextures: () => void;
  loadDeferredWorldMaps: () => void;
}

export function createTextureLibrary(opts?: { deferWorld?: boolean }): TextureLibrary {
  const placeholderTex = (): THREE.CanvasTexture => {
    const [c] = makeCanvas(2, 2);
    return new THREE.CanvasTexture(c);
  };
  let worldBuilt = false;
  let grCtxRef: CanvasRenderingContext2D | null = null;
  let lib!: TextureLibrary;

  const ensureWorldTextures = (): void => {
    if (worldBuilt) return;
    worldBuilt = true;
    const rand = seededRand(4207);

  // 1. ASPHALT ALBEDO + ROUGHNESS + BUMP (lined highway road + unlined intersection asphalt)
  const [asphaltC, aCtx] = makeCanvas(512, 512);
  const [intAsphaltC, iaCtx] = makeCanvas(512, 512);
  const [asphaltRC, arCtx] = makeCanvas(512, 512);
  const [asphaltBC, abCtx] = makeCanvas(512, 512);

  aCtx.fillStyle = '#4c525c';
  aCtx.fillRect(0, 0, 512, 512);
  iaCtx.fillStyle = '#333639';
  iaCtx.fillRect(0, 0, 512, 512);
  arCtx.fillStyle = '#c4c4c4';
  arCtx.fillRect(0, 0, 512, 512);
  abCtx.fillStyle = '#808080';
  abCtx.fillRect(0, 0, 512, 512);

  // Aggregate mineral speckles
  for (let i = 0; i < 24000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 64 + Math.floor(rand() * 28);
    const sz = rand() < 0.8 ? 1.5 : 2.5;
    aCtx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    aCtx.fillRect(x, y, sz, sz);
    const iv = 44 + Math.floor(rand() * 22);
    iaCtx.fillStyle = `rgb(${iv},${iv + 1},${iv + 2})`;
    iaCtx.fillRect(x, y, sz, sz);

    const bv = 95 + Math.floor(rand() * 75);
    abCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    abCtx.fillRect(x, y, sz, sz);

    const rv = 175 + Math.floor(rand() * 65);
    arCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    arCtx.fillRect(x, y, sz, sz);
  }

  // Subtle longitudinal tire tracks (worn smoother & darker)
  for (const trackX of [96, 172, 340, 416]) {
    const grad = aCtx.createLinearGradient(trackX - 28, 0, trackX + 28, 0);
    grad.addColorStop(0, 'rgba(15,18,22,0)');
    grad.addColorStop(0.5, 'rgba(15,18,22,0.28)');
    grad.addColorStop(1, 'rgba(15,18,22,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(trackX - 28, 0, 56, 512);

    const rGrad = arCtx.createLinearGradient(trackX - 26, 0, trackX + 26, 0);
    rGrad.addColorStop(0, 'rgba(120,120,120,0)');
    rGrad.addColorStop(0.5, 'rgba(110,110,110,0.45)');
    rGrad.addColorStop(1, 'rgba(120,120,120,0)');
    arCtx.fillStyle = rGrad;
    arCtx.fillRect(trackX - 26, 0, 52, 512);
  }

  // Subtle tar crack lines
  aCtx.strokeStyle = 'rgba(12,14,18,0.5)';
  aCtx.lineWidth = 1.4;
  for (let c = 0; c < 6; c++) {
    aCtx.beginPath();
    let cx = rand() * 512;
    let cy = rand() * 512;
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 8; s++) {
      cx += (rand() - 0.5) * 38;
      cy += 22 + rand() * 25;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }

  // Double yellow center line & white edge lines baked into standard road tile
  // Edges (left & right shoulder stripes)
  aCtx.fillStyle = 'rgba(241, 245, 249, 0.85)';
  aCtx.fillRect(10, 0, 6, 512);
  aCtx.fillRect(496, 0, 6, 512);

  // Center double yellow lines
  aCtx.fillStyle = '#eab308';
  aCtx.fillRect(248, 0, 5, 512);
  aCtx.fillRect(259, 0, 5, 512);

  // Dashed lane lines on left and right sides
  aCtx.fillStyle = 'rgba(248, 250, 252, 0.82)';
  for (let y = 16; y < 512; y += 128) {
    aCtx.fillRect(130, y, 5, 64);
    aCtx.fillRect(377, y, 5, 64);
  }

  const asphaltMap = toTexture(asphaltC, 1, 1, true);
  const intAsphaltMap = toTexture(intAsphaltC, 1, 1, true);
  const asphaltRoughness = toTexture(asphaltRC, 1, 1, false);
  const asphaltBump = toTexture(asphaltBC, 1, 1, false);

  // 2. SIDEWALK CONCRETE SLABS (Weathered metropolitan poured concrete without glare washout)
  const [swC, swCtx] = makeCanvas(512, 512);
  const [swBC, swbCtx] = makeCanvas(512, 512);
  swCtx.fillStyle = '#a2aab4';
  swCtx.fillRect(0, 0, 512, 512);
  swbCtx.fillStyle = '#909090';
  swbCtx.fillRect(0, 0, 512, 512);

  // Subtle tile-to-tile mineral tint variation across 4x4 concrete slabs
  for (let ty = 0; ty < 4; ty++) {
    for (let tx = 0; tx < 4; tx++) {
      const base = 152 + Math.floor(rand() * 16);
      swCtx.fillStyle = `rgb(${base},${base + 3},${base + 7})`;
      swCtx.fillRect(tx * 128 + 2, ty * 128 + 2, 124, 124);
    }
  }

  for (let i = 0; i < 14000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 136 + Math.floor(rand() * 44);
    swCtx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    swCtx.fillRect(x, y, 2, 2);

    const bv = 110 + Math.floor(rand() * 75);
    swbCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    swbCtx.fillRect(x, y, 2, 2);
  }
  swCtx.strokeStyle = 'rgba(62, 72, 86, 0.55)';
  swCtx.lineWidth = 3;
  swbCtx.strokeStyle = '#262626';
  swbCtx.lineWidth = 4;
  for (let g = 0; g <= 512; g += 128) {
    swCtx.beginPath();
    swCtx.moveTo(g, 0);
    swCtx.lineTo(g, 512);
    swCtx.moveTo(0, g);
    swCtx.lineTo(512, g);
    swCtx.stroke();

    swbCtx.beginPath();
    swbCtx.moveTo(g, 0);
    swbCtx.lineTo(g, 512);
    swbCtx.moveTo(0, g);
    swbCtx.lineTo(512, g);
    swbCtx.stroke();
  }
  const sidewalkMap = toTexture(swC, 1, 1, true);
  const sidewalkBump = toTexture(swBC, 1, 1, false);

  // 3. GRASS / TURF TEXTURE
  const [grC, grCtx] = makeCanvas(512, 512);
  grCtx.fillStyle = '#3b6b38';
  grCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 20000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const r = 42 + Math.floor(rand() * 38);
    const g = 88 + Math.floor(rand() * 54);
    const b = 36 + Math.floor(rand() * 30);
    grCtx.fillStyle = `rgb(${r},${g},${b})`;
    grCtx.fillRect(x, y, 2 + rand() * 2, 2 + rand() * 3);
  }
  const grassMap = toTexture(grC, 150, 150, true);

  // 3B. TREE LEAF CANOPY CLUSTER & BARK GRAIN TEXTURES
  const [lcC, lcCtx] = makeCanvas(256, 256);
  lcCtx.fillStyle = '#3c5434';
  lcCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2400; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const dark = rand() < 0.36;
    const shade = dark ? 42 + Math.floor(rand() * 38) : 132 + Math.floor(rand() * 78);
    lcCtx.fillStyle = `rgba(${Math.round(shade * 0.85)}, ${shade}, ${Math.round(shade * 0.72)}, 0.82)`;
    lcCtx.beginPath();
    lcCtx.ellipse(x, y, 3.2 + rand() * 4.5, 2.0 + rand() * 3.0, rand() * Math.PI, 0, Math.PI * 2);
    lcCtx.fill();
  }
  const leafCanopyMap = toTexture(lcC, 2, 2, true);

  const [bkC, bkCtx] = makeCanvas(128, 256);
  bkCtx.fillStyle = '#4e3829';
  bkCtx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 950; i++) {
    const x = rand() * 128;
    const y = rand() * 256;
    const v = rand() < 0.5 ? 'rgba(28,18,12,0.45)' : 'rgba(104,80,58,0.35)';
    bkCtx.fillStyle = v;
    bkCtx.fillRect(x, y, 2 + rand() * 3, 10 + rand() * 26);
  }
  const barkMap = toTexture(bkC, 2, 3, true);

  // 4. HIGHLAND ROCK / ALPINE TEXTURE
  const [rkC, rkCtx] = makeCanvas(512, 512);
  rkCtx.fillStyle = '#5c6168';
  rkCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 65 + Math.floor(rand() * 55);
    rkCtx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    rkCtx.fillRect(x, y, 3 + rand() * 5, 2 + rand() * 3);
  }
  const rockMap = toTexture(rkC, 24, 24, true);

  // 5. WATER NORMAL MAP (tileable sine-ripple interference)
  const [wnC, wnCtx] = makeCanvas(256, 256);
  const wImg = wnCtx.createImageData(256, 256);
  const wData = wImg.data;
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x / 256) * Math.PI * 2;
      const v = (y / 256) * Math.PI * 2;
      const dx =
        Math.cos(u * 4 + v * 2) * 0.35 +
        Math.cos(u * 7 - v * 5) * 0.25 +
        Math.cos(u * 13 + v * 9) * 0.15;
      const dy =
        Math.sin(v * 5 - u * 2) * 0.35 +
        Math.sin(v * 9 + u * 6) * 0.25 +
        Math.sin(v * 14 - u * 8) * 0.15;
      const idx = (y * 256 + x) * 4;
      wData[idx] = Math.floor((dx * 0.5 + 0.5) * 255);
      wData[idx + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
      wData[idx + 2] = 240;
      wData[idx + 3] = 255;
    }
  }
  wnCtx.putImageData(wImg, 0, 0);
  const waterNormal = toTexture(wnC, 22, 22, false);

  // 6. CROSSWALK DECAL
  const [cwC, cwCtx] = makeCanvas(256, 256);
  cwCtx.clearRect(0, 0, 256, 256);
  cwCtx.fillStyle = 'rgba(248, 250, 252, 0.9)';
  for (let x = 14; x < 244; x += 36) {
    cwCtx.fillRect(x, 12, 20, 232);
  }
  const crosswalkMap = toTexture(cwC, 1, 1, true);
  crosswalkMap.wrapS = THREE.ClampToEdgeWrapping;
  crosswalkMap.wrapT = THREE.ClampToEdgeWrapping;

  // 7. BUS STOP BAY MARKING
  const [sbC, sbCtx] = makeCanvas(512, 256);
  sbCtx.clearRect(0, 0, 512, 256);
  sbCtx.strokeStyle = '#fbbf24';
  sbCtx.lineWidth = 10;
  sbCtx.setLineDash([28, 18]);
  sbCtx.strokeRect(10, 10, 492, 236);
  sbCtx.setLineDash([]);
  sbCtx.fillStyle = 'rgba(251, 191, 36, 0.14)';
  sbCtx.fillRect(16, 16, 480, 224);
  sbCtx.fillStyle = 'rgba(251, 191, 36, 0.9)';
  sbCtx.font = 'bold 64px sans-serif';
  sbCtx.textAlign = 'center';
  sbCtx.textBaseline = 'middle';
  sbCtx.fillText('BUS STOP', 256, 128);
  const stopBayMap = toTexture(sbC, 1, 1, true);
  stopBayMap.wrapS = THREE.ClampToEdgeWrapping;
  stopBayMap.wrapT = THREE.ClampToEdgeWrapping;

  // 8. BUILDING FACADES (5 Rich Sets with Albedo + Roughness + Night Emissive)
  const buildFacade = (
    cols: number,
    rows: number,
    wallColor: string,
    mullionColor: string,
    glassColors: string[],
    litChance: number,
    warmBias: number,
    seedOffset: number,
    hasBricks = false
  ): FacadeTextureSet => {
    const fRand = seededRand(9000 + seedOffset);
    const [mC, mCtx] = makeCanvas(512, 512);
    const [eC, eCtx] = makeCanvas(512, 512);
    const [rC, rCtx] = makeCanvas(512, 512);

    mCtx.fillStyle = wallColor;
    mCtx.fillRect(0, 0, 512, 512);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, 512, 512);
    rCtx.fillStyle = '#d8d8d8';
    rCtx.fillRect(0, 0, 512, 512);

    if (hasBricks) {
      for (let by = 0; by < 512; by += 8) {
        const offset = (Math.floor(by / 8) % 2) * 12;
        for (let bx = -12; bx < 512; bx += 24) {
          const shade = Math.floor((fRand() - 0.5) * 24);
          mCtx.fillStyle = `rgba(${shade > 0 ? 255 : 0},${shade > 0 ? 240 : 0},${shade > 0 ? 220 : 0},${Math.abs(shade) / 140})`;
          mCtx.fillRect(bx + offset + 1, by + 1, 22, 6);
        }
      }
    }

    const cellW = 512 / cols;
    const cellH = 512 / rows;
    const padX = cellW * 0.16;
    const padY = cellH * 0.18;

    for (let r = 0; r < rows; r++) {
      // Floor spandrel band with subtle architectural shadow ledge
      const bandH = Math.max(2, cellH * 0.08);
      mCtx.fillStyle = mullionColor;
      mCtx.fillRect(0, r * cellH, 512, bandH);
      mCtx.fillStyle = 'rgba(255,255,255,0.08)';
      mCtx.fillRect(0, r * cellH, 512, 1.5);

      for (let c = 0; c < cols; c++) {
        const wx = c * cellW + padX;
        const wy = r * cellH + padY;
        const ww = cellW - padX * 2;
        const wh = cellH - padY * 2;

        // Recessed Frame + Sill
        mCtx.fillStyle = mullionColor;
        mCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

        // Glass pane
        const gColor = glassColors[Math.floor(fRand() * glassColors.length)];
        mCtx.fillStyle = gColor;
        mCtx.fillRect(wx, wy, ww, wh);

        // Subtle sky reflection diagonal streak
        mCtx.fillStyle = 'rgba(255,255,255,0.13)';
        mCtx.beginPath();
        mCtx.moveTo(wx, wy);
        mCtx.lineTo(wx + ww * 0.62, wy);
        mCtx.lineTo(wx, wy + wh * 0.72);
        mCtx.closePath();
        mCtx.fill();

        // Low roughness on glass
        rCtx.fillStyle = '#242424';
        rCtx.fillRect(wx, wy, ww, wh);

        // Rich multi-tone lit windows for night/dusk emissive map
        if (fRand() < litChance) {
          const isStore = rows <= 2;
          const isWarm = fRand() < warmBias;
          const grad = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
          if (isStore) {
            grad.addColorStop(0, '#fff2c2');
            grad.addColorStop(0.65, '#ffd076');
            grad.addColorStop(1, '#f59e0b');
          } else if (isWarm) {
            const brightWarm = fRand() < 0.55;
            grad.addColorStop(0, brightWarm ? '#ffe8a8' : '#ffd27a');
            grad.addColorStop(1, brightWarm ? '#d97706' : '#92400e');
          } else {
            grad.addColorStop(0, '#e0f4ff');
            grad.addColorStop(1, '#67b8e8');
          }
          eCtx.fillStyle = grad;
          eCtx.fillRect(wx + 1, wy + 1, Math.max(2, ww - 2), Math.max(2, wh - 2));

          // Venetian blinds / interior curtain silhouette on some rooms for realistic depth
          if (!isStore && fRand() < 0.36 && wh > 10) {
            eCtx.fillStyle = 'rgba(12, 16, 24, 0.55)';
            const blindH = wh * (0.28 + fRand() * 0.25);
            eCtx.fillRect(wx + 1, wy + 1, Math.max(2, ww - 2), blindH);
            eCtx.fillStyle = 'rgba(255, 255, 255, 0.14)';
            eCtx.fillRect(wx + 1, wy + blindH, Math.max(2, ww - 2), 1.5);
          }

          // Boutique header sign bar on storefront lower windows
          if (isStore && r === 0 && fRand() < 0.72) {
            eCtx.fillStyle = fRand() < 0.5 ? '#38bdf8' : '#fbbf24';
            eCtx.fillRect(wx, Math.max(0, wy - 4), ww, 3);
          }
        }
      }
    }

    return {
      map: toTexture(mC, 1, 1, true),
      emissiveMap: toTexture(eC, 1, 1, true),
      roughnessMap: toTexture(rC, 1, 1, false),
    };
  };

  const facades = {
    skyscraperGlass: buildFacade(
      8,
      14,
      '#1e293b',
      '#334155',
      ['#1e4e6e', '#245c80', '#183d58', '#2a6b91'],
      0.62,
      0.45,
      11
    ),
    skyscraperModern: buildFacade(
      6,
      12,
      '#272d38',
      '#111827',
      ['#2d3e50', '#384c61', '#1e2c3a'],
      0.56,
      0.55,
      22
    ),
    heritageBrick: buildFacade(
      5,
      8,
      '#8f4634',
      '#d6ccc2',
      ['#26323d', '#34414f', '#1f2830'],
      0.66,
      0.88,
      33,
      true
    ),
    suburbanStucco: buildFacade(
      4,
      4,
      '#dfd5c5',
      '#4b5563',
      ['#2a3b4c', '#364a5e', '#22303d'],
      0.58,
      0.92,
      44
    ),
    commercialMall: buildFacade(
      6,
      6,
      '#3b4252',
      '#94a3b8',
      ['#1d4ed8', '#0284c7', '#1e3a5f'],
      0.78,
      0.38,
      55
    ),
    storefront: buildFacade(
      4,
      2,
      '#1e2430',
      '#64748b',
      ['#2d3a4a', '#3b4a5e', '#1f2937'],
      0.90,
      0.94,
      66
    ),
  };
    grCtxRef = grCtx;
    if (lib) {
      Object.assign(lib, {
        asphaltMap,
        asphaltRoughness,
        asphaltBump,
        sidewalkMap,
        sidewalkBump,
        grassMap,
        leafCanopyMap,
        barkMap,
        rockMap,
        waterNormal,
        crosswalkMap,
        stopBayMap,
        facades,
      });
      lib.roadMat.map = asphaltMap;
      lib.roadMat.roughnessMap = asphaltRoughness;
      lib.roadMat.bumpMap = asphaltBump;
      lib.roadMat.clearcoatMap = asphaltRoughness;
      lib.roadMat.needsUpdate = true;
      lib.intersectionMat.map = intAsphaltMap;
      lib.intersectionMat.roughnessMap = asphaltRoughness;
      lib.intersectionMat.bumpMap = asphaltBump;
      lib.intersectionMat.clearcoatMap = asphaltRoughness;
      lib.intersectionMat.needsUpdate = true;
      lib.terrainMat.map = grassMap;
      lib.terrainMat.needsUpdate = true;
    }
  };

  const asphaltMap = placeholderTex();
  const asphaltRoughness = placeholderTex();
  const asphaltBump = placeholderTex();
  const intAsphaltMap = placeholderTex();
  const sidewalkMap = placeholderTex();
  const sidewalkBump = placeholderTex();
  const grassMap = placeholderTex();
  const leafCanopyMap = placeholderTex();
  const barkMap = placeholderTex();
  const rockMap = placeholderTex();
  const waterNormal = placeholderTex();
  const crosswalkMap = placeholderTex();
  const stopBayMap = placeholderTex();
  const emptyFacade = { map: placeholderTex(), roughnessMap: placeholderTex(), emissiveMap: placeholderTex() };
  const facades = {
    skyscraperGlass: emptyFacade,
    skyscraperModern: emptyFacade,
    heritageBrick: emptyFacade,
    suburbanStucco: emptyFacade,
    commercialMall: emptyFacade,
    storefront: emptyFacade,
  };

  // 9. TIRE TREAD, ALLOY RIM & TAXI CHECKER STRIP
  const [trC, trCtx] = makeCanvas(256, 256);
  trCtx.fillStyle = '#14161a';
  trCtx.fillRect(0, 0, 256, 256);
  trCtx.fillStyle = '#090a0d';
  for (let y = 0; y < 256; y += 16) {
    trCtx.fillRect(28, y, 24, 9);
    trCtx.fillRect(88, y + 8, 28, 8);
    trCtx.fillRect(140, y + 8, 28, 8);
    trCtx.fillRect(204, y, 24, 9);
    // Circumferential grooves
    trCtx.fillRect(68, 0, 8, 256);
    trCtx.fillRect(124, 0, 8, 256);
    trCtx.fillRect(180, 0, 8, 256);
  }
  const tireTreadMap = toTexture(trC, 1, 6, true);

  const [rimC, rimCtx] = makeCanvas(256, 256);
  rimCtx.fillStyle = '#111419';
  rimCtx.fillRect(0, 0, 256, 256);
  // Rubber tire sidewall ring
  rimCtx.beginPath();
  rimCtx.arc(128, 128, 122, 0, Math.PI * 2);
  rimCtx.strokeStyle = '#1d2128';
  rimCtx.lineWidth = 28;
  rimCtx.stroke();
  // Alloy barrel
  rimCtx.beginPath();
  rimCtx.arc(128, 128, 88, 0, Math.PI * 2);
  rimCtx.fillStyle = '#1c212b';
  rimCtx.fill();
  rimCtx.lineWidth = 8;
  rimCtx.strokeStyle = '#cbd5e1';
  rimCtx.stroke();
  // 10 crisp alloy spokes
  for (let s = 0; s < 10; s++) {
    const a = (s / 10) * Math.PI * 2;
    rimCtx.save();
    rimCtx.translate(128, 128);
    rimCtx.rotate(a);
    rimCtx.fillStyle = s % 2 === 0 ? '#e2e8f0' : '#94a3b8';
    rimCtx.fillRect(-6, -86, 12, 66);
    rimCtx.restore();
  }
  // Center hub & lug bolts
  rimCtx.beginPath();
  rimCtx.arc(128, 128, 26, 0, Math.PI * 2);
  rimCtx.fillStyle = '#334155';
  rimCtx.fill();
  rimCtx.strokeStyle = '#e2e8f0';
  rimCtx.lineWidth = 3;
  rimCtx.stroke();
  for (let b = 0; b < 5; b++) {
    const ba = (b / 5) * Math.PI * 2;
    rimCtx.beginPath();
    rimCtx.arc(128 + Math.cos(ba) * 16, 128 + Math.sin(ba) * 16, 3.5, 0, Math.PI * 2);
    rimCtx.fillStyle = '#f8fafc';
    rimCtx.fill();
  }
  const alloyRimMap = toTexture(rimC, 1, 1, true);
  alloyRimMap.wrapS = THREE.ClampToEdgeWrapping;
  alloyRimMap.wrapT = THREE.ClampToEdgeWrapping;

  const [txC, txCtx] = makeCanvas(256, 32);
  for (let x = 0; x < 256; x += 16) {
    txCtx.fillStyle = (x / 16) % 2 === 0 ? '#0f172a' : '#f8fafc';
    txCtx.fillRect(x, 0, 16, 16);
    txCtx.fillStyle = (x / 16) % 2 === 0 ? '#f8fafc' : '#0f172a';
    txCtx.fillRect(x, 16, 16, 16);
  }
  const taxiStripMap = toTexture(txC, 3, 1, true);

  // Soft photorealistic vehicle underbody + tire-track ambient occlusion shadow (zero hard edges)
  const csSize = 256;
  const [csC, csCtx] = makeCanvas(csSize, csSize);
  const csImg = csCtx.createImageData(csSize, csSize);
  const csData = csImg.data;
  const smooth = (edge0: number, edge1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  };
  for (let py = 0; py < csSize; py++) {
    const nz = (py / (csSize - 1)) * 2 - 1;
    const az = Math.abs(nz);
    for (let px = 0; px < csSize; px++) {
      const nx = (px / (csSize - 1)) * 2 - 1;
      const ax = Math.abs(nx);

      // Signed distance to tight rounded underbody core (body sits inside ~|nx|<=0.84, |nz|<=0.93)
      const dx = Math.max(ax - 0.56, 0);
      const dz = Math.max(az - 0.72, 0);
      const dist = Math.hypot(dx, dz);

      // Smooth outer penumbra fading completely to 0 well before quad boundary
      const penumbra = Math.pow(Math.max(0, 1 - dist / 0.36), 2.35);
      const edgeFadeX = 1 - smooth(0.84, 0.985, ax);
      const edgeFadeZ = 1 - smooth(0.88, 0.985, az);

      // Slightly darker longitudinal wheel-track / rocker sill AO inside the footprint
      const tireTrack = Math.exp(-Math.pow((ax - 0.62) / 0.16, 2)) * (1 - smooth(0.76, 0.9, az));
      const baseDensity = 0.74 + 0.24 * tireTrack;
      const alpha = Math.max(0, Math.min(255, Math.round(255 * penumbra * edgeFadeX * edgeFadeZ * baseDensity)));

      const idx = (py * csSize + px) * 4;
      csData[idx] = 7;
      csData[idx + 1] = 10;
      csData[idx + 2] = 16;
      csData[idx + 3] = alpha;
    }
  }
  csCtx.putImageData(csImg, 0, 0);
  const contactShadowMap = toTexture(csC, 1, 1, true);
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // Yellow & Black Hazard Speed Bump Texture
  const [sbumpC, sbumpCtx] = makeCanvas(256, 64);
  for (let x = 0; x < 256; x += 32) {
    sbumpCtx.fillStyle = (x / 32) % 2 === 0 ? '#eab308' : '#181a20';
    sbumpCtx.fillRect(x, 0, 32, 64);
  }
  const speedBumpMap = toTexture(sbumpC, 3, 1, true);

  // Red & White Kiosk Awning Stripes
  const [awnC, awnCtx] = makeCanvas(256, 64);
  for (let x = 0; x < 256; x += 32) {
    awnCtx.fillStyle = (x / 32) % 2 === 0 ? '#dc2626' : '#f8fafc';
    awnCtx.fillRect(x, 0, 32, 64);
  }
  const kioskAwningMap = toTexture(awnC, 2, 1, true);

  // 9. BUS FABRIC SEATS & RUBBER FLOOR
  const seatRand = seededRand(9901);
  const [seatC, seatCtx] = makeCanvas(128, 128);
  seatCtx.fillStyle = '#1e3a5f';
  seatCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 600; i++) {
    seatCtx.fillStyle = seatRand() < 0.5 ? '#38bdf8' : '#0f172a';
    seatCtx.fillRect(seatRand() * 124, seatRand() * 124, 3, 2);
  }
  const busSeatsMap = toTexture(seatC, 2, 2, true);

  const [floorC, floorCtx] = makeCanvas(128, 128);
  floorCtx.fillStyle = '#1f242c';
  floorCtx.fillRect(0, 0, 128, 128);
  floorCtx.fillStyle = '#343c48';
  for (let y = 4; y < 128; y += 10) {
    for (let x = 4; x < 128; x += 10) {
      floorCtx.beginPath();
      floorCtx.arc(x, y, 1.8, 0, Math.PI * 2);
      floorCtx.fill();
    }
  }
  const busFloorMap = toTexture(floorC, 4, 14, true);

  const roadMat = new THREE.MeshPhysicalMaterial({
    map: asphaltMap,
    roughnessMap: asphaltRoughness,
    bumpMap: asphaltBump,
    bumpScale: 0.045,
    clearcoatMap: asphaltRoughness,
    clearcoat: 0.06,
    clearcoatRoughness: 0.36,
    ior: 1.48,
    reflectivity: 0.65,
    roughness: 0.84,
    metalness: 0.05,
    envMapIntensity: 0.78,
  });

  const intersectionMat = new THREE.MeshPhysicalMaterial({
    map: intAsphaltMap,
    roughnessMap: asphaltRoughness,
    bumpMap: asphaltBump,
    bumpScale: 0.042,
    clearcoatMap: asphaltRoughness,
    clearcoat: 0.06,
    clearcoatRoughness: 0.36,
    ior: 1.48,
    reflectivity: 0.65,
    roughness: 0.84,
    metalness: 0.05,
    envMapIntensity: 0.78,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  const wetRoadUpdate = (wetness: number) => {
    const r = THREE.MathUtils.lerp(0.84, 0.19, wetness);
    const m = THREE.MathUtils.lerp(0.05, 0.24, wetness);
    const cc = THREE.MathUtils.lerp(0.06, 0.94, wetness);
    const ccr = THREE.MathUtils.lerp(0.36, 0.06, wetness);
    const env = THREE.MathUtils.lerp(0.78, 1.85, wetness);
    for (const mat of [roadMat, intersectionMat]) {
      mat.roughness = r;
      mat.metalness = m;
      mat.clearcoat = cc;
      mat.clearcoatRoughness = ccr;
      mat.envMapIntensity = env;
    }
  };

  // Upgrade roads & terrain asynchronously with photorealistic highway pack textures in browser
  let worldMapsStarted = false;
  const loadDeferredWorldMaps = () => {
    if (worldMapsStarted) return;
    worldMapsStarted = true;
    if (
      typeof window !== 'undefined' &&
      typeof Image !== 'undefined' &&
      Boolean(window.location?.protocol?.startsWith('http'))
    ) {
      const hwAsphaltImg = new Image();
      hwAsphaltImg.crossOrigin = 'anonymous';
      hwAsphaltImg.onload = () => {
        const [hiC, hiCtx] = makeCanvas(1024, 1024);
        hiCtx.save();
        hiCtx.translate(512, 512);
        hiCtx.rotate(Math.PI / 2);
        hiCtx.drawImage(hwAsphaltImg, -512, -512, 1024, 1024);
        hiCtx.restore();
        const hiMap = toTexture(hiC, 1, 1, true);
        roadMat.map = hiMap;
        roadMat.needsUpdate = true;

        // Sample seamless unlined asphalt strip from highway_asphalt.png (y=0.58..0.80) for junctions
        const [intHiC, intHiCtx] = makeCanvas(512, 512);
        const iw = hwAsphaltImg.width || 1024;
        const ih = hwAsphaltImg.height || 768;
        const srcY = Math.floor(ih * 0.58);
        const srcH = Math.max(32, Math.floor(ih * 0.22));
        for (let ty = 0; ty < 4; ty++) {
          for (let tx = 0; tx < 2; tx++) {
            intHiCtx.drawImage(
              hwAsphaltImg,
              0,
              srcY,
              iw,
              srcH,
              tx * 256,
              ty * 128,
              256,
              128
            );
          }
        }
        const hiIntMap = toTexture(intHiC, 2, 2, true);
        intersectionMat.map = hiIntMap;
        intersectionMat.needsUpdate = true;
      };
      hwAsphaltImg.src = '/models/highway/highway_asphalt.png';

      const hwGrassImg = new Image();
      hwGrassImg.crossOrigin = 'anonymous';
      hwGrassImg.onload = () => {
        ensureWorldTextures();
        const hiGrass = new THREE.Texture(hwGrassImg);
        hiGrass.colorSpace = THREE.SRGBColorSpace;
        hiGrass.wrapS = THREE.RepeatWrapping;
        hiGrass.wrapT = THREE.RepeatWrapping;
        hiGrass.repeat.set(150, 150);
        hiGrass.anisotropy = 8;
        hiGrass.needsUpdate = true;
        lib.terrainMat.map = hiGrass;
        lib.terrainMat.needsUpdate = true;

        if (grCtxRef) {
          grCtxRef.drawImage(hwGrassImg, 0, 0, 512, 512);
          lib.grassMap.needsUpdate = true;
        }
      };
      hwGrassImg.src = '/models/grass/grass_top.webp';

      const hwGrassNrmlImg = new Image();
      hwGrassNrmlImg.crossOrigin = 'anonymous';
      hwGrassNrmlImg.onload = () => {
        const nrmlTex = new THREE.Texture(hwGrassNrmlImg);
        nrmlTex.colorSpace = THREE.NoColorSpace;
        nrmlTex.wrapS = THREE.RepeatWrapping;
        nrmlTex.wrapT = THREE.RepeatWrapping;
        nrmlTex.repeat.set(150, 150);
        nrmlTex.anisotropy = 4;
        nrmlTex.needsUpdate = true;
        lib.terrainMat.normalMap = nrmlTex;
        lib.terrainMat.normalScale.set(0.95, 0.95);
        lib.terrainMat.needsUpdate = true;
      };
      hwGrassNrmlImg.src = '/models/grass/grass_top_nrml.webp';
    }
  };
  const terrainMat = new THREE.MeshStandardMaterial({
    map: grassMap,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
  });
  lib = {
    asphaltMap,
    asphaltRoughness,
    asphaltBump,
    sidewalkMap,
    sidewalkBump,
    grassMap,
    terrainMat,
    leafCanopyMap,
    barkMap,
    rockMap,
    waterNormal,
    crosswalkMap,
    stopBayMap,
    facades,
    busSeatsMap,
    busFloorMap,
    tireTreadMap,
    alloyRimMap,
    taxiStripMap,
    contactShadowMap,
    speedBumpMap,
    kioskAwningMap,
    roadMat,
    intersectionMat,
    wetRoadUpdate,
    ensureWorldTextures,
    loadDeferredWorldMaps,
  };
  if (!opts?.deferWorld) {
    ensureWorldTextures();
    loadDeferredWorldMaps();
  }

  return lib;
}

export function createBusSideGraphicTexture(
  primary: string,
  secondary: string,
  accent: string,
  fleetNum = '8812'
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 256);
  const grad = ctx.createLinearGradient(0, 0, 1024, 256);
  grad.addColorStop(0, primary);
  grad.addColorStop(1, secondary);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 256);

  // Sweeping dynamic coach racing swooshes (like luxury touring coaches)
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 185);
  ctx.bezierCurveTo(280, 170, 540, 55, 1024, 20);
  ctx.lineTo(1024, 96);
  ctx.bezierCurveTo(560, 125, 310, 215, 0, 228);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.beginPath();
  ctx.moveTo(140, 232);
  ctx.bezierCurveTo(440, 205, 680, 120, 1024, 108);
  ctx.lineTo(1024, 128);
  ctx.bezierCurveTo(690, 145, 450, 225, 140, 246);
  ctx.closePath();
  ctx.fill();

  // Subtle vertical body panel seams & luggage hatch lines
  ctx.strokeStyle = 'rgba(0,0,0,0.28)';
  ctx.lineWidth = 3;
  for (let x = 160; x < 920; x += 145) {
    ctx.beginPath();
    ctx.moveTo(x, 12);
    ctx.lineTo(x, 248);
    ctx.stroke();
  }

  // Coach fleet number & Metro Express graphic badge
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '900 44px sans-serif';
  ctx.fillText(`METRO ${fleetNum}`, 58, 92);
  ctx.fillStyle = accent;
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('EXECUTIVE TRANSIT', 60, 126);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createLicensePlateTexture(text: string, bgColor = '#f8fafc'): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 34, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('GM', 17, 38);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 30px monospace';
  ctx.fillText(text, 145, 43);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// =========================================================================
// MERCEDES-BENZ O405 EXACT TEXTURE SET (GOLDEN BAY - VI / #KeepImproving)

export function createDestinationBoardTexture(
  lineCode: string,
  destinationText: string,
  colorHex = '#fbbf24'
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 96);
  ctx.fillStyle = '#05080f';
  ctx.fillRect(0, 0, 512, 96);

  // Subtle LED grid backdrop
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 4; x < 512; x += 8) {
    ctx.fillRect(x, 0, 1, 96);
  }

  // Line badge pill
  ctx.fillStyle = colorHex;
  ctx.beginPath();
  ctx.roundRect(10, 14, 110, 68, 10);
  ctx.fill();

  ctx.fillStyle = '#05080f';
  ctx.font = '900 42px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(lineCode, 65, 50);

  // Destination LED text
  ctx.fillStyle = colorHex;
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'left';
  ctx.fillText(destinationText.toUpperCase().slice(0, 20), 136, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export type BusDashTheme = 'volgren' | 'scania' | 'o405';

export interface BusInstrumentCluster {
  texture: THREE.CanvasTexture;
  update: (state: BusState, blinkOn: boolean) => void;
  dispose: () => void;
}

/**
 * Shared live 512x192 automotive instrument cluster renderer with dual analog dials,
 * central TFT status display, telltale warning icons, and crisp backlit contrast.
 */
export function createBusInstrumentCluster(theme: BusDashTheme): BusInstrumentCluster {
  const [canvas, ctx] = makeCanvas(512, 192);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const palette =
    theme === 'scania'
      ? { bg: '#060c18', rim: '#1e3a5f', accent: '#38bdf8', needle: '#f97316', scale: '#cbd5e1', ok: '#22c55e' }
      : theme === 'volgren'
        ? { bg: '#070b14', rim: '#1f2937', accent: '#22d3ee', needle: '#fb7185', scale: '#e2e8f0', ok: '#4ade80' }
        : { bg: '#080b10', rim: '#27272a', accent: '#fbbf24', needle: '#ef4444', scale: '#fde68a', ok: '#22c55e' };

  const drawDial = (
    cx: number,
    cy: number,
    radius: number,
    fraction: number,
    label: string,
    valueText: string,
    ticks: number,
    redStart: number
  ) => {
    const startAng = Math.PI * 0.78;
    const sweep = Math.PI * 1.44;
    const clamped = Math.max(0, Math.min(1, fraction));

    ctx.fillStyle = '#0c1322';
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.stroke();

    if (redStart < 1) {
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, radius - 9, startAng + sweep * redStart, startAng + sweep);
      ctx.stroke();
    }

    for (let i = 0; i <= ticks; i++) {
      const t = i / ticks;
      const a = startAng + sweep * t;
      const major = i % 2 === 0;
      const r0 = radius - (major ? 16 : 11);
      const r1 = radius - 5;
      ctx.strokeStyle = t >= redStart ? '#ef4444' : major ? palette.scale : '#64748b';
      ctx.lineWidth = major ? 2.4 : 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }

    ctx.fillStyle = palette.accent;
    ctx.font = '900 26px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(valueText, cx, cy + radius * 0.25);
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText(label, cx, cy + radius * 0.56);

    const na = startAng + sweep * clamped;
    ctx.strokeStyle = palette.needle;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * 10, cy - Math.sin(na) * 10);
    ctx.lineTo(cx + Math.cos(na) * (radius - 13), cy + Math.sin(na) * (radius - 13));
    ctx.stroke();

    ctx.fillStyle = '#cbd5e1';
    ctx.beginPath();
    ctx.arc(cx, cy, 6.5, 0, Math.PI * 2);
    ctx.fill();
  };

  let prevKey = '';
  const update = (state: BusState, blinkOn: boolean) => {
    const spd = Math.round(Math.abs(state.speedKmh));
    const rpmPct = Math.round(Math.max(0, Math.min(1, state.rpm)) * 50);
    const fuelPct = Math.round(Math.max(0, Math.min(100, state.fuel)));
    const key = `${spd}|${rpmPct}|${fuelPct}|${state.gear}|${state.leftBlinker && blinkOn}|${state.rightBlinker && blinkOn}|${state.hazards && blinkOn}|${state.doorsOpen}|${state.handbrake}|${state.headlights || state.highBeams}|${state.engineRunning}`;
    if (key === prevKey) return;
    prevKey = key;

    ctx.fillStyle = palette.bg;
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = palette.rim;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 506, 186);

    if (!state.engineRunning) {
      ctx.fillStyle = '#64748b';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('IGNITION OFF — PRESS [B]', 256, 96);
      texture.needsUpdate = true;
      return;
    }

    drawDial(98, 102, 74, Math.min(1, spd / 120), 'KM/H', `${spd}`, 12, 1.0);
    drawDial(414, 102, 74, state.rpm, 'X100 RPM', `${Math.round(6 + state.rpm * 24)}`, 10, 0.82);

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(184, 20, 144, 154, 10);
    ctx.fill();
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = state.gear === 'R' ? '#f97316' : state.gear === 'P' ? '#ef4444' : palette.ok;
    ctx.font = '900 44px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(state.gear, 256, 56);

    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 12px monospace';
    ctx.fillText(`FUEL ${fuelPct}%`, 256, 94);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(198, 104, 116, 10);
    ctx.fillStyle = fuelPct < 20 ? '#ef4444' : palette.accent;
    ctx.fillRect(198, 104, 116 * (fuelPct / 100), 10);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 12px monospace';
    ctx.fillText('AIR 8.4 BAR', 256, 129);

    if (state.doorsOpen) {
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(196, 142, 120, 22);
      ctx.fillStyle = '#090d16';
      ctx.font = '900 13px sans-serif';
      ctx.fillText('DOORS OPEN', 256, 154);
    } else if (state.handbrake) {
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(208, 142, 96, 22);
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 13px sans-serif';
      ctx.fillText('PARK BRAKE', 256, 154);
    } else {
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 13px sans-serif';
      ctx.fillText('SYSTEM READY', 256, 154);
    }

    if ((state.leftBlinker || state.hazards) && blinkOn) {
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText('◀', 32, 26);
    }
    if ((state.rightBlinker || state.hazards) && blinkOn) {
      ctx.fillStyle = '#22c55e';
      ctx.font = 'bold 28px sans-serif';
      ctx.fillText('▶', 480, 26);
    }
    if (state.headlights || state.highBeams) {
      ctx.fillStyle = state.highBeams ? '#38bdf8' : '#22c55e';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(state.highBeams ? 'BEAM' : 'LIGHTS', 256, 13);
    }

    texture.needsUpdate = true;
  };

  return {
    texture,
    update,
    dispose: () => texture.dispose(),
  };
}

// =========================================================================
// MERCEDES-BENZ O405 EXACT TEXTURE SET (GOLDEN BAY - VI / #KeepImproving)

export function createBillboardTexture(
  headline: string,
  tagline: string,
  bgStart: string,
  bgEnd: string,
  accent: string
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, bgStart);
  grad.addColorStop(1, bgEnd);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Geometric flare
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.22;
  ctx.beginPath();
  ctx.arc(430, 70, 110, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, 492, 236);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 48px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(headline, 34, 112);

  ctx.fillStyle = accent;
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(tagline, 34, 168);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// =========================================================================
// MERCEDES-BENZ O405 EXACT TEXTURE SET (GOLDEN BAY - VI / #KeepImproving)

export function createStopTotemTexture(name: string, badge: string): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 384);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 256, 384);

  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, 0, 256, 92);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 38px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('BUS', 128, 56);

  ctx.fillStyle = '#fbbf24';
  ctx.beginPath();
  ctx.roundRect(24, 116, 208, 54, 10);
  ctx.fill();

  ctx.fillStyle = '#0f172a';
  ctx.font = '900 28px sans-serif';
  ctx.fillText(badge, 128, 152);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 24px sans-serif';
  const words = name.split(' ');
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if ((line1 + ' ' + w).trim().length <= 13) {
      line1 = (line1 + ' ' + w).trim();
    } else {
      line2 = (line2 + ' ' + w).trim();
    }
  }
  ctx.fillText(line1, 128, 224);
  if (line2) ctx.fillText(line2, 128, 260);

  ctx.fillStyle = '#38bdf8';
  ctx.font = '18px monospace';
  ctx.fillText('METRO TRANSIT', 128, 338);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// =========================================================================
// MERCEDES-BENZ O405 EXACT TEXTURE SET (GOLDEN BAY - VI / #KeepImproving)

export function createHighwaySignTexture(
  title: string,
  subtitle: string,
  bgColor = '#15803d',
  arrow = '↑'
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 224);
  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(0, 0, 512, 224, 14);
  ctx.fill();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 204, 10);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(title, 32, 86);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(subtitle, 32, 142);

  ctx.fillStyle = '#fde047';
  ctx.font = '900 72px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(arrow, 474, 134);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createStreetSignTexture(kind: 'stop' | 'warn' | 'bus' | 'metro'): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  if (kind === 'stop') {
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = 64 + Math.cos(a) * 58;
      const y = 64 + Math.sin(a) * 58;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 32px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('STOP', 64, 66);
  } else if (kind === 'warn') {
    ctx.save();
    ctx.translate(64, 64);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(-40, -40, 80, 80);
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 5;
    ctx.strokeRect(-35, -35, 70, 70);
    ctx.restore();
    ctx.fillStyle = '#0f172a';
    ctx.font = '900 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', 64, 66);
  } else {
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.roundRect(12, 12, 104, 104, 16);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kind === 'metro' ? 'M' : 'BUS', 64, 66);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// MERCEDES-BENZ O405 EXACT TEXTURE SET (GOLDEN BAY - VI / #KeepImproving)
// =========================================================================
export function createO405DotMatrixTexture(text = 'GOLDEN BAY - VI'): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(640, 96);
  ctx.fillStyle = '#040507';
  ctx.fillRect(0, 0, 640, 96);

  // Subtle LED matrix grid
  ctx.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = 0; x < 640; x += 6) ctx.fillRect(x, 0, 1, 96);
  for (let y = 0; y < 96; y += 6) ctx.fillRect(0, y, 640, 1);

  ctx.fillStyle = '#fff5dc';
  ctx.font = '900 58px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.toUpperCase().slice(0, 18), 320, 50);

  // Dot-matrix perforation mask over text for authentic LED pixel dots
  ctx.fillStyle = 'rgba(4, 5, 7, 0.42)';
  for (let x = 2; x < 640; x += 6) ctx.fillRect(x, 0, 2, 96);
  for (let y = 2; y < 96; y += 6) ctx.fillRect(0, y, 640, 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createO405KeepImprovingDecal(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(1024, 192);
  ctx.clearRect(0, 0, 1024, 192);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.font = '700 118px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('#KeepImproving', 512, 98);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createO405SideSkirtTexture(isDoorSide: boolean): THREE.CanvasTexture {
  // u = 0 is Rear (-halfL), u = 1 is Front (+halfL)
  const W = 2048;
  const H = 512;
  const [canvas, ctx] = makeCanvas(W, H);

  // Base bright pearl white body
  ctx.fillStyle = '#eef1f5';
  ctx.fillRect(0, 0, W, H);

  // Rear chevron stripes (Yellow + Royal Navy Blue) matching Images 1 & 3
  // Note: chevron tip points FORWARD (toward u = 1 -> +X on canvas)
  // Yellow chevron
  ctx.fillStyle = '#e0b414';
  ctx.beginPath();
  ctx.moveTo(W * 0.14, 0);
  ctx.lineTo(W * 0.30, 0);
  ctx.lineTo(W * 0.43, H * 0.56);
  ctx.lineTo(W * 0.30, H);
  ctx.lineTo(W * 0.14, H);
  ctx.lineTo(W * 0.27, H * 0.56);
  ctx.closePath();
  ctx.fill();

  // Deep Royal Navy Blue chevron behind yellow
  ctx.fillStyle = '#07177a';
  ctx.beginPath();
  ctx.moveTo(W * 0.03, 0);
  ctx.lineTo(W * 0.16, 0);
  ctx.lineTo(W * 0.29, H * 0.56);
  ctx.lineTo(W * 0.16, H);
  ctx.lineTo(W * 0.03, H);
  ctx.lineTo(W * 0.15, H * 0.56);
  ctx.closePath();
  ctx.fill();

  // Horizontal black rubber rub-rail molding along mid-body
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(W * 0.12, H * 0.36, W * 0.78, 12);

  // Panel seam lines & luggage / battery access doors with black recessed latches
  ctx.strokeStyle = 'rgba(30, 35, 45, 0.35)';
  ctx.lineWidth = 3;
  const seams = isDoorSide ? [0.16, 0.34, 0.47, 0.62, 0.78] : [0.16, 0.34, 0.49, 0.63, 0.79, 0.9];
  for (const sx of seams) {
    ctx.beginPath();
    ctx.moveTo(W * sx, H * 0.38);
    ctx.lineTo(W * sx, H * 0.96);
    ctx.stroke();
  }
  // Latches
  ctx.fillStyle = '#181a1f';
  const latches = isDoorSide ? [0.40, 0.55, 0.69] : [0.41, 0.56, 0.71, 0.84];
  for (const lx of latches) {
    ctx.fillRect(W * lx - 9, H * 0.84, 18, 20);
  }

  // Rear engine intake louvers behind rear wheel (u ~ 0.06..0.14)
  ctx.fillStyle = '#1f232b';
  for (let y = H * 0.62; y < H * 0.84; y += 15) {
    ctx.fillRect(W * 0.065, y, W * 0.075, 6);
  }

  // Side orange / red marker reflectors along lower skirt
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(W * 0.055, H * 0.91, 22, 10);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(W * 0.40, H * 0.91, 22, 10);
  ctx.fillRect(W * 0.84, H * 0.91, 22, 10);

  // Small red square marker near front upper belt
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(W * 0.81, H * 0.22, 20, 20);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createO405RoofTexture(): THREE.CanvasTexture {
  // u = 0 is Rear (-halfL), u = 1 is Front (+halfL)
  const [canvas, ctx] = makeCanvas(1024, 256);
  ctx.fillStyle = '#eef1f5';
  ctx.fillRect(0, 0, 1024, 256);
  ctx.fillStyle = '#07177a';
  ctx.fillRect(0, 0, 1024 * 0.14, 256);
  ctx.fillStyle = '#e0b414';
  ctx.fillRect(1024 * 0.14, 0, 1024 * 0.18, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createO405ChromeWheelTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#14161a';
  ctx.fillRect(0, 0, 256, 256);

  // Radial rubber sidewall
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fillStyle = '#17191e';
  ctx.fill();

  // Deep chrome outer rim dish
  const rimGrad = ctx.createRadialGradient(128, 128, 30, 128, 128, 86);
  rimGrad.addColorStop(0, '#f8fafc');
  rimGrad.addColorStop(0.55, '#cbd5e1');
  rimGrad.addColorStop(0.85, '#64748b');
  rimGrad.addColorStop(1, '#e2e8f0');
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.fillStyle = rimGrad;
  ctx.fill();

  // 8 dark ventilation holes around dish
  for (let h = 0; h < 8; h++) {
    const a = (h / 8) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * 62, 128 + Math.sin(a) * 62, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#111419';
    ctx.fill();
  }

  // Center raised chrome hub & 10 lug nuts
  ctx.beginPath();
  ctx.arc(128, 128, 38, 0, Math.PI * 2);
  ctx.fillStyle = '#e2e8f0';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#334155';
  ctx.stroke();

  for (let b = 0; b < 10; b++) {
    const ba = (b / 10) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(128 + Math.cos(ba) * 28, 128 + Math.sin(ba) * 28, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(128, 128, 14, 0, Math.PI * 2);
  ctx.fillStyle = '#94a3b8';
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function createO405WheelchairBadge(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#0263c7';
  ctx.beginPath();
  ctx.roundRect(4, 4, 120, 120, 12);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, 108, 108);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 76px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♿', 64, 68);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createO405WindowStickers(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 128);
  ctx.clearRect(0, 0, 256, 128);
  // 4 red prohibition badges matching Image 5 upper-left inside windshield
  for (const [cx, cy] of [
    [44, 34],
    [104, 34],
    [44, 92],
    [104, 92],
  ] as const) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 16, cy - 16);
    ctx.lineTo(cx + 16, cy + 16);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Exact Bus Silhouette Traffic Signal Lens Texture (matches Guayaquil Bus Signals!).
 * Returns { map, emissiveMap } so unlit lenses show a subtle dark etched bus outline
 * and lit lenses glow vividly in Red-Orange (#ff4800), Amber (#ffaa00), or Mint-Cyan (#5effc0).
 */
export function createBusSignalLensTexture(glowHex: string): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const drawBusSilhouette = (
    ctx: CanvasRenderingContext2D,
    bg: string,
    fg: string,
    isEmissive: boolean
  ) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 256);

    // Subtle circular bezel ring
    ctx.strokeStyle = isEmissive ? 'rgba(255,255,255,0.08)' : '#252932';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(128, 128, 114, 0, Math.PI * 2);
    ctx.stroke();

    // Classic Transit Bus Front Silhouette (Roof crown, mirrors, giant windshield, headlights, bumper, tires)
    ctx.fillStyle = fg;
    // Left & Right wheels under bumper
    ctx.fillRect(74, 186, 22, 22);
    ctx.fillRect(160, 186, 22, 22);

    // Side mirrors sticking out top corners
    ctx.fillRect(54, 72, 10, 34);
    ctx.fillRect(192, 72, 10, 34);
    ctx.fillRect(62, 76, 8, 6);
    ctx.fillRect(186, 76, 8, 6);

    // Main bus body silhouette
    ctx.beginPath();
    ctx.roundRect(68, 46, 120, 146, [18, 18, 10, 10]);
    ctx.fill();

    // Cutouts inside bus silhouette (Destination slit, windshield, grille, dual headlights)
    ctx.fillStyle = bg;
    // Top destination bar
    ctx.fillRect(88, 56, 80, 12);
    // Large panoramic windshield
    ctx.beginPath();
    ctx.roundRect(78, 76, 100, 62, 6);
    ctx.fill();
    // Center wiper & grille lines
    ctx.fillRect(102, 152, 52, 10);
    // Dual circular headlights
    ctx.beginPath();
    ctx.arc(88, 166, 8, 0, Math.PI * 2);
    ctx.arc(168, 166, 8, 0, Math.PI * 2);
    ctx.fill();
  };

  const [albedoC, aCtx] = makeCanvas(256, 256);
  drawBusSilhouette(aCtx, '#0b0d11', '#22262e', false);

  const [emissiveC, eCtx] = makeCanvas(256, 256);
  drawBusSilhouette(eCtx, '#000000', glowHex, true);

  const map = new THREE.CanvasTexture(albedoC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emissiveC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.needsUpdate = true;

  return { map, emissiveMap };
}

export function createLaneArrowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 256);
  ctx.clearRect(0, 0, 128, 256);
  ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
  // Straight arrow shaft & chevron head
  ctx.fillRect(54, 88, 20, 144);
  ctx.beginPath();
  ctx.moveTo(64, 20);
  ctx.lineTo(114, 104);
  ctx.lineTo(14, 104);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createHeadlightPoolTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const grad = ctx.createRadialGradient(128, 224, 6, 128, 120, 130);
  grad.addColorStop(0, 'rgba(255, 248, 215, 0.85)');
  grad.addColorStop(0.42, 'rgba(255, 242, 195, 0.35)');
  grad.addColorStop(1, 'rgba(255, 240, 185, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(92, 232);
  ctx.lineTo(24, 16);
  ctx.lineTo(232, 16);
  ctx.lineTo(164, 232);
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createStreetLampPoolTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 126);
  grad.addColorStop(0, 'rgba(255, 240, 195, 0.92)');
  grad.addColorStop(0.38, 'rgba(255, 214, 130, 0.45)');
  grad.addColorStop(0.75, 'rgba(255, 185, 85, 0.14)');
  grad.addColorStop(1, 'rgba(255, 175, 65, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
