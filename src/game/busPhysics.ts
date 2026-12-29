import type { BoxCollider, BusModelSpec, BusState } from '../types/game';
import { getSurfaceHeight, getSurfaceNormal, isWaterHazard } from '../world/elevation';
import { DEPOT_REPAIR_ZONE, findNearestRoadPoint } from '../world/roadNetwork';

export interface BusInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
}

export interface TrafficObstacle {
  x: number;
  z: number;
  radius: number;
}

export interface PhysicsStepResult {
  collided: boolean;
  impactSpeedMs: number;
  waterReset: boolean;
  repairedAtDepot: boolean;
}

export function createInitialBusState(
  x = -10.6,
  z = 74,
  heading = 0,
  overrideY?: number
): BusState {
  const y = overrideY !== undefined ? overrideY : getSurfaceHeight(x, z);
  return {
    x,
    y,
    z,
    heading,
    pitch: 0,
    roll: 0,
    speedMs: 0,
    speedKmh: 0,
    rpm: 0.15,
    steerAngle: 0,
    wheelSpin: 0,
    gear: 'D',
    engineRunning: true,
    throttle: 0,
    brake: 0,
    handbrake: false,
    doorsOpen: false,
    doorProgress: 0,
    headlights: true,
    highBeams: false,
    interiorLights: true,
    leftBlinker: false,
    rightBlinker: false,
    hazards: false,
    wipersOn: false,
    wiperPhase: 0,
    cruiseControlKmh: null,
    fuel: 100,
    hull: 100,
    passengersOnboard: 0,
    hornActive: false,
    isGrounded: true,
    inDepotZone: false,
  };
}

const COLLIDER_CELL = 24;
const COLLIDER_BIAS = 2048;
const COLLIDER_STRIDE = 4096;

interface ColliderGridCache {
  length: number;
  cells: Map<number, BoxCollider[]>;
}

const colliderGridCache = new WeakMap<BoxCollider[], ColliderGridCache>();

function getColliderGrid(colliders: BoxCollider[]): Map<number, BoxCollider[]> {
  const existing = colliderGridCache.get(colliders);
  if (existing && existing.length === colliders.length) {
    return existing.cells;
  }
  const cells = new Map<number, BoxCollider[]>();
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const gx0 = Math.floor((b.minX - 2) / COLLIDER_CELL);
    const gx1 = Math.floor((b.maxX + 2) / COLLIDER_CELL);
    const gz0 = Math.floor((b.minZ - 2) / COLLIDER_CELL);
    const gz1 = Math.floor((b.maxZ + 2) / COLLIDER_CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = (gx + COLLIDER_BIAS) * COLLIDER_STRIDE + (gz + COLLIDER_BIAS);
        let list = cells.get(key);
        if (!list) {
          list = [];
          cells.set(key, list);
        }
        list.push(b);
      }
    }
  }
  colliderGridCache.set(colliders, { length: colliders.length, cells });
  return cells;
}

function queryNearbyColliders(grid: Map<number, BoxCollider[]>, x: number, z: number): BoxCollider[] {
  const gx = Math.floor(x / COLLIDER_CELL);
  const gz = Math.floor(z / COLLIDER_CELL);
  return grid.get((gx + COLLIDER_BIAS) * COLLIDER_STRIDE + (gz + COLLIDER_BIAS)) ?? [];
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function stepBusPhysics(
  state: BusState,
  spec: BusModelSpec,
  input: BusInputState,
  dt: number,
  colliders: BoxCollider[],
  trafficObstacles: TrafficObstacle[],
  chassisGroupRollPitch: { pitchOffset: number; rollOffset: number }
): PhysicsStepResult {
  const result: PhysicsStepResult = {
    collided: false,
    impactSpeedMs: 0,
    waterReset: false,
    repairedAtDepot: false,
  };

  // Doors smooth animation
  const doorTarget = state.doorsOpen ? 1 : 0;
  state.doorProgress += (doorTarget - state.doorProgress) * Math.min(1, dt * 6.5);

  // Wipers smooth sweep
  if (state.wipersOn) {
    state.wiperPhase += dt * 4.4;
  }

  // Cruise control maintenance
  let effThrottle = input.throttle;
  let effBrake = input.brake;
  if (input.brake > 0.05 || input.handbrake || state.doorsOpen) {
    state.cruiseControlKmh = null;
  } else if (state.cruiseControlKmh !== null && input.throttle < 0.05) {
    const diff = state.cruiseControlKmh - state.speedKmh;
    if (diff > 1.5 && state.gear === 'D') {
      effThrottle = Math.min(0.65, diff * 0.08);
    } else if (diff < -4) {
      effBrake = Math.min(0.35, -diff * 0.04);
    }
  }

  state.throttle = effThrottle;
  state.brake = effBrake;
  state.handbrake = input.handbrake;

  // Automatic intuitive Drive / Reverse state machine
  if (state.gear === 'P' && (effThrottle > 0.05 || effBrake > 0.05) && !state.handbrake) {
    state.gear = 'D';
  }
  if (state.gear !== 'N' && Math.abs(state.speedMs) < 0.45) {
    if (effBrake > 0.15 && effThrottle < 0.05 && !state.handbrake) {
      state.gear = 'R';
    } else if (effThrottle > 0.1 && state.gear === 'R') {
      state.gear = 'D';
    }
  }

  // Steering sensitivity reduces cleanly at highway speed for realistic control
  const speedNorm = Math.min(1, Math.abs(state.speedMs) / (spec.maxSpeedKmh / 3.6));
  const maxSteerNow = spec.maxSteerAngle * (1 - speedNorm * 0.58);
  const targetSteer = input.steer * maxSteerNow;
  const steerRate = input.steer === 0 ? 5.2 : 3.4;
  state.steerAngle += (targetSteer - state.steerAngle) * Math.min(1, dt * steerRate);

  // Fuel & Ignition check
  const hasFuel = state.fuel > 0.1 && state.engineRunning;
  const fuelFactor = hasFuel ? 1 : 0;

  // Longitudinal forces
  const maxForwardMs = spec.maxSpeedKmh / 3.6;
  const maxReverseMs = 24 / 3.6;

  // Gravity slope resistance from pitch (pitch < 0 when climbing uphill -> opposes forward speed)
  const slopeAccel = Math.sin(state.pitch) * 4.4;

  let accel = slopeAccel;
  const engineBase = (spec.isElectric ? 7.2 : 6.0) * spec.enginePower * fuelFactor;
  const torqueCurve = spec.isElectric
    ? Math.max(0.46, 1.0 - speedNorm * 0.5)
    : Math.max(0.5, 1.08 - speedNorm * 0.5);

  if (state.handbrake || state.gear === 'P') {
    if (Math.abs(state.speedMs) > 0.1) {
      accel -= Math.sign(state.speedMs) * 14.5 * spec.brakeForce;
    } else {
      state.speedMs = 0;
    }
  } else if (state.gear === 'N') {
    if (effBrake > 0.02 && Math.abs(state.speedMs) > 0.1) {
      accel -= Math.sign(state.speedMs) * effBrake * 13.5 * spec.brakeForce;
    }
  } else if (state.gear === 'D') {
    if (effThrottle > 0.02) {
      accel += effThrottle * engineBase * torqueCurve;
    }
    if (effBrake > 0.02) {
      if (state.speedMs > 0.1) {
        accel -= effBrake * 13.5 * spec.brakeForce;
      } else {
        state.speedMs = 0;
      }
    }
  } else if (state.gear === 'R') {
    // Pressing S/Down while in Reverse accelerates backward! Pressing W brakes forward/switches to D
    if (effBrake > 0.02) {
      accel -= effBrake * engineBase * 0.65;
    }
    if (effThrottle > 0.02) {
      if (state.speedMs < -0.1) {
        accel += effThrottle * 13.5 * spec.brakeForce;
      } else {
        state.gear = 'D';
      }
    }
  }

  // Rolling & aerodynamic drag
  const drag = state.speedMs * 0.08 + state.speedMs * Math.abs(state.speedMs) * 0.0045;
  accel -= drag;

  // Mild speed governor
  state.speedMs += accel * dt;
  if (state.speedMs > maxForwardMs) {
    state.speedMs += (maxForwardMs - state.speedMs) * Math.min(1, dt * 4);
  } else if (state.speedMs < -maxReverseMs) {
    state.speedMs = -maxReverseMs;
  }

  // Deadband stop to avoid micro-creep
  if (
    Math.abs(state.speedMs) < 0.08 &&
    effThrottle < 0.02 &&
    (effBrake < 0.02 || state.handbrake)
  ) {
    state.speedMs = 0;
  }

  state.speedKmh = Math.abs(state.speedMs) * 3.6;

  // Simulated RPM curve (5-speed automatic shift feel for diesel, smooth linear for EV)
  if (!state.engineRunning) {
    state.rpm += (0 - state.rpm) * Math.min(1, dt * 6);
  } else if (spec.isElectric) {
    state.rpm = 0.08 + speedNorm * 0.85;
  } else {
    const gearBand = (state.speedKmh % 20) / 20;
    state.rpm = Math.min(
      0.98,
      0.16 + gearBand * 0.56 + effThrottle * 0.24 + speedNorm * 0.15
    );
  }

  // Fuel consumption
  if (state.engineRunning && (Math.abs(state.speedMs) > 0.5 || effThrottle > 0.1)) {
    const burnRate = spec.isElectric ? 0.0075 : 0.011;
    state.fuel = Math.max(0, state.fuel - (burnRate * (0.3 + effThrottle) * dt));
  }

  // Bicycle / Ackermann turning kinematics
  if (Math.abs(state.speedMs) > 0.04) {
    const angularVel = (state.speedMs / spec.wheelbase) * Math.tan(state.steerAngle);
    state.heading = normalizeAngle(state.heading + angularVel * dt);
  }

  // Advance position
  const sinH = Math.sin(state.heading);
  const cosH = Math.cos(state.heading);
  const prevX = state.x;
  const prevZ = state.z;
  state.x += sinH * state.speedMs * dt;
  state.z += cosH * state.speedMs * dt;

  // Keep inside unified multi-city Open World bounds (Tokyo West .. Grand Metro .. Rio East .. Barcelona South .. Alps North)
  if (state.x < -5150) {
    state.x = -5150;
    state.speedMs *= -0.25;
  } else if (state.x > 4420) {
    state.x = 4420;
    state.speedMs *= -0.25;
  }
  if (state.z < -3820) {
    state.z = -3820;
    state.speedMs *= -0.25;
  } else if (state.z > 3650) {
    state.z = 3650;
    state.speedMs *= -0.25;
  }

  // Wheel rotation angle
  state.wheelSpin += (state.speedMs / spec.wheelRadius) * dt;

  // =========================================================================
  // COLLISION RESOLUTION (Spatial-hashed Buildings, Pillars & Traffic Cars)
  // =========================================================================
  const busRadius = spec.width * 0.52;
  const sampleOffsets = [-spec.length * 0.34, 0, spec.length * 0.34];
  const colliderGrid = getColliderGrid(colliders);
  const checkedBoxes = new Set<BoxCollider>();

  for (const off of sampleOffsets) {
    const cx = state.x + sinH * off;
    const cz = state.z + cosH * off;
    checkedBoxes.clear();
    const nearby = queryNearbyColliders(colliderGrid, cx, cz);

    for (let bi = 0; bi < nearby.length; bi++) {
      const box = nearby[bi];
      if (checkedBoxes.has(box)) continue;
      checkedBoxes.add(box);
      if (state.y > box.maxY) continue;
      const closestX = Math.max(box.minX, Math.min(cx, box.maxX));
      const closestZ = Math.max(box.minZ, Math.min(cz, box.maxZ));
      const dx = cx - closestX;
      const dz = cz - closestZ;
      const distSq = dx * dx + dz * dz;

      if (distSq < busRadius * busRadius) {
        const dist = Math.sqrt(distSq) || 0.001;
        const overlap = busRadius - dist;
        const nx = dist > 0.001 ? dx / dist : (prevX - state.x) || 1;
        const nz = dist > 0.001 ? dz / dist : (prevZ - state.z) || 0;

        state.x += nx * (overlap + 0.04);
        state.z += nz * (overlap + 0.04);

        const impact = Math.abs(state.speedMs);
        if (impact > 1.8) {
          result.collided = true;
          result.impactSpeedMs = Math.max(result.impactSpeedMs, impact);
          state.hull = Math.max(10, state.hull - Math.min(14, impact * 0.75));
        }
        state.speedMs *= -0.22;
      }
    }

    // Traffic Cars collision
    for (const car of trafficObstacles) {
      const dx = cx - car.x;
      const dz = cz - car.z;
      const minR = busRadius + car.radius;
      const distSq = dx * dx + dz * dz;
      if (distSq < minR * minR) {
        const dist = Math.sqrt(distSq) || 0.01;
        const overlap = minR - dist;
        state.x += (dx / dist) * overlap;
        state.z += (dz / dist) * overlap;
        const impact = Math.abs(state.speedMs);
        if (impact > 2.0) {
          result.collided = true;
          result.impactSpeedMs = Math.max(result.impactSpeedMs, impact);
          state.hull = Math.max(10, state.hull - Math.min(10, impact * 0.55));
        }
        state.speedMs *= 0.25;
      }
    }
  }

  // =========================================================================
  // 4-WHEEL TERRAIN / BRIDGE SURFACE ALIGNMENT & SUSPENSION DYNAMICS
  // =========================================================================
  if (isWaterHazard(state.x, state.z, state.y)) {
    const safe = findNearestRoadPoint(state.x, state.z, state.y);
    state.x = safe.x;
    state.y = safe.y;
    state.z = safe.z;
    state.heading = safe.heading;
    state.speedMs = 0;
    state.speedKmh = 0;
    result.waterReset = true;
    return result;
  }

  const refY = state.y;
  const fH = getSurfaceHeight(state.x + sinH * (spec.wheelbase * 0.5), state.z + cosH * (spec.wheelbase * 0.5), refY);
  const rH = getSurfaceHeight(state.x - sinH * (spec.wheelbase * 0.5), state.z - cosH * (spec.wheelbase * 0.5), refY);
  const lH = getSurfaceHeight(state.x + cosH * (spec.width * 0.45), state.z - sinH * (spec.width * 0.45), refY);
  const riH = getSurfaceHeight(state.x - cosH * (spec.width * 0.45), state.z + sinH * (spec.width * 0.45), refY);

  const targetY = (fH + rH + lH + riH) * 0.25;
  state.y += (targetY - state.y) * Math.min(1, dt * 16);

  // Road pitch (positive pitch when climbing upward) & bank roll
  const targetPitch = Math.atan2(rH - fH, spec.wheelbase);
  const targetRoll = Math.atan2(lH - riH, spec.width * 0.9);
  state.pitch += (targetPitch - state.pitch) * Math.min(1, dt * 12);
  state.roll += (targetRoll - state.roll) * Math.min(1, dt * 12);

  // Dynamic suspension body pitch/roll (nose dip on brake, squat on throttle, lean on turn)
  const lateralG = (state.speedMs * state.speedMs * Math.tan(state.steerAngle)) / spec.wheelbase;
  const targetDynPitch = effBrake * 0.032 - effThrottle * 0.022;
  const targetDynRoll = Math.max(-0.055, Math.min(0.055, lateralG * 0.0055));

  chassisGroupRollPitch.pitchOffset +=
    (targetDynPitch - chassisGroupRollPitch.pitchOffset) * Math.min(1, dt * 9);
  chassisGroupRollPitch.rollOffset +=
    (targetDynRoll - chassisGroupRollPitch.rollOffset) * Math.min(1, dt * 9);

  // Subtle surface normal check unused directly but ensures terrain module linkage
  void getSurfaceNormal;

  // Sunrise Bus Depot auto-refuel & repair zone
  const depotDist = Math.hypot(state.x - DEPOT_REPAIR_ZONE.x, state.z - DEPOT_REPAIR_ZONE.z);
  state.inDepotZone = depotDist < DEPOT_REPAIR_ZONE.radius;
  if (state.inDepotZone && state.speedKmh < 12) {
    if (state.fuel < 99.9 || state.hull < 99.9) {
      state.fuel = Math.min(100, state.fuel + dt * 28);
      state.hull = Math.min(100, state.hull + dt * 22);
      result.repairedAtDepot = true;
    }
  }

  return result;
}
