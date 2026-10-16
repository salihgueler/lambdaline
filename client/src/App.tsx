import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { decodeInputs } from '../../shared/codec.ts';
import { INPUT_DOWN, INPUT_DRIFT, INPUT_LEFT, INPUT_RIGHT, INPUT_UP, formatTicks } from '../../shared/sim.ts';
import { CIRCUITS, DEFAULT_CIRCUIT, circuitById } from '../../shared/circuits.ts';
import type { Track } from '../../shared/track.ts';
import { api, live, local, type CircuitInfo, type Entry, type LiveRun, type SubmitResult } from './api.ts';
import { Engine, type FinishResult, type GhostData, type HudState, type Mode } from './game/engine.ts';
import { Hud } from './ui/Hud.tsx';
import { Logo, Minimap } from './ui/Brand.tsx';

const NAME_RE = /^[A-Za-z0-9 ._-]{2,16}$/;

/** Controller legend: each control lights up while the controller is sending it. */
function PadLegend({ pad }: { pad: NonNullable<HudState['pad']> }) {
  const on = (bit: number) => (pad.bits & bit ? 'on' : undefined);
  const steer = on(INPUT_LEFT | INPUT_RIGHT);
  return (
    <div className="keys pad-legend" aria-live="off">
      <span className="pad-name" title={pad.name}>
        {pad.name}
      </span>
      {pad.standard ? (
        <>
          <span>
            <kbd className={steer}>STICK</kbd>
            <kbd className={steer}>D-PAD</kbd> steer
          </span>
          <span>
            <kbd className={on(INPUT_UP)}>RT</kbd>
            <kbd className={on(INPUT_UP)}>A</kbd> throttle
          </span>
          <span>
            <kbd className={on(INPUT_DOWN)}>LT</kbd>
            <kbd className={on(INPUT_DOWN)}>B</kbd> brake
          </span>
          <span>
            <kbd className={on(INPUT_DRIFT)}>RB</kbd>
            <kbd className={on(INPUT_DRIFT)}>X</kbd> drift
          </span>
          <span>
            <kbd>START</kbd> pause
          </span>
        </>
      ) : (
        <>
          <span>
            <kbd className={steer}>◀ ▶</kbd> steer
          </span>
          <span>
            <kbd className={on(INPUT_UP)}>▲</kbd>
            <kbd className={on(INPUT_UP)}>FIRE 1</kbd> throttle
          </span>
          <span>
            <kbd className={on(INPUT_DOWN)}>▼</kbd> brake
          </span>
          <span>
            <kbd className={on(INPUT_DRIFT)}>FIRE 2</kbd> drift
          </span>
          <span>
            <kbd>BUTTON 4</kbd> pause
          </span>
        </>
      )}
    </div>
  );
}

interface Toast {
  id: number;
  run: LiveRun;
}

type Verify = { state: 'idle' } | { state: 'sending' } | { state: 'done'; result: SubmitResult } | { state: 'error'; message: string };

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const ghostCache = useRef(new Map<string, GhostData>());
  const [mode, setMode] = useState<Mode>('loading');
  const [hud, setHud] = useState<HudState | null>(null);
  const [circuits, setCircuits] = useState<CircuitInfo[]>([]);
  const [circuitId, setCircuitId] = useState<string>(() => {
    const wanted = new URLSearchParams(location.search).get('circuit') ?? local.circuit() ?? DEFAULT_CIRCUIT;
    return circuitById(wanted) ? wanted : DEFAULT_CIRCUIT;
  });
  const circuit = useMemo(() => circuits.find((c) => c.id === circuitId) ?? null, [circuits, circuitId]);
  const [track, setTrack] = useState<Track | null>(null);
  const [board, setBoard] = useState<Entry[]>([]);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [liveOk, setLiveOk] = useState(false);
  const [served, setServed] = useState<{ region: string; rtt: number; age: number; store: string } | null>(null);
  const [name, setName] = useState(local.name());
  const [selected, setSelected] = useState<string[] | null>(null);
  // Which selected ghost the title-screen camera follows. Null means the fastest one.
  const [follow, setFollow] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [finish, setFinish] = useState<FinishResult | null>(null);
  const [verify, setVerify] = useState<Verify>({ state: 'idle' });
  const [muted, setMuted] = useState(local.muted());
  const [error, setError] = useState<string | null>(null);
  const playerId = useMemo(() => local.playerId(), []);
  const toastId = useRef(0);
  const isTouch = useMemo(() => typeof window !== 'undefined' && 'ontouchstart' in window, []);
  // ?demo lets the autopilot drive (for recordings). Demo runs are only submitted to a local server.
  const demo = useMemo(() => new URLSearchParams(location.search).has('demo'), []);
  const demoSubmits = demo && (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

  // Boot: engine, circuit list, region probe.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const eng = new Engine(
      el,
      {
        onHud: setHud,
        onModeChange: setMode,
        onFinish: (r) => setFinish(r),
      },
      local.muted(),
    );
    engine.current = eng;
    eng.autopilot = new URLSearchParams(location.search).has('demo');
    let cancelled = false;
    (async () => {
      try {
        await document.fonts.load('600 32px "IBM Plex Mono"');
        const list = await api.circuits();
        if (cancelled) return;
        setCircuits(list.circuits);
      } catch (e) {
        setError(`Could not reach the circuit server. ${(e as Error).message}`);
      }
      try {
        const w = await api.whoami();
        if (!cancelled) setServed({ region: w.region, rtt: w.rttMs, age: w.environmentAgeSeconds, store: w.store });
      } catch {
        /* the badge just stays empty */
      }
    })();
    return () => {
      cancelled = true;
      eng.dispose();
      engine.current = null;
    };
  }, []);

  // Build the chosen circuit and load its board. Runs again when the player picks another one.
  useEffect(() => {
    const eng = engine.current;
    const def = circuitById(circuitId);
    if (!eng || !def || circuits.length === 0) return;
    let cancelled = false;
    setBoard([]);
    setSelected(null);
    setFollow(null);
    setTrack(eng.setCircuit(def.build(), def.name));
    local.setCircuit(def.id);
    const url = new URL(location.href);
    url.searchParams.set('circuit', def.id);
    history.replaceState(null, '', url);
    api
      .leaderboard(def.id)
      .then((lb) => !cancelled && setBoard(lb.entries))
      .catch((e: Error) => !cancelled && setError(`Could not load the board. ${e.message}`));
    return () => {
      cancelled = true;
    };
  }, [circuitId, circuits.length]);

  // Live leaderboard over SSE.
  useEffect(() => {
    if (!circuit) return;
    return live(circuit.id, {
      board: (entries) => {
        setBoard((prev) => {
          const before = new Map(prev.map((e) => [e.playerId, e.ticks]));
          const changed = new Set(entries.filter((e) => before.get(e.playerId) !== e.ticks).map((e) => e.playerId));
          if (prev.length > 0 && changed.size > 0) {
            setFlash(changed);
            setTimeout(() => setFlash(new Set()), 1900);
          }
          return entries;
        });
      },
      run: (run) => {
        if (run.playerId === 'pacer') return;
        setToasts((t) => {
          if (t.some((x) => x.run.playerId === run.playerId && x.run.ticks === run.ticks)) return t;
          const id = ++toastId.current;
          setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), 5200);
          return [...t.slice(-3), { id, run }];
        });
      },
      hello: () => undefined,
      status: setLiveOk,
    });
  }, [circuit]);

  const myBest = circuit ? local.best(circuit.id) : null;

  // Default ghost selection: the leader, plus your own best.
  const selection = useMemo(() => {
    if (selected) return selected;
    const ids: string[] = [];
    if (board[0]) ids.push(board[0].playerId);
    const mine = board.find((e) => e.playerId === playerId);
    if ((mine || myBest) && !ids.includes(playerId)) ids.push(playerId);
    if (!ids.includes('pacer') && ids.length < 2) ids.push('pacer');
    return ids;
  }, [selected, board, playerId, myBest]);

  const loadGhost = useCallback(
    async (id: string, rank: number): Promise<GhostData | null> => {
      if (!circuit) return null;
      const entry = board.find((e) => e.playerId === id);
      const key = `${circuit.id}|${id}|${entry?.ticks ?? 'x'}|${entry?.name ?? ''}`;
      const hit = ghostCache.current.get(key);
      if (hit) return { ...hit, rank };
      try {
        if (id === playerId) {
          const b = local.best(circuit.id);
          if (b && (!entry || b.ticks <= entry.ticks)) {
            const inputs = decodeInputs(b.inputs);
            // Use the board's name so the ghost, the follow label and the board agree.
            if (inputs) return { playerId: id, name: entry?.name ?? (name || 'YOU'), ticks: b.ticks, rank, inputs, self: true };
          }
        }
        const g = await api.ghost(circuit.id, id);
        const inputs = decodeInputs(g.inputs);
        if (!inputs) return null;
        const data: GhostData = { playerId: id, name: g.name, ticks: g.ticks, rank, inputs, self: id === playerId };
        ghostCache.current.set(key, data);
        return data;
      } catch {
        return null;
      }
    },
    [circuit, board, playerId, name],
  );

  const ghostsFor = useCallback(
    async (ids: string[]) => {
      const list = await Promise.all(
        ids.map((id) => {
          const idx = board.findIndex((e) => e.playerId === id);
          return loadGhost(id, idx >= 0 ? idx + 1 : 0);
        }),
      );
      return list.filter((g): g is GhostData => g !== null).sort((a, b) => a.ticks - b.ticks);
    },
    [board, loadGhost],
  );

  // Attract mode: replay the ghosts you picked behind the menu. Changing the
  // picks restarts the replay from the line; changing who you follow does not.
  const attractKey = selection
    .map((id) => {
      const e = board.find((x) => x.playerId === id);
      return `${id}:${e?.ticks ?? 'x'}:${e?.name ?? ''}`;
    })
    .join(',');
  useEffect(() => {
    const eng = engine.current;
    if (!eng || !track || board.length === 0) return;
    if (mode !== 'attract' && mode !== 'loading') return;
    let stale = false;
    void ghostsFor(selection).then((g) => {
      if (stale) return;
      eng.setGhosts(g);
      eng.startAttract();
    });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track, attractKey, mode === 'attract' || mode === 'loading']);

  const nameOk = NAME_RE.test(name.trim());
  const boardName = board.find((e) => e.playerId === playerId)?.name;

  const race = useCallback(async () => {
    const eng = engine.current;
    if (!eng || !circuit || !nameOk) return;
    local.setName(name.trim());
    eng.sound.unlock();
    setFinish(null);
    setVerify({ state: 'idle' });
    const ghosts = await ghostsFor(selection);
    eng.setGhosts(ghosts);
    eng.startRace();
  }, [circuit, nameOk, name, ghostsFor, selection]);

  const toMenu = useCallback(() => {
    setFinish(null);
    setVerify({ state: 'idle' });
    engine.current?.startAttract();
  }, []);

  // Submit a finished run for verification.
  useEffect(() => {
    if (!finish || !circuit) return;
    if (demo && !demoSubmits) {
      setVerify({ state: 'error', message: 'demo runs are not submitted' });
      return;
    }
    let cancelled = false;
    setVerify({ state: 'sending' });
    const prevBest = local.best(circuit.id);
    if (!demo && (!prevBest || finish.ticks < prevBest.ticks)) local.setBest(circuit.id, finish.ticks, finish.encoded);
    api
      .submit({ circuit: circuit.id, playerId, name: name.trim(), inputs: finish.encoded, claimedTicks: finish.ticks })
      .then((result) => {
        if (cancelled) return;
        setVerify({ state: 'done', result });
        if (result.verified && result.personalBest) setSelected(null);
      })
      .catch((e: Error) => !cancelled && setVerify({ state: 'error', message: e.message }));
    return () => {
      cancelled = true;
    };
  }, [finish, circuit, playerId, name, demo, demoSubmits]);

  // Keyboard shortcuts for menus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'KeyM' && !(e.target instanceof HTMLInputElement)) {
        const m = !muted;
        setMuted(m);
        local.setMuted(m);
        engine.current?.sound.setMuted(m);
      }
      if (e.code === 'Enter' && mode === 'attract') void race();
      // [ and ] (or 1-3 outside the name field) switch circuits on the title screen.
      if (mode === 'attract' && !(e.target instanceof HTMLInputElement)) {
        const i = CIRCUITS.findIndex((c) => c.id === circuitId);
        if (e.code === 'BracketRight') setCircuitId(CIRCUITS[(i + 1) % CIRCUITS.length].id);
        if (e.code === 'BracketLeft') setCircuitId(CIRCUITS[(i - 1 + CIRCUITS.length) % CIRCUITS.length].id);
        const digit = /^Digit([1-9])$/.exec(e.code);
        if (digit && CIRCUITS[Number(digit[1]) - 1]) setCircuitId(CIRCUITS[Number(digit[1]) - 1].id);
      }
      if (e.code === 'Escape' && mode === 'finished') toMenu();
      if (e.code === 'KeyR' && mode === 'finished') {
        setFinish(null);
        setVerify({ state: 'idle' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [muted, mode, race, toMenu, circuitId]);

  // Race again picks up your fresh ghost.
  const raceAgain = useCallback(async () => {
    setSelected(null);
    await race();
  }, [race]);

  const toggle = (id: string) => {
    const cur = selection;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    setSelected(next);
    if (follow === id && !next.includes(id)) setFollow(null);
  };

  const touchBits = useRef(INPUT_UP);
  const press = (bit: number, down: boolean) => {
    touchBits.current = down ? touchBits.current | bit : touchBits.current & ~bit;
    let bits = touchBits.current;
    if (bits & INPUT_DOWN) bits &= ~INPUT_UP;
    engine.current?.setTouch(bits);
  };

  const showTitle = mode === 'attract' || (mode === 'loading' && circuit !== null);
  const racing = mode === 'race' || mode === 'countdown' || mode === 'paused';

  // No text selection or callouts during a race, and no field left holding keyboard focus
  // (Safari's press-and-hold accent menu opens on a focused field).
  useEffect(() => {
    document.body.classList.toggle('racing', racing);
    if (racing && document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }, [racing]);
  // Follow a ghost in the background. Picking one that isn't selected adds it.
  const followGhost = (id: string) => {
    if (!selection.includes(id)) setSelected([...selection, id]);
    setFollow(id);
  };
  useEffect(() => {
    engine.current?.setFollow(follow);
  }, [follow]);
  const followingId = hud?.followId ?? null;

  const ghostNames = selection.map((id) => (id === playerId ? 'your best' : id === 'pacer' ? 'PACER' : (board.find((e) => e.playerId === id)?.name ?? '?')));

  return (
    <>
      <canvas ref={canvas} className="stage" aria-label="LambdaLine race view" />

      <div className={`loading ${mode !== 'loading' || error ? 'done' : ''}`} aria-hidden={mode !== 'loading'}>
        <div className="inner">
          <div className="logo" style={{ justifyContent: 'center' }}>
            <Logo />
            <div className="wordmark">
              LAMBDA<span className="o">LINE</span>
            </div>
          </div>
          <div className="bar">
            <i />
          </div>
          <div className="label" style={{ marginTop: 14 }}>
            Building the circuit
          </div>
        </div>
      </div>

      {error && (
        <div className="pause">
          <div className="panel">
            <h3>NO SIGNAL</h3>
            <p style={{ color: 'var(--muted)', fontSize: 13, maxWidth: 360 }}>{error}</p>
            <div className="actions">
              <button className="btn primary" onClick={() => location.reload()}>
                Retry <kbd>F5</kbd>
              </button>
            </div>
          </div>
        </div>
      )}

      {showTitle && circuit && track && (
        <main className="title">
          <header className="brand">
            <div className="logo">
              <Logo />
              <h1 className="wordmark" style={{ margin: 0 }}>
                LAMBDA<span className="o">LINE</span>
              </h1>
            </div>
            <p className="tagline">
              Race the <em>ghosts</em> of the fastest drivers. Every lap you submit is replayed tick by tick on AWS Lambda before it touches the board.
            </p>
          </header>

          <section className="left">
            <div className="circuit panel">
              <div className="circuit-pick" role="tablist" aria-label="Circuit">
                {circuits.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={c.id === circuit.id}
                    className={`pick ${c.id === circuit.id ? 'on' : ''}`}
                    onClick={() => setCircuitId(c.id)}
                    title={c.name}
                  >
                    <span className="num">{String(c.number).padStart(2, '0')}</span>
                    {c.short}
                  </button>
                ))}
              </div>
              <div className="circuit-head">
                <span className="circuit-no">
                  CIRCUIT {String(circuit.number).padStart(2, '0')} / {String(circuits.length).padStart(2, '0')}
                </span>
                <span className="label">
                  <kbd>[</kbd> <kbd>]</kbd> switch
                </span>
              </div>
              <div className="circuit-name">{circuit.name}</div>
              <div className="circuit-blurb">{circuit.blurb}</div>
              <div className="circuit-body">
                <Minimap track={track} animated />
                <div className="stats">
                  <div className="stat">
                    <div className="label">Length</div>
                    <div className="v num">
                      {(circuit.length / 1000).toFixed(2)}
                      <small>km</small>
                    </div>
                  </div>
                  <div className="stat">
                    <div className="label">Laps</div>
                    <div className="v num">3</div>
                  </div>
                  <div className="stat">
                    <div className="label">Boost pads</div>
                    <div className="v num">{circuit.pads}</div>
                  </div>
                  <div className="stat">
                    <div className="label">Pacer</div>
                    <div className="v num">{formatTicks(circuit.pacerTicks)}</div>
                  </div>
                </div>
              </div>
            </div>

            <form
              className="entry panel"
              onSubmit={(e) => {
                e.preventDefault();
                void race();
              }}
            >
              <label className="field">
                <span className="label">Driver tag</span>
                <input value={name} onChange={(e) => setName(e.target.value.slice(0, 16))} placeholder="YOUR NAME" maxLength={16} autoComplete="nickname" spellCheck={false} />
                <span className={`hint ${name && !nameOk ? 'err' : ''}`}>
                  {name && !nameOk
                    ? '2-16 letters, digits, spaces, . _ -'
                    : boardName && nameOk && boardName !== name.trim()
                      ? `The board shows you as ${boardName}. Finish a race to change it to ${name.trim()}.`
                      : 'Shown on the board and above your ghost.'}
                </span>
              </label>
              <div className="ghostsel">
                Racing against <b>{ghostNames.length === 0 ? 'nobody' : ghostNames.length <= 3 ? ghostNames.join(', ') : `${ghostNames.slice(0, 2).join(', ')} and ${ghostNames.length - 2} more`}</b>. Pick ghosts on the board.
              </div>
              <button className="go" type="submit" disabled={!nameOk}>
                RACE <kbd>ENTER</kbd>
              </button>
            </form>
          </section>

          <aside className="right">
            <div className="board panel">
              <div className="board-head">
                <span className="label">Board · {circuit.short}</span>
                <span className={`live ${liveOk ? '' : 'off'}`}>
                  <i />
                  {liveOk ? 'LIVE' : 'OFFLINE'}
                </span>
              </div>
              <ol className="rows">
                {board.map((e, i) => (
                  <li key={e.playerId} className={`row ${e.playerId === playerId ? 'me' : ''} ${flash.has(e.playerId) ? 'flash' : ''}`}>
                    <span className="rank num">{String(i + 1).padStart(2, '0')}</span>
                    <span className="who">
                      {e.name}
                      <small>{e.playerId === 'pacer' ? 'autopilot' : e.playerId === playerId ? `you · ${e.region}` : e.region}</small>
                    </span>
                    <span className="t num">{formatTicks(e.ticks)}</span>
                    <button
                      type="button"
                      className={`eye ${followingId === e.playerId ? 'on' : ''}`}
                      aria-pressed={followingId === e.playerId}
                      aria-label={`Follow ${e.name} in the background`}
                      title="Follow in the background"
                      onClick={() => followGhost(e.playerId)}
                    >
                      <FollowIcon />
                    </button>
                    <button
                      type="button"
                      className={`chk ${selection.includes(e.playerId) ? 'on' : ''}`}
                      aria-pressed={selection.includes(e.playerId)}
                      aria-label={`Race against ${e.name}`}
                      onClick={() => toggle(e.playerId)}
                    >
                      {selection.includes(e.playerId) ? <PickIcon /> : null}
                    </button>
                  </li>
                ))}
              </ol>
              <div className="board-foot">
                Times come from the server's replay of each run's inputs. <PickIcon /> races a ghost, <FollowIcon /> follows it behind this menu. Pick as many as you like.
              </div>
            </div>
          </aside>

          {hud?.attractName && (
            <div className="replaying">
              <i>●</i> following {hud.attractName}
            </div>
          )}

          <footer className="bottom">
            {hud?.pad ? (
              <PadLegend pad={hud.pad} />
            ) : (
            <div className="keys">
              <span>
                <kbd>W</kbd>
                <kbd>↑</kbd> throttle
              </span>
              <span>
                <kbd>S</kbd>
                <kbd>↓</kbd> brake
              </span>
              <span>
                <kbd>A</kbd>
                <kbd>D</kbd> steer
              </span>
              <span>
                <kbd>SPACE</kbd> drift, release to boost
              </span>
              <span>
                <kbd>R</kbd> restart
              </span>
              <span>
                <kbd>M</kbd> {muted ? 'unmute' : 'mute'}
              </span>
            </div>
            )}
            {served && (
              <div className="served panel">
                <span className="label">Served by</span>
                <b>{served.region}</b>
                <span className="num">{served.rtt} ms</span>
                <span className="label">env {formatAge(served.age)}</span>
              </div>
            )}
          </footer>
        </main>
      )}

      {racing && hud && track && <Hud hud={hud} track={track} />}

      {mode === 'countdown' && hud && hud.countdown > 0 && (
        <div className="countdown" key={hud.countdown}>
          <span className="num">{hud.countdown}</span>
        </div>
      )}
      {mode === 'race' && hud && hud.tick < 50 && (
        <div className="countdown">
          <span className="go">GO</span>
        </div>
      )}

      {mode === 'paused' && (
        <div className="pause">
          <div className="panel">
            <h3>PAUSED</h3>
            <div className="actions">
              <button className="btn primary" onClick={() => engine.current?.resume()}>
                Resume <kbd>ESC</kbd>
              </button>
              <button className="btn" onClick={() => engine.current?.startRace()}>
                Restart <kbd>R</kbd>
              </button>
              <button className="btn" onClick={toMenu}>
                Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {mode === 'finished' && finish && <FinishCard finish={finish} verify={verify} myBest={myBest} onAgain={raceAgain} onMenu={toMenu} />}

      <div className="ticker" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast panel" key={t.id}>
            <b>{t.run.name}</b>
            <span className="num">{formatTicks(t.run.ticks)}</span>
            <span>P{t.run.rank}</span>
            <span className="rg">{t.run.region}</span>
          </div>
        ))}
      </div>

      {isTouch && racing && (
        // Holding a button must never select text or open Safari's callout menu.
        <div className="touch" onContextMenu={(e) => e.preventDefault()}>
          <div className="grp">
            <TouchButton bit={INPUT_LEFT} press={press} label="Steer left">
              ◀
            </TouchButton>
            <TouchButton bit={INPUT_RIGHT} press={press} label="Steer right">
              ▶
            </TouchButton>
          </div>
          <div className="grp">
            <TouchButton bit={INPUT_DOWN} press={press} label="Brake">
              BRAKE
            </TouchButton>
            <TouchButton bit={INPUT_DRIFT} press={press} label="Drift">
              DRIFT
            </TouchButton>
          </div>
        </div>
      )}
    </>
  );
}

/**
 * One on-screen control. Pointer capture keeps the press alive when the thumb
 * slides a little, and cancel/lost-capture release it so a steer never sticks.
 */
function TouchButton({ bit, press, label, children }: { bit: number; press: (bit: number, down: boolean) => void; label: string; children: ReactNode }) {
  const release = () => press(bit, false);
  return (
    <button
      type="button"
      aria-label={label}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        press(bit, true);
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      onContextMenu={(e) => e.preventDefault()}
    >
      {children}
    </button>
  );
}

/** Board icons as SVG so they sit dead center in their buttons (font glyphs don't). */
function FollowIcon() {
  return (
    <svg className="ico" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <circle cx="6" cy="6" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <circle cx="6" cy="6" r="1.7" fill="currentColor" />
    </svg>
  );
}

function PickIcon() {
  return (
    <svg className="ico" viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
      <path d="M6 1.2 10.8 6 6 10.8 1.2 6Z" fill="currentColor" />
    </svg>
  );
}

function formatAge(s: number): string {
  if (s < 60) return `${s}s old`;
  if (s < 3600) return `${Math.floor(s / 60)}m old`;
  return `${Math.floor(s / 3600)}h old`;
}

function FinishCard({
  finish,
  verify,
  myBest,
  onAgain,
  onMenu,
}: {
  finish: FinishResult;
  verify: Verify;
  myBest: { ticks: number } | null;
  onAgain: () => void;
  onMenu: () => void;
}) {
  let prev = 0;
  const splits = finish.lapTicks.map((t, i) => {
    const s = t - prev;
    prev = t;
    return (
      <span key={i}>
        L{i + 1} <b className="num">{formatTicks(s)}</b>
      </span>
    );
  });
  const result = verify.state === 'done' ? verify.result : null;
  const pb = result?.verified && result.personalBest;
  const kb = (finish.encoded.length * 0.75) / 1024;
  return (
    <div className="finish">
      <div className="finish-card panel" role="dialog" aria-label="Race result">
        <div className="label">{pb ? 'New personal best' : 'Finish'}</div>
        <h2 className={`num ${pb ? 'pb' : ''}`}>{formatTicks(finish.ticks)}</h2>
        <div className="splits">{splits}</div>
        <div className="verify">
          <div className="step done">
            <span className="mark">✓</span>
            Recorded {finish.inputs.length.toLocaleString()} ticks of input, packed to {kb.toFixed(2)} KB
          </div>
          <div className={`step ${verify.state === 'sending' ? 'wait' : verify.state === 'error' ? 'fail' : 'done'}`}>
            <span className="mark">{verify.state === 'sending' ? '◌' : verify.state === 'error' ? '✕' : '✓'}</span>
            {verify.state === 'sending' && 'Sending the input log to the Web Function'}
            {verify.state === 'error' && `Server unreachable, run kept locally (${verify.message})`}
            {result && (
              <span>
                {result.region === 'local' ? 'Replayed by the local dev server' : (
                  <>
                    Replayed on Lambda in <b>{result.region}</b>
                  </>
                )}{' '}
                in <b>{result.replayMs.toFixed(2)} ms</b>
              </span>
            )}
          </div>
          {result && (
            <div className={`step ${result.verified ? 'done' : 'fail'}`}>
              <span className="mark">{result.verified ? '✓' : '✕'}</span>
              {result.verified ? `Official time ${formatTicks(result.ticks)}${result.desync ? ' (differs from your client!)' : ', matches your client'}` : `Rejected: ${result.reason}`}
            </div>
          )}
        </div>
        <div className="rankline">
          <span className="label">{result?.verified ? (pb ? 'Board position' : 'Your best stands') : 'Board position'}</span>
          <span className="r num">{result?.verified ? `P${result.rank}` : verify.state === 'sending' ? '…' : '-'}</span>
        </div>
        {myBest && !pb && result?.verified && <div className="label" style={{ textAlign: 'right' }}>best {formatTicks(Math.min(myBest.ticks, finish.ticks))}</div>}
        <div className="actions">
          <button className="btn primary" onClick={onAgain} autoFocus>
            Race again <kbd>R</kbd>
          </button>
          <button className="btn" onClick={onMenu}>
            Board <kbd>ESC</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
