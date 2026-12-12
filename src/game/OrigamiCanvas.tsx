import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { audioEngine } from './audioEngine';
import {
  createFloatingIsland,
  createOrigamiCloud,
  createOrigamiPlane,
  createOrigamiRunway,
  createTargetRing,
  createThermalUpdraft,
  OrigamiPlaneRig,
  TargetRingObject,
  ThermalColumnObject,
} from './origamiGeometry';
import type { LocalFlightPacket, P2PRole, RemotePeerState } from './p2pMultiplayer';
import { getPaperTextures } from './paperTexture';
import {
  CLOUD_SPECS,
  INITIAL_PLANE_POS,
  ISLAND_SPECS,
  IslandSpec,
  PLAYABLE_MAX_ALTITUDE,
  PLAYABLE_MIN_ALTITUDE,
  RING_SPECS,
  RUNWAY_SPEC,
  THERMAL_SPECS,
} from './worldData';

export type GamePhase = 'title' | 'playing' | 'paused' | 'ended';
export type GameMode = 'trial' | 'zen';
export type CameraPreset = 'chase' | 'firstPerson' | 'close' | 'vista';
export type PaperThemeId = 'cream' | 'coral' | 'gold';
export type FlightSurfaceState = 'parked' | 'taxiing' | 'airborne' | 'landed';

export interface MapIslandBlip {
  x: number;
  z: number;
  r: number;
}

export interface MapRingBlip {
  x: number;
  z: number;
  type: 'coral' | 'gold';
  isTarget: boolean;
}

export interface MapThermalBlip {
  x: number;
  z: number;
  r: number;
}

export interface PartnerHudData {
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  airspeed: number;
  altitude: number;
  score: number;
  distance: number;
  bearingAngle: number; // relative bearing in radians for compass indicator
}

export interface HudTelemetry {
  score: number;
  combo: number;
  comboTimer: number; // 0..1 normalized remaining time
  ringsCollected: number;
  totalRings: number;
  timeRemaining: number;
  airspeed: number; // in knots (12..64)
  throttle: number; // 0..100 player speed setting %
  altitude: number;
  verticalSpeed: number; // m/s (+ climbing, - descending)
  pitchDeg: number;
  rollDeg: number;
  boostCooldown: number; // 0..1 (0 = ready, >0 = cooling down)
  boostActive: boolean;
  inThermal: boolean;
  lastEventText: string;
  nextRingAngle: number; // relative bearing in radians for compass indicator
  nextRingDistance: number;
  headingDeg: number; // 0..359 (0=N, 90=E, 180=S, 270=W)
  planeX: number;
  planeZ: number;
  planeYaw: number;
  mapIslands: MapIslandBlip[];
  mapRings: MapRingBlip[];
  mapThermals: MapThermalBlip[];
  partner: PartnerHudData | null;
  flightState: FlightSurfaceState;
  runwayDistance: number;
  runwayBearingAngle: number;
  landingsCount: number;
}

export interface TouchControlInput {
  pitch: number; // -1..1
  roll: number; // -1..1
  throttleRate: number; // -1 (slow down), 0, +1 (speed up)
  boostRequested: boolean;
}

interface OrigamiCanvasProps {
  phase: GamePhase;
  mode: GameMode;
  cameraPreset: CameraPreset;
  paperTheme: PaperThemeId;
  invertPitch: boolean;
  runId: number;
  regroupSignal: number;
  takeoffSignal: number;
  returnRunwaySignal: number;
  p2pRole: P2PRole;
  throttleRef: React.MutableRefObject<number>;
  touchInputRef: React.MutableRefObject<TouchControlInput>;
  remotePeerRef: React.MutableRefObject<RemotePeerState>;
  partnerMarkerRef: React.RefObject<HTMLDivElement | null>;
  onSendPeerState: (packet: LocalFlightPacket) => void;
  onHudUpdate: (telemetry: HudTelemetry) => void;
  onPhaseChange: (nextPhase: GamePhase, reason?: 'victory' | 'timeup') => void;
  onToggleDock: () => void;
  onCycleCamera: () => void;
}

// Pre-allocated module-scope scratch math helpers for zero GC in the 60fps loop
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _lookAtTarget = new THREE.Vector3();
const _leftTipWorld = new THREE.Vector3();
const _rightTipWorld = new THREE.Vector3();
const _toRing = new THREE.Vector3();
const _fpvLocalEye = new THREE.Vector3(0, 0.36, -0.72);
const _fpvLocalLook = new THREE.Vector3(0, 0.14, -26.0);
const _dummyPos = new THREE.Vector3();
const _dummyScale = new THREE.Vector3(1, 1, 1);
const _dummyEuler = new THREE.Euler();
const _dummyQuat = new THREE.Quaternion();
const _dummyMat4 = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();
const _shadowAnchor = new THREE.Vector3();
const _partnerRight = new THREE.Vector3();
const _partnerLeftTip = new THREE.Vector3();
const _partnerRightTip = new THREE.Vector3();
const _partnerProject = new THREE.Vector3();
const _toPartner = new THREE.Vector3();
const _toRunway = new THREE.Vector3();

const RUNWAY_SURFACE_Y = RUNWAY_SPEC.deckY + 0.62;
const RUNWAY_HALF_W = RUNWAY_SPEC.width * 0.5 + 0.85;
const RUNWAY_MIN_Z = RUNWAY_SPEC.centerZ - RUNWAY_SPEC.length * 0.5 - 0.85;
const RUNWAY_MAX_Z = RUNWAY_SPEC.centerZ + RUNWAY_SPEC.length * 0.5 + 0.85;

function isOverRunwayDeck(x: number, z: number): boolean {
  return (
    Math.abs(x - RUNWAY_SPEC.centerX) <= RUNWAY_HALF_W &&
    z >= RUNWAY_MIN_Z &&
    z <= RUNWAY_MAX_Z
  );
}

const TRAIL_POINTS = 30;
const CONFETTI_POOL_SIZE = 84;
const FLIGHT_DURATION_SECONDS = 95;
const COMBO_WINDOW_SECONDS = 10.5;
const BOOST_COOLDOWN_SECONDS = 2.8;

// Infinite Streaming Radii (Recycles pooled objects seamlessly with zero allocations)
const STREAM_CULL_RADIUS = 230;
const STREAM_SPAWN_MIN = 140;
const STREAM_SPAWN_MAX = 215;
const CLOUD_CULL_RADIUS = 275;

interface ConfettiPieceData {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  velocity: THREE.Vector3;
  rotVelocity: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

interface PooledIslandInstance {
  spec: IslandSpec;
  group: THREE.Group;
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
}

/**
 * Creates a dynamic 3D paper-ribbon trail mesh for a wingtip using a ring-buffer index.
 */
function createRibbonTrailMesh(colorHex: string): {
  mesh: THREE.Mesh;
  updateTrail: (tipPos: THREE.Vector3, rightVec: THREE.Vector3, width: number) => void;
  resetTrail: (tipPos: THREE.Vector3) => void;
} {
  const history: THREE.Vector3[] = [];
  for (let i = 0; i < TRAIL_POINTS; i++) {
    history.push(new THREE.Vector3(...INITIAL_PLANE_POS));
  }
  let headIdx = 0;

  const positions = new Float32Array(TRAIL_POINTS * 2 * 3);
  const indices: number[] = [];
  for (let i = 0; i < TRAIL_POINTS - 1; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setIndex(indices);

  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.56,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const resetTrail = (tipPos: THREE.Vector3) => {
    headIdx = 0;
    for (let i = 0; i < TRAIL_POINTS; i++) {
      history[i].copy(tipPos);
    }
  };

  const updateTrail = (tipPos: THREE.Vector3, rightVec: THREE.Vector3, width: number) => {
    headIdx = (headIdx - 1 + TRAIL_POINTS) % TRAIL_POINTS;
    history[headIdx].copy(tipPos);

    for (let i = 0; i < TRAIL_POINTS; i++) {
      const p = history[(headIdx + i) % TRAIL_POINTS];
      const taper = (1 - i / (TRAIL_POINTS - 1)) * width;
      const drop = i * 0.011;
      const rx = rightVec.x * taper;
      const ry = rightVec.y * taper;
      const rz = rightVec.z * taper;

      const base = i * 6;
      positions[base] = p.x - rx;
      positions[base + 1] = p.y - ry - drop;
      positions[base + 2] = p.z - rz;
      positions[base + 3] = p.x + rx;
      positions[base + 4] = p.y + ry - drop;
      positions[base + 5] = p.z + rz;
    }
    posAttr.needsUpdate = true;
  };

  return { mesh, updateTrail, resetTrail };
}

export const OrigamiCanvas: React.FC<OrigamiCanvasProps> = ({
  phase,
  mode,
  cameraPreset,
  paperTheme,
  invertPitch,
  runId,
  regroupSignal,
  takeoffSignal,
  returnRunwaySignal,
  p2pRole,
  throttleRef,
  touchInputRef,
  remotePeerRef,
  partnerMarkerRef,
  onSendPeerState,
  onHudUpdate,
  onPhaseChange,
  onToggleDock,
  onCycleCamera,
}) => {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const phaseRef = useRef<GamePhase>(phase);
  const modeRef = useRef<GameMode>(mode);
  const cameraPresetRef = useRef<CameraPreset>(cameraPreset);
  const paperThemeRef = useRef<PaperThemeId>(paperTheme);
  const invertPitchRef = useRef<boolean>(invertPitch);
  const p2pRoleRef = useRef<P2PRole>(p2pRole);
  const onSendPeerStateRef = useRef(onSendPeerState);
  const onHudUpdateRef = useRef(onHudUpdate);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onToggleDockRef = useRef(onToggleDock);
  const onCycleCameraRef = useRef(onCycleCamera);
  const planeRigRef = useRef<OrigamiPlaneRig | null>(null);
  const resetFlightFnRef = useRef<(() => void) | null>(null);
  const regroupFnRef = useRef<(() => void) | null>(null);
  const takeoffFnRef = useRef<(() => void) | null>(null);
  const returnRunwayFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    cameraPresetRef.current = cameraPreset;
  }, [cameraPreset]);

  useEffect(() => {
    paperThemeRef.current = paperTheme;
  }, [paperTheme]);

  useEffect(() => {
    invertPitchRef.current = invertPitch;
  }, [invertPitch]);

  useEffect(() => {
    p2pRoleRef.current = p2pRole;
  }, [p2pRole]);

  useEffect(() => {
    onSendPeerStateRef.current = onSendPeerState;
    onHudUpdateRef.current = onHudUpdate;
    onPhaseChangeRef.current = onPhaseChange;
    onToggleDockRef.current = onToggleDock;
    onCycleCameraRef.current = onCycleCamera;
  }, [onSendPeerState, onHudUpdate, onPhaseChange, onToggleDock, onCycleCamera]);

  useEffect(() => {
    if (!planeRigRef.current) return;
    if (paperTheme === 'cream') {
      planeRigRef.current.setPaperTheme('#FAF6F0', '#FF6B4A');
    } else if (paperTheme === 'coral') {
      planeRigRef.current.setPaperTheme('#FFEAE3', '#F4B942');
    } else if (paperTheme === 'gold') {
      planeRigRef.current.setPaperTheme('#FFF5DC', '#FF6B4A');
    }
  }, [paperTheme]);

  useEffect(() => {
    if (runId > 0 && resetFlightFnRef.current) {
      resetFlightFnRef.current();
    }
  }, [runId]);

  useEffect(() => {
    if (regroupSignal > 0 && regroupFnRef.current) {
      regroupFnRef.current();
    }
  }, [regroupSignal]);

  useEffect(() => {
    if (takeoffSignal > 0 && takeoffFnRef.current) {
      takeoffFnRef.current();
    }
  }, [takeoffSignal]);

  useEffect(() => {
    if (returnRunwaySignal > 0 && returnRunwayFnRef.current) {
      returnRunwayFnRef.current();
    }
  }, [returnRunwaySignal]);

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    // 1. Software WebGL Guard
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    // 2. Renderer Configuration
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.75));
    renderer.setSize(mount.clientWidth || window.innerWidth, mount.clientHeight || window.innerHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    // 3. Scene, Golden-Hour Horizon Fog & RoomEnvironment IBL
    const scene = new THREE.Scene();
    const horizonHex = '#F6DFCC';
    scene.background = new THREE.Color(horizonHex);
    // Fog blends newly streamed distant islands smoothly at the horizon (~210m)
    scene.fog = new THREE.FogExp2(horizonHex, 0.0032);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // 4. Camera Setup
    const camera = new THREE.PerspectiveCamera(
      58,
      (mount.clientWidth || window.innerWidth) / (mount.clientHeight || window.innerHeight),
      0.15,
      650
    );

    // 5. Golden-Hour Sky Dome + Origami Sun Disc (Follows camera infinitely)
    const skyCanvas = document.createElement('canvas');
    skyCanvas.width = 32;
    skyCanvas.height = 256;
    const skyCtx = skyCanvas.getContext('2d')!;
    const skyGrad = skyCtx.createLinearGradient(0, 0, 0, 256);
    skyGrad.addColorStop(0.0, '#78B4E8');
    skyGrad.addColorStop(0.35, '#B6DAF4');
    skyGrad.addColorStop(0.62, '#F7DEC8');
    skyGrad.addColorStop(1.0, '#F5CEB0');
    skyCtx.fillStyle = skyGrad;
    skyCtx.fillRect(0, 0, 32, 256);

    const skyTex = new THREE.CanvasTexture(skyCanvas);
    skyTex.colorSpace = THREE.SRGBColorSpace;
    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(560, 18, 12),
      new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      })
    );
    scene.add(skyDome);

    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(32, 10),
      new THREE.MeshBasicMaterial({
        color: '#FFF6E0',
        fog: false,
      })
    );
    scene.add(sunDisc);

    // 6. Balanced Lighting Rig (Optimized 1024x1024 Soft Shadow Map)
    const hemiLight = new THREE.HemisphereLight('#CBE7FF', '#F5BF96', 1.25);
    hemiLight.position.set(0, 120, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#FFF1D4', 2.2);
    sunLight.position.set(75, 110, -85);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    const shadowBound = 62;
    sunLight.shadow.camera.left = -shadowBound;
    sunLight.shadow.camera.right = shadowBound;
    sunLight.shadow.camera.top = shadowBound;
    sunLight.shadow.camera.bottom = -shadowBound;
    sunLight.shadow.camera.near = 10;
    sunLight.shadow.camera.far = 250;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight('#FFB87A', 0.65);
    rimLight.position.set(-70, 45, 90);
    scene.add(rimLight);

    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const paperTextures = getPaperTextures(maxAniso);

    // 7. Build Fixed Object Pools for Zero-Allocation Infinite World Streaming
    const planeRig = createOrigamiPlane(paperTextures);
    planeRigRef.current = planeRig;
    scene.add(planeRig.group);

    const leftTrail = createRibbonTrailMesh('#FFF9F0');
    const rightTrail = createRibbonTrailMesh('#FFF9F0');
    scene.add(leftTrail.mesh);
    scene.add(rightTrail.mesh);

    // Pre-built Remote Partner Origami Glider + Sky Beacon + Ribbon Trails (Pure WebRTC P2P)
    const partnerRig = createOrigamiPlane(paperTextures);
    partnerRig.setPaperTheme('#EEF7FC', '#2E8BC0');
    partnerRig.group.visible = false;
    scene.add(partnerRig.group);

    const partnerBeaconGeo = new THREE.OctahedronGeometry(0.62, 0);
    const partnerBeaconMat = new THREE.MeshStandardMaterial({
      color: '#38A3D1',
      emissive: '#2E8BC0',
      emissiveIntensity: 0.55,
      roughness: 0.45,
      flatShading: true,
    });
    const partnerBeacon = new THREE.Mesh(partnerBeaconGeo, partnerBeaconMat);
    partnerBeacon.position.set(0, 2.5, 0);
    partnerRig.group.add(partnerBeacon);

    const partnerLeftTrail = createRibbonTrailMesh('#6FD0F5');
    const partnerRightTrail = createRibbonTrailMesh('#6FD0F5');
    partnerLeftTrail.mesh.visible = false;
    partnerRightTrail.mesh.visible = false;
    scene.add(partnerLeftTrail.mesh);
    scene.add(partnerRightTrail.mesh);

    const partnerVisual = {
      pos: new THREE.Vector3(RUNWAY_SPEC.guestBayX, RUNWAY_SURFACE_Y, RUNWAY_SPEC.startZ),
      pitch: 0.03,
      yaw: 0,
      roll: 0,
      initialized: false,
      appliedTheme: '' as string,
      p2pSendAccumulator: 0,
    };

    // Permanent Origami Floating Sky Runway Island (Start Point & Home Landing Strip)
    const runwayObj = createOrigamiRunway(RUNWAY_SPEC, paperTextures);
    scene.add(runwayObj.group);

    // Pooled Floating Origami Islands (14 pre-built composite groups)
    const islandInstances: PooledIslandInstance[] = [];
    for (const spec of ISLAND_SPECS) {
      const group = createFloatingIsland(spec, paperTextures);
      scene.add(group);
      islandInstances.push({
        spec,
        group,
        x: spec.position[0],
        y: spec.position[1],
        z: spec.position[2],
        radius: spec.radius,
        height: spec.height,
      });
    }

    // Pooled Target Rings (15 pre-built composite groups)
    const ringObjects: TargetRingObject[] = [];
    for (const spec of RING_SPECS) {
      const ringObj = createTargetRing(spec, paperTextures);
      ringObjects.push(ringObj);
      scene.add(ringObj.group);
    }

    // Pooled Thermal Updrafts (5 pre-built composite groups)
    const thermalObjects: ThermalColumnObject[] = [];
    for (const spec of THERMAL_SPECS) {
      const thermalObj = createThermalUpdraft(spec, paperTextures);
      thermalObjects.push(thermalObj);
      scene.add(thermalObj.group);
    }

    // Pooled Origami Paper Clouds (18 pre-built composite groups)
    const cloudObjects: Array<{ spec: (typeof CLOUD_SPECS)[number]; group: THREE.Group }> = [];
    for (const spec of CLOUD_SPECS) {
      const cloudGroup = createOrigamiCloud(spec, paperTextures);
      cloudObjects.push({ spec, group: cloudGroup });
      scene.add(cloudGroup);
    }

    // 8. Single InstancedMesh for Pooled Paper-Confetti Triangles
    const confettiGeo = new THREE.ConeGeometry(0.45, 0.78, 3);
    const confettiMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.75,
      flatShading: true,
      side: THREE.DoubleSide,
    });
    const confettiInstanced = new THREE.InstancedMesh(
      confettiGeo,
      confettiMat,
      CONFETTI_POOL_SIZE
    );
    confettiInstanced.frustumCulled = false;

    const confettiPalette = [
      new THREE.Color('#FF6B4A'),
      new THREE.Color('#F4B942'),
      new THREE.Color('#FAF6F0'),
      new THREE.Color('#7BAE7F'),
    ];
    const confettiPool: ConfettiPieceData[] = [];
    _dummyScale.set(0, 0, 0);
    _dummyMat4.makeScale(0, 0, 0);

    for (let i = 0; i < CONFETTI_POOL_SIZE; i++) {
      confettiInstanced.setColorAt(i, confettiPalette[i % confettiPalette.length]);
      confettiInstanced.setMatrixAt(i, _dummyMat4);
      confettiPool.push({
        position: new THREE.Vector3(),
        rotation: new THREE.Euler(),
        velocity: new THREE.Vector3(),
        rotVelocity: new THREE.Vector3(),
        life: 0,
        maxLife: 1.5,
        active: false,
      });
    }
    if (confettiInstanced.instanceColor) {
      confettiInstanced.instanceColor.needsUpdate = true;
    }
    confettiInstanced.instanceMatrix.needsUpdate = true;
    scene.add(confettiInstanced);

    let activeConfettiCount = 0;

    const spawnConfettiBurst = (origin: THREE.Vector3, count = 28) => {
      let spawned = 0;
      for (let i = 0; i < confettiPool.length && spawned < count; i++) {
        const piece = confettiPool[i];
        if (!piece.active) {
          piece.active = true;
          activeConfettiCount++;
          piece.life = 0;
          piece.maxLife = 1.15 + Math.random() * 0.75;
          piece.position.copy(origin);
          piece.rotation.set(
            Math.random() * Math.PI,
            Math.random() * Math.PI,
            Math.random() * Math.PI
          );

          const theta = Math.random() * Math.PI * 2;
          const phi = (Math.random() - 0.35) * Math.PI;
          const speed = 7 + Math.random() * 14;
          piece.velocity.set(
            Math.cos(theta) * Math.cos(phi) * speed,
            Math.sin(phi) * speed + 4,
            Math.sin(theta) * Math.cos(phi) * speed
          );
          piece.rotVelocity.set(
            (Math.random() - 0.5) * 12,
            (Math.random() - 0.5) * 12,
            (Math.random() - 0.5) * 12
          );
          spawned++;
        }
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // 9. Flight Physics, Runway State Machine & Infinite World State
    const state = {
      pos: new THREE.Vector3(...INITIAL_PLANE_POS),
      yaw: 0,
      pitch: 0.03,
      roll: 0,
      smoothPitchInput: 0,
      smoothRollInput: 0,
      yawVelocity: 0,
      airspeed: 0,
      verticalLift: 0,
      flightState: 'parked' as FlightSurfaceState,
      hasBeenAirborne: false,
      takeoffGraceTimer: 0,
      takeoffClimbTimer: 0,
      vrCueShown: false,
      landingAwardCooldown: 0,
      landingsCount: 0,
      boostTimer: 0,
      boostCooldown: 0,
      flutterAnimTimer: 0,
      hitstopTimer: 0,
      cameraShake: 0,
      islandHitCooldown: 0,
      inThermal: false,
      wasInThermal: false,
      score: 0,
      combo: 1,
      comboTimer: 0,
      ringsCollected: 0,
      nextTargetRingIdx: 0,
      timeRemaining: FLIGHT_DURATION_SECONDS,
      lastEventText: 'Parked on runway — increase speed (E / Shift) to 19 kts, then pull up to climb',
      eventTextTimer: 5.0,
      hudSyncAccumulator: 0,
      titleOrbitAngle: 0,
      streamSeed: 4242,
    };

    // Fast deterministic PRNG for infinite world placement
    const nextStreamRand = () => {
      state.streamSeed = (state.streamSeed * 16807) % 2147483647;
      return (state.streamSeed - 1) / 2147483646;
    };

    /**
     * Finds a clear forward coordinate ahead of the plane's flight heading
     * that doesn't collide with existing pooled islands or the permanent Home Runway.
     */
    const findClearSpawnXZ = (
      minClearance: number,
      minDist = STREAM_SPAWN_MIN,
      maxDist = STREAM_SPAWN_MAX,
      spreadAngle = 1.45,
      excludeIslandIdx = -1
    ): [number, number] => {
      // Forward heading direction in world XZ: (-sin(yaw), -cos(yaw))
      for (let attempt = 0; attempt < 12; attempt++) {
        const angleOffset = (nextStreamRand() - 0.5) * 2 * spreadAngle;
        const spawnYaw = state.yaw + angleOffset;
        const dist = minDist + nextStreamRand() * (maxDist - minDist);
        const cx = state.pos.x - Math.sin(spawnYaw) * dist;
        const cz = state.pos.z - Math.cos(spawnYaw) * dist;

        // Keep permanent Home Runway airspace clear
        if (
          Math.abs(cx - RUNWAY_SPEC.centerX) < 34 + minClearance * 0.4 &&
          cz > RUNWAY_MIN_Z - 28 &&
          cz < RUNWAY_MAX_Z + 28
        ) {
          continue;
        }

        let clear = true;
        for (let i = 0; i < islandInstances.length; i++) {
          if (i === excludeIslandIdx) continue;
          const isl = islandInstances[i];
          const dx = cx - isl.x;
          const dz = cz - isl.z;
          const req = isl.radius + minClearance;
          if (dx * dx + dz * dz < req * req) {
            clear = false;
            break;
          }
        }
        if (clear) return [cx, cz];
      }
      // Fallback further ahead along heading
      const fallbackYaw = state.yaw + (nextStreamRand() - 0.5) * 1.2;
      return [
        state.pos.x - Math.sin(fallbackYaw) * (maxDist + 15),
        state.pos.z - Math.cos(fallbackYaw) * (maxDist + 15),
      ];
    };

    /**
     * Streams pooled islands, target rings, thermal updrafts, and clouds endlessly around the plane.
     */
    const updateInfiniteWorldStream = () => {
      const px = state.pos.x;
      const pz = state.pos.z;
      const cullSq = STREAM_CULL_RADIUS * STREAM_CULL_RADIUS;

      // 1. Recycle Floating Islands that fall > 230m behind/away
      for (let i = 0; i < islandInstances.length; i++) {
        const isl = islandInstances[i];
        const dx = isl.x - px;
        const dz = isl.z - pz;
        if (dx * dx + dz * dz > cullSq) {
          const [nx, nz] = findClearSpawnXZ(isl.radius + 18, 150, 220, 1.5, i);
          const ny = 18 + nextStreamRand() * 26;
          isl.x = nx;
          isl.y = ny;
          isl.z = nz;
          isl.group.position.set(nx, ny, nz);
          isl.group.rotation.y = nextStreamRand() * Math.PI * 2;
          isl.group.updateMatrixWorld(true);
        }
      }

      // 2. Recycle Target Rings that fall > 230m away or were collected > 85m behind
      for (let i = 0; i < ringObjects.length; i++) {
        const r = ringObjects[i];
        const dx = r.group.position.x - px;
        const dz = r.group.position.z - pz;
        const distSq = dx * dx + dz * dz;

        if (distSq > cullSq || (r.collected && distSq > 95 * 95)) {
          const [nx, nz] = findClearSpawnXZ(12, 115, 205, 1.25);
          const ny = 24 + nextStreamRand() * 26;
          r.group.position.set(nx, ny, nz);

          // Orient ring toward the flight path
          const lookX = nx - Math.sin(state.yaw) * 25;
          const lookZ = nz - Math.cos(state.yaw) * 25;
          r.group.lookAt(lookX, ny, lookZ);

          r.collected = false;
          r.respawnTimer = 0;
          r.group.visible = true;
          r.group.scale.setScalar(1);
        }
      }

      // 3. Recycle Thermal Updraft Columns that fall > 230m away
      for (let i = 0; i < thermalObjects.length; i++) {
        const t = thermalObjects[i];
        const dx = t.group.position.x - px;
        const dz = t.group.position.z - pz;
        if (dx * dx + dz * dz > cullSq) {
          const [nx, nz] = findClearSpawnXZ(14, 135, 210, 1.35);
          t.group.position.set(nx, 5, nz);
        }
      }

      // 4. Recycle Origami Paper Clouds that drift > 275m away
      const cloudCullSq = CLOUD_CULL_RADIUS * CLOUD_CULL_RADIUS;
      for (let i = 0; i < cloudObjects.length; i++) {
        const c = cloudObjects[i];
        const dx = c.group.position.x - px;
        const dz = c.group.position.z - pz;
        if (dx * dx + dz * dz > cloudCullSq) {
          const angle = state.yaw + (nextStreamRand() - 0.5) * Math.PI * 1.4;
          const dist = 160 + nextStreamRand() * 100;
          c.group.position.set(
            px - Math.sin(angle) * dist,
            54 + nextStreamRand() * 26,
            pz - Math.cos(angle) * dist
          );
        }
      }

      // 5. Pick the best uncollected target ring ahead of (or nearest to) the player
      let bestIdx = state.nextTargetRingIdx;
      let bestScore = Infinity;
      const fwdX = -Math.sin(state.yaw);
      const fwdZ = -Math.cos(state.yaw);

      for (let i = 0; i < ringObjects.length; i++) {
        const r = ringObjects[i];
        if (r.collected) continue;
        const rx = r.group.position.x - px;
        const rz = r.group.position.z - pz;
        const dist = Math.sqrt(rx * rx + rz * rz);
        const dot = (rx * fwdX + rz * fwdZ) / Math.max(1, dist);
        // Prefer rings in front of the glider (dot > 0)
        const weightedDist = dot > -0.15 ? dist * (1.15 - dot * 0.35) : dist * 2.4;
        if (weightedDist < bestScore) {
          bestScore = weightedDist;
          bestIdx = i;
        }
      }
      state.nextTargetRingIdx = bestIdx;
    };

    const getRunwayBayX = () => {
      if (p2pRoleRef.current === 'host') return RUNWAY_SPEC.hostBayX;
      if (p2pRoleRef.current === 'guest') return RUNWAY_SPEC.guestBayX;
      return RUNWAY_SPEC.centerX;
    };

    const parkOnRunway = (message: string) => {
      state.pos.set(getRunwayBayX(), RUNWAY_SURFACE_Y, RUNWAY_SPEC.startZ);
      state.yaw = 0;
      state.pitch = 0.03;
      state.roll = 0;
      state.smoothPitchInput = 0;
      state.smoothRollInput = 0;
      state.yawVelocity = 0;
      state.airspeed = 0;
      throttleRef.current = 0;
      state.verticalLift = 0;
      state.flightState = 'parked';
      state.takeoffGraceTimer = 0;
      state.takeoffClimbTimer = 0;
      state.vrCueShown = false;
      state.boostTimer = 0;
      state.boostCooldown = 0;
      state.flutterAnimTimer = 0;
      state.hitstopTimer = 0;
      state.cameraShake = 0;
      state.inThermal = false;
      state.wasInThermal = false;
      state.lastEventText = message;
      state.eventTextTimer = 5.0;

      _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
      planeRig.group.position.copy(state.pos);
      planeRig.group.rotation.copy(_euler);
      planeRig.group.updateMatrixWorld(true);

      _shadowAnchor.copy(state.pos);
      sunLight.position.set(state.pos.x + 65, state.pos.y + 95, state.pos.z - 70);
      sunLight.target.position.copy(state.pos);
      sunLight.target.updateMatrixWorld();

      _leftTipWorld.copy(planeRig.leftWingtipLocal).applyMatrix4(planeRig.group.matrixWorld);
      _rightTipWorld.copy(planeRig.rightWingtipLocal).applyMatrix4(planeRig.group.matrixWorld);
      leftTrail.resetTrail(_leftTipWorld);
      rightTrail.resetTrail(_rightTipWorld);
      leftTrail.mesh.visible = false;
      rightTrail.mesh.visible = false;

      camera.position.set(state.pos.x, state.pos.y + 3.2, state.pos.z + 10.5);
      camera.lookAt(state.pos.x, state.pos.y + 0.6, state.pos.z - 14);
    };

    const resetFlight = () => {
      state.hasBeenAirborne = false;
      state.landingAwardCooldown = 0;
      state.landingsCount = 0;
      state.islandHitCooldown = 0;
      state.score = 0;
      state.combo = 1;
      state.comboTimer = 0;
      state.ringsCollected = 0;
      state.nextTargetRingIdx = 0;
      state.timeRemaining = FLIGHT_DURATION_SECONDS;
      state.streamSeed = 4242;

      // Restore initial island positions
      islandInstances.forEach((isl) => {
        isl.x = isl.spec.position[0];
        isl.y = isl.spec.position[1];
        isl.z = isl.spec.position[2];
        isl.group.position.set(isl.x, isl.y, isl.z);
        isl.group.rotation.y = 0;
        isl.group.updateMatrixWorld(true);
      });

      // Restore initial ring positions
      ringObjects.forEach((r, idx) => {
        r.collected = false;
        r.respawnTimer = 0;
        r.group.position.set(...r.spec.position);
        r.group.lookAt(...r.spec.lookAt);
        r.group.visible = true;
        r.group.scale.setScalar(1);
        r.beaconGroup.visible = idx === 0;
      });

      // Restore initial thermal positions
      thermalObjects.forEach((t) => {
        t.group.position.set(...t.spec.position);
      });

      // Restore initial cloud positions
      cloudObjects.forEach((c) => {
        c.group.position.set(...c.spec.position);
      });

      parkOnRunway('Ready on runway — increase speed (E / Shift / Space) to 19 kts, then pull up to climb');
    };

    resetFlightFnRef.current = resetFlight;
    returnRunwayFnRef.current = () => {
      parkOnRunway('Returned to runway — build speed to 19 kts, then pull up to climb');
    };
    takeoffFnRef.current = () => {
      if (state.flightState === 'parked' || state.flightState === 'landed' || state.flightState === 'taxiing') {
        if (state.airspeed >= 19.0) {
          // Mouse/UI rotate assist once already at V_R rotation speed
          state.pitch = Math.max(state.pitch, 0.16);
          state.flutterAnimTimer = 0.35;
        } else {
          // Engage full takeoff thrust so speed builds smoothly down the runway
          throttleRef.current = Math.max(throttleRef.current, 0.9);
          state.flightState = 'taxiing';
          state.flutterAnimTimer = 0.28;
          state.lastEventText = 'Takeoff power set — build to 19 kts, then pull up to climb!';
          state.eventTextTimer = 3.2;
          audioEngine.playFlutterBoost();
        }
      }
    };
    regroupFnRef.current = () => {
      const remote = remotePeerRef.current;
      if (!remote.connected || !remote.hasPose) return;
      // If partner is parked on the runway, park next to them on the runway!
      if (isOverRunwayDeck(remote.x, remote.z) && remote.airspeed < 5) {
        parkOnRunway(`Parked beside ${remote.name} on the runway`);
        return;
      }
      // Otherwise place local glider gracefully 16m behind and slightly above partner's wing
      const behindX = Math.sin(remote.yaw) * 16 + Math.cos(remote.yaw) * 5;
      const behindZ = Math.cos(remote.yaw) * 16 - Math.sin(remote.yaw) * 5;
      state.flightState = 'airborne';
      state.hasBeenAirborne = true;
      state.takeoffGraceTimer = 1.0;
      state.pos.set(
        remote.x + behindX,
        THREE.MathUtils.clamp(remote.y + 2.2, PLAYABLE_MIN_ALTITUDE + 2, PLAYABLE_MAX_ALTITUDE - 4),
        remote.z + behindZ
      );
      state.yaw = remote.yaw;
      state.pitch = THREE.MathUtils.clamp(remote.pitch, -0.3, 0.3);
      state.roll = 0;
      state.airspeed = Math.max(24, remote.airspeed);
      throttleRef.current = Math.max(0.45, throttleRef.current);
      state.lastEventText = `Regrouped alongside ${remote.name}`;
      state.eventTextTimer = 2.8;

      _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
      planeRig.group.position.copy(state.pos);
      planeRig.group.rotation.copy(_euler);
      planeRig.group.updateMatrixWorld(true);
      _leftTipWorld.copy(planeRig.leftWingtipLocal).applyMatrix4(planeRig.group.matrixWorld);
      _rightTipWorld.copy(planeRig.rightWingtipLocal).applyMatrix4(planeRig.group.matrixWorld);
      leftTrail.resetTrail(_leftTipWorld);
      rightTrail.resetTrail(_rightTipWorld);
      leftTrail.mesh.visible = true;
      rightTrail.mesh.visible = true;
    };
    resetFlight();

    // 10. Keyboard Input Handling
    const heldKeys = new Set<string>();
    let justPressedBoost = false;

    const handleKeyDown = (e: KeyboardEvent) => {
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') {
        return;
      }
      const code = e.code;
      if (
        code === 'KeyW' ||
        code === 'KeyS' ||
        code === 'KeyA' ||
        code === 'KeyD' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        if (phaseRef.current === 'playing') {
          e.preventDefault();
        }
      }

      if (code === 'Escape') {
        if (phaseRef.current === 'playing') {
          onPhaseChangeRef.current('paused');
        } else if (phaseRef.current === 'paused') {
          onPhaseChangeRef.current('playing');
        }
        return;
      }

      if (code === 'KeyH' && !e.repeat) {
        onToggleDockRef.current();
        return;
      }

      if ((code === 'KeyC' || code === 'KeyV') && !e.repeat) {
        onCycleCameraRef.current();
        return;
      }

      if (code === 'Space' && !e.repeat && phaseRef.current === 'playing') {
        justPressedBoost = true;
      }

      heldKeys.add(code);
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      heldKeys.delete(e.code);
    };

    const handleBlur = () => {
      heldKeys.clear();
      justPressedBoost = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    const handleResize = () => {
      if (!mount) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // 11. Frame-Paced 60fps Game Loop
    let frameId = 0;
    let isDisposed = false;
    const clock = new THREE.Clock();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (isDisposed) return;
        const syncState = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (sync && syncState === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (isDisposed) return;

      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.getElapsedTime();
      const currentPhase = phaseRef.current;

      // Gently drift clouds & animate Origami Runway windsock + control tower radar
      for (const c of cloudObjects) {
        c.group.position.x += c.spec.speed * dt;
      }
      runwayObj.radarDishGroup.rotation.y += dt * 1.15;
      runwayObj.windsockGroup.rotation.y = Math.sin(elapsed * 2.1) * 0.22;
      runwayObj.windsockGroup.rotation.z = -0.12 + Math.sin(elapsed * 3.8) * 0.08;

      // Animate InstancedMesh thermal particles
      _dummyScale.set(1, 1, 1);
      for (const thermal of thermalObjects) {
        const particles = thermal.particles;
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.yOffset = (p.yOffset + p.speed * dt) % thermal.spec.height;
          p.angle += p.spinSpeed * dt;
          _dummyPos.set(
            Math.cos(p.angle) * p.radius,
            p.yOffset,
            Math.sin(p.angle) * p.radius
          );
          _dummyEuler.set(0, -p.angle, Math.sin(elapsed * 3 + p.angle) * 0.35);
          _dummyQuat.setFromEuler(_dummyEuler);
          _dummyMat4.compose(_dummyPos, _dummyQuat, _dummyScale);
          thermal.instancedPetals.setMatrixAt(i, _dummyMat4);
        }
        thermal.instancedPetals.instanceMatrix.needsUpdate = true;
      }

      // Rotate and gently bob target rings
      ringObjects.forEach((r, idx) => {
        if (!r.collected) {
          r.outerMesh.rotation.z += dt * 0.45;
          r.innerMesh.rotation.z -= dt * 0.7;
          const isNext = idx === state.nextTargetRingIdx;
          r.beaconGroup.visible = isNext;
          if (isNext) {
            r.beaconGroup.position.y = Math.sin(elapsed * 4.5) * 0.55;
            r.beaconGroup.rotation.y = elapsed * 2.2;
          }
        } else {
          r.respawnTimer -= dt;
          if (r.respawnTimer <= 0) {
            r.collected = false;
            r.group.visible = true;
            r.group.scale.setScalar(1);
          }
        }
      });

      // Update InstancedMesh confetti particles only when active > 0
      if (activeConfettiCount > 0) {
        for (let i = 0; i < confettiPool.length; i++) {
          const piece = confettiPool[i];
          if (!piece.active) continue;

          piece.life += dt;
          if (piece.life >= piece.maxLife) {
            piece.active = false;
            activeConfettiCount = Math.max(0, activeConfettiCount - 1);
            _dummyMat4.makeScale(0, 0, 0);
            confettiInstanced.setMatrixAt(i, _dummyMat4);
          } else {
            piece.velocity.y -= 9.5 * dt;
            piece.velocity.multiplyScalar(1 - 1.4 * dt);
            piece.position.addScaledVector(piece.velocity, dt);
            piece.rotation.x += piece.rotVelocity.x * dt;
            piece.rotation.y += piece.rotVelocity.y * dt;
            piece.rotation.z += piece.rotVelocity.z * dt;

            const remain = Math.max(0.05, 1 - piece.life / piece.maxLife);
            _dummyScale.setScalar(remain);
            _dummyQuat.setFromEuler(piece.rotation);
            _dummyMat4.compose(piece.position, _dummyQuat, _dummyScale);
            confettiInstanced.setMatrixAt(i, _dummyMat4);
          }
        }
        confettiInstanced.instanceMatrix.needsUpdate = true;
      }

      if (currentPhase === 'title') {
        // Keep the paper plane parked on the Origami Sky Runway while the camera gently orbits
        const bayX = getRunwayBayX();
        state.pos.set(bayX, RUNWAY_SURFACE_Y, RUNWAY_SPEC.startZ);
        state.yaw = 0;
        state.pitch = 0.03;
        state.roll = 0;
        state.airspeed = 0;

        planeRig.group.position.copy(state.pos);
        _euler.set(0.03, 0, 0, 'YXZ');
        planeRig.group.rotation.copy(_euler);
        planeRig.leftWingGroup.rotation.z = Math.sin(elapsed * 2.2) * 0.008;
        planeRig.rightWingGroup.rotation.z = -Math.sin(elapsed * 2.2) * 0.008;
        planeRig.group.updateMatrixWorld(true);
        leftTrail.mesh.visible = false;
        rightTrail.mesh.visible = false;

        state.titleOrbitAngle += dt * 0.18;
        const camAngle = 0.55 + Math.sin(state.titleOrbitAngle) * 0.52;
        const camDist = 22;
        const camX = RUNWAY_SPEC.centerX + Math.sin(camAngle) * camDist;
        const camZ = RUNWAY_SPEC.startZ + Math.cos(camAngle) * camDist * 0.92;
        const camY = RUNWAY_SURFACE_Y + 7.5 + Math.sin(elapsed * 0.55) * 1.1;

        camera.position.set(camX, camY, camZ);
        camera.up.set(0, 1, 0);
        camera.lookAt(RUNWAY_SPEC.centerX, RUNWAY_SURFACE_Y + 1.2, RUNWAY_SPEC.centerZ + 4);
        skyDome.position.copy(camera.position);
        sunDisc.position.set(camera.position.x + 190, camera.position.y + 150, camera.position.z - 340);
        sunDisc.lookAt(camera.position);

        audioEngine.updateWind(0, false, false);
      } else if (currentPhase === 'playing') {
        if (state.hitstopTimer > 0) {
          state.hitstopTimer -= dt;
        } else {
          // 1. Read Raw Pitch & Roll Inputs
          let rawPitchInput = 0;
          let rawRollInput = 0;

          const wHeld = heldKeys.has('KeyW') || heldKeys.has('ArrowUp');
          const sHeld = heldKeys.has('KeyS') || heldKeys.has('ArrowDown');
          const aHeld = heldKeys.has('KeyA') || heldKeys.has('ArrowLeft');
          const dHeld = heldKeys.has('KeyD') || heldKeys.has('ArrowRight');

          if (wHeld) rawPitchInput -= 1;
          if (sHeld) rawPitchInput += 1;
          if (invertPitchRef.current) {
            rawPitchInput = -rawPitchInput;
          }

          if (aHeld) rawRollInput += 1;
          if (dHeld) rawRollInput -= 1;

          const touch = touchInputRef.current;
          if (Math.abs(touch.pitch) > 0.04) {
            const tp = invertPitchRef.current ? -touch.pitch : touch.pitch;
            rawPitchInput = THREE.MathUtils.clamp(rawPitchInput + tp, -1, 1);
          }
          if (Math.abs(touch.roll) > 0.04) {
            rawRollInput = THREE.MathUtils.clamp(rawRollInput - touch.roll, -1, 1);
          }

          // Sub-frame exponential input smoothing
          state.smoothPitchInput = THREE.MathUtils.damp(
            state.smoothPitchInput,
            rawPitchInput,
            14.0,
            dt
          );
          state.smoothRollInput = THREE.MathUtils.damp(
            state.smoothRollInput,
            rawRollInput,
            13.0,
            dt
          );

          // Speed / Throttle Control (E / Shift / + to accelerate, Q / Ctrl / - to slow down, plus touch/UI)
          const accelHeld =
            heldKeys.has('KeyE') ||
            heldKeys.has('ShiftLeft') ||
            heldKeys.has('ShiftRight') ||
            heldKeys.has('Equal') ||
            heldKeys.has('NumpadAdd');
          const decelHeld =
            heldKeys.has('KeyQ') ||
            heldKeys.has('ControlLeft') ||
            heldKeys.has('ControlRight') ||
            heldKeys.has('Minus') ||
            heldKeys.has('NumpadSubtract');

          let throttleDelta = 0;
          if (accelHeld) throttleDelta += 1;
          if (decelHeld) throttleDelta -= 1;
          if (touch.throttleRate !== 0) {
            throttleDelta = THREE.MathUtils.clamp(throttleDelta + touch.throttleRate, -1, 1);
          }

          if (throttleDelta !== 0) {
            throttleRef.current = THREE.MathUtils.clamp(
              throttleRef.current + throttleDelta * 0.58 * dt,
              0,
              1
            );
          }

          const brakeHeld = heldKeys.has('KeyB');
          if (state.takeoffGraceTimer > 0) {
            state.takeoffGraceTimer = Math.max(0, state.takeoffGraceTimer - dt);
          }
          if (state.takeoffClimbTimer > 0) {
            state.takeoffClimbTimer = Math.max(0, state.takeoffClimbTimer - dt);
          }
          if (state.landingAwardCooldown > 0) {
            state.landingAwardCooldown = Math.max(0, state.landingAwardCooldown - dt);
          }

          // Spacebar or Touch Button: Takeoff Power (TO/GA) on runway, Paper-Flutter Boost when airborne
          if (state.boostCooldown > 0) {
            state.boostCooldown = Math.max(0, state.boostCooldown - dt);
          }
          if (justPressedBoost || touch.boostRequested) {
            if (state.flightState !== 'airborne') {
              throttleRef.current = Math.max(throttleRef.current, 0.9);
              state.flightState = 'taxiing';
              state.flutterAnimTimer = 0.28;
              const climbKeyHint = invertPitchRef.current ? 'W / ↑' : 'S / ↓';
              state.lastEventText =
                state.airspeed >= 19.0
                  ? `V_R reached! Pull up (${climbKeyHint}) to climb off the runway!`
                  : `Takeoff thrust engaged — reach 19 kts, then pull up (${climbKeyHint}) to climb!`;
              state.eventTextTimer = 3.2;
              audioEngine.playFlutterBoost();
            } else if (state.boostCooldown <= 0) {
              state.boostCooldown = BOOST_COOLDOWN_SECONDS;
              state.boostTimer = Math.max(state.boostTimer, 1.45);
              state.flutterAnimTimer = 0.55;
              state.airspeed = Math.min(64, state.airspeed + 12.5);
              state.lastEventText = 'Paper-Flutter Boost!';
              state.eventTextTimer = 2.0;
              audioEngine.playFlutterBoost();
            }
          }
          justPressedBoost = false;
          touch.boostRequested = false;

          if (state.flightState !== 'airborne') {
            // =================================================================
            // GROUNDED RUNWAY PHYSICS (Real Acceleration Roll → V_R → Rotate & Climb)
            // =================================================================
            const VR_SPEED = 19.0;
            state.inThermal = false;
            state.wasInThermal = false;
            state.verticalLift = 0;

            if (throttleRef.current > 0.04 && (state.flightState === 'parked' || state.flightState === 'landed')) {
              state.flightState = 'taxiing';
            }

            // Progressive runway thrust acceleration (builds realistically from 0 up to 42 kts)
            const targetRollSpeed =
              throttleRef.current > 0.03 ? THREE.MathUtils.lerp(3.5, 42.0, throttleRef.current) : 0;
            const groundAccelRate = targetRollSpeed > state.airspeed ? 1.05 : 2.15;
            const brakeDecel = brakeHeld || (decelHeld && throttleRef.current <= 0.04) ? 15.0 : 0;

            state.airspeed = THREE.MathUtils.clamp(
              state.airspeed + (targetRollSpeed - state.airspeed) * groundAccelRate * dt - brakeDecel * dt,
              0,
              44.0
            );

            // Trigger V_R audio/HUD callout as soon as rotation speed is reached during takeoff roll
            if (state.airspeed >= VR_SPEED && throttleRef.current > 0.25 && !state.vrCueShown) {
              state.vrCueShown = true;
              const climbKeyHint = invertPitchRef.current ? 'W / ↑' : 'S / ↓';
              state.lastEventText = `V_R (${Math.round(state.airspeed)} kts) — Pull up (${climbKeyHint}) to rotate & climb!`;
              state.eventTextTimer = 3.4;
            } else if (state.airspeed < VR_SPEED - 3) {
              state.vrCueShown = false;
            }

            // Keep wings flat on the runway deck and allow smooth nosewheel steering while rolling
            state.roll = THREE.MathUtils.damp(state.roll, 0, 12.0, dt);
            if (state.airspeed > 0.4) {
              const steerScale = Math.min(1.0, state.airspeed / 10.0) * (1.0 - Math.min(0.45, state.airspeed / 60.0));
              state.yawVelocity = THREE.MathUtils.damp(
                state.yawVelocity,
                state.smoothRollInput * 1.1 * steerScale,
                10.0,
                dt
              );
              state.yaw += state.yawVelocity * dt;
            } else {
              state.yawVelocity = 0;
            }

            // Aerodynamic elevator authority: nose stays down when slow, rotates smoothly as you pull up past V_R
            if (state.airspeed >= VR_SPEED && state.smoothPitchInput > 0.05) {
              const rotateRate = 0.52 + Math.min(0.48, (state.airspeed - VR_SPEED) * 0.025);
              state.pitch = THREE.MathUtils.clamp(
                state.pitch + state.smoothPitchInput * rotateRate * dt,
                0.02,
                0.34
              );
            } else if (state.airspeed >= 11.0 && state.smoothPitchInput > 0.06) {
              // Subtle pre-V_R elevator lighten feel (not enough lift to leave deck yet)
              const preVrLift = ((state.airspeed - 11.0) / (VR_SPEED - 11.0)) * 0.055;
              state.pitch = THREE.MathUtils.damp(
                state.pitch,
                0.025 + state.smoothPitchInput * preVrLift,
                7.0,
                dt
              );
            } else {
              // Nose settles back onto runway when climb input is released
              state.pitch = THREE.MathUtils.damp(state.pitch, 0.025, 8.5, dt);
            }

            // Advance along the runway deck surface
            state.pos.x -= Math.sin(state.yaw) * state.airspeed * dt;
            state.pos.z -= Math.cos(state.yaw) * state.airspeed * dt;
            state.pos.y = RUNWAY_SURFACE_Y;

            // Check full stop on runway
            if (state.airspeed < 0.35 && throttleRef.current <= 0.03) {
              state.airspeed = 0;
              if (state.flightState === 'taxiing') {
                if (state.hasBeenAirborne) {
                  state.flightState = 'landed';
                  if (state.landingAwardCooldown <= 0) {
                    state.landingsCount += 1;
                    state.score += 250;
                    state.landingAwardCooldown = 10.0;
                    spawnConfettiBurst(state.pos, 22);
                    audioEngine.playRingChime(3, true);
                    state.lastEventText =
                      'Clean Runway Landing! +250 pts — Build speed & pull up to take off again';
                    state.eventTextTimer = 4.2;
                  }
                } else {
                  state.flightState = 'parked';
                }
              }
            }

            // Real Aerodynamic Liftoff: requires speed >= V_R (19 kts) + pilot nose-up rotation (>= 0.135 rad)
            // OR rolling off the far edge of the floating sky runway island
            const overDeck = isOverRunwayDeck(state.pos.x, state.pos.z);
            const aerodynamicLiftoff = state.airspeed >= VR_SPEED && state.pitch >= 0.135;
            if (aerodynamicLiftoff || !overDeck) {
              state.flightState = 'airborne';
              state.hasBeenAirborne = true;
              state.vrCueShown = false;
              state.takeoffGraceTimer = 1.65;
              if (aerodynamicLiftoff) {
                // Smooth continuous unstick preserving pilot's rotation pitch with positive climb lift
                state.takeoffClimbTimer = 2.4;
                state.verticalLift = 1.5 + Math.min(2.6, (state.airspeed - VR_SPEED) * 0.16);
                state.pos.y = RUNWAY_SURFACE_Y + 0.14;
                spawnConfettiBurst(state.pos, 6);
                audioEngine.playTakeoff();
                state.lastEventText =
                  'Liftoff! Positive climb — keep climbing into the sky!';
                state.eventTextTimer = 3.2;
              } else {
                // Departed off the floating sky runway cliff lip
                state.takeoffClimbTimer = state.airspeed >= 17 ? 1.0 : 0;
                state.airspeed = Math.max(14.5, state.airspeed);
                throttleRef.current = Math.max(0.4, throttleRef.current);
                if (state.airspeed < 17) {
                  state.pitch = Math.min(state.pitch, -0.05);
                }
                audioEngine.playTakeoff();
                state.lastEventText =
                  'Airborne off the runway lip — pull up to climb or circle back to land';
                state.eventTextTimer = 3.2;
              }
            }
          } else {
            // =================================================================
            // AIRBORNE GLIDER PHYSICS + CLIMB-OUT LIFT & RUNWAY TOUCHDOWN
            // =================================================================
            const targetRoll = state.smoothRollInput * 0.82;
            state.roll = THREE.MathUtils.damp(state.roll, targetRoll, 7.5, dt);

            if (Math.abs(state.smoothPitchInput) > 0.03) {
              state.pitch = THREE.MathUtils.clamp(
                state.pitch + state.smoothPitchInput * 1.38 * dt,
                -0.72,
                0.68
              );
            } else {
              state.pitch = THREE.MathUtils.damp(state.pitch, -0.025, 1.85, dt);
            }

            const desiredYawRate = state.roll * 1.44 * (0.75 + (state.airspeed / 45) * 0.35);
            state.yawVelocity = THREE.MathUtils.damp(state.yawVelocity, desiredYawRate, 11.0, dt);
            state.yaw += state.yawVelocity * dt;

            // Player-Controlled Throttle + Energy-State Glider Airspeed Physics
            // Stronger climb sustain when throttle is high so takeoff climb-out feels powerful
            const climbGravityFactor = state.pitch > 0 ? 15.5 : 21.0;
            const gravityAccel = -Math.sin(state.pitch) * climbGravityFactor;
            const cruiseSpeed = THREE.MathUtils.lerp(13.0, 45.0, throttleRef.current);
            const targetBaseSpeed =
              state.boostTimer > 0 ? Math.max(48, cruiseSpeed + 14) : cruiseSpeed;
            const dragAccel = (targetBaseSpeed - state.airspeed) * 1.65;
            const airBrake = brakeHeld ? 10.5 : 0;
            state.airspeed = THREE.MathUtils.clamp(
              state.airspeed + (gravityAccel + dragAccel - airBrake) * dt,
              11.5,
              64.0
            );

            if (state.boostTimer > 0) {
              state.boostTimer = Math.max(0, state.boostTimer - dt);
            }

            // Thermal Updraft Detection & Lift
            state.inThermal = false;
            let activeThermalLift = 0;
            for (const thermal of thermalObjects) {
              const dx = state.pos.x - thermal.group.position.x;
              const dz = state.pos.z - thermal.group.position.z;
              const distSq = dx * dx + dz * dz;
              const r = thermal.spec.radius + 1.5;
              if (
                distSq <= r * r &&
                state.pos.y >= thermal.group.position.y - 4 &&
                state.pos.y <= thermal.group.position.y + thermal.spec.height + 6
              ) {
                state.inThermal = true;
                const falloff = 1 - Math.sqrt(distSq) / (r + 2);
                activeThermalLift = Math.max(
                  activeThermalLift,
                  thermal.spec.liftStrength * (0.65 + 0.35 * falloff)
                );
              }
            }

            if (state.inThermal && !state.wasInThermal) {
              audioEngine.playThermalEnter();
              state.lastEventText = 'Rising on a Warm Thermal Updraft!';
              state.eventTextTimer = 2.4;
            }
            state.wasInThermal = state.inThermal;

            state.verticalLift = THREE.MathUtils.damp(
              state.verticalLift,
              activeThermalLift,
              5.0,
              dt
            );

            // Advance Plane Position (Infinite Horizontal Sky + Smooth Takeoff Climb-Out Lift)
            _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
            _quat.setFromEuler(_euler);
            _forward.set(0, 0, -1).applyQuaternion(_quat);

            const liftRatio = THREE.MathUtils.clamp((state.airspeed - 9) / 20, 0.55, 1.35);
            const naturalSink = -1.05 / liftRatio;
            const takeoffClimbBonus =
              state.takeoffClimbTimer > 0 && state.pitch > 0.04
                ? (state.takeoffClimbTimer / 2.4) * Math.max(0, throttleRef.current - 0.3) * 3.4
                : 0;

            state.pos.addScaledVector(_forward, state.airspeed * dt);
            state.pos.y += (state.verticalLift + takeoffClimbBonus + naturalSink) * dt;

            // Keep vertical altitude between lower cloud floor and upper stratosphere
            if (state.pos.y < PLAYABLE_MIN_ALTITUDE + 1.5) {
              const floorFactor = THREE.MathUtils.clamp(
                (PLAYABLE_MIN_ALTITUDE + 1.5 - state.pos.y) / 1.5,
                0,
                1
              );
              state.pitch = THREE.MathUtils.damp(state.pitch, 0.16, 8 * floorFactor + 2, dt);
              if (state.pos.y < PLAYABLE_MIN_ALTITUDE) {
                state.pos.y = PLAYABLE_MIN_ALTITUDE;
              }
            } else if (state.pos.y > PLAYABLE_MAX_ALTITUDE - 4) {
              const ceilFactor = THREE.MathUtils.clamp(
                (state.pos.y - (PLAYABLE_MAX_ALTITUDE - 4)) / 4,
                0,
                1
              );
              state.pitch = THREE.MathUtils.damp(state.pitch, -0.14, 8 * ceilFactor + 2, dt);
              if (state.pos.y > PLAYABLE_MAX_ALTITUDE) {
                state.pos.y = PLAYABLE_MAX_ALTITUDE;
              }
            }

            // Runway Touchdown & Underbelly Protection
            if (state.takeoffGraceTimer <= 0 && isOverRunwayDeck(state.pos.x, state.pos.z)) {
              if (state.pos.y <= RUNWAY_SURFACE_Y + 0.95 && state.pos.y >= RUNWAY_SPEC.deckY - 1.5) {
                const safeSpeed = state.airspeed <= 34.5;
                const safeWings = Math.abs(state.roll) <= 0.68;
                const safePitch = state.pitch >= -0.48;

                if (safeSpeed && safeWings && safePitch) {
                  // Smooth Touchdown onto the Origami Runway!
                  state.flightState = 'taxiing';
                  state.pos.y = RUNWAY_SURFACE_Y;
                  state.pitch = 0.03;
                  state.roll = 0;
                  state.verticalLift = 0;
                  state.boostTimer = 0;
                  throttleRef.current = 0;
                  audioEngine.playTouchdown();
                  spawnConfettiBurst(state.pos, 10);
                  state.lastEventText =
                    'Touchdown! Rolling to a stop (hold B to brake, or E / Space to take off)';
                  state.eventTextTimer = 3.8;
                } else {
                  // Too fast or steep: gentle touch-and-go bounce with helpful feedback
                  state.pos.y = RUNWAY_SURFACE_Y + 1.3;
                  state.pitch = Math.max(0.16, state.pitch + 0.22);
                  state.airspeed = Math.max(16, state.airspeed * 0.84);
                  state.takeoffGraceTimer = 0.75;
                  state.cameraShake = 0.45;
                  audioEngine.playPaperCrumple();
                  state.lastEventText =
                    'Too fast to land — slow below 34 kts (Q / Slider) & level your wings!';
                  state.eventTextTimer = 3.0;
                }
              } else if (
                state.pos.y < RUNWAY_SPEC.deckY - 1.5 &&
                state.pos.y > RUNWAY_SPEC.deckY - 19
              ) {
                // Deflect smoothly off the rocky floating island cliff beneath the runway
                const sideSign = state.pos.x >= RUNWAY_SPEC.centerX ? 1 : -1;
                state.pos.x = RUNWAY_SPEC.centerX + sideSign * (RUNWAY_HALF_W + 2.6);
                state.cameraShake = 0.45;
                audioEngine.playPaperCrumple();
              }
            }
          }

          // 6. Stream Infinite Pooled Islands, Rings, Thermals & Clouds around the plane
          updateInfiniteWorldStream();

          // 7. Wing Flutter & Aerodynamic Lift Flex Animation
          if (state.flutterAnimTimer > 0) {
            state.flutterAnimTimer = Math.max(0, state.flutterAnimTimer - dt);
            const flap = Math.sin(state.flutterAnimTimer * 48) * 0.24;
            planeRig.leftWingGroup.rotation.z = flap;
            planeRig.rightWingGroup.rotation.z = -flap;
          } else {
            const liftFlex =
              state.airspeed > 10
                ? Math.min(0.08, (state.airspeed - 10) * 0.0028) *
                  (state.flightState !== 'airborne' ? 0.85 : 1.0 + Math.max(0, state.pitch) * 1.2)
                : 0;
            const subtleFlex =
              state.airspeed > 2
                ? Math.sin(elapsed * 8) * 0.015 * (state.airspeed / 30)
                : Math.sin(elapsed * 2.2) * 0.006;
            planeRig.leftWingGroup.rotation.z = liftFlex + subtleFlex;
            planeRig.rightWingGroup.rotation.z = -(liftFlex + subtleFlex);
          }

          // Commit plane transform
          _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
          _quat.setFromEuler(_euler);
          planeRig.group.position.copy(state.pos);
          planeRig.group.quaternion.copy(_quat);
          planeRig.group.updateMatrixWorld(true);

          // Update directional shadow anchor when plane moves > 4m
          if (state.pos.distanceToSquared(_shadowAnchor) > 16) {
            _shadowAnchor.copy(state.pos);
            sunLight.position.set(state.pos.x + 65, state.pos.y + 95, state.pos.z - 70);
            sunLight.target.position.copy(state.pos);
            sunLight.target.updateMatrixWorld();
          }

          // Update Dual Wingtip Ribbon Trails (hidden while parked/stopped on runway)
          _right.set(1, 0, 0).applyQuaternion(_quat);
          _leftTipWorld
            .copy(planeRig.leftWingtipLocal)
            .applyMatrix4(planeRig.group.matrixWorld);
          _rightTipWorld
            .copy(planeRig.rightWingtipLocal)
            .applyMatrix4(planeRig.group.matrixWorld);
          if (state.airspeed >= 6) {
            if (!leftTrail.mesh.visible) {
              leftTrail.resetTrail(_leftTipWorld);
              rightTrail.resetTrail(_rightTipWorld);
              leftTrail.mesh.visible = true;
              rightTrail.mesh.visible = true;
            }
            const trailWidth = state.boostTimer > 0 ? 0.22 : 0.13;
            leftTrail.updateTrail(_leftTipWorld, _right, trailWidth);
            rightTrail.updateTrail(_rightTipWorld, _right, trailWidth);
          } else if (leftTrail.mesh.visible) {
            leftTrail.mesh.visible = false;
            rightTrail.mesh.visible = false;
          }

          // 8. Target Ring Detection (Airborne)
          if (state.flightState === 'airborne') {
            for (let i = 0; i < ringObjects.length; i++) {
              const ringObj = ringObjects[i];
              if (ringObj.collected) continue;

              const dist = state.pos.distanceTo(ringObj.group.position);
              if (dist <= ringObj.spec.radius + 1.85) {
                ringObj.collected = true;
                ringObj.group.visible = false;
                ringObj.respawnTimer = 8.0;

                if (state.comboTimer > 0) {
                  state.combo = Math.min(8, state.combo + 1);
                } else {
                  state.combo = 1;
                }
                state.comboTimer = COMBO_WINDOW_SECONDS;
                state.ringsCollected += 1;

                const basePoints = ringObj.spec.type === 'gold' ? 150 : 100;
                const earned = basePoints * state.combo;
                state.score += earned;

                state.boostTimer = Math.max(state.boostTimer, 1.75);
                state.airspeed = Math.min(64, state.airspeed + 10.5);

                spawnConfettiBurst(ringObj.group.position, 30);
                audioEngine.playRingChime(state.combo, ringObj.spec.type === 'gold');

                state.lastEventText = `${
                  ringObj.spec.type === 'gold' ? 'Golden Ring' : 'Coral Ring'
                } +${earned} pts (${state.combo}x Combo!)`;
                state.eventTextTimer = 2.6;

                // Immediately recycle this collected ring ahead in the infinite flight path
                const [nx, nz] = findClearSpawnXZ(12, 125, 200, 1.15);
                const ny = 24 + nextStreamRand() * 26;
                ringObj.group.position.set(nx, ny, nz);
                ringObj.group.lookAt(
                  nx - Math.sin(state.yaw) * 25,
                  ny,
                  nz - Math.cos(state.yaw) * 25
                );
                ringObj.collected = false;
                ringObj.group.visible = true;

                if (state.ringsCollected >= ringObjects.length && modeRef.current === 'trial') {
                  const timeBonus = Math.round(state.timeRemaining * 25);
                  state.score += timeBonus;
                  audioEngine.updateWind(20, false, false);
                  onPhaseChangeRef.current('ended', 'victory');
                }
                break;
              }
            }
          }

          // 9. Pooled Floating Island Collision / Clip Detection (Airborne)
          if (state.islandHitCooldown > 0) {
            state.islandHitCooldown = Math.max(0, state.islandHitCooldown - dt);
          } else if (state.flightState === 'airborne') {
            for (const isl of islandInstances) {
              const dx = state.pos.x - isl.x;
              const dz = state.pos.z - isl.z;
              const horizDistSq = dx * dx + dz * dz;
              const maxCheckR = isl.radius + 3.0;
              if (horizDistSq > maxCheckR * maxCheckR) continue;

              const topY = isl.y + 2.2;
              const bottomY = isl.y - isl.height * 0.78;

              if (state.pos.y <= topY && state.pos.y >= bottomY) {
                const horizDist = Math.sqrt(horizDistSq);
                const heightFrac = THREE.MathUtils.clamp(
                  (state.pos.y - bottomY) / (topY - bottomY),
                  0.15,
                  1.0
                );
                const effectiveRadius = isl.radius * heightFrac + 1.4;

                if (horizDist < effectiveRadius) {
                  state.islandHitCooldown = 0.85;
                  state.hitstopTimer = 0.045;
                  state.cameraShake = 0.75;
                  state.combo = 1;
                  state.comboTimer = 0;
                  state.airspeed = Math.max(18, state.airspeed * 0.72);
                  audioEngine.playPaperCrumple();
                  spawnConfettiBurst(state.pos, 12);

                  if (state.pos.y >= isl.y - 3.2) {
                    state.pos.y = topY + 1.6;
                    state.pitch = Math.max(0.18, state.pitch + 0.25);
                  } else {
                    const pushLen = effectiveRadius + 2.2;
                    const nx = horizDist > 0.01 ? dx / horizDist : 1;
                    const nz = horizDist > 0.01 ? dz / horizDist : 0;
                    state.pos.x = isl.x + nx * pushLen;
                    state.pos.z = isl.z + nz * pushLen;
                    state.yaw = Math.atan2(-nx, -nz);
                  }

                  state.lastEventText = 'Clipped an origami island — combo reset';
                  state.eventTextTimer = 2.4;
                  break;
                }
              }
            }
          }

          // 10. Update Timers & Combo Window (Ring Trial timer waits until you take off!)
          if (state.comboTimer > 0) {
            state.comboTimer = Math.max(0, state.comboTimer - dt);
            if (state.comboTimer === 0 && state.combo > 1) {
              state.combo = 1;
            }
          }

          if (state.eventTextTimer > 0) {
            state.eventTextTimer = Math.max(0, state.eventTextTimer - dt);
            if (state.eventTextTimer === 0) {
              state.lastEventText = '';
            }
          }

          if (modeRef.current === 'trial' && state.hasBeenAirborne) {
            state.timeRemaining = Math.max(0, state.timeRemaining - dt);
            if (state.timeRemaining <= 0) {
              audioEngine.updateWind(20, false, false);
              onPhaseChangeRef.current('ended', 'timeup');
            }
          }
        }

        // 11. Camera Tracking: First-Person Cockpit View vs 3rd-Person Chase / Close / Vista
        const preset = cameraPresetRef.current;
        _euler.set(state.pitch, state.yaw, state.roll, 'YXZ');
        _quat.setFromEuler(_euler);

        if (preset === 'firstPerson') {
          _camTargetPos.copy(_fpvLocalEye).applyMatrix4(planeRig.group.matrixWorld);
          _lookAtTarget.copy(_fpvLocalLook).applyMatrix4(planeRig.group.matrixWorld);

          // Subtle speed-scaled tarmac rolling vibration that disappears cleanly into smooth air at liftoff!
          const runwayRumble =
            state.flightState !== 'airborne' && state.airspeed > 3.5
              ? Math.min(1, (state.airspeed - 3.5) / 22) * 0.045
              : 0;

          if (state.cameraShake > 0.001 || runwayRumble > 0) {
            const shakeX = (Math.random() - 0.5) * state.cameraShake * 0.25;
            const shakeY =
              (Math.random() - 0.5) * state.cameraShake * 0.25 +
              Math.sin(elapsed * 42) * runwayRumble;
            _camTargetPos.x += shakeX;
            _camTargetPos.y += shakeY;
            state.cameraShake = THREE.MathUtils.damp(state.cameraShake, 0, 10, dt);
          }

          camera.position.copy(_camTargetPos);
          _up.set(0, 1, 0).applyQuaternion(_quat).normalize();
          camera.up.lerp(_up, 1 - Math.exp(-18 * dt));
          camera.lookAt(_lookAtTarget);

          const speedExtraFov = Math.max(0, (state.airspeed - 14) * 0.36);
          const boostExtraFov = state.boostTimer > 0 ? 9.0 : 0;
          const targetFov = 66 + speedExtraFov + boostExtraFov;
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 9.0, dt);
          camera.updateProjectionMatrix();
        } else {
          const onRunwayCam = state.flightState !== 'airborne';
          const distBack =
            preset === 'close'
              ? 6.6
              : preset === 'vista'
              ? 14.5
              : 9.6 + Math.max(-0.4, (state.airspeed - 20) * 0.08);
          const heightUp =
            preset === 'close'
              ? onRunwayCam
                ? 1.55
                : 1.85
              : preset === 'vista'
              ? 4.6
              : onRunwayCam
              ? 2.25
              : 2.8;

          const camFollowQuat = _dummyQuat.setFromEuler(
            _dummyEuler.set(state.pitch * 0.48, state.yaw, 0, 'YXZ')
          );
          _camOffset.set(0, heightUp, distBack).applyQuaternion(camFollowQuat);
          _camTargetPos.copy(state.pos).add(_camOffset);

          const camLambda = preset === 'close' ? 14.0 : 10.5;
          camera.position.x = THREE.MathUtils.damp(
            camera.position.x,
            _camTargetPos.x,
            camLambda,
            dt
          );
          camera.position.y = THREE.MathUtils.damp(
            camera.position.y,
            _camTargetPos.y,
            camLambda,
            dt
          );
          camera.position.z = THREE.MathUtils.damp(
            camera.position.z,
            _camTargetPos.z,
            camLambda,
            dt
          );

          // Tactile runway rolling micro-rumble during takeoff acceleration (vanishes cleanly on liftoff)
          const runwayRumble =
            onRunwayCam && state.airspeed > 3.5
              ? Math.min(1, (state.airspeed - 3.5) / 22) * 0.065
              : 0;

          if (state.cameraShake > 0.001 || runwayRumble > 0) {
            camera.position.x +=
              (Math.random() - 0.5) * state.cameraShake * 0.7 +
              Math.cos(elapsed * 37) * runwayRumble * 0.45;
            camera.position.y +=
              (Math.random() - 0.5) * state.cameraShake * 0.7 +
              Math.sin(elapsed * 46) * runwayRumble;
            state.cameraShake = THREE.MathUtils.damp(state.cameraShake, 0, 10, dt);
          }

          _forward.set(0, 0, -1).applyQuaternion(_quat);
          _lookAtTarget.copy(state.pos).addScaledVector(_forward, 14);
          _lookAtTarget.y += 0.6;

          const camBankAngle = -state.roll * 0.36;
          _up.set(Math.sin(camBankAngle), Math.cos(camBankAngle), 0).normalize();
          camera.up.lerp(_up, 1 - Math.exp(-10 * dt));
          camera.lookAt(_lookAtTarget);

          const speedExtraFov = Math.max(0, (state.airspeed - 14) * 0.34);
          const boostExtraFov = state.boostTimer > 0 ? 7.5 : 0;
          const targetFov = (preset === 'vista' ? 62 : 54) + speedExtraFov + boostExtraFov;
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7.5, dt);
          camera.updateProjectionMatrix();
        }

        // Keep SkyDome & Origami Sun Disc anchored infinitely around the camera
        skyDome.position.copy(camera.position);
        sunDisc.position.set(
          camera.position.x + 190,
          camera.position.y + 150,
          camera.position.z - 340
        );
        sunDisc.lookAt(camera.position);

        audioEngine.updateWind(state.airspeed, state.inThermal, state.airspeed >= 2);

        // Compute relative bearing and distance to next uncollected ring
        const activeRing = ringObjects[state.nextTargetRingIdx];
        let nextRingAngle = 0;
        let nextRingDistance = 0;
        if (activeRing && !activeRing.collected) {
          _toRing.subVectors(activeRing.group.position, state.pos);
          nextRingDistance = Math.round(_toRing.length());
          const worldAngleToRing = Math.atan2(-_toRing.x, -_toRing.z);
          nextRingAngle = Math.atan2(
            Math.sin(worldAngleToRing - state.yaw),
            Math.cos(worldAngleToRing - state.yaw)
          );
        }

        // Compute bearing and distance back to the Home Origami Runway
        _toRunway.set(
          RUNWAY_SPEC.centerX - state.pos.x,
          RUNWAY_SURFACE_Y - state.pos.y,
          RUNWAY_SPEC.centerZ - state.pos.z
        );
        const runwayDistance = Math.round(_toRunway.length());
        const worldAngleToRunway = Math.atan2(-_toRunway.x, -_toRunway.z);
        const runwayBearingAngle = Math.atan2(
          Math.sin(worldAngleToRunway - state.yaw),
          Math.cos(worldAngleToRunway - state.yaw)
        );

        // Convert plane yaw (0 = North/-Z, +yaw = West/-X, -yaw = East/+X) to standard 0..359 compass heading
        const rawHeading = ((-state.yaw * 180) / Math.PI) % 360;
        const headingDeg = Math.round((rawHeading + 360) % 360) % 360;

        // Throttle React HUD + Mini-Map telemetry updates (~15Hz)
        state.hudSyncAccumulator += dt;
        if (state.hudSyncAccumulator >= 0.065) {
          state.hudSyncAccumulator = 0;
          const vSpeed =
            state.flightState === 'airborne'
              ? Math.sin(state.pitch) * state.airspeed +
                state.verticalLift -
                1.05 / THREE.MathUtils.clamp((state.airspeed - 9) / 20, 0.55, 1.35)
              : 0;

          // Compute live partner radar/compass data if connected via WebRTC P2P
          const remote = remotePeerRef.current;
          let partnerHud: PartnerHudData | null = null;
          if (remote.connected && remote.hasPose) {
            _toPartner.set(
              partnerVisual.pos.x - state.pos.x,
              partnerVisual.pos.y - state.pos.y,
              partnerVisual.pos.z - state.pos.z
            );
            const partnerDist = Math.round(_toPartner.length());
            const worldAngleToPartner = Math.atan2(-_toPartner.x, -_toPartner.z);
            const partnerBearing = Math.atan2(
              Math.sin(worldAngleToPartner - state.yaw),
              Math.cos(worldAngleToPartner - state.yaw)
            );
            partnerHud = {
              name: remote.name,
              x: partnerVisual.pos.x,
              y: partnerVisual.pos.y,
              z: partnerVisual.pos.z,
              yaw: partnerVisual.yaw,
              airspeed: Math.round(remote.airspeed),
              altitude: Math.round(partnerVisual.pos.y),
              score: remote.score,
              distance: partnerDist,
              bearingAngle: partnerBearing,
            };
          }

          onHudUpdateRef.current({
            score: state.score,
            combo: state.combo,
            comboTimer: state.comboTimer / COMBO_WINDOW_SECONDS,
            ringsCollected: state.ringsCollected,
            totalRings: ringObjects.length,
            timeRemaining: state.timeRemaining,
            airspeed: Math.round(state.airspeed),
            throttle: Math.round(throttleRef.current * 100),
            altitude: Math.round(state.pos.y),
            verticalSpeed: Math.round(vSpeed * 10) / 10,
            pitchDeg: Math.round((state.pitch * 180) / Math.PI),
            rollDeg: Math.round((state.roll * 180) / Math.PI),
            boostCooldown: state.boostCooldown / BOOST_COOLDOWN_SECONDS,
            boostActive: state.boostTimer > 0,
            inThermal: state.inThermal,
            lastEventText: state.lastEventText,
            nextRingAngle,
            nextRingDistance,
            headingDeg,
            planeX: state.pos.x,
            planeZ: state.pos.z,
            planeYaw: state.yaw,
            mapIslands: islandInstances.map((isl) => ({
              x: isl.x,
              z: isl.z,
              r: isl.radius,
            })),
            mapRings: ringObjects
              .filter((r) => !r.collected)
              .map((r, i) => ({
                x: r.group.position.x,
                z: r.group.position.z,
                type: r.spec.type,
                isTarget: i === state.nextTargetRingIdx,
              })),
            mapThermals: thermalObjects.map((t) => ({
              x: t.group.position.x,
              z: t.group.position.z,
              r: t.spec.radius,
            })),
            partner: partnerHud,
            flightState: state.flightState,
            runwayDistance,
            runwayBearingAngle,
            landingsCount: state.landingsCount,
          });
        }
      } else {
        audioEngine.updateWind(0, false, false);
      }

      // 12. Pure WebRTC P2P Partner Glider Sync (20Hz outbound + 60fps smooth remote rendering)
      const remote = remotePeerRef.current;
      if (remote.connected) {
        partnerVisual.p2pSendAccumulator += dt;
        if (partnerVisual.p2pSendAccumulator >= 0.05) {
          partnerVisual.p2pSendAccumulator = 0;
          onSendPeerStateRef.current({
            x: state.pos.x,
            y: state.pos.y,
            z: state.pos.z,
            pitch: state.pitch,
            yaw: state.yaw,
            roll: state.roll,
            airspeed: state.airspeed,
            score: state.score,
            boostActive: state.boostTimer > 0,
            theme: paperThemeRef.current,
          });
        }
      }

      if (remote.connected && remote.hasPose) {
        // Apply partner cardstock color with distinct sky-cobalt wing trim
        if (partnerVisual.appliedTheme !== remote.theme) {
          partnerVisual.appliedTheme = remote.theme;
          const baseHex =
            remote.theme === 'coral'
              ? '#FFEAE3'
              : remote.theme === 'gold'
              ? '#FFF5DC'
              : '#EEF7FC';
          partnerRig.setPaperTheme(baseHex, '#2E8BC0');
        }

        // Gentle dead-reckoning lead up to 140ms so 20Hz packets look seamless
        const ageSec = Math.min(0.14, Math.max(0, (performance.now() - remote.lastUpdateMs) / 1000));
        const targetX = remote.x - Math.sin(remote.yaw) * Math.cos(remote.pitch) * remote.airspeed * ageSec;
        const targetY = remote.y + Math.sin(remote.pitch) * remote.airspeed * ageSec;
        const targetZ = remote.z - Math.cos(remote.yaw) * Math.cos(remote.pitch) * remote.airspeed * ageSec;

        if (!partnerVisual.initialized) {
          partnerVisual.pos.set(targetX, targetY, targetZ);
          partnerVisual.pitch = remote.pitch;
          partnerVisual.yaw = remote.yaw;
          partnerVisual.roll = remote.roll;
          partnerVisual.initialized = true;
          partnerRig.group.visible = true;
          partnerLeftTrail.mesh.visible = true;
          partnerRightTrail.mesh.visible = true;

          _euler.set(partnerVisual.pitch, partnerVisual.yaw, partnerVisual.roll, 'YXZ');
          partnerRig.group.position.copy(partnerVisual.pos);
          partnerRig.group.rotation.copy(_euler);
          partnerRig.group.updateMatrixWorld(true);
          _partnerLeftTip.copy(partnerRig.leftWingtipLocal).applyMatrix4(partnerRig.group.matrixWorld);
          _partnerRightTip.copy(partnerRig.rightWingtipLocal).applyMatrix4(partnerRig.group.matrixWorld);
          partnerLeftTrail.resetTrail(_partnerLeftTip);
          partnerRightTrail.resetTrail(_partnerRightTip);
        } else {
          const snapDistSq =
            (targetX - partnerVisual.pos.x) ** 2 +
            (targetY - partnerVisual.pos.y) ** 2 +
            (targetZ - partnerVisual.pos.z) ** 2;
          if (snapDistSq > 90 * 90) {
            partnerVisual.pos.set(targetX, targetY, targetZ);
          } else {
            partnerVisual.pos.x = THREE.MathUtils.damp(partnerVisual.pos.x, targetX, 13.0, dt);
            partnerVisual.pos.y = THREE.MathUtils.damp(partnerVisual.pos.y, targetY, 13.0, dt);
            partnerVisual.pos.z = THREE.MathUtils.damp(partnerVisual.pos.z, targetZ, 13.0, dt);
          }

          partnerVisual.pitch = THREE.MathUtils.damp(partnerVisual.pitch, remote.pitch, 12.0, dt);
          partnerVisual.roll = THREE.MathUtils.damp(partnerVisual.roll, remote.roll, 12.0, dt);
          const yawDiff = Math.atan2(
            Math.sin(remote.yaw - partnerVisual.yaw),
            Math.cos(remote.yaw - partnerVisual.yaw)
          );
          partnerVisual.yaw += yawDiff * (1 - Math.exp(-12.0 * dt));
        }

        const partnerFlap = remote.boostActive
          ? Math.sin(elapsed * 42) * 0.2
          : Math.sin(elapsed * 8 + 1.4) * 0.016;
        partnerRig.leftWingGroup.rotation.z = partnerFlap;
        partnerRig.rightWingGroup.rotation.z = -partnerFlap;

        _euler.set(partnerVisual.pitch, partnerVisual.yaw, partnerVisual.roll, 'YXZ');
        _quat.setFromEuler(_euler);
        partnerRig.group.position.copy(partnerVisual.pos);
        partnerRig.group.quaternion.copy(_quat);
        partnerRig.group.updateMatrixWorld(true);

        // Animate partner overhead beacon diamond (scales up subtly at long range for easy spotting)
        const distFromCam = camera.position.distanceTo(partnerVisual.pos);
        const beaconScale = THREE.MathUtils.clamp(distFromCam / 48, 0.75, 4.0);
        partnerBeacon.scale.setScalar(beaconScale);
        partnerBeacon.position.y = 2.4 + Math.sin(elapsed * 4.2) * 0.35;
        partnerBeacon.rotation.y = elapsed * 2.4;

        _partnerRight.set(1, 0, 0).applyQuaternion(_quat);
        _partnerLeftTip.copy(partnerRig.leftWingtipLocal).applyMatrix4(partnerRig.group.matrixWorld);
        _partnerRightTip.copy(partnerRig.rightWingtipLocal).applyMatrix4(partnerRig.group.matrixWorld);
        if (remote.airspeed >= 6) {
          if (!partnerLeftTrail.mesh.visible) {
            partnerLeftTrail.resetTrail(_partnerLeftTip);
            partnerRightTrail.resetTrail(_partnerRightTip);
            partnerLeftTrail.mesh.visible = true;
            partnerRightTrail.mesh.visible = true;
          }
          const partnerTrailWidth = remote.boostActive ? 0.24 : 0.14;
          partnerLeftTrail.updateTrail(_partnerLeftTip, _partnerRight, partnerTrailWidth);
          partnerRightTrail.updateTrail(_partnerRightTip, _partnerRight, partnerTrailWidth);
        } else if (partnerLeftTrail.mesh.visible) {
          partnerLeftTrail.mesh.visible = false;
          partnerRightTrail.mesh.visible = false;
        }

        // 60fps 3D-to-2D screen projection for the partner's floating sky callsign marker
        const markerEl = partnerMarkerRef.current;
        if (markerEl) {
          if (currentPhase === 'playing') {
            _partnerProject.set(
              partnerVisual.pos.x,
              partnerVisual.pos.y + 3.0,
              partnerVisual.pos.z
            );
            _partnerProject.project(camera);
            const inFront = _partnerProject.z >= -1 && _partnerProject.z <= 1;
            const inBounds =
              Math.abs(_partnerProject.x) <= 0.96 && Math.abs(_partnerProject.y) <= 0.92;
            if (inFront && inBounds) {
              const sx = (_partnerProject.x * 0.5 + 0.5) * window.innerWidth;
              const sy = (-_partnerProject.y * 0.5 + 0.5) * window.innerHeight;
              markerEl.style.opacity = '1';
              markerEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
            } else {
              markerEl.style.opacity = '0';
            }
          } else {
            markerEl.style.opacity = '0';
          }
        }
      } else {
        if (partnerVisual.initialized) {
          partnerVisual.initialized = false;
          partnerRig.group.visible = false;
          partnerLeftTrail.mesh.visible = false;
          partnerRightTrail.mesh.visible = false;
        }
        const markerEl = partnerMarkerRef.current;
        if (markerEl && markerEl.style.opacity !== '0') {
          markerEl.style.opacity = '0';
        }
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      audioEngine.updateWind(0, false, false);
      renderer.dispose();
    };
  }, [touchInputRef, throttleRef, remotePeerRef, partnerMarkerRef]);

  return (
    <div
      ref={canvasMountRef}
      className="fixed inset-0 w-full h-full overflow-hidden z-0"
      aria-label="Origami Drift 3D Viewport"
    />
  );
};
