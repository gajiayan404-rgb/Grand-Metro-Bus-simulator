import type {
  BusStopDef,
  IntersectionDef,
  RoadSegmentDef,
  RouteDef,
  Vec2,
} from '../types/game';
import { getSurfaceHeight, HIGHLAND_ROAD_NODES, pointToSegmentDistSq } from './elevation';
import {
  ALPS_GATE,
  ALPS_LOOP_POINTS,
  ALPS_SPUR_POINTS,
  BARCELONA_GATE,
  BARCELONA_LOOP_POINTS,
  RIO_GATE,
  RIO_LOOP_POINTS,
  TOKYO_GATE,
  TOKYO_LOOP_POINTS,
} from './multiCityPaths';

export const ROAD_SEGMENTS: RoadSegmentDef[] = [
  // Primary North-South Boulevards
  {
    id: 'central_ave',
    name: 'Grand Metro Avenue',
    points: [
      { x: 0, z: -500 },
      { x: 0, z: 390 },
    ],
    width: 16,
    lanes: 4,
    speedLimitKmh: 60,
    hasSidewalks: true,
  },
  {
    id: 'harbor_bridge_span',
    name: 'Harbor Suspension Bridge',
    points: [
      { x: 0, z: 390 },
      { x: 0, z: 860 },
    ],
    width: 15,
    lanes: 4,
    speedLimitKmh: 75,
    hasSidewalks: false,
    isBridge: true,
  },
  {
    id: 'central_south_pier',
    name: 'Marina Pier Causeway',
    points: [
      { x: 0, z: 860 },
      { x: 0, z: 960 },
    ],
    width: 16,
    lanes: 4,
    speedLimitKmh: 50,
    hasSidewalks: true,
  },
  {
    id: 'west_blvd',
    name: 'Heritage Boulevard',
    points: [
      { x: -400, z: -500 },
      { x: -400, z: 360 },
    ],
    width: 14,
    lanes: 2,
    speedLimitKmh: 55,
    hasSidewalks: true,
  },
  {
    id: 'east_blvd',
    name: 'Sunrise Tech Parkway',
    points: [
      { x: 420, z: -340 },
      { x: 420, z: 445 },
    ],
    width: 15,
    lanes: 4,
    speedLimitKmh: 65,
    hasSidewalks: true,
  },
  {
    id: 'east_bridge_span',
    name: 'East Harbor Causeway',
    points: [
      { x: 420, z: 445 },
      { x: 420, z: 815 },
    ],
    width: 14,
    lanes: 2,
    speedLimitKmh: 70,
    hasSidewalks: false,
    isBridge: true,
  },
  {
    id: 'east_harbor_link',
    name: 'Marina East Link',
    points: [
      { x: 420, z: 815 },
      { x: 420, z: 920 },
    ],
    width: 14,
    lanes: 2,
    speedLimitKmh: 55,
    hasSidewalks: true,
  },

  // Primary East-West Avenues
  {
    id: 'metro_main_st',
    name: 'Metro Main Street',
    points: [
      { x: -760, z: 0 },
      { x: 780, z: 0 },
    ],
    width: 16,
    lanes: 4,
    speedLimitKmh: 55,
    hasSidewalks: true,
  },
  {
    id: 'north_park_ave',
    name: 'University & Park Avenue',
    points: [
      { x: -760, z: -340 },
      { x: 420, z: -340 },
    ],
    width: 14,
    lanes: 2,
    speedLimitKmh: 55,
    hasSidewalks: true,
  },
  {
    id: 'waterfront_dr',
    name: 'Waterfront Boulevard',
    points: [
      { x: -760, z: 360 },
      { x: 780, z: 360 },
    ],
    width: 15,
    lanes: 4,
    speedLimitKmh: 60,
    hasSidewalks: true,
  },
  {
    id: 'coastal_promenade',
    name: 'Coastal Promenade',
    points: [
      { x: -500, z: 920 },
      { x: 420, z: 920 },
    ],
    width: 14,
    lanes: 2,
    speedLimitKmh: 50,
    hasSidewalks: true,
  },
  {
    id: 'lighthouse_spur',
    name: 'Lighthouse Point Road',
    points: [
      { x: -420, z: 920 },
      { x: -500, z: 970 },
    ],
    width: 12,
    lanes: 2,
    speedLimitKmh: 40,
    hasSidewalks: true,
  },

  // Outer Old Town & Suburban Loops
  {
    id: 'oldtown_west_rd',
    name: 'Old Town Arcade Road',
    points: [
      { x: -760, z: -340 },
      { x: -760, z: 360 },
    ],
    width: 13,
    lanes: 2,
    speedLimitKmh: 45,
    hasSidewalks: true,
  },
  {
    id: 'suburb_east_rd',
    name: 'Sunrise Residential Loop',
    points: [
      { x: 780, z: -180 },
      { x: 780, z: 360 },
    ],
    width: 13,
    lanes: 2,
    speedLimitKmh: 50,
    hasSidewalks: true,
  },
  {
    id: 'suburb_connector_n',
    name: 'Depot Access Road',
    points: [
      { x: 420, z: -180 },
      { x: 780, z: -180 },
    ],
    width: 13,
    lanes: 2,
    speedLimitKmh: 50,
    hasSidewalks: true,
  },

  // Emerald Central Park Scenic Ring
  {
    id: 'park_north_ring',
    name: 'Emerald Lake Parkway',
    points: [
      { x: -400, z: -500 },
      { x: -340, z: -680 },
      { x: -135, z: -740 },
      { x: 0, z: -708.6 },
      { x: 80, z: -690 },
      { x: 180, z: -540 },
      { x: 180, z: -340 },
    ],
    width: 13,
    lanes: 2,
    speedLimitKmh: 50,
    hasSidewalks: true,
  },
  {
    id: 'north_alps_parkway',
    name: 'North Alpine Parkway',
    points: [
      { x: 0, z: -500 },
      { x: 0, z: -708.6 },
      { x: 0, z: -960 },
    ],
    width: 15,
    lanes: 4,
    speedLimitKmh: 70,
    hasSidewalks: true,
  },
  {
    id: 'park_cross_south',
    name: 'Campus Plaza Drive',
    points: [
      { x: -400, z: -500 },
      { x: 0, z: -500 },
      { x: 180, z: -500 },
    ],
    width: 13,
    lanes: 2,
    speedLimitKmh: 45,
    hasSidewalks: true,
  },

  // Highland Ridge Mountain Switchback
  {
    id: 'highland_ridge_rd',
    name: 'Highland Ridge Scenic Highway',
    points: HIGHLAND_ROAD_NODES.map((n) => ({ x: n.x, z: n.z })),
    width: 13,
    lanes: 2,
    speedLimitKmh: 55,
    hasSidewalks: false,
    isMountain: true,
  },

  // Intercity Highway Suspension Bridges Connecting Tokyo Bay & Rio Coast
  {
    id: 'west_intercity_bridge',
    name: 'Tokyo Bay Skyway Expressway',
    points: [
      TOKYO_GATE,
      { x: -760, z: 0 },
    ],
    width: 16,
    lanes: 4,
    speedLimitKmh: 95,
    hasSidewalks: false,
    isBridge: true,
  },
  {
    id: 'east_intercity_bridge',
    name: 'Rio Coastal Expressway Bridge',
    points: [
      { x: 780, z: 0 },
      RIO_GATE,
    ],
    width: 16,
    lanes: 4,
    speedLimitKmh: 95,
    hasSidewalks: false,
    isBridge: true,
  },
  {
    id: 'barcelona_intercity_bridge',
    name: 'Mediterranean Barcelona Skyway Bridge',
    points: [
      { x: 0, z: 960 },
      { x: 0, z: 1600 },
      BARCELONA_GATE,
    ],
    width: 16,
    lanes: 4,
    speedLimitKmh: 95,
    hasSidewalks: false,
    isBridge: true,
  },
  {
    id: 'alps_intercity_bridge',
    name: 'North Alpine Suspension Viaduct',
    points: [
      { x: 0, z: -960 },
      { x: 0, z: -1650 },
      ALPS_GATE,
    ],
    width: 16,
    lanes: 4,
    speedLimitKmh: 95,
    hasSidewalks: false,
    isBridge: true,
  },

  // External Connected Cities (rendered via GLB geometry; used for GPS/Atlas/Traffic/Recovery)
  {
    id: 'tokyo_shuto_loop',
    name: 'Tokyo Bay & Shuto Expressway',
    points: TOKYO_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
    width: 16,
    lanes: 4,
    speedLimitKmh: 75,
    hasSidewalks: false,
    isExternalCity: true,
  },
  {
    id: 'rio_coastal_loop',
    name: 'Rio Copacabana & Candelaria Avenue',
    points: RIO_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
    width: 16,
    lanes: 4,
    speedLimitKmh: 75,
    hasSidewalks: false,
    isExternalCity: true,
  },
  {
    id: 'barcelona_coastal_loop',
    name: 'Barcelona Sagrada & Port Vell Circuit',
    points: BARCELONA_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
    width: 16,
    lanes: 4,
    speedLimitKmh: 75,
    hasSidewalks: false,
    isExternalCity: true,
  },
  {
    id: 'alps_spur_link',
    name: 'Alps Glacier Valley Approach',
    points: ALPS_SPUR_POINTS.map((p) => ({ x: p.x, z: p.z })),
    width: 16,
    lanes: 4,
    speedLimitKmh: 75,
    hasSidewalks: false,
    isExternalCity: true,
  },
  {
    id: 'alps_mountain_loop',
    name: 'Alps Snow Village & Summit Circuit',
    points: ALPS_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
    width: 16,
    lanes: 4,
    speedLimitKmh: 70,
    hasSidewalks: false,
    isExternalCity: true,
  },
];

export const INTERSECTIONS: IntersectionDef[] = [
  { id: 'int_center', x: 0, z: 0, size: 18, hasTrafficLight: true, phaseOffset: 0 },
  { id: 'int_west_main', x: -400, z: 0, size: 17, hasTrafficLight: true, phaseOffset: 3 },
  { id: 'int_east_main', x: 420, z: 0, size: 18, hasTrafficLight: true, phaseOffset: 6 },
  { id: 'int_north_center', x: 0, z: -340, size: 17, hasTrafficLight: true, phaseOffset: 4 },
  { id: 'int_north_west', x: -400, z: -340, size: 16, hasTrafficLight: true, phaseOffset: 1 },
  { id: 'int_north_east', x: 420, z: -340, size: 17, hasTrafficLight: true, phaseOffset: 5 },
  { id: 'int_water_center', x: 0, z: 360, size: 18, hasTrafficLight: true, phaseOffset: 2 },
  { id: 'int_water_west', x: -400, z: 360, size: 17, hasTrafficLight: true, phaseOffset: 7 },
  { id: 'int_water_east', x: 420, z: 360, size: 18, hasTrafficLight: true, phaseOffset: 0 },
  { id: 'int_oldtown_nw', x: -760, z: -340, size: 15, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_oldtown_mid', x: -760, z: 0, size: 16, hasTrafficLight: true, phaseOffset: 2 },
  { id: 'int_oldtown_sw', x: -760, z: 360, size: 15, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_suburb_mid', x: 780, z: 0, size: 16, hasTrafficLight: true, phaseOffset: 4 },
  { id: 'int_suburb_se', x: 780, z: 360, size: 15, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_suburb_ne', x: 780, z: -180, size: 15, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_depot_turn', x: 420, z: -180, size: 16, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_marina_center', x: 0, z: 920, size: 17, hasTrafficLight: true, phaseOffset: 3 },
  { id: 'int_marina_east', x: 420, z: 920, size: 16, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_park_south', x: 0, z: -500, size: 16, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_park_north', x: 0, z: -708.6, size: 15, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_park_west', x: -400, z: -500, size: 15, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_highland_west', x: 180, z: -340, size: 15, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_tokyo_gate', x: TOKYO_GATE.x, z: TOKYO_GATE.z, size: 18, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_rio_gate', x: RIO_GATE.x, z: RIO_GATE.z, size: 18, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_barcelona_gate', x: BARCELONA_GATE.x, z: BARCELONA_GATE.z, size: 18, hasTrafficLight: false, phaseOffset: 0 },
  { id: 'int_alps_gate', x: ALPS_GATE.x, z: ALPS_GATE.z, size: 18, hasTrafficLight: false, phaseOffset: 0 },
];

// Bus stops placed neatly curbside on the right-hand lane side of roads
// heading: 0 = +Z, PI/2 = +X, PI = -Z, -PI/2 = -X
export const BUS_STOPS: BusStopDef[] = [
  {
    id: 'stop_central_hub',
    name: 'Central Metro Bus Depot',
    district: 'downtown',
    x: -10.6,
    z: 74,
    heading: 0,
    bayLength: 20,
    bayWidth: 5.0,
    waitingBase: 9,
  },
  {
    id: 'stop_skyline_plaza',
    name: 'Skyline Financial Plaza',
    district: 'downtown',
    x: 68,
    z: 6.0,
    heading: Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
  },
  {
    id: 'stop_oldtown_clock',
    name: 'Old Town Clocktower',
    district: 'oldtown',
    x: -545,
    z: -6.0,
    heading: -Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
  },
  {
    id: 'stop_market_arcade',
    name: 'Heritage Market Square',
    district: 'oldtown',
    x: -764.8,
    z: 145,
    heading: 0,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 5,
  },
  {
    id: 'stop_university_gate',
    name: 'Metro University Gate',
    district: 'central_park',
    x: -220,
    z: -345.5,
    heading: -Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 8,
  },
  {
    id: 'stop_emerald_lake',
    name: 'Emerald Lake Pavilion',
    district: 'central_park',
    x: -135,
    z: -734.5,
    heading: Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 5,
  },
  {
    id: 'stop_tech_depot',
    name: 'Sunrise Tech & Bus Depot',
    district: 'suburbs',
    x: 610,
    z: -184.8,
    heading: -Math.PI / 2,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 5,
  },
  {
    id: 'stop_suburb_commons',
    name: 'Sunrise Commons Mall',
    district: 'suburbs',
    x: 774.5,
    z: 165,
    heading: 0,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
  },
  {
    id: 'stop_waterfront_west',
    name: 'Bayfront Ferris Wheel',
    district: 'harbor',
    x: -210,
    z: 366.0,
    heading: Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 7,
  },
  {
    id: 'stop_marina_pier',
    name: 'Harbor Marina Pier',
    district: 'harbor',
    x: 150,
    z: 925.5,
    heading: Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
  },
  {
    id: 'stop_lighthouse',
    name: 'Coastal Lighthouse Point',
    district: 'harbor',
    x: -365,
    z: 914.5,
    heading: -Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 4,
  },
  {
    id: 'stop_highland_vista',
    name: 'Highland Summit Overlook',
    district: 'highlands',
    x: 610,
    z: -869.5,
    heading: -Math.PI / 2,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 5,
  },
  // Tokyo Bay Stops (verified open-sky chase camera & zero overpass occlusion)
  {
    id: 'stop_tokyo_shuto',
    name: 'Tokyo Bay Shuto Terminal',
    district: 'tokyo',
    x: -2767.0,
    z: -595.8,
    heading: -2.432,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 8,
    roadY: 0.0,
  },
  {
    id: 'stop_tokyo_minato',
    name: 'Minato Harbor Promenade',
    district: 'tokyo',
    x: -4181.2,
    z: 12.2,
    heading: 1.272,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
    roadY: 0.01,
  },
  {
    id: 'stop_tokyo_shibuya',
    name: 'Tokyo Shibuya Neon Plaza',
    district: 'tokyo',
    x: -3190.4,
    z: 454.5,
    heading: 2.064,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 7,
    roadY: 0.01,
  },
  // Rio de Janeiro Stops (placed on dense city beachfront & skyscraper avenues with 0 colliders)
  {
    id: 'stop_rio_copacabana',
    name: 'Copacabana Beach Promenade',
    district: 'rio',
    x: 4140.7,
    z: -454.7,
    heading: -2.188,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 8,
    roadY: -0.18,
  },
  {
    id: 'stop_rio_ipanema',
    name: 'Rio Ipanema Bayfront',
    district: 'rio',
    x: 3552.0,
    z: 641.9,
    heading: -1.528,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
    roadY: 0.0,
  },
  {
    id: 'stop_rio_candelaria',
    name: 'Rio Downtown & Candelaria',
    district: 'rio',
    x: 3786.9,
    z: 327.0,
    heading: 1.837,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 7,
    roadY: -0.05,
  },
  // Barcelona Coast & Sagrada Stops (verified open-sky locations on drivable asphalt)
  {
    id: 'stop_barc_port_vell',
    name: 'Barcelona Port Vell Promenade',
    district: 'barcelona',
    x: -252.2,
    z: 2303.3,
    heading: -1.531,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 8,
    roadY: 6.65,
  },
  {
    id: 'stop_barc_sagrada',
    name: 'Sagrada Familia & Eixample',
    district: 'barcelona',
    x: -629.3,
    z: 2613.5,
    heading: 1.467,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 8,
    roadY: 6.49,
  },
  {
    id: 'stop_barc_olympic',
    name: 'Montjuic Olympic Boulevard',
    district: 'barcelona',
    x: 826.4,
    z: 3236.6,
    heading: 1.734,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
    roadY: 3.71,
  },
  {
    id: 'stop_barc_maremagnum',
    name: 'Maremagnum Harbor Pier',
    district: 'barcelona',
    x: 882.1,
    z: 2887.9,
    heading: -0.948,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 7,
    roadY: 2.23,
  },
  // Alps Snow Village & Summit Stops (verified open-sky drivable asphalt & 0 collider overlap)
  {
    id: 'stop_alps_village',
    name: 'Alps Alpine Christmas Village',
    district: 'alps',
    x: 110.6,
    z: -2787.3,
    heading: 1.508,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 8,
    roadY: 17.67,
  },
  {
    id: 'stop_alps_pine',
    name: 'Alps Glacier Pine Ridge',
    district: 'alps',
    x: 845.2,
    z: -2659.7,
    heading: 1.337,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 6,
    roadY: 102.33,
  },
  {
    id: 'stop_alps_summit',
    name: 'Alps Summit Mountain Pass',
    district: 'alps',
    x: 578.3,
    z: -3341.8,
    heading: -1.728,
    bayLength: 17,
    bayWidth: 5.2,
    waitingBase: 7,
    roadY: 361.12,
  },
  {
    id: 'stop_alps_bridge',
    name: 'Alps Suspension Cable Bridge',
    district: 'alps',
    x: -300.3,
    z: -2887.2,
    heading: -0.58,
    bayLength: 16,
    bayWidth: 5.0,
    waitingBase: 5,
    roadY: 116.94,
  },
];

export function refreshBusStopElevations(): void {
  for (const stop of BUS_STOPS) {
    stop.roadY = getSurfaceHeight(stop.x, stop.z, stop.roadY);
  }
}

refreshBusStopElevations();

export const DEPOT_REPAIR_ZONE = {
  x: 610,
  z: -210,
  radius: 26,
};

export const ROUTES: RouteDef[] = [
  {
    id: 'route_101',
    code: '101',
    name: 'Metro Core Loop',
    difficulty: 'Easy',
    description:
      'Classic city transit loop linking Central Terminal, Old Town Clocktower, Emerald University, Sunrise Commons, and Bayfront Ferris Wheel.',
    color: '#0ea5e9',
    stopIds: [
      'stop_central_hub',
      'stop_oldtown_clock',
      'stop_university_gate',
      'stop_suburb_commons',
      'stop_waterfront_west',
      'stop_central_hub',
    ],
    waypoints: [
      { x: -10.6, z: 74 },
      { x: -4.2, z: 96 },
      { x: 0, z: 0 },
      { x: -545, z: 0 },
      { x: -760, z: 0 },
      { x: -760, z: -340 },
      { x: -220, z: -340 },
      { x: 420, z: -340 },
      { x: 420, z: -180 },
      { x: 780, z: -180 },
      { x: 780, z: 165 },
      { x: 780, z: 360 },
      { x: -210, z: 360 },
      { x: 0, z: 360 },
      { x: -10.6, z: 42 },
      { x: -10.6, z: 74 },
    ],
    estimatedKm: 4.1,
    rewardCash: 650,
    rewardXp: 320,
  },
  {
    id: 'route_204',
    code: '204',
    name: 'Harbor Bridge & Coast Express',
    difficulty: 'Medium',
    description:
      'Cross the towering Harbor Suspension Bridge to Coastal Lighthouse Point, return along the Marina Promenade & East Causeway.',
    color: '#06b6d4',
    stopIds: [
      'stop_central_hub',
      'stop_lighthouse',
      'stop_marina_pier',
      'stop_skyline_plaza',
      'stop_waterfront_west',
      'stop_central_hub',
    ],
    waypoints: [
      { x: -10.6, z: 74 },
      { x: -10.6, z: 98 },
      { x: 0, z: 114 },
      { x: 0, z: 390 },
      { x: 0, z: 860 },
      { x: 0, z: 920 },
      { x: -365, z: 920 },
      { x: 150, z: 920 },
      { x: 420, z: 920 },
      { x: 420, z: 815 },
      { x: 420, z: 445 },
      { x: 420, z: 0 },
      { x: 68, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 360 },
      { x: -210, z: 360 },
      { x: 0, z: 360 },
      { x: -10.6, z: 42 },
      { x: -10.6, z: 74 },
    ],
    estimatedKm: 5.4,
    rewardCash: 920,
    rewardXp: 480,
  },
  {
    id: 'route_305',
    code: '305',
    name: 'Grand Skyline & Highland Tour',
    difficulty: 'Master',
    description:
      'Full-map endurance line climbing the Highland Ridge Mountain switchbacks, circling Emerald Lake, Old Town Market, and the Harbor Bridge!',
    color: '#f59e0b',
    stopIds: [
      'stop_central_hub',
      'stop_tech_depot',
      'stop_highland_vista',
      'stop_emerald_lake',
      'stop_market_arcade',
      'stop_marina_pier',
      'stop_central_hub',
    ],
    waypoints: [
      { x: -10.6, z: 74 },
      { x: -4.2, z: 96 },
      { x: 0, z: 0 },
      { x: 420, z: 0 },
      { x: 420, z: -180 },
      { x: 610, z: -180 },
      { x: 420, z: -180 },
      { x: 420, z: -340 },
      ...HIGHLAND_ROAD_NODES.map((n) => ({ x: n.x, z: n.z })),
      { x: 180, z: -540 },
      { x: 80, z: -690 },
      { x: -135, z: -740 },
      { x: -340, z: -680 },
      { x: -400, z: -500 },
      { x: -400, z: -340 },
      { x: -760, z: -340 },
      { x: -760, z: 145 },
      { x: -760, z: 360 },
      { x: 0, z: 360 },
      { x: 0, z: 920 },
      { x: 150, z: 920 },
      { x: 420, z: 920 },
      { x: 420, z: 360 },
      { x: 0, z: 360 },
      { x: -10.6, z: 42 },
      { x: -10.6, z: 74 },
    ],
    estimatedKm: 7.8,
    rewardCash: 1450,
    rewardXp: 780,
  },
  {
    id: 'route_408',
    code: '408',
    name: 'Tokyo Shuto & Bay Express',
    difficulty: 'Medium',
    description:
      'Drive through Tokyo Bay Shuto Expressway, Minato Harbor Promenade, and Shibuya Neon Plaza across elevated city ramps.',
    color: '#f43f5e',
    stopIds: [
      'stop_tokyo_shuto',
      'stop_tokyo_minato',
      'stop_tokyo_shibuya',
      'stop_tokyo_shuto',
    ],
    waypoints: [
      ...TOKYO_LOOP_POINTS.slice(18).map((p) => ({ x: p.x, z: p.z })),
      ...TOKYO_LOOP_POINTS.slice(1, 19).map((p) => ({ x: p.x, z: p.z })),
    ],
    estimatedKm: 9.4,
    rewardCash: 1620,
    rewardXp: 860,
  },
  {
    id: 'route_512',
    code: '512',
    name: 'Rio Copacabana & Candelaria Line',
    difficulty: 'Medium',
    description:
      'Start at Copacabana Beachfront, cruise past Ipanema Bayfront, climb the Rio Viaduct Overpass, and tour Downtown Rio skyscrapers.',
    color: '#eab308',
    stopIds: [
      'stop_rio_copacabana',
      'stop_rio_ipanema',
      'stop_rio_candelaria',
      'stop_rio_copacabana',
    ],
    waypoints: [
      ...RIO_LOOP_POINTS.slice(58).map((p) => ({ x: p.x, z: p.z })),
      ...RIO_LOOP_POINTS.slice(1, 59).map((p) => ({ x: p.x, z: p.z })),
    ],
    estimatedKm: 9.8,
    rewardCash: 1680,
    rewardXp: 900,
  },
  {
    id: 'route_610',
    code: '610',
    name: 'Barcelona Sagrada & Port Express',
    difficulty: 'Medium',
    description:
      'Tour Mediterranean Port Vell, Sagrada Familia Plaza, Estacio de Franca Tunnels, Montjuic Olympic Stadium, and Maremagnum Harbor.',
    color: '#3b82f6',
    stopIds: [
      'stop_barc_port_vell',
      'stop_barc_sagrada',
      'stop_barc_olympic',
      'stop_barc_maremagnum',
      'stop_barc_port_vell',
    ],
    waypoints: [
      ...BARCELONA_LOOP_POINTS.slice(2).map((p) => ({ x: p.x, z: p.z })),
      ...BARCELONA_LOOP_POINTS.slice(1, 3).map((p) => ({ x: p.x, z: p.z })),
    ],
    estimatedKm: 6.8,
    rewardCash: 1750,
    rewardXp: 940,
  },
  {
    id: 'route_808',
    code: '808',
    name: 'Alps Snow Village & Summit Express',
    difficulty: 'Master',
    description:
      'Depart the Alpine Christmas Village, climb through snowy Glacier Pine Ridge to the 361m Mountain Summit Pass, and cross the Twin Suspension Bridges!',
    color: '#0284c7',
    stopIds: [
      'stop_alps_village',
      'stop_alps_pine',
      'stop_alps_summit',
      'stop_alps_bridge',
      'stop_alps_village',
    ],
    waypoints: [...ALPS_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z }))],
    estimatedKm: 6.2,
    rewardCash: 1890,
    rewardXp: 1020,
  },
  {
    id: 'route_707',
    code: '707',
    name: 'Trans-World Grand Tour (5 Cities)',
    difficulty: 'Master',
    description:
      'Epic Open World cross-city expedition uniting Central Metro, Tokyo Bay, Barcelona Mediterranean Coast, Alps Snow Summit, and Rio de Janeiro!',
    color: '#8b5cf6',
    stopIds: [
      'stop_central_hub',
      'stop_oldtown_clock',
      'stop_tokyo_shuto',
      'stop_tokyo_shibuya',
      'stop_marina_pier',
      'stop_barc_port_vell',
      'stop_barc_sagrada',
      'stop_alps_village',
      'stop_alps_summit',
      'stop_rio_candelaria',
      'stop_rio_copacabana',
      'stop_central_hub',
    ],
    waypoints: [
      { x: -10.6, z: 74 },
      { x: -4.2, z: 96 },
      { x: 0, z: 0 },
      { x: -545, z: 0 },
      { x: -760, z: 0 },
      ...TOKYO_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
      { x: -760, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 920 },
      { x: 0, z: 960 },
      ...BARCELONA_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
      { x: 0, z: 960 },
      { x: 0, z: 0 },
      { x: 0, z: -500 },
      { x: 0, z: -960 },
      ...ALPS_SPUR_POINTS.map((p) => ({ x: p.x, z: p.z })),
      ...ALPS_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
      ...[...ALPS_SPUR_POINTS].reverse().map((p) => ({ x: p.x, z: p.z })),
      { x: 0, z: -960 },
      { x: 0, z: 0 },
      { x: 68, z: 0 },
      { x: 780, z: 0 },
      ...RIO_LOOP_POINTS.map((p) => ({ x: p.x, z: p.z })),
      { x: 780, z: 0 },
      { x: 0, z: 0 },
      { x: -10.6, z: 42 },
      { x: -10.6, z: 74 },
    ],
    estimatedKm: 33.8,
    rewardCash: 5400,
    rewardXp: 2800,
  },
];

export function getBusStopById(id: string): BusStopDef {
  return BUS_STOPS.find((s) => s.id === id) ?? BUS_STOPS[0];
}

// Find nearest point on any paved road (for Bus Reset / Unstuck 'R' and Traffic spawning)
export function findNearestRoadPoint(x: number, z: number, refY?: number): {
  x: number;
  z: number;
  y: number;
  heading: number;
  dist: number;
} {
  let bestDistSq = Infinity;
  let bestX = 0;
  let bestZ = 68;
  let bestHeading = 0;
  let bestY: number | undefined;

  const target: Vec2 = { x, z };
  for (const road of ROAD_SEGMENTS) {
    const cityPts =
      road.id === 'tokyo_shuto_loop'
        ? TOKYO_LOOP_POINTS
        : road.id === 'rio_coastal_loop'
          ? RIO_LOOP_POINTS
          : road.id === 'barcelona_coastal_loop'
            ? BARCELONA_LOOP_POINTS
            : road.id === 'alps_mountain_loop'
              ? ALPS_LOOP_POINTS
              : road.id === 'alps_spur_link'
                ? ALPS_SPUR_POINTS
                : null;

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const res = pointToSegmentDistSq(target, a, b);
      let effectiveDistSq = res.distSq;
      let candidateY: number | undefined;
      if (cityPts && refY !== undefined) {
        candidateY = cityPts[i].y + (cityPts[i + 1].y - cityPts[i].y) * res.t;
        const yDiff = Math.abs(candidateY - refY);
        effectiveDistSq += yDiff * yDiff * 4;
      }
      if (effectiveDistSq < bestDistSq) {
        bestDistSq = effectiveDistSq;
        bestX = res.proj.x;
        bestZ = res.proj.z;
        bestY = candidateY;
        bestHeading = Math.atan2(b.x - a.x, b.z - a.z);
      }
    }
  }

  return {
    x: bestX,
    z: bestZ,
    y: getSurfaceHeight(bestX, bestZ, bestY ?? refY),
    heading: bestHeading,
    dist: Math.sqrt(bestDistSq),
  };
}

// Traffic light state helper (Green / Yellow / Red for NS vs EW)
export type LightColor = 'green' | 'yellow' | 'red';

export function getIntersectionLightState(
  intersection: IntersectionDef,
  worldTimeSec: number
): { ns: LightColor; ew: LightColor } {
  if (!intersection.hasTrafficLight) return { ns: 'green', ew: 'green' };
  const cycleLen = 22; // 8.5s NS green, 2.5s NS yellow, 8.5s EW green, 2.5s EW yellow
  const t = (worldTimeSec + intersection.phaseOffset * 2.1) % cycleLen;
  if (t < 8.5) return { ns: 'green', ew: 'red' };
  if (t < 11.0) return { ns: 'yellow', ew: 'red' };
  if (t < 19.5) return { ns: 'red', ew: 'green' };
  return { ns: 'red', ew: 'yellow' };
}
