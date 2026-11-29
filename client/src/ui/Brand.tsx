import { useMemo } from 'react';
import type { Track } from '../../../shared/track.ts';
import type { Livery } from '../game/liveries.ts';
import type { BodyId } from '../../../shared/cars.ts';
import { cssHex } from '../game/palette.ts';

/** Your car from above, nose to the right, in a livery's colors. The car's left side is on top. */
export function CarBadge({ livery }: { livery: Livery }) {
  const [podL, podR] = livery.pods.map(cssHex);
  const [lightL, lightR] = livery.lights.map(cssHex);
  const hull = cssHex(livery.hull);
  const trim = cssHex(livery.trim);
  const band = 18 / livery.wing.length;
  return (
    <svg viewBox="0 0 48 28" width="48" height="28" aria-hidden="true">
      {/* The rear wing, in its bands from the car's left (top) to its right. */}
      {livery.wing.map((c, i) => (
        <rect key={i} x="1" y={5 + i * band} width="4" height={band} fill={cssHex(c)} />
      ))}
      <rect x="1" y="5" width="4" height="18" rx="1" fill="none" stroke={trim} strokeWidth="0.8" />
      <rect x="5" y="3" width="28" height="6" rx="3" fill={podL} stroke="rgba(255,255,255,0.2)" strokeWidth="0.4" />
      <rect x="5" y="19" width="28" height="6" rx="3" fill={podR} stroke="rgba(255,255,255,0.2)" strokeWidth="0.4" />
      <circle cx="5.5" cy="6" r="1.8" fill={trim} />
      <circle cx="5.5" cy="22" r="1.8" fill={trim} />
      <line x1="9" y1="3.4" x2="29" y2="3.4" stroke={lightL} strokeWidth="1" />
      <line x1="9" y1="24.6" x2="29" y2="24.6" stroke={lightR} strokeWidth="1" />
      <path d="M4 8.5 30 10.5 46 14 30 17.5 4 19.5Z" fill={hull} stroke="rgba(255,255,255,0.3)" strokeWidth="0.6" strokeLinejoin="round" />
      {livery.decal !== 'none' && <line x1="6" y1="14" x2="18" y2="14" stroke={cssHex(livery.mark)} strokeWidth="2" strokeLinecap="round" />}
      <ellipse cx="25" cy="14" rx="6" ry="2.6" fill="#0a1a2a" stroke="rgba(125,249,255,0.35)" strokeWidth="0.5" />
    </svg>
  );
}

/** A body shape from above, nose to the right, in the paint you picked. Left side on top. */
export function BodyBadge({ body, livery }: { body: BodyId; livery: Livery }) {
  const [podL, podR] = livery.pods.map(cssHex);
  const hull = cssHex(livery.hull);
  const glow = cssHex(livery.glow);
  const edge = 'rgba(255,255,255,0.3)';
  const glass = <ellipse cx="27" cy="14" rx="5" ry="2.2" fill="#0a1a2a" stroke="rgba(125,249,255,0.35)" strokeWidth="0.5" />;
  return (
    <svg viewBox="0 0 48 28" width="48" height="28" aria-hidden="true">
      {body === 'manta' && (
        <>
          <path d="M3 1.5 7 2 34 12 46 14 34 16 7 26 3 26.5 8 14Z" fill={hull} stroke={edge} strokeWidth="0.6" strokeLinejoin="round" />
          <rect x="2" y="2.5" width="11" height="4" rx="2" fill={podL} />
          <rect x="2" y="21.5" width="11" height="4" rx="2" fill={podR} />
          {glass}
        </>
      )}
      {body === 'halo' && (
        <>
          <rect x="3" y="5" width="4" height="18" rx="1" fill={hull} stroke={edge} strokeWidth="0.6" />
          <rect x="6" y="7.5" width="26" height="4.5" rx="2.2" fill={podL} />
          <rect x="6" y="16" width="26" height="4.5" rx="2.2" fill={podR} />
          <path d="M5 11.5 30 12.5 46 14 30 15.5 5 16.5Z" fill={hull} stroke={edge} strokeWidth="0.6" strokeLinejoin="round" />
          {glass}
          <path d="M24 9.5 Q30 14 24 18.5" fill="none" stroke={glow} strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {body === 'arrow' && (
        <>
          <rect x="1" y="5" width="4" height="18" rx="1" fill={hull} stroke={edge} strokeWidth="0.6" />
          <rect x="5" y="3" width="28" height="6" rx="3" fill={podL} />
          <rect x="5" y="19" width="28" height="6" rx="3" fill={podR} />
          <path d="M4 8.5 30 10.5 46 14 30 17.5 4 19.5Z" fill={hull} stroke={edge} strokeWidth="0.6" strokeLinejoin="round" />
          {glass}
        </>
      )}
    </svg>
  );
}

/** The brand mark: a closed racing line with a ghost chasing the signal. */
export function Logo({ size = 46 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id="lg" x1="0" x2="1">
          <stop offset="0" stopColor="#7df9ff" stopOpacity="0.1" />
          <stop offset="1" stopColor="#7df9ff" />
        </linearGradient>
      </defs>
      <path d="M8 30c0-12 9-22 20-22 8 0 12 5 12 11 0 9-9 11-15 11-5 0-7 3-7 6 0 3 3 5 8 5" fill="none" stroke="url(#lg)" strokeWidth="3" strokeLinecap="round" />
      <path d="M26 41c6 0 13-3 14-9" fill="none" stroke="#ff6a2b" strokeWidth="3" strokeLinecap="round" />
      <circle cx="40" cy="32" r="3.2" fill="#ff6a2b" />
      <circle cx="28" cy="8" r="2.2" fill="#7df9ff" />
    </svg>
  );
}

interface MinimapProps {
  track: Track;
  player?: [number, number] | null;
  ghosts?: Array<{ x: number; z: number; self: boolean; color?: string }>;
  animated?: boolean;
}

/** North-up track outline with live racer dots. */
export function Minimap({ track, player, ghosts = [], animated }: MinimapProps) {
  const view = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < track.n; i++) {
      minX = Math.min(minX, track.x[i]);
      maxX = Math.max(maxX, track.x[i]);
      minZ = Math.min(minZ, track.z[i]);
      maxZ = Math.max(maxZ, track.z[i]);
    }
    const span = Math.max(maxX - minX, maxZ - minZ);
    const scale = 100 / span;
    const ox = (100 - (maxX - minX) * scale) / 2;
    const oz = (100 - (maxZ - minZ) * scale) / 2;
    // Mirror x so the map matches the chase camera's left/right.
    const map = (x: number, z: number): [number, number] => [100 - (ox + (x - minX) * scale), 100 - (oz + (z - minZ) * scale)];
    let d = '';
    for (let i = 0; i <= track.n; i += 3) {
      const [x, y] = map(track.x[i % track.n], track.z[i % track.n]);
      d += `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    d += 'Z';
    const start = map(track.x[0], track.z[0]);
    return { d, map, start };
  }, [track]);

  return (
    <svg viewBox="-6 -6 112 112" role="img" aria-label="Track map">
      <path d={view.d} fill="none" stroke="rgba(125,249,255,0.12)" strokeWidth="7" strokeLinejoin="round" />
      <path
        d={view.d}
        fill="none"
        stroke="rgba(125,249,255,0.75)"
        strokeWidth="1.4"
        strokeLinejoin="round"
        strokeDasharray={animated ? '6 4' : undefined}
        style={animated ? { animation: 'dash 6s linear infinite' } : undefined}
      />
      <rect x={view.start[0] - 2.5} y={view.start[1] - 2.5} width="5" height="5" fill="#ff6a2b" transform={`rotate(45 ${view.start[0]} ${view.start[1]})`} />
      {ghosts.map((g, i) => {
        const [x, y] = view.map(g.x, g.z);
        return <circle key={i} cx={x} cy={y} r="2.6" fill={g.color ?? (g.self ? '#c8a6ff' : '#7df9ff')} opacity="0.9" />;
      })}
      {player && (
        <circle cx={view.map(player[0], player[1])[0]} cy={view.map(player[0], player[1])[1]} r="3.6" fill="#ff6a2b" stroke="#fff" strokeWidth="0.8" />
      )}
      <style>{'@keyframes dash { to { stroke-dashoffset: -100; } }'}</style>
    </svg>
  );
}
