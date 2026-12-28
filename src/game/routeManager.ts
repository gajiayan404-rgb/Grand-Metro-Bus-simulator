import type {
  ActiveRouteState,
  BusModelSpec,
  BusState,
  BusStopDef,
  RouteDef,
} from '../types/game';
import {
  BUS_STOPS,
  getBusStopById,
  getIntersectionLightState,
  INTERSECTIONS,
} from '../world/roadNetwork';

export interface RouteEvents {
  onToast: (
    text: string,
    type: 'info' | 'success' | 'warning' | 'danger',
    subtext?: string
  ) => void;
  onStopExchange: (stopId: string, boardCount: number, alightCount: number) => void;
  onStopCompleted: (stop: BusStopDef, bonusCash: number) => void;
  onRouteCompleted: (summary: ActiveRouteState, grade: string, totalCash: number, xp: number) => void;
  onEarnCash: (amount: number, passengers: number) => void;
}

export function createActiveRouteState(route: RouteDef | null): ActiveRouteState {
  if (!route) {
    return {
      mode: 'freeroam',
      route: null,
      currentStopIndex: 0,
      nextStop: null,
      stopsCompleted: 0,
      dockState: 'approaching',
      boardingProgress: 0,
      boardingTarget: 0,
      alightingCount: 0,
      alignmentScore: 0,
      elapsedSec: 0,
      distanceDrivenKm: 0,
      passengersServed: 0,
      cashEarned: 0,
      satisfaction: 100,
      violations: 0,
      perfectStops: 0,
      completed: false,
    };
  }

  return {
    mode: 'route',
    route,
    currentStopIndex: 0,
    nextStop: getBusStopById(route.stopIds[0]),
    stopsCompleted: 0,
    dockState: 'approaching',
    boardingProgress: 0,
    boardingTarget: 0,
    alightingCount: 0,
    alignmentScore: 0,
    elapsedSec: 0,
    distanceDrivenKm: 0,
    passengersServed: 0,
    cashEarned: 0,
    satisfaction: 100,
    violations: 0,
    perfectStops: 0,
    completed: false,
  };
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class RouteManager {
  public state: ActiveRouteState;
  private events: RouteEvents;
  private doorWarningCooldown = 0;
  private redLightCooldown = 0;
  private lastIntersectionViolationId = '';
  private freeRoamCooldowns = new Map<string, number>();

  constructor(route: RouteDef | null, events: RouteEvents) {
    this.state = createActiveRouteState(route);
    this.events = events;
  }

  public reset(route: RouteDef | null): void {
    this.state = createActiveRouteState(route);
    this.doorWarningCooldown = 0;
    this.redLightCooldown = 0;
    this.lastIntersectionViolationId = '';
    this.freeRoamCooldowns.clear();
  }

  public computeGrade(): string {
    const s = this.state.satisfaction - this.state.violations * 6;
    if (s >= 92) return 'S';
    if (s >= 80) return 'A';
    if (s >= 65) return 'B';
    return 'C';
  }

  public update(
    dt: number,
    worldTimeSec: number,
    bus: BusState,
    spec: BusModelSpec,
    strictRules: boolean
  ): void {
    if (this.state.completed) return;

    this.state.elapsedSec += dt;
    this.state.distanceDrivenKm += (Math.abs(bus.speedMs) * dt) / 1000;
    this.doorWarningCooldown = Math.max(0, this.doorWarningCooldown - dt);
    this.redLightCooldown = Math.max(0, this.redLightCooldown - dt);

    for (const [id, cd] of this.freeRoamCooldowns.entries()) {
      if (cd - dt <= 0) this.freeRoamCooldowns.delete(id);
      else this.freeRoamCooldowns.set(id, cd - dt);
    }

    // 1. Safety Rule: Driving fast with doors open
    if (bus.doorsOpen && bus.speedKmh > 14 && this.doorWarningCooldown <= 0) {
      this.doorWarningCooldown = 5.5;
      this.state.violations++;
      this.state.satisfaction = Math.max(25, this.state.satisfaction - 5);
      this.events.onToast('Close Doors Before Driving!', 'warning', 'Press [O] to close passenger doors');
    }

    // 2. Red-Light Rule Check
    if (strictRules && bus.speedKmh > 16 && this.redLightCooldown <= 0) {
      const fwdX = Math.sin(bus.heading);
      const fwdZ = Math.cos(bus.heading);
      for (const inter of INTERSECTIONS) {
        if (!inter.hasTrafficLight) continue;
        const dist = Math.hypot(bus.x - inter.x, bus.z - inter.z);
        if (dist < inter.size * 0.42) {
          const light = getIntersectionLightState(inter, worldTimeSec);
          const isNS = Math.abs(fwdZ) > Math.abs(fwdX);
          const sig = isNS ? light.ns : light.ew;
          if (sig === 'red' && this.lastIntersectionViolationId !== inter.id) {
            this.lastIntersectionViolationId = inter.id;
            this.redLightCooldown = 6.0;
            this.state.violations++;
            this.state.satisfaction = Math.max(20, this.state.satisfaction - 8);
            this.events.onToast('Red Light Violation! -$50', 'danger', 'Watch intersection signals');
            this.events.onEarnCash(-50, 0);
          }
        } else if (dist > inter.size * 0.9 && this.lastIntersectionViolationId === inter.id) {
          this.lastIntersectionViolationId = '';
        }
      }
    }

    // 3. Determine active target stop (Route Stop OR nearest available Free Roam stop!)
    let targetStop = this.state.nextStop;
    if (this.state.mode === 'freeroam') {
      targetStop = null;
      let bestDist = 30;
      for (const s of BUS_STOPS) {
        if (this.freeRoamCooldowns.has(s.id)) continue;
        const d = Math.hypot(bus.x - s.x, bus.z - s.z);
        if (d < bestDist) {
          bestDist = d;
          targetStop = s;
        }
      }
      this.state.nextStop = targetStop;
    }

    if (!targetStop) {
      this.state.dockState = 'approaching';
      return;
    }

    // Compute alignment inside Bus Stop bay
    const sinH = Math.sin(targetStop.heading);
    const cosH = Math.cos(targetStop.heading);
    const dx = bus.x - targetStop.x;
    const dz = bus.z - targetStop.z;
    const alongErr = Math.abs(dx * sinH + dz * cosH);
    const lateralErr = Math.abs(-dx * cosH + dz * sinH);
    const angErr = Math.abs(normalizeAngle(bus.heading - targetStop.heading));

    const inZone = alongErr < targetStop.bayLength * 0.48 && lateralErr < 3.4 && angErr < 0.65;
    if (inZone) {
      const latScore = Math.max(0, 1 - lateralErr / 3.2) * 50;
      const alongScore = Math.max(0, 1 - alongErr / (targetStop.bayLength * 0.48)) * 30;
      const angScore = Math.max(0, 1 - angErr / 0.65) * 20;
      this.state.alignmentScore = Math.round(latScore + alongScore + angScore);
    } else {
      this.state.alignmentScore = 0;
    }

    // Docking State Machine
    if (this.state.dockState === 'approaching') {
      if (inZone) {
        this.state.dockState = 'in_zone';
      }
    } else if (this.state.dockState === 'in_zone') {
      if (!inZone) {
        this.state.dockState = 'approaching';
      } else if (bus.speedKmh < 2.2 && bus.doorsOpen) {
        // Begin boarding & alighting!
        const room = Math.max(0, spec.capacity - bus.passengersOnboard);
        const alight =
          bus.passengersOnboard > 0
            ? Math.min(bus.passengersOnboard, 2 + Math.floor(Math.random() * 6))
            : 0;
        const board = Math.min(room + alight, targetStop.waitingBase);

        this.state.alightingCount = alight;
        this.state.boardingTarget = board;
        this.state.boardingProgress = 0;
        this.state.dockState = 'boarding';
        this.events.onStopExchange(targetStop.id, board, alight);
      }
    } else if (this.state.dockState === 'boarding') {
      if (!bus.doorsOpen || bus.speedKmh > 3.5) {
        this.events.onToast('Keep Doors Open While Boarding!', 'warning');
        this.state.dockState = 'in_zone';
        return;
      }
      this.state.boardingProgress += dt * 0.42;
      if (this.state.boardingProgress >= 1) {
        this.state.boardingProgress = 1;
        this.state.dockState = 'depart_ready';

        // Update passenger count & fares
        bus.passengersOnboard = Math.max(
          0,
          Math.min(
            spec.capacity,
            bus.passengersOnboard - this.state.alightingCount + this.state.boardingTarget
          )
        );
        const served = this.state.boardingTarget + this.state.alightingCount;
        const perfect = this.state.alignmentScore >= 82;
        if (perfect) this.state.perfectStops++;

        const fareCash =
          this.state.boardingTarget * 24 + (perfect ? 45 : 15);
        this.state.passengersServed += served;
        this.state.cashEarned += fareCash;
        this.events.onEarnCash(fareCash, this.state.boardingTarget);
        this.events.onStopCompleted(targetStop, fareCash);
      }
    } else if (this.state.dockState === 'depart_ready') {
      // Advance to next stop as soon as doors close!
      if (!bus.doorsOpen) {
        if (this.state.mode === 'freeroam') {
          this.freeRoamCooldowns.set(targetStop.id, 35);
          this.state.stopsCompleted++;
          this.state.dockState = 'approaching';
          this.state.nextStop = null;
        } else if (this.state.route) {
          this.state.stopsCompleted++;
          this.state.currentStopIndex++;
          if (this.state.currentStopIndex >= this.state.route.stopIds.length) {
            this.state.completed = true;
            this.state.nextStop = null;
            const grade = this.computeGrade();
            const gradeMul = grade === 'S' ? 1.35 : grade === 'A' ? 1.15 : 1.0;
            const routeBonus = Math.round(this.state.route.rewardCash * gradeMul);
            const xpBonus = Math.round(this.state.route.rewardXp * gradeMul);
            this.state.cashEarned += routeBonus;
            this.events.onEarnCash(routeBonus, 0);
            this.events.onRouteCompleted(this.state, grade, this.state.cashEarned, xpBonus);
          } else {
            this.state.nextStop = getBusStopById(
              this.state.route.stopIds[this.state.currentStopIndex]
            );
            this.state.dockState = 'approaching';
          }
        }
      }
    }
  }
}
