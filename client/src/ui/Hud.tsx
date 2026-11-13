import { formatTicks } from '../../../shared/sim.ts';
import type { Track } from '../../../shared/track.ts';
import type { HudState } from '../game/engine.ts';
import { Minimap } from './Brand.tsx';

export function Hud({ hud, track }: { hud: HudState; track: Track }) {
  const laps = [];
  let prev = 0;
  for (let i = 0; i < hud.laps; i++) {
    const done = hud.lapTicks[i];
    const cur = i === hud.lapTicks.length;
    laps.push(
      <div key={i} className={cur ? 'cur num' : 'num'}>
        L{i + 1} {done !== undefined ? formatTicks(done - prev) : cur ? formatTicks(Math.max(0, hud.tick - prev)) : '-:--.---'}
      </div>,
    );
    if (done !== undefined) prev = done;
  }
  const speedFrac = Math.min(1, hud.speedKmh / 330);
  const arc = 251.3; // half circumference of r=80
  return (
    <div className="hud" aria-live="off">
      <div className="hud-tl">
        <div className="hud-block">
          <div className="label">Lap</div>
          <div className="big num">
            {Math.min(hud.lap, hud.laps)}
            <small>/{hud.laps}</small>
          </div>
        </div>
        <div className="hud-block">
          <div className="label">Time</div>
          <div className="big num">{formatTicks(hud.tick)}</div>
          <div className="laps">{laps}</div>
        </div>
      </div>

      <div className="hud-tc">
        {hud.delta !== null && (
          <>
            <div className={`delta num panel ${hud.delta <= 0 ? 'ahead' : 'behind'}`}>
              {hud.delta <= 0 ? '−' : '+'}
              {Math.abs(hud.delta).toFixed(2)}
            </div>
            <div className="label" style={{ marginTop: 6 }}>
              vs {hud.deltaVs}
            </div>
          </>
        )}
        {hud.split && (
          <div key={hud.split.n} className={`split panel ${hud.split.delta === null ? '' : hud.split.delta <= 0 ? 'ahead' : 'behind'}`} aria-live="polite">
            <span className="label">
              L{hud.split.lap} S{hud.split.sector}
            </span>
            <span className="num">{hud.split.time.toFixed(3)}</span>
            {hud.split.delta !== null && (
              <b className="num">
                {hud.split.delta <= 0 ? '−' : '+'}
                {Math.abs(hud.split.delta).toFixed(2)}
              </b>
            )}
          </div>
        )}
      </div>

      <div className="hud-tr">
        <div className="label">Position</div>
        <div className="pos num">
          P{hud.position}
          <small>/{hud.racers}</small>
        </div>
      </div>

      <div className="hud-bl">
        <div className="minimap panel">
          <Minimap track={track} player={hud.player} ghosts={hud.ghosts} />
        </div>
      </div>

      <div className="hud-br">
        <div className="meters">
          <div>
            <div className="label">Boost</div>
            <div className="bar">
              <i style={{ width: `${hud.boost * 100}%` }} />
            </div>
          </div>
          <div>
            <div className="label">Drift charge</div>
            <div className="tiers">
              {[1, 2, 3].map((t) => (
                <i key={t} className={hud.driftTier >= t ? `t${t}` : ''} />
              ))}
            </div>
          </div>
        </div>
        <div className="speedo">
          <svg viewBox="0 0 210 120">
            <path d="M25 110 A80 80 0 0 1 185 110" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="10" />
            <path
              d="M25 110 A80 80 0 0 1 185 110"
              fill="none"
              stroke={hud.boost > 0 ? '#ffd23f' : '#ff6a2b'}
              strokeWidth="10"
              strokeDasharray={`${arc * speedFrac} ${arc}`}
              style={{ filter: `drop-shadow(0 0 8px ${hud.boost > 0 ? '#ffd23f' : '#ff6a2b'})` }}
            />
            {Array.from({ length: 12 }, (_, i) => {
              const a = Math.PI - (i / 11) * Math.PI;
              return <line key={i} x1={105 + Math.cos(a) * 68} y1={110 - Math.sin(a) * 68} x2={105 + Math.cos(a) * 62} y2={110 - Math.sin(a) * 62} stroke="rgba(255,255,255,0.35)" strokeWidth="1.5" />;
            })}
          </svg>
          <div className="val num">{hud.speedKmh}</div>
          <div className="unit label">km/h</div>
        </div>
      </div>
      {hud.wall && <div className="wallflash" />}
    </div>
  );
}
