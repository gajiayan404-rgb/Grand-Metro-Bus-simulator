import type {
  ActiveRouteState,
  BoxCollider,
  BusId,
  BusState,
  CameraMode,
  CareerProgress,
  GameSettings,
  GraphicsQuality,
  RouteDef,
  TimeOfDay,
  WeatherMode,
} from '../types/game';
import { BUS_LIVERIES, BUS_MODELS, DISTRICTS } from '../game/specs';
import { xpForLevel } from '../game/saveSystem';
import { getDistrictAt, HIGHLAND_ROAD_NODES } from '../world/elevation';
import {
  BUS_STOPS,
  DEPOT_REPAIR_ZONE,
  getBusStopById,
  ROAD_SEGMENTS,
  ROUTES,
} from '../world/roadNetwork';
import { GAS_STATIONS } from '../world/gasStationSystem';
import {
  getMultiCityFootprints,
  getMultiCityNavData,
  getMultiCityRoadCells,
  queryNearbyRoadCells,
} from '../world/multiCityNav';
import type { TrafficObstacle } from '../game/busPhysics';

export interface UIActions {
  onStartDrive: (route: RouteDef | null) => void;
  onSelectBus: (busId: BusId) => void;
  onSelectLivery: (liveryId: string) => void;
  onUpdateSettings: (partial: Partial<GameSettings>) => void;
  onToggleControl: (action: string) => void;
  onVirtualPedal: (kind: 'throttle' | 'brake' | 'left' | 'right', active: boolean) => void;
  onResetBus: () => void;
  onRestartRoute: () => void;
  onExitToMenu: () => void;
  onSetPaused: (paused: boolean) => void;
}

export class HudManager {
  private root: HTMLElement;
  private actions: UIActions;
  private menuTab: 'routes' | 'garage' | 'settings' = 'routes';
  private routeRegionFilter: 'all' | 'metro' | 'tokyo' | 'rio' | 'barcelona' | 'alps' = 'all';
  private garageFleetFilter: 'all' | 'volgren' | 'classic' = 'all';
  private menuDrawerOpen = false;
  private selectedRouteId: string | null = ROUTES[0].id;
  private showTouchPad = false;
  private atlasOpen = false;
  private paused = false;
  private inMenu = true;

  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private minimapRoadCanvas!: HTMLCanvasElement;
  private minimapRoadCtx!: CanvasRenderingContext2D;
  private atlasCanvas!: HTMLCanvasElement;
  private atlasCtx!: CanvasRenderingContext2D;
  private speedoCanvas!: HTMLCanvasElement;
  private speedoCtx!: CanvasRenderingContext2D;
  private atlasZoom = 0.078;
  private atlasPanX = -200;
  private atlasPanZ = -50;

  private toastIdCounter = 1;
  private toastContainer!: HTMLElement;
  private cityBuildings: BoxCollider[] = [];
  private staticAtlasCanvas: HTMLCanvasElement | null = null;
  private lastBusPos = { x: -10.6, z: 74 };
  private lastAtlasBus: BusState | null = null;
  private lastAtlasRouteState: ActiveRouteState | null = null;
  private lastAtlasTraffic: TrafficObstacle[] = [];
  private hudFrameTick = 0;
  private lastSubHtml = '';
  private lastStatusHtml = '';

  constructor(root: HTMLElement, actions: UIActions) {
    this.root = root;
    this.actions = actions;
    this.buildDOM();
  }

  private buildDOM(): void {
    this.root.innerHTML = `
      <div id="menu-screen" class="hangar-menu">
        <header class="hangar-topbar interactive">
          <div class="hangar-top-left">
            <button id="btn-hangar-mute" class="hangar-red-btn" title="Toggle Terminal &amp; Engine Audio">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor"></polygon>
                <path id="hangar-sound-wave" d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"></path>
              </svg>
              <span class="audio-led-pip"></span>
            </button>

            <div class="hangar-company-box">
              <div class="hangar-avatar" title="Grand Bus Transit">
                <svg class="hangar-logo-svg" viewBox="0 0 162 106" width="52" height="34" fill="none" aria-hidden="true">
                  <defs>
                    <linearGradient id="logoWindshield" x1="88%" y1="12%" x2="14%" y2="88%">
                      <stop offset="0%" stop-color="#e77935"/>
                      <stop offset="55%" stop-color="#f1a66a"/>
                      <stop offset="100%" stop-color="#fbe0be"/>
                    </linearGradient>
                    <linearGradient id="logoSideGlass" x1="0%" y1="50%" x2="100%" y2="50%">
                      <stop offset="0%" stop-color="#5c341d"/>
                      <stop offset="48%" stop-color="#9e5e24"/>
                      <stop offset="100%" stop-color="#e79e2d"/>
                    </linearGradient>
                    <linearGradient id="logoGoldTrim" x1="0%" y1="0%" x2="100%" y2="80%">
                      <stop offset="0%" stop-color="#f4bc46"/>
                      <stop offset="58%" stop-color="#d88922"/>
                      <stop offset="100%" stop-color="#7c471b"/>
                    </linearGradient>
                  </defs>
                  <!-- Crown speed accent arc -->
                  <path d="M44 9 Q69 3 93 13 L114 23" stroke="url(#logoGoldTrim)" stroke-width="1.6" stroke-linecap="round"/>
                  <!-- Outer coach contour line (top, left edge, bottom bumper wrap) -->
                  <path d="M78 99 Q46 97 20 99 Q15 98.5 14 90 Q12 61 23 23 Q24.5 18 32 16 Q63 8 76 11 Q98 18 140 39" stroke="url(#logoGoldTrim)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
                  <!-- Left wing mirror -->
                  <path d="M21.5 27.5 H11 Q9.5 27.5 9.5 29.5 V34" stroke="#e4a032" stroke-width="2.4" stroke-linecap="round"/>
                  <path d="M6.8 31.5 Q6.8 29 9.5 29 H12.4 V42.5 Q12.4 45.8 9.4 45.8 Q6.4 45.8 6.4 41.2 Z" fill="#e4a032"/>
                  <!-- Curved panoramic windshield -->
                  <path d="M31 24 Q55 17 77 16 Q80 16 80 20 V56 Q80 63 72 67 Q52 72 24 70 Q18 69 18 61 Q20 40 27 25 Q28 24 31 24 Z" fill="url(#logoWindshield)"/>
                  <!-- Windshield highlight slashes -->
                  <polygon points="30,28 57,23.5 55,25.8 28.5,31.5" fill="#ffffff" opacity="0.96"/>
                  <polygon points="27,34.5 52,29.5 50,31.8 26,37.8" fill="#ffffff" opacity="0.88"/>
                  <polygon points="24.5,41 43,36.5 41,38.6 24,43.8" fill="#ffffff" opacity="0.72"/>
                  <!-- Right side mirror cutout in windshield -->
                  <path d="M80 25 H65.5 Q62 25 62 29 L62.5 39 Q63 43.2 66.2 43.2 Q69.5 43.2 69.5 39 V29.5 H80 Z" fill="#fffaf0"/>
                  <!-- 4 perspective bronze-gold side windows -->
                  <path d="M82 22 Q83 18 88 20 L102 27 Q104 29 104 33 V54 Q104 58 99 61 L87 68 Q81 71 81 65 V25 Z" fill="url(#logoSideGlass)"/>
                  <path d="M106 31 Q107 28 111 30 L123 36 Q125 38 125 41 V54 Q125 58 120 57 L110 56 Q106 56 106 52 Z" fill="url(#logoSideGlass)"/>
                  <path d="M127 41 Q128 38 131 40 L141 45 Q143 47 143 50 V59 Q143 63 139 62 L130 60 Q127 59 127 55 Z" fill="url(#logoSideGlass)"/>
                  <path d="M145 50 Q146 48 149 50 L155 54 Q157 56 157 59 V64 Q157 68 153 67 L147 64 Q145 63 145 60 Z" fill="url(#logoSideGlass)"/>
                  <!-- Twin headlights -->
                  <path d="M17.5 76.5 L24 78.2 Q25.8 80.5 23.8 82.8 L17.5 81.8 Q15.5 79.8 17.5 76.5 Z" fill="url(#logoSideGlass)"/>
                  <path d="M58 79.5 Q67 78.5 75.5 76.2 Q74.5 81.5 69.5 83.8 L59.5 84.5 Q57.2 82.5 58 79.5 Z" fill="url(#logoSideGlass)"/>
                  <!-- Triple front grille slats -->
                  <polygon points="26,80 55,80 53,81.8 27.5,81.8" fill="url(#logoGoldTrim)"/>
                  <polygon points="27.5,82.6 53,82.6 51,84.4 29,84.4" fill="url(#logoGoldTrim)"/>
                  <polygon points="29,85.2 51,85.2 48.2,87.4 31.8,87.4" fill="url(#logoGoldTrim)"/>
                  <!-- Bottom bumper bar -->
                  <rect x="19" y="89.5" width="46.5" height="5.2" rx="2.6" fill="url(#logoSideGlass)"/>
                  <!-- Three dynamic speed swoosh streaks -->
                  <polygon points="111,62.5 151,74 111,64.8" fill="url(#logoGoldTrim)"/>
                  <polygon points="102,65.8 146,78.2 102,68.2" fill="url(#logoGoldTrim)"/>
                  <polygon points="94,69.2 135,80.8 94,71.4" fill="url(#logoGoldTrim)"/>
                </svg>
              </div>
              <div class="hangar-company-text">
                <div class="hangar-company-row">
                  <span class="hangar-company-name">GRAND <em class="brand-gold">BUS</em> TRANSIT</span>
                </div>
                <div class="hangar-xp-row">
                  <span id="hangar-career-sub" class="hangar-career-sub">LVL 1 (0/250 XP) · 0.0 KM</span>
                </div>
                <span class="hangar-xp-track"><span id="hangar-xp-fill" class="hangar-xp-fill" style="width:8%"></span></span>
              </div>
            </div>

            <div class="hangar-stand-badge" title="Terminal Hub Location">
              <span class="stand-pin-icon">
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none">
                  <path d="M12 2C7.86 2 4.5 5.36 4.5 9.5C4.5 15.13 12 22 12 22C12 22 19.5 15.13 19.5 9.5C19.5 5.36 16.14 2 12 2Z" fill="#0ea5e9" stroke="#7dd3fc" stroke-width="1.3"/>
                  <circle cx="12" cy="9.5" r="2.8" fill="#04112b"/>
                </svg>
              </span>
              <span class="stand-copy">
                <span class="stand-kicker">CENTRAL</span>
                <span class="stand-main">BUS STAND</span>
              </span>
            </div>
          </div>

          <button id="btn-hangar-marquee" class="hangar-top-center" title="Open Platform Dispatch Board">
            <div class="dispatch-skyline-bg" aria-hidden="true">
              <svg viewBox="0 0 420 68" preserveAspectRatio="none" width="100%" height="100%">
                <path d="M110,68 L110,44 L126,44 L126,28 L138,28 L138,40 L152,40 L152,18 L168,18 L168,36 L180,36 L180,22 L196,22 L196,42 L208,42 L208,14 L224,14 L224,38 L242,38 L242,24 L256,24 L256,48 L420,48 L420,68 Z" fill="url(#skyGrad)" opacity="0.55"/>
                <defs>
                  <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.48"/>
                    <stop offset="100%" stop-color="#071a42" stop-opacity="0.1"/>
                  </linearGradient>
                </defs>
              </svg>
            </div>
            <div class="dispatch-content">
              <div class="terminal-marquee-meta">
                <span class="terminal-marquee-dot"></span>
                <span class="terminal-marquee-label">DISPATCH CONTROL - <span id="hangar-top-headcode">LINE 101</span></span>
                <span id="hangar-top-env" class="sr-only-env">DAY · CLEAR</span>
              </div>
              <div class="terminal-marquee-led">
                <span id="hangar-top-bay-code" class="terminal-bay-pill">ROUTE 101</span>
                <span id="hangar-top-bay-text" class="terminal-bay-scroll">METRO CORE LOOP | BAY 01</span>
              </div>
            </div>
            <img src="/assets/topbar_coach.png" class="topbar-hero-coach" alt="" />
          </button>

          <div class="hangar-top-right">
            <div class="hangar-time-box" title="Live Terminal Clock">
              <span class="time-kicker-row">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="#f8fafc" stroke-width="2.2" stroke-linecap="round">
                  <circle cx="12" cy="12" r="9.5"/>
                  <polyline points="12 7 12 12 15.5 14"/>
                </svg>
                <span class="time-kicker">TIME</span>
              </span>
              <span id="hangar-top-clock" class="terminal-clock-readout">12:25</span>
            </div>

            <button id="btn-hangar-routes-top" class="hangar-bonus-btn" title="Open Bus Stand Platform Board">
              <span class="hangar-dispatch-icon">
                <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="#ffffff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M3 10L12 4L21 10V20H18V12H6V20H3V10Z"/>
                  <rect x="8.5" y="13.5" width="7" height="5.5" rx="1"/>
                </svg>
              </span>
              <span class="hangar-dispatch-copy">
                <span class="hangar-dispatch-kicker">PLATFORM</span>
                <span class="hangar-dispatch-val">8 BAYS</span>
              </span>
            </button>

            <button id="hangar-cash-box" class="hangar-cash-box" title="Open Bus Fleet &amp; Livery Store">
              <span class="hangar-cash-emblem">
                <svg viewBox="0 0 24 24" width="23" height="23" fill="none">
                  <path d="M8.5 5.5H15.5L14.2 8.2H9.8L8.5 5.5Z" fill="#22c55e"/>
                  <path d="M6 14.2C6 10.7 8.4 8.2 12 8.2C15.6 8.2 18 10.7 18 14.2C18 18.2 15.6 20.5 12 20.5C8.4 20.5 6 18.2 6 14.2Z" fill="#22c55e"/>
                  <path d="M12 10.8V18M13.8 12.4C13.8 11.7 13 11.3 12 11.3C11 11.3 10.2 11.8 10.2 12.5C10.2 13.8 13.8 13.6 13.8 15C13.8 15.8 13 16.3 12 16.3C10.9 16.3 10.1 15.8 10.1 15.1" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round"/>
                </svg>
              </span>
              <span class="hangar-cash-meta">
                <span class="hangar-cash-kicker">TREASURY</span>
                <span id="hangar-cash-val" class="hangar-cash-val">$1,000</span>
              </span>
            </button>

            <button id="btn-hangar-fleet-cap" class="hangar-fleet-cap" title="Open Bus Fleet &amp; Livery Store">
              <svg viewBox="0 0 24 24" width="22" height="22" fill="none">
                <rect x="4" y="4" width="16" height="14.5" rx="3.2" fill="#0f172a"/>
                <rect x="6" y="6.2" width="12" height="6.2" rx="1.2" fill="#f59e0b"/>
                <circle cx="7.4" cy="15.4" r="1.4" fill="#fde047"/>
                <circle cx="16.6" cy="15.4" r="1.4" fill="#fde047"/>
                <rect x="10" y="14.7" width="4" height="1.5" rx="0.6" fill="#f59e0b"/>
                <rect x="5.5" y="18.5" width="3" height="2.4" rx="0.9" fill="#0f172a"/>
                <rect x="15.5" y="18.5" width="3" height="2.4" rx="0.9" fill="#0f172a"/>
              </svg>
              <span class="hangar-fleet-cap-label">FLEET</span>
            </button>
          </div>
        </header>

        <div class="hangar-mid">
          <div class="hangar-left-cards interactive">
            <button id="card-hangar-route" class="hangar-route-card" title="Click to choose route at Central Bus Stand">
              <div class="bus-ticket-header">
                <span id="hangar-ticket-bay" class="bus-ticket-bay">BAY 01</span>
                <span class="bus-ticket-kicker">BUS BOARDING PASS</span>
                <span class="bus-ticket-bays">BAYS ›</span>
              </div>
              <div class="bus-ticket-body">
                <div class="bus-ticket-led">
                  <span id="hangar-route-code" class="bus-led-code">101</span>
                  <span id="hangar-route-title" class="bus-led-dest">METRO CORE LOOP</span>
                </div>
                <div class="bus-ticket-track">
                  <div class="bus-track-asphalt">
                    <span class="bus-track-stripes"></span>
                    <span class="bus-track-node start"></span>
                    <svg class="bus-track-coach" viewBox="0 0 36 16" width="26" height="12" aria-hidden="true">
                      <rect x="1" y="2" width="32" height="10" rx="2.5" fill="#d93829" stroke="#1e1710" stroke-width="1.2"/>
                      <rect x="5" y="4" width="22" height="4" rx="0.8" fill="#f9f3e3"/>
                      <rect x="28" y="4" width="4" height="5" rx="0.8" fill="#93c5fd"/>
                      <circle cx="9" cy="13" r="2.2" fill="#1e1710"/>
                      <circle cx="25" cy="13" r="2.2" fill="#1e1710"/>
                    </svg>
                    <span class="bus-track-node end"></span>
                  </div>
                  <div id="hangar-ticket-od" class="bus-ticket-od">Central Terminal → Mall</div>
                </div>
                <div class="bus-ticket-perf"></div>
                <div class="bus-ticket-metrics">
                  <div>
                    <span>STOPS</span>
                    <strong id="hangar-ticket-stops">6</strong>
                  </div>
                  <div>
                    <span>DISTANCE</span>
                    <strong id="hangar-ticket-dist">4.1 KM</strong>
                  </div>
                  <div>
                    <span>FARE</span>
                    <strong id="hangar-ticket-fare">$650</strong>
                  </div>
                </div>
                <span id="hangar-route-sub" class="sr-only-env">6 STOPS · REWARD $650</span>
                <div class="bus-ticket-barcode" aria-hidden="true"></div>
              </div>
            </button>

            <div id="card-hangar-promo" class="hangar-promo-card">
              <div class="promo-plate-bar">
                <div class="promo-plate-left">
                  <span class="promo-rivet"></span>
                  <span id="hangar-promo-tag" class="hangar-promo-tag">6x2 COACH</span>
                </div>
                <div class="promo-plate-right">
                  <span class="hangar-promo-bay">OLD BUS DEPOT</span>
                  <span class="promo-rivet"></span>
                </div>
              </div>
              <div class="hangar-promo-body">
                <div class="hangar-promo-head">
                  <span id="hangar-promo-title" class="hangar-promo-name">SCANIA TOURING</span>
                  <span id="hangar-promo-stats" class="hangar-promo-stats">105 KM/H · 63 SEATS</span>
                </div>
                <div class="hangar-promo-perf"></div>
                <div class="hangar-promo-foot">
                  <div class="promo-bus-bay-track">
                    <svg class="hangar-coach-mini" viewBox="0 0 96 42" width="96" height="42" aria-hidden="true">
                      <!-- Depot asphalt & ground shadow -->
                      <rect x="0" y="34" width="96" height="8" rx="2" fill="#2d2620"/>
                      <line x1="4" y1="38" x2="92" y2="38" stroke="#d4be8d" stroke-width="1.2" stroke-dasharray="5 4"/>
                      <ellipse cx="48" cy="35" rx="40" ry="2.3" fill="#17120e" opacity="0.55"/>
                      <!-- Classic rounded vintage coach roof + luggage/vent cowls -->
                      <rect x="19" y="3.5" width="14" height="2.8" rx="1.2" fill="#7c5636" stroke="#221a12" stroke-width="1"/>
                      <rect x="44" y="3.5" width="12" height="2.8" rx="1.2" fill="#7c5636" stroke="#221a12" stroke-width="1"/>
                      <path d="M9 12 Q9 5.5 18 5.5 H75 Q85 5.5 87 12.5 L88 18 H8 Z" fill="#fbf4df" stroke="#221a12" stroke-width="1.5"/>
                      <!-- Iconic old bus destination brow box -->
                      <rect x="75" y="7" width="10" height="4.2" rx="1" fill="#1e1711" stroke="#221a12" stroke-width="0.9"/>
                      <rect x="76.3" y="8" width="7.4" height="2.2" rx="0.5" fill="#fbbf24"/>
                      <!-- Crimson lower heritage body -->
                      <path d="M8 17.5 H88 L89.5 29.5 Q89.5 31.5 87 31.5 H10 Q8 31.5 8 29.5 Z" fill="#ba3124" stroke="#221a12" stroke-width="1.5"/>
                      <!-- Cream beltline & brass rub rail -->
                      <rect x="8.5" y="17.2" width="79.5" height="2.6" fill="#f7ebd0"/>
                      <line x1="9" y1="20" x2="88" y2="20" stroke="#eab943" stroke-width="1.2"/>
                      <!-- Vintage divided panoramic windows -->
                      <rect x="12" y="9.2" width="11" height="7" rx="1.8" fill="#1c2c38" stroke="#221a12" stroke-width="1"/>
                      <rect x="25" y="9.2" width="11" height="7" rx="1.8" fill="#1c2c38" stroke="#221a12" stroke-width="1"/>
                      <rect x="38" y="9.2" width="11" height="7" rx="1.8" fill="#1c2c38" stroke="#221a12" stroke-width="1"/>
                      <rect x="51" y="9.2" width="11" height="7" rx="1.8" fill="#1c2c38" stroke="#221a12" stroke-width="1"/>
                      <rect x="64" y="9.2" width="10" height="7" rx="1.8" fill="#1c2c38" stroke="#221a12" stroke-width="1"/>
                      <path d="M76 9.5 H84.5 L86.5 16.2 H76 Z" fill="#233949" stroke="#221a12" stroke-width="1"/>
                      <!-- Subtle glass sheen -->
                      <line x1="14" y1="10.8" x2="18" y2="14.5" stroke="#93c5fd" stroke-width="1" opacity="0.55"/>
                      <line x1="40" y1="10.8" x2="44" y2="14.5" stroke="#93c5fd" stroke-width="1" opacity="0.55"/>
                      <line x1="78" y1="11" x2="82" y2="14.5" stroke="#bae6fd" stroke-width="1.1" opacity="0.65"/>
                      <!-- Folding bus door seam & classic side grille -->
                      <line x1="70" y1="19.5" x2="70" y2="30.5" stroke="#221a12" stroke-width="1"/>
                      <rect x="85.8" y="23.5" width="3.8" height="3.2" rx="1.2" fill="#fde047" stroke="#221a12" stroke-width="0.9"/>
                      <rect x="7" y="24" width="2.8" height="3" rx="0.8" fill="#ef4444" stroke="#221a12" stroke-width="0.8"/>
                      <!-- Stepped chrome bumpers -->
                      <rect x="6.5" y="29.4" width="6.5" height="2.6" rx="1.1" fill="#e5e7eb" stroke="#221a12" stroke-width="1"/>
                      <rect x="84.5" y="29.4" width="6.5" height="2.6" rx="1.1" fill="#e5e7eb" stroke="#221a12" stroke-width="1"/>
                      <!-- Fender wells + vintage whitewall wheels -->
                      <path d="M17.5 31.5 A6.2 6.2 0 0 1 29.9 31.5 Z" fill="#18130f"/>
                      <path d="M64.5 31.5 A6.2 6.2 0 0 1 76.9 31.5 Z" fill="#18130f"/>
                      <circle cx="23.7" cy="31.8" r="5.2" fill="#161412" stroke="#f5ebd2" stroke-width="1.5"/>
                      <circle cx="23.7" cy="31.8" r="2.2" fill="#d1d5db" stroke="#221a12" stroke-width="0.9"/>
                      <circle cx="70.7" cy="31.8" r="5.2" fill="#161412" stroke="#f5ebd2" stroke-width="1.5"/>
                      <circle cx="70.7" cy="31.8" r="2.2" fill="#d1d5db" stroke="#221a12" stroke-width="0.9"/>
                    </svg>
                  </div>
                  <button id="btn-promo-select" class="hangar-promo-cta">SWITCH COACH</button>
                </div>
              </div>
            </div>
          </div>

          <div class="hangar-stage-badge interactive">
            <div class="hangar-stage-gantry">
              <span class="stage-stand-tag">BAY P1</span>
              <div id="showroom-caption" class="hangar-stage-caption"></div>
            </div>
            <div class="hangar-orbit-hint">Drag 360° to inspect coach · Scroll to zoom</div>
          </div>

          <div class="hangar-right-stack interactive">
            <button class="hangar-side-tile tile-fleet hangar-drawer-trigger" data-drawer="garage" title="Open Bus Fleet &amp; Livery Bay">
              <div class="side-tile-cap">
                <span class="side-tile-bay">BAY 01</span>
                <span class="hangar-tile-pip amber">PRO</span>
              </div>
              <div class="side-tile-art">
                <svg viewBox="0 0 64 40" width="60" height="37" fill="none" aria-hidden="true">
                  <!-- Asphalt pad & ground shadow -->
                  <rect x="4" y="33" width="56" height="5" rx="2" fill="#2d2620"/>
                  <ellipse cx="32" cy="34.5" rx="19" ry="1.8" fill="#17120e" opacity="0.55"/>
                  <!-- Side mirrors -->
                  <path d="M16 14 H12.5 V20.5" stroke="#221a12" stroke-width="1.5" stroke-linecap="round"/>
                  <rect x="10.8" y="15.5" width="2.5" height="5" rx="1" fill="#eab943" stroke="#221a12" stroke-width="0.9"/>
                  <path d="M48 14 H51.5 V20.5" stroke="#221a12" stroke-width="1.5" stroke-linecap="round"/>
                  <rect x="50.7" y="15.5" width="2.5" height="5" rx="1" fill="#eab943" stroke="#221a12" stroke-width="0.9"/>
                  <!-- Tires -->
                  <rect x="17" y="30" width="6.5" height="5.2" rx="1.6" fill="#17130f" stroke="#221a12" stroke-width="1"/>
                  <rect x="40.5" y="30" width="6.5" height="5.2" rx="1.6" fill="#17130f" stroke="#221a12" stroke-width="1"/>
                  <!-- Classic rounded vintage coach body -->
                  <path d="M16 10 Q16 4.5 23 4.5 H41 Q48 4.5 48 10 V30.5 Q48 32 46 32 H18 Q16 32 16 30.5 Z" fill="#ba3124" stroke="#221a12" stroke-width="1.5"/>
                  <!-- Cream roof crown -->
                  <path d="M16 10 Q16 4.5 23 4.5 H41 Q48 4.5 48 10 V19 H16 Z" fill="#fbf4df" stroke="#221a12" stroke-width="1.4"/>
                  <!-- Amber destination LED brow -->
                  <rect x="23.5" y="6.2" width="17" height="3.2" rx="1" fill="#1c1510"/>
                  <rect x="25" y="7" width="14" height="1.6" rx="0.5" fill="#fbbf24"/>
                  <!-- Panoramic divided front windshield -->
                  <rect x="18.5" y="10.6" width="27" height="8" rx="1.8" fill="#1e3140" stroke="#221a12" stroke-width="1"/>
                  <line x1="32" y1="10.6" x2="32" y2="18.6" stroke="#fbf4df" stroke-width="1.1"/>
                  <line x1="21" y1="12.4" x2="25" y2="16.4" stroke="#93c5fd" stroke-width="1" opacity="0.65"/>
                  <line x1="35" y1="12.4" x2="39" y2="16.4" stroke="#93c5fd" stroke-width="1" opacity="0.65"/>
                  <!-- Brass belt trim -->
                  <line x1="16.8" y1="20.4" x2="47.2" y2="20.4" stroke="#eab943" stroke-width="1.3"/>
                  <!-- Twin glowing headlights + chrome radiator grille -->
                  <circle cx="20.8" cy="25.5" r="2.2" fill="#fde047" stroke="#221a12" stroke-width="1"/>
                  <circle cx="43.2" cy="25.5" r="2.2" fill="#fde047" stroke="#221a12" stroke-width="1"/>
                  <rect x="25.8" y="23.4" width="12.4" height="4.4" rx="1.2" fill="#e5e7eb" stroke="#221a12" stroke-width="1"/>
                  <line x1="27.5" y1="24.9" x2="36.5" y2="24.9" stroke="#475569" stroke-width="0.9"/>
                  <line x1="27.5" y1="26.4" x2="36.5" y2="26.4" stroke="#475569" stroke-width="0.9"/>
                  <!-- Chrome front bumper -->
                  <rect x="15" y="29" width="34" height="2.6" rx="1.2" fill="#e2e8f0" stroke="#221a12" stroke-width="1"/>
                </svg>
              </div>
              <span class="side-tile-label">FLEET</span>
            </button>

            <button class="hangar-side-tile tile-world hangar-drawer-trigger" data-drawer="settings" title="Open Weather, Lighting &amp; Graphics">
              <div class="side-tile-cap">
                <span class="side-tile-bay">CLIMATE</span>
                <span class="hangar-tile-pip cyan">HD</span>
              </div>
              <div class="side-tile-art">
                <svg viewBox="0 0 64 40" width="60" height="37" fill="none" aria-hidden="true">
                  <!-- Framed vintage scenic horizon window -->
                  <rect x="6" y="4" width="52" height="31" rx="4" fill="#d9eef2" stroke="#221a12" stroke-width="1.4"/>
                  <!-- Golden sun with rays -->
                  <circle cx="22" cy="14" r="5.5" fill="#fbbf24" stroke="#221a12" stroke-width="1"/>
                  <line x1="22" y1="6.2" x2="22" y2="7.5" stroke="#b45309" stroke-width="1.2" stroke-linecap="round"/>
                  <line x1="14.5" y1="14" x2="15.8" y2="14" stroke="#b45309" stroke-width="1.2" stroke-linecap="round"/>
                  <line x1="16.8" y1="8.8" x2="17.8" y2="9.8" stroke="#b45309" stroke-width="1.2" stroke-linecap="round"/>
                  <!-- Fluffy vintage cloud -->
                  <path d="M35 19 H50 Q53 19 53 16.5 Q53 14 50.2 14 Q49.5 10.8 45.8 10.8 Q42.5 10.8 41.5 13.5 Q38.5 13.5 38 15.8 Q35 16.2 35 19 Z" fill="#fffdf6" stroke="#221a12" stroke-width="1"/>
                  <!-- Rolling green hills -->
                  <path d="M6.8 27 Q19 19 32 25 Q45 19.5 57.2 26 V34.2 H6.8 Z" fill="#2d6a4f" stroke="#221a12" stroke-width="1"/>
                  <!-- Perspective highway ribbon -->
                  <path d="M25 34.2 L30.5 24 H33.8 L41 34.2 Z" fill="#2b2520"/>
                  <line x1="32.2" y1="25.5" x2="32.6" y2="33.5" stroke="#eab943" stroke-width="1.2" stroke-dasharray="2.2 1.8"/>
                </svg>
              </div>
              <span class="side-tile-label">WORLD</span>
            </button>

            <button class="hangar-side-tile tile-stand hangar-drawer-trigger" data-drawer="routes" title="Open Central Bus Stand Platforms">
              <div class="side-tile-cap">
                <span class="side-tile-bay">PLATFORMS</span>
                <span class="hangar-tile-pip emerald">8</span>
              </div>
              <div class="side-tile-art">
                <svg viewBox="0 0 64 40" width="60" height="37" fill="none" aria-hidden="true">
                  <!-- Terminal platform & asphalt lane -->
                  <rect x="4" y="32" width="56" height="6" rx="2" fill="#2d2620"/>
                  <line x1="8" y1="35" x2="56" y2="35" stroke="#d4be8d" stroke-width="1" stroke-dasharray="4 3"/>
                  <!-- Terminal shelter back & clock -->
                  <rect x="11" y="13" width="42" height="19" fill="#d9cbb0" stroke="#221a12" stroke-width="1.2"/>
                  <!-- Scalloped vintage terracotta & cream shelter awning -->
                  <path d="M6 14 L12 6 H52 L58 14 Z" fill="#8b3f23" stroke="#221a12" stroke-width="1.4"/>
                  <path d="M8 14 Q11.5 16.5 15 14 Q18.5 16.5 22 14 Q25.5 16.5 29 14 Q32.5 16.5 36 14 Q39.5 16.5 43 14 Q46.5 16.5 50 14 Q53.5 16.5 56 14" fill="#f6eed6" stroke="#221a12" stroke-width="1.1"/>
                  <!-- Stand pillars & destination bays -->
                  <rect x="13" y="15" width="3" height="17" fill="#5e4b38" stroke="#221a12" stroke-width="0.9"/>
                  <rect x="48" y="15" width="3" height="17" fill="#5e4b38" stroke="#221a12" stroke-width="0.9"/>
                  <!-- Mini bay signboard -->
                  <rect x="20" y="16" width="24" height="5" rx="1" fill="#1d1610"/>
                  <rect x="22" y="17.6" width="20" height="1.8" rx="0.5" fill="#fbbf24"/>
                  <!-- Parked bus in bay -->
                  <rect x="22" y="23" width="20" height="9.5" rx="2" fill="#255d5b" stroke="#221a12" stroke-width="1.1"/>
                  <rect x="24" y="24.5" width="16" height="3.8" rx="0.8" fill="#172834"/>
                  <circle cx="25.5" cy="30.2" r="1.2" fill="#fde047"/>
                  <circle cx="38.5" cy="30.2" r="1.2" fill="#fde047"/>
                </svg>
              </div>
              <span class="side-tile-label">STAND</span>
            </button>
          </div>
        </div>

        <div id="hangar-drawer" class="hangar-drawer interactive hidden">
          <div class="hangar-drawer-head">
            <span id="hangar-drawer-title" class="hangar-drawer-title">ROUTES &amp; MISSIONS</span>
            <button id="btn-close-drawer" class="hangar-drawer-close">CLOSE ×</button>
          </div>
          <div id="menu-tab-content" class="hangar-drawer-body"></div>
        </div>

        <div class="hangar-bottom-dock interactive">
          <button class="hangar-dock-btn hangar-drawer-trigger" data-drawer="garage">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 9l2-5h14l2 5M4 9v10h16V9M9 19v-5h6v5"/>
            </svg>
            <span class="dock-btn-copy">
              <span class="dock-btn-kicker">COACH BAY</span>
              <span class="dock-btn-title">GARAGE</span>
            </span>
          </button>
          <button class="hangar-dock-btn hangar-drawer-trigger" data-drawer="settings">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="3"/>
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
            <span class="dock-btn-copy">
              <span class="dock-btn-kicker">WEATHER &amp; FX</span>
              <span class="dock-btn-title">SETTINGS</span>
            </span>
          </button>
          <button id="btn-dock-map" class="hangar-dock-btn">
            <span class="hangar-tile-pip cyan dock">5 CITIES</span>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 1 1 18 0z"/>
              <circle cx="12" cy="10" r="3"/>
            </svg>
            <span class="dock-btn-copy">
              <span class="dock-btn-kicker">OPEN WORLD</span>
              <span class="dock-btn-title">ATLAS MAP</span>
            </span>
          </button>
          <button class="hangar-dock-btn hangar-drawer-trigger" data-drawer="routes">
            <span class="hangar-tile-pip amber dock">8 BAYS</span>
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="4" width="8" height="16" rx="1"/>
              <rect x="13" y="9" width="8" height="11" rx="1"/>
              <path d="M6 8h2M6 12h2M16 13h2"/>
            </svg>
            <span class="dock-btn-copy">
              <span class="dock-btn-kicker">BUS STAND</span>
              <span class="dock-btn-title">ROUTES</span>
            </span>
          </button>
          <button id="btn-drive-now" class="hangar-start-btn">
            <span class="start-kicker">PLATFORM P1 · READY</span>
            <span class="start-main">DEPART <span aria-hidden="true">→</span></span>
          </button>
        </div>
      </div>

      <div id="hud-layer" class="hud-layer hidden">
        <div class="hud-top-left">
          <div class="minimap-box interactive" title="Click to open Full City Atlas [M]">
            <canvas id="minimap-canvas" width="492" height="316"></canvas>
            <span class="minimap-atlas-chip" title="Open Full City Atlas [M]">
              <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"></polygon>
                <line x1="8" y1="2" x2="8" y2="18"></line>
                <line x1="16" y1="6" x2="16" y2="22"></line>
              </svg>
              <span>M</span>
            </span>
            <div class="minimap-vital-strip">
              <div id="minimap-route-fill" class="minimap-strip-green" style="width:36%"></div>
              <div id="minimap-fuel-fill" class="minimap-strip-blue" style="width:64%"></div>
            </div>
          </div>
          <div class="glass-panel district-pill">
            <div class="district-meta">
              <div class="district-kicker"><span class="gps-live-dot"></span><span>GPS RADAR</span></div>
              <div id="hud-district-name" class="district-name">Downtown</div>
              <div id="hud-depot-hint" style="font-size:10px;color:#34d399;display:none;">DEPOT · REFUEL &amp; REPAIR</div>
            </div>
            <div id="hud-speed-limit" class="speed-limit-sign">60</div>
          </div>
        </div>

        <div class="hud-top-center">
          <div id="nav-banner" class="glass-panel nav-banner">
            <div class="nav-top">
              <span id="nav-stop-title" class="nav-stop-name">Central Metro Bus Depot</span>
              <span id="nav-stop-dist" class="nav-dist">0 m</span>
            </div>
            <div id="nav-stop-sub" class="nav-sub">Stop 1 of 6 · Align inside green bus bay</div>
            <div id="dock-progress-wrap" class="dock-progress-track hidden">
              <div id="dock-progress-fill" class="dock-progress-fill" style="width:0%"></div>
            </div>
            <div id="route-mini-track" class="route-mini-track">
              <div class="route-mini-line"><div id="route-mini-fill" class="route-mini-fill" style="width:0%"></div></div>
              <span id="route-mini-bus" class="route-mini-bus" style="left:0%">🚌</span>
            </div>
          </div>
        </div>

        <div class="hud-top-right">
          <div class="glass-panel telemetry-bar">
            <div class="tele-item">
              <span class="tele-lbl">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#34d399" stroke-width="2.2"><rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>
                <span>Cash</span>
              </span>
              <span id="hud-cash" class="tele-val" style="color:#34d399">$1000</span>
            </div>
            <div class="tele-item">
              <span class="tele-lbl">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#fbbf24" stroke-width="2.2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><circle cx="12" cy="17" r="0.6" fill="#fbbf24"/></svg>
                <span>Mistakes</span>
              </span>
              <span id="hud-mistakes" class="tele-val" style="color:#fbbf24">0/10</span>
            </div>
            <div class="tele-item">
              <span class="tele-lbl">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#7dd3fc" stroke-width="2.2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                <span>Pax</span>
              </span>
              <span id="hud-pax" class="tele-val">0/36</span>
            </div>
            <div class="tele-item">
              <span class="tele-lbl">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#cbd5e1" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>
                <span>Clock</span>
              </span>
              <span id="hud-clock" class="tele-val">09:48</span>
            </div>
          </div>

          <div class="glass-panel vital-bars">
            <div class="vital-cell">
              <div class="vital-head">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#38bdf8" stroke-width="2.2"><path d="M3 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18"/><path d="M3 22h12"/><path d="M15 9h2a2 2 0 0 1 2 2v6a2 2 0 0 0 2 2 2 2 0 0 0 2-2V8l-3-3"/><rect x="6" y="6" width="6" height="5"/></svg>
                <span>FUEL</span>
                <span id="hud-fuel-val" class="vital-pct">100%</span>
              </div>
              <div class="mini-bar-wrap"><div id="bar-fuel" class="mini-bar-fill" style="width:100%;background:#38bdf8;"></div></div>
            </div>
            <div class="vital-cell">
              <div class="vital-head">
                <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="#10b981" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                <span>HULL</span>
                <span id="hud-hull-val" class="vital-pct">100%</span>
              </div>
              <div class="mini-bar-wrap"><div id="bar-hull" class="mini-bar-fill" style="width:100%;background:#10b981;"></div></div>
            </div>
            <div class="vital-sat-badge">
              <span class="vital-sat-lbl">★ SAT</span>
              <span id="hud-sat" class="vital-sat-val">100%</span>
            </div>
          </div>

          <div class="quick-actions interactive">
            <button id="btn-hud-eng" class="hud-switch-btn eng-on" title="Toggle Engine [B]">
              <span class="hud-sw-key">B</span>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18.36 6.64a9 9 0 1 1-12.73 0"/><line x1="12" y1="2" x2="12" y2="12"/></svg>
              <span id="hud-eng-lbl" class="hud-sw-lbl">ENG ON</span>
            </button>
            <button id="btn-hud-cam" class="hud-switch-btn" title="Cycle Camera [C]">
              <span class="hud-sw-key">C</span>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>
              <span class="hud-sw-lbl">CAM</span>
            </button>
            <button id="btn-hud-map" class="hud-switch-btn" title="Open City Atlas [M]">
              <span class="hud-sw-key">M</span>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>
              <span class="hud-sw-lbl">ATLAS</span>
            </button>
            <button id="btn-hud-touch" class="hud-switch-btn" title="Toggle Touch Pedals">
              <span class="hud-sw-key">UI</span>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="3"/><line x1="6" y1="12" x2="10" y2="12"/><line x1="8" y1="10" x2="8" y2="14"/><circle cx="15.5" cy="13" r="1"/><circle cx="18" cy="11" r="1"/></svg>
              <span class="hud-sw-lbl">PAD</span>
            </button>
            <button id="btn-hud-pause" class="hud-switch-btn" title="Pause Simulator [Esc]">
              <span class="hud-sw-key">ESC</span>
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>
              <span class="hud-sw-lbl">PAUSE</span>
            </button>
          </div>
        </div>

        <div class="hud-bottom-left">
          <div id="touch-drive-pad" class="glass-panel touch-drive-pad interactive hidden" style="align-items:flex-end;">
            <button id="pad-left" class="touch-pedal">◀</button>
            <button id="pad-right" class="touch-pedal">▶</button>
            <button id="pad-brake" class="touch-pedal metal-brake">BRAKE</button>
            <button id="pad-gas" class="touch-pedal metal-gas">GAS</button>
          </div>
          <div class="glass-panel control-dock interactive">
            <button class="ctrl-btn" data-ctrl="engine"><span>Engine</span><span class="ctrl-key">[B]</span></button>
            <button class="ctrl-btn" data-ctrl="doors"><span>Doors</span><span class="ctrl-key">[O]</span></button>
            <button class="ctrl-btn warn" data-ctrl="left"><span>◀ Blink</span><span class="ctrl-key">[Q]</span></button>
            <button class="ctrl-btn warn" data-ctrl="right"><span>Blink ▶</span><span class="ctrl-key">[E]</span></button>
            <button class="ctrl-btn warn" data-ctrl="hazards"><span>Hazard</span><span class="ctrl-key">[H]</span></button>
            <button class="ctrl-btn" data-ctrl="lights"><span>Lights</span><span class="ctrl-key">[L]</span></button>
            <button class="ctrl-btn" data-ctrl="wipers"><span>Wipers</span><span class="ctrl-key">[V]</span></button>
            <button class="ctrl-btn" data-ctrl="cabin"><span>Cabin</span><span class="ctrl-key">[I]</span></button>
            <button class="ctrl-btn" data-ctrl="cruise"><span>Cruise</span><span class="ctrl-key">[K]</span></button>
            <button class="ctrl-btn" data-ctrl="horn"><span>Horn</span><span class="ctrl-key">[F]</span></button>
            <button class="ctrl-btn warn" data-ctrl="handbrake"><span>Park</span><span class="ctrl-key">[Space]</span></button>
            <button class="ctrl-btn" data-ctrl="reset"><span>Unstuck</span><span class="ctrl-key">[R]</span></button>
          </div>
        </div>

        <div class="hud-bottom-right">
          <div class="gear-shifter-gate interactive" title="Automatic Gear Selector">
            <button class="gear-slot-btn" data-gear="P">P</button>
            <button class="gear-slot-btn" data-gear="R">R</button>
            <button class="gear-slot-btn" data-gear="N">N</button>
            <button class="gear-slot-btn active" data-gear="D">D</button>
          </div>
          <div class="gauge-cluster">
            <div class="analog-gauge-bezel">
              <canvas id="speedo-canvas" width="440" height="440"></canvas>
            </div>
            <div class="gauge-footer">
              <div style="display:flex;align-items:center;gap:7px;">
                <span id="gauge-gear" class="gear-badge">D</span>
                <span id="gauge-cam-lbl" style="color:#cbd5e1;font-weight:800;font-size:10.5px;">CHASE FAR</span>
              </div>
              <div class="dash-lights">
                <span id="ind-left">◀</span>
                <span id="ind-lights">☀</span>
                <span id="ind-doors">DR</span>
                <span id="ind-park">P</span>
                <span id="ind-right">▶</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div id="toast-stack" class="toast-stack"></div>

      <!-- PAUSE MODAL -->
      <div id="pause-modal" class="modal-backdrop hidden">
        <div class="glass-panel modal-card">
          <div class="modal-header">
            <h2>Simulator Paused</h2>
            <button id="btn-resume" class="btn-pri">Resume</button>
          </div>
          <div id="pause-settings-body" class="settings-grid"></div>
          <div class="btn-row">
            <button id="btn-pause-reset" class="btn-sec">Reset Bus to Road [R]</button>
            <button id="btn-pause-restart" class="btn-sec">Restart Route</button>
            <button id="btn-pause-exit" class="btn-sec" style="color:#fca5a5;">Exit to Menu</button>
          </div>
        </div>
      </div>

      <!-- CITY ATLAS FULL MAP MODAL -->
      <div id="atlas-modal" class="modal-backdrop hidden">
        <div class="glass-panel atlas-card">
          <div class="modal-header">
            <div>
              <h2>Open World Atlas</h2>
              <span style="font-size:12px;color:#94a3b8;">Tokyo · Grand Metro · Rio · Barcelona · Alps — Drag to pan · Scroll to zoom</span>
            </div>
            <div class="atlas-nav-group">
              <button class="btn-sec atlas-focus-btn" data-focus="all">All Cities</button>
              <button class="btn-sec atlas-focus-btn" data-focus="tokyo">Tokyo Bay</button>
              <button class="btn-sec atlas-focus-btn" data-focus="alps">Alps</button>
              <button class="btn-sec atlas-focus-btn" data-focus="metro">Grand Metro</button>
              <button class="btn-sec atlas-focus-btn" data-focus="rio">Rio Coast</button>
              <button class="btn-sec atlas-focus-btn" data-focus="barcelona">Barcelona</button>
              <button class="btn-sec atlas-focus-btn" data-focus="bus">Locate Bus</button>
              <button id="btn-close-atlas" class="btn-pri">Close [M]</button>
            </div>
          </div>
          <canvas id="atlas-canvas" width="1100" height="680"></canvas>
        </div>
      </div>

      <!-- ROUTE COMPLETE SCORECARD MODAL -->
      <div id="summary-modal" class="modal-backdrop hidden">
        <div class="glass-panel modal-card">
          <div class="modal-header">
            <div>
              <span class="brand-badge">Route Complete</span>
              <h2 id="sum-route-title">Metro Core Loop</h2>
            </div>
            <div id="sum-grade" class="grade-stamp">S</div>
          </div>
          <div id="sum-stats" class="score-grid"></div>
          <div class="btn-row">
            <button id="btn-sum-menu" class="btn-sec">Main Menu</button>
            <button id="btn-sum-freeroam" class="btn-sec">Continue Free Roam</button>
            <button id="btn-sum-replay" class="btn-pri">Drive Again</button>
          </div>
        </div>
      </div>
    `;

    this.minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;
    this.minimapRoadCanvas = document.createElement('canvas');
    this.minimapRoadCanvas.width = this.minimapCanvas.width;
    this.minimapRoadCanvas.height = this.minimapCanvas.height;
    this.minimapRoadCtx = this.minimapRoadCanvas.getContext('2d')!;
    this.atlasCanvas = document.getElementById('atlas-canvas') as HTMLCanvasElement;
    this.atlasCtx = this.atlasCanvas.getContext('2d')!;
    this.speedoCanvas = document.getElementById('speedo-canvas') as HTMLCanvasElement;
    this.speedoCtx = this.speedoCanvas.getContext('2d')!;
    this.toastContainer = document.getElementById('toast-stack')!;

    this.wireEvents();
  }

  private openDrawer(tab: 'routes' | 'garage' | 'settings', toggleIfSame = true): void {
    if (toggleIfSame && this.menuDrawerOpen && this.menuTab === tab) {
      this.menuDrawerOpen = false;
    } else {
      this.menuTab = tab;
      this.menuDrawerOpen = true;
    }
    this.syncDrawerUI();
    this.actions.onToggleControl('refresh_menu');
  }

  private syncDrawerUI(): void {
    const drawer = document.getElementById('hangar-drawer');
    const titleEl = document.getElementById('hangar-drawer-title');
    if (drawer) {
      drawer.classList.toggle('hidden', !this.menuDrawerOpen);
      drawer.classList.toggle('stand-theme', this.menuTab === 'routes');
    }
    if (titleEl) {
      titleEl.innerHTML =
        this.menuTab === 'garage'
          ? 'BUS FLEET &amp; PAINT GARAGE'
          : this.menuTab === 'settings'
            ? 'WORLD, GRAPHICS &amp; AUDIO'
            : 'CENTRAL BUS STAND';
    }
    const closeBtn = document.getElementById('btn-close-drawer');
    if (closeBtn) {
      closeBtn.textContent = this.menuTab === 'routes' ? 'CLOSE' : 'CLOSE ×';
    }
    this.root.querySelectorAll('.hangar-drawer-trigger').forEach((el) => {
      const target = (el as HTMLElement).dataset.drawer;
      el.classList.toggle('active', this.menuDrawerOpen && target === this.menuTab);
    });
  }

  private wireEvents(): void {
    // Hangar Menu triggers
    this.root.querySelectorAll('.hangar-drawer-trigger').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = (btn as HTMLElement).dataset.drawer as 'routes' | 'garage' | 'settings';
        this.openDrawer(target, true);
      });
    });

    document.getElementById('btn-close-drawer')?.addEventListener('click', () => {
      this.menuDrawerOpen = false;
      this.syncDrawerUI();
    });

    document.getElementById('card-hangar-route')?.addEventListener('click', () => {
      this.openDrawer('routes', true);
    });

    document.getElementById('btn-hangar-routes-top')?.addEventListener('click', () => {
      this.openDrawer('routes', true);
    });

    document.getElementById('btn-hangar-marquee')?.addEventListener('click', () => {
      this.openDrawer('routes', true);
    });

    document.getElementById('hangar-cash-box')?.addEventListener('click', () => {
      this.openDrawer('garage', false);
    });

    document.getElementById('btn-hangar-fleet-cap')?.addEventListener('click', () => {
      this.openDrawer('garage', false);
    });

    document.getElementById('btn-hangar-mute')?.addEventListener('click', () => {
      const btn = document.getElementById('btn-hangar-mute');
      const isMuted = btn?.classList.toggle('muted') ?? false;
      this.actions.onUpdateSettings({ muted: isMuted });
      this.actions.onToggleControl('refresh_menu');
    });

    document.getElementById('card-hangar-promo')?.addEventListener('click', () => {
      const promoId =
        document.getElementById('card-hangar-promo')?.dataset.promoBus as BusId | undefined;
      if (promoId) {
        this.actions.onSelectBus(promoId);
      }
    });

    document.getElementById('btn-dock-map')?.addEventListener('click', () => {
      this.toggleAtlas();
    });

    document.getElementById('btn-drive-now')?.addEventListener('click', () => {
      const route = this.selectedRouteId
        ? ROUTES.find((r) => r.id === this.selectedRouteId) ?? null
        : null;
      this.actions.onStartDrive(route);
    });

    // HUD Quick Buttons
    document.getElementById('btn-hud-eng')?.addEventListener('click', () =>
      this.actions.onToggleControl('engine')
    );
    document.getElementById('btn-hud-cam')?.addEventListener('click', () =>
      this.actions.onToggleControl('camera')
    );
    this.root.querySelectorAll('.gear-slot-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const g = (btn as HTMLElement).dataset.gear!;
        this.actions.onToggleControl(`gear_${g}`);
      });
    });
    document.getElementById('btn-hud-map')?.addEventListener('click', () =>
      this.toggleAtlas()
    );
    document.querySelector('.minimap-box')?.addEventListener('click', () =>
      this.toggleAtlas()
    );
    document.getElementById('btn-hud-touch')?.addEventListener('click', () => {
      this.showTouchPad = !this.showTouchPad;
      document.getElementById('touch-drive-pad')?.classList.toggle('hidden', !this.showTouchPad);
      document.getElementById('btn-hud-touch')?.classList.toggle('active', this.showTouchPad);
    });
    document.getElementById('btn-hud-pause')?.addEventListener('click', () =>
      this.actions.onSetPaused(!this.paused)
    );

    // Control Dock clicks
    this.root.querySelectorAll('.ctrl-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ctrl = (btn as HTMLElement).dataset.ctrl!;
        if (ctrl === 'reset') this.actions.onResetBus();
        else this.actions.onToggleControl(ctrl);
      });
    });

    // Virtual Touch/Mouse Drive Pad
    const bindPad = (id: string, kind: 'throttle' | 'brake' | 'left' | 'right') => {
      const el = document.getElementById(id);
      if (!el) return;
      const down = (e: Event) => {
        e.preventDefault();
        this.actions.onVirtualPedal(kind, true);
      };
      const up = (e: Event) => {
        e.preventDefault();
        this.actions.onVirtualPedal(kind, false);
      };
      el.addEventListener('mousedown', down);
      el.addEventListener('mouseup', up);
      el.addEventListener('mouseleave', up);
      el.addEventListener('touchstart', down, { passive: false });
      el.addEventListener('touchend', up, { passive: false });
    };
    bindPad('pad-left', 'left');
    bindPad('pad-right', 'right');
    bindPad('pad-brake', 'brake');
    bindPad('pad-gas', 'throttle');

    // Pause Modal Buttons
    document.getElementById('btn-resume')?.addEventListener('click', () =>
      this.actions.onSetPaused(false)
    );
    document.getElementById('btn-pause-reset')?.addEventListener('click', () => {
      this.actions.onResetBus();
      this.actions.onSetPaused(false);
    });
    document.getElementById('btn-pause-restart')?.addEventListener('click', () => {
      this.actions.onRestartRoute();
      this.actions.onSetPaused(false);
    });
    document.getElementById('btn-pause-exit')?.addEventListener('click', () => {
      this.actions.onSetPaused(false);
      this.actions.onExitToMenu();
    });

    // Atlas Pan, Zoom & City Quick-Jump
    document.getElementById('btn-close-atlas')?.addEventListener('click', () =>
      this.toggleAtlas(false)
    );
    this.root.querySelectorAll('.atlas-focus-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const focus = (btn as HTMLElement).dataset.focus;
        if (focus === 'tokyo') {
          this.atlasPanX = -3550;
          this.atlasPanZ = 80;
          this.atlasZoom = 0.24;
        } else if (focus === 'alps') {
          this.atlasPanX = 520;
          this.atlasPanZ = -2960;
          this.atlasZoom = 0.26;
        } else if (focus === 'barcelona') {
          this.atlasPanX = 250;
          this.atlasPanZ = 2780;
          this.atlasZoom = 0.28;
        } else if (focus === 'metro') {
          this.atlasPanX = 0;
          this.atlasPanZ = 0;
          this.atlasZoom = 0.34;
        } else if (focus === 'rio') {
          this.atlasPanX = 3050;
          this.atlasPanZ = 0;
          this.atlasZoom = 0.26;
        } else if (focus === 'bus') {
          this.atlasPanX = this.lastBusPos.x;
          this.atlasPanZ = this.lastBusPos.z;
          this.atlasZoom = 0.38;
        } else {
          this.atlasPanX = -200;
          this.atlasPanZ = -50;
          this.atlasZoom = 0.078;
        }
        if (this.atlasOpen && this.lastAtlasBus && this.lastAtlasRouteState) {
          const renderBus = this.inMenu
            ? { ...this.lastAtlasBus, x: -10.6, z: 74, heading: 0 }
            : this.lastAtlasBus;
          this.drawAtlas(renderBus, this.lastAtlasRouteState, this.lastAtlasTraffic);
        }
      });
    });
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    this.atlasCanvas.addEventListener('mousedown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });
    window.addEventListener('mouseup', () => {
      dragging = false;
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging || !this.atlasOpen) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.atlasPanX -= dx / this.atlasZoom;
      this.atlasPanZ -= dy / this.atlasZoom;
    });
    this.atlasCanvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 0.87;
        this.atlasZoom = Math.max(0.055, Math.min(1.6, this.atlasZoom * factor));
      },
      { passive: false }
    );

    // Summary Modal Buttons
    document.getElementById('btn-sum-menu')?.addEventListener('click', () => {
      document.getElementById('summary-modal')?.classList.add('hidden');
      this.actions.onExitToMenu();
    });
    document.getElementById('btn-sum-freeroam')?.addEventListener('click', () => {
      document.getElementById('summary-modal')?.classList.add('hidden');
      this.actions.onStartDrive(null);
    });
    document.getElementById('btn-sum-replay')?.addEventListener('click', () => {
      document.getElementById('summary-modal')?.classList.add('hidden');
      this.actions.onRestartRoute();
    });
  }

  public showMenu(progress: CareerProgress, settings: GameSettings): void {
    this.inMenu = true;
    this.paused = false;
    this.atlasOpen = false;
    this.menuDrawerOpen = false;
    document.getElementById('menu-screen')?.classList.remove('hidden');
    document.getElementById('hud-layer')?.classList.add('hidden');
    document.getElementById('pause-modal')?.classList.add('hidden');
    document.getElementById('atlas-modal')?.classList.add('hidden');
    this.syncDrawerUI();
    this.renderMenuContent(progress, settings);
  }

  public showHud(): void {
    this.inMenu = false;
    this.atlasOpen = false;
    this.menuDrawerOpen = false;
    document.getElementById('menu-screen')?.classList.add('hidden');
    document.getElementById('hud-layer')?.classList.remove('hidden');
    document.getElementById('atlas-modal')?.classList.add('hidden');
  }

  public setPaused(paused: boolean, settings: GameSettings): void {
    if (this.inMenu) return;
    this.paused = paused;
    document.getElementById('pause-modal')?.classList.toggle('hidden', !paused);
    if (paused) {
      this.renderSettingsForm(
        document.getElementById('pause-settings-body')!,
        settings
      );
    }
  }

  public toggleAtlas(force?: boolean): boolean {
    this.atlasOpen = force !== undefined ? force : !this.atlasOpen;
    document.getElementById('atlas-modal')?.classList.toggle('hidden', !this.atlasOpen);
    if (this.atlasOpen && this.lastAtlasBus && this.lastAtlasRouteState) {
      const renderBus = this.inMenu
        ? { ...this.lastAtlasBus, x: -10.6, z: 74, heading: 0 }
        : this.lastAtlasBus;
      this.drawAtlas(renderBus, this.lastAtlasRouteState, this.lastAtlasTraffic);
    }
    return this.atlasOpen;
  }

  public drawMenuAtlas(
    bus: BusState,
    routeState: ActiveRouteState,
    traffic: TrafficObstacle[]
  ): void {
    this.lastAtlasBus = bus;
    this.lastAtlasRouteState = routeState;
    this.lastAtlasTraffic = traffic;
    if (!this.atlasOpen) return;
    const previewBus = this.inMenu ? { ...bus, x: -10.6, z: 74, heading: 0 } : bus;
    this.drawAtlas(previewBus, routeState, traffic);
  }

  public isAtlasOpen(): boolean {
    return this.atlasOpen;
  }

  public isMenuDrawerOpen(): boolean {
    return this.menuDrawerOpen;
  }

  public showToast(
    text: string,
    type: 'info' | 'success' | 'warning' | 'danger' = 'info',
    subtext?: string
  ): void {
    const id = this.toastIdCounter++;
    const div = document.createElement('div');
    div.className = `toast ${type}`;
    div.dataset.tid = String(id);
    div.innerHTML = `${text}${subtext ? `<small>${subtext}</small>` : ''}`;
    this.toastContainer.appendChild(div);
    setTimeout(() => {
      div.remove();
    }, 3400);
  }

  public showRouteSummary(
    summary: ActiveRouteState,
    grade: string,
    totalCash: number,
    xp: number
  ): void {
    document.getElementById('sum-route-title')!.textContent =
      summary.route?.name ?? 'Route Complete';
    const stamp = document.getElementById('sum-grade')!;
    stamp.textContent = grade;
    const mins = Math.floor(summary.elapsedSec / 60);
    const secs = Math.floor(summary.elapsedSec % 60);

    document.getElementById('sum-stats')!.innerHTML = `
      <div class="score-cell"><div class="career-label">Time</div><div class="career-val">${mins}m ${secs.toString().padStart(2, '0')}s</div></div>
      <div class="score-cell"><div class="career-label">Distance</div><div class="career-val">${summary.distanceDrivenKm.toFixed(2)} km</div></div>
      <div class="score-cell"><div class="career-label">Passengers Served</div><div class="career-val">${summary.passengersServed}</div></div>
      <div class="score-cell"><div class="career-label">Perfect Stops</div><div class="career-val">${summary.perfectStops} / ${summary.stopsCompleted}</div></div>
      <div class="score-cell"><div class="career-label">Total Payout</div><div class="career-val cash">+$${totalCash}</div></div>
      <div class="score-cell"><div class="career-label">Driver XP</div><div class="career-val" style="color:#38bdf8">+${xp} XP</div></div>
    `;
    document.getElementById('summary-modal')?.classList.remove('hidden');
  }

  public renderMenuContent(progress: CareerProgress, settings: GameSettings): void {
    const reqXp = xpForLevel(progress.level);
    const bus = BUS_MODELS[progress.selectedBus];
    const livery =
      BUS_LIVERIES.find((l) => l.id === progress.selectedLivery) ?? BUS_LIVERIES[0];

    const subEl = document.getElementById('hangar-career-sub');
    if (subEl) {
      subEl.textContent = `LVL ${progress.level} (${progress.xp}/${reqXp} XP) · ${progress.totalDistanceKm.toFixed(1)} KM`;
    }
    const xpFill = document.getElementById('hangar-xp-fill');
    if (xpFill) {
      const pct = Math.max(6, Math.min(100, Math.round((progress.xp / Math.max(1, reqXp)) * 100)));
      xpFill.style.width = `${pct}%`;
    }
    const cashEl = document.getElementById('hangar-cash-val');
    if (cashEl) {
      cashEl.textContent = `$${progress.cash.toLocaleString()}`;
    }

    const muteBtn = document.getElementById('btn-hangar-mute');
    const waveEl = document.getElementById('hangar-sound-wave');
    if (muteBtn) muteBtn.classList.toggle('muted', settings.muted);
    if (waveEl) waveEl.setAttribute('opacity', settings.muted ? '0.25' : '1');

    const activeRoute = this.selectedRouteId
      ? ROUTES.find((r) => r.id === this.selectedRouteId) ?? null
      : null;

    const topHeadCode = document.getElementById('hangar-top-headcode');
    const topBayCode = document.getElementById('hangar-top-bay-code');
    const topBayText = document.getElementById('hangar-top-bay-text');
    const topEnv = document.getElementById('hangar-top-env');
    const topClock = document.getElementById('hangar-top-clock');
    const bayLookup: Record<string, string> = {
      route_101: 'BAY 01',
      route_204: 'BAY 02',
      route_305: 'BAY 03',
      route_408: 'BAY 04',
      route_512: 'BAY 05',
      route_610: 'BAY 06',
      route_808: 'BAY 07',
      route_707: 'BAY 08',
    };
    if (topBayCode && topBayText) {
      if (activeRoute) {
        const bayCode = bayLookup[activeRoute.id] ?? 'BAY 01';
        if (topHeadCode) topHeadCode.textContent = `${bayCode} · ${activeRoute.stopIds.length} STOPS`;
        topBayCode.textContent = `ROUTE ${activeRoute.code}`;
        topBayText.textContent = `${activeRoute.name.toUpperCase()}  |  $${activeRoute.rewardCash} FARE`;
      } else {
        if (topHeadCode) topHeadCode.textContent = 'BAY 00 · FREE ROAM';
        topBayCode.textContent = 'FREE ROAM';
        topBayText.textContent = '5-CITY EXPRESS  |  OPEN NETWORK';
      }
    }
    if (topEnv) {
      topEnv.textContent = `${settings.timeOfDay.toUpperCase()} · ${settings.weather.toUpperCase()} · ${settings.quality.toUpperCase()} FX`;
    }
    if (topClock) {
      const now = new Date();
      topClock.textContent = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    }
    const bayNumMap: Record<string, string> = {
      route_101: '1',
      route_204: '2',
      route_305: '3',
      route_408: '4',
      route_512: '5',
      route_610: '6',
      route_808: '7',
      route_707: '8',
    };
    const rtTitle = document.getElementById('hangar-route-title');
    const rtCode = document.getElementById('hangar-route-code');
    const rtBay = document.getElementById('hangar-ticket-bay');
    const rtOd = document.getElementById('hangar-ticket-od');
    const rtStops = document.getElementById('hangar-ticket-stops');
    const rtDist = document.getElementById('hangar-ticket-dist');
    const rtFare = document.getElementById('hangar-ticket-fare');
    const rtSub = document.getElementById('hangar-route-sub');
    if (rtTitle && rtSub) {
      if (activeRoute) {
        const bayStr = (bayNumMap[activeRoute.id] ?? '1').padStart(2, '0');
        const firstStop = getBusStopById(activeRoute.stopIds[0]);
        const endStop = getBusStopById(activeRoute.stopIds[activeRoute.stopIds.length - 1]);
        const destStop =
          endStop.id === firstStop.id
            ? getBusStopById(activeRoute.stopIds[Math.floor(activeRoute.stopIds.length / 2)])
            : endStop;
        if (rtBay) rtBay.textContent = `BAY ${bayStr}`;
        if (rtCode) rtCode.textContent = activeRoute.code;
        rtTitle.textContent = activeRoute.name.toUpperCase();
        if (rtOd) rtOd.textContent = `${firstStop.name} → ${destStop.name}`;
        if (rtStops) rtStops.textContent = String(activeRoute.stopIds.length);
        if (rtDist) rtDist.textContent = `${activeRoute.estimatedKm.toFixed(1)} KM`;
        if (rtFare) rtFare.textContent = `$${activeRoute.rewardCash.toLocaleString()}`;
        rtSub.textContent = `${activeRoute.stopIds.length} STOPS · REWARD $${activeRoute.rewardCash}`;
      } else {
        if (rtBay) rtBay.textContent = 'BAY 00';
        if (rtCode) rtCode.textContent = 'FREE';
        rtTitle.textContent = 'OPEN WORLD EXPRESS';
        if (rtOd) rtOd.textContent = 'Metro ↔ Tokyo ↔ Rio ↔ Barcelona ↔ Alps';
        if (rtStops) rtStops.textContent = '26';
        if (rtDist) rtDist.textContent = 'OPEN';
        if (rtFare) rtFare.textContent = 'UNLIM';
        rtSub.textContent = '10 DISTRICTS · OPEN NETWORK';
      }
    }

    const promoId: BusId =
      progress.selectedBus === 'scania_touring'
        ? 'volgren_translink'
        : progress.selectedBus.startsWith('volgren_')
          ? 'scania_touring'
          : 'volgren_cityglider_pride';
    const promoBus = BUS_MODELS[promoId];
    const promoCard = document.getElementById('card-hangar-promo');
    if (promoCard) promoCard.dataset.promoBus = promoId;
    const pTag = document.getElementById('hangar-promo-tag');
    const pName = document.getElementById('hangar-promo-title');
    const pStats = document.getElementById('hangar-promo-stats');
    const pCta = document.getElementById('btn-promo-select');
    if (pTag && pName && pStats && pCta) {
      pTag.textContent =
        promoId === 'scania_touring'
          ? 'FLAGSHIP 6x2'
          : promoId === 'volgren_cityglider_pride'
            ? 'AU VOLGREN PRIDE'
            : 'AU VOLGREN PACK';
      pName.textContent = promoBus.name.toUpperCase();
      pStats.textContent = `${promoBus.maxSpeedKmh} KM/H · ${promoBus.capacity} SEATS`;
      pCta.textContent = 'SWITCH COACH';
    }

    const capEl = document.getElementById('showroom-caption');
    if (capEl) {
      capEl.innerHTML = `
        <strong>${bus.name}</strong>
        <span>${bus.subtitle} · ${livery.name} · ${bus.capacity} Seats</span>
      `;
    }

    this.syncDrawerUI();
    const container = document.getElementById('menu-tab-content')!;

    if (this.menuTab === 'routes') {
      const regionMatch = (r: RouteDef): boolean => {
        if (this.routeRegionFilter === 'all') return true;
        if (this.routeRegionFilter === 'metro') {
          return r.id === 'route_101' || r.id === 'route_204' || r.id === 'route_305' || r.id === 'route_707';
        }
        return r.stopIds.some((sid) => getBusStopById(sid).district === this.routeRegionFilter);
      };

      const filteredRoutes = ROUTES.filter(regionMatch);
      const bayNumMap: Record<string, string> = {
        route_101: '1',
        route_204: '2',
        route_305: '3',
        route_408: '4',
        route_512: '5',
        route_610: '6',
        route_808: '7',
        route_707: '8',
      };

      const routeRows = filteredRoutes
        .map((r, idx) => {
          const rec = progress.completedRoutes[r.id];
          const sel = this.selectedRouteId === r.id ? 'selected' : '';
          const bayNum = bayNumMap[r.id] ?? String(idx + 1);
          const firstStop = getBusStopById(r.stopIds[0]);
          const lastCandidate = getBusStopById(r.stopIds[r.stopIds.length - 1]);
          const destStop =
            lastCandidate.id === firstStop.id
              ? getBusStopById(r.stopIds[Math.floor(r.stopIds.length / 2)])
              : lastCandidate;

          return `
            <button class="stand-route-row ${sel}" data-route-id="${r.id}">
              <span class="stand-col-bay">${bayNum}</span>
              <span class="stand-col-bus">
                <span class="stand-bus-medallion">${r.code}</span>
              </span>
              <span class="stand-col-route">
                <span class="stand-route-name">${r.name.toUpperCase()}${rec ? ` <em class="stand-grade-badge">${rec.bestGrade}</em>` : ''}</span>
                <span class="stand-route-od">${firstStop.name} <span aria-hidden="true">→</span> ${destStop.name}</span>
              </span>
              <span class="stand-col-level">
                <strong>${r.difficulty}</strong>
                <span>${r.estimatedKm.toFixed(1)} km</span>
              </span>
              <span class="stand-col-reward">+$${r.rewardCash}</span>
            </button>
          `;
        })
        .join('');

      const freeSel = this.selectedRouteId === null ? 'selected' : '';
      const activeRouteObj = this.selectedRouteId
        ? ROUTES.find((r) => r.id === this.selectedRouteId) ?? null
        : null;

      let flipCode = 'FREE';
      let flipDest = '5-CITY OPEN WORLD NETWORK';
      let ticketHtml = '';

      if (activeRouteObj) {
        const bayNum = (bayNumMap[activeRouteObj.id] ?? '1').padStart(2, '0');
        const firstSt = getBusStopById(activeRouteObj.stopIds[0]);
        const endSt = getBusStopById(activeRouteObj.stopIds[activeRouteObj.stopIds.length - 1]);
        const destStop =
          endSt.id === firstSt.id
            ? getBusStopById(activeRouteObj.stopIds[Math.floor(activeRouteObj.stopIds.length / 2)])
            : endSt;
        flipCode = activeRouteObj.code;
        flipDest = destStop.name.toUpperCase();

        // Compute realistic cumulative km distances along stop chain normalized to estimatedKm
        const segDists: number[] = [0];
        let totalRaw = 0;
        for (let i = 1; i < activeRouteObj.stopIds.length; i++) {
          const prev = getBusStopById(activeRouteObj.stopIds[i - 1]);
          const cur = getBusStopById(activeRouteObj.stopIds[i]);
          totalRaw += Math.hypot(cur.x - prev.x, cur.z - prev.z) || 1;
          segDists.push(totalRaw);
        }

        const timelineStops = activeRouteObj.stopIds
          .map((sid, idx) => {
            const st = getBusStopById(sid);
            const km = totalRaw > 0 ? (segDists[idx] / totalRaw) * activeRouteObj.estimatedKm : 0;
            return `
              <div class="stand-ticket-stop" style="--stop-idx:${idx};">
                <span class="stand-stop-dot"></span>
                <span class="stand-stop-pill">
                  <span class="stand-stop-name">${st.name}</span>
                  <span class="stand-stop-km">${km.toFixed(1)} km</span>
                </span>
              </div>
            `;
          })
          .join('');

        ticketHtml = `
          <div class="stand-ticket-card">
            <div class="stand-ticket-kicker">PASSENGER TICKET · BAY ${bayNum} · LINE ${activeRouteObj.code}</div>
            <div class="stand-ticket-title">${activeRouteObj.name.toUpperCase()}</div>
            <div class="stand-ticket-dashed"></div>
            <div class="stand-ticket-roadwrap">
              <div class="stand-ticket-roadtrack">
                <div class="stand-road-asphalt">
                  <div class="stand-road-stripes"></div>
                  <div class="stand-anim-bus" aria-hidden="true">
                    <svg viewBox="0 0 24 38" width="16" height="26">
                      <rect x="3" y="2" width="18" height="34" rx="4" fill="#b91c1c" stroke="#450a0a" stroke-width="1.5"/>
                      <rect x="5" y="6" width="14" height="7" rx="1.5" fill="#1e293b"/>
                      <rect x="6" y="15" width="12" height="14" rx="1.5" fill="#dc2626" stroke="#7f1d1d" stroke-width="0.9"/>
                      <rect x="5" y="31" width="14" height="3" rx="1" fill="#fef3c7"/>
                    </svg>
                  </div>
                </div>
                <div class="stand-ticket-stops-col">
                  ${timelineStops}
                </div>
              </div>
            </div>
            <div class="stand-ticket-dashed"></div>
            <div class="stand-ticket-metrics">
              <div><span>DISTANCE</span><strong>${activeRouteObj.estimatedKm.toFixed(1)} km</strong></div>
              <div><span>REWARD</span><strong>$${activeRouteObj.rewardCash}</strong></div>
              <div><span>XP</span><strong>+${activeRouteObj.rewardXp}</strong></div>
            </div>
            <div class="stand-ticket-barcode" aria-hidden="true"></div>
            <button id="btn-dispatch-selected" class="stand-board-btn">BOARD BUS</button>
          </div>
        `;
      } else {
        const hubs = [
          ['Central Metro Bus Depot', '0.0 km'],
          ['Tokyo Bay Shuto Terminal', '2.8 km'],
          ['Alps Alpine Village', '4.6 km'],
          ['Barcelona Sagrada & Port', '6.9 km'],
          ['Rio Copacabana Coast', '9.6 km'],
        ];
        const hubStops = hubs
          .map(
            ([nm, km], idx) => `
            <div class="stand-ticket-stop" style="--stop-idx:${idx};">
              <span class="stand-stop-dot"></span>
              <span class="stand-stop-pill">
                <span class="stand-stop-name">${nm}</span>
                <span class="stand-stop-km">${km}</span>
              </span>
            </div>`
          )
          .join('');

        ticketHtml = `
          <div class="stand-ticket-card">
            <div class="stand-ticket-kicker">PASSENGER TICKET · BAY 00 · CHARTER</div>
            <div class="stand-ticket-title">FREE ROAM OPEN WORLD</div>
            <div class="stand-ticket-dashed"></div>
            <div class="stand-ticket-roadwrap">
              <div class="stand-ticket-roadtrack">
                <div class="stand-road-asphalt">
                  <div class="stand-road-stripes"></div>
                  <div class="stand-anim-bus" aria-hidden="true">
                    <svg viewBox="0 0 24 38" width="16" height="26">
                      <rect x="3" y="2" width="18" height="34" rx="4" fill="#b91c1c" stroke="#450a0a" stroke-width="1.5"/>
                      <rect x="5" y="6" width="14" height="7" rx="1.5" fill="#1e293b"/>
                      <rect x="6" y="15" width="12" height="14" rx="1.5" fill="#dc2626" stroke="#7f1d1d" stroke-width="0.9"/>
                      <rect x="5" y="31" width="14" height="3" rx="1" fill="#fef3c7"/>
                    </svg>
                  </div>
                </div>
                <div class="stand-ticket-stops-col">
                  ${hubStops}
                </div>
              </div>
            </div>
            <div class="stand-ticket-dashed"></div>
            <div class="stand-ticket-metrics">
              <div><span>WORLD</span><strong>9.6 × 7.5 km</strong></div>
              <div><span>STOPS</span><strong>26 Bays</strong></div>
              <div><span>CITIES</span><strong>5 Cities</strong></div>
            </div>
            <div class="stand-ticket-barcode" aria-hidden="true"></div>
            <button id="btn-dispatch-selected" class="stand-board-btn">BOARD BUS</button>
          </div>
        `;
      }

      const filterTabs = (
        [
          ['all', 'ALL'],
          ['metro', 'GRAND METRO'],
          ['tokyo', 'TOKYO BAY'],
          ['rio', 'RIO COAST'],
          ['barcelona', 'BARCELONA'],
          ['alps', 'ALPS SNOW'],
        ] as const
      )
        .map(
          ([fk, fl]) =>
            `<button class="stand-tab-btn ${this.routeRegionFilter === fk ? 'active' : ''}" data-region-filter="${fk}">${fl}</button>`
        )
        .join('');

      container.innerHTML = `
        <div class="stand-flipboard">
          <div class="stand-flip-code">${flipCode}</div>
          <div class="stand-flip-divider" aria-hidden="true"></div>
          <div class="stand-flip-dest">${flipDest}</div>
        </div>
        <div class="stand-main-grid">
          <div class="stand-schedule-col">
            <div class="stand-tabs-bar">${filterTabs}</div>
            <div class="stand-table-wrap">
              <div class="stand-table-head">
                <span>BAY</span>
                <span>BUS</span>
                <span>ROUTE</span>
                <span>LEVEL</span>
                <span>REWARD</span>
              </div>
              <div class="stand-table-body">
                ${routeRows}
                <button class="stand-route-row ${freeSel}" data-route-id="freeroam">
                  <span class="stand-col-bay">0</span>
                  <span class="stand-col-bus">
                    <span class="stand-bus-medallion">FREE</span>
                  </span>
                  <span class="stand-col-route">
                    <span class="stand-route-name">FREE ROAM OPEN WORLD CHARTER</span>
                    <span class="stand-route-od">Grand Metro Hub → Tokyo · Rio · Barcelona · Alps</span>
                  </span>
                  <span class="stand-col-level">
                    <strong>Open</strong>
                    <span>26 Stops</span>
                  </span>
                  <span class="stand-col-reward">SANDBOX</span>
                </button>
              </div>
            </div>
          </div>
          <div class="stand-ticket-col">
            ${ticketHtml}
          </div>
        </div>
      `;

      container.querySelectorAll('[data-region-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.routeRegionFilter = (btn as HTMLElement).dataset.regionFilter as typeof this.routeRegionFilter;
          this.renderMenuContent(progress, settings);
        });
      });

      container.querySelectorAll('.stand-route-row').forEach((row) => {
        row.addEventListener('click', () => {
          const prevScroll = (container.querySelector('.stand-table-body') as HTMLElement | null)?.scrollTop ?? 0;
          const id = (row as HTMLElement).dataset.routeId!;
          this.selectedRouteId = id === 'freeroam' ? null : id;
          this.renderMenuContent(progress, settings);
          const bodyEl = container.querySelector('.stand-table-body') as HTMLElement | null;
          if (bodyEl) bodyEl.scrollTop = prevScroll;
          (container.querySelector('.stand-route-row.selected') as HTMLElement | null)?.scrollIntoView({
            block: 'nearest',
          });
        });
      });

      (container.querySelector('.stand-route-row.selected') as HTMLElement | null)?.scrollIntoView({
        block: 'nearest',
      });

      document.getElementById('btn-dispatch-selected')?.addEventListener('click', () => {
        const route = this.selectedRouteId
          ? ROUTES.find((r) => r.id === this.selectedRouteId) ?? null
          : null;
        this.actions.onStartDrive(route);
      });
    } else if (this.menuTab === 'garage') {
      const accentByBus: Partial<Record<BusId, string>> = {
        volgren_translink: '#f97316',
        volgren_brisbane: '#3b82f6',
        volgren_cityglider_blue: '#0ea5e9',
        volgren_cityglider_maroon: '#be123c',
        volgren_cityglider_pride:
          'linear-gradient(90deg,#ef4444,#f97316,#eab308,#22c55e,#3b82f6,#a855f7)',
        volgren_ptv: '#fb923c',
        volgren_tfnsw: '#0284c7',
        volgren_transperth: '#10b981',
        volgren_adlmet: '#eab308',
        volgren_stationlink: '#06b6d4',
        volgren_blank: '#e2e8f0',
      };
      const allIds = Object.keys(BUS_MODELS) as BusId[];
      const volgrenCount = allIds.filter((id) => id.startsWith('volgren_')).length;
      const classicCount = allIds.length - volgrenCount;
      const visibleIds = allIds.filter((id) => {
        if (this.garageFleetFilter === 'volgren') return id.startsWith('volgren_');
        if (this.garageFleetFilter === 'classic') return !id.startsWith('volgren_');
        return true;
      });

      const busCards = visibleIds
        .map((id) => {
          const b = BUS_MODELS[id];
          const sel = progress.selectedBus === id ? 'selected' : '';
          const tag = b.id.startsWith('volgren_cityglider')
            ? 'AU CITYGLIDER'
            : b.id === 'volgren_stationlink'
              ? 'RAIL SHUTTLE'
              : b.id === 'volgren_blank'
                ? 'CUSTOM PAINT'
                : b.id.startsWith('volgren_')
                  ? 'AU TRANSIT'
                  : b.id === 'scania_touring'
                    ? 'Touring 6x2'
                    : b.id === 'o405'
                      ? '3D Rigged'
                      : b.isElectric
                        ? 'EV Shuttle'
                        : 'Diesel Coach';
          const barBg = sel
            ? '#f59e0b'
            : accentByBus[id] ?? 'rgba(255,255,255,0.22)';
          return `
            <button class="sim-card ${sel}" data-bus-id="${id}">
              <div class="sim-card-top">
                <span class="sim-code">${tag}</span>
                <span class="sim-diff">${b.capacity} Seats</span>
              </div>
              <div class="sim-title">${b.name}</div>
              <div style="display:flex;flex-direction:column;gap:4px;margin-top:2px;">
                <div class="stat-row"><span>Speed</span><div class="stat-bar"><div class="stat-fill" style="width:${(b.maxSpeedKmh / 110) * 100}%"></div></div><span>${b.maxSpeedKmh}</span></div>
                <div class="stat-row"><span>Torque</span><div class="stat-bar"><div class="stat-fill" style="width:${(b.enginePower / 1.3) * 100}%"></div></div><span>${Math.round(b.enginePower * 100)}%</span></div>
              </div>
              <div class="sim-card-bar" style="background:${barBg}"></div>
            </button>
          `;
        })
        .join('');

      const liveryBtns = BUS_LIVERIES.map((liv) => {
        const unlocked = progress.unlockedLiveries.includes(liv.id);
        const sel = progress.selectedLivery === liv.id ? 'selected' : '';
        return `
          <button class="livery-btn ${sel}" data-livery-id="${liv.id}">
            <span class="swatch" style="background:linear-gradient(135deg,${liv.primary},${liv.accent})"></span>
            <span>${liv.name}${unlocked ? '' : ` ($${liv.price})`}</span>
          </button>
        `;
      }).join('');

      const fleetFilters: Array<[typeof this.garageFleetFilter, string]> = [
        ['all', `All Fleet (${allIds.length})`],
        ['volgren', `Volgren Optimus AU (${volgrenCount})`],
        ['classic', `Metro & Coaches (${classicCount})`],
      ];

      container.innerHTML = `
        <div>
          <div class="terminal-filter-bar">
            <div class="terminal-filter-pills">
              ${fleetFilters
                .map(
                  ([fk, fl]) =>
                    `<button class="bay-filter-pill ${this.garageFleetFilter === fk ? 'active' : ''}" data-fleet-filter="${fk}">${fl}</button>`
                )
                .join('')}
            </div>
            <span class="terminal-board-clock">${
              progress.selectedBus.startsWith('volgren_')
                ? progress.selectedBus === 'volgren_blank'
                  ? 'VOLGREN OPTIMUS · LIVERY SWATCH ACTIVE'
                  : 'AUSTRALIAN VOLGREN PACK · CC BY 4.0'
                : 'SELECT COACH & LIVERY'
            }</span>
          </div>
          <div class="bus-grid-horiz">${busCards}</div>
          <div class="livery-strip">
            <span style="font-size:11px;font-weight:700;color:#a1a1aa;margin-right:4px;text-transform:uppercase;letter-spacing:1px;">Livery</span>
            ${liveryBtns}
          </div>
        </div>
      `;

      container.querySelectorAll('[data-fleet-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.garageFleetFilter = (btn as HTMLElement).dataset.fleetFilter as typeof this.garageFleetFilter;
          this.renderMenuContent(progress, settings);
        });
      });

      container.querySelectorAll('[data-bus-id]').forEach((el) => {
        el.addEventListener('click', () => {
          this.actions.onSelectBus((el as HTMLElement).dataset.busId as BusId);
        });
      });
      container.querySelectorAll('[data-livery-id]').forEach((el) => {
        el.addEventListener('click', () => {
          this.actions.onSelectLivery((el as HTMLElement).dataset.liveryId!);
        });
      });
    } else {
      container.innerHTML = `<div id="env-strip-host" class="env-strip-panel"></div>`;
      this.renderSettingsForm(document.getElementById('env-strip-host')!, settings);
    }
  }

  private renderSettingsForm(container: HTMLElement, settings: GameSettings): void {
    const chips = <T extends string>(
      key: keyof GameSettings,
      opts: Array<[T, string]>
    ) =>
      opts
        .map(
          ([val, lbl]) =>
            `<button class="chip-btn ${settings[key] === val ? 'active' : ''}" data-set="${key}" data-val="${val}">${lbl}</button>`
        )
        .join('');

    container.innerHTML = `
      <div class="settings-grid">
        <div class="setting-row">
          <span>Graphics Quality</span>
          <div class="chip-group">${chips<GraphicsQuality>('quality', [
            ['low', 'Low'],
            ['medium', 'Med'],
            ['high', 'High'],
            ['ultra', 'Ultra'],
          ])}</div>
        </div>
        <div class="setting-row">
          <span>Time of Day</span>
          <div class="chip-group">${chips<TimeOfDay>('timeOfDay', [
            ['morning', 'Morning'],
            ['noon', 'Noon'],
            ['sunset', 'Sunset'],
            ['night', 'Night'],
            ['cycle', 'Dynamic'],
          ])}</div>
        </div>
        <div class="setting-row">
          <span>Weather</span>
          <div class="chip-group">${chips<WeatherMode>('weather', [
            ['clear', 'Clear'],
            ['overcast', 'Cloudy'],
            ['rain', 'Rain'],
          ])}</div>
        </div>
        <div class="setting-row">
          <span>AI Traffic Density</span>
          <div class="chip-group">${chips<'low' | 'medium' | 'high'>('trafficDensity', [
            ['low', 'Light'],
            ['medium', 'Normal'],
            ['high', 'Busy'],
          ])}</div>
        </div>
        <div class="setting-row">
          <span>Traffic Rules (Red Lights)</span>
          <button class="chip-btn ${settings.strictRules ? 'active' : ''}" data-toggle="strictRules">${settings.strictRules ? 'Enforced' : 'Relaxed'}</button>
        </div>
        <div class="setting-row">
          <span>Audio Volume</span>
          <div style="display:flex;align-items:center;gap:8px;">
            <input id="vol-slider" type="range" min="0" max="100" value="${Math.round(settings.masterVolume * 100)}" />
            <button class="chip-btn ${settings.muted ? '' : 'active'}" data-toggle="muted">${settings.muted ? 'Muted' : 'On'}</button>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-set]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.set as keyof GameSettings;
        const val = (btn as HTMLElement).dataset.val!;
        this.actions.onUpdateSettings({ [key]: val } as Partial<GameSettings>);
        if (this.inMenu) this.actions.onToggleControl('refresh_menu');
        else this.renderSettingsForm(container, { ...settings, [key]: val });
      });
    });

    container.querySelectorAll('[data-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.toggle as 'strictRules' | 'muted';
        const nextVal = !settings[key];
        this.actions.onUpdateSettings({ [key]: nextVal });
        if (this.inMenu) this.actions.onToggleControl('refresh_menu');
        else this.renderSettingsForm(container, { ...settings, [key]: nextVal });
      });
    });

    const slider = container.querySelector('#vol-slider') as HTMLInputElement | null;
    slider?.addEventListener('input', () => {
      this.actions.onUpdateSettings({ masterVolume: Number(slider.value) / 100 });
    });
  }

  public updateHud(
    bus: BusState,
    capacity: number,
    routeState: ActiveRouteState,
    progress: CareerProgress,
    cameraMode: CameraMode,
    clockHours: number,
    traffic: TrafficObstacle[]
  ): void {
    if (this.inMenu) return;
    const tick = this.hudFrameTick++;
    const doFullHud = tick % 3 === 0;

    if (doFullHud) {
      // District & Speed Limit
      const district = getDistrictAt(bus.x, bus.z);
      document.getElementById('hud-district-name')!.textContent = district.name;
      const depotHintEl = document.getElementById('hud-depot-hint')!;
      if (bus.activeFuelStation) {
        depotHintEl.style.display = 'block';
        depotHintEl.textContent = bus.activeFuelStation;
        depotHintEl.style.color = '#fbbf24';
      } else if (bus.inDepotZone) {
        depotHintEl.style.display = 'block';
        depotHintEl.textContent = 'DEPOT · REFUEL & REPAIR';
        depotHintEl.style.color = '#34d399';
      } else {
        depotHintEl.style.display = 'none';
      }
      const speedLim = district.id === 'downtown' ? 55 : district.id === 'highlands' ? 55 : 60;
      const speedSign = document.getElementById('hud-speed-limit')!;
      speedSign.textContent = String(speedLim);
      speedSign.classList.toggle('overspeed', bus.speedKmh > speedLim + 5);

      // Top-Right Telemetry
      document.getElementById('hud-cash')!.textContent = `$${progress.cash.toLocaleString()}`;
      const mEl = document.getElementById('hud-mistakes')!;
      mEl.textContent = `${routeState.violations}/10`;
      mEl.style.color = routeState.violations > 0 ? '#ef4444' : '#34d399';
      document.getElementById('hud-sat')!.textContent = `${Math.round(routeState.satisfaction)}%`;
      document.getElementById('hud-pax')!.textContent = `${bus.passengersOnboard}/${capacity}`;

      const engBtn = document.getElementById('btn-hud-eng')!;
      const engLbl = document.getElementById('hud-eng-lbl')!;
      engBtn.classList.toggle('eng-on', bus.engineRunning);
      engBtn.classList.toggle('eng-off', !bus.engineRunning);
      engLbl.textContent = bus.engineRunning ? 'ENG ON' : 'ENG OFF';

      const pct =
        routeState.mode === 'route' && routeState.route
          ? Math.min(100, (routeState.stopsCompleted / routeState.route.stopIds.length) * 100)
          : Math.min(100, routeState.stopsCompleted * 20);
      document.getElementById('route-mini-fill')!.style.width = `${pct}%`;
      document.getElementById('route-mini-bus')!.style.left = `${pct}%`;

      const hh = Math.floor(clockHours) % 24;
      const mm = Math.floor((clockHours - Math.floor(clockHours)) * 60);
      document.getElementById('hud-clock')!.textContent = `${hh.toString().padStart(2, '0')}:${mm
        .toString()
        .padStart(2, '0')}`;

      const fuelPct = Math.round(bus.fuel);
      const fuelBar = document.getElementById('bar-fuel')!;
      const fuelColor = bus.fuel < 20 ? '#ef4444' : '#38bdf8';
      fuelBar.style.width = `${bus.fuel}%`;
      fuelBar.style.background = fuelColor;
      fuelBar.style.boxShadow = `0 0 8px ${fuelColor}`;
      document.getElementById('hud-fuel-val')!.textContent = `${fuelPct}%`;

      const hullPct = Math.round(bus.hull);
      const hullBar = document.getElementById('bar-hull')!;
      const hullColor = bus.hull < 40 ? '#ef4444' : bus.hull < 70 ? '#f59e0b' : '#10b981';
      hullBar.style.width = `${bus.hull}%`;
      hullBar.style.background = hullColor;
      hullBar.style.boxShadow = `0 0 8px ${hullColor}`;
      document.getElementById('hud-hull-val')!.textContent = `${hullPct}%`;

      // Top-Center Navigation Banner
      const titleEl = document.getElementById('nav-stop-title')!;
      const distEl = document.getElementById('nav-stop-dist')!;
      const subEl = document.getElementById('nav-stop-sub')!;
      const progWrap = document.getElementById('dock-progress-wrap')!;
      const progFill = document.getElementById('dock-progress-fill')!;

      if (routeState.nextStop) {
        const s = routeState.nextStop;
        const distM = Math.round(Math.hypot(bus.x - s.x, bus.z - s.z));
        titleEl.textContent = s.name;
        distEl.textContent = distM >= 1000 ? `${(distM / 1000).toFixed(2)} km` : `${distM} m`;

        const stepTxt =
          routeState.mode === 'route' && routeState.route
            ? `Stop ${routeState.currentStopIndex + 1}/${routeState.route.stopIds.length}`
            : 'Free Roam Stop';

        let nextHtml = `${stepTxt} · Follow blue GPS path to bay`;
        let showProg = false;
        let progPct = '0%';
        if (routeState.dockState === 'in_zone') {
          nextHtml = `<strong style="color:#34d399">In Bay (${routeState.alignmentScore}% Align) · Stop &amp; Press [O] to Open Doors</strong>`;
        } else if (routeState.dockState === 'boarding') {
          nextHtml = `<strong style="color:#38bdf8">Boarding ${routeState.boardingTarget} · Alighting ${routeState.alightingCount}...</strong>`;
          showProg = true;
          progPct = `${Math.round(routeState.boardingProgress * 100)}%`;
        } else if (routeState.dockState === 'depart_ready') {
          nextHtml = `<strong style="color:#fbbf24">Boarding Complete! Press [O] to Close Doors &amp; Depart</strong>`;
          showProg = true;
          progPct = '100%';
        }
        if (nextHtml !== this.lastSubHtml) {
          this.lastSubHtml = nextHtml;
          subEl.innerHTML = nextHtml;
        }
        progWrap.classList.toggle('hidden', !showProg);
        if (showProg) progFill.style.width = progPct;
      } else {
        titleEl.textContent = 'Free Roam — Grand Metro City';
        distEl.textContent = `${routeState.stopsCompleted} Stops`;
        const freeMsg = 'Pull into any Bus Stop bay or explore all 6 districts';
        if (freeMsg !== this.lastSubHtml) {
          this.lastSubHtml = freeMsg;
          subEl.textContent = freeMsg;
        }
        progWrap.classList.add('hidden');
      }

      // Bottom-Left Active Control Highlights
      const nextStatusKey = `${bus.engineRunning}|${bus.doorsOpen}|${bus.leftBlinker}|${bus.rightBlinker}|${bus.hazards}|${bus.headlights || bus.highBeams}|${bus.wipersOn}|${bus.interiorLights}|${bus.cruiseControlKmh !== null}|${bus.hornActive}|${bus.handbrake}|${bus.gear}|${cameraMode}`;
      if (nextStatusKey !== this.lastStatusHtml) {
        this.lastStatusHtml = nextStatusKey;
        const setCtrlActive = (name: string, active: boolean) => {
          this.root.querySelector(`[data-ctrl="${name}"]`)?.classList.toggle('active', active);
        };
        setCtrlActive('engine', bus.engineRunning);
        setCtrlActive('doors', bus.doorsOpen);
        setCtrlActive('left', bus.leftBlinker);
        setCtrlActive('right', bus.rightBlinker);
        setCtrlActive('hazards', bus.hazards);
        setCtrlActive('lights', bus.headlights || bus.highBeams);
        setCtrlActive('wipers', bus.wipersOn);
        setCtrlActive('cabin', bus.interiorLights);
        setCtrlActive('cruise', bus.cruiseControlKmh !== null);
        setCtrlActive('horn', bus.hornActive);
        setCtrlActive('handbrake', bus.handbrake);

        const activeGear = bus.handbrake ? 'P' : bus.gear;
        const gearEl = document.getElementById('gauge-gear')!;
        gearEl.textContent = activeGear;
        gearEl.className = `gear-badge${bus.handbrake ? ' park' : bus.gear === 'R' ? ' rev' : ''}`;
        this.root.querySelectorAll('.gear-slot-btn').forEach((btn) => {
          btn.classList.toggle('active', (btn as HTMLElement).dataset.gear === activeGear);
        });

        const camLabels: Record<CameraMode, string> = {
          chase_far: 'CHASE FAR',
          chase_close: 'CHASE PRO',
          cockpit: 'COCKPIT 1P',
          drone: 'DRONE BIRD',
          curb: 'CURBSIDE',
        };
        document.getElementById('gauge-cam-lbl')!.textContent = camLabels[cameraMode];
      }
    }

    const blinkOn = Math.floor(performance.now() * 0.0025) % 2 === 0;
    const leftBlink = (bus.leftBlinker || bus.hazards) && blinkOn;
    const rightBlink = (bus.rightBlinker || bus.hazards) && blinkOn;
    if (tick % 2 === 0) {
      document.getElementById('ind-left')!.className = leftBlink ? 'on-green' : '';
      document.getElementById('ind-right')!.className = rightBlink ? 'on-green' : '';
      document.getElementById('ind-lights')!.className =
        bus.headlights || bus.highBeams ? 'on-blue' : '';
      document.getElementById('ind-doors')!.className = bus.doorsOpen ? 'on-amber' : '';
      document.getElementById('ind-park')!.className = bus.handbrake ? 'on-amber' : '';

      this.drawSpeedometer(bus, routeState, progress, leftBlink, rightBlink);
    }

    // Render GPS Minimap & optional Full Atlas at ~20 Hz to eliminate 60Hz Canvas 2D shadowBlur CPU bottlenecks
    this.lastBusPos.x = bus.x;
    this.lastBusPos.z = bus.z;
    this.lastAtlasBus = bus;
    this.lastAtlasRouteState = routeState;
    this.lastAtlasTraffic = traffic;
    if (doFullHud) {
      this.drawMinimap(bus, routeState, traffic);
      if (this.atlasOpen) {
        this.drawAtlas(bus, routeState, traffic);
      }
    }
  }

  private drawSpeedometer(
    bus: BusState,
    routeState: ActiveRouteState,
    progress: CareerProgress,
    leftBlink: boolean,
    rightBlink: boolean
  ): void {
    const ctx = this.speedoCtx;
    const W = this.speedoCanvas.width;
    const H = this.speedoCanvas.height;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const rDial = W * 0.455;

    ctx.clearRect(0, 0, W, H);

    // 1. Deep matte-black recessed instrument dial + subtle outer metallic lip
    const faceGrad = ctx.createRadialGradient(cx, cy - 28, 12, cx, cy, rDial);
    faceGrad.addColorStop(0, '#0c1018');
    faceGrad.addColorStop(0.7, '#06080c');
    faceGrad.addColorStop(1, '#020305');
    ctx.fillStyle = faceGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, rDial, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(203, 213, 225, 0.25)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, rDial - 1.5, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Speedometer 0..120 km/h Scale (-120deg..+120deg from straight up)
    const minDeg = -120;
    const maxDeg = 120;
    const maxKmh = 120;

    ctx.save();
    ctx.translate(cx, cy);
    for (let kmh = 0; kmh <= maxKmh; kmh += 4) {
      const angRad = ((minDeg + (kmh / maxKmh) * (maxDeg - minDeg)) * Math.PI) / 180;
      const isMajor = kmh % 20 === 0;
      const rOut = rDial - 12;
      const rIn = isMajor ? rOut - 22 : rOut - 13;
      ctx.strokeStyle = isMajor ? '#ffffff' : 'rgba(241, 245, 249, 0.86)';
      ctx.lineWidth = isMajor ? 5.2 : 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.sin(angRad) * rIn, -Math.cos(angRad) * rIn);
      ctx.lineTo(Math.sin(angRad) * rOut, -Math.cos(angRad) * rOut);
      ctx.stroke();
    }

    // Major speed labels (0, 20, 40, 60, 80, 100, 120)
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let kmh = 0; kmh <= maxKmh; kmh += 20) {
      const angRad = ((minDeg + (kmh / maxKmh) * (maxDeg - minDeg)) * Math.PI) / 180;
      const rTxt = rDial - 54;
      ctx.fillText(String(kmh), Math.sin(angRad) * rTxt, -Math.cos(angRad) * rTxt);
    }

    // "km/h" below 60
    ctx.fillStyle = '#f1f5f9';
    ctx.font = 'bold 21px "Segoe UI", sans-serif';
    ctx.fillText('km/h', 0, -(rDial - 84));
    ctx.restore();

    // 3. Top-Center Headlight High/Low Beam Icon & Left/Right Blinker Arrows
    const hlOn = bus.headlights || bus.highBeams;
    const drawHeadlightTell = (x: number, y: number) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = hlOn ? 'rgba(37, 99, 235, 0.28)' : 'rgba(30, 41, 59, 0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();

      const col = bus.highBeams ? '#38bdf8' : hlOn ? '#3b82f6' : '#334155';
      if (hlOn) {
        ctx.shadowColor = col;
        ctx.shadowBlur = 12;
      }
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      // Lamp D-housing
      ctx.beginPath();
      ctx.arc(-2, 0, 8, Math.PI * 0.5, -Math.PI * 0.5, false);
      ctx.closePath();
      ctx.stroke();
      // 4 beam rays
      for (const ry of [-6, -2, 2, 6]) {
        ctx.beginPath();
        ctx.moveTo(2, ry);
        ctx.lineTo(13, bus.highBeams ? ry : ry + 2.2);
        ctx.stroke();
      }
      ctx.restore();
    };
    drawHeadlightTell(cx, cy - 68);

    const drawTurnArrow = (x: number, y: number, dir: -1 | 1, active: boolean) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = active ? 'rgba(34, 197, 94, 0.22)' : 'rgba(20, 30, 38, 0.55)';
      ctx.beginPath();
      ctx.arc(0, 0, 19, 0, Math.PI * 2);
      ctx.fill();

      const col = active ? '#22c55e' : '#24342d';
      if (active) {
        ctx.shadowColor = '#22c55e';
        ctx.shadowBlur = 14;
      }
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(dir * 12, 0);
      ctx.lineTo(dir * 1, -10);
      ctx.lineTo(dir * 1, -4.5);
      ctx.lineTo(-dir * 11, -4.5);
      ctx.lineTo(-dir * 11, 4.5);
      ctx.lineTo(dir * 1, 4.5);
      ctx.lineTo(dir * 1, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawTurnArrow(cx - 64, cy - 36, -1, leftBlink);
    drawTurnArrow(cx + 64, cy - 36, 1, rightBlink);

    // 4. Right-Center Backlit Blue Digital Odometer / Trip LCD Window
    const lcdX = cx + 62;
    const lcdY = cy + 20;
    const lcdW = 84;
    const lcdH = 38;
    const lcdGrad = ctx.createLinearGradient(lcdX, lcdY, lcdX, lcdY + lcdH);
    lcdGrad.addColorStop(0, '#0f47b8');
    lcdGrad.addColorStop(1, '#092e80');
    ctx.fillStyle = lcdGrad;
    ctx.fillRect(lcdX, lcdY, lcdW, lcdH);
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(lcdX, lcdY, lcdW, lcdH);

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${routeState.distanceDrivenKm.toFixed(1)}km`, lcdX + lcdW - 6, lcdY + 12);
    const totalKm = Math.round(234500 + progress.totalDistanceKm);
    ctx.fillText(`${String(totalKm).padStart(6, '0')}km`, lcdX + lcdW - 6, lcdY + 27);

    // 5. Bottom Sub-Dial: 0..8 x1000 RPM Tachometer
    const rpmCx = cx;
    const rpmCy = cy + 122;
    const rpmR = 92;
    const rpmMinDeg = -105;
    const rpmMaxDeg = 105;

    ctx.save();
    ctx.translate(rpmCx, rpmCy);
    for (let step = 0; step <= 32; step++) {
      const val = step * 0.25;
      const aRad = ((rpmMinDeg + (val / 8) * (rpmMaxDeg - rpmMinDeg)) * Math.PI) / 180;
      const isMaj = step % 4 === 0;
      const rIn = isMaj ? rpmR - 14 : rpmR - 9;
      ctx.strokeStyle = val >= 6.5 ? '#ef4444' : '#ffffff';
      ctx.lineWidth = isMaj ? 3.2 : 2.0;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(Math.sin(aRad) * rIn, -Math.cos(aRad) * rIn);
      ctx.lineTo(Math.sin(aRad) * rpmR, -Math.cos(aRad) * rpmR);
      ctx.stroke();
    }

    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 17px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let n = 0; n <= 8; n++) {
      const aRad = ((rpmMinDeg + (n / 8) * (rpmMaxDeg - rpmMinDeg)) * Math.PI) / 180;
      const rNum = rpmR - 27;
      ctx.fillText(String(n), Math.sin(aRad) * rNum, -Math.cos(aRad) * rNum);
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 15px "Segoe UI", sans-serif';
    ctx.fillText('X1000 rpm', 0, -40);

    // Live RPM Red Needle (0..8 x1000 rpm)
    const displayRpm = bus.engineRunning ? Math.min(7.8, 0.8 + bus.rpm * 5.4) : 0;
    const rpmAng = ((rpmMinDeg + (displayRpm / 8) * (rpmMaxDeg - rpmMinDeg)) * Math.PI) / 180;
    ctx.save();
    ctx.rotate(rpmAng);
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#ff2929';
    ctx.beginPath();
    ctx.moveTo(-4, 8);
    ctx.lineTo(-1.5, -(rpmR - 8));
    ctx.lineTo(1.5, -(rpmR - 8));
    ctx.lineTo(4, 8);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // RPM sub-dial center cap
    ctx.fillStyle = '#1b1e23';
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    // 6. Main Glowing Red Speedometer Needle + Center Sculptural Hub Cap
    const clampedSpeed = Math.max(0, Math.min(maxKmh, bus.speedKmh));
    const spdAng = ((minDeg + (clampedSpeed / maxKmh) * (maxDeg - minDeg)) * Math.PI) / 180;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(spdAng);
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ff2424';
    ctx.beginPath();
    ctx.moveTo(-5.5, 22);
    ctx.lineTo(-2.0, -(rDial - 22));
    ctx.lineTo(2.0, -(rDial - 22));
    ctx.lineTo(5.5, 22);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Center Matte Black Cap with metallic bevel
    const capGrad = ctx.createRadialGradient(cx - 6, cy - 6, 3, cx, cy, 24);
    capGrad.addColorStop(0, '#2a2f38');
    capGrad.addColorStop(0.65, '#12151a');
    capGrad.addColorStop(1, '#050608');
    ctx.fillStyle = capGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, 23, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 7. Curved Instrument Dome Glass Reflection Arc
    const domeGrad = ctx.createLinearGradient(0, cy - rDial, 0, cy + 10);
    domeGrad.addColorStop(0, 'rgba(255, 255, 255, 0.13)');
    domeGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)');
    domeGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = domeGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy - rDial * 0.44, rDial * 0.78, rDial * 0.48, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  public setCityMapData(colliders: BoxCollider[]): void {
    // Use solid architectural footprints for external cities + Grand Metro procedural blocks so buildings never look hollow
    const metroBlocks = colliders.filter(
      (c) =>
        (c.kind === 'building' || c.kind === 'prop') &&
        c.maxX - c.minX >= 4 &&
        c.maxZ - c.minZ >= 4 &&
        c.minX >= -1400 &&
        c.maxX <= 1400 &&
        c.minZ >= -1400 &&
        c.maxZ <= 1400
    );
    const extFootprints = getMultiCityFootprints();
    this.cityBuildings =
      extFootprints.length > 0
        ? [...metroBlocks, ...extFootprints]
        : colliders.filter(
            (c) => (c.kind === 'building' || c.kind === 'prop') && c.maxX - c.minX >= 4 && c.maxZ - c.minZ >= 4
          );
    this.staticAtlasCanvas = null;
  }

  private ensureAtlasStaticCache(): HTMLCanvasElement {
    if (this.staticAtlasCanvas) return this.staticAtlasCanvas;
    const minX = -5400;
    const maxX = 4800;
    const minZ = -3950;
    const maxZ = 3900;
    const cW = 2040;
    const cH = 1570;
    const c = document.createElement('canvas');
    c.width = cW;
    c.height = cH;
    const ctx = c.getContext('2d')!;
    const sx = cW / (maxX - minX);
    const sz = cH / (maxZ - minZ);

    ctx.save();
    ctx.scale(sx, sz);
    ctx.translate(-minX, -minZ);

    // 1. Coastal & Alpine Landmass Bases (Tokyo West, Grand Metro Core + Peninsula, Rio East, Barcelona South, Alps North)
    ctx.fillStyle = '#0e1d30';
    ctx.fillRect(-5150, -1380, 3080, 2860);
    ctx.fillRect(-810, -1200, 1630, 1705);
    ctx.fillRect(-560, 755, 1140, 280);
    ctx.fillRect(1665, -760, 2700, 1600);
    ctx.fillRect(1700, -760, 2200, 2140);
    ctx.fillRect(-1350, 2220, 3020, 1460);
    // Alps Snow Plateau North
    ctx.fillStyle = '#13273d';
    ctx.fillRect(-830, -3770, 2610, 1875);

    // Highland & Lake tints
    ctx.fillStyle = '#143028';
    ctx.beginPath();
    HIGHLAND_ROAD_NODES.forEach((n, i) => (i === 0 ? ctx.moveTo(n.x, n.z) : ctx.lineTo(n.x, n.z)));
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#0c3554';
    ctx.beginPath();
    ctx.arc(-135, -585, 86, 0, Math.PI * 2);
    ctx.fill();

    // 2. Exact polygon road networks across Tokyo, Rio, Barcelona & Alps from compiled navmesh (zero blocky AABB bleed!)
    const navData = getMultiCityNavData();
    if (navData) {
      ctx.fillStyle = '#475569';
      const { floats, count } = navData;
      const batchSize = 4000;
      for (let start = 0; start < count; start += batchSize) {
        const end = Math.min(count, start + batchSize);
        ctx.beginPath();
        for (let i = start; i < end; i++) {
          const o = i * 9;
          const avgY = (floats[o + 1] + floats[o + 4] + floats[o + 7]) / 3;
          if (avgY < -6 || avgY > 400) continue;
          ctx.moveTo(floats[o], floats[o + 2]);
          ctx.lineTo(floats[o + 3], floats[o + 5]);
          ctx.lineTo(floats[o + 6], floats[o + 8]);
          ctx.closePath();
        }
        ctx.fill();
      }
    } else {
      ctx.fillStyle = '#475569';
      for (const rc of getMultiCityRoadCells()) {
        ctx.fillRect(rc.x, rc.z, rc.size + 1, rc.size + 1);
      }
    }

    // 3. Grand Metro Avenues & Intercity Connecting Bridges
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const road of ROAD_SEGMENTS) {
      if (road.isExternalCity) continue;
      ctx.strokeStyle = road.isBridge ? '#64748b' : '#475569';
      ctx.lineWidth = Math.max(road.width, 14);
      ctx.beginPath();
      road.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
      ctx.stroke();
    }

    // 4. Solid Architectural Building Footprints across ALL 5 cities
    for (const b of this.cityBuildings) {
      const h = b.maxY || 24;
      ctx.fillStyle = h > 50 ? '#2b5282' : h > 20 ? '#203c5e' : '#162942';
      ctx.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
    }

    ctx.restore();
    this.staticAtlasCanvas = c;
    return c;
  }

  private drawMinimap(
    bus: BusState,
    routeState: ActiveRouteState,
    traffic: TrafficObstacle[]
  ): void {
    const ctx = this.minimapCtx;
    const rCtx = this.minimapRoadCtx;
    const W = this.minimapCanvas.width;
    const H = this.minimapCanvas.height;
    const cx = W * 0.5;
    const busScreenY = H * 0.81;
    const sinH = Math.sin(bus.heading);
    const cosH = Math.cos(bus.heading);
    const nearDepth = 28;
    const camOffset = 235;
    const fovX = 335;
    const pitchY = 0.90;

    ctx.clearRect(0, 0, W, H);
    rCtx.clearRect(0, 0, W, H);

    // Sync bottom Green/Steel-Blue status strip (Route progress or Hull % on green left, remaining track/fuel on blue right)
    const greenEl = document.getElementById('minimap-route-fill');
    const blueEl = document.getElementById('minimap-fuel-fill');
    if (greenEl && blueEl) {
      let pct = Math.max(12, Math.min(62, Math.round(bus.hull * 0.48)));
      if (routeState.route && routeState.route.stopIds.length > 0) {
        const done = Math.max(1, routeState.currentStopIndex + 1);
        pct = Math.max(20, Math.min(92, Math.round((done / routeState.route.stopIds.length) * 100)));
      }
      greenEl.style.width = `${pct}%`;
      blueEl.style.width = `${100 - pct}%`;
    }

    // Transform world (wx, wz) -> camera space (lat right, depth from camera) & perspective screen (x, y)
    const toCam = (wx: number, wz: number): { lat: number; fwd: number; depth: number } => {
      const dx = wx - bus.x;
      const dz = wz - bus.z;
      const fwd = dx * sinH + dz * cosH;
      const lat = -dx * cosH + dz * sinH;
      return { lat, fwd, depth: camOffset + fwd };
    };

    const projectCam = (lat: number, fwd: number, depth: number): { x: number; y: number; s: number } => {
      const zScale = fovX / Math.max(nearDepth, depth);
      return {
        x: cx + lat * zScale,
        y: busScreenY - fwd * zScale * pitchY,
        s: zScale,
      };
    };

    const projectWorld = (wx: number, wz: number): { x: number; y: number; s: number; depth: number } | null => {
      const c = toCam(wx, wz);
      if (c.depth < nearDepth || c.fwd > 420) return null;
      const p = projectCam(c.lat, c.fwd, c.depth);
      return { x: p.x, y: p.y, s: p.s, depth: c.depth };
    };

    // Draw true tapered perspective ribbon strips cleanly without overlapping round-cap beads
    const drawRibbonStrip = (
      targetCtx: CanvasRenderingContext2D,
      pts: ReadonlyArray<{ x: number; z: number }>,
      halfWidthM: number,
      fillStyle: string,
      glowColor?: string,
      glowBlur = 0
    ): void => {
      if (pts.length < 2) return;
      targetCtx.save();
      targetCtx.fillStyle = fillStyle;
      targetCtx.strokeStyle = fillStyle;
      targetCtx.lineWidth = 0.75;
      if (glowColor && glowBlur > 0) {
        targetCtx.shadowColor = glowColor;
        targetCtx.shadowBlur = glowBlur;
      }

      for (let i = 0; i < pts.length - 1; i++) {
        const dxSeg = pts[i + 1].x - pts[i].x;
        const dzSeg = pts[i + 1].z - pts[i].z;
        const segLen = Math.hypot(dxSeg, dzSeg);
        if (segLen < 0.1) continue;

        const a = toCam(pts[i].x, pts[i].z);
        const b = toCam(pts[i + 1].x, pts[i + 1].z);
        if (a.depth < nearDepth && b.depth < nearDepth) continue;
        if (a.fwd > 420 && b.fwd > 420) continue;
        if (Math.abs(a.lat) > 420 && Math.abs(b.lat) > 420 && Math.sign(a.lat) === Math.sign(b.lat)) continue;

        // World-space perpendicular offset along horizontal XZ plane
        const nx = (-dzSeg / segLen) * halfWidthM;
        const nz = (dxSeg / segLen) * halfWidthM;

        const segSteps = Math.max(1, Math.min(20, Math.ceil(segLen / 22)));
        for (let k = 0; k < segSteps; k++) {
          const t0 = k / segSteps;
          const t1 = (k + 1) / segSteps;
          const x0 = pts[i].x + dxSeg * t0;
          const z0 = pts[i].z + dzSeg * t0;
          const x1 = pts[i].x + dxSeg * t1;
          const z1 = pts[i].z + dzSeg * t1;

          const l0 = toCam(x0 + nx, z0 + nz);
          const r0 = toCam(x0 - nx, z0 - nz);
          const l1 = toCam(x1 + nx, z1 + nz);
          const r1 = toCam(x1 - nx, z1 - nz);
          if (Math.min(l0.depth, r0.depth) < nearDepth || Math.min(l1.depth, r1.depth) < nearDepth) {
            if (Math.max(l0.depth, r0.depth, l1.depth, r1.depth) < nearDepth) continue;
          }
          if (Math.min(l0.fwd, l1.fwd) > 420) continue;

          const qL0 = projectCam(l0.lat, l0.fwd, Math.max(nearDepth, l0.depth));
          const qR0 = projectCam(r0.lat, r0.fwd, Math.max(nearDepth, r0.depth));
          const qR1 = projectCam(r1.lat, r1.fwd, Math.max(nearDepth, r1.depth));
          const qL1 = projectCam(l1.lat, l1.fwd, Math.max(nearDepth, l1.depth));

          if (
            Math.max(qL0.x, qR0.x, qR1.x, qL1.x) < -40 ||
            Math.min(qL0.x, qR0.x, qR1.x, qL1.x) > W + 40
          ) {
            continue;
          }
          targetCtx.beginPath();
          targetCtx.moveTo(qL0.x, qL0.y);
          targetCtx.lineTo(qR0.x, qR0.y);
          targetCtx.lineTo(qR1.x, qR1.y);
          targetCtx.lineTo(qL1.x, qL1.y);
          targetCtx.closePath();
          targetCtx.fill();
          targetCtx.stroke();
        }
      }
      targetCtx.restore();
    };

    // 1. Render Unified Frosted Translucent Road & Block Sheet on Offscreen Buffer (Alpha 1.0 = ZERO joint overlap blobs!)
    const cullR = 400;
    rCtx.fillStyle = '#0c1524';
    for (const b of this.cityBuildings) {
      if (
        b.maxX < bus.x - cullR ||
        b.minX > bus.x + cullR ||
        b.maxZ < bus.z - cullR ||
        b.minZ > bus.z + cullR
      ) {
        continue;
      }
      const p0 = projectWorld(b.minX, b.minZ);
      const p1 = projectWorld(b.maxX, b.minZ);
      const p2 = projectWorld(b.maxX, b.maxZ);
      const p3 = projectWorld(b.minX, b.maxZ);
      if (!p0 || !p1 || !p2 || !p3) continue;
      rCtx.beginPath();
      rCtx.moveTo(p0.x, p0.y);
      rCtx.lineTo(p1.x, p1.y);
      rCtx.lineTo(p2.x, p2.y);
      rCtx.lineTo(p3.x, p3.y);
      rCtx.closePath();
      rCtx.fill();
    }

    // Road outer subtle shadow casing + navmesh cell fill + avenue decks in seamless unified passes
    for (const road of ROAD_SEGMENTS) {
      if (road.isExternalCity) continue;
      drawRibbonStrip(rCtx, road.points, road.width * 0.56, '#101a2c');
    }

    const nearbyNavRoads = queryNearbyRoadCells(bus.x, bus.z, cullR);
    if (nearbyNavRoads.length > 0) {
      rCtx.fillStyle = '#cbd8e6';
      for (const rc of nearbyNavRoads) {
        if (rc.x + rc.size < bus.x - cullR || rc.x > bus.x + cullR) continue;
        if (rc.z + rc.size < bus.z - cullR || rc.z > bus.z + cullR) continue;
        const pad = 1.0;
        const q0 = projectWorld(rc.x - pad, rc.z - pad);
        const q1 = projectWorld(rc.x + rc.size + pad, rc.z - pad);
        const q2 = projectWorld(rc.x + rc.size + pad, rc.z + rc.size + pad);
        const q3 = projectWorld(rc.x - pad, rc.z + rc.size + pad);
        if (!q0 || !q1 || !q2 || !q3) continue;
        rCtx.beginPath();
        rCtx.moveTo(q0.x, q0.y);
        rCtx.lineTo(q1.x, q1.y);
        rCtx.lineTo(q2.x, q2.y);
        rCtx.lineTo(q3.x, q3.y);
        rCtx.closePath();
        rCtx.fill();
      }
    }

    for (const road of ROAD_SEGMENTS) {
      if (road.isExternalCity) continue;
      drawRibbonStrip(rCtx, road.points, road.width * 0.42, road.isBridge ? '#e2e8f0' : '#d5e0ec');
    }

    // Composite the seamless frosted-glass map onto the main transparent canvas
    ctx.save();
    ctx.globalAlpha = 0.44;
    ctx.drawImage(this.minimapRoadCanvas, 0, 0);
    ctx.restore();

    // 2. Electric Cyan-Blue Active GPS Route Ribbon (zero expensive Skia shadowBlur pass!)
    if (routeState.route) {
      drawRibbonStrip(ctx, routeState.route.waypoints, 6.2, 'rgba(56, 189, 248, 0.28)');
      drawRibbonStrip(ctx, routeState.route.waypoints, 4.4, '#0284c7');
      drawRibbonStrip(ctx, routeState.route.waypoints, 2.8, '#22d3ee');
      drawRibbonStrip(ctx, routeState.route.waypoints, 1.2, '#bae6fd');
    }

    // 3. Nearby Traffic Vehicle Dots
    for (const car of traffic) {
      const p = projectWorld(car.x, car.z);
      if (!p || p.x < 14 || p.x > W - 14 || p.y < 14 || p.y > H - 10) continue;
      ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(2, 3.6 * p.s * 0.65), 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Soft Horizon & Side-Edge Alpha Feather Mask (makes map dissolve seamlessly with NO hard box!)
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const vFade = ctx.createLinearGradient(0, 0, 0, H);
    vFade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vFade.addColorStop(0.24, 'rgba(0, 0, 0, 0.88)');
    vFade.addColorStop(0.88, 'rgba(0, 0, 0, 1)');
    vFade.addColorStop(1, 'rgba(0, 0, 0, 0.96)');
    ctx.fillStyle = vFade;
    ctx.fillRect(0, 0, W, H);

    const hFade = ctx.createLinearGradient(0, 0, W, 0);
    hFade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    hFade.addColorStop(0.14, 'rgba(0, 0, 0, 0.92)');
    hFade.addColorStop(0.86, 'rgba(0, 0, 0, 0.92)');
    hFade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = hFade;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // 6. Crisp Unclipped Upright Icons: Bus Stops, Repair Depot, Destination Red Dot + Blue Pin, Player Chevron
    const drawPinMarker = (px: number, py: number, primary: string, isDest: boolean) => {
      ctx.save();
      ctx.translate(px, py);
      if (isDest) {
        // Red destination ground dot
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 10;
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Upright Blue teardrop pin badge slightly right/above (just like ref image!)
        ctx.translate(10, -10);
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 8;
        ctx.fillStyle = primary;
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, -4, 6.2, Math.PI * 0.85, Math.PI * 0.15, false);
        ctx.lineTo(0, 6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, -4, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = primary;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    };

    for (const s of BUS_STOPS) {
      if (routeState.nextStop?.id === s.id) continue;
      const p = projectWorld(s.x, s.z);
      if (!p || p.x < 34 || p.x > W - 34 || p.y < 32 || p.y > H - 18) continue;
      drawPinMarker(p.x, p.y, '#38bdf8', false);
    }

    const depotP = projectWorld(DEPOT_REPAIR_ZONE.x, DEPOT_REPAIR_ZONE.z);
    if (depotP && depotP.x > 30 && depotP.x < W - 30 && depotP.y > 28 && depotP.y < H - 16) {
      drawPinMarker(depotP.x, depotP.y, '#10b981', false);
    }

    for (const gs of GAS_STATIONS) {
      const gp = projectWorld(gs.bayWorldX, gs.bayWorldZ);
      if (gp && gp.x > 28 && gp.x < W - 28 && gp.y > 26 && gp.y < H - 16) {
        drawPinMarker(gp.x, gp.y, '#2563eb', false);
      }
    }

    if (routeState.nextStop) {
      let targetP = projectWorld(routeState.nextStop.x, routeState.nextStop.z);
      if (!targetP || targetP.y < 34 || targetP.x < 40 || targetP.x > W - 40) {
        // Clamp horizon bearing cleanly inside upper map margin so target pin never disappears
        const c = toCam(routeState.nextStop.x, routeState.nextStop.z);
        const ang = Math.atan2(c.lat, Math.max(20, c.fwd));
        const tx = Math.max(54, Math.min(W - 54, cx + Math.sin(ang) * (W * 0.34)));
        const ty = c.fwd < 0 ? H * 0.62 : Math.max(36, Math.min(H * 0.36, 46 + (1 - Math.cos(ang)) * 34));
        targetP = { x: tx, y: ty, s: 0.7, depth: 300 };
      }
      drawPinMarker(targetP.x, targetP.y, '#38bdf8', true);
    }

    // 7. Signature Electric-Blue Player Chevron with Bold White Outline
    ctx.save();
    ctx.translate(cx, busScreenY);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#0ea5e9';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -19);
    ctx.lineTo(15, 13);
    ctx.lineTo(0, 5);
    ctx.lineTo(-15, 13);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Inner bright cyan facet highlight
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(0, 3);
    ctx.lineTo(-11, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawAtlas(
    bus: BusState,
    routeState: ActiveRouteState,
    traffic: TrafficObstacle[]
  ): void {
    const ctx = this.atlasCtx;
    const W = this.atlasCanvas.width;
    const H = this.atlasCanvas.height;

    ctx.fillStyle = '#071422';
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.translate(W * 0.5, H * 0.5);
    ctx.scale(this.atlasZoom, this.atlasZoom);
    ctx.translate(-this.atlasPanX, -this.atlasPanZ);

    // Pre-rendered 5-City Open World base (Tokyo, Grand Metro, Rio, Barcelona, Alps)
    const staticMap = this.ensureAtlasStaticCache();
    ctx.drawImage(staticMap, -5400, -3950, 10200, 7850);

    const viewHalfW = (W * 0.55) / this.atlasZoom;
    const viewHalfH = (H * 0.55) / this.atlasZoom;
    const minVX = this.atlasPanX - viewHalfW;
    const maxVX = this.atlasPanX + viewHalfW;
    const minVZ = this.atlasPanZ - viewHalfH;
    const maxVZ = this.atlasPanZ + viewHalfH;

    // High-zoom crisp vector street & building overlay when zoomed into a single city
    if (this.atlasZoom >= 0.18) {
      const roadCells = queryNearbyRoadCells(this.atlasPanX, this.atlasPanZ, Math.max(viewHalfW, viewHalfH) + 60);
      ctx.fillStyle = '#475569';
      for (const rc of roadCells) {
        if (rc.x + rc.size < minVX || rc.x > maxVX || rc.z + rc.size < minVZ || rc.z > maxVZ) continue;
        ctx.fillRect(rc.x, rc.z, rc.size + 0.5, rc.size + 0.5);
      }
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const minRoadLine = Math.max(12, 2.2 / this.atlasZoom);
      for (const road of ROAD_SEGMENTS) {
        if (road.isExternalCity) continue;
        ctx.strokeStyle = road.isBridge ? '#64748b' : '#475569';
        ctx.lineWidth = Math.max(road.width, minRoadLine);
        ctx.beginPath();
        road.points.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)));
        ctx.stroke();
      }
      for (const b of this.cityBuildings) {
        if (b.maxX < minVX || b.minX > maxVX || b.maxZ < minVZ || b.minZ > maxVZ) continue;
        ctx.fillStyle = (b.maxY || 24) > 50 ? '#2b5282' : '#1b314d';
        ctx.fillRect(b.minX, b.minZ, b.maxX - b.minX, b.maxZ - b.minZ);
      }
    }

    // Active Route Highlight
    if (routeState.route) {
      ctx.strokeStyle = routeState.route.color;
      ctx.lineWidth = Math.max(11, 3.2 / this.atlasZoom);
      ctx.beginPath();
      routeState.route.waypoints.forEach((p, idx) =>
        idx === 0 ? ctx.moveTo(p.x, p.z) : ctx.lineTo(p.x, p.z)
      );
      ctx.stroke();
    }

    // District / City Titles (clean non-overlapping global city banners at All-Cities zoom!)
    const distPx = Math.round(Math.min(240, Math.max(24, 15 / this.atlasZoom)));
    const stopPx = Math.round(Math.min(130, Math.max(16, 10 / this.atlasZoom)));
    const markerScale = Math.max(1, 0.22 / this.atlasZoom);

    ctx.textAlign = 'center';
    if (this.atlasZoom < 0.14) {
      ctx.font = `900 ${distPx}px sans-serif`;
      for (const [title, tx, tz, col] of [
        ['TOKYO BAY · SHUTO', -3550, -1480, '#fda4af'],
        ['ALPS SNOW VILLAGE & SUMMIT', 520, -3840, '#e0f2fe'],
        ['GRAND METRO CENTER', 0, -1290, '#7dd3fc'],
        ['RIO DE JANEIRO COAST', 3050, -900, '#fde047'],
        ['BARCELONA SAGRADA & PORT', 250, 2090, '#93c5fd'],
      ] as const) {
        ctx.fillStyle = col;
        ctx.fillText(title, tx, tz);
      }
    } else {
      for (const d of DISTRICTS) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.45)';
        ctx.font = `900 ${distPx}px sans-serif`;
        ctx.fillText(d.name.toUpperCase(), d.center.x, d.center.z);
      }
    }

    // Bus Depot
    ctx.fillStyle = '#10b981';
    ctx.beginPath();
    ctx.arc(DEPOT_REPAIR_ZONE.x, DEPOT_REPAIR_ZONE.z, 14 * markerScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a7f3d0';
    ctx.font = `bold ${stopPx}px sans-serif`;
    ctx.fillText('REPAIR DEPOT', DEPOT_REPAIR_ZONE.x, DEPOT_REPAIR_ZONE.z - 18 * markerScale);

    // Al-Drees Fuel & Plaza Service Stations across the map
    for (const gs of GAS_STATIONS) {
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.arc(gs.bayWorldX, gs.bayWorldZ, 13 * markerScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.5 * markerScale;
      ctx.stroke();
      if (this.atlasZoom > 0.12) {
        ctx.fillStyle = '#93c5fd';
        ctx.font = `bold ${Math.round(stopPx * 0.92)}px sans-serif`;
        ctx.fillText(`FUEL · ${gs.name}`, gs.bayWorldX, gs.bayWorldZ - 17 * markerScale);
      }
    }

    // Bus Stops
    for (const s of BUS_STOPS) {
      const isNext = routeState.nextStop?.id === s.id;
      ctx.fillStyle = isNext ? '#22c55e' : '#fbbf24';
      ctx.beginPath();
      ctx.arc(s.x, s.z, (isNext ? 16 : 10) * markerScale, 0, Math.PI * 2);
      ctx.fill();
      if (this.atlasZoom > 0.14 || isNext) {
        ctx.fillStyle = isNext ? '#86efac' : '#f8fafc';
        ctx.font = `bold ${stopPx}px sans-serif`;
        ctx.fillText(s.name, s.x, s.z - 15 * markerScale);
      }
    }

    // Traffic
    ctx.fillStyle = '#94a3b8';
    const carSz = 6 * markerScale;
    for (const car of traffic) {
      ctx.fillRect(car.x - carSz * 0.5, car.z - carSz * 0.5, carSz, carSz);
    }

    // Player Bus Arrow (World space: forward is (sinH, cosH))
    ctx.save();
    ctx.translate(bus.x, bus.z);
    ctx.rotate(-bus.heading + Math.PI);
    ctx.scale(markerScale, markerScale);
    ctx.fillStyle = '#38bdf8';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(16, 18);
    ctx.lineTo(0, 10);
    ctx.lineTo(-16, 18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }
}
