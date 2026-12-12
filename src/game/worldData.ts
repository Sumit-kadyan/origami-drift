export interface IslandSpec {
  id: number;
  position: [number, number, number];
  radius: number;
  height: number;
  topColor: string;
  trimColor: string;
  cliffColor: string;
  treeCount: number;
  rockCount: number;
  seed: number;
}

export interface RingSpec {
  id: number;
  position: [number, number, number];
  lookAt: [number, number, number];
  type: 'coral' | 'gold';
  radius: number;
}

export interface ThermalSpec {
  id: number;
  position: [number, number, number];
  radius: number;
  height: number;
  liftStrength: number;
}

export interface CloudSpec {
  id: number;
  position: [number, number, number];
  scale: number;
  speed: number;
}

export interface RunwaySpec {
  centerX: number;
  deckY: number;
  centerZ: number;
  width: number;
  length: number;
  startZ: number;
  hostBayX: number;
  guestBayX: number;
}

export const RUNWAY_SPEC: RunwaySpec = {
  centerX: 0,
  deckY: 32,
  centerZ: 118,
  width: 20,
  length: 112,
  startZ: 164,
  hostBayX: -3.6,
  guestBayX: 3.6,
};

export const INITIAL_PLANE_POS: [number, number, number] = [
  RUNWAY_SPEC.centerX,
  RUNWAY_SPEC.deckY + 0.62,
  RUNWAY_SPEC.startZ,
];

// Large Invisible Playable Region Boundaries
export const PLAYABLE_SOFT_TURN_RADIUS = 330;
export const PLAYABLE_BOUNDARY_RADIUS = 380;
export const PLAYABLE_MIN_ALTITUDE = 4.5;
export const PLAYABLE_MAX_ALTITUDE = 140;

// 14 Hand-Placed Low-Poly Faceted Floating Islands across the sunlit sky
export const ISLAND_SPECS: IslandSpec[] = [
  {
    id: 1,
    position: [-26, 22, 45],
    radius: 17,
    height: 24,
    topColor: '#7BAE7F',
    trimColor: '#E8D5B7',
    cliffColor: '#C49A76',
    treeCount: 5,
    rockCount: 4,
    seed: 101,
  },
  {
    id: 2,
    position: [30, 26, 12],
    radius: 21,
    height: 30,
    topColor: '#88B886',
    trimColor: '#EFE2CC',
    cliffColor: '#B88B68',
    treeCount: 7,
    rockCount: 5,
    seed: 202,
  },
  {
    id: 3,
    position: [-34, 30, -35],
    radius: 23,
    height: 32,
    topColor: '#E3B26F',
    trimColor: '#F4E5CE',
    cliffColor: '#BC8C67',
    treeCount: 6,
    rockCount: 5,
    seed: 303,
  },
  {
    id: 4,
    position: [22, 18, -80],
    radius: 19,
    height: 26,
    topColor: '#78A87C',
    trimColor: '#E8D8C0',
    cliffColor: '#C89E7A',
    treeCount: 5,
    rockCount: 4,
    seed: 404,
  },
  {
    id: 5,
    position: [82, 28, -55],
    radius: 22,
    height: 30,
    topColor: '#DF9A6C',
    trimColor: '#F3E3CD',
    cliffColor: '#B28360',
    treeCount: 6,
    rockCount: 6,
    seed: 505,
  },
  {
    id: 6,
    position: [108, 35, 10],
    radius: 24,
    height: 34,
    topColor: '#83B482',
    trimColor: '#EFE0C9',
    cliffColor: '#C19572',
    treeCount: 8,
    rockCount: 5,
    seed: 606,
  },
  {
    id: 7,
    position: [75, 22, 72],
    radius: 18,
    height: 25,
    topColor: '#E6B87A',
    trimColor: '#F4E8D6',
    cliffColor: '#BE926F',
    treeCount: 5,
    rockCount: 4,
    seed: 707,
  },
  {
    id: 8,
    position: [-82, 24, 65],
    radius: 20,
    height: 28,
    topColor: '#86B688',
    trimColor: '#EDE0CA',
    cliffColor: '#B98D6A',
    treeCount: 6,
    rockCount: 5,
    seed: 808,
  },
  {
    id: 9,
    position: [-105, 32, -2],
    radius: 25,
    height: 35,
    topColor: '#76A679',
    trimColor: '#EBD9C0',
    cliffColor: '#C29673',
    treeCount: 8,
    rockCount: 6,
    seed: 909,
  },
  {
    id: 10,
    position: [-78, 20, -82],
    radius: 19,
    height: 27,
    topColor: '#E29E72',
    trimColor: '#F3E4CE',
    cliffColor: '#B68764',
    treeCount: 5,
    rockCount: 4,
    seed: 1010,
  },
  {
    id: 11,
    position: [-16, 38, -125],
    radius: 26,
    height: 36,
    topColor: '#85B684',
    trimColor: '#F0E1C8',
    cliffColor: '#BD916E',
    treeCount: 9,
    rockCount: 6,
    seed: 1111,
  },
  {
    id: 12,
    position: [64, 34, -128],
    radius: 20,
    height: 28,
    topColor: '#E5B677',
    trimColor: '#F5E7D2',
    cliffColor: '#C49A78',
    treeCount: 6,
    rockCount: 4,
    seed: 1212,
  },
  {
    id: 13,
    position: [-46, 18, 162],
    radius: 16,
    height: 22,
    topColor: '#7CAE80',
    trimColor: '#ECDCC4',
    cliffColor: '#C19775',
    treeCount: 4,
    rockCount: 4,
    seed: 1313,
  },
  {
    id: 14,
    position: [-4, 42, -5],
    radius: 15,
    height: 22,
    topColor: '#E4A878',
    trimColor: '#F6E8D5',
    cliffColor: '#B78866',
    treeCount: 4,
    rockCount: 4,
    seed: 1414,
  },
];

// Raw ring waypoints forming an exhilarating aerial grand circuit around the islands
const RING_WAYPOINTS: Array<{ pos: [number, number, number]; type: 'coral' | 'gold' }> = [
  { pos: [0, 39, 34], type: 'coral' },
  { pos: [-5, 31, 18], type: 'gold' },
  { pos: [4, 33, -8], type: 'coral' },
  { pos: [-8, 35, -45], type: 'gold' },
  { pos: [26, 28, -56], type: 'coral' },
  { pos: [56, 32, -78], type: 'gold' },
  { pos: [88, 38, -24], type: 'coral' },
  { pos: [84, 36, 32], type: 'gold' },
  { pos: [46, 29, 64], type: 'coral' },
  { pos: [12, 26, 88], type: 'gold' },
  { pos: [-44, 28, 76], type: 'coral' },
  { pos: [-78, 34, 30], type: 'gold' },
  { pos: [-74, 32, -32], type: 'coral' },
  { pos: [-48, 37, -86], type: 'gold' },
  { pos: [-4, 44, -92], type: 'gold' },
];

export const RING_SPECS: RingSpec[] = RING_WAYPOINTS.map((wp, idx) => {
  const nextWp = RING_WAYPOINTS[(idx + 1) % RING_WAYPOINTS.length];
  return {
    id: idx + 1,
    position: wp.pos,
    lookAt: nextWp.pos,
    type: wp.type,
    radius: 5.2,
  };
});

// 5 Glowing Thermal Updraft Columns placed at key transitions
export const THERMAL_SPECS: ThermalSpec[] = [
  { id: 1, position: [14, 5, 36], radius: 10.5, height: 75, liftStrength: 15.5 },
  { id: 2, position: [52, 5, -32], radius: 11.5, height: 80, liftStrength: 16.5 },
  { id: 3, position: [62, 5, 48], radius: 10.5, height: 75, liftStrength: 15.5 },
  { id: 4, position: [-58, 5, 42], radius: 11.5, height: 80, liftStrength: 16.5 },
  { id: 5, position: [-42, 5, -62], radius: 11.5, height: 82, liftStrength: 17.0 },
];

// 18 Origami Faceted Paper Clouds
export const CLOUD_SPECS: CloudSpec[] = [
  { id: 1, position: [-65, 62, -40], scale: 1.3, speed: 1.2 },
  { id: 2, position: [45, 68, -75], scale: 1.5, speed: 0.9 },
  { id: 3, position: [110, 58, -30], scale: 1.2, speed: 1.1 },
  { id: 4, position: [-115, 64, 35], scale: 1.4, speed: 1.0 },
  { id: 5, position: [25, 72, 60], scale: 1.35, speed: 0.85 },
  { id: 6, position: [-30, 66, 115], scale: 1.25, speed: 1.15 },
  { id: 7, position: [90, 64, 95], scale: 1.45, speed: 0.95 },
  { id: 8, position: [-95, 60, -105], scale: 1.5, speed: 1.05 },
  { id: 9, position: [15, 74, -145], scale: 1.6, speed: 0.8 },
  { id: 10, position: [135, 62, 40], scale: 1.3, speed: 1.1 },
  { id: 11, position: [-140, 56, -25], scale: 1.4, speed: 0.9 },
  { id: 12, position: [0, 78, -20], scale: 1.2, speed: 1.25 },
  { id: 13, position: [-50, 54, 15], scale: 1.05, speed: 1.3 },
  { id: 14, position: [65, 55, 5], scale: 1.1, speed: 1.15 },
  { id: 15, position: [-20, 60, -85], scale: 1.25, speed: 1.0 },
  { id: 16, position: [75, 66, -135], scale: 1.4, speed: 0.9 },
  { id: 17, position: [-85, 68, 105], scale: 1.35, speed: 1.05 },
  { id: 18, position: [40, 58, 130], scale: 1.3, speed: 1.1 },
];
