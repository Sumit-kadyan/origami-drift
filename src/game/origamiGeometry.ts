import * as THREE from 'three';
import { createPaperMaterial, PaperTextureSet } from './paperTexture';
import { CloudSpec, IslandSpec, RingSpec, ThermalSpec } from './worldData';

export interface OrigamiPlaneRig {
  group: THREE.Group;
  leftWingGroup: THREE.Group;
  rightWingGroup: THREE.Group;
  leftWingtipLocal: THREE.Vector3;
  rightWingtipLocal: THREE.Vector3;
  setPaperTheme: (primaryHex: string, accentHex: string) => void;
}

/**
 * Helper to build a custom flat-shaded triangle mesh from an array of [x,y,z] triplets.
 */
function buildFacetedGeometry(triangles: number[][][]): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];

  for (const tri of triangles) {
    for (let i = 0; i < 3; i++) {
      const [x, y, z] = tri[i];
      positions.push(x, y, z);
      uvs.push(x * 0.35 + 0.5, z * 0.35 + 0.5);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds the 7-part handcrafted Origami Dart Paper Airplane (THREE.Group).
 * Forward direction is -Z, +Y is Up, +X is Right.
 */
export function createOrigamiPlane(textures: PaperTextureSet): OrigamiPlaneRig {
  const group = new THREE.Group();

  const wingMat = createPaperMaterial(textures, {
    color: '#FAF6F0',
    roughness: 0.85,
    metalness: 0.03,
    bumpScale: 0.04,
    side: THREE.DoubleSide,
  });

  const keelMat = createPaperMaterial(textures, {
    color: '#EBE3D5',
    roughness: 0.92,
    metalness: 0.02,
    bumpScale: 0.045,
    side: THREE.DoubleSide,
  });

  const spineMat = createPaperMaterial(textures, {
    color: '#F4EDE1',
    roughness: 0.65,
    metalness: 0.06,
    bumpScale: 0.03,
    side: THREE.DoubleSide,
  });

  const accentMat = createPaperMaterial(textures, {
    color: '#FF6B4A',
    roughness: 0.6,
    metalness: 0.08,
    bumpScale: 0.025,
    side: THREE.DoubleSide,
    polygonOffset: true,
  });

  const creaseLineMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#8A7968'),
    transparent: true,
    opacity: 0.55,
  });

  // 1. Center V-Keel (Left & Right Lower Fuselage Walls)
  const nose = [0, 0.02, -2.35];
  const keelBottomFront = [0, -0.22, -1.55];
  const keelBottomRear = [0, -0.58, 1.45];
  const spineRear = [0, 0.08, 1.65];
  const leftCreaseRear = [-0.22, 0.14, 1.55];
  const rightCreaseRear = [0.22, 0.14, 1.55];
  const leftCreaseMid = [-0.12, 0.09, -0.4];
  const rightCreaseMid = [0.12, 0.09, -0.4];

  const keelGeo = buildFacetedGeometry([
    [nose, keelBottomFront, leftCreaseMid],
    [leftCreaseMid, keelBottomFront, keelBottomRear],
    [leftCreaseMid, keelBottomRear, leftCreaseRear],
    [nose, rightCreaseMid, keelBottomFront],
    [rightCreaseMid, keelBottomRear, keelBottomFront],
    [rightCreaseMid, rightCreaseRear, keelBottomRear],
    [leftCreaseRear, keelBottomRear, spineRear],
    [rightCreaseRear, spineRear, keelBottomRear],
  ]);
  const keelMesh = new THREE.Mesh(keelGeo, keelMat);
  keelMesh.castShadow = true;
  keelMesh.receiveShadow = true;
  group.add(keelMesh);

  // 2. Center Dorsal Valley Channel & Nose Reinforcement Cap
  const spineGeo = buildFacetedGeometry([
    [nose, leftCreaseMid, [0, 0.03, -0.4]],
    [nose, [0, 0.03, -0.4], rightCreaseMid],
    [leftCreaseMid, leftCreaseRear, [0, 0.04, 1.6]],
    [leftCreaseMid, [0, 0.04, 1.6], [0, 0.03, -0.4]],
    [rightCreaseMid, [0, 0.03, -0.4], [0, 0.04, 1.6]],
    [rightCreaseMid, [0, 0.04, 1.6], rightCreaseRear],
  ]);
  const spineMesh = new THREE.Mesh(spineGeo, spineMat);
  spineMesh.castShadow = true;
  spineMesh.receiveShadow = true;
  group.add(spineMesh);

  // 3. Left Wing Group
  const leftWingGroup = new THREE.Group();
  const lRootFront = [0, 0.02, -2.32];
  const lRootMid = [-0.12, 0.09, -0.4];
  const lRootRear = [-0.22, 0.14, 1.55];
  const lWingInnerTip = [-1.95, 0.34, 1.38];
  const lWingMidEdge = [-1.18, 0.22, -0.15];
  const lWingletTop = [-2.28, 0.62, 1.52];
  const lWingletFront = [-1.45, 0.38, 0.25];

  const leftWingGeo = buildFacetedGeometry([
    [lRootFront, lWingMidEdge, lRootMid],
    [lRootMid, lWingMidEdge, lWingInnerTip],
    [lRootMid, lWingInnerTip, lRootRear],
    [lWingMidEdge, lWingletFront, lWingInnerTip],
    [lWingletFront, lWingletTop, lWingInnerTip],
  ]);
  const leftWingMesh = new THREE.Mesh(leftWingGeo, wingMat);
  leftWingMesh.castShadow = true;
  leftWingMesh.receiveShadow = true;
  leftWingGroup.add(leftWingMesh);

  const leftTrimGeo = buildFacetedGeometry([
    [
      [-0.32, 0.16, 1.22],
      [-1.78, 0.32, 1.12],
      [-1.92, 0.34, 1.35],
    ],
    [
      [-0.32, 0.16, 1.22],
      [-1.92, 0.34, 1.35],
      [-0.24, 0.145, 1.5],
    ],
  ]);
  const leftTrimMesh = new THREE.Mesh(leftTrimGeo, accentMat);
  leftWingGroup.add(leftTrimMesh);

  const leftEdges = new THREE.LineSegments(new THREE.EdgesGeometry(leftWingGeo, 12), creaseLineMat);
  leftWingGroup.add(leftEdges);
  group.add(leftWingGroup);

  // 4. Right Wing Group
  const rightWingGroup = new THREE.Group();
  const rRootFront = [0, 0.02, -2.32];
  const rRootMid = [0.12, 0.09, -0.4];
  const rRootRear = [0.22, 0.14, 1.55];
  const rWingInnerTip = [1.95, 0.34, 1.38];
  const rWingMidEdge = [1.18, 0.22, -0.15];
  const rWingletTop = [2.28, 0.62, 1.52];
  const rWingletFront = [1.45, 0.38, 0.25];

  const rightWingGeo = buildFacetedGeometry([
    [rRootFront, rRootMid, rWingMidEdge],
    [rRootMid, rWingInnerTip, rWingMidEdge],
    [rRootMid, rRootRear, rWingInnerTip],
    [rWingMidEdge, rWingInnerTip, rWingletFront],
    [rWingletFront, rWingInnerTip, rWingletTop],
  ]);
  const rightWingMesh = new THREE.Mesh(rightWingGeo, wingMat);
  rightWingMesh.castShadow = true;
  rightWingMesh.receiveShadow = true;
  rightWingGroup.add(rightWingMesh);

  const rightTrimGeo = buildFacetedGeometry([
    [
      [0.32, 0.16, 1.22],
      [1.92, 0.34, 1.35],
      [1.78, 0.32, 1.12],
    ],
    [
      [0.32, 0.16, 1.22],
      [0.24, 0.145, 1.5],
      [1.92, 0.34, 1.35],
    ],
  ]);
  const rightTrimMesh = new THREE.Mesh(rightTrimGeo, accentMat);
  rightWingGroup.add(rightTrimMesh);

  const rightEdges = new THREE.LineSegments(new THREE.EdgesGeometry(rightWingGeo, 12), creaseLineMat);
  rightWingGroup.add(rightEdges);
  group.add(rightWingGroup);

  const keelEdges = new THREE.LineSegments(new THREE.EdgesGeometry(keelGeo, 15), creaseLineMat);
  group.add(keelEdges);

  return {
    group,
    leftWingGroup,
    rightWingGroup,
    leftWingtipLocal: new THREE.Vector3(-2.22, 0.58, 1.5),
    rightWingtipLocal: new THREE.Vector3(2.22, 0.58, 1.5),
    setPaperTheme: (primaryHex: string, accentHex: string) => {
      wingMat.color.set(primaryHex);
      const shaded = new THREE.Color(primaryHex).multiplyScalar(0.92);
      keelMat.color.copy(shaded);
      accentMat.color.set(accentHex);
    },
  };
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function facetDisplaceGeometry(
  geo: THREE.BufferGeometry,
  rand: () => number,
  radialAmp: number,
  verticalAmp: number,
  lockTopY?: number
): void {
  const pos = geo.attributes.position;
  const vertexMap = new Map<string, [number, number, number]>();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`;

    let offset = vertexMap.get(key);
    if (!offset) {
      const isTopLocked = lockTopY !== undefined && Math.abs(y - lockTopY) < 0.25;
      const dx = (rand() - 0.5) * radialAmp;
      const dz = (rand() - 0.5) * radialAmp;
      const dy = isTopLocked ? (rand() - 0.5) * 0.25 : (rand() - 0.5) * verticalAmp;
      offset = [x + dx, y + dy, z + dz];
      vertexMap.set(key, offset);
    }

    pos.setXYZ(i, offset[0], offset[1], offset[2]);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
}

// Shared cached geometries & materials for island trees & rocks to minimize GPU overhead and draw state changes
interface SharedPropResources {
  treeShadowGeo: THREE.PlaneGeometry;
  treeShadowMat: THREE.MeshBasicMaterial;
  trunkGeo: THREE.CylinderGeometry;
  trunkMat: THREE.MeshStandardMaterial;
  tierGeos: [THREE.ConeGeometry, THREE.ConeGeometry, THREE.ConeGeometry];
  foliageMats: THREE.MeshStandardMaterial[];
  rockShadowGeo: THREE.PlaneGeometry;
  rockShadowMat: THREE.MeshBasicMaterial;
  rockMainGeo: THREE.DodecahedronGeometry;
  rockSubGeo: THREE.OctahedronGeometry;
  rockPrimaryMat: THREE.MeshStandardMaterial;
  rockSecondaryMat: THREE.MeshStandardMaterial;
}

let cachedPropResources: SharedPropResources | null = null;

function getSharedPropResources(textures: PaperTextureSet): SharedPropResources {
  if (cachedPropResources) return cachedPropResources;

  const treeShadowGeo = new THREE.PlaneGeometry(3.4, 3.4);
  treeShadowGeo.rotateX(-Math.PI / 2);
  const treeShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.48,
  });

  const trunkGeo = new THREE.CylinderGeometry(0.24, 0.42, 1.6, 5);
  trunkGeo.translate(0, 0.8, 0);
  const trunkMat = createPaperMaterial(textures, {
    color: '#8C6246',
    roughness: 0.92,
    metalness: 0.02,
  });

  const c0 = new THREE.ConeGeometry(1.95, 2.5, 6, 1);
  c0.translate(0, 1.25, 0);
  const c1 = new THREE.ConeGeometry(1.52, 2.2, 6, 1);
  c1.translate(0, 1.1, 0);
  const c2 = new THREE.ConeGeometry(1.05, 1.9, 5, 1);
  c2.translate(0, 0.95, 0);

  const foliageColors = ['#3D7A5A', '#4A8C66', '#589E72', '#356B4E'];
  const foliageMats = foliageColors.map((hex, i) =>
    createPaperMaterial(textures, {
      color: hex,
      roughness: 0.72 + (i % 3) * 0.08,
      metalness: 0.04,
    })
  );

  const rockShadowGeo = new THREE.PlaneGeometry(2.8, 2.8);
  rockShadowGeo.rotateX(-Math.PI / 2);
  const rockShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.4,
  });

  const rockMainGeo = new THREE.DodecahedronGeometry(0.95, 0);
  rockMainGeo.scale(1.15, 0.78, 1.0);
  rockMainGeo.translate(0, 0.55, 0);

  const rockSubGeo = new THREE.OctahedronGeometry(0.62, 0);
  rockSubGeo.scale(0.9, 1.15, 0.85);
  rockSubGeo.translate(0.55, 0.45, 0.3);

  const rockPrimaryMat = createPaperMaterial(textures, {
    color: '#D6CFC4',
    roughness: 0.9,
    metalness: 0.03,
  });
  const rockSecondaryMat = createPaperMaterial(textures, {
    color: '#BCAE9E',
    roughness: 0.72,
    metalness: 0.06,
  });

  cachedPropResources = {
    treeShadowGeo,
    treeShadowMat,
    trunkGeo,
    trunkMat,
    tierGeos: [c0, c1, c2],
    foliageMats,
    rockShadowGeo,
    rockShadowMat,
    rockMainGeo,
    rockSubGeo,
    rockPrimaryMat,
    rockSecondaryMat,
  };
  return cachedPropResources;
}

function createOrigamiPineTree(
  textures: PaperTextureSet,
  rand: () => number,
  scale = 1.0
): THREE.Group {
  const res = getSharedPropResources(textures);
  const treeGroup = new THREE.Group();
  treeGroup.scale.setScalar(scale);

  const shadowMesh = new THREE.Mesh(res.treeShadowGeo, res.treeShadowMat);
  shadowMesh.position.y = 0.04;
  treeGroup.add(shadowMesh);

  const trunkMesh = new THREE.Mesh(res.trunkGeo, res.trunkMat);
  treeGroup.add(trunkMesh);

  const matIdx = Math.floor(rand() * res.foliageMats.length);
  const tierYs = [1.15, 2.55, 3.85];

  for (let idx = 0; idx < 3; idx++) {
    const mat = res.foliageMats[(matIdx + idx) % res.foliageMats.length];
    const coneMesh = new THREE.Mesh(res.tierGeos[idx], mat);
    coneMesh.position.y = tierYs[idx];
    coneMesh.rotation.y = idx * 0.55 + rand() * 0.4;
    coneMesh.castShadow = idx === 0; // Only base cone needs to cast shadow for high efficiency
    coneMesh.receiveShadow = true;
    treeGroup.add(coneMesh);
  }

  return treeGroup;
}

function createPaperRockCluster(
  textures: PaperTextureSet,
  rand: () => number,
  scale = 1.0
): THREE.Group {
  const res = getSharedPropResources(textures);
  const rockGroup = new THREE.Group();
  rockGroup.scale.setScalar(scale);

  const shadowMesh = new THREE.Mesh(res.rockShadowGeo, res.rockShadowMat);
  shadowMesh.position.y = 0.03;
  rockGroup.add(shadowMesh);

  const mainMesh = new THREE.Mesh(res.rockMainGeo, res.rockPrimaryMat);
  mainMesh.rotation.y = rand() * Math.PI * 2;
  mainMesh.receiveShadow = true;
  rockGroup.add(mainMesh);

  const subMesh = new THREE.Mesh(res.rockSubGeo, res.rockSecondaryMat);
  subMesh.rotation.set((rand() - 0.5) * 0.3, rand() * Math.PI, (rand() - 0.5) * 0.3);
  subMesh.receiveShadow = true;
  rockGroup.add(subMesh);

  return rockGroup;
}

/**
 * Builds a low-poly faceted Floating Origami Island topped with pine trees and paper rocks.
 */
export function createFloatingIsland(
  spec: IslandSpec,
  textures: PaperTextureSet
): THREE.Group {
  const islandGroup = new THREE.Group();
  islandGroup.position.set(...spec.position);

  const rand = seededRandom(spec.seed);
  const r = spec.radius;
  const h = spec.height;

  // 1. Top Paper Meadow Plateau
  const topH = 2.6;
  const topGeo = new THREE.CylinderGeometry(r * 0.96, r * 1.04, topH, 9, 1);
  topGeo.translate(0, -topH * 0.5, 0);
  facetDisplaceGeometry(topGeo, rand, r * 0.14, 0.45, 0);

  const topMat = createPaperMaterial(textures, {
    color: spec.topColor,
    roughness: 0.85,
    metalness: 0.03,
  });
  const topMesh = new THREE.Mesh(topGeo, topMat);
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  islandGroup.add(topMesh);

  // 2. Mid Cardstock Strata Trim Layer
  const midH = 3.2;
  const midGeo = new THREE.CylinderGeometry(r * 1.01, r * 0.86, midH, 9, 1);
  midGeo.translate(0, -topH - midH * 0.45, 0);
  facetDisplaceGeometry(midGeo, rand, r * 0.16, 0.6);

  const trimMat = createPaperMaterial(textures, {
    color: spec.trimColor,
    roughness: 0.72,
    metalness: 0.05,
  });
  const midMesh = new THREE.Mesh(midGeo, trimMat);
  midMesh.receiveShadow = true;
  islandGroup.add(midMesh);

  // 3. Lower Craggy Inverted Origami Cone Spire
  const spireH = h - topH - midH * 0.5;
  const spireGeo = new THREE.ConeGeometry(r * 0.88, spireH, 8, 3);
  spireGeo.rotateX(Math.PI);
  spireGeo.translate(0, -topH - midH * 0.6 - spireH * 0.5, 0);
  facetDisplaceGeometry(spireGeo, rand, r * 0.22, 1.4, spireH * 0.5);

  const cliffMat = createPaperMaterial(textures, {
    color: spec.cliffColor,
    roughness: 0.92,
    metalness: 0.02,
  });
  const spireMesh = new THREE.Mesh(spireGeo, cliffMat);
  spireMesh.receiveShadow = true;
  islandGroup.add(spireMesh);

  // 4. Populate Origami Pine Trees
  for (let i = 0; i < spec.treeCount; i++) {
    const angle = (i / spec.treeCount) * Math.PI * 2 + rand() * 0.65;
    const dist = (0.18 + rand() * 0.56) * r;
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    const treeScale = 0.85 + rand() * 0.55;

    const tree = createOrigamiPineTree(textures, rand, treeScale);
    tree.position.set(tx, -0.05, tz);
    tree.rotation.y = rand() * Math.PI * 2;
    islandGroup.add(tree);
  }

  // 5. Populate Paper-Cut Faceted Rocks
  for (let i = 0; i < spec.rockCount; i++) {
    const angle = ((i + 0.5) / spec.rockCount) * Math.PI * 2 + rand() * 0.8;
    const dist = (0.25 + rand() * 0.55) * r;
    const rx = Math.cos(angle) * dist;
    const rz = Math.sin(angle) * dist;
    const rockScale = 0.75 + rand() * 0.65;

    const rock = createPaperRockCluster(textures, rand, rockScale);
    rock.position.set(rx, -0.05, rz);
    islandGroup.add(rock);
  }

  // Freeze static matrices on island children while allowing root islandGroup to be repositioned for infinite streaming
  islandGroup.updateMatrixWorld(true);
  islandGroup.traverse((child) => {
    if (child !== islandGroup) {
      child.matrixAutoUpdate = false;
    }
  });

  return islandGroup;
}

export interface TargetRingObject {
  spec: RingSpec;
  group: THREE.Group;
  outerMesh: THREE.Mesh;
  innerMesh: THREE.Mesh;
  beaconGroup: THREE.Group;
  collected: boolean;
  respawnTimer: number;
}

export function createTargetRing(
  spec: RingSpec,
  textures: PaperTextureSet
): TargetRingObject {
  const group = new THREE.Group();
  group.position.set(...spec.position);
  group.lookAt(...spec.lookAt);

  const primaryHex = spec.type === 'gold' ? '#F4B942' : '#FF6B4A';
  const emissiveHex = spec.type === 'gold' ? '#D98A16' : '#D9381E';

  const outerMat = createPaperMaterial(textures, {
    color: primaryHex,
    roughness: 0.74,
    metalness: 0.12,
    emissive: emissiveHex,
    emissiveIntensity: 0.24,
  });
  const outerGeo = new THREE.TorusGeometry(spec.radius, 0.52, 5, 8);
  const outerMesh = new THREE.Mesh(outerGeo, outerMat);
  group.add(outerMesh);

  const innerMat = createPaperMaterial(textures, {
    color: '#FAF6F0',
    roughness: 0.88,
    metalness: 0.03,
    emissive: '#FFF5E4',
    emissiveIntensity: 0.12,
  });
  const innerGeo = new THREE.TorusGeometry(spec.radius - 0.52, 0.18, 4, 8);
  const innerMesh = new THREE.Mesh(innerGeo, innerMat);
  group.add(innerMesh);

  const diamondGeo = new THREE.OctahedronGeometry(0.75, 0);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    const diamond = new THREE.Mesh(diamondGeo, innerMat);
    diamond.position.set(
      Math.cos(a) * (spec.radius + 0.25),
      Math.sin(a) * (spec.radius + 0.25),
      0
    );
    diamond.rotation.z = a;
    diamond.updateMatrix();
    diamond.matrixAutoUpdate = false;
    group.add(diamond);
  }

  const edgeLines = new THREE.LineSegments(
    new THREE.EdgesGeometry(outerGeo, 18),
    new THREE.LineBasicMaterial({
      color: '#FFF9F0',
      transparent: true,
      opacity: 0.55,
    })
  );
  group.add(edgeLines);

  const beaconGroup = new THREE.Group();
  const chevronGeo = new THREE.ConeGeometry(0.95, 1.8, 4);
  chevronGeo.rotateX(Math.PI);
  const chevronMat = createPaperMaterial(textures, {
    color: '#F4B942',
    roughness: 0.6,
    metalness: 0.15,
    emissive: '#F4B942',
    emissiveIntensity: 0.45,
  });
  const chevronMesh = new THREE.Mesh(chevronGeo, chevronMat);
  chevronMesh.position.set(0, spec.radius + 2.4, 0);
  beaconGroup.add(chevronMesh);
  group.add(beaconGroup);

  return {
    spec,
    group,
    outerMesh,
    innerMesh,
    beaconGroup,
    collected: false,
    respawnTimer: 0,
  };
}

export interface ThermalParticleData {
  angle: number;
  radius: number;
  yOffset: number;
  speed: number;
  spinSpeed: number;
}

export interface ThermalColumnObject {
  spec: ThermalSpec;
  group: THREE.Group;
  instancedPetals: THREE.InstancedMesh;
  particles: ThermalParticleData[];
  streamCylinder: THREE.Mesh;
}

/**
 * Builds a Glowing Thermal Updraft Column using an InstancedMesh for rising paper particles.
 */
export function createThermalUpdraft(
  spec: ThermalSpec,
  textures: PaperTextureSet
): ThermalColumnObject {
  const group = new THREE.Group();
  group.position.set(...spec.position);

  const cylGeo = new THREE.CylinderGeometry(
    spec.radius * 0.72,
    spec.radius * 0.92,
    spec.height,
    10,
    1,
    true
  );
  cylGeo.translate(0, spec.height * 0.5, 0);
  const cylMat = new THREE.MeshBasicMaterial({
    color: '#FFF6E5',
    transparent: true,
    opacity: 0.11,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const streamCylinder = new THREE.Mesh(cylGeo, cylMat);
  group.add(streamCylinder);

  const innerCylGeo = new THREE.CylinderGeometry(
    spec.radius * 0.35,
    spec.radius * 0.45,
    spec.height,
    8,
    1,
    true
  );
  innerCylGeo.translate(0, spec.height * 0.5, 0);
  const innerCylMat = new THREE.MeshBasicMaterial({
    color: '#F4B942',
    transparent: true,
    opacity: 0.08,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(innerCylGeo, innerCylMat));

  const ringMat = createPaperMaterial(textures, {
    color: '#FAF6F0',
    roughness: 0.7,
    emissive: '#FFE8B8',
    emissiveIntensity: 0.3,
  });
  for (let i = 0; i < 3; i++) {
    const rGeo = new THREE.TorusGeometry(spec.radius * (0.55 + i * 0.18), 0.16, 4, 9);
    rGeo.rotateX(Math.PI / 2);
    const rMesh = new THREE.Mesh(rGeo, ringMat);
    rMesh.position.y = 4 + i * 22;
    rMesh.updateMatrix();
    rMesh.matrixAutoUpdate = false;
    group.add(rMesh);
  }

  // Single InstancedMesh for all 24 rising folded paper petals in this thermal
  const count = 24;
  const petalGeo = new THREE.ConeGeometry(0.55, 1.0, 3);
  const petalMat = createPaperMaterial(textures, {
    color: '#FAF6F0',
    roughness: 0.72,
    emissive: '#FFE5B4',
    emissiveIntensity: 0.32,
  });

  const instancedPetals = new THREE.InstancedMesh(petalGeo, petalMat, count);
  instancedPetals.frustumCulled = false;

  const creamColor = new THREE.Color('#FAF6F0');
  const goldColor = new THREE.Color('#F4B942');
  const particles: ThermalParticleData[] = [];

  for (let i = 0; i < count; i++) {
    instancedPetals.setColorAt(i, i % 3 === 0 ? goldColor : creamColor);
    const angle = (i / count) * Math.PI * 2;
    const radius = (0.2 + (i % 5) * 0.16) * spec.radius;
    const yOffset = (i / count) * spec.height;
    particles.push({
      angle,
      radius,
      yOffset,
      speed: 10 + (i % 4) * 2.5,
      spinSpeed: 1.4 + (i % 3) * 0.4,
    });
  }
  if (instancedPetals.instanceColor) {
    instancedPetals.instanceColor.needsUpdate = true;
  }
  group.add(instancedPetals);

  return {
    spec,
    group,
    instancedPetals,
    particles,
    streamCylinder,
  };
}

let sharedCloudGeo: THREE.DodecahedronGeometry | null = null;
let sharedCloudMatMain: THREE.MeshStandardMaterial | null = null;
let sharedCloudMatShade: THREE.MeshStandardMaterial | null = null;

export function createOrigamiCloud(
  spec: CloudSpec,
  textures: PaperTextureSet
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(...spec.position);
  group.scale.setScalar(spec.scale);

  if (!sharedCloudGeo) {
    sharedCloudGeo = new THREE.DodecahedronGeometry(1, 0);
  }
  if (!sharedCloudMatMain) {
    sharedCloudMatMain = createPaperMaterial(textures, {
      color: '#FFFDF9',
      roughness: 0.88,
      metalness: 0.02,
      emissive: '#FFE8D1',
      emissiveIntensity: 0.12,
    });
  }
  if (!sharedCloudMatShade) {
    sharedCloudMatShade = createPaperMaterial(textures, {
      color: '#F5ECE2',
      roughness: 0.94,
      metalness: 0.01,
    });
  }

  const puffs: Array<{ pos: [number, number, number]; scale: [number, number, number]; mat: THREE.Material }> = [
    { pos: [0, 0, 0], scale: [4.2, 2.2, 3.0], mat: sharedCloudMatMain },
    { pos: [-3.4, -0.4, 0.4], scale: [2.8, 1.7, 2.4], mat: sharedCloudMatShade },
    { pos: [3.2, -0.3, -0.3], scale: [3.1, 1.8, 2.5], mat: sharedCloudMatMain },
    { pos: [1.2, 1.1, 0.2], scale: [2.5, 1.6, 2.1], mat: sharedCloudMatMain },
    { pos: [-1.5, 0.8, -0.4], scale: [2.3, 1.5, 2.0], mat: sharedCloudMatShade },
  ];

  puffs.forEach((p, idx) => {
    const mesh = new THREE.Mesh(sharedCloudGeo!, p.mat);
    mesh.position.set(...p.pos);
    mesh.scale.set(...p.scale);
    mesh.rotation.set(idx * 0.4, idx * 0.7, idx * 0.2);
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  });

  return group;
}
