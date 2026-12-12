import React, { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Minus, Plus, Wind } from 'lucide-react';
import { TouchControlInput } from './OrigamiCanvas';

interface TouchControlsOverlayProps {
  touchInputRef: React.MutableRefObject<TouchControlInput>;
  boostCooldown: number;
  throttle: number;
  invertPitch: boolean;
  visible: boolean;
}

export const TouchControlsOverlay: React.FC<TouchControlsOverlayProps> = ({
  touchInputRef,
  boostCooldown,
  throttle,
  invertPitch,
  visible,
}) => {
  const padRef = useRef<HTMLDivElement | null>(null);
  const [knobPos, setKnobPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const activePointerId = useRef<number | null>(null);

  if (!visible) return null;

  const maxRadius = 46;

  const updateStick = (clientX: number, clientY: number) => {
    const pad = padRef.current;
    if (!pad) return;
    const rect = pad.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    setKnobPos({ x: dx, y: dy });
    touchInputRef.current.pitch = dy / maxRadius;
    touchInputRef.current.roll = dx / maxRadius;
  };

  const resetStick = () => {
    activePointerId.current = null;
    setIsDragging(false);
    setKnobPos({ x: 0, y: 0 });
    touchInputRef.current.pitch = 0;
    touchInputRef.current.roll = 0;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    activePointerId.current = e.pointerId;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    updateStick(e.clientX, e.clientY);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    resetStick();
  };

  const handleBoostPress = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    touchInputRef.current.boostRequested = true;
  };

  const setPitchHold = (val: number) => {
    touchInputRef.current.pitch = val;
  };

  const setThrottleRate = (rate: number) => {
    touchInputRef.current.throttleRate = rate;
  };

  const boostReady = boostCooldown <= 0.01;
  const boostProgress = Math.max(0, Math.min(1, 1 - boostCooldown));
  const ringCircumference = 2 * Math.PI * 36;
  const strokeDashoffset = ringCircumference * (1 - boostProgress);

  return (
    <div className="fixed inset-x-0 bottom-28 z-20 pointer-events-none flex items-end justify-between px-5 sm:px-9">
      {/* Left Translucent Flight Stick Gimbal */}
      <div className="flex flex-col items-center gap-1.5">
        <div
          ref={padRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`pointer-events-auto relative w-32 h-32 rounded-full paper-surface flex items-center justify-center touch-none cursor-grab active:cursor-grabbing transition-shadow ${
            isDragging ? 'ring-2 ring-[#FF6B4A]/50' : ''
          }`}
          aria-label="Flight Pitch and Bank Thumbstick"
        >
          {/* Translucent Gimbal SVG Dial & Vector Tether */}
          <svg
            viewBox="-64 -64 128 128"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <circle
              cx="0"
              cy="0"
              r="52"
              fill="none"
              stroke="rgba(140, 114, 90, 0.32)"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <circle
              cx="0"
              cy="0"
              r="26"
              fill="none"
              stroke="rgba(140, 114, 90, 0.25)"
              strokeWidth="1"
            />
            <line
              x1="-54"
              y1="0"
              x2="54"
              y2="0"
              stroke="rgba(140, 114, 90, 0.24)"
              strokeWidth="1"
            />
            <line
              x1="0"
              y1="-54"
              x2="0"
              y2="54"
              stroke="rgba(140, 114, 90, 0.24)"
              strokeWidth="1"
            />
            {/* Dynamic vector tether from center to thumb stick */}
            {(Math.abs(knobPos.x) > 1 || Math.abs(knobPos.y) > 1) && (
              <line
                x1="0"
                y1="0"
                x2={knobPos.x}
                y2={knobPos.y}
                stroke="#FF6B4A"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
            )}
          </svg>

          {/* Cardinal Axis Micro Labels */}
          <span className="absolute top-1.5 text-[9px] font-bold tracking-wider text-[#6e5a49]/80">
            {invertPitch ? 'CLIMB' : 'DIVE'}
          </span>
          <span className="absolute bottom-1.5 text-[9px] font-bold tracking-wider text-[#6e5a49]/80">
            {invertPitch ? 'DIVE' : 'CLIMB'}
          </span>
          <span className="absolute left-2 text-[9px] font-bold text-[#6e5a49]/80">
            L
          </span>
          <span className="absolute right-2 text-[9px] font-bold text-[#6e5a49]/80">
            R
          </span>

          {/* Tactile Origami Thumb Knob */}
          <div
            style={{
              transform: `translate3d(${knobPos.x}px, ${knobPos.y}px, 0)`,
            }}
            className="w-12 h-12 rounded-full bg-gradient-to-b from-[#FF7B5C] to-[#EB5737] border-2 border-[#FAF6F0] shadow-md flex items-center justify-center transition-transform duration-75"
          >
            <div className="w-3.5 h-3.5 rotate-45 bg-[#FAF6F0] shadow-2xs" />
          </div>
        </div>
        <span className="text-[10px] font-semibold text-[#5c493a] paper-surface px-2.5 py-0.5 rounded-md">
          Flight Stick
        </span>
      </div>

      {/* Right Translucent Speed, Pitch Trim & Flutter Boost Pod */}
      <div className="flex items-end gap-2">
        {/* Speed Throttle + / - Hold Buttons */}
        <div className="pointer-events-auto paper-surface rounded-2xl p-1.5 flex flex-col items-center gap-1">
          <button
            type="button"
            onPointerDown={() => setThrottleRate(1)}
            onPointerUp={() => setThrottleRate(0)}
            onPointerLeave={() => setThrottleRate(0)}
            onPointerCancel={() => setThrottleRate(0)}
            className="w-11 h-9 rounded-xl paper-control-btn flex flex-col items-center justify-center text-[#2c221e] active:scale-95 transition-transform touch-none cursor-pointer"
            title="Increase Speed (Hold)"
            aria-label="Increase Speed"
          >
            <Plus className="w-3.5 h-3.5 text-[#FF6B4A]" />
            <span className="text-[8px] font-bold leading-none">Fast</span>
          </button>
          <span className="text-[10px] font-mono-num font-bold text-[#2c221e] py-0.5">
            {throttle}%
          </span>
          <button
            type="button"
            onPointerDown={() => setThrottleRate(-1)}
            onPointerUp={() => setThrottleRate(0)}
            onPointerLeave={() => setThrottleRate(0)}
            onPointerCancel={() => setThrottleRate(0)}
            className="w-11 h-9 rounded-xl paper-control-btn flex flex-col items-center justify-center text-[#2c221e] active:scale-95 transition-transform touch-none cursor-pointer"
            title="Decrease Speed (Hold)"
            aria-label="Decrease Speed"
          >
            <Minus className="w-3.5 h-3.5 text-[#5c493a]" />
            <span className="text-[8px] font-bold leading-none">Slow</span>
          </button>
        </div>

        {/* Quick Pitch Dive / Climb Hold Buttons */}
        <div className="pointer-events-auto paper-surface rounded-2xl p-1.5 flex flex-col gap-1.5">
          <button
            type="button"
            onPointerDown={() => setPitchHold(-0.85)}
            onPointerUp={() => setPitchHold(0)}
            onPointerLeave={() => setPitchHold(0)}
            onPointerCancel={() => setPitchHold(0)}
            className="w-11 h-11 rounded-xl paper-control-btn flex flex-col items-center justify-center text-[#2c221e] active:scale-95 transition-transform touch-none cursor-pointer"
            title={invertPitch ? 'Climb' : 'Dive'}
          >
            <ArrowUp className="w-4 h-4 text-[#FF6B4A]" />
            <span className="text-[9px] font-bold">
              {invertPitch ? 'Climb' : 'Dive'}
            </span>
          </button>
          <button
            type="button"
            onPointerDown={() => setPitchHold(0.85)}
            onPointerUp={() => setPitchHold(0)}
            onPointerLeave={() => setPitchHold(0)}
            onPointerCancel={() => setPitchHold(0)}
            className="w-11 h-11 rounded-xl paper-control-btn flex flex-col items-center justify-center text-[#2c221e] active:scale-95 transition-transform touch-none cursor-pointer"
            title={invertPitch ? 'Dive' : 'Climb'}
          >
            <ArrowDown className="w-4 h-4 text-[#5c493a]" />
            <span className="text-[9px] font-bold">
              {invertPitch ? 'Dive' : 'Climb'}
            </span>
          </button>
        </div>

        {/* Circular Translucent Flutter Boost Button with SVG Cooldown Ring */}
        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onPointerDown={handleBoostPress}
            disabled={!boostReady}
            className={`pointer-events-auto relative w-24 h-24 rounded-full paper-surface flex flex-col items-center justify-center gap-1 touch-none transition-transform active:scale-95 cursor-pointer ${
              boostReady ? 'text-[#2c221e]' : 'opacity-75 text-[#8c7a6b]'
            }`}
            aria-label="Flutter Boost"
          >
            <svg
              viewBox="0 0 84 84"
              className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
            >
              <circle
                cx="42"
                cy="42"
                r="36"
                fill="none"
                stroke="rgba(180, 152, 128, 0.28)"
                strokeWidth="3.5"
              />
              <circle
                cx="42"
                cy="42"
                r="36"
                fill="none"
                stroke={boostReady ? '#FF6B4A' : '#F4B942'}
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
              />
            </svg>

            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shadow-xs transition-colors ${
                boostReady
                  ? 'bg-gradient-to-b from-[#FF7B5C] to-[#EB5737] text-white'
                  : 'bg-[#e6dacb]/80 text-[#7c6a5a]'
              }`}
            >
              <Wind className="w-5 h-5" />
            </div>
            <span className="text-[11px] font-bold tracking-tight whitespace-nowrap">
              {boostReady ? 'Boost' : 'Ready...'}
            </span>
          </button>
          <span className="text-[10px] font-semibold text-[#5c493a] paper-surface px-2.5 py-0.5 rounded-md">
            Spacebar
          </span>
        </div>
      </div>
    </div>
  );
};
