import * as THREE from 'three';
import type { BusStopDef } from '../types/game';
import { BUS_STOPS } from './roadNetwork';
import { getSurfaceHeight } from './elevation';
import {
  createCitizenInstancedPool,
  loadCitizenCatalog,
  type CitizenInstancedPool,
} from './citizenNpcLoader';
import { computeGBusStopPlacement } from './gbusStopBuilder';

interface WaitingCommuter {
  archetypeIdx: number;
  stopId: string;
  homeX: number;
  homeZ: number;
  stopY: number;
  padY: number;
  roadY: number;
  idleYaw: number;
  state: 'waiting' | 'boarding' | 'alighting' | 'hidden';
  progress: number;
  phaseOffset: number;
  scale: number;
}

interface SidewalkStroller {
  archetypeIdx: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  t: number;
  dir: number;
  speedT: number;
  speedMs: number;
  phaseOffset: number;
  scale: number;
}

export interface PassengerSystemRefs {
  group: THREE.Group;
  startStreaming: () => void;
  syncStopElevations: () => void;
  triggerStopExchange: (stopId: string, boardCount: number, alightCount: number) => void;
  update: (
    dt: number,
    elapsedSec: number,
    busWorldDoorPos: THREE.Vector3,
    passengersOnboard: number,
    busSeatAnchors: THREE.Vector3[],
    busChassisGroup: THREE.Group
  ) => void;
}

const ARCHETYPE_COUNT = 14;

function createNpcShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 3, 32, 32, 30);
  g.addColorStop(0, 'rgba(6, 10, 18, 0.56)');
  g.addColorStop(0.55, 'rgba(6, 10, 18, 0.24)');
  g.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createPassengerSystem(opts?: { deferStream?: boolean }): PassengerSystemRefs {
  const group = new THREE.Group();
  const commuters: WaitingCommuter[] = [];

  // 1. Waiting Commuters across all Bus Stops positioned cleanly inside the new GBus Stop pavilion
  const commuterSlots: Array<[number, number]> = [
    [-2.55, 3.65],
    [-1.85, 4.1],
    [-1.4, 3.7],
    [0.45, 4.05],
    [1.05, 3.7],
    [1.65, 4.15],
    [-2.25, 4.2],
  ];
  BUS_STOPS.forEach((stop: BusStopDef, sIdx: number) => {
    const pl = computeGBusStopPlacement(stop);
    const sinH = Math.sin(stop.heading);
    const cosH = Math.cos(stop.heading);
    const curbX = -cosH;
    const curbZ = sinH;
    const baseYaw = Math.atan2(-curbX, -curbZ);
    const count = Math.min(7, Math.max(4, stop.waitingBase + 1));

    for (let i = 0; i < count; i++) {
      const [alongBase, relDepth] = commuterSlots[i % commuterSlots.length];
      const along = alongBase + Math.sin(sIdx * 3 + i) * 0.1;
      const depth = -pl.curbOffset + (relDepth - 2.4);
      const px = stop.x + curbX * depth + sinH * along;
      const pz = stop.z + curbZ * depth + cosH * along;
      const roadH = stop.roadY ?? getSurfaceHeight(px, pz);

      commuters.push({
        archetypeIdx: (sIdx * 5 + i * 3) % ARCHETYPE_COUNT,
        stopId: stop.id,
        homeX: px,
        homeZ: pz,
        stopY: roadH,
        padY: pl.baseY + 0.074,
        roadY: roadH + 0.02,
        idleYaw: baseYaw + Math.sin(i * 1.9 + sIdx) * 0.28,
        state: 'waiting',
        progress: 0,
        phaseOffset: (sIdx * 1.7 + i * 1.35) % (Math.PI * 2),
        scale: 0.94 + ((sIdx + i * 7) % 5) * 0.025,
      });
    }
  });

  // 2. Bustling Sidewalk Strollers cleanly placed on valid district sidewalks (zero shelter/grass clipping)
  const strollers: SidewalkStroller[] = [];
  const strollPaths: Array<[number, number, number, number]> = [
    // Downtown Grand Metro Ave (east + outer west sidewalks clear of stops)
    [10.0, 22, 10.0, 185],
    [10.0, 195, 10.0, 338],
    [10.0, -180, 10.0, -22],
    [-10.1, 112, -10.1, 175],
    [-21.2, 42, -21.2, 94],
    [-10.1, -18, -10.1, 28],
    [-10.0, -185, -10.0, -22],
    // Metro Main Street (Downtown, Old Town & East)
    [-290, -10.2, -30, -10.2],
    [30, 10.2, 310, 10.2],
    [-320, 10.2, -40, 10.2],
    [-690, -11.2, -430, -11.2],
    [-720, 10.0, -430, 10.0],
    [450, -10.0, 720, -10.0],
    // Waterfront Boulevard
    [-290, 370.2, -35, 370.2],
    [35, 349.8, 300, 349.8],
    [450, 370.2, 720, 370.2],
    [-710, 350.0, -430, 350.0],
    // Marina Pier & Promenade
    [35, 929.5, 360, 929.5],
    [-340, 910.5, -40, 910.5],
    [-310, 929.5, -40, 929.5],
    // Campus Plaza & University Avenue (replacing off-road grass strip cleanly)
    [-320, -349.5, -35, -349.5],
    [35, -330.5, 160, -330.5],
    [-380, -490.5, -30, -490.5],
    [25, -490.5, 165, -490.5],
    // Sunrise, Heritage & Old Town Arcade Loops
    [769.8, 30, 769.8, 260],
    [409.5, -165, 409.5, -25],
    [-770.2, -260, -770.2, -35],
    [-410.0, 30, -410.0, 260],
  ];

  strollPaths.forEach(([ax, az, bx, bz], idx) => {
    const pathLen = Math.max(20, Math.hypot(bx - ax, bz - az));
    const walkersOnPath = idx < 10 ? 4 : 3;
    for (let k = 0; k < walkersOnPath; k++) {
      const walkSpeedMs = 1.18 + ((idx + k * 2) % 4) * 0.14;
      strollers.push({
        archetypeIdx: (idx * 3 + k * 5 + 1) % ARCHETYPE_COUNT,
        ax,
        az,
        bx,
        bz,
        t: (k + 0.3) / walkersOnPath,
        dir: k % 2 === 0 ? 1 : -1,
        speedT: walkSpeedMs / pathLen,
        speedMs: walkSpeedMs,
        phaseOffset: (idx * 2.1 + k * 1.8) % (Math.PI * 2),
        scale: 0.94 + ((idx + k * 3) % 5) * 0.025,
      });
    }
  });

  // Assign each outdoor actor to an archetype pool
  const outdoorCounts = new Int32Array(ARCHETYPE_COUNT);
  for (const c of commuters) outdoorCounts[c.archetypeIdx]++;
  for (const s of strollers) outdoorCounts[s.archetypeIdx]++;

  // Seated cabin pool capacity across all 14 archetypes (~32 seats max)
  const MAX_SEATS = 32;
  const seatArchIdx = new Int32Array(MAX_SEATS);
  const seatArchCounts = new Int32Array(ARCHETYPE_COUNT);
  for (let i = 0; i < MAX_SEATS; i++) {
    const a = (i * 5 + 2) % ARCHETYPE_COUNT;
    seatArchIdx[i] = a;
    seatArchCounts[a]++;
  }

  // Ground contact shadow instanced mesh (1 draw call, compacted per frame)
  const totalOutdoor = commuters.length + strollers.length;
  const shadowGeo = new THREE.PlaneGeometry(0.68, 0.68);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: createNpcShadowTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, totalOutdoor);
  shadowInst.frustumCulled = false;
  shadowInst.count = 0;
  group.add(shadowInst);

  let outdoorPools: CitizenInstancedPool[] | null = null;
  let seatedPools: CitizenInstancedPool[] | null = null;
  const seatedGroup = new THREE.Group();
  let attachedChassis: THREE.Group | null = null;

  // Lightweight fallback instanced capsule billboards while citizens.glb loads (~40ms)
  const fallbackBodyGeo = new THREE.CapsuleGeometry(0.18, 1.15, 4, 8);
  fallbackBodyGeo.translate(0, 0.88, 0);
  const fallbackBodyMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.78 });
  const fallbackInst = new THREE.InstancedMesh(fallbackBodyGeo, fallbackBodyMat, totalOutdoor);
  fallbackInst.frustumCulled = false;
  fallbackInst.count = 0;
  group.add(fallbackInst);

  // Kick off async GLB crowd catalog load in browser runtime
  let streamStarted = false;
  const startStreaming = () => {
    if (streamStarted) return;
    streamStarted = true;
    loadCitizenCatalog().then((archetypes) => {
      if (archetypes.length === 0) return;

      const outArr: CitizenInstancedPool[] = [];
      const seatArr: CitizenInstancedPool[] = [];

      for (let a = 0; a < ARCHETYPE_COUNT; a++) {
        const arch = archetypes[a % archetypes.length];
        // Pedestrians already use crisp shadowInst contact shadows at ground level; skip 28 heavy customDepth trig passes
        const oPool = createCitizenInstancedPool(arch, outdoorCounts[a], false);
        oPool.group.visible = false;
        group.add(oPool.group);
        outArr.push(oPool);

        const sPool = createCitizenInstancedPool(arch, seatArchCounts[a], false);
        sPool.group.visible = false;
        seatedGroup.add(sPool.group);
        seatArr.push(sPool);
      }

      outdoorPools = outArr;
      seatedPools = seatArr;
      fallbackInst.visible = false;
    });
  };
  if (!opts?.deferStream) {
    startStreaming();
  }

  const dummy = new THREE.Object3D();
  const OUTDOOR_CULL_DIST_SQ = 105 * 105;
  const SHADOW_CULL_DIST_SQ = 65 * 65;

  return {
    group,
    startStreaming,
    syncStopElevations() {
      const byStop = new Map(BUS_STOPS.map((s) => [s.id, computeGBusStopPlacement(s)]));
      for (const c of commuters) {
        const pl = byStop.get(c.stopId);
        if (!pl) continue;
        c.stopY = pl.stop.roadY ?? c.stopY;
        c.padY = pl.baseY + 0.074;
        c.roadY = (pl.stop.roadY ?? getSurfaceHeight(c.homeX, c.homeZ)) + 0.02;
      }
    },

    triggerStopExchange(stopId, boardCount, alightCount) {
      let toBoard = boardCount;
      let toAlight = alightCount;
      for (const p of commuters) {
        if (p.stopId !== stopId) continue;
        if (p.state === 'waiting' && toBoard > 0) {
          p.state = 'boarding';
          p.progress = 0;
          toBoard--;
        } else if (p.state === 'hidden' && toAlight > 0) {
          p.state = 'alighting';
          p.progress = 0;
          toAlight--;
        }
      }
    },

    update(dt, elapsedSec, busWorldDoorPos, passengersOnboard, busSeatAnchors, busChassisGroup) {
      // Attach shared GPU seated crowd container whenever player changes bus model
      if (attachedChassis !== busChassisGroup) {
        attachedChassis = busChassisGroup;
        busChassisGroup.add(seatedGroup);
      }

      // 1. Update Seated Bus Cabin Passengers cleanly via packed InstancedMesh matrices
      if (seatedPools) {
        if (passengersOnboard <= 0) {
          seatedGroup.visible = false;
        } else {
          seatedGroup.visible = true;
          for (const p of seatedPools) p.beginFrame();
          const seatLimit = Math.min(MAX_SEATS, busSeatAnchors.length);
          const visibleSeats = Math.min(seatLimit, passengersOnboard);
          for (let i = 0; i < visibleSeats; i++) {
            const a = seatArchIdx[i];
            const pool = seatedPools[a];
            const anchor = busSeatAnchors[i];
            dummy.position.set(anchor.x, anchor.y + 0.02, anchor.z + 0.05);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(0.88);
            dummy.updateMatrix();
            pool.pushInstance(dummy.matrix, elapsedSec * 1.4 + i * 1.1, 0, 1, 0);
          }
          for (const p of seatedPools) p.commit();
        }
      }

      if (outdoorPools) {
        for (const p of outdoorPools) p.beginFrame();
      }

      let shadowCount = 0;
      let fallbackCount = 0;

      // 2. Update Stop Commuters (idle, hailing approaching bus, boarding, alighting)
      for (let i = 0; i < commuters.length; i++) {
        const p = commuters[i];
        const pool = outdoorPools?.[p.archetypeIdx];

        if (p.state === 'hidden') continue;

        let px = p.homeX;
        let pz = p.homeZ;
        let yaw = p.idleYaw;
        let walkAmp = 0;
        let waveWeight = 0;
        let animPhase = elapsedSec * 2.2 + p.phaseOffset;

        if (p.state === 'waiting') {
          const distToBus = Math.hypot(p.homeX - busWorldDoorPos.x, p.homeZ - busWorldDoorPos.z);
          if (distToBus < 28 && i % 2 === 0) {
            waveWeight = THREE.MathUtils.clamp((28 - distToBus) / 10, 0, 1);
            yaw = Math.atan2(busWorldDoorPos.x - px, busWorldDoorPos.z - pz);
          }
        } else if (p.state === 'boarding') {
          p.progress += dt * 0.72;
          const t = Math.min(1, p.progress);
          px = THREE.MathUtils.lerp(p.homeX, busWorldDoorPos.x, t);
          pz = THREE.MathUtils.lerp(p.homeZ, busWorldDoorPos.z, t);
          yaw = Math.atan2(busWorldDoorPos.x - p.homeX, busWorldDoorPos.z - p.homeZ);
          walkAmp = 1.0;
          animPhase = elapsedSec * 6.8 + p.phaseOffset;
          if (p.progress >= 1) {
            p.state = 'hidden';
            continue;
          }
        } else if (p.state === 'alighting') {
          p.progress += dt * 0.68;
          const t = Math.min(1, p.progress);
          px = THREE.MathUtils.lerp(busWorldDoorPos.x, p.homeX, t);
          pz = THREE.MathUtils.lerp(busWorldDoorPos.z, p.homeZ, t);
          yaw = Math.atan2(p.homeX - busWorldDoorPos.x, p.homeZ - busWorldDoorPos.z);
          walkAmp = 1.0;
          animPhase = elapsedSec * 6.8 + p.phaseOffset;
          if (p.progress >= 1) {
            p.state = 'waiting';
          }
        }

        const dx = px - busWorldDoorPos.x;
        const dz = pz - busWorldDoorPos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > OUTDOOR_CULL_DIST_SQ) continue;

        const py =
          p.state === 'waiting'
            ? p.padY
            : p.state === 'boarding'
              ? THREE.MathUtils.lerp(p.padY, p.roadY, Math.min(1, p.progress))
              : THREE.MathUtils.lerp(p.roadY, p.padY, Math.min(1, p.progress));
        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();

        if (pool) {
          pool.pushInstance(dummy.matrix, animPhase, walkAmp, 0, waveWeight);
        } else {
          fallbackInst.setMatrixAt(fallbackCount++, dummy.matrix);
        }

        if (dSq < SHADOW_CULL_DIST_SQ) {
          dummy.position.set(px, py + 0.015, pz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(p.scale);
          dummy.updateMatrix();
          shadowInst.setMatrixAt(shadowCount++, dummy.matrix);
        }
      }

      // 3. Update Sidewalk Pedestrians Strolling Naturally
      for (let i = 0; i < strollers.length; i++) {
        const s = strollers[i];
        const pool = outdoorPools?.[s.archetypeIdx];

        s.t += s.dir * s.speedT * dt;
        if (s.t >= 1) {
          s.t = 1;
          s.dir = -1;
        } else if (s.t <= 0) {
          s.t = 0;
          s.dir = 1;
        }

        const px = THREE.MathUtils.lerp(s.ax, s.bx, s.t);
        const pz = THREE.MathUtils.lerp(s.az, s.bz, s.t);
        const dx = px - busWorldDoorPos.x;
        const dz = pz - busWorldDoorPos.z;
        const dSq = dx * dx + dz * dz;
        if (dSq > OUTDOOR_CULL_DIST_SQ) continue;

        const walkLift = pz < -420 && px > 180 ? 0.02 : 0.14;
        const py = getSurfaceHeight(px, pz) + walkLift;
        const tx = (s.bx - s.ax) * s.dir;
        const tz = (s.bz - s.az) * s.dir;
        const yaw = Math.atan2(tx, tz);

        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(s.scale);
        dummy.updateMatrix();

        const walkPhase = elapsedSec * s.speedMs * 4.35 + s.phaseOffset;
        if (pool) {
          pool.pushInstance(dummy.matrix, walkPhase, 1.0, 0, 0);
        } else {
          fallbackInst.setMatrixAt(fallbackCount++, dummy.matrix);
        }

        if (dSq < SHADOW_CULL_DIST_SQ) {
          dummy.position.set(px, py + 0.015, pz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(s.scale);
          dummy.updateMatrix();
          shadowInst.setMatrixAt(shadowCount++, dummy.matrix);
        }
      }

      if (outdoorPools) {
        for (const p of outdoorPools) p.commit();
      } else {
        fallbackInst.count = fallbackCount;
        fallbackInst.visible = fallbackCount > 0;
        if (fallbackCount > 0) fallbackInst.instanceMatrix.needsUpdate = true;
      }
      shadowInst.count = shadowCount;
      shadowInst.visible = shadowCount > 0;
      if (shadowCount > 0) shadowInst.instanceMatrix.needsUpdate = true;
    },
  };
}
