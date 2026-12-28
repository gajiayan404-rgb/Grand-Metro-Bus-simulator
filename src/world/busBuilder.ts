import * as THREE from 'three';
import type { BusId, BusLivery, BusModelSpec, BusState } from '../types/game';
import { BUS_LIVERIES } from '../game/specs';
import type { TextureLibrary } from '../graphics/textures';
import { buildO405Bus } from './o405Builder';
import { buildScaniaTouringBus, preloadScaniaTouring } from './scaniaBuilder';
import {
  buildVolgrenBus,
  isVolgrenBusId,
  preloadVolgrenOptimus,
} from './volgrenBuilder';

export interface BusVisualRefs {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  spec: BusModelSpec;
  cockpitEyeLocal: THREE.Vector3;
  seatAnchors: THREE.Vector3[];
  doorEntryLocal: THREE.Vector3;
  setLivery: (livery: BusLivery) => void;
  setDestination: (lineCode: string, text: string, colorHex?: string) => void;
  updateVisuals: (state: BusState, elapsedSec: number, nightFactor: number, inMenu?: boolean) => void;
  dispose: () => void;
  whenReady?: Promise<void>;
}

export function preloadBusModel(busId: BusId): void {
  if (busId === 'scania_touring') {
    preloadScaniaTouring();
  } else if (isVolgrenBusId(busId)) {
    preloadVolgrenOptimus(busId);
  }
}

export function buildBusModel(
  busId: BusId,
  liveryId: string,
  textures: TextureLibrary
): BusVisualRefs {
  if (busId === 'scania_touring') {
    return buildScaniaTouringBus(textures);
  }
  if (busId === 'o405') {
    return buildO405Bus(textures);
  }
  const livery = BUS_LIVERIES.find((l) => l.id === liveryId) ?? BUS_LIVERIES[0];
  if (isVolgrenBusId(busId)) {
    return buildVolgrenBus(busId, livery, textures);
  }
  return buildVolgrenBus('volgren_translink', livery, textures);
}
