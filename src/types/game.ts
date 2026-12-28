export type BusId =
  | 'scania_touring'
  | 'o405'
  | 'volgren_translink'
  | 'volgren_brisbane'
  | 'volgren_cityglider_blue'
  | 'volgren_cityglider_maroon'
  | 'volgren_cityglider_pride'
  | 'volgren_ptv'
  | 'volgren_tfnsw'
  | 'volgren_transperth'
  | 'volgren_adlmet'
  | 'volgren_stationlink'
  | 'volgren_blank';

export type TimeOfDay = 'morning' | 'noon' | 'sunset' | 'night' | 'cycle';

export type WeatherMode = 'clear' | 'overcast' | 'rain';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export type CameraMode = 'chase_far' | 'chase_close' | 'cockpit' | 'drone' | 'curb';

export type GearMode = 'P' | 'R' | 'N' | 'D';

export type DistrictId =
  | 'downtown'
  | 'oldtown'
  | 'central_park'
  | 'harbor'
  | 'suburbs'
  | 'highlands'
  | 'tokyo'
  | 'rio'
  | 'barcelona'
  | 'alps';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BusLivery {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  price: number;
}

export interface BusModelSpec {
  id: BusId;
  name: string;
  subtitle: string;
  description: string;
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  frontOverhang: number;
  rearOverhang: number;
  wheelRadius: number;
  maxSpeedKmh: number;
  enginePower: number;
  brakeForce: number;
  maxSteerAngle: number;
  capacity: number;
  mass: number;
  isElectric: boolean;
  defaultLiveryId: string;
}

export interface BusStopDef {
  id: string;
  name: string;
  district: DistrictId;
  x: number;
  z: number;
  heading: number; // Direction bus should face when docked (radians, 0 = +Z or aligned with road tangent)
  bayLength: number;
  bayWidth: number;
  waitingBase: number;
  roadY?: number;
}

export interface RouteDef {
  id: string;
  code: string;
  name: string;
  difficulty: 'Easy' | 'Medium' | 'Master';
  description: string;
  color: string;
  stopIds: string[];
  waypoints: Vec2[];
  estimatedKm: number;
  rewardCash: number;
  rewardXp: number;
}

export interface DistrictDef {
  id: DistrictId;
  name: string;
  tagline: string;
  center: Vec2;
  radius: number;
  color: string;
}

export interface RoadSegmentDef {
  id: string;
  name: string;
  points: Vec2[];
  width: number; // Total asphalt width
  lanes: number; // Total lanes (even: half each direction)
  speedLimitKmh: number;
  hasSidewalks: boolean;
  isBridge?: boolean;
  isMountain?: boolean;
  isExternalCity?: boolean;
}

export interface IntersectionDef {
  id: string;
  x: number;
  z: number;
  size: number;
  hasTrafficLight: boolean;
  phaseOffset: number;
}

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
  kind: 'building' | 'prop' | 'barrier' | 'pillar';
}

export interface GameSettings {
  quality: GraphicsQuality;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  trafficDensity: 'low' | 'medium' | 'high';
  masterVolume: number;
  muted: boolean;
  strictRules: boolean;
  showControlsHint: boolean;
}

export interface CareerProgress {
  cash: number;
  xp: number;
  level: number;
  totalDistanceKm: number;
  totalPassengers: number;
  completedRoutes: Record<string, { bestGrade: string; completions: number; bestTimeSec: number }>;
  unlockedLiveries: string[];
  selectedBus: BusId;
  selectedLivery: string;
}

export interface BusState {
  x: number;
  y: number;
  z: number;
  heading: number; // radians, 0 = facing +Z, +PI/2 = +X
  pitch: number;
  roll: number;
  speedMs: number; // signed forward speed in m/s
  speedKmh: number; // absolute speed in km/h
  rpm: number; // 0..1 normalized
  steerAngle: number; // radians
  wheelSpin: number;
  gear: GearMode;
  engineRunning: boolean;
  throttle: number; // 0..1
  brake: number; // 0..1
  handbrake: boolean;
  doorsOpen: boolean;
  doorProgress: number; // 0..1
  headlights: boolean;
  highBeams: boolean;
  interiorLights: boolean;
  leftBlinker: boolean;
  rightBlinker: boolean;
  hazards: boolean;
  wipersOn: boolean;
  wiperPhase: number;
  cruiseControlKmh: number | null;
  fuel: number; // 0..100
  hull: number; // 0..100
  passengersOnboard: number;
  hornActive: boolean;
  isGrounded: boolean;
  inDepotZone: boolean;
  activeFuelStation?: string;
}

export interface ActiveRouteState {
  mode: 'route' | 'freeroam';
  route: RouteDef | null;
  currentStopIndex: number;
  nextStop: BusStopDef | null;
  stopsCompleted: number;
  dockState: 'approaching' | 'in_zone' | 'boarding' | 'depart_ready';
  boardingProgress: number; // 0..1
  boardingTarget: number;
  alightingCount: number;
  alignmentScore: number; // 0..100
  elapsedSec: number;
  distanceDrivenKm: number;
  passengersServed: number;
  cashEarned: number;
  satisfaction: number; // 0..100
  violations: number;
  perfectStops: number;
  completed: boolean;
}

export interface ToastMessage {
  id: number;
  text: string;
  subtext?: string;
  type: 'info' | 'success' | 'warning' | 'danger';
}
