import type { BoxCollider } from '../types/game';

const NAV_CELL_SIZE = 24;
const NAV_GRID_BIAS = 2048;
const NAV_GRID_STRIDE = 4096;

let navTriCount = 0;
let navFloats: Float32Array | null = null;
const navGrid = new Map<number, number[]>();
let cityColliders: BoxCollider[] = [];
let cityFootprints: BoxCollider[] = [];
export interface RoadMapCell {
  x: number;
  z: number;
  size: number;
}
const ROAD_MAP_CELL_SIZE = 12;
const ROAD_MAP_BUCKET = 256;
let roadMapCells: RoadMapCell[] = [];
const roadMapGrid = new Map<number, RoadMapCell[]>();
let initialized = false;
let initPromise: Promise<void> | null = null;

function navKey(gx: number, gz: number): number {
  return (gx + NAV_GRID_BIAS) * NAV_GRID_STRIDE + (gz + NAV_GRID_BIAS);
}

function buildNavIndex(buf: ArrayBuffer | Uint8Array): void {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (bytes.byteLength < 40) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(0, true);
  // Reject HTML / corrupt payloads before allocating large Float32 arrays
  if (count === 0 || count > 2_000_000 || 4 + count * 36 > bytes.byteLength) {
    console.warn('Invalid cities_nav.bin header/size, skipping malformed payload');
    return;
  }
  navTriCount = count;
  // Ensure 4-byte aligned copy of Float32Array payload
  const floatByteOffset = bytes.byteOffset + 4;
  if (floatByteOffset % 4 === 0) {
    navFloats = new Float32Array(bytes.buffer, floatByteOffset, navTriCount * 9);
  } else {
    const copy = new Uint8Array(navTriCount * 9 * 4);
    copy.set(bytes.subarray(4, 4 + navTriCount * 9 * 4));
    navFloats = new Float32Array(copy.buffer);
  }

  navGrid.clear();
  roadMapCells = [];
  roadMapGrid.clear();
  const seenRoadTiles = new Set<number>();

  for (let i = 0; i < navTriCount; i++) {
    const o = i * 9;
    const ax = navFloats[o];
    const ay = navFloats[o + 1];
    const az = navFloats[o + 2];
    const bx = navFloats[o + 3];
    const by = navFloats[o + 4];
    const bz = navFloats[o + 5];
    const cx = navFloats[o + 6];
    const cy = navFloats[o + 7];
    const cz = navFloats[o + 8];
    const minX = Math.min(ax, bx, cx) - 2.0;
    const maxX = Math.max(ax, bx, cx) + 2.0;
    const minZ = Math.min(az, bz, cz) - 2.0;
    const maxZ = Math.max(az, bz, cz) + 2.0;
    const gx0 = Math.floor(minX / NAV_CELL_SIZE);
    const gx1 = Math.floor(maxX / NAV_CELL_SIZE);
    const gz0 = Math.floor(minZ / NAV_CELL_SIZE);
    const gz1 = Math.floor(maxZ / NAV_CELL_SIZE);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const k = navKey(gx, gz);
        let bucket = navGrid.get(k);
        if (!bucket) {
          bucket = [];
          navGrid.set(k, bucket);
        }
        bucket.push(i);
      }
    }

    const avgY = (ay + by + cy) / 3;
    if (avgY >= -6 && avgY <= 400) {
      const denom = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      const rx0 = Math.floor((minX + 1.5) / ROAD_MAP_CELL_SIZE);
      const rx1 = Math.floor((maxX - 1.5) / ROAD_MAP_CELL_SIZE);
      const rz0 = Math.floor((minZ + 1.5) / ROAD_MAP_CELL_SIZE);
      const rz1 = Math.floor((maxZ - 1.5) / ROAD_MAP_CELL_SIZE);
      for (let rx = rx0; rx <= rx1; rx++) {
        for (let rz = rz0; rz <= rz1; rz++) {
          const px = (rx + 0.5) * ROAD_MAP_CELL_SIZE;
          const pz = (rz + 0.5) * ROAD_MAP_CELL_SIZE;
          if (Math.abs(denom) > 1e-6) {
            const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / denom;
            const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / denom;
            const l3 = 1 - l1 - l2;
            if (l1 < -0.15 || l2 < -0.15 || l3 < -0.15) continue;
          }
          const tk = navKey(rx, rz);
          if (seenRoadTiles.has(tk)) continue;
          seenRoadTiles.add(tk);
          const cell: RoadMapCell = {
            x: rx * ROAD_MAP_CELL_SIZE,
            z: rz * ROAD_MAP_CELL_SIZE,
            size: ROAD_MAP_CELL_SIZE,
          };
          roadMapCells.push(cell);
          const bKey = navKey(
            Math.floor(cell.x / ROAD_MAP_BUCKET),
            Math.floor(cell.z / ROAD_MAP_BUCKET)
          );
          let bArr = roadMapGrid.get(bKey);
          if (!bArr) {
            bArr = [];
            roadMapGrid.set(bKey, bArr);
          }
          bArr.push(cell);
        }
      }
    }
  }
}

export function getMultiCityRoadCells(): RoadMapCell[] {
  return roadMapCells;
}

export function queryNearbyRoadCells(x: number, z: number, radius: number): RoadMapCell[] {
  if (roadMapCells.length === 0) return [];
  const bx0 = Math.floor((x - radius) / ROAD_MAP_BUCKET);
  const bx1 = Math.floor((x + radius) / ROAD_MAP_BUCKET);
  const bz0 = Math.floor((z - radius) / ROAD_MAP_BUCKET);
  const bz1 = Math.floor((z + radius) / ROAD_MAP_BUCKET);
  const out: RoadMapCell[] = [];
  for (let bx = bx0; bx <= bx1; bx++) {
    for (let bz = bz0; bz <= bz1; bz++) {
      const list = roadMapGrid.get(navKey(bx, bz));
      if (list) {
        for (let i = 0; i < list.length; i++) out.push(list[i]);
      }
    }
  }
  return out;
}

export async function initMultiCityData(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      if (typeof window !== 'undefined' && typeof fetch === 'function') {
        const [navRes, colRes, fpRes] = await Promise.all([
          fetch('/models/cities/cities_nav.bin'),
          fetch('/models/cities/cities_colliders.json'),
          fetch('/models/cities/cities_footprints.json'),
        ]);
        const navCt = navRes.headers.get('content-type') || '';
        const colCt = colRes.headers.get('content-type') || '';
        const fpCt = fpRes.headers.get('content-type') || '';
        if (navRes.ok && !navCt.includes('text/html')) {
          buildNavIndex(await navRes.arrayBuffer());
        } else {
          console.error('Failed to fetch cities_nav.bin:', navRes.status, navCt);
        }
        if (colRes.ok && !colCt.includes('text/html')) {
          const parsed = (await colRes.json()) as unknown;
          if (Array.isArray(parsed)) {
            cityColliders = parsed as BoxCollider[];
          }
        } else {
          console.error('Failed to fetch cities_colliders.json:', colRes.status, colCt);
        }
        if (fpRes.ok && !fpCt.includes('text/html')) {
          const parsed = (await fpRes.json()) as unknown;
          if (Array.isArray(parsed)) {
            cityFootprints = parsed as BoxCollider[];
          }
        }
      } else {
        const dynImport = new Function('m', 'return import(m)') as (m: string) => Promise<Record<string, unknown>>;
        const fs = (await dynImport('node:fs')) as {
          existsSync: (p: string) => boolean;
          readFileSync: (p: string, enc?: string) => unknown;
        };
        const path = (await dynImport('node:path')) as {
          resolve: (...args: string[]) => string;
        };
        const proc = (globalThis as { process?: { cwd?: () => string } }).process;
        const root = proc?.cwd?.() ?? '.';
        const navPath = path.resolve(root, 'public/models/cities/cities_nav.bin');
        const colPath = path.resolve(root, 'public/models/cities/cities_colliders.json');
        const fpPath = path.resolve(root, 'public/models/cities/cities_footprints.json');
        if (fs.existsSync(navPath)) {
          buildNavIndex(fs.readFileSync(navPath) as Uint8Array);
        }
        if (fs.existsSync(colPath)) {
          cityColliders = JSON.parse(fs.readFileSync(colPath, 'utf8') as string) as BoxCollider[];
        }
        if (fs.existsSync(fpPath)) {
          cityFootprints = JSON.parse(fs.readFileSync(fpPath, 'utf8') as string) as BoxCollider[];
        }
      }
      initialized = true;
    } catch (err) {
      console.error('Failed to initialize multi-city nav/collider data:', err);
    }
  })();

  return initPromise;
}

export function isMultiCityReady(): boolean {
  return initialized;
}

export function getMultiCityColliders(): BoxCollider[] {
  return cityColliders;
}

export function getMultiCityFootprints(): BoxCollider[] {
  return cityFootprints;
}

export function getMultiCityNavData(): { floats: Float32Array; count: number } | null {
  if (!navFloats || navTriCount === 0) return null;
  return { floats: navFloats, count: navTriCount };
}

/**
 * Queries the compiled Tokyo & Rio road navmesh triangles.
 * When `refY` is provided (e.g. player bus or AI vehicle height), stacked overpasses / underpasses
 * select the deck layer closest to `refY` instead of teleporting between upper and lower decks.
 */
export function sampleMultiCitySurface(x: number, z: number, refY?: number): number | null {
  if (!navFloats || navTriCount === 0) return null;
  const gx = Math.floor(x / NAV_CELL_SIZE);
  const gz = Math.floor(z / NAV_CELL_SIZE);
  const bucket = navGrid.get(navKey(gx, gz));
  if (!bucket || bucket.length === 0) return null;

  let bestY: number | null = null;
  let bestDiff = Infinity;

  for (let b = 0; b < bucket.length; b++) {
    const i = bucket[b];
    const o = i * 9;
    const ax = navFloats[o];
    const ay = navFloats[o + 1];
    const az = navFloats[o + 2];
    const bx = navFloats[o + 3];
    const by = navFloats[o + 4];
    const bz = navFloats[o + 5];
    const cx = navFloats[o + 6];
    const cy = navFloats[o + 7];
    const cz = navFloats[o + 8];

    const minX = Math.min(ax, bx, cx) - 1.25;
    const maxX = Math.max(ax, bx, cx) + 1.25;
    const minZ = Math.min(az, bz, cz) - 1.25;
    const maxZ = Math.max(az, bz, cz) + 1.25;
    if (x < minX || x > maxX || z < minZ || z > maxZ) continue;

    const v0x = cx - ax;
    const v0z = cz - az;
    const v1x = bx - ax;
    const v1z = bz - az;
    const v2x = x - ax;
    const v2z = z - az;
    const d00 = v0x * v0x + v0z * v0z;
    const d01 = v0x * v1x + v0z * v1z;
    const d02 = v0x * v2x + v0z * v2z;
    const d11 = v1x * v1x + v1z * v1z;
    const d12 = v1x * v2x + v1z * v2z;
    const denom = d00 * d11 - d01 * d01;
    if (Math.abs(denom) < 1e-8) continue;

    const invDenom = 1 / denom;
    const u = (d11 * d02 - d01 * d12) * invDenom;
    const v = (d00 * d12 - d01 * d02) * invDenom;
    if (u >= -0.05 && v >= -0.05 && u + v <= 1.05) {
      const y = ay + u * (cy - ay) + v * (by - ay);
      if (refY !== undefined) {
        const diff = Math.abs(y - refY);
        if (bestY === null || diff < bestDiff) {
          bestY = y;
          bestDiff = diff;
        }
      } else if (bestY === null || y > bestY) {
        bestY = y;
      }
    }
  }

  return bestY;
}
