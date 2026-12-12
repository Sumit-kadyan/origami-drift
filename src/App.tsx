/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Camera,
  ChevronDown,
  ChevronUp,
  Compass,
  Gamepad2,
  Map as MapIcon,
  Minus,
  Pause,
  PlaneLanding,
  PlaneTakeoff,
  Play,
  Plus,
  RotateCcw,
  Users,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { audioEngine } from './game/audioEngine';
import { MultiplayerModal } from './game/MultiplayerModal';
import {
  CameraPreset,
  GameMode,
  GamePhase,
  HudTelemetry,
  OrigamiCanvas,
  PaperThemeId,
  TouchControlInput,
} from './game/OrigamiCanvas';
import {
  createInitialRemotePeerState,
  LocalFlightPacket,
  OrigamiP2PManager,
  P2PSnapshot,
  RemotePeerState,
} from './game/p2pMultiplayer';
import { TouchControlsOverlay } from './game/TouchControlsOverlay';
import {
  ISLAND_SPECS,
  PLAYABLE_MAX_ALTITUDE,
  PLAYABLE_MIN_ALTITUDE,
  RING_SPECS,
  RUNWAY_SPEC,
  THERMAL_SPECS,
} from './game/worldData';

const HIGH_SCORE_STORAGE_KEY = 'origami_drift_high_score_v1';
const CALLSIGN_STORAGE_KEY = 'origami_drift_callsign_v1';

const INITIAL_TELEMETRY: HudTelemetry = {
  score: 0,
  combo: 1,
  comboTimer: 0,
  ringsCollected: 0,
  totalRings: RING_SPECS.length,
  timeRemaining: 95,
  airspeed: 0,
  throttle: 0,
  altitude: Math.round(RUNWAY_SPEC.deckY + 0.62),
  verticalSpeed: 0,
  pitchDeg: 2,
  rollDeg: 0,
  boostCooldown: 0,
  boostActive: false,
  inThermal: false,
  lastEventText: '',
  nextRingAngle: 0,
  nextRingDistance: 73,
  headingDeg: 0,
  planeX: 0,
  planeZ: RUNWAY_SPEC.startZ,
  planeYaw: 0,
  mapIslands: ISLAND_SPECS.map((isl) => ({
    x: isl.position[0],
    z: isl.position[2],
    r: isl.radius,
  })),
  mapRings: RING_SPECS.map((r, i) => ({
    x: r.position[0],
    z: r.position[2],
    type: r.type,
    isTarget: i === 0,
  })),
  mapThermals: THERMAL_SPECS.map((t) => ({
    x: t.position[0],
    z: t.position[2],
    r: t.radius,
  })),
  partner: null,
  flightState: 'parked',
  runwayDistance: Math.round(Math.abs(RUNWAY_SPEC.startZ - RUNWAY_SPEC.centerZ)),
  runwayBearingAngle: 0,
  landingsCount: 0,
};

const CAMERA_ORDER: CameraPreset[] = ['chase', 'firstPerson', 'close', 'vista'];
const CAMERA_LABELS: Record<CameraPreset, string> = {
  chase: 'Chase',
  firstPerson: '1st Person',
  close: 'Close',
  vista: 'Vista',
};

const CARDINAL_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function getCardinalLabel(deg: number): string {
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return CARDINAL_LABELS[idx];
}

export default function App() {
  const [phase, setPhase] = useState<GamePhase>('title');
  const [endReason, setEndReason] = useState<'victory' | 'timeup'>('victory');
  const [mode, setMode] = useState<GameMode>('trial');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('chase');
  const [paperTheme, setPaperTheme] = useState<PaperThemeId>('cream');
  const [invertPitch, setInvertPitch] = useState<boolean>(false);
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [showMinimap, setShowMinimap] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showTouchControls, setShowTouchControls] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    }
    return false;
  });
  const [runId, setRunId] = useState<number>(0);
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [highScore, setHighScore] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(HIGH_SCORE_STORAGE_KEY);
      return saved ? parseInt(saved, 10) || 0 : 0;
    } catch {
      return 0;
    }
  });
  const [isNewHighScore, setIsNewHighScore] = useState<boolean>(false);
  const [showMultiplayerModal, setShowMultiplayerModal] = useState<boolean>(false);
  const [regroupSignal, setRegroupSignal] = useState<number>(0);
  const [takeoffSignal, setTakeoffSignal] = useState<number>(0);
  const [returnRunwaySignal, setReturnRunwaySignal] = useState<number>(0);
  const [callsign, setCallsign] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(CALLSIGN_STORAGE_KEY);
      if (saved && saved.trim()) return saved.trim().slice(0, 16);
    } catch {
      // Ignore storage errors
    }
    return `Pilot-${Math.floor(100 + Math.random() * 900)}`;
  });
  const [p2pSnapshot, setP2pSnapshot] = useState<P2PSnapshot>({
    status: 'idle',
    role: 'none',
    localCode: '',
    partnerName: '',
    errorMessage: '',
    iceCount: 0,
  });

  const touchInputRef = useRef<TouchControlInput>({
    pitch: 0,
    roll: 0,
    boostRequested: false,
    throttleRate: 0,
  });
  const throttleRef = useRef<number>(0);
  const remotePeerRef = useRef<RemotePeerState>(createInitialRemotePeerState());
  const partnerMarkerRef = useRef<HTMLDivElement | null>(null);
  const p2pManagerRef = useRef<OrigamiP2PManager | null>(null);
  const phaseStateRef = useRef<GamePhase>(phase);

  useEffect(() => {
    phaseStateRef.current = phase;
  }, [phase]);

  const saveHighScoreIfNeeded = useCallback(
    (finalScore: number) => {
      if (finalScore > highScore) {
        setHighScore(finalScore);
        setIsNewHighScore(true);
        try {
          localStorage.setItem(HIGH_SCORE_STORAGE_KEY, String(finalScore));
        } catch {
          // Ignore storage quota errors
        }
      }
    },
    [highScore]
  );

  const handleHudUpdate = useCallback(
    (next: HudTelemetry) => {
      setTelemetry(next);
      if (next.score > highScore) {
        saveHighScoreIfNeeded(next.score);
      }
    },
    [highScore, saveHighScoreIfNeeded]
  );

  const handlePhaseChange = useCallback(
    (nextPhase: GamePhase, reason?: 'victory' | 'timeup') => {
      if (reason) {
        setEndReason(reason);
      }
      setPhase(nextPhase);
    },
    []
  );

  const handleStartFlight = useCallback(() => {
    audioEngine.init();
    setIsNewHighScore(false);
    throttleRef.current = 0;
    touchInputRef.current.throttleRate = 0;
    setTelemetry(INITIAL_TELEMETRY);
    setRunId((prev) => prev + 1);
    setPhase('playing');
  }, []);

  const handleTakeoff = useCallback(() => {
    audioEngine.init();
    setTakeoffSignal((prev) => prev + 1);
  }, []);

  const handleReturnToRunway = useCallback(() => {
    audioEngine.init();
    throttleRef.current = 0;
    touchInputRef.current.throttleRate = 0;
    setReturnRunwaySignal((prev) => prev + 1);
    setPhase('playing');
  }, []);

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      audioEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleToggleDock = useCallback(() => {
    setDockCollapsed((prev) => !prev);
  }, []);

  const handleCycleCamera = useCallback(() => {
    setCameraPreset((prev) => {
      const idx = CAMERA_ORDER.indexOf(prev);
      return CAMERA_ORDER[(idx + 1) % CAMERA_ORDER.length];
    });
  }, []);

  const handleTriggerBoost = useCallback(() => {
    touchInputRef.current.boostRequested = true;
  }, []);

  const handleSetThrottle = useCallback((pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    throttleRef.current = clamped / 100;
    setTelemetry((prev) => ({ ...prev, throttle: clamped }));
  }, []);

  const handleNudgeThrottle = useCallback((deltaPct: number) => {
    const nextPct = Math.max(
      0,
      Math.min(100, Math.round(throttleRef.current * 100 + deltaPct))
    );
    throttleRef.current = nextPct / 100;
    setTelemetry((prev) => ({ ...prev, throttle: nextPct }));
  }, []);

  const handleLaunchMultiplayer = useCallback(() => {
    audioEngine.init();
    setShowMultiplayerModal(false);
    if (phaseStateRef.current !== 'playing') {
      setMode('zen');
      setIsNewHighScore(false);
      throttleRef.current = 0;
      touchInputRef.current.throttleRate = 0;
      setTelemetry(INITIAL_TELEMETRY);
      setRunId((prev) => prev + 1);
      setPhase('playing');
    }
  }, []);

  // Initialize Pure WebRTC P2P Manager once on mount
  useEffect(() => {
    const manager = new OrigamiP2PManager(
      remotePeerRef,
      (snap) => setP2pSnapshot(snap),
      () => {
        // Auto-enter Multiplayer mode as soon as the direct WebRTC DataChannel opens
        handleLaunchMultiplayer();
      }
    );
    p2pManagerRef.current = manager;
    return () => {
      manager.disconnect();
      p2pManagerRef.current = null;
    };
  }, [handleLaunchMultiplayer]);

  // Keep local callsign & paper finish synced to P2P profile
  useEffect(() => {
    try {
      localStorage.setItem(CALLSIGN_STORAGE_KEY, callsign);
    } catch {
      // Ignore storage errors
    }
    p2pManagerRef.current?.updateLocalProfile(callsign, paperTheme);
  }, [callsign, paperTheme]);

  const handleSendPeerState = useCallback((packet: LocalFlightPacket) => {
    p2pManagerRef.current?.sendFlightState(packet);
  }, []);

  const handleCreateHostInvite = useCallback(async () => {
    if (!p2pManagerRef.current) return;
    await p2pManagerRef.current.createHostInvite(callsign, paperTheme);
  }, [callsign, paperTheme]);

  const handleAcceptInvite = useCallback(
    async (hostCode: string) => {
      if (!p2pManagerRef.current) return;
      await p2pManagerRef.current.acceptInviteAndCreateReply(hostCode, callsign, paperTheme);
    },
    [callsign, paperTheme]
  );

  const handleCompleteHandshake = useCallback(async (replyCode: string) => {
    if (!p2pManagerRef.current) return;
    await p2pManagerRef.current.completeHostHandshake(replyCode);
  }, []);

  const handleDisconnectP2P = useCallback(() => {
    p2pManagerRef.current?.disconnect();
  }, []);

  const handleRegroupWithPartner = useCallback(() => {
    setRegroupSignal((prev) => prev + 1);
  }, []);

  // Keyboard shortcuts: Enter/Space on Title Screen, M to toggle Mini-Map during flight
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showMultiplayerModal) return;
      const targetTag = (e.target as HTMLElement | null)?.tagName;
      if (targetTag === 'INPUT' || targetTag === 'TEXTAREA') return;

      if (phase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        handleStartFlight();
      } else if (phase === 'playing' && e.code === 'KeyM' && !e.repeat) {
        setShowMinimap((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, showMultiplayerModal, handleStartFlight]);

  const formatTimer = (sec: number) => {
    const clamped = Math.max(0, Math.ceil(sec));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  // Normalized airspeed percentage (0..64 knots, supports parked 0 kts on runway)
  const airspeedPct =
    telemetry.airspeed <= 0
      ? 0
      : Math.max(4, Math.min(100, Math.round((telemetry.airspeed / 64) * 100)));

  // Normalized altitude percentage (4.5m .. 140m)
  const altitudePct = Math.max(
    4,
    Math.min(
      100,
      Math.round(
        ((telemetry.altitude - PLAYABLE_MIN_ALTITUDE) /
          (PLAYABLE_MAX_ALTITUDE - PLAYABLE_MIN_ALTITUDE)) *
          100
      )
    )
  );

  const ringsRemaining = Math.max(0, telemetry.totalRings - telemetry.ringsCollected);
  const cardinalDir = getCardinalLabel(telemetry.headingDeg);
  const paddedHeading = String(telemetry.headingDeg).padStart(3, '0');
  const boostReady = telemetry.boostCooldown <= 0.01;
  const isOnRunway = telemetry.flightState !== 'airborne';
  const vrReady = isOnRunway && telemetry.airspeed >= 19;
  const vrProgressPct = Math.min(100, Math.round((telemetry.airspeed / 19) * 100));
  const climbKeyLabel = invertPitch ? 'W / ↑' : 'S / ↓';

  // Relative bearing in degrees (-75..+75 clamped) for Next-Ring, Runway & Partner markers on compass tape
  const nextRingRelDeg = Math.max(
    -75,
    Math.min(75, Math.round((-telemetry.nextRingAngle * 180) / Math.PI))
  );
  const runwayRelDeg = Math.max(
    -75,
    Math.min(75, Math.round((-telemetry.runwayBearingAngle * 180) / Math.PI))
  );
  const partnerRelDeg = telemetry.partner
    ? Math.max(
        -75,
        Math.min(75, Math.round((-telemetry.partner.bearingAngle * 180) / Math.PI))
      )
    : 0;
  const isP2PConnected = p2pSnapshot.status === 'connected';

  // Scale factor for the 215m-radius radar mini-map into SVG [-84..+84] coordinates
  const radarScale = 84 / 215;

  return (
    <div className="relative w-screen h-screen overflow-hidden select-none">
      {/* Isolated 60fps 3D WebGL Canvas */}
      <OrigamiCanvas
        phase={phase}
        mode={mode}
        cameraPreset={cameraPreset}
        paperTheme={paperTheme}
        invertPitch={invertPitch}
        runId={runId}
        regroupSignal={regroupSignal}
        takeoffSignal={takeoffSignal}
        returnRunwaySignal={returnRunwaySignal}
        p2pRole={p2pSnapshot.role}
        touchInputRef={touchInputRef}
        throttleRef={throttleRef}
        remotePeerRef={remotePeerRef}
        partnerMarkerRef={partnerMarkerRef}
        onSendPeerState={handleSendPeerState}
        onHudUpdate={handleHudUpdate}
        onPhaseChange={handlePhaseChange}
        onToggleDock={handleToggleDock}
        onCycleCamera={handleCycleCamera}
      />

      {/* 60fps 3D-Projected Partner Callsign Tag (Updated directly via ref for zero re-renders) */}
      <div
        ref={partnerMarkerRef}
        style={{ opacity: 0, willChange: 'transform, opacity' }}
        className="fixed top-0 left-0 z-10 pointer-events-none transition-opacity duration-100"
      >
        {telemetry.partner && (
          <div className="paper-surface rounded-lg px-2 py-0.5 flex items-center gap-1.5 shadow-sm border border-[#2E8BC0]/55">
            <span className="w-2 h-2 rotate-45 bg-[#2E8BC0] shrink-0" />
            <span className="text-[11px] font-bold text-[#1E4F70] whitespace-nowrap">
              {telemetry.partner.name}
            </span>
            <span className="text-[10px] font-mono-num font-semibold text-[#5c493a] whitespace-nowrap">
              {telemetry.partner.distance}m
            </span>
          </div>
        )}
      </div>

      {/* Pure WebRTC Peer-to-Peer Pairing Modal */}
      <MultiplayerModal
        open={showMultiplayerModal}
        snapshot={p2pSnapshot}
        callsign={callsign}
        onCallsignChange={setCallsign}
        onCreateHostInvite={handleCreateHostInvite}
        onAcceptInvite={handleAcceptInvite}
        onCompleteHandshake={handleCompleteHandshake}
        onDisconnect={handleDisconnectP2P}
        onClose={() => setShowMultiplayerModal(false)}
        onLaunchMultiplayer={handleLaunchMultiplayer}
        onRegroup={handleRegroupWithPartner}
        isPlaying={phase === 'playing'}
      />

      {/* Responsive On-Screen Translucent Flight Stick & Boost Pod */}
      <TouchControlsOverlay
        touchInputRef={touchInputRef}
        boostCooldown={telemetry.boostCooldown}
        throttle={telemetry.throttle}
        invertPitch={invertPitch}
        visible={phase === 'playing' && showTouchControls}
      />

      {/* =====================================================================
          1. TITLE SCREEN (Translucent Paper-Craft Overlay over Live 3D Sky)
         ===================================================================== */}
      {phase === 'title' && (
        <div className="fixed inset-0 z-10 overflow-y-auto overscroll-contain">
          <div className="min-h-full w-full flex flex-col justify-between gap-5 p-4 sm:p-10">
            {/* Top Minimal Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="paper-surface rounded-xl px-3.5 py-2 sm:px-4 sm:py-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="text-xs font-medium text-[#5c493a]">
                  Infinite Procedural Archipelago
                </span>
                <span aria-hidden="true" className="text-[#bba58e]">
                  ·
                </span>
                <span className="text-xs font-mono-num font-semibold text-[#2c221e]">
                  Best Flight {highScore.toLocaleString()} pts
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowMultiplayerModal(true)}
                  className="paper-surface rounded-xl px-3.5 py-2 sm:py-2.5 flex items-center gap-2 text-xs font-semibold text-[#2c221e] hover:bg-white/80 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                >
                  <Users className="w-4 h-4 text-[#2E8BC0]" />
                  <span>
                    {isP2PConnected
                      ? `Co-op · ${p2pSnapshot.partnerName || 'Live'}`
                      : 'Multiplayer P2P'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="paper-surface rounded-xl px-3.5 py-2 sm:py-2.5 flex items-center gap-2 text-xs font-semibold text-[#2c221e] hover:bg-white/80 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-[#FF6B4A]" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[#5c493a]" />
                  )}
                  <span>{isMuted ? 'Sound Off' : 'Sound On'}</span>
                </button>
              </div>
            </div>

            {/* Center-Left Translucent Paper Cardstock Title Panel */}
            <div className="my-auto w-full max-w-lg">
              <div className="paper-surface-strong paper-card-crease rounded-2xl p-5 sm:p-8">
                {/* Bespoke Inline Origami Dart SVG Lockup */}
                <div className="flex items-center gap-3.5 mb-3.5 sm:mb-4">
                  <svg
                    width="44"
                    height="44"
                    viewBox="0 0 48 48"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="shrink-0"
                    aria-hidden="true"
                  >
                    <polygon
                      points="44,10 6,24 22,29"
                      fill="#FAF6F0"
                      stroke="#2C221E"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    <polygon
                      points="44,10 22,29 26,40"
                      fill="#DFD3C3"
                      stroke="#2C221E"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                    <polygon
                      points="44,10 26,33 34,39"
                      fill="#FF6B4A"
                      stroke="#2C221E"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <div className="text-xs font-medium text-[#6e5a49]">
                    <span>Endless Sky Generation</span>
                    <span aria-hidden="true" className="mx-1.5">
                      ·
                    </span>
                    <span>Altimeter, Compass &amp; Radar</span>
                  </div>
                </div>

                <h1
                  className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-[#2c221e] mb-2.5 sm:mb-3"
                  style={{ textWrap: 'balance' }}
                >
                  Origami Drift
                </h1>

                <p className="text-sm sm:text-base text-[#4e3e32] leading-relaxed mb-5 sm:mb-6">
                  Start parked on the floating Origami Sky Runway, roll out for takeoff,
                  soar across an endless golden-hour archipelago, and circle back to touch
                  down smoothly anytime.
                </p>

                {/* Flight Mode Selector */}
                <div className="mb-5 sm:mb-6">
                  <div className="text-xs font-semibold text-[#5c493a] mb-2">
                    Select Flight Mode
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-1 rounded-xl paper-control-well">
                    <button
                      type="button"
                      onClick={() => setMode('trial')}
                      className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        mode === 'trial'
                          ? 'paper-control-btn text-[#2c221e]'
                          : 'text-[#6e5a49] hover:text-[#2c221e]'
                      }`}
                    >
                      Ring Trial · 15 Rings
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('zen')}
                      className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                        mode === 'zen'
                          ? 'paper-control-btn text-[#2c221e]'
                          : 'text-[#6e5a49] hover:text-[#2c221e]'
                      }`}
                    >
                      Zen Free Flight · Infinite
                    </button>
                  </div>
                </div>

                {/* Controls Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 py-3 px-4 rounded-xl paper-control-well mb-5 sm:mb-6 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#5c493a]">Pitch Dive / Climb</span>
                    <span className="font-mono-num font-semibold text-[#2c221e]">
                      W / S or ↑ / ↓
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#5c493a]">Bank &amp; Turn</span>
                    <span className="font-mono-num font-semibold text-[#2c221e]">
                      A / D or ← / →
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#5c493a]">Speed Up / Slow</span>
                    <span className="font-mono-num font-semibold text-[#2c221e]">
                      E / Q or Shift / Ctrl
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#5c493a]">Take Off / Boost</span>
                    <span className="font-mono-num font-semibold text-[#2c221e]">Space</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#5c493a]">Runway Brake</span>
                    <span className="font-mono-num font-semibold text-[#2c221e]">B / Q</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#5c493a]">Camera / Map</span>
                    <span className="font-mono-num font-semibold text-[#2c221e]">C / M</span>
                  </div>
                </div>

                {/* Primary CTA, Multiplayer P2P & Pitch Invert Preference */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleStartFlight}
                    className="flex-1 min-h-[48px] py-3.5 px-5 rounded-xl bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] hover:from-[#FF6B4A] hover:to-[#DC4E2E] active:scale-[0.99] text-white font-semibold text-sm tracking-tight shadow-md flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>{isP2PConnected ? 'Fly Together' : 'Start Flight'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowMultiplayerModal(true)}
                    className="min-h-[46px] py-3 px-4 rounded-xl bg-[#2E8BC0] hover:bg-[#2474A3] text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Users className="w-4 h-4" />
                    <span>{isP2PConnected ? 'Co-op Paired' : 'Multiplayer P2P'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setInvertPitch((prev) => !prev)}
                    className="min-h-[44px] py-3 px-3.5 rounded-xl paper-control-btn text-[#2c221e] font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {invertPitch ? 'W: Climb' : 'W: Dive'}
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Flat Control Hint Line */}
            <div className="text-xs font-medium text-[#4e3e32] paper-surface self-start rounded-lg px-3.5 py-1.5">
              Enter to board runway · E / Space to accelerate to 19 kts · {climbKeyLabel} to Climb &amp; Take Off · B Brake &amp; Land · C Cam · M Map
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          2. ACTIVE FLIGHT HUD (Translucent Telemetry, Altimeter, Compass & Controls)
         ===================================================================== */}
      {phase === 'playing' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-3.5 sm:p-5">
          {/* Top Perimeter Status Row */}
          <div className="flex items-start justify-between gap-3">
            {/* Top-Left: Translucent Score, Combo, Rings, Altitude & Timer Cluster */}
            <div className="paper-surface rounded-2xl px-4 py-2.5 flex items-center gap-3.5 sm:gap-4 pointer-events-auto">
              {/* Score */}
              <div>
                <div className="text-[10px] font-semibold text-[#6e5a49]">Score</div>
                <div className="text-xl sm:text-2xl font-bold font-mono-num text-[#2c221e] leading-tight">
                  {telemetry.score.toLocaleString()}
                </div>
              </div>

              <div className="h-7 w-px bg-[#cbb69e]/60" />

              {/* Combo Multiplier */}
              <div className="min-w-[70px]">
                <div className="flex items-center justify-between text-[10px] font-semibold text-[#6e5a49] mb-1">
                  <span>Combo</span>
                  <span
                    className={`font-mono-num font-bold ${
                      telemetry.combo > 1 ? 'text-[#FF6B4A]' : 'text-[#2c221e]'
                    }`}
                  >
                    {telemetry.combo}x
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-[#dcc8b0]/65 overflow-hidden">
                  <div
                    className="h-full bg-[#FF6B4A] transition-all duration-100"
                    style={{
                      width: `${
                        telemetry.combo > 1 ? Math.round(telemetry.comboTimer * 100) : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              <div className="h-7 w-px bg-[#cbb69e]/60" />

              {/* Rings */}
              <div>
                <div className="text-[10px] font-semibold text-[#6e5a49]">
                  {mode === 'trial' ? 'Rings Left' : 'Rings'}
                </div>
                <div className="text-base sm:text-lg font-bold font-mono-num text-[#2c221e] leading-tight">
                  {mode === 'trial'
                    ? `${ringsRemaining}/${telemetry.totalRings}`
                    : telemetry.ringsCollected}
                </div>
              </div>

              <div className="h-7 w-px bg-[#cbb69e]/60" />

              {/* Dedicated Live Altitude & Vertical Climb/Sink Readout */}
              <div>
                <div className="flex items-center gap-1 text-[10px] font-semibold text-[#6e5a49]">
                  <span>Altitude</span>
                  {telemetry.verticalSpeed > 0.6 ? (
                    <ArrowUp className="w-3 h-3 text-[#3D7A5A]" />
                  ) : telemetry.verticalSpeed < -0.6 ? (
                    <ArrowDown className="w-3 h-3 text-[#FF6B4A]" />
                  ) : null}
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-base sm:text-lg font-bold font-mono-num text-[#2c221e] leading-tight">
                    {telemetry.altitude}m
                  </span>
                  <span className="hidden xl:inline text-[10px] font-mono-num text-[#6e5a49]">
                    {telemetry.verticalSpeed >= 0 ? '+' : ''}
                    {telemetry.verticalSpeed.toFixed(1)}m/s
                  </span>
                </div>
              </div>

              {/* Timer (in Ring Trial mode) */}
              {mode === 'trial' && (
                <>
                  <div className="h-7 w-px bg-[#cbb69e]/60 hidden sm:block" />
                  <div className="hidden sm:block">
                    <div className="text-[10px] font-semibold text-[#6e5a49]">Time</div>
                    <div
                      className={`text-base sm:text-lg font-bold font-mono-num leading-tight ${
                        telemetry.timeRemaining <= 15
                          ? 'text-[#FF6B4A]'
                          : 'text-[#2c221e]'
                      }`}
                    >
                      {formatTimer(telemetry.timeRemaining)}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Top-Center: Translucent Heading Compass Tape + Target Ring Bearing */}
            <div className="hidden md:flex flex-col items-center gap-2">
              <div className="paper-surface rounded-2xl px-4 py-2 flex flex-col items-center min-w-[270px]">
                {/* Top Row: Cardinal Direction, Heading Degrees & Next Ring Distance */}
                <div className="w-full flex items-center justify-between text-xs mb-1">
                  <div className="flex items-center gap-1.5">
                    <Compass className="w-3.5 h-3.5 text-[#FF6B4A]" />
                    <span className="font-bold text-[#2c221e]">{cardinalDir}</span>
                    <span className="font-mono-num text-[#5c493a]">{paddedHeading}°</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[#5c493a]">
                    {isOnRunway ? (
                      <span className="font-semibold text-[#3D7A5A] whitespace-nowrap">
                        {telemetry.flightState === 'taxiing'
                          ? 'Runway Taxi'
                          : telemetry.flightState === 'landed'
                          ? 'Landed · RWY'
                          : 'Parked · RWY'}
                      </span>
                    ) : telemetry.partner ? (
                      <>
                        <span className="text-[#2E8BC0] font-semibold">
                          {telemetry.partner.name}
                        </span>
                        <span className="font-mono-num font-bold text-[#1E4F70]">
                          {telemetry.partner.distance}m
                        </span>
                      </>
                    ) : (
                      <>
                        <span>Next Ring</span>
                        <span className="font-mono-num font-bold text-[#2c221e]">
                          {telemetry.nextRingDistance}m
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Sliding Translucent Compass Tape Bar */}
                <div className="relative w-full h-5 rounded-lg paper-control-well overflow-hidden flex items-center justify-center">
                  {[
                    { deg: 0, label: 'N', accent: true },
                    { deg: 45, label: 'NE', accent: false },
                    { deg: 90, label: 'E', accent: false },
                    { deg: 135, label: 'SE', accent: false },
                    { deg: 180, label: 'S', accent: false },
                    { deg: 225, label: 'SW', accent: false },
                    { deg: 270, label: 'W', accent: false },
                    { deg: 315, label: 'NW', accent: false },
                  ].map((mark) => {
                    const delta = ((mark.deg - telemetry.headingDeg + 540) % 360) - 180;
                    if (Math.abs(delta) > 85) return null;
                    return (
                      <span
                        key={mark.label}
                        style={{
                          transform: `translateX(${delta * 1.38}px)`,
                        }}
                        className={`absolute text-[10px] font-mono-num font-bold ${
                          mark.accent ? 'text-[#FF6B4A]' : 'text-[#5c493a]'
                        }`}
                      >
                        {mark.label}
                      </span>
                    );
                  })}

                  {/* Next Target Ring Bearing Diamond on Compass Tape */}
                  <div
                    style={{
                      transform: `translateX(${nextRingRelDeg * 1.38}px)`,
                    }}
                    className="absolute top-0.5 w-2.5 h-2.5 rotate-45 bg-[#FF6B4A] border border-[#FAF6F0] shadow-2xs transition-transform duration-75"
                    title="Target Ring Bearing"
                  />

                  {/* Home Runway Bearing Marker on Compass Tape (when airborne away from runway) */}
                  {!isOnRunway && telemetry.runwayDistance > 32 && (
                    <div
                      style={{
                        transform: `translateX(${runwayRelDeg * 1.38}px)`,
                      }}
                      className="absolute bottom-0.5 w-2.5 h-2 rounded-[2px] bg-[#3D7A5A] border border-[#FAF6F0] shadow-2xs transition-transform duration-75"
                      title={`Home Runway (${telemetry.runwayDistance}m)`}
                    />
                  )}

                  {/* Live Partner Bearing Marker on Compass Tape (Pure WebRTC P2P) */}
                  {telemetry.partner && (
                    <div
                      style={{
                        transform: `translateX(${partnerRelDeg * 1.38}px)`,
                      }}
                      className="absolute bottom-0.5 w-2.5 h-2.5 rounded-full bg-[#2E8BC0] border border-[#FAF6F0] shadow-2xs transition-transform duration-75"
                      title={`Partner: ${telemetry.partner.name} (${telemetry.partner.distance}m)`}
                    />
                  )}

                  {/* Center Lubber Line */}
                  <div className="absolute inset-y-0 w-0.5 bg-[#2c221e]/70" />
                </div>
              </div>

              {/* Live Partner Co-op Telemetry Strip (Only when directly connected over WebRTC) */}
              {isP2PConnected && (
                <div className="paper-surface rounded-xl px-3 py-1.5 flex items-center gap-2.5 text-xs pointer-events-auto">
                  <span className="w-2 h-2 rounded-full bg-[#3D7A5A] shrink-0" />
                  <span className="font-bold text-[#1E4F70] whitespace-nowrap">
                    {telemetry.partner?.name || p2pSnapshot.partnerName || 'Partner'}
                  </span>
                  {telemetry.partner ? (
                    <>
                      <span aria-hidden="true" className="text-[#bba58e]">
                        ·
                      </span>
                      <span className="font-mono-num text-[#2c221e] whitespace-nowrap">
                        {telemetry.partner.distance}m away
                      </span>
                      <span aria-hidden="true" className="text-[#bba58e]">
                        ·
                      </span>
                      <span className="font-mono-num text-[#5c493a] whitespace-nowrap">
                        Alt {telemetry.partner.altitude}m
                      </span>
                      <button
                        type="button"
                        onClick={handleRegroupWithPartner}
                        className="ml-1 px-2 py-0.5 rounded-md paper-control-btn text-[11px] font-semibold text-[#1E4F70] hover:text-[#2c221e] cursor-pointer whitespace-nowrap"
                        title="Warp gracefully alongside your partner"
                      >
                        Regroup
                      </button>
                    </>
                  ) : (
                    <span className="text-[#5c493a]">Syncing position...</span>
                  )}
                </div>
              )}

              {telemetry.lastEventText && (
                <div className="paper-surface rounded-xl px-3.5 py-1 text-xs font-semibold text-[#2c221e]">
                  {telemetry.lastEventText}
                </div>
              )}
            </div>

            {/* Top-Right: Translucent Vertical Altimeter Ladder + Sky Radar Mini-Map */}
            <div className="flex items-start gap-2 pointer-events-auto">
              {/* Vertical Translucent Altimeter Tape */}
              <div
                className="paper-surface rounded-2xl px-2.5 py-2.5 flex flex-col items-center h-36 sm:h-40 justify-between"
                title="Live Altitude & Ring Zone Indicator"
              >
                <span className="text-[9px] font-bold tracking-wider text-[#5c493a]">
                  ALT
                </span>

                {/* Vertical Graduated Bar */}
                <div className="relative w-3.5 flex-1 my-1 rounded-full paper-control-well overflow-hidden">
                  {/* Optimal Ring Altitude Band (20m..52m) */}
                  <div
                    className="absolute inset-x-0 bg-[#F4B942]/30 border-y border-[#F4B942]/60"
                    style={{
                      bottom: '12%',
                      height: '26%',
                    }}
                  />

                  {/* Active Altitude Fill */}
                  <div
                    className={`absolute inset-x-0 bottom-0 transition-all duration-100 rounded-full ${
                      telemetry.inThermal ? 'bg-[#4A8C66]/80' : 'bg-[#FF6B4A]/75'
                    }`}
                    style={{ height: `${altitudePct}%` }}
                  />

                  {/* Horizon Tick Marks */}
                  {[25, 50, 75].map((tick) => (
                    <div
                      key={tick}
                      className="absolute inset-x-0.5 h-px bg-[#6e5a49]/35"
                      style={{ bottom: `${tick}%` }}
                    />
                  ))}
                </div>

                <span className="text-[11px] font-mono-num font-bold text-[#2c221e]">
                  {telemetry.altitude}m
                </span>
              </div>

              {/* Translucent Heading-Up Sky Radar Mini-Map */}
              {showMinimap ? (
                <div className="paper-surface rounded-2xl p-2.5 flex flex-col items-center">
                  <div className="w-full flex items-center justify-between px-1 mb-1">
                    <span className="text-[10px] font-semibold text-[#5c493a]">
                      Sky Radar
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMinimap(false)}
                      className="text-[10px] font-mono-num font-semibold text-[#6e5a49] hover:text-[#2c221e] cursor-pointer"
                      title="Hide Radar Map (M)"
                    >
                      Hide (M)
                    </button>
                  </div>

                  {/* Circular Translucent Radar SVG */}
                  <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-full paper-control-well overflow-hidden">
                    <svg
                      viewBox="-100 -100 200 200"
                      className="w-full h-full"
                      aria-label="Live Sky Radar Mini-Map"
                    >
                      <circle
                        cx="0"
                        cy="0"
                        r="42"
                        fill="none"
                        stroke="rgba(140, 114, 90, 0.35)"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx="0"
                        cy="0"
                        r="82"
                        fill="none"
                        stroke="rgba(140, 114, 90, 0.4)"
                        strokeWidth="1"
                      />
                      <line
                        x1="-90"
                        y1="0"
                        x2="90"
                        y2="0"
                        stroke="rgba(140, 114, 90, 0.25)"
                        strokeWidth="0.75"
                      />
                      <line
                        x1="0"
                        y1="-90"
                        x2="0"
                        y2="90"
                        stroke="rgba(140, 114, 90, 0.25)"
                        strokeWidth="0.75"
                      />

                      <g transform={`rotate(${telemetry.headingDeg})`}>
                        {/* Thermal Updraft Blips */}
                        {telemetry.mapThermals.map((t, idx) => {
                          const dx = (t.x - telemetry.planeX) * radarScale;
                          const dz = (t.z - telemetry.planeZ) * radarScale;
                          if (dx * dx + dz * dz > 86 * 86) return null;
                          return (
                            <circle
                              key={`th-${idx}`}
                              cx={dx}
                              cy={dz}
                              r={Math.max(4, t.r * radarScale)}
                              fill="rgba(244, 185, 66, 0.25)"
                              stroke="#E0A22E"
                              strokeWidth="1.2"
                              strokeDasharray="2 2"
                            />
                          );
                        })}

                        {/* Floating Origami Island Blips */}
                        {telemetry.mapIslands.map((isl, idx) => {
                          const dx = (isl.x - telemetry.planeX) * radarScale;
                          const dz = (isl.z - telemetry.planeZ) * radarScale;
                          if (dx * dx + dz * dz > 88 * 88) return null;
                          return (
                            <circle
                              key={`isl-${idx}`}
                              cx={dx}
                              cy={dz}
                              r={Math.max(4.5, isl.r * radarScale)}
                              fill="#7BAE7F"
                              fillOpacity="0.72"
                              stroke="#4E7852"
                              strokeWidth="1.4"
                            />
                          );
                        })}

                        {/* Home Sky Runway Strip (or Edge Bearing Pin when far away) */}
                        {(() => {
                          const dx = (RUNWAY_SPEC.centerX - telemetry.planeX) * radarScale;
                          const dz = (RUNWAY_SPEC.centerZ - telemetry.planeZ) * radarScale;
                          const distSq = dx * dx + dz * dz;
                          if (distSq <= 82 * 82) {
                            const rwyW = Math.max(7.5, RUNWAY_SPEC.width * radarScale);
                            const rwyL = Math.max(18, RUNWAY_SPEC.length * radarScale);
                            return (
                              <g transform={`translate(${dx}, ${dz})`}>
                                <rect
                                  x={-rwyW / 2 - 2.5}
                                  y={-rwyL / 2 - 2.5}
                                  width={rwyW + 5}
                                  height={rwyL + 5}
                                  rx="3"
                                  fill="#7BAE7F"
                                  fillOpacity="0.65"
                                />
                                <rect
                                  x={-rwyW / 2}
                                  y={-rwyL / 2}
                                  width={rwyW}
                                  height={rwyL}
                                  rx="1.5"
                                  fill="#5B534D"
                                  stroke="#3D7A5A"
                                  strokeWidth="1.4"
                                />
                                <line
                                  x1="0"
                                  y1={-rwyL / 2 + 2.5}
                                  x2="0"
                                  y2={rwyL / 2 - 2.5}
                                  stroke="#FAF6F0"
                                  strokeWidth="1.1"
                                  strokeDasharray="2.5 2"
                                />
                              </g>
                            );
                          }
                          const d = Math.sqrt(distSq) || 1;
                          const rx = (dx / d) * 78;
                          const rz = (dz / d) * 78;
                          return (
                            <g transform={`translate(${rx}, ${rz})`}>
                              <rect
                                x="-5"
                                y="-5"
                                width="10"
                                height="10"
                                rx="2"
                                fill="#3D7A5A"
                                stroke="#FAF6F0"
                                strokeWidth="1.4"
                              />
                              <line
                                x1="0"
                                y1="-2.8"
                                x2="0"
                                y2="2.8"
                                stroke="#FAF6F0"
                                strokeWidth="1.2"
                              />
                            </g>
                          );
                        })()}

                        {/* Target Ring Blips */}
                        {telemetry.mapRings.map((ring, idx) => {
                          const dx = (ring.x - telemetry.planeX) * radarScale;
                          const dz = (ring.z - telemetry.planeZ) * radarScale;
                          const distSq = dx * dx + dz * dz;
                          let rx = dx;
                          let rz = dz;
                          if (distSq > 82 * 82) {
                            if (!ring.isTarget) return null;
                            const d = Math.sqrt(distSq);
                            rx = (dx / d) * 80;
                            rz = (dz / d) * 80;
                          }
                          const size = ring.isTarget ? 5.8 : 3.8;
                          return (
                            <g
                              key={`ring-${idx}`}
                              transform={`translate(${rx}, ${rz}) rotate(45)`}
                            >
                              <rect
                                x={-size / 2}
                                y={-size / 2}
                                width={size}
                                height={size}
                                fill={ring.type === 'gold' ? '#F4B942' : '#FF6B4A'}
                                stroke={ring.isTarget ? '#2C221E' : '#FAF6F0'}
                                strokeWidth={ring.isTarget ? '1.6' : '1'}
                              />
                            </g>
                          );
                        })}

                        {/* Connected Multiplayer Partner Glider Blip on Sky Radar */}
                        {telemetry.partner &&
                          (() => {
                            const dx = (telemetry.partner.x - telemetry.planeX) * radarScale;
                            const dz = (telemetry.partner.z - telemetry.planeZ) * radarScale;
                            const distSq = dx * dx + dz * dz;
                            const outOfRange = distSq > 80 * 80;
                            let px = dx;
                            let pz = dz;
                            if (outOfRange) {
                              const d = Math.sqrt(distSq) || 1;
                              px = (dx / d) * 78;
                              pz = (dz / d) * 78;
                            }
                            const partnerHeadingDeg = (-telemetry.partner.yaw * 180) / Math.PI;
                            const edgeBearingDeg = (Math.atan2(dx, -dz) * 180) / Math.PI;

                            return (
                              <g
                                transform={`translate(${px}, ${pz}) rotate(${
                                  outOfRange ? edgeBearingDeg : partnerHeadingDeg
                                })`}
                              >
                                <circle
                                  cx="0"
                                  cy="0"
                                  r={outOfRange ? 8.5 : 9.5}
                                  fill="rgba(46, 139, 192, 0.22)"
                                  stroke="#2E8BC0"
                                  strokeWidth="1.2"
                                />
                                <polygon
                                  points="0,-7.5 5.5,6 0,2.5 -5.5,6"
                                  fill="#2E8BC0"
                                  stroke="#FAF6F0"
                                  strokeWidth="1.6"
                                  strokeLinejoin="round"
                                />
                              </g>
                            );
                          })()}

                        {/* Rotating N / E / S / W Compass Perimeter Letters */}
                        <text
                          x="0"
                          y="-88"
                          textAnchor="middle"
                          fill="#FF6B4A"
                          fontSize="12"
                          fontWeight="700"
                        >
                          N
                        </text>
                        <text
                          x="90"
                          y="4"
                          textAnchor="middle"
                          fill="#5c493a"
                          fontSize="10"
                          fontWeight="600"
                        >
                          E
                        </text>
                        <text
                          x="0"
                          y="96"
                          textAnchor="middle"
                          fill="#5c493a"
                          fontSize="10"
                          fontWeight="600"
                        >
                          S
                        </text>
                        <text
                          x="-90"
                          y="4"
                          textAnchor="middle"
                          fill="#5c493a"
                          fontSize="10"
                          fontWeight="600"
                        >
                          W
                        </text>
                      </g>

                      {/* Player Origami Plane Dart at Center */}
                      <polygon
                        points="0,-9 7,7 0,3 -7,7"
                        fill="#FAF6F0"
                        stroke="#2C221E"
                        strokeWidth="2"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>

                  {/* Coordinate & Home Runway Footer */}
                  <div className="w-full flex items-center justify-between px-1 mt-1 text-[10px] font-mono-num text-[#5c493a]">
                    <span>
                      RWY {telemetry.runwayDistance}m
                    </span>
                    <span>{cardinalDir}</span>
                  </div>

                  {/* Partner Distance & Quick Regroup on Radar Card */}
                  {telemetry.partner && (
                    <div className="w-full flex items-center justify-between gap-1 px-1 pt-1 mt-1 border-t border-[#cbb69e]/45 text-[10px]">
                      <span className="font-mono-num font-bold text-[#1E4F70] truncate max-w-[72px]">
                        {telemetry.partner.distance}m
                      </span>
                      <button
                        type="button"
                        onClick={handleRegroupWithPartner}
                        className="font-semibold text-[#2E8BC0] hover:text-[#1E4F70] cursor-pointer whitespace-nowrap"
                        title="Fly alongside your partner"
                      >
                        Regroup
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowMinimap(true)}
                  className="paper-surface rounded-xl px-3 py-2 flex items-center gap-1.5 text-xs font-semibold text-[#2c221e] cursor-pointer"
                >
                  <MapIcon className="w-3.5 h-3.5 text-[#FF6B4A]" />
                  <span>Radar (M)</span>
                </button>
              )}
            </div>
          </div>

          {/* Subtle First-Person Origami Nose Sight Reticle & Pitch Horizon Ladder */}
          {cameraPreset === 'firstPerson' && (
            <div
              className="fixed inset-0 pointer-events-none flex items-center justify-center"
              aria-hidden="true"
            >
              <svg
                width="96"
                height="96"
                viewBox="-48 -48 96 96"
                fill="none"
                className="opacity-75"
              >
                {/* Banking Artificial Horizon Ticks */}
                <g transform={`rotate(${telemetry.rollDeg})`}>
                  <line
                    x1="-34"
                    y1={telemetry.pitchDeg * 0.7}
                    x2="-14"
                    y2={telemetry.pitchDeg * 0.7}
                    stroke="#FAF6F0"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                  <line
                    x1="14"
                    y1={telemetry.pitchDeg * 0.7}
                    x2="34"
                    y2={telemetry.pitchDeg * 0.7}
                    stroke="#FAF6F0"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                </g>
                {/* Fixed Nose Chevron */}
                <path
                  d="M-8 2L0 -5L8 2"
                  stroke="#FAF6F0"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="0" cy="0" r="2" fill="#FF6B4A" />
              </svg>
            </div>
          )}

          {/* Unified Bottom-Center Translucent Flight Control Console */}
          <div className="mx-auto w-full max-w-[1080px] flex flex-col items-center pointer-events-auto">
            {/* Live Runway Takeoff Roll & V_R Climb Cue Bar (Visible while grounded on runway) */}
            {isOnRunway && (
              <div className="mb-2 paper-surface-strong rounded-2xl px-4 py-2 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1.5 shadow-sm">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#2c221e]">
                  {telemetry.flightState === 'landed' ? (
                    <PlaneLanding className="w-4 h-4 text-[#3D7A5A] shrink-0" />
                  ) : (
                    <PlaneTakeoff
                      className={`w-4 h-4 shrink-0 ${
                        vrReady ? 'text-[#3D7A5A]' : 'text-[#FF6B4A]'
                      }`}
                    />
                  )}
                  <span className={vrReady ? 'text-[#2D6347] font-bold' : ''}>
                    {vrReady
                      ? `V_R Ready (${telemetry.airspeed} kts) — Pull Up (${climbKeyLabel}) to Climb!`
                      : telemetry.flightState === 'landed'
                      ? `Touchdown Complete${telemetry.landingsCount > 1 ? ` (${telemetry.landingsCount} Landings)` : ''}`
                      : telemetry.flightState === 'taxiing'
                      ? 'Takeoff Roll — Building Speed'
                      : 'Parked on Sky Runway'}
                  </span>
                </div>

                {/* Live V_R Rotation Speed Progress Meter */}
                <div className="flex items-center gap-2">
                  <div className="w-24 h-2 rounded-full paper-control-well overflow-hidden">
                    <div
                      className={`h-full transition-all duration-100 rounded-full ${
                        vrReady ? 'bg-[#3D7A5A]' : 'bg-[#FF6B4A]'
                      }`}
                      style={{ width: `${vrProgressPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono-num font-bold text-[#2c221e] whitespace-nowrap">
                    {telemetry.airspeed}/19 kts
                  </span>
                </div>

                {!vrReady && (
                  <span className="hidden md:inline text-xs text-[#5c493a]">
                    Increase speed (E / Shift / Slider), then pull {climbKeyLabel} to climb
                  </span>
                )}

                <button
                  type="button"
                  onClick={(e) => {
                    handleTakeoff();
                    e.currentTarget.blur();
                  }}
                  className={`px-3.5 py-1.5 rounded-xl active:scale-95 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer whitespace-nowrap ${
                    vrReady
                      ? 'bg-gradient-to-b from-[#458B67] to-[#347152] hover:from-[#3D7E5D] hover:to-[#2C6246]'
                      : 'bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] hover:from-[#FF6B4A] hover:to-[#DC4E2E]'
                  }`}
                >
                  <PlaneTakeoff className="w-3.5 h-3.5" />
                  <span>{vrReady ? 'Rotate & Climb' : 'Takeoff Power (Space)'}</span>
                </button>
              </div>
            )}

            {/* Collapse / Expand Tab */}
            <button
              type="button"
              onClick={handleToggleDock}
              className="paper-surface rounded-t-xl border-b-0 px-4 py-1 text-[11px] font-semibold text-[#4e3e32] hover:text-[#2c221e] flex items-center gap-1.5 cursor-pointer"
            >
              {dockCollapsed ? (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>Show Flight Controls (H)</span>
                </>
              ) : (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>Hide Controls (H)</span>
                </>
              )}
            </button>

            {!dockCollapsed && (
              <div className="w-full paper-surface rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
                {/* 1. Flight Gauges & Interactive Speed Control */}
                <div className="flex flex-wrap items-center gap-3 min-w-[280px] flex-1">
                  {/* Airspeed Gauge & Throttle Slider */}
                  <div className="flex-1 min-w-[175px]">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-[#5c493a]">
                        Speed{' '}
                        <span className="font-mono-num text-[10px] text-[#7c6553]">
                          (Q/E)
                        </span>
                      </span>
                      <span className="font-mono-num font-bold text-[#2c221e]">
                        {telemetry.airspeed} kts · {telemetry.throttle}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 rounded-full paper-control-well overflow-hidden mb-1.5">
                      <div
                        className={`h-full transition-all duration-100 rounded-full ${
                          telemetry.boostActive
                            ? 'bg-[#F4B942]'
                            : telemetry.inThermal
                            ? 'bg-[#4A8C66]'
                            : 'bg-[#FF6B4A]'
                        }`}
                        style={{ width: `${airspeedPct}%` }}
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          handleNudgeThrottle(-10);
                          e.currentTarget.blur();
                        }}
                        className="w-5 h-5 rounded-md paper-control-btn flex items-center justify-center text-[#5c493a] hover:text-[#2c221e] active:scale-95 transition-transform cursor-pointer shrink-0"
                        title="Decrease Speed (Q / Ctrl / -)"
                        aria-label="Decrease Speed"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={telemetry.throttle}
                        onChange={(e) => handleSetThrottle(Number(e.target.value))}
                        onPointerUp={(e) => e.currentTarget.blur()}
                        onMouseUp={(e) => e.currentTarget.blur()}
                        onKeyDown={(e) => e.preventDefault()}
                        className="paper-range flex-1 min-w-[80px]"
                        aria-label="Plane Speed Throttle"
                        title="Adjust Plane Cruise Speed (Q / E or Shift / Ctrl)"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          handleNudgeThrottle(10);
                          e.currentTarget.blur();
                        }}
                        className="w-5 h-5 rounded-md paper-control-btn flex items-center justify-center text-[#FF6B4A] hover:text-[#2c221e] active:scale-95 transition-transform cursor-pointer shrink-0"
                        title="Increase Speed (E / Shift / +)"
                        aria-label="Increase Speed"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Altitude Bar Gauge */}
                  <div className="flex-1 min-w-[100px] max-w-[140px]">
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-[#5c493a]">Altitude</span>
                      <span className="font-mono-num font-bold text-[#2c221e]">
                        {telemetry.altitude}m
                        {telemetry.inThermal ? ' · ↑' : ''}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full paper-control-well overflow-hidden">
                      <div
                        className={`h-full transition-all duration-100 rounded-full ${
                          telemetry.inThermal ? 'bg-[#4A8C66]' : 'bg-[#2c221e]/80'
                        }`}
                        style={{ width: `${altitudePct}%` }}
                      />
                    </div>
                  </div>

                  {/* Interactive Takeoff Power / Rotate (on runway) or Flutter Boost (airborne) Button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      if (isOnRunway) {
                        handleTakeoff();
                      } else {
                        handleTriggerBoost();
                      }
                      e.currentTarget.blur();
                    }}
                    disabled={!isOnRunway && !boostReady}
                    title={
                      isOnRunway
                        ? vrReady
                          ? `Pull up (${climbKeyLabel}) or click to rotate & climb`
                          : 'Engage Takeoff Power (Shortcut: Spacebar), then pull up at 19 kts'
                        : 'Trigger Paper-Flutter Boost (Shortcut: Spacebar)'
                    }
                    className={`px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      vrReady
                        ? 'bg-gradient-to-b from-[#458B67] to-[#347152] text-white shadow-xs active:scale-95'
                        : isOnRunway || boostReady
                        ? 'bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] text-white shadow-xs active:scale-95'
                        : 'paper-control-well text-[#7b6553] opacity-75'
                    }`}
                  >
                    {isOnRunway ? (
                      <PlaneTakeoff className="w-3.5 h-3.5" />
                    ) : (
                      <Wind className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {isOnRunway
                        ? vrReady
                          ? `Climb (${climbKeyLabel})`
                          : 'Takeoff Power'
                        : boostReady
                        ? 'Boost (Space)'
                        : 'Cooling...'}
                    </span>
                  </button>
                </div>

                {/* 2. Translucent Segmented Camera View Switcher */}
                <div className="flex items-center gap-1 p-1 rounded-xl paper-control-well">
                  <Camera className="w-3.5 h-3.5 text-[#6e5a49] ml-1.5 mr-0.5 hidden sm:block" />
                  {CAMERA_ORDER.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCameraPreset(preset)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                        cameraPreset === preset
                          ? 'paper-control-btn text-[#2c221e]'
                          : 'text-[#5c493a] hover:text-[#2c221e]'
                      }`}
                      title="Switch Camera View (Shortcut: C)"
                    >
                      {CAMERA_LABELS[preset]}
                    </button>
                  ))}
                </div>

                {/* 3. Origami Paper Swatches */}
                <div
                  className="flex items-center gap-1.5 px-2 py-1 rounded-xl paper-control-well"
                  aria-label="Paper Color Finish"
                >
                  {(
                    [
                      { id: 'cream', hex: '#FAF6F0', label: 'Cream Paper' },
                      { id: 'coral', hex: '#FFE4DC', label: 'Sakura Coral' },
                      { id: 'gold', hex: '#FFF2CC', label: 'Sunlit Gold' },
                    ] as Array<{ id: PaperThemeId; hex: string; label: string }>
                  ).map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      onClick={() => setPaperTheme(swatch.id)}
                      title={swatch.label}
                      className={`w-5 h-5 rounded-full border-2 transition-transform cursor-pointer ${
                        paperTheme === swatch.id
                          ? 'border-[#FF6B4A] scale-110'
                          : 'border-[#bba58e] hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                      aria-label={swatch.label}
                    />
                  ))}
                </div>

                {/* 4. Tactile Utility Control Buttons (Pitch Axis, On-Screen Stick, Audio, Pause) */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setInvertPitch((prev) => !prev)}
                    className="px-2.5 py-1.5 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] transition-colors cursor-pointer whitespace-nowrap"
                    title="Toggle Pitch Direction (W/S)"
                  >
                    {invertPitch ? 'W: Climb' : 'W: Dive'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowTouchControls((prev) => !prev)}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      showTouchControls
                        ? 'bg-[#FF6B4A] text-white shadow-xs'
                        : 'paper-control-btn text-[#2c221e]'
                    }`}
                    title="Toggle On-Screen Flight Stick & Trim Controls"
                    aria-label="Toggle On-Screen Flight Stick"
                  >
                    <Gamepad2 className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">Stick</span>
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      setShowMultiplayerModal(true);
                      e.currentTarget.blur();
                    }}
                    className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap ${
                      isP2PConnected
                        ? 'bg-[#2E8BC0] text-white shadow-xs'
                        : 'paper-control-btn text-[#2c221e]'
                    }`}
                    title="Pure WebRTC P2P Multiplayer"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span className="hidden lg:inline">
                      {isP2PConnected ? 'Co-op' : 'P2P'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className="p-1.5 rounded-xl paper-control-btn text-[#2c221e] transition-colors cursor-pointer"
                    title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                    aria-label={isMuted ? 'Unmute Audio' : 'Mute Audio'}
                  >
                    {isMuted ? (
                      <VolumeX className="w-4 h-4 text-[#FF6B4A]" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setPhase('paused')}
                    className="px-3 py-1.5 rounded-xl bg-[#2c221e]/90 hover:bg-[#2c221e] text-[#FAF6F0] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Pause</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          3. PAUSE MODAL (ESC)
         ===================================================================== */}
      {phase === 'paused' && (
        <div className="fixed inset-0 z-30 overflow-y-auto overscroll-contain bg-[#2c221e]/35">
          <div className="min-h-full flex items-center justify-center p-4 sm:p-6">
            <div className="paper-surface-strong paper-card-crease rounded-2xl p-6 sm:p-7 max-w-md w-full my-auto">
            <div className="text-xs font-medium text-[#6e5a49] mb-1">
              Flight Paused · {mode === 'trial' ? 'Ring Trial' : 'Zen Free Flight'}
            </div>
            <h2 className="font-display text-3xl font-bold text-[#2c221e] mb-4">
              Resting on the Breeze
            </h2>

            <div className="grid grid-cols-3 gap-3 py-3.5 px-4 rounded-xl paper-control-well mb-6">
              <div>
                <div className="text-[11px] text-[#6e5a49]">Score</div>
                <div className="text-lg font-bold font-mono-num text-[#2c221e]">
                  {telemetry.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6e5a49]">Altitude</div>
                <div className="text-lg font-bold font-mono-num text-[#2c221e]">
                  {telemetry.altitude}m
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#6e5a49]">Best Score</div>
                <div className="text-lg font-bold font-mono-num text-[#2c221e]">
                  {highScore.toLocaleString()}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 mb-6">
              <button
                type="button"
                onClick={handleReturnToRunway}
                className="w-full py-2.5 px-4 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] flex items-center justify-between cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <PlaneLanding className="w-3.5 h-3.5 text-[#3D7A5A]" />
                  <span>Return to Sky Runway</span>
                </span>
                <span className="font-mono-num text-[#3D7A5A]">
                  {telemetry.runwayDistance}m away
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowMultiplayerModal(true)}
                className="w-full py-2.5 px-4 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] flex items-center justify-between cursor-pointer"
              >
                <span>Multiplayer P2P (WebRTC)</span>
                <span className="font-mono-num text-[#2E8BC0]">
                  {isP2PConnected ? `Connected · ${p2pSnapshot.partnerName}` : 'Pair via Flight ID'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setInvertPitch((prev) => !prev)}
                className="w-full py-2.5 px-4 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] flex items-center justify-between cursor-pointer"
              >
                <span>Pitch Control Axis</span>
                <span className="font-mono-num">
                  {invertPitch ? 'W: Climb / S: Dive' : 'W: Dive / S: Climb'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowTouchControls((prev) => !prev)}
                className="w-full py-2.5 px-4 rounded-xl paper-control-btn text-xs font-semibold text-[#2c221e] flex items-center justify-between cursor-pointer"
              >
                <span>On-Screen Flight Stick &amp; Boost Pod</span>
                <span className="font-mono-num">
                  {showTouchControls ? 'Visible' : 'Hidden'}
                </span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => setPhase('playing')}
                className="flex-1 py-3 px-5 rounded-xl bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Resume Flight</span>
              </button>

              <button
                type="button"
                onClick={handleStartFlight}
                className="py-3 px-4 rounded-xl bg-[#2c221e] hover:bg-[#3f312b] text-[#FAF6F0] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Restart</span>
              </button>
            </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          4. END SCREEN (Final Score, LocalStorage High Score & Instant Restart)
         ===================================================================== */}
      {phase === 'ended' && (
        <div className="fixed inset-0 z-30 overflow-y-auto overscroll-contain bg-[#2c221e]/35">
          <div className="min-h-full flex items-center justify-center p-4 sm:p-6">
            <div className="paper-surface-strong paper-card-crease rounded-2xl p-6 sm:p-8 max-w-md w-full my-auto">
            <div className="flex items-center justify-between text-xs font-medium text-[#6e5a49] mb-1">
              <span>
                {endReason === 'victory'
                  ? 'All 15 Origami Rings Cleared'
                  : 'Golden-Hour Flight Complete'}
              </span>
              {isNewHighScore && (
                <span className="font-semibold text-[#FF6B4A]">New High Score</span>
              )}
            </div>

            <h2 className="font-display text-3xl sm:text-4xl font-bold text-[#2c221e] mb-2">
              {endReason === 'victory' ? 'Master Paper Pilot' : 'Sunlit Touchdown'}
            </h2>

            <p className="text-sm text-[#4e3e32] mb-6">
              {endReason === 'victory'
                ? 'You threaded 15 coral and gold rings across the infinite origami sky with time to spare.'
                : 'The evening breeze settled across the origami archipelago. Ready for another launch?'}
            </p>

            {/* Score Summary Box */}
            <div className="grid grid-cols-2 gap-4 p-4 rounded-xl paper-control-well mb-6">
              <div>
                <div className="text-xs font-medium text-[#6e5a49] mb-0.5">
                  Final Score
                </div>
                <div className="text-3xl font-bold font-mono-num text-[#2c221e]">
                  {telemetry.score.toLocaleString()}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-[#6e5a49] mb-0.5">
                  High Score
                </div>
                <div className="text-3xl font-bold font-mono-num text-[#FF6B4A]">
                  {Math.max(highScore, telemetry.score).toLocaleString()}
                </div>
              </div>

              <div className="pt-2 border-t border-[#cbb69e]/50">
                <div className="text-xs text-[#6e5a49]">Rings Collected</div>
                <div className="text-base font-bold font-mono-num text-[#2c221e]">
                  {telemetry.ringsCollected}
                </div>
              </div>

              <div className="pt-2 border-t border-[#cbb69e]/50">
                <div className="text-xs text-[#6e5a49]">Final Altitude</div>
                <div className="text-base font-bold font-mono-num text-[#2c221e]">
                  {telemetry.altitude}m
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleStartFlight}
                className="flex-1 py-3.5 px-6 rounded-xl bg-gradient-to-b from-[#FF785A] to-[#EB5A3A] text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Fly Again</span>
              </button>

              <button
                type="button"
                onClick={() => setPhase('title')}
                className="py-3.5 px-5 rounded-xl paper-control-btn text-[#2c221e] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Wind className="w-4 h-4" />
                <span>Title Screen</span>
              </button>
            </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
