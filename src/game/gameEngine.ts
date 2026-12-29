import * as THREE from 'three';
import type {
  ActiveRouteState,
  BusId,
  BusState,
  CameraMode,
  CareerProgress,
  GameSettings,
  RouteDef,
} from '../types/game';
import { BUS_LIVERIES, BUS_MODELS } from './specs';
import { addCareerXp, loadProgress, loadSettings, saveProgress, saveSettings } from './saveSystem';
import { createInitialBusState, stepBusPhysics, type BusInputState } from './busPhysics';
import { RouteManager } from './routeManager';
import { createTextureLibrary, type TextureLibrary } from '../graphics/textures';
import { createAtmospherePipeline, type AtmosphereRefs } from '../graphics/postprocessing';
import type { WeatherParticlesRefs } from '../graphics/weatherParticles';
import { createVehicleEffects, type VehicleEffectsRefs } from '../graphics/vehicleEffects';
import { createPlanarReflector, type PlanarReflectorHandle } from '../graphics/planarReflection';
import type { CityWorldRefs } from '../world/cityBuilder';
import { createMenuShowroom, MENU_STAGE_POS, type MenuShowroomRefs } from '../world/menuShowroom';
import { buildBusModel, type BusVisualRefs } from '../world/busBuilder';
import type { TrafficSystemRefs } from '../world/trafficSystem';
import type { PassengerSystemRefs } from '../world/passengerSystem';
import { findNearestRoadPoint, getBusStopById, refreshBusStopElevations } from '../world/roadNetwork';
import { getDistrictAt, getSurfaceHeight, WATER_Y } from '../world/elevation';

interface WorldModulesBundle {
  buildCityWorld: typeof import('../world/cityBuilder').buildCityWorld;
  createTrafficSystem: typeof import('../world/trafficSystem').createTrafficSystem;
  createPassengerSystem: typeof import('../world/passengerSystem').createPassengerSystem;
  createWeatherParticles: typeof import('../graphics/weatherParticles').createWeatherParticles;
  initMultiCityData: typeof import('../world/multiCityNav').initMultiCityData;
  isMultiCityReady: typeof import('../world/multiCityNav').isMultiCityReady;
}
import { SoundEngine } from '../audio/soundEngine';
import { HudManager } from '../ui/hudManager';

const CAMERA_MODES: CameraMode[] = [
  'chase_far',
  'chase_close',
  'cockpit',
  'drone',
  'curb',
];

export class BusGameEngine {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  private textures: TextureLibrary;
  private atmosphere: AtmosphereRefs;
  private city: CityWorldRefs | null = null;
  private showroom: MenuShowroomRefs;
  private traffic: TrafficSystemRefs | null = null;
  private passengers: PassengerSystemRefs | null = null;
  private rainFx: WeatherParticlesRefs | null = null;
  private vehicleFx: VehicleEffectsRefs;
  private wetRoadReflector: PlanarReflectorHandle | null = null;
  private harborReflector: PlanarReflectorHandle | null = null;
  private sound: SoundEngine;
  private hud: HudManager;

  private busVisual: BusVisualRefs;
  private busState: BusState;
  private chassisDyn = { pitchOffset: 0, rollOffset: 0 };

  private settings: GameSettings;
  private progress: CareerProgress;
  private routeManager: RouteManager;

  // Next-stop 3D sky beacon
  private targetBeacon: THREE.Mesh | null = null;
  private worldModules: WorldModulesBundle | null = null;
  private worldModulesPromise: Promise<WorldModulesBundle> | null = null;
  private worldBuildPhase: 0 | 1 | 2 | 3 = 0;
  private worldStreamingStarted = false;
  private multiCityHooked = false;
  private deferredInitScheduled = false;
  private disposed = false;

  // Loop & modes
  private inMenu = true;
  private paused = false;
  private elapsedSec = 0;
  private lastFrameMs = 0;
  private animId = 0;
  private camModeIdx = 0;
  private camSmoothPos = new THREE.Vector3(-10.6, 5.2, 60);
  private camSmoothLook = new THREE.Vector3(-10.6, 2.0, 74);
  private orbitYaw = 0;
  private orbitPitch = 0.2;
  private orbitZoom = 1.0;
  private isDraggingCam = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private camShake = 0;

  // Input state
  private keys = new Set<string>();
  private virtualInput = { throttle: false, brake: false, left: false, right: false };

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement, initialProgress?: CareerProgress) {
    this.canvas = canvas;
    this.settings = loadSettings();
    this.progress = initialProgress ?? loadProgress();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.debug.checkShaderErrors = false;
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      62,
      window.innerWidth / window.innerHeight,
      0.25,
      4500
    );

    refreshBusStopElevations();

    this.textures = createTextureLibrary({ deferWorld: true });
    this.atmosphere = createAtmospherePipeline(
      this.renderer,
      this.scene,
      this.camera,
      this.settings.quality
    );

    this.showroom = createMenuShowroom();
    this.showroom.setQualityReflection(this.settings.quality !== 'low');
    this.scene.add(this.showroom.group);

    this.vehicleFx = createVehicleEffects();
    this.scene.add(this.vehicleFx.group);

    this.sound = new SoundEngine();
    this.sound.setVolume(this.settings.masterVolume, this.settings.muted);

    this.busState = createInitialBusState(
      MENU_STAGE_POS.x,
      MENU_STAGE_POS.z,
      0.56,
      MENU_STAGE_POS.y
    );
    this.busState.headlights = true;
    this.busState.interiorLights = true;
    this.busVisual = buildBusModel(
      this.progress.selectedBus,
      this.progress.selectedLivery,
      this.textures
    );
    this.busVisual.updateVisuals(this.busState, 0, this.atmosphere.nightFactor, this.inMenu);
    this.scene.add(this.busVisual.root);
    this.syncStageVisibility();

    this.routeManager = new RouteManager(null, {
      onToast: (text, type, sub) => this.hud.showToast(text, type, sub),
      onStopExchange: (stopId, board, alight) => {
        this.passengers?.triggerStopExchange(stopId, board, alight);
        this.sound.playStopChime();
      },
      onStopCompleted: (stop, bonus) => {
        this.hud.showToast(`${stop.name} Served!`, 'success', `+$${bonus} · Close doors [O] to depart`);
      },
      onEarnCash: (amount, pax) => {
        this.progress.cash = Math.max(0, this.progress.cash + amount);
        this.progress.totalPassengers += pax;
        saveProgress(this.progress);
      },
      onRouteCompleted: (summary: ActiveRouteState, grade: string, totalCash: number, xp: number) => {
        if (summary.route) {
          const prev = this.progress.completedRoutes[summary.route.id];
          const rankOrder: Record<string, number> = { S: 4, A: 3, B: 2, C: 1 };
          const bestGrade =
            prev && (rankOrder[prev.bestGrade] ?? 0) > (rankOrder[grade] ?? 0)
              ? prev.bestGrade
              : grade;
          this.progress.completedRoutes[summary.route.id] = {
            bestGrade,
            completions: (prev?.completions ?? 0) + 1,
            bestTimeSec: prev
              ? Math.min(prev.bestTimeSec, summary.elapsedSec)
              : summary.elapsedSec,
          };
        }
        const leveled = addCareerXp(this.progress, xp);
        saveProgress(this.progress);
        this.sound.playSuccessFanfare();
        if (leveled) {
          this.hud.showToast(`Level Up! Driver Level ${this.progress.level}`, 'success');
        }
        this.hud.showRouteSummary(summary, grade, totalCash, xp);
      },
    });

    this.hud = new HudManager(uiRoot, {
      onStartDrive: (route) => this.startDrive(route),
      onSelectBus: (busId) => this.switchBusModel(busId),
      onSelectLivery: (livId) => this.selectLivery(livId),
      onUpdateSettings: (partial) => this.updateSettings(partial),
      onToggleControl: (action) => this.handleControlAction(action),
      onVirtualPedal: (kind, active) => {
        this.sound.unlock();
        this.virtualInput[kind] = active;
      },
      onResetBus: () => this.resetBusToNearestRoad(),
      onRestartRoute: () => this.startDrive(this.routeManager.state.route),
      onExitToMenu: () => this.returnToMenu(),
      onSetPaused: (p) => this.setPaused(p),
    });
    this.hud.showMenu(this.progress, this.settings);
    this.bindWindowEvents();

    this.lastFrameMs = performance.now();
    // Wait up to 480ms for async hero bus assets before triggering heavy initial WebGL shader compilation,
    // so Showroom + Hero Bus compile together in one pass and network transfers never stall behind D3D11 init.
    const initialBusReady = this.busVisual.whenReady;
    if (initialBusReady) {
      let loopStarted = false;
      const startRenderLoop = () => {
        if (this.disposed || loopStarted) return;
        loopStarted = true;
        this.lastFrameMs = performance.now();
        this.animId = requestAnimationFrame(this.loop);
        this.scheduleDeferredWorldInit();
      };
      const waitFirstPaint = setTimeout(startRenderLoop, 480);
      void initialBusReady.then(() => {
        clearTimeout(waitFirstPaint);
        startRenderLoop();
      });
    } else {
      this.animId = requestAnimationFrame(this.loop);
      this.scheduleDeferredWorldInit();
    }
  }

  private bindWindowEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);

    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('WebGL context lost — waiting for automatic restore');
    });
    this.canvas.addEventListener('webglcontextrestored', () => {
      console.info('WebGL context restored cleanly');
      this.atmosphere.resize(window.innerWidth, window.innerHeight);
    });

    this.canvas.addEventListener('mousedown', (e) => {
      this.sound.unlock();
      if (this.paused) return;
      this.isDraggingCam = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    });
    window.addEventListener('mouseup', () => {
      this.isDraggingCam = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (!this.isDraggingCam) return;
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.orbitYaw -= dx * 0.005;
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + dy * 0.004, -0.25, 0.75);
    });
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (this.paused) return;
        this.orbitZoom = THREE.MathUtils.clamp(
          this.orbitZoom + e.deltaY * 0.0008,
          this.inMenu ? 0.78 : 0.65,
          this.inMenu ? 1.35 : 1.8
        );
      },
      { passive: true }
    );
  }

  private onResize = (): void => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.atmosphere.resize(window.innerWidth, window.innerHeight);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    this.sound.unlock();
    const code = e.code;
    if (
      code === 'Space' ||
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    if (e.repeat) {
      this.keys.add(code);
      return;
    }
    this.keys.add(code);

    if (this.inMenu) {
      if (code === 'Escape' && this.hud.isAtlasOpen()) {
        this.hud.toggleAtlas(false);
      } else if (code === 'KeyM') {
        this.hud.toggleAtlas();
      }
      return;
    }

    if (code === 'Escape') {
      if (this.hud.isAtlasOpen()) {
        this.hud.toggleAtlas(false);
      } else {
        this.setPaused(!this.paused);
      }
      return;
    }

    if (code === 'KeyM') {
      this.hud.toggleAtlas();
      return;
    }

    if (this.paused || this.hud.isAtlasOpen()) return;

    switch (code) {
      case 'KeyO':
        this.handleControlAction('doors');
        break;
      case 'KeyQ':
        this.handleControlAction('left');
        break;
      case 'KeyE':
        this.handleControlAction('right');
        break;
      case 'KeyH':
        this.handleControlAction('hazards');
        break;
      case 'KeyL':
        this.handleControlAction('lights');
        break;
      case 'KeyV':
        this.handleControlAction('wipers');
        break;
      case 'KeyI':
        this.handleControlAction('cabin');
        break;
      case 'KeyK':
        this.handleControlAction('cruise');
        break;
      case 'KeyC':
        this.handleControlAction('camera');
        break;
      case 'KeyP':
        this.handleControlAction('handbrake');
        break;
      case 'KeyB':
        this.handleControlAction('engine');
        break;
      case 'KeyR':
        this.resetBusToNearestRoad();
        break;
      case 'Space':
        if (this.busState.speedKmh < 3) {
          this.handleControlAction('handbrake');
        }
        break;
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleControlAction(action: string): void {
    this.sound.unlock();
    if (action === 'refresh_menu') {
      this.hud.renderMenuContent(this.progress, this.settings);
      return;
    }

    switch (action) {
      case 'doors':
        if (this.busState.speedKmh > 6 && !this.busState.doorsOpen) {
          this.hud.showToast('Stop Bus Before Opening Doors', 'warning');
          return;
        }
        this.busState.doorsOpen = !this.busState.doorsOpen;
        this.sound.playDoorSound(this.busState.doorsOpen);
        break;
      case 'left':
        this.busState.leftBlinker = !this.busState.leftBlinker;
        if (this.busState.leftBlinker) this.busState.rightBlinker = false;
        break;
      case 'right':
        this.busState.rightBlinker = !this.busState.rightBlinker;
        if (this.busState.rightBlinker) this.busState.leftBlinker = false;
        break;
      case 'hazards':
        this.busState.hazards = !this.busState.hazards;
        break;
      case 'lights':
        if (!this.busState.headlights) {
          this.busState.headlights = true;
          this.busState.highBeams = false;
          this.hud.showToast('Headlights: Low Beam', 'info');
        } else if (!this.busState.highBeams) {
          this.busState.highBeams = true;
          this.hud.showToast('Headlights: High Beam', 'info');
        } else {
          this.busState.headlights = false;
          this.busState.highBeams = false;
          this.hud.showToast('Headlights: Off', 'info');
        }
        break;
      case 'wipers':
        this.busState.wipersOn = !this.busState.wipersOn;
        break;
      case 'cabin':
        this.busState.interiorLights = !this.busState.interiorLights;
        break;
      case 'cruise':
        if (this.busState.cruiseControlKmh !== null) {
          this.busState.cruiseControlKmh = null;
          this.hud.showToast('Cruise Control Disengaged', 'info');
        } else if (this.busState.speedKmh >= 15 && this.busState.gear === 'D') {
          this.busState.cruiseControlKmh = Math.round(this.busState.speedKmh);
          this.hud.showToast(`Cruise Control Set: ${this.busState.cruiseControlKmh} km/h`, 'success');
        } else {
          this.hud.showToast('Drive > 15 km/h to set Cruise Control', 'warning');
        }
        break;
      case 'horn':
        this.busState.hornActive = true;
        setTimeout(() => {
          this.busState.hornActive = false;
        }, 420);
        break;
      case 'handbrake':
        this.busState.handbrake = !this.busState.handbrake;
        this.hud.showToast(
          this.busState.handbrake ? 'Parking Brake Engaged' : 'Parking Brake Released',
          'info'
        );
        break;
      case 'engine':
        this.busState.engineRunning = !this.busState.engineRunning;
        if (this.busState.engineRunning) this.sound.playStopChime();
        this.hud.showToast(
          this.busState.engineRunning ? 'Engine Started' : 'Engine Turned Off',
          this.busState.engineRunning ? 'success' : 'warning'
        );
        break;
      case 'gear_P':
        this.busState.gear = 'P';
        this.busState.handbrake = true;
        break;
      case 'gear_R':
        this.busState.gear = 'R';
        this.busState.handbrake = false;
        break;
      case 'gear_N':
        this.busState.gear = 'N';
        this.busState.handbrake = false;
        break;
      case 'gear_D':
        this.busState.gear = 'D';
        this.busState.handbrake = false;
        break;
      case 'camera':
        this.camModeIdx = (this.camModeIdx + 1) % CAMERA_MODES.length;
        this.orbitYaw = 0;
        this.orbitPitch = 0.2;
        this.orbitZoom = 1.0;
        break;
    }
  }

  private switchBusModel(busId: BusId): void {
    this.progress.selectedBus = busId;
    const defLiv = BUS_MODELS[busId].defaultLiveryId;
    if (this.progress.unlockedLiveries.includes(defLiv)) {
      this.progress.selectedLivery = defLiv;
    }
    saveProgress(this.progress);

    this.scene.remove(this.busVisual.root);
    this.busVisual.dispose();
    this.busVisual = buildBusModel(busId, this.progress.selectedLivery, this.textures);
    this.busVisual.root.position.set(this.busState.x, this.busState.y, this.busState.z);
    this.busVisual.root.rotation.set(
      this.busState.pitch,
      this.busState.heading,
      this.busState.roll,
      'YXZ'
    );
    this.scene.add(this.busVisual.root);
    this.busVisual.updateVisuals(
      this.busState,
      this.elapsedSec,
      this.atmosphere.nightFactor,
      this.inMenu
    );
    this.syncDestinationDisplay();
    this.hud.renderMenuContent(this.progress, this.settings);
  }

  private selectLivery(liveryId: string): void {
    const liv = BUS_LIVERIES.find((l) => l.id === liveryId);
    if (!liv) return;

    if (!this.progress.unlockedLiveries.includes(liveryId)) {
      if (this.progress.cash < liv.price) {
        this.hud.showToast(`Need $${liv.price} to unlock ${liv.name}`, 'warning');
        return;
      }
      this.progress.cash -= liv.price;
      this.progress.unlockedLiveries.push(liveryId);
      this.hud.showToast(`Unlocked ${liv.name} Paint!`, 'success');
    }

    this.progress.selectedLivery = liveryId;
    saveProgress(this.progress);
    this.busVisual.setLivery(liv);
    this.hud.renderMenuContent(this.progress, this.settings);
  }

  private updateSettings(partial: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...partial };
    saveSettings(this.settings);
    this.atmosphere.setQuality(this.settings.quality);
    this.showroom.setQualityReflection(this.settings.quality !== 'low');
    this.traffic?.setDensity(this.settings.trafficDensity);
    this.sound.setVolume(this.settings.masterVolume, this.settings.muted);
  }

  private loadWorldModules(): Promise<WorldModulesBundle> {
    if (this.worldModules) return Promise.resolve(this.worldModules);
    if (!this.worldModulesPromise) {
      this.worldModulesPromise = Promise.all([
        import('../world/cityBuilder'),
        import('../world/trafficSystem'),
        import('../world/passengerSystem'),
        import('../graphics/weatherParticles'),
        import('../world/multiCityNav'),
      ]).then(([cityMod, trafficMod, passMod, weatherMod, multiCityMod]) => {
        const bundle: WorldModulesBundle = {
          buildCityWorld: cityMod.buildCityWorld,
          createTrafficSystem: trafficMod.createTrafficSystem,
          createPassengerSystem: passMod.createPassengerSystem,
          createWeatherParticles: weatherMod.createWeatherParticles,
          initMultiCityData: multiCityMod.initMultiCityData,
          isMultiCityReady: multiCityMod.isMultiCityReady,
        };
        this.worldModules = bundle;
        return bundle;
      });
    }
    return this.worldModulesPromise;
  }

  private buildWorldPhaseOne(): void {
    if (this.worldBuildPhase >= 1 || !this.worldModules) return;
    this.worldBuildPhase = 1;
    this.textures.ensureWorldTextures();

    this.city = this.worldModules.buildCityWorld(
      this.textures,
      (cityKey) => {
        if (this.inMenu) return;
        if (cityKey === 'tokyo' && this.busState.x < -1900) {
          this.hud.showToast('Tokyo Bay 3D Scenery Loaded', 'success');
        } else if (cityKey === 'rio' && this.busState.x > 1600 && this.busState.z < 1540) {
          this.hud.showToast('Rio de Janeiro 3D Scenery Loaded', 'success');
        } else if (cityKey === 'barcelona' && this.busState.z > 1540) {
          this.hud.showToast('Barcelona Sagrada & Port Scenery Loaded', 'success');
        } else if (cityKey === 'alps' && this.busState.z < -1800) {
          this.hud.showToast('Alps Snow Village & Summit Loaded', 'success');
        }
      },
      { deferStream: true }
    );
    this.city.group.visible = !this.inMenu;
    this.scene.add(this.city.group);
    this.hud.setCityMapData(this.city.colliders);

    const cullFarCitiesForMirror = (): (() => void) => {
      const hidden: Array<{ obj: THREE.Object3D; prev: boolean }> = [];
      const cx = this.busState.x;
      const cz = this.busState.z;
      const checks: Array<[string, number, number]> = [
        ['tokyo_city_root', -2800, 0],
        ['rio_city_root', 2350, 0],
        ['barcelona_city_root', 200, 2900],
        ['alps_city_root', 450, -2950],
      ];
      for (const [name, rx, rz] of checks) {
        if (Math.hypot(cx - rx, cz - rz) > 1550) {
          const obj = this.city?.group.getObjectByName(name);
          if (obj && obj.visible) {
            hidden.push({ obj, prev: true });
            obj.visible = false;
          }
        }
      }
      return () => {
        for (const h of hidden) h.obj.visible = h.prev;
      };
    };

    this.wetRoadReflector = createPlanarReflector({
      width: 24,
      height: 118,
      textureSize: 192,
      reflectStrength: 0.44,
      fresnelPower: 2.2,
      blurRadiusPx: 1.4,
      puddleMode: true,
      edgeFade: true,
      tintColor: '#dcecff',
      intervalFrames: 4,
      onBeforePass: cullFarCitiesForMirror,
    });
    this.wetRoadReflector.reflector.rotation.order = 'YXZ';
    this.wetRoadReflector.reflector.renderOrder = 1;
    this.wetRoadReflector.reflector.visible = false;
    this.scene.add(this.wetRoadReflector.reflector);

    this.harborReflector = createPlanarReflector({
      width: 1460,
      height: 500,
      textureSize: 192,
      reflectStrength: 0.34,
      fresnelPower: 2.4,
      blurRadiusPx: 1.3,
      puddleMode: false,
      edgeFade: true,
      tintColor: '#8ad2f2',
      intervalFrames: 4,
      onBeforePass: cullFarCitiesForMirror,
    });
    this.harborReflector.reflector.position.set(0, WATER_Y + 0.025, 800);
    this.harborReflector.reflector.renderOrder = 1;
    this.harborReflector.reflector.visible = false;
    this.scene.add(this.harborReflector.reflector);

    this.rainFx = this.worldModules.createWeatherParticles();
    this.rainFx.group.visible = !this.inMenu;
    this.scene.add(this.rainFx.group);

    // Next-stop tall translucent sky beam beacon
    const beaconGeo = new THREE.CylinderGeometry(1.4, 2.2, 48, 16, 1, true);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: '#22c55e',
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.targetBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    this.targetBeacon.visible = false;
    this.scene.add(this.targetBeacon);
  }

  private buildWorldPhaseTwo(): void {
    if (this.worldBuildPhase >= 2 || !this.worldModules) return;
    this.buildWorldPhaseOne();
    this.worldBuildPhase = 2;

    this.traffic = this.worldModules.createTrafficSystem(this.textures, { deferStream: true });
    this.traffic.setDensity(this.settings.trafficDensity);
    this.traffic.group.visible = !this.inMenu;
    this.scene.add(this.traffic.group);

    this.passengers = this.worldModules.createPassengerSystem({ deferStream: true });
    this.passengers.group.visible = !this.inMenu;
    this.scene.add(this.passengers.group);
  }

  private ensureMultiCityHydrated(): void {
    if (this.multiCityHooked || !this.worldModules) return;
    this.multiCityHooked = true;
    const applyHydration = () => {
      if (this.disposed) return;
      this.buildWorldPhaseOne();
      this.city?.mergeMultiCityColliders();
      refreshBusStopElevations();
      this.city?.syncStopElevations();
      this.passengers?.syncStopElevations();
      if (this.city) {
        this.hud.setCityMapData(this.city.colliders);
      }
    };
    if (this.worldModules.isMultiCityReady()) {
      applyHydration();
    } else {
      void this.worldModules
        .initMultiCityData()
        .then(applyHydration)
        .catch((err) => console.error('Multi-city nav init error:', err));
    }
  }

  private startAllWorldStreaming(): void {
    this.ensureWorldBuiltSync();
    this.ensureMultiCityHydrated();
    if (this.worldStreamingStarted) return;
    this.worldStreamingStarted = true;
    this.textures.loadDeferredWorldMaps();
    this.city?.startStreaming();
    this.passengers?.startStreaming();
    this.traffic?.startStreaming();
  }

  private ensureWorldBuiltSync(): void {
    if (!this.worldModules) return;
    this.buildWorldPhaseTwo();
    this.worldBuildPhase = 3;
    this.syncStageVisibility();
  }

  private async ensureWorldBuiltAsync(): Promise<void> {
    await this.loadWorldModules();
    this.ensureWorldBuiltSync();
  }

  private scheduleDeferredWorldInit(): void {
    if (this.deferredInitScheduled) return;
    this.deferredInitScheduled = true;
    const busReady = this.busVisual.whenReady ?? Promise.resolve();
    // Wait until Frame 1 renders AND the hero bus attaches before lazily importing/building city modules
    requestAnimationFrame(() => {
      if (this.disposed) return;
      const safetyTimer = new Promise<void>((resolve) => setTimeout(resolve, 4500));
      void Promise.race([busReady, safetyTimer]).then(async () => {
        if (this.disposed) return;
        await this.loadWorldModules();
        if (this.disposed) return;
        requestAnimationFrame(() => {
          if (this.disposed) return;
          if (this.worldBuildPhase < 1) this.buildWorldPhaseOne();
          requestAnimationFrame(() => {
            if (this.disposed) return;
            if (this.worldBuildPhase < 2) this.buildWorldPhaseTwo();
            requestAnimationFrame(() => {
              if (this.disposed) return;
              this.worldBuildPhase = 3;
              this.startAllWorldStreaming();
            });
          });
        });
      });
    });
  }

  private syncDestinationDisplay(): void {
    const route = this.routeManager.state.route;
    if (route) {
      this.busVisual.setDestination(route.code, route.name, route.color);
    } else {
      this.busVisual.setDestination('FREE', 'GRAND METRO CITY', '#a855f7');
    }
  }

  private syncStageVisibility(): void {
    const isMenu = this.inMenu;
    this.showroom.group.visible = isMenu;
    if (this.city) this.city.group.visible = !isMenu;
    if (this.traffic) this.traffic.group.visible = !isMenu;
    if (this.passengers) this.passengers.group.visible = !isMenu;
    this.vehicleFx.group.visible = true;
    if (this.rainFx) this.rainFx.group.visible = !isMenu;
    if (isMenu) {
      if (this.wetRoadReflector) this.wetRoadReflector.reflector.visible = false;
      if (this.harborReflector) this.harborReflector.reflector.visible = false;
    }
  }

  private async startDrive(route: RouteDef | null): Promise<void> {
    if (!this.inMenu) return;
    this.sound.unlock();
    if (this.animId === 0 && !this.disposed) {
      this.lastFrameMs = performance.now();
      this.animId = requestAnimationFrame(this.loop);
    }
    if (this.worldBuildPhase < 3) {
      this.hud.showToast('Loading World Scenery…', 'info');
      await this.ensureWorldBuiltAsync();
    }
    if (this.disposed || !this.inMenu) return;
    this.startAllWorldStreaming();
    if (route) {
      const stop = getBusStopById(route.stopIds[0]);
      if (stop.district === 'tokyo' || stop.district === 'rio' || stop.district === 'barcelona' || stop.district === 'alps') {
        this.city?.prioritizeCity(stop.district);
      }
    }
    this.inMenu = false;
    this.paused = false;
    this.orbitYaw = 0;
    this.orbitPitch = 0.2;
    this.orbitZoom = 1.0;
    this.syncStageVisibility();

    const startStop = route ? getBusStopById(route.stopIds[0]) : getBusStopById('stop_central_hub');
    this.busState = createInitialBusState(
      startStop.x,
      startStop.z,
      startStop.heading,
      startStop.roadY
    );
    this.chassisDyn = { pitchOffset: 0, rollOffset: 0 };

    this.routeManager.reset(route);
    this.syncDestinationDisplay();
    this.hud.showHud();

    // Snap camera cleanly behind bus on drive start
    const sinH = Math.sin(this.busState.heading);
    const cosH = Math.cos(this.busState.heading);
    this.camSmoothPos.set(
      this.busState.x - sinH * 14,
      this.busState.y + 5.2,
      this.busState.z - cosH * 14
    );
    this.camSmoothLook.set(this.busState.x, this.busState.y + 2.0, this.busState.z);

    this.hud.showToast(
      route ? `Route ${route.code}: ${route.name}` : 'Free Roam Mode',
      'info',
      route
        ? this.city?.isCityReadyAt(startStop.x, startStop.z)
          ? 'Press [O] to board initial passengers, or drive to follow the GPS!'
          : 'Streaming 3D city scenery & buildings… hold tight for 1–2s!'
        : 'Explore Grand Metro, Tokyo, Rio, Barcelona & Alps · Pull into any Bus Stop bay!'
    );
  }

  private returnToMenu(): void {
    this.inMenu = true;
    this.paused = false;
    this.orbitYaw = 0;
    this.orbitPitch = 0.08;
    this.orbitZoom = 1.0;
    this.busState = createInitialBusState(
      MENU_STAGE_POS.x,
      MENU_STAGE_POS.z,
      0.56,
      MENU_STAGE_POS.y
    );
    this.busState.headlights = true;
    this.busState.interiorLights = true;
    this.syncStageVisibility();
    this.hud.showMenu(this.progress, this.settings);
  }

  private setPaused(paused: boolean): void {
    this.paused = paused;
    this.hud.setPaused(paused, this.settings);
  }

  private resetBusToNearestRoad(): void {
    const safe = findNearestRoadPoint(this.busState.x, this.busState.z, this.busState.y);
    this.busState.x = safe.x;
    this.busState.y = safe.y;
    this.busState.z = safe.z;
    this.busState.heading = safe.heading;
    this.busState.speedMs = 0;
    this.busState.speedKmh = 0;
    this.busState.pitch = 0;
    this.busState.roll = 0;
    this.hud.showToast('Bus Repositioned to Road', 'info');
  }

  private buildInputState(): BusInputState {
    const throttle =
      this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.virtualInput.throttle ? 1 : 0;
    const brake =
      this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.virtualInput.brake ? 1 : 0;
    const left =
      this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.virtualInput.left ? 1 : 0;
    const right =
      this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.virtualInput.right ? 1 : 0;
    const handbrake =
      this.busState.handbrake || (this.keys.has('Space') && this.busState.speedKmh >= 3);

    return {
      throttle,
      brake,
      steer: left - right,
      handbrake,
    };
  }

  private updateCamera(dt: number): void {
    if (this.inMenu) {
      // Hero 3/4 Coach Hangar framing matching Coach Simulator main menu showcase
      const drawerOpen = this.hud.isMenuDrawerOpen();
      const lenScale = Math.max(0.95, this.busVisual.spec.length / 12.2);
      const orbitAzimuth = 0.11 + this.orbitYaw;
      const dist = 13.4 * lenScale * this.orbitZoom;
      const camX = MENU_STAGE_POS.x + Math.sin(orbitAzimuth) * dist;
      const camZ = MENU_STAGE_POS.z + Math.cos(orbitAzimuth) * dist;
      const baseCamY = drawerOpen ? 2.55 : 2.15;
      const camY = THREE.MathUtils.clamp(baseCamY + this.orbitPitch * 1.8, 1.05, 5.2);
      const lookY = drawerOpen ? -0.35 : 1.52;
      this.camera.position.set(camX, camY, camZ);
      this.camera.lookAt(MENU_STAGE_POS.x - 0.2, lookY, MENU_STAGE_POS.z - 0.1);
      if (Math.abs(this.camera.fov - 48) > 0.2) {
        this.camera.fov = 48;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    const mode = CAMERA_MODES[this.camModeIdx];
    const b = this.busState;

    if (mode === 'cockpit') {
      // First-Person Driver Seat Eye Position
      this.busVisual.root.updateMatrixWorld();
      const eyeWorld = this.busVisual.cockpitEyeLocal
        .clone()
        .applyMatrix4(this.busVisual.chassisGroup.matrixWorld);
      const lookYaw = b.heading + this.orbitYaw;
      const lookPitch = -b.pitch + this.orbitPitch * 0.45 - 0.03;
      const lookDist = 20;
      const target = new THREE.Vector3(
        eyeWorld.x + Math.sin(lookYaw) * Math.cos(lookPitch) * lookDist,
        eyeWorld.y + Math.sin(lookPitch) * lookDist,
        eyeWorld.z + Math.cos(lookYaw) * Math.cos(lookPitch) * lookDist
      );
      this.camera.position.copy(eyeWorld);
      this.camera.lookAt(target);
      if (this.camera.fov !== 70) {
        this.camera.fov = 70;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    const targetFov = mode === 'chase_close' ? 66 + Math.min(8, b.speedKmh * 0.08) : 60;
    if (Math.abs(this.camera.fov - targetFov) > 0.2) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 5);
      this.camera.updateProjectionMatrix();
    }

    if (!this.isDraggingCam && Math.abs(this.orbitYaw) > 0.005) {
      this.orbitYaw *= Math.pow(0.25, dt);
    }

    let dist = 14.5 * this.orbitZoom;
    let height = 5.2;
    let lookAhead = 6.0;
    let sideOffset = 0;

    if (mode === 'chase_close') {
      dist = 10.2 * this.orbitZoom;
      height = 3.6;
      lookAhead = 7.5;
    } else if (mode === 'drone') {
      dist = 24.0 * this.orbitZoom;
      height = 20.5;
      lookAhead = 8.0;
    } else if (mode === 'curb') {
      dist = Math.max(6.4, this.busVisual.spec.length * 0.64);
      height = 1.95;
      sideOffset = -3.15;
      lookAhead = 4.2;
    }

    const camHeading = b.heading + this.orbitYaw;
    const sinC = Math.sin(camHeading);
    const cosC = Math.cos(camHeading);

    const camX = b.x - sinC * dist + -cosC * sideOffset;
    const camZ = b.z - cosC * dist + sinC * sideOffset;
    let camY = b.y + height + this.orbitPitch * 3.5;
    if (mode !== 'drone') {
      const roadBehindY = getSurfaceHeight(camX, camZ, b.y + 2.5);
      if (Math.abs(roadBehindY - b.y) < 12.0 && camY < roadBehindY + 3.2) {
        camY = roadBehindY + 3.2;
      }
    }
    const desiredPos = new THREE.Vector3(camX, camY, camZ);
    const desiredLook = new THREE.Vector3(
      b.x + Math.sin(b.heading) * lookAhead,
      b.y + 1.85,
      b.z + Math.cos(b.heading) * lookAhead
    );

    const lerpAmt = Math.min(1, dt * 8.5);
    this.camSmoothPos.lerp(desiredPos, lerpAmt);
    this.camSmoothLook.lerp(desiredLook, Math.min(1, dt * 11));

    // Apply subtle impact camera shake
    if (this.camShake > 0.001) {
      this.camera.position.set(
        this.camSmoothPos.x + (Math.random() - 0.5) * this.camShake,
        this.camSmoothPos.y + (Math.random() - 0.5) * this.camShake,
        this.camSmoothPos.z + (Math.random() - 0.5) * this.camShake
      );
      this.camShake *= Math.pow(0.02, dt);
    } else {
      this.camera.position.copy(this.camSmoothPos);
    }

    this.camera.lookAt(this.camSmoothLook);
  }

  private loop = (nowMs: number): void => {
    this.animId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (!this.paused) {
      this.elapsedSec += dt;

      // Horn input (hold F)
      if (!this.inMenu) {
        this.busState.hornActive = this.keys.has('KeyF');
      }

      // Update Atmosphere & Weather
      this.atmosphere.update(
        dt,
        this.settings.timeOfDay,
        this.settings.weather,
        this.busState.x,
        this.busState.y,
        this.busState.z,
        this.busState.speedKmh,
        this.inMenu,
        (nightFactor, wetness) => {
          if (this.inMenu || !this.city) return;
          this.textures.wetRoadUpdate(wetness);
          this.city.update(
            dt,
            this.elapsedSec,
            nightFactor,
            wetness,
            this.busState.x,
            this.busState.z
          );
        }
      );

      if (this.inMenu) {
        this.showroom.update(this.elapsedSec);
      } else if (this.traffic) {
        // Update AI Traffic when driving in city
        this.traffic.update(
          dt,
          this.elapsedSec,
          this.atmosphere.nightFactor,
          this.busState
        );
      }

      // Update Player Bus Physics when driving
      if (!this.inMenu && this.city && this.traffic) {
        const input = this.buildInputState();
        const prevDist = this.routeManager.state.distanceDrivenKm;
        const stepRes = stepBusPhysics(
          this.busState,
          this.busVisual.spec,
          input,
          dt,
          this.city.colliders,
          this.traffic.getObstacles(),
          this.chassisDyn
        );

        if (stepRes.collided) {
          this.sound.playCollision(stepRes.impactSpeedMs);
          this.camShake = Math.min(0.65, stepRes.impactSpeedMs * 0.045);
          if (stepRes.impactSpeedMs > 4.5) {
            this.routeManager.state.satisfaction = Math.max(
              20,
              this.routeManager.state.satisfaction - 4
            );
            this.hud.showToast('Collision Impact!', 'danger', 'Watch buildings and traffic');
          }
        }
        if (stepRes.waterReset) {
          this.hud.showToast('Water Hazard — Rescued to Road', 'warning');
        }
        if (stepRes.repairedAtDepot && Math.floor(this.elapsedSec * 2) % 4 === 0) {
          this.hud.showToast('Depot Service Active', 'success', 'Refueling & repairing hull');
        }

        // Route & Stop progression
        this.routeManager.update(
          dt,
          this.elapsedSec,
          this.busState,
          this.busVisual.spec,
          this.settings.strictRules
        );

        const deltaDist = this.routeManager.state.distanceDrivenKm - prevDist;
        if (deltaDist > 0) {
          this.progress.totalDistanceKm += deltaDist;
        }
      }

      // Sync 3D Bus Transform + Suspension Pitch/Roll
      this.busVisual.root.position.set(this.busState.x, this.busState.y, this.busState.z);
      this.busVisual.root.rotation.set(
        this.busState.pitch,
        this.busState.heading,
        this.busState.roll,
        'YXZ'
      );
      this.busVisual.chassisGroup.rotation.x = this.chassisDyn.pitchOffset;
      this.busVisual.chassisGroup.rotation.z = this.chassisDyn.rollOffset;

      this.busVisual.updateVisuals(
        this.busState,
        this.elapsedSec,
        this.atmosphere.nightFactor,
        this.inMenu
      );

      // Update Stop Beacon Rings & Sky Target Beam (fade out gently inside bay so stopped bus stays crisp)
      const nextStop = this.routeManager.state.nextStop;
      const distToNextStop = nextStop
        ? Math.hypot(nextStop.x - this.busState.x, nextStop.z - this.busState.z)
        : 999;
      if (this.city) {
        for (const ring of this.city.stopBeaconRings) {
          const isTarget = !this.inMenu && nextStop?.id === ring.userData.stopId;
          const mat = ring.material as THREE.MeshBasicMaterial;
          if (isTarget) {
            mat.opacity = 0.34 + Math.sin(this.elapsedSec * 4.5) * 0.14;
            const s = 1 + Math.sin(this.elapsedSec * 4.5) * 0.08;
            ring.scale.set(s, 1, s);
          } else {
            mat.opacity = 0;
          }
        }
      }

      if (this.targetBeacon) {
        if (!this.inMenu && nextStop && distToNextStop > 14) {
          const approachFade = THREE.MathUtils.smoothstep(distToNextStop, 14, 34);
          this.targetBeacon.visible = true;
          this.targetBeacon.position.set(
            nextStop.x,
            (nextStop.roadY ?? 0) + 24,
            nextStop.z
          );
          (this.targetBeacon.material as THREE.MeshBasicMaterial).opacity =
            (0.14 + Math.sin(this.elapsedSec * 3.5) * 0.04) * approachFade;
        } else {
          this.targetBeacon.visible = false;
        }
      }

      // Update Volumetric Headlight Cones, Exhaust Smoke, Tire Dust, Alpine Snow & Rain Particles
      if (!this.inMenu && this.city) {
        const gsStatus = this.city.gasStations.update(
          dt,
          this.elapsedSec,
          this.atmosphere.nightFactor,
          this.busState,
          this.inMenu,
          this.progress.cash
        );
        if (gsStatus.costDeducted > 0) {
          this.progress.cash = Math.max(0, this.progress.cash - gsStatus.costDeducted);
        }
        if (gsStatus.enteredNow) {
          this.sound.playStopChime();
          this.hud.showToast(gsStatus.stationName, 'info', 'Slow down inside Fuel Bay to refuel');
        } else if (gsStatus.enteredServiceNow) {
          this.sound.playStopChime();
          this.hud.showToast(gsStatus.stationName, 'info', 'Plaza Service Bay — Slow down for hull & tire care');
        }
        if (gsStatus.completedNow) {
          saveProgress(this.progress);
          this.sound.playSuccessFanfare();
          this.hud.showToast('Tank Full — 100% Fuel!', 'success', gsStatus.stationName);
        } else if (gsStatus.serviceCompletedNow) {
          saveProgress(this.progress);
          this.sound.playSuccessFanfare();
          this.hud.showToast('Plaza Service Complete — 100% Hull!', 'success', gsStatus.stationName);
        }
        this.busState.activeFuelStation = gsStatus.inFuelZone
          ? gsStatus.refueling
            ? `⛽ ${gsStatus.stationName.toUpperCase()} · REFUELING ${Math.round(this.busState.fuel)}%`
            : this.busState.fuel >= 99.8
              ? `⛽ ${gsStatus.stationName.toUpperCase()} · TANK FULL (100%)`
              : `⛽ ${gsStatus.stationName.toUpperCase()} · SLOW TO REFUEL`
          : gsStatus.inServiceZone
            ? gsStatus.servicing
              ? `🔧 PLAZA SERVICE · RESTORING HULL ${Math.round(this.busState.hull)}%`
              : this.busState.hull >= 99.8
                ? `🔧 ${gsStatus.stationName.toUpperCase()} · SERVICE 100%`
                : `🔧 ${gsStatus.stationName.toUpperCase()} · SLOW TO SERVICE`
            : undefined;
      } else {
        this.busState.activeFuelStation = undefined;
      }

      const isAlpsZone = !this.inMenu && getDistrictAt(this.busState.x, this.busState.z).id === 'alps';
      this.vehicleFx.update(
        dt,
        this.busState,
        this.busVisual.spec,
        this.settings.weather === 'rain',
        this.atmosphere.nightFactor,
        this.inMenu,
        this.atmosphere.wetness
      );
      if (!this.inMenu && this.rainFx) {
        this.rainFx.update({
          dt,
          elapsedSec: this.elapsedSec,
          centerX: this.busState.x,
          centerY: this.busState.y,
          centerZ: this.busState.z,
          weather: this.settings.weather,
          isAlps: isAlpsZone,
          nightFactor: this.atmosphere.nightFactor,
          inMenu: this.inMenu,
        });
      }

      // Planar Wet-Road & Harbor Water Reflections (at most 1 active outdoor reflector pass per frame)
      if (!this.inMenu && this.settings.quality !== 'low' && this.wetRoadReflector && this.harborReflector) {
        const wet = this.atmosphere.wetness;
        const flatRoad =
          Math.abs(this.busState.pitch) < 0.055 && Math.abs(this.busState.roll) < 0.055;
        if (wet > 0.12 && flatRoad) {
          this.wetRoadReflector.reflector.visible = true;
          this.harborReflector.reflector.visible = false;
          const sinH = Math.sin(this.busState.heading);
          const cosH = Math.cos(this.busState.heading);
          this.wetRoadReflector.reflector.position.set(
            this.busState.x + sinH * 28,
            this.busState.y + 0.015,
            this.busState.z + cosH * 28
          );
          this.wetRoadReflector.reflector.rotation.set(-Math.PI / 2, this.busState.heading, 0, 'YXZ');
          this.wetRoadReflector.setStrength(THREE.MathUtils.lerp(0.18, 0.46, wet));
          this.wetRoadReflector.setTime(this.elapsedSec);
        } else {
          this.wetRoadReflector.reflector.visible = false;
          const nearHarbor =
            (this.settings.quality === 'high' || this.settings.quality === 'ultra') &&
            Math.abs(this.busState.x) < 680 &&
            this.busState.z > 280 &&
            this.busState.z < 1160;
          this.harborReflector.reflector.visible = nearHarbor;
          if (nearHarbor) {
            this.harborReflector.setStrength(THREE.MathUtils.lerp(0.32, 0.2, this.atmosphere.nightFactor));
            this.harborReflector.setTime(this.elapsedSec);
          }
        }
      } else {
        if (this.wetRoadReflector) this.wetRoadReflector.reflector.visible = false;
        if (this.harborReflector) this.harborReflector.reflector.visible = false;
      }

      if (!this.inMenu && this.passengers) {
        this.busVisual.root.updateMatrixWorld();
        const doorWorld = this.busVisual.doorEntryLocal
          .clone()
          .applyMatrix4(this.busVisual.root.matrixWorld);
        this.passengers.update(
          dt,
          this.elapsedSec,
          doorWorld,
          this.busState.passengersOnboard,
          this.busVisual.seatAnchors,
          this.busVisual.chassisGroup
        );
      } else if (this.hud.isAtlasOpen()) {
        if (this.worldBuildPhase < 3 && !this.worldModulesPromise) {
          void this.ensureWorldBuiltAsync().then(() => {
            if (!this.disposed) this.startAllWorldStreaming();
          });
        } else if (this.worldBuildPhase < 3 && this.worldModules) {
          this.ensureWorldBuiltSync();
          this.startAllWorldStreaming();
        }
        this.hud.drawMenuAtlas(
          this.busState,
          this.routeManager.state,
          this.traffic?.getObstacles() ?? []
        );
      }

      this.sound.update(
        this.busState,
        this.busVisual.spec.isElectric,
        this.settings.weather === 'rain',
        this.elapsedSec,
        !this.inMenu
      );

      // Update Camera
      this.updateCamera(dt);

      // Update HUD only when driving in-world
      if (!this.inMenu && this.traffic) {
        this.hud.updateHud(
          this.busState,
          BUS_MODELS[this.progress.selectedBus].capacity,
          this.routeManager.state,
          this.progress,
          CAMERA_MODES[this.camModeIdx],
          this.atmosphere.clockHours,
          this.traffic.getObstacles()
        );
      }
    }

    this.atmosphere.composer.render();
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.animId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    this.busVisual.dispose();
    this.showroom.reflector.dispose();
    this.wetRoadReflector?.dispose();
    this.harborReflector?.dispose();
    this.renderer.dispose();
  }
}
