import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { decodeInputs } from "../../shared/codec.ts";
import {
  INPUT_DOWN,
  INPUT_DRIFT,
  INPUT_LEFT,
  INPUT_RIGHT,
  INPUT_UP,
  formatTicks,
} from "../../shared/sim.ts";
import {
  CIRCUITS,
  DEFAULT_CIRCUIT,
  LOCKED_CIRCUIT,
  circuitById,
} from "../../shared/circuits.ts";
import type { Track } from "../../shared/track.ts";
import {
  NAME_RE,
  entryId,
  nameKey,
  normalizeBuilderId,
} from "../../shared/entry.ts";
import {
  api,
  live,
  local,
  type BuilderIdStatus,
  type CircuitInfo,
  type Entry,
  type LiveRun,
  type Period,
  type SubmitResult,
} from "./api.ts";
import {
  Engine,
  type FinishResult,
  type GhostData,
  type HudState,
  type Mode,
} from "./game/engine.ts";
import { LIVERIES, cycleLivery, liveryById } from "./game/liveries.ts";
import { BODIES, bodyById, cycleBody } from "./game/bodies.ts";
import { Hud } from "./ui/Hud.tsx";
import { BodyBadge, CarBadge, Logo, Minimap } from "./ui/Brand.tsx";
import { deliverCard, shareCard } from "./ui/shareCard.ts";

/** Ghost id of the last driver at a booth. Not a board entry, so it can never clash with one. */
const LAST_ID = "last-driver";

/** Controller legend: each control lights up while the controller is sending it. */
function PadLegend({ pad }: { pad: NonNullable<HudState["pad"]> }) {
  const on = (bit: number) => (pad.bits & bit ? "on" : undefined);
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

type Verify =
  | { state: "idle" }
  | { state: "sending" }
  | { state: "done"; result: SubmitResult }
  | { state: "error"; message: string };

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<Engine | null>(null);
  const ghostCache = useRef(new Map<string, GhostData>());
  const [mode, setMode] = useState<Mode>("loading");
  const [hud, setHud] = useState<HudState | null>(null);
  const [circuits, setCircuits] = useState<CircuitInfo[]>([]);
  const [circuitId, setCircuitId] = useState<string>(() => {
    // A locked event build ignores ?circuit= and the circuit saved from an earlier visit.
    if (LOCKED_CIRCUIT && circuitById(LOCKED_CIRCUIT)) return LOCKED_CIRCUIT;
    const wanted =
      new URLSearchParams(location.search).get("circuit") ??
      local.circuit() ??
      DEFAULT_CIRCUIT;
    return circuitById(wanted) ? wanted : DEFAULT_CIRCUIT;
  });
  const circuit = useMemo(
    () => circuits.find((c) => c.id === circuitId) ?? null,
    [circuits, circuitId],
  );
  const [track, setTrack] = useState<Track | null>(null);
  const [board, setBoard] = useState<Entry[]>([]);
  const [flash, setFlash] = useState<Set<string>>(new Set());
  const [liveOk, setLiveOk] = useState(false);
  const [served, setServed] = useState<{
    region: string;
    rtt: number | null;
    age: number;
    store: string;
    version: string;
  } | null>(null);
  const [name, setName] = useState(local.name());
  // Set from /api/circuits: when true, the tag must be a builder.aws.com alias.
  const [builderIds, setBuilderIds] = useState(false);
  const [aliasStatus, setAliasStatus] = useState<
    BuilderIdStatus | "checking" | null
  >(null);
  const [selected, setSelected] = useState<string[] | null>(null);
  // Which selected ghost the title-screen camera follows. Null means the fastest one.
  const [follow, setFollow] = useState<string | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [finish, setFinish] = useState<FinishResult | null>(null);
  const [verify, setVerify] = useState<Verify>({ state: "idle" });
  const [muted, setMuted] = useState(local.muted());
  const [liveryId, setLiveryId] = useState(() => liveryById(local.car()).id);
  const [bodyId, setBodyId] = useState(() => bodyById(local.body()).id);
  const [error, setError] = useState<string | null>(null);
  const playerId = useMemo(() => local.playerId(), []);
  const toastId = useRef(0);
  const isTouch = useMemo(
    () => typeof window !== "undefined" && "ontouchstart" in window,
    [],
  );
  // ?demo lets the autopilot drive (for recordings). Demo runs are only submitted to a local server.
  const demo = useMemo(
    () => new URLSearchParams(location.search).has("demo"),
    [],
  );
  const demoSubmits =
    demo &&
    (location.hostname === "127.0.0.1" || location.hostname === "localhost");
  // ?booth: a kiosk at an event. The last driver becomes the next player's ghost.
  const booth = useMemo(
    () => new URLSearchParams(location.search).has("booth"),
    [],
  );
  const [boothLast, setBoothLast] = useState<{
    circuit: string;
    ghost: GhostData;
  } | null>(null);
  // Today's board or the all-time one. A booth starts on today's, so each event day is a fresh contest.
  const [period, setPeriod] = useState<Period>(() => (booth ? "today" : "all"));
  // Read by the submit effect without making it run again when you change car on the finish screen.
  const liveryRef = useRef(liveryId);
  liveryRef.current = liveryId;
  const bodyRef = useRef(bodyId);
  bodyRef.current = bodyId;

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
      liveryById(local.car()),
      bodyById(local.body()).id,
    );
    engine.current = eng;
    eng.autopilot = new URLSearchParams(location.search).has("demo");
    let cancelled = false;
    (async () => {
      try {
        await document.fonts.load('600 32px "IBM Plex Mono"');
        const list = await api.circuits();
        if (cancelled) return;
        setCircuits(list.circuits);
        if (list.builderIds) {
          setBuilderIds(true);
          // A tag saved before Builder IDs were required may not be one.
          setName((n) => normalizeBuilderId(n) ?? "");
        }
      } catch (e) {
        setError(`Could not reach the circuit server. ${(e as Error).message}`);
      }
      try {
        // The first request can land on a fresh environment and take a second.
        // That is a cold start, not the player's latency, so it is not shown:
        // the badge says "warming up" and then shows the median of three more pings.
        const w = await api.whoami();
        if (cancelled) return;
        setServed({
          region: w.region,
          rtt: null,
          age: w.environmentAgeSeconds,
          store: w.store,
          version: w.version,
        });
        const pings: number[] = [];
        for (let i = 0; i < 3; i++) {
          const p = await api.whoami();
          pings.push(p.rttMs);
        }
        pings.sort((a, b) => a - b);
        const last = await api.whoami();
        if (!cancelled)
          setServed({
            region: last.region,
            rtt: pings[1],
            age: last.environmentAgeSeconds,
            store: last.store,
            version: last.version,
          });
      } catch {
        /* the badge just stays empty, or keeps saying it is warming up */
      }
    })();
    return () => {
      cancelled = true;
      eng.dispose();
      engine.current = null;
    };
  }, []);

  // Repaint your car when you pick another livery. The engine starts with the saved one.
  const paintedWith = useRef(liveryId);
  useEffect(() => {
    if (paintedWith.current === liveryId) return;
    paintedWith.current = liveryId;
    engine.current?.setLivery(liveryById(liveryId));
    local.setCar(liveryId);
  }, [liveryId]);
  // The same for the body shape.
  const shapedAs = useRef(bodyId);
  useEffect(() => {
    if (shapedAs.current === bodyId) return;
    shapedAs.current = bodyId;
    engine.current?.setBody(bodyId);
    local.setBody(bodyId);
  }, [bodyId]);

  // Build the chosen circuit and load its board. Runs again when the player picks another one.
  useEffect(() => {
    const eng = engine.current;
    const def = circuitById(circuitId);
    if (!eng || !def || circuits.length === 0) return;
    setBoard([]);
    setSelected(null);
    setFollow(null);
    setTrack(eng.setCircuit(def.build(), def.name, def.id));
    local.setCircuit(def.id);
    const url = new URL(location.href);
    url.searchParams.set("circuit", def.id);
    history.replaceState(null, "", url);
  }, [circuitId, circuits.length]);

  // Load the board you are looking at: today's or all time. Switching boards resets your picks.
  useEffect(() => {
    if (!circuit) return;
    let cancelled = false;
    setBoard([]);
    setSelected(null);
    setFollow(null);
    api
      .leaderboard(circuit.id, period)
      .then((lb) => !cancelled && setBoard(lb.entries))
      .catch(
        (e: Error) =>
          !cancelled && setError(`Could not load the board. ${e.message}`),
      );
    return () => {
      cancelled = true;
    };
  }, [circuit, period]);

  // Live leaderboard over SSE.
  useEffect(() => {
    if (!circuit) return;
    return live(circuit.id, period, {
      board: (entries) => {
        setBoard((prev) => {
          const before = new Map(prev.map((e) => [e.id, e.ticks]));
          const changed = new Set(
            entries
              .filter((e) => before.get(e.id) !== e.ticks)
              .map((e) => e.id),
          );
          if (prev.length > 0 && changed.size > 0) {
            setFlash(changed);
            setTimeout(() => setFlash(new Set()), 1900);
          }
          return entries;
        });
      },
      run: (run) => {
        if (run.playerId === "pacer") return;
        setToasts((t) => {
          if (t.some((x) => x.run.id === run.id && x.run.ticks === run.ticks))
            return t;
          const id = ++toastId.current;
          setTimeout(
            () => setToasts((all) => all.filter((x) => x.id !== id)),
            5200,
          );
          return [...t.slice(-3), { id, run }];
        });
      },
      hello: () => undefined,
      status: setLiveOk,
    });
  }, [circuit, period]);

  // Ask the server whether the alias exists, once typing pauses.
  useEffect(() => {
    if (!builderIds) return;
    const alias = normalizeBuilderId(name);
    if (!alias) {
      setAliasStatus(name ? "invalid" : null);
      return;
    }
    setAliasStatus("checking");
    const ctl = new AbortController();
    const t = setTimeout(() => {
      api
        .builderId(alias, ctl.signal)
        .then(setAliasStatus)
        .catch(() => !ctl.signal.aborted && setAliasStatus("unknown"));
    }, 450);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [builderIds, name]);

  // Every driver tag is its own board entry. "Yours" means the entry for the tag
  // in the field right now; entries under your other tags are on the board too.
  // With Builder IDs on, a tag counts once builder.aws.com knows it, or when it
  // cannot be asked (the server accepts the run then too).
  const nameOk = builderIds
    ? aliasStatus === "valid" || aliasStatus === "unknown"
    : NAME_RE.test(name.trim());
  const myEntry = board.find(
    (e) => e.playerId === playerId && nameKey(e.name) === nameKey(name),
  );
  const myId = myEntry?.id ?? entryId(playerId, name);
  const myBest = circuit && nameOk ? local.best(circuit.id, name) : null;

  // Default ghost selection: the leader, plus your own best under this tag.
  // At a booth (?booth) the last driver goes first, so the next person in line races them.
  const selection = useMemo(() => {
    if (selected) return selected;
    const ids: string[] = [];
    if (booth && boothLast && circuit && boothLast.circuit === circuit.id)
      ids.push(LAST_ID);
    if (board[0]) ids.push(board[0].id);
    if (!booth && (myEntry || myBest) && !ids.includes(myId)) ids.push(myId);
    if (!ids.includes("pacer") && ids.length < 2) ids.push("pacer");
    return ids;
  }, [selected, board, myEntry, myId, myBest, booth, boothLast, circuit]);

  const loadGhost = useCallback(
    async (id: string, rank: number): Promise<GhostData | null> => {
      if (!circuit) return null;
      // Booth mode: the last driver, kept in memory even when the run was not a best.
      if (id === LAST_ID)
        return boothLast && boothLast.circuit === circuit.id
          ? { ...boothLast.ghost, rank }
          : null;
      const entry = board.find((e) => e.id === id);
      const key = `${circuit.id}|${period}|${id}|${entry?.ticks ?? "x"}|${entry?.name ?? ""}`;
      const hit = ghostCache.current.get(key);
      // Only the entry for the tag in the field is "your best"; your other tags
      // are ordinary ghosts with their own colors.
      if (hit) return { ...hit, rank, self: id === myId };
      try {
        if (id === myId) {
          const b = local.best(circuit.id, name);
          if (b && (!entry || b.ticks <= entry.ticks)) {
            const inputs = decodeInputs(b.inputs);
            if (inputs)
              return {
                id,
                name: entry?.name ?? name.trim(),
                ticks: b.ticks,
                rank,
                inputs,
                self: true,
                car: liveryRef.current,
                body: bodyRef.current,
              };
          }
        }
        const g = await api.ghost(circuit.id, id, period);
        const inputs = decodeInputs(g.inputs);
        if (!inputs) return null;
        const data: GhostData = {
          id,
          name: g.name,
          ticks: g.ticks,
          rank,
          inputs,
          self: id === myId,
          car: g.car,
          body: g.body,
        };
        ghostCache.current.set(key, data);
        return data;
      } catch {
        return null;
      }
    },
    [circuit, board, playerId, name, myId, boothLast, period],
  );

  const ghostsFor = useCallback(
    async (ids: string[]) => {
      const list = await Promise.all(
        ids.map((id) => {
          const idx = board.findIndex((e) => e.id === id);
          return loadGhost(id, idx >= 0 ? idx + 1 : 0);
        }),
      );
      return list
        .filter((g): g is GhostData => g !== null)
        .sort((a, b) => a.ticks - b.ticks);
    },
    [board, loadGhost],
  );

  // Attract mode: replay the ghosts you picked behind the menu. Changing the
  // picks restarts the replay from the line; changing who you follow does not.
  const attractKey = selection
    .map((id) => {
      const e = board.find((x) => x.id === id);
      return `${id}:${e?.ticks ?? "x"}:${e?.name ?? ""}`;
    })
    .join(",");
  useEffect(() => {
    const eng = engine.current;
    if (!eng || !track || board.length === 0) return;
    if (mode !== "attract" && mode !== "loading") return;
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
  }, [track, attractKey, mode === "attract" || mode === "loading"]);

  const race = useCallback(async () => {
    const eng = engine.current;
    if (!eng || !circuit || !nameOk) return;
    local.setName(name.trim());
    eng.sound.unlock();
    // On a phone, race full screen and sideways where the browser allows it (Android Chrome).
    // It must run inside the tap, before the first await. iPhone Safari has neither API.
    if (isTouch) void goFullscreenLandscape();
    setFinish(null);
    setVerify({ state: "idle" });
    const ghosts = await ghostsFor(selection);
    eng.setGhosts(ghosts);
    eng.startRace();
  }, [circuit, nameOk, name, ghostsFor, selection, isTouch]);

  const toMenu = useCallback(() => {
    setFinish(null);
    setVerify({ state: "idle" });
    engine.current?.startAttract();
  }, []);

  // Hand the game to the next person: forget this driver's Builder ID and go
  // back to the board with the field empty and focused.
  const nameInput = useRef<HTMLInputElement>(null);
  const focusName = useRef(false);
  const newDriver = useCallback(() => {
    local.setName("");
    setName("");
    focusName.current = true;
    toMenu();
  }, [toMenu]);
  useEffect(() => {
    if (mode !== "attract" || !focusName.current) return;
    focusName.current = false;
    nameInput.current?.focus();
  }, [mode]);

  // Submit a finished run for verification.
  useEffect(() => {
    if (!finish || !circuit) return;
    if (demo && !demoSubmits) {
      setVerify({ state: "error", message: "demo runs are not submitted" });
      return;
    }
    let cancelled = false;
    setVerify({ state: "sending" });
    const prevBest = local.best(circuit.id, name);
    if (!demo && (!prevBest || finish.ticks < prevBest.ticks))
      local.setBest(circuit.id, name.trim(), finish.ticks, finish.encoded);
    if (booth)
      setBoothLast({
        circuit: circuit.id,
        ghost: {
          id: LAST_ID,
          name: name.trim(),
          ticks: finish.ticks,
          rank: 0,
          inputs: finish.inputs,
          car: liveryRef.current,
          body: bodyRef.current,
        },
      });
    api
      .submit({
        circuit: circuit.id,
        playerId,
        name: name.trim(),
        inputs: finish.encoded,
        claimedTicks: finish.ticks,
        car: liveryRef.current,
        body: bodyRef.current,
      })
      .then((result) => {
        if (cancelled) return;
        setVerify({ state: "done", result });
        if (result.verified && result.personalBest) setSelected(null);
      })
      .catch(
        (e: Error) =>
          !cancelled && setVerify({ state: "error", message: e.message }),
      );
    return () => {
      cancelled = true;
    };
  }, [finish, circuit, playerId, name, demo, demoSubmits, booth]);

  // The finish photo. The frame is taken when you press the button, so the orbit camera has framed the car.
  const [shareState, setShareState] = useState<
    "idle" | "working" | "saved" | "shared" | "failed"
  >("idle");
  useEffect(() => setShareState("idle"), [finish]);
  const share = useCallback(async () => {
    const eng = engine.current;
    if (!eng || !finish || !circuit) return;
    setShareState("working");
    try {
      const result = verify.state === "done" ? verify.result : null;
      const blob = await shareCard({
        frame: eng.snapshot(),
        time: formatTicks(result?.verified ? result.ticks : finish.ticks),
        driver: name.trim(),
        car: `${liveryById(liveryId).name} ${bodyById(bodyId).name}`,
        circuit: circuit.name,
        proof: result?.verified
          ? result.region === "local"
            ? "Replayed by the local dev server"
            : `Replayed on AWS Lambda in ${result.region}`
          : null,
      });
      setShareState(
        await deliverCard(
          blob,
          `lambdaline-${circuit.id}-${formatTicks(finish.ticks).replace(/[:.]/g, "-")}.png`,
        ),
      );
    } catch {
      setShareState("failed");
    }
  }, [finish, circuit, verify, name, liveryId, bodyId]);

  // Keyboard shortcuts for menus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyM" && !(e.target instanceof HTMLInputElement)) {
        const m = !muted;
        setMuted(m);
        local.setMuted(m);
        engine.current?.sound.setMuted(m);
      }
      if (e.code === "Enter" && mode === "attract") void race();
      // [ and ] (or 1-4 outside the name field) switch circuits on the title screen.
      // C picks the next car and Shift+C the previous one; B and Shift+B do the same for the body.
      if (mode === "attract" && !(e.target instanceof HTMLInputElement)) {
        if (!LOCKED_CIRCUIT) {
          const i = CIRCUITS.findIndex((c) => c.id === circuitId);
          if (e.code === "BracketRight")
            setCircuitId(CIRCUITS[(i + 1) % CIRCUITS.length].id);
          if (e.code === "BracketLeft")
            setCircuitId(
              CIRCUITS[(i - 1 + CIRCUITS.length) % CIRCUITS.length].id,
            );
          const digit = /^Digit([1-9])$/.exec(e.code);
          if (digit && CIRCUITS[Number(digit[1]) - 1])
            setCircuitId(CIRCUITS[Number(digit[1]) - 1].id);
        }
        if (e.code === "KeyC")
          setLiveryId(cycleLivery(liveryId, e.shiftKey ? -1 : 1).id);
        if (e.code === "KeyB")
          setBodyId(cycleBody(bodyId, e.shiftKey ? -1 : 1).id);
      }
      if (e.code === "Escape" && mode === "finished") toMenu();
      if (e.code === "KeyP" && mode === "finished") void share();
      if (e.code === "KeyN" && mode === "finished") {
        // Without this the N lands in the Builder ID field newDriver() focuses.
        e.preventDefault();
        newDriver();
      }
      if (e.code === "KeyR" && mode === "finished") {
        setFinish(null);
        setVerify({ state: "idle" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    muted,
    mode,
    race,
    toMenu,
    newDriver,
    circuitId,
    liveryId,
    bodyId,
    share,
  ]);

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

  // Touch drives only while GAS is held; braking lifts it.
  const touchBits = useRef(0);
  const sendTouch = () => {
    let bits = touchBits.current;
    if (bits & INPUT_DOWN) bits &= ~INPUT_UP;
    engine.current?.setTouch(bits);
  };
  const press = (bit: number, down: boolean) => {
    touchBits.current = down
      ? touchBits.current | bit
      : touchBits.current & ~bit;
    sendTouch();
  };
  // A fresh countdown starts with nothing held; a resume (the tab blur cleared the
  // engine's copy) sends the buttons still held again.
  useEffect(() => {
    if (!isTouch || (mode !== "countdown" && mode !== "race")) return;
    if (mode === "countdown") touchBits.current = 0;
    sendTouch();
    // sendTouch only reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, isTouch]);

  const showTitle =
    mode === "attract" || (mode === "loading" && circuit !== null);
  const racing = mode === "race" || mode === "countdown" || mode === "paused";

  // Pause when the phone turns upright (the race is landscape only) or the tab is hidden,
  // so the clock never runs while the driver can't see the track.
  useEffect(() => {
    const portrait = matchMedia(PHONE_PORTRAIT);
    const stop = () => engine.current?.pause();
    const onTurn = () => {
      if (portrait.matches) stop();
    };
    const onHide = () => {
      if (document.hidden) stop();
    };
    portrait.addEventListener("change", onTurn);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      portrait.removeEventListener("change", onTurn);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, []);

  // No text selection or callouts during a race, and no field left holding keyboard focus
  // (Safari's press-and-hold accent menu opens on a focused field).
  useEffect(() => {
    document.body.classList.toggle("racing", racing);
    if (racing && document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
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

  const ghostNames = selection.map((id) =>
    id === myId
      ? "your best"
      : id === "pacer"
        ? "PACER"
        : id === LAST_ID
          ? `the last driver (${boothLast?.ghost.name ?? "?"})`
          : (board.find((e) => e.id === id)?.name ?? "?"),
  );

  return (
    <>
      <canvas
        ref={canvas}
        className="stage"
        aria-label="LambdaLine race view"
      />

      <div
        className={`loading ${mode !== "loading" || error ? "done" : ""}`}
        aria-hidden={mode !== "loading"}
      >
        <div className="inner">
          <div className="logo" style={{ justifyContent: "center" }}>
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
            <p style={{ color: "var(--muted)", fontSize: 13, maxWidth: 360 }}>
              {error}
            </p>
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
              Race the <em>ghosts</em> of the fastest drivers. Every lap you
              submit is replayed tick by tick on AWS Lambda before it touches
              the board.
            </p>
          </header>

          <section className="left">
            {/* The panels scroll on a short window; the RACE button below them never does. */}
            <div className="left-scroll">
              <div className="circuit panel">
                <div
                  className="circuit-pick"
                  role="tablist"
                  aria-label="Circuit"
                >
                  {circuits.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="tab"
                      aria-selected={c.id === circuit.id}
                      className={`pick ${c.id === circuit.id ? "on" : ""}`}
                      disabled={
                        LOCKED_CIRCUIT !== null && c.id !== LOCKED_CIRCUIT
                      }
                      onClick={() => setCircuitId(c.id)}
                      title={c.name}
                    >
                      <span className="num">
                        {String(c.number).padStart(2, "0")}
                      </span>
                      {c.short}
                    </button>
                  ))}
                </div>
                <div className="circuit-head">
                  <span className="circuit-no">
                    CIRCUIT {String(circuit.number).padStart(2, "0")} /{" "}
                    {String(circuits.length).padStart(2, "0")}
                  </span>
                  {!LOCKED_CIRCUIT && (
                    <span className="label">
                      <kbd>[</kbd> <kbd>]</kbd> switch
                    </span>
                  )}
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
                      <div className="v num">
                        {formatTicks(circuit.pacerTicks)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <form
                id="entry-form"
                className="entry panel"
                onSubmit={(e) => {
                  e.preventDefault();
                  void race();
                }}
              >
                <label className="field">
                  <span className="label">
                    {builderIds ? "Builder ID" : "Driver tag"}
                  </span>
                  <input
                    ref={nameInput}
                    value={name}
                    onChange={(e) => {
                      const v = e.target.value;
                      // Builder IDs are lower-case letters and digits, so type straight into that shape.
                      setName(
                        builderIds
                          ? v
                              .replace(/^@/, "")
                              .toLowerCase()
                              .replace(/[^a-z0-9]/g, "")
                          : v,
                      );
                    }}
                    placeholder={builderIds ? "YOUR BUILDER ID" : "YOUR NAME"}
                    autoComplete={builderIds ? "username" : "nickname"}
                    autoCapitalize="none"
                    style={builderIds ? { textTransform: "none" } : undefined}
                    spellCheck={false}
                  />
                  {builderIds ? (
                    <span
                      className={`hint ${aliasStatus === "invalid" ? "err" : ""}`}
                      aria-live="polite"
                    >
                      {aliasStatus === null &&
                        "Your alias on builder.aws.com, shown on the board."}
                      {aliasStatus === "checking" &&
                        "Checking builder.aws.com..."}
                      {aliasStatus === "valid" &&
                        `Found @${name} on builder.aws.com.`}
                      {aliasStatus === "invalid" &&
                        (name.length < 2
                          ? "At least 2 letters or digits."
                          : `No @${name} on builder.aws.com.`)}
                      {aliasStatus === "unknown" &&
                        "Could not reach builder.aws.com. You can still race."}
                    </span>
                  ) : (
                    <span className={`hint ${name && !nameOk ? "err" : ""}`}>
                      {name && !nameOk
                        ? "At least 2 letters, digits, spaces, . _ -"
                        : "Shown on the board and above your ghost."}
                    </span>
                  )}
                </label>
                <div className="car-pick">
                  <div className="car-head">
                    <span className="label">Car</span>
                    <span className="car-name">
                      {liveryById(liveryId).name}
                    </span>
                    <span className="label">
                      <kbd>C</kbd> switch
                    </span>
                  </div>
                  <div className="liveries" role="radiogroup" aria-label="Car">
                    {LIVERIES.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        role="radio"
                        aria-checked={l.id === liveryId}
                        aria-label={l.name}
                        title={l.name}
                        className={`livery ${l.id === liveryId ? "on" : ""}`}
                        onClick={() => setLiveryId(l.id)}
                      >
                        <CarBadge livery={l} />
                      </button>
                    ))}
                  </div>
                </div>
                {/* One line, so the form still fits a laptop-height window. B switches it. */}
                <div className="body-pick">
                  <span className="label">Body</span>
                  <span className="car-name">{bodyById(bodyId).name}</span>
                  <div
                    className="bodies"
                    role="radiogroup"
                    aria-label="Body (B to switch)"
                  >
                    {BODIES.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        role="radio"
                        aria-checked={b.id === bodyId}
                        aria-label={b.name}
                        title={b.name}
                        className={`livery ${b.id === bodyId ? "on" : ""}`}
                        onClick={() => setBodyId(b.id)}
                      >
                        <BodyBadge body={b.id} livery={liveryById(liveryId)} />
                      </button>
                    ))}
                  </div>
                </div>
                <div className="ghostsel">
                  Racing against{" "}
                  <b>
                    {ghostNames.length === 0
                      ? "nobody"
                      : ghostNames.length <= 3
                        ? ghostNames.join(", ")
                        : `${ghostNames.slice(0, 2).join(", ")} and ${ghostNames.length - 2} more`}
                  </b>
                  . Pick ghosts on the board.
                </div>
              </form>
            </div>
            <button
              className="go"
              type="submit"
              form="entry-form"
              disabled={!nameOk}
            >
              RACE <kbd>ENTER</kbd>
            </button>
          </section>

          <aside className="right">
            <div className="board panel">
              <div className="board-head">
                <span className="label">Board · {circuit.short}</span>
                <span className={`live ${liveOk ? "" : "off"}`}>
                  <i />
                  {liveOk ? "LIVE" : "OFFLINE"}
                </span>
              </div>
              <div className="periods" role="group" aria-label="Which board">
                {(["today", "all"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`period ${period === p ? "on" : ""}`}
                    aria-pressed={period === p}
                    onClick={() => setPeriod(p)}
                  >
                    {p === "today" ? "Today" : "All time"}
                  </button>
                ))}
              </div>
              <ol className="rows">
                {board.map((e, i) => (
                  <li
                    key={e.id}
                    className={`row ${e.playerId === playerId ? "me" : ""} ${flash.has(e.id) ? "flash" : ""}`}
                  >
                    <span className="rank num">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="who">
                      {e.name}
                      <small>
                        {e.playerId === "pacer"
                          ? "autopilot"
                          : e.playerId === playerId
                            ? `you · ${e.region}`
                            : e.region}
                      </small>
                    </span>
                    <span className="t num">{formatTicks(e.ticks)}</span>
                    <button
                      type="button"
                      className={`eye ${followingId === e.id ? "on" : ""}`}
                      aria-pressed={followingId === e.id}
                      aria-label={`Follow ${e.name} in the background`}
                      title="Follow in the background"
                      onClick={() => followGhost(e.id)}
                    >
                      <FollowIcon />
                    </button>
                    <button
                      type="button"
                      className={`chk ${selection.includes(e.id) ? "on" : ""}`}
                      aria-pressed={selection.includes(e.id)}
                      aria-label={`Race against ${e.name}`}
                      onClick={() => toggle(e.id)}
                    >
                      {selection.includes(e.id) ? <PickIcon /> : null}
                    </button>
                  </li>
                ))}
              </ol>
              {period === "today" &&
                board.length > 0 &&
                board.every((e) => e.playerId === "pacer") && (
                  <div className="board-empty">
                    No runs yet today. Beat the Pacer to lead it.
                  </div>
                )}
              <div className="board-foot">
                {period === "today" &&
                  "Today’s board starts fresh at midnight, Malmö time. "}
                Times come from the server's replay of each run's inputs.{" "}
                <PickIcon /> races a ghost, <FollowIcon /> follows it behind
                this menu. Pick as many as you like.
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
                  <kbd>M</kbd> {muted ? "unmute" : "mute"}
                </span>
              </div>
            )}
            {served && (
              <div className="served panel">
                <span className="label">Served with rePlay here </span>
                <b>{served.region}</b>
                <span className="num">
                  {served.rtt === null ? "warming up" : `${served.rtt} ms`}
                </span>
                <span className="label">env {formatAge(served.age)}</span>
                <span className="label" title="Build">
                  build{" "}
                  <span className="num">{served.version.slice(0, 7)}</span>
                </span>
              </div>
            )}
          </footer>
        </main>
      )}

      {racing && hud && track && <Hud hud={hud} track={track} />}

      {mode === "countdown" && hud && hud.countdown > 0 && (
        <div className="countdown" key={hud.countdown}>
          <span className="num">{hud.countdown}</span>
        </div>
      )}
      {mode === "race" && hud && hud.tick < 50 && (
        <div className="countdown">
          <span className="go">GO</span>
        </div>
      )}

      {mode === "paused" && (
        <div className="pause">
          <div className="panel">
            <h3>PAUSED</h3>
            <div className="actions">
              <button
                className="btn primary"
                onClick={() => engine.current?.resume()}
              >
                Resume <kbd>ESC</kbd>
              </button>
              <button
                className="btn"
                onClick={() => engine.current?.startRace()}
              >
                Restart <kbd>R</kbd>
              </button>
              <button className="btn" onClick={toMenu}>
                Menu
              </button>
            </div>
          </div>
        </div>
      )}

      {mode === "finished" && finish && (
        <FinishCard
          finish={finish}
          verify={verify}
          myBest={myBest}
          onAgain={raceAgain}
          onMenu={toMenu}
          onNewDriver={newDriver}
          onShare={share}
          shareState={shareState}
        />
      )}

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
        // Held sideways like a controller: left thumb steers, right thumb works GAS, BRAKE and DRIFT.
        <div className="touch" onContextMenu={(e) => e.preventDefault()}>
          <div className="grp steer">
            <TouchButton bit={INPUT_LEFT} press={press} label="Steer left">
              ◀
            </TouchButton>
            <TouchButton bit={INPUT_RIGHT} press={press} label="Steer right">
              ▶
            </TouchButton>
          </div>
          <div className="grp pedals">
            <TouchButton bit={INPUT_DOWN} press={press} label="Brake">
              BRAKE
            </TouchButton>
            <TouchButton
              bit={INPUT_DRIFT}
              press={press}
              label="Drift"
              className="drift"
            >
              DRIFT
            </TouchButton>
            <TouchButton
              bit={INPUT_UP}
              press={press}
              label="Gas"
              className="gas"
            >
              GAS
            </TouchButton>
          </div>
          {mode !== "paused" && (
            <button
              type="button"
              className="touch-pause"
              aria-label="Pause"
              onClick={() => engine.current?.pause()}
            >
              <svg
                viewBox="0 0 12 12"
                width="14"
                height="14"
                aria-hidden="true"
              >
                <rect
                  x="2.5"
                  y="2"
                  width="2.4"
                  height="8"
                  fill="currentColor"
                />
                <rect
                  x="7.1"
                  y="2"
                  width="2.4"
                  height="8"
                  fill="currentColor"
                />
              </svg>
            </button>
          )}
        </div>
      )}

      {isTouch && (
        <div className="rotate" role="alert">
          <svg viewBox="0 0 48 48" width="56" height="56" aria-hidden="true">
            <rect
              x="14"
              y="6"
              width="20"
              height="36"
              rx="3"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M40 30a14 14 0 0 1-10 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
            <path
              d="M27 40l3 2.5-1 3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
          </svg>
          <b>Turn your phone sideways</b>
          <span>
            LambdaLine plays in landscape, with the controls under your thumbs.
          </span>
        </div>
      )}
    </>
  );
}

/** A phone held upright. Must match the .rotate rule in styles.css. */
const PHONE_PORTRAIT =
  "(pointer: coarse) and (orientation: portrait) and (max-width: 600px)";

/** Full screen, then hold landscape. Either step can be refused; the race runs anyway. */
async function goFullscreenLandscape(): Promise<void> {
  try {
    // Both are typed as always present, but iPhone Safari has neither, so check at run time.
    if (
      !document.fullscreenElement &&
      typeof document.documentElement.requestFullscreen === "function"
    ) {
      await document.documentElement.requestFullscreen({
        navigationUI: "hide",
      });
    }
    if (typeof screen.orientation?.lock === "function")
      await screen.orientation.lock("landscape");
  } catch {
    // iPhone Safari and desktop browsers say no. The rotate prompt covers portrait.
  }
}

/**
 * One on-screen control. Pointer capture keeps the press alive when the thumb
 * slides a little, and cancel/lost-capture release it so a steer never sticks.
 */
interface TouchButtonProps {
  bit: number;
  press: (bit: number, down: boolean) => void;
  label: string;
  className?: string;
  children: ReactNode;
}

function TouchButton({
  bit,
  press,
  label,
  className,
  children,
}: TouchButtonProps) {
  const release = () => press(bit, false);
  return (
    <button
      type="button"
      className={className}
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
    <svg
      className="ico"
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden="true"
    >
      <circle
        cx="6"
        cy="6"
        r="4.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <circle cx="6" cy="6" r="1.7" fill="currentColor" />
    </svg>
  );
}

function PickIcon() {
  return (
    <svg
      className="ico"
      viewBox="0 0 12 12"
      width="12"
      height="12"
      aria-hidden="true"
    >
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
  onNewDriver,
  onShare,
  shareState,
}: {
  finish: FinishResult;
  verify: Verify;
  myBest: { ticks: number } | null;
  onAgain: () => void;
  onMenu: () => void;
  onNewDriver: () => void;
  onShare: () => void;
  shareState: "idle" | "working" | "saved" | "shared" | "failed";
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
  const result = verify.state === "done" ? verify.result : null;
  const pb = result?.verified && result.personalBest;
  const kb = (finish.encoded.length * 0.75) / 1024;
  return (
    <div className="finish">
      <div className="finish-card panel" role="dialog" aria-label="Race result">
        <div className="label">{pb ? "New personal best" : "Finish"}</div>
        <h2 className={`num ${pb ? "pb" : ""}`}>{formatTicks(finish.ticks)}</h2>
        <div className="splits">{splits}</div>
        <div className="verify">
          <div className="step done">
            <span className="mark">✓</span>
            Recorded {finish.inputs.length.toLocaleString()} ticks of input,
            packed to {kb.toFixed(2)} KB
          </div>
          <div
            className={`step ${verify.state === "sending" ? "wait" : verify.state === "error" ? "fail" : "done"}`}
          >
            <span className="mark">
              {verify.state === "sending"
                ? "◌"
                : verify.state === "error"
                  ? "✕"
                  : "✓"}
            </span>
            {verify.state === "sending" &&
              "Sending the input log to the Web Function"}
            {verify.state === "error" &&
              `Server unreachable, run kept locally (${verify.message})`}
            {result && (
              <span>
                {result.region === "local" ? (
                  "Replayed by the local dev server"
                ) : (
                  <>
                    Replayed on Lambda in <b>{result.region}</b>
                  </>
                )}{" "}
                in <b>{result.replayMs.toFixed(2)} ms</b>
              </span>
            )}
          </div>
          {result && (
            <div className={`step ${result.verified ? "done" : "fail"}`}>
              <span className="mark">{result.verified ? "✓" : "✕"}</span>
              {result.verified
                ? `Official time ${formatTicks(result.ticks)}${result.desync ? " (differs from your client!)" : ", matches your client"}`
                : `Rejected: ${result.reason}`}
            </div>
          )}
        </div>
        <div className="rankline">
          <span className="label">
            {result?.verified
              ? pb
                ? "All time"
                : "All time, your best stands"
              : "Board position"}
          </span>
          <span className="r num">
            {result?.verified
              ? `P${result.rank}`
              : verify.state === "sending"
                ? "…"
                : "-"}
          </span>
        </div>
        {result?.verified && result.today && (
          <div className="rankline today">
            <span className="label">
              {result.today.personalBest ? "Today" : "Today, your best stands"}
            </span>
            <span className="r num">P{result.today.rank}</span>
          </div>
        )}
        {myBest && !pb && result?.verified && (
          <div className="label" style={{ textAlign: "right" }}>
            best {formatTicks(Math.min(myBest.ticks, finish.ticks))}
          </div>
        )}
        <div className="actions">
          <button className="btn primary" onClick={onAgain} autoFocus>
            Race again <kbd>R</kbd>
          </button>
          <button className="btn" onClick={onMenu}>
            Board <kbd>ESC</kbd>
          </button>
          <button className="btn" onClick={onNewDriver}>
            New driver <kbd>N</kbd>
          </button>
        </div>
        <button
          className="btn share"
          onClick={onShare}
          disabled={shareState === "working"}
        >
          {shareState === "working"
            ? "Making the photo…"
            : shareState === "saved"
              ? "Photo saved"
              : shareState === "shared"
                ? "Photo shared"
                : shareState === "failed"
                  ? "Could not make the photo"
                  : "Save finish photo"}{" "}
          <kbd>P</kbd>
        </button>
      </div>
    </div>
  );
}
