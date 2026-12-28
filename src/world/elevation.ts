import type { DistrictDef, Vec2 } from '../types/game';
import { DISTRICTS } from '../game/specs';
import { sampleMultiCitySurface } from './multiCityNav';

export const WORLD_HALF_SIZE = 5400;
export const METRO_HALF_SIZE = 1200;
export const WATER_Y = -1.6;

export interface ElevatedPolylinePoint {
  x: number;
  z: number;
  y: number;
}

// Smoothstep helper
export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// Grand Cable-Stayed Bridge span along x = 0, z in [390, 860]
export function getMainBridgeHeight(x: number, z: number): number | null {
  if (Math.abs(x) <= 10.5 && z >= 390 && z <= 860) {
    const t = (z - 390) / (860 - 390);
    return Math.pow(Math.sin(t * Math.PI), 1.45) * 9.8;
  }
  return null;
}

// East Harbor Causeway Bridge span along x = 420, z in [445, 815]
export function getEastBridgeHeight(x: number, z: number): number | null {
  if (Math.abs(x - 420) <= 9.5 && z >= 445 && z <= 815) {
    const t = (z - 445) / (815 - 445);
    return Math.pow(Math.sin(t * Math.PI), 1.4) * 6.8;
  }
  return null;
}

// West Intercity Bridge (Tokyo Bay Skyway): connects x = -2347.7 (Tokyo Gate) to x = -760 (Grand Metro West)
export function getTokyoBridgeHeight(x: number, z: number): number | null {
  if (Math.abs(z) <= 10.5 && x >= -2355 && x <= -760) {
    const t = (x - -2355) / (-760 - -2355);
    return Math.pow(Math.sin(t * Math.PI), 1.35) * 8.2;
  }
  return null;
}

// East Intercity Bridge (Rio Coastal Expressway): connects x = 780 (Grand Metro East) to x = 1720 (Rio Gate)
export function getRioBridgeHeight(x: number, z: number): number | null {
  if (Math.abs(z) <= 10.5 && x >= 780 && x <= 1726) {
    const t = (x - 780) / (1726 - 780);
    return Math.pow(Math.sin(t * Math.PI), 1.35) * 6.8 + smoothstep(1660, 1726, x) * 0.04;
  }
  return null;
}

// South Intercity Bridge (Barcelona Mediterranean Skyway): connects (0, 960, y=0) to BARCELONA_GATE (0.9, 2271.1, y=6.93)
export function getBarcelonaBridgeHeight(x: number, z: number): number | null {
  if (Math.abs(x) <= 10.5 && z >= 960 && z <= 2276) {
    const t = (z - 960) / (2276 - 960);
    return Math.pow(Math.sin(t * Math.PI), 1.35) * 14.5 + smoothstep(960, 2276, z) * 6.93;
  }
  return null;
}

// North Intercity Bridge (North Alpine Skyway): connects (0, -960, y=0) to ALPS_GATE (0, -2395, y=57.27)
export function getAlpsBridgeHeight(x: number, z: number): number | null {
  if (Math.abs(x) <= 10.5 && z <= -960 && z >= -2401) {
    const t = (-960 - z) / (2401 - 960);
    return Math.pow(Math.sin(t * Math.PI), 1.35) * 6.5 + smoothstep(-960, -2401, z) * 57.27;
  }
  return null;
}

// Highland Ridge Mountain Switchback centerline with exact elevations
export const HIGHLAND_ROAD_NODES: ElevatedPolylinePoint[] = [
  { x: 420, z: -340, y: 0 },
  { x: 520, z: -420, y: 4.5 },
  { x: 660, z: -510, y: 11.0 },
  { x: 775, z: -635, y: 18.5 },
  { x: 750, z: -790, y: 24.5 },
  { x: 610, z: -875, y: 26.5 }, // Highland Overlook Summit
  { x: 430, z: -870, y: 22.0 },
  { x: 295, z: -775, y: 14.5 },
  { x: 235, z: -630, y: 7.0 },
  { x: 210, z: -475, y: 2.2 },
  { x: 180, z: -340, y: 0 },
];

// Distance & closest interpolated Y along the Highland Ridge loop
export function sampleHighlandRoadProfile(x: number, z: number): { dist: number; y: number } {
  let minDistSq = Infinity;
  let bestY = 0;
  for (let i = 0; i < HIGHLAND_ROAD_NODES.length - 1; i++) {
    const a = HIGHLAND_ROAD_NODES[i];
    const b = HIGHLAND_ROAD_NODES[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
    const px = a.x + t * dx;
    const pz = a.z + t * dz;
    const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (dSq < minDistSq) {
      minDistSq = dSq;
      bestY = a.y + t * (b.y - a.y);
    }
  }
  return { dist: Math.sqrt(minDistSq), y: bestY };
}

// Natural ground/terrain height (EXCLUDING bridge decks)
export function getTerrainHeight(x: number, z: number): number {
  // Outside Grand Metro core plateau & hills: Tokyo Island West, Rio Coast East, Menu Showroom, and ocean channels
  if (Math.abs(x) > 1180 || Math.abs(z) > 1180) {
    // Menu showroom platform around (9000, 9000)
    if (Math.hypot(x - 9000, z - 9000) < 160) {
      return 0;
    }
    // Tokyo landmass plateau (surface navmesh overrides exact road/bridge/bay heights)
    if (x >= -5200 && x <= -2060 && z >= -1420 && z <= 1500) {
      return 0;
    }
    // Rio de Janeiro landmass plateau (Copacabana East ocean stays water past x > 4360)
    if (x >= 1665 && x <= 4360 && z >= -760 && z <= 840) {
      return 0;
    }
    if (x >= 1700 && x <= 3900 && z >= -760 && z <= 1380) {
      return 0;
    }
    // Barcelona Coast landmass plateau (North Strait water < 2245 remains ocean!)
    if (x >= -1450 && x <= 1850 && z >= 2245 && z <= 4700) {
      return 0;
    }
    // Alps Snowy Mountain landmass plateau (Fjord strait between -1080..-2380 remains deep channel water!)
    if (x >= -860 && x <= 1820 && z >= -3820 && z <= -2380) {
      return 12.0;
    }
    return -4.5;
  }

  let h = 0;

  // 1. Harbor Strait water channel (z between ~505 and ~745)
  const inHarborPeninsulaX = x > -560 && x < 580;
  if (z > 495) {
    if (z < 755) {
      // Deep river/strait channel
      const channelDepth =
        smoothstep(495, 555, z) * (1 - smoothstep(695, 755, z)) * -4.2;
      h = Math.min(h, channelDepth);
    } else if (!inHarborPeninsulaX || z > 1035) {
      // Outer open ocean around peninsula
      const edgeX = inHarborPeninsulaX ? 0 : Math.max(-560 - x, x - 580);
      const edgeZ = Math.max(0, z - 1035);
      const oceanFactor = smoothstep(0, 65, Math.hypot(edgeX, edgeZ) + (edgeX > 0 ? 15 : 0));
      h = Math.min(h, -4.5 * oceanFactor);
    }
    // Lighthouse rocky headland at (-520, 980)
    const dLight = Math.hypot(x + 520, z - 980);
    if (dLight < 85) {
      h = Math.max(h, (1 - smoothstep(25, 85, dLight)) * 1.4 - 0.1);
    }
    // Keep coastal promenade plateau flat at 0
    if (inHarborPeninsulaX && z >= 760 && z <= 1020) {
      h = Math.max(h, 0);
    }
  }

  // 2. Central Park Emerald Lake at (-135, -585)
  const lakeDist = Math.hypot((x + 135) * 0.9, z + 585);
  if (lakeDist < 95) {
    const sink = (1 - smoothstep(55, 95, lakeDist)) * -3.4;
    h = Math.min(h, sink);
  }

  // 3. Highland Ridge Mountain Massif (NE quadrant & northern backdrop)
  // Smooth organic hills away from flat urban core
  const hillBase =
    smoothstep(230, 520, -z - 220) * smoothstep(140, 420, x - 60) * 28.0;
  const peakWave =
    (Math.sin(x * 0.0075) * Math.cos(z * 0.0082) * 0.5 + 0.5) * 18.0 *
    smoothstep(380, 920, -z) *
    smoothstep(-200, 600, x);
  const nwHills =
    smoothstep(680, 1120, Math.hypot(x + 650, z + 780) < 550 ? 950 - Math.hypot(x + 650, z + 780) : 0) * 24;

  // Outer perimeter mountain ring strictly along northern backdrop (leaving East & West Intercity Bridges over clear strait water!)
  const radial = Math.hypot(x * 0.95, (z + 120) * 0.95);
  const outerRim =
    z < -340 && x > -840 && x < 840
      ? smoothstep(920, 1200, radial) *
        (32 + Math.sin(x * 0.015) * 10 + Math.cos(z * 0.015) * 10)
      : 0;

  const naturalHighland = Math.max(hillBase + peakWave, nwHills, outerRim);
  if (naturalHighland > 0.05) {
    h = Math.max(h, naturalHighland);
  }

  // 4. Carve/smooth terrain cleanly along the Highland Switchback road!
  const roadProf = sampleHighlandRoadProfile(x, z);
  if (roadProf.dist < 44) {
    const blend = 1 - smoothstep(12, 44, roadProf.dist);
    h = h * (1 - blend) + roadProf.y * blend;
  }

  // 5. Carve West & East Intercity Strait sea channels cleanly outside Grand Metro seawalls (x < -795 or x > 815)
  if (x < -795) {
    const westDrop = smoothstep(-795, -830, x) * -4.5;
    h = z < -340 ? Math.min(h, westDrop) : westDrop;
  } else if (x > 815) {
    const eastDrop = smoothstep(815, 850, x) * -4.5;
    h = z < -340 ? Math.min(h, eastDrop) : eastDrop;
  }

  // Keep flat city grid & North Alpine Parkway corridor level
  if (x >= -795 && x <= 815 && z > -420 && z < 440) {
    h = 0;
  }
  if (Math.abs(x) <= 22 && z >= -965 && z <= -495) {
    const edgeFade = smoothstep(11, 22, Math.abs(x));
    h *= edgeFade;
  }

  return h;
}

// Actual drivable surface height (includes Bridges and Tokyo/Rio multi-level road navmesh)
export function getSurfaceHeight(x: number, z: number, refY?: number): number {
  const b1 = getMainBridgeHeight(x, z);
  if (b1 !== null) return b1;

  const b2 = getEastBridgeHeight(x, z);
  if (b2 !== null) return b2;

  const bt = getTokyoBridgeHeight(x, z);
  if (bt !== null) {
    // Near the Tokyo portal gate (-2347.7, 0), prefer bridge if not clearly on a different deck
    if (x >= -2344) return bt;
  }

  const br = getRioBridgeHeight(x, z);
  if (br !== null) {
    // Near Rio portal gate (1720, 0), stay on ground bridge deck unless elevated refY > 5
    if (x <= 1718 || refY === undefined || refY < 4.5) return br;
  }

  const bb = getBarcelonaBridgeHeight(x, z);
  if (bb !== null) {
    if (z <= 2266 || refY === undefined || refY > 5.0) return bb;
  }

  const ba = getAlpsBridgeHeight(x, z);
  if (ba !== null) {
    if (z >= -2392 || refY === undefined || Math.abs(refY - ba) < 12.0) return ba;
  }

  if (x < -1950 || x > 1650 || z > 1540 || z < -1800) {
    const navH = sampleMultiCitySurface(x, z, refY);
    if (navH !== null) return navH;
  }

  return getTerrainHeight(x, z);
}

// Compute ground normal for pitch/roll/slope physics
export function getSurfaceNormal(x: number, z: number, refY?: number): { nx: number; ny: number; nz: number } {
  const eps = 0.8;
  const hL = getSurfaceHeight(x - eps, z, refY);
  const hR = getSurfaceHeight(x + eps, z, refY);
  const hD = getSurfaceHeight(x, z - eps, refY);
  const hU = getSurfaceHeight(x, z + eps, refY);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { nx: nx / len, ny: ny / len, nz: nz / len };
}

export function isWaterHazard(x: number, z: number, refY?: number): boolean {
  if (
    getMainBridgeHeight(x, z) !== null ||
    getEastBridgeHeight(x, z) !== null ||
    getTokyoBridgeHeight(x, z) !== null ||
    getRioBridgeHeight(x, z) !== null ||
    getBarcelonaBridgeHeight(x, z) !== null ||
    getAlpsBridgeHeight(x, z) !== null
  ) {
    return false;
  }
  if ((x < -1950 || x > 1650 || z > 1540 || z < -1800) && sampleMultiCitySurface(x, z, refY) !== null) {
    return false;
  }
  return getTerrainHeight(x, z) < WATER_Y + 0.15;
}

export function getDistrictAt(x: number, z: number): DistrictDef {
  if (x < -1900) {
    return DISTRICTS.find((d) => d.id === 'tokyo') ?? DISTRICTS[0];
  }
  if (x > 1600 && z < 1540) {
    return DISTRICTS.find((d) => d.id === 'rio') ?? DISTRICTS[0];
  }
  if (z > 1540) {
    return DISTRICTS.find((d) => d.id === 'barcelona') ?? DISTRICTS[0];
  }
  if (z < -1800) {
    return DISTRICTS.find((d) => d.id === 'alps') ?? DISTRICTS[0];
  }
  let best = DISTRICTS[0];
  let bestScore = Infinity;
  for (const d of DISTRICTS) {
    if (d.id === 'tokyo' || d.id === 'rio' || d.id === 'barcelona' || d.id === 'alps') continue;
    const dist = Math.hypot(x - d.center.x, z - d.center.z) / d.radius;
    if (dist < bestScore) {
      bestScore = dist;
      best = d;
    }
  }
  return best;
}

export function pointToSegmentDistSq(p: Vec2, a: Vec2, b: Vec2): { distSq: number; proj: Vec2; t: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    return { distSq: (p.x - a.x) ** 2 + (p.z - a.z) ** 2, proj: { x: a.x, z: a.z }, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lenSq));
  const px = a.x + t * dx;
  const pz = a.z + t * dz;
  return {
    distSq: (p.x - px) ** 2 + (p.z - pz) ** 2,
    proj: { x: px, z: pz },
    t,
  };
}
