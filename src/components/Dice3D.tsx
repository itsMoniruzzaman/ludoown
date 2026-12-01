import { useEffect, useState } from 'react';
import type { PlayerColor } from '../types/game';

interface Dice3DProps {
  value: number | null;
  rolling: boolean;
  canRoll: boolean;
  accentColor: PlayerColor;
  onRoll: () => void;
}

const FACE_ROTATIONS: Record<number, { x: number; y: number }> = {
  1: { x: 0, y: 0 },
  2: { x: 0, y: -90 },
  3: { x: -90, y: 0 },
  4: { x: 90, y: 0 },
  5: { x: 0, y: 90 },
  6: { x: 0, y: 180 },
};

const PIP_MAP: Record<number, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 24],
    [72, 24],
    [28, 50],
    [72, 50],
    [28, 76],
    [72, 76],
  ],
};

const FACE_STYLE: Record<PlayerColor, { bg: string; border: string; pip: string }> = {
  red: {
    bg: 'linear-gradient(145deg, #f87171 0%, #dc2626 55%, #991b1b 100%)',
    border: '#fca5a5',
    pip: '#ffffff',
  },
  green: {
    bg: 'linear-gradient(145deg, #4ade80 0%, #008a3b 55%, #14532d 100%)',
    border: '#86efac',
    pip: '#ffffff',
  },
  yellow: {
    bg: 'linear-gradient(145deg, #fef08a 0%, #eab308 55%, #a16207 100%)',
    border: '#fef9c3',
    pip: '#0f172a',
  },
  blue: {
    bg: 'linear-gradient(145deg, #7dd3fc 0%, #0284c7 55%, #075985 100%)',
    border: '#bae6fd',
    pip: '#ffffff',
  },
};

function CubeFace({
  faceNum,
  transform,
  color,
}: {
  faceNum: number;
  transform: string;
  color: PlayerColor;
}) {
  const theme = FACE_STYLE[color];
  const pips = PIP_MAP[faceNum] ?? PIP_MAP[1];
  return (
    <div
      className="absolute inset-0 rounded-[10px] border"
      style={{
        transform,
        background: theme.bg,
        borderColor: theme.border,
        backfaceVisibility: 'hidden',
        boxShadow: 'inset 0 2px 5px rgba(255,255,255,0.35), inset 0 -2px 5px rgba(0,0,0,0.35)',
      }}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full">
        {pips.map(([cx, cy], i) => (
          <circle key={i} cx={cx} cy={cy} r="9.8" fill={theme.pip} />
        ))}
      </svg>
    </div>
  );
}

export function Dice3D({ value, rolling, canRoll, accentColor, onRoll }: Dice3DProps) {
  const [rot, setRot] = useState<{ x: number; y: number; z: number }>({ x: -16, y: 20, z: 0 });

  useEffect(() => {
    if (rolling) {
      setRot((prev) => ({
        x: prev.x + 540,
        y: prev.y + 720,
        z: prev.z + 180,
      }));
      return;
    }
    const target = FACE_ROTATIONS[value ?? 1] ?? FACE_ROTATIONS[1];
    // Add slight isometric tilt so the 3D sides stay visible
    setRot({ x: target.x - 12, y: target.y + 14, z: 0 });
  }, [rolling, value]);

  const half = 24; // 48px 3D cube

  return (
    <button
      type="button"
      onClick={onRoll}
      disabled={!canRoll || rolling}
      aria-label={canRoll ? 'Roll 3D dice' : `Dice showing ${value ?? 'ready'}`}
      className={`relative flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-2xl border-[3px] border-amber-300 bg-gradient-to-b from-amber-50 via-white to-amber-100 shadow-[0_8px_24px_rgba(0,0,0,0.6)] transition-transform duration-150 ${
        canRoll
          ? 'animate-turn-glow cursor-pointer hover:scale-105 active:scale-95'
          : 'cursor-not-allowed opacity-90'
      }`}
    >
      <div style={{ perspective: '320px' }} className="flex h-12 w-12 items-center justify-center">
        <div
          className="relative h-12 w-12"
          style={{
            transformStyle: 'preserve-3d',
            transform: `translateZ(-${half}px) rotateX(${rot.x}deg) rotateY(${rot.y}deg) rotateZ(${rot.z}deg)`,
            transition: rolling
              ? 'transform 440ms cubic-bezier(0.22, 1, 0.36, 1)'
              : 'transform 520ms cubic-bezier(0.18, 0.89, 0.32, 1.18)',
          }}
        >
          <CubeFace faceNum={1} transform={`rotateY(0deg) translateZ(${half}px)`} color={accentColor} />
          <CubeFace faceNum={6} transform={`rotateY(180deg) translateZ(${half}px)`} color={accentColor} />
          <CubeFace faceNum={2} transform={`rotateY(90deg) translateZ(${half}px)`} color={accentColor} />
          <CubeFace faceNum={5} transform={`rotateY(-90deg) translateZ(${half}px)`} color={accentColor} />
          <CubeFace faceNum={3} transform={`rotateX(90deg) translateZ(${half}px)`} color={accentColor} />
          <CubeFace faceNum={4} transform={`rotateX(-90deg) translateZ(${half}px)`} color={accentColor} />
        </div>
      </div>

      {canRoll && !rolling && (
        <span className="pointer-events-none absolute -top-3 rounded-full border border-amber-100 bg-amber-400 px-2.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-slate-950 shadow">
          Roll
        </span>
      )}
    </button>
  );
}
