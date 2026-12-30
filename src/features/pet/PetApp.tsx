import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, MotionConfig, useMotionValue, motionValue, useTransform } from "framer-motion";
import { dataClient, onLocalChange } from "../../api/tauriTransport";
import { isRemoteHttpMode, isTauriRuntime, onSyncEvent, onTransportChange } from "../../api/httpTransport";
import { Mascot } from "../../components/Mascot";
import type { Expression } from "../../components/duo/Face";
import { MOOD_FACES } from "../../components/duo/Girl";
import { type Cue, type Line, linesFor, pauseAfter, type Who } from "../../components/duo/lines";
import { SpokenLine } from "../../components/duo/SpokenLine";
import { useCouple, useMoment, useOutfit } from "../../components/duo/useOutfit";
import { baseOf, girlOf, isModel, isSolo, isTheatrePair, placed, placesOf } from "../../components/duo/cast";
import { useFigureSwitch } from "../../components/duo/FigureSwitch";
import { schoolSpacing } from "../../components/duo/model/hands";
import { movesFor } from "../../components/duo/rig/cues";
import type { MotionName } from "../../components/duo/rig/motions";
import { Director } from "../../components/duo/rig/stage";
import { castOf, layered } from "../../components/duo/rig/troupe";
import { useDayRollover } from "../../hooks/useDayRollover";
import { useMascotMood } from "../../hooks/useMascotMood";
import { useNudge } from "../../hooks/useNudge";
import { useAgentLive } from "../../stores/useAgentLive";
import { timerElapsedMs, useAppStore } from "../../stores/useAppStore";
import { localClock } from "../../utils/format";
import { playSfx, setSfxVolume } from "../../utils/sfx";
import { AskBar, focusAsk, useAsk } from "../agent/AskBar";
import { ConfirmationCards } from "../agent/ConfirmationCards";
import { maySpeak, type PetChoice, petQuestion } from "./petBrain";
import { PetAsk, PetBubble, PetNote, PetTools } from "./PetBubble";
import { PetFigure } from "./PetFigure";
import { petLayout } from "./petLayout";
import { dragWindow, getPetVisibleBounds, onPetBounds, onPetDropped, onWindowMove, setPetOpen, showMain, useDesktopPointer, type VisibleBounds, windowDropped } from "./petWindow";
import { PetPlayMenu } from "./PetPlayMenu";
import { gestureOf } from "../../components/duo/rig/gestures";
import { holdPool, hoverPool, idlePool, pickFresh, styles, type Activity } from "./petPlay";
import { usePetGestures, type PetGestures } from "./usePetGestures";

/**
 * How they fit into the window: screen pixels per pixel of the drawings, which are 1536 high,
 * from the window's edge to the middle of a girl, and how high the bubble is over their feet.
 */
interface Fit {
  scale: number;
  margin: number;
  headroom: number;
}
const PAIR: Fit = { scale: 0.135, margin: 58, headroom: 200 };
const LITTLE: Fit = { scale: 0.135, margin: 82, headroom: 184 };
/** On her own there is room for more of her, and for hair that reaches far out. */
const SOLO: Fit = { scale: 0.16, margin: 96, headroom: 242 };
/** A model is as tall as a grown-up. */
const MODEL: Fit = { scale: 0.135, margin: 104, headroom: 304 };
const MODELS: Fit = { scale: 0.135, margin: 84, headroom: 282 };
const fitOf = (couple: string): Fit => (isModel(couple) ? (isSolo(couple) ? MODEL : MODELS) : isSolo(couple) ? SOLO : isTheatrePair(couple) ? LITTLE : PAIR);
/** From one girl to the other. */
const APART = 104;
const MIN_PET_SCALE = 0.55;
const MAX_PET_SCALE = 1.5;
const clampPetScale = (v: number) => Math.round(Math.min(MAX_PET_SCALE, Math.max(MIN_PET_SCALE, v)) * 20) / 20;
const LINE_MS = 4600;
/** How long a question nobody asked for stays up. */
const PLAN_MS = 25_000;
const HOUR = 3_600_000;
const DOZE_AFTER = 5 * 60_000;
const QUIET_KEY = "dailytodo.petQuietUntil";
const ENERGY_KEY = "dailytodo.petEnergyAsked";
const AI_CHAT_KEY = "dailytodo.petAiChatAt";

const remembered = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const remember = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Asking once more after a restart is no harm.
  }
};
const between = (min: number, max: number) => min + Math.random() * (max - min);

/** The girls and whoever tells them what to do; they live as long as the window. */
function makeTroupe(couple: string, who: Who[]) {
  const two = who.length === 2;
  const { margin, scale } = fitOf(couple);
  const mid = window.innerWidth / 2;
  const right = window.innerWidth - margin;
  const pair = two && isModel(couple) ? schoolSpacing(couple) : undefined;
  const apart = pair ?? APART / scale;
  const half = two ? apart * scale / 2 : 0;
  const home: Record<Who, number> = { sheena: mid - half, mimi: mid + half };
  const cast = castOf(couple, who);
  const walk = { sheena: motionValue(0), mimi: motionValue(0) };
  const reach = (w: Who): [number, number] => [(margin - home[w]) / scale, (right - home[w]) / scale];
  const close = pair ?? (isModel(couple) ? 500 : isTheatrePair(couple) ? 710 : 610);
  return { cast, home, walk, director: new Director({ cast, room: { sheena: reach("sheena"), mimi: reach("mimi") }, apart, close }) };
}

/** What is in the bubble: a passing remark, a question of their own, or the whole panel. */
type Talk = { kind: "line"; line: Line } | { kind: "plan" } | { kind: "panel"; by?: Who } | { kind: "play"; by: Who };

/**
 * The two girls on the desktop, in a window of their own. They look after the pointer, keep
 * themselves busy, ask what is next when clicked, and speak up about the plan now and then.
 */
export function PetApp() {
  const initialized = useAppStore((s) => s.initialized);
  const settings = useAppStore((s) => s.settings);
  const bundle = useAppStore((s) => s.dayBundle);
  const timer = useAppStore((s) => s.timer);
  const canAsk = useAppStore((s) => Boolean(s.aiConfig.apiKey.trim()));
  const waiting = useAppStore((s) => s.confirmations.filter((c) => !c.stale).length);
  const answering = useAppStore((s) => s.agentRunning || s.inlineReply !== null);
  const noted = useAppStore((s) => s.toasts.length > 0);
  const celebrations = useAppStore((s) => s.celebrations);
  const mood = useMascotMood();
  const moment = useMoment();
  const outfit = useOutfit();
  const couple = useCouple();
  const figure = useFigureSwitch();
  const { nudge, dismiss } = useNudge();
  const ask = useAsk(true);

  const only = settings.desktopPet === "sheena" || settings.desktopPet === "mimi" ? settings.desktopPet : null;
  const who: Who[] = only ? [placed(couple, only)] : placesOf(couple);
  const mochi = settings.companionStyle === "mochi";
  const cast = who.join();
  const troupe = useMemo(() => makeTroupe(couple, cast.split(",") as Who[]), [couple, cast]);
  const { director } = troupe;
  const playStyle = (by: Who) => styles[mochi ? "mochi" : girlOf(couple, by).art];

  const [talk, setTalk] = useState<Talk | null>(null);
  const [speaker, setSpeaker] = useState<Who | null>(null);
  const [generating, setGenerating] = useState(false);
  const request = useRef({ busy: false, turn: 0 });
  const [faces, setFaces] = useState<Partial<Record<Who, Expression>>>({});
  const [chosenFaces, setChosenFaces] = useState<Partial<Record<Who, Expression>>>({});
  /** Set while they are off their feet: how far, and whether they are on the way down. */
  const [offset, setOffset] = useState({ x: 0, y: 0, falling: false });
  const bounds = useMotionValue<VisibleBounds>({
    left: 0,
    top: 0,
    right: window.innerWidth,
    bottom: window.innerHeight,
    lift: 0
  });
  const [dozing, setDozing] = useState(false);
  const [mochiMove, setMochiMove] = useState<MotionName | null>(null);
  const mochiTimer = useRef(0);
  const lastHover = useRef({ sheena: 0, mimi: 0 });
  const recentMoves = useRef<string[]>([]);
  const encore = useRef(false);
  const [, setMotions] = useState(0);
  const [hearts, setHearts] = useState<Array<{ id: number; who: Who; x: number }>>([]);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [energyAsked, setEnergyAsked] = useState(() => remembered(ENERGY_KEY));
  const [now, setNow] = useState(Date.now());

  const dragging = useRef(false);
  const nativeDrag = useRef(false);
  const scaleSaveTimer = useRef(0);
  const movedAt = useDesktopPointer(dragging);
  const timers = useRef<number[]>([]);
  const planTimer = useRef(0);
  const hovering = useRef(false);
  const heartId = useRef(0);
  const spoken = useRef({ plan: Date.now() - 45 * 60_000, chat: Date.now(), asked: [] as string[], quietUntil: Number(remembered(QUIET_KEY)) || 0 });
  const live = useRef({ talk, moment });
  live.current = { talk, moment };

  useAppLife();

  // --- talking ---------------------------------------------------------------------------

  const hush = useCallback(() => {
    request.current.turn++;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setFaces({});
    setSpeaker(null);
    setTalk((t) => (t?.kind === "line" ? null : t));
  }, []);

  const speak = useCallback(
    (cue: Cue, about: Who, react: Partial<Record<Who, Expression>> = {}, dialogue?: Line[]) => {
      const by = placed(live.current.moment.couple, about);
      const lines = dialogue ?? linesFor(cue, by, live.current.moment);
      if (lines.length === 0) return;
      hush();
      setFaces(react);
      if (!dragging.current && !lines[0].move) director.cue(movesFor(cue, by, director.stage.cast));
      const say = (line: Line) => {
        // An open question stays; then only their faces answer.
        setTalk((t) => (t && t.kind !== "line" ? t : { kind: "line", line }));
        setSpeaker(line.who);
        // What she does while she says it comes with a face of its own.
        if (line.move && !dragging.current) {
          setFaces({});
          director.cue({ [line.who]: line.move });
        }
        timers.current.push(window.setTimeout(() => setSpeaker(null), 1500));
      };
      let at = 0;
      for (const line of lines) {
        timers.current.push(window.setTimeout(() => say(line), at));
        at += pauseAfter(line);
      }
      timers.current.push(window.setTimeout(hush, at - pauseAfter(lines[lines.length - 1]) + LINE_MS));
    },
    [hush, director]
  );

  const love = useCallback((by: Who) => {
    const fresh = [0, 1].map((i) => ({ id: heartId.current++, who: by, x: -26 + i * 26 + Math.random() * 24 }));
    setHearts((h) => [...h, ...fresh].slice(-8));
    window.setTimeout(() => setHearts((h) => h.filter((x) => !fresh.includes(x))), 1300);
    void useAppStore.getState().patCompanion();
  }, []);

  const question = useMemo(() => {
    if (nudge && waiting === 0) {
      return { id: nudge.id, who: "sheena" as Who, ja: "ねえ、ちょっといい？", text: nudge.text, choices: [...nudge.actions, { kind: "another", label: "先不了" }] as PetChoice[] };
    }
    const clock = Number(localClock(settings.timezone, new Date(now)).slice(11, 13));
    return petQuestion({
      bundle,
      timer: timer && { taskId: timer.taskId, title: timer.title, minutes: Math.floor(timerElapsedMs(timer, now) / 60_000), running: timer.startedAt > 0 },
      hour: clock < settings.dayStartHour ? clock + 24 : clock,
      canAsk,
      skipped,
      energyAsked,
      waiting
    });
  }, [nudge, waiting, bundle, timer, now, settings.timezone, settings.dayStartHour, canAsk, skipped, energyAsked]);

  const openPanel = (by?: Who) => {
    hush();
    setNow(Date.now());
    setTalk({ kind: "panel", by });
  };
  const closePlay = useCallback(() => {
    request.current.turn++;
    setTalk((t) => t?.kind === "play" ? null : t);
  }, []);
  const improvise = useCallback(async (by: Who, automatic: boolean) => {
    const slot = request.current;
    if (slot.busy) return;
    const { settings: current } = useAppStore.getState();
    const react = { sheena: "smile", mimi: "beam" } as const;
    if (automatic) {
      const now = Date.now();
      if (!current.petAiLines || now - Number(remembered(AI_CHAT_KEY)) < HOUR / 2) return speak("talk", by, react);
      remember(AI_CHAT_KEY, String(now));
      // Fail closed if persistent storage isn't available.
      if (remembered(AI_CHAT_KEY) !== String(now)) return speak("talk", by, react);
    }
    const turn = ++slot.turn;
    const origin = live.current.talk;
    slot.busy = true;
    setGenerating(true);
    let dialogue: Line[] | undefined;
    try {
      const lines = await dataClient.aiPetLines({ couple: baseOf(couple), who: by, automatic });
      const other = by === "sheena" ? "mimi" : "sheena";
      const duet = !mochi && cast.includes(other);
      if (lines.length === (duet ? 2 : 1)) {
        dialogue = lines.map(({ ja, zh }, i) => ({ who: i === 0 ? by : other, ja, zh }));
      }
    } catch {
      // Never put a provider's raw error in a desktop bubble.
    } finally {
      slot.busy = false;
      setGenerating(false);
    }
    const s = useAppStore.getState();
    if (turn !== slot.turn || live.current.talk !== origin || dragging.current || document.hidden ||
        s.settings.desktopPet !== current.desktopPet || s.settings.companionStyle !== current.companionStyle) return;
    if (automatic && (!s.settings.petAiLines || s.settings.petChatter === "quiet" || s.timer?.startedAt ||
        s.agentRunning || s.inlineReply || Date.now() < spoken.current.quietUntil || Date.now() - movedAt.current > 120_000)) return;
    if (!automatic) {
      closePlay();
      if (!dialogue) s.pushToast({ tone: "error", message: "没生成新台词，先用预设台词。请检查 AI 快速模型设置。" });
    }
    speak("talk", by, react, dialogue);
  }, [couple, cast, mochi, closePlay, movedAt, speak]);
  const close = useCallback(() => {
    setTalk(null);
    useAppStore.getState().clearInlineReply();
  }, []);

  const choose = async (choice: PetChoice) => {
    const store = useAppStore.getState();
    playSfx("tap");
    if (nudge && question.id === nudge.id) dismiss(nudge.id);
    const askInPanel = (text: string) => {
      setTalk({ kind: "panel" });
      ask(text);
    };
    switch (choice.kind) {
      case "start":
        setTalk(null);
        await store.startTimer(choice.task);
        return speak("focus", "sheena", { sheena: "soft", mimi: "joy" });
      case "pause":
        setTalk(null);
        return store.pauseTimer();
      case "resume":
        setTalk(null);
        store.resumeTimer();
        return speak("focus", "mimi", { mimi: "joy" });
      case "stop":
        setTalk(null);
        return void store.stopTimer(true);
      case "close":
        setTalk(null);
        return speak("focus", "mimi", { mimi: "joy" });
      case "done": {
        const task = store.dayBundle?.tasks.find((t) => t.id === choice.task.id);
        if (task) await store.completeTask(task, true);
        return setNow(Date.now());
      }
      case "another":
        return setSkipped((ids) => (question.id.startsWith("next:") ? [...ids, question.id.slice(5)] : ids));
      case "energy":
        setEnergyAsked(store.todayDate);
        remember(ENERGY_KEY, store.todayDate);
        return choice.low ? askInPanel("今天有点累，帮我减减负") : undefined;
      case "lighten":
        return canAsk ? askInPanel("今天临时只有 3 个小时，帮我重新排一下") : void showMain("today");
      case "ask":
        return askInPanel(choice.text);
      case "fill":
        setTalk({ kind: "panel" });
        useAgentLive.getState().setDraft(choice.text);
        return focusAsk();
      case "wrap":
        setTalk(null);
        return void showMain("today");
      case "open":
        setTalk(null);
        return void showMain(choice.tab);
    }
  };

  // --- being touched -----------------------------------------------------------------------

  const perform = useCallback((by: Who, move: MotionName, then?: MotionName) => {
    if (mochi) {
      window.clearTimeout(mochiTimer.current);
      setMochiMove(move);
      mochiTimer.current = window.setTimeout(() => setMochiMove(null), move === "doze" ? 3200 : 1600);
      return;
    }
    const actor = director.stage.cast[by];
    if (!actor) return;
    const other = by === "sheena" ? "mimi" : "sheena";
    director.cue({ [other]: styles[actor.art].partner?.[move] });
    actor.play(move, then ? () => actor.play(then) : undefined);
  }, [director, mochi]);

  useEffect(() => {
    closePlay();
    hush();
    setChosenFaces({});
    recentMoves.current = [];
    encore.current = false;
    setMochiMove(null);
    return () => {
      request.current.turn++;
      window.clearTimeout(mochiTimer.current);
      timers.current.forEach((id) => window.clearTimeout(id));
    };
  }, [troupe, mochi, closePlay, hush]);

  const openPlay = (by: Who) => {
    if (dragging.current) return;
    hush();
    setDozing(false);
    director.cue({});
    setTalk((t) => t?.kind === "play" && t.by === by ? null : { kind: "play", by });
  };

  const chooseMove = (by: Who, move: Activity) => {
    closePlay();
    playSfx("tap");
    perform(by, move);
  };

  const showExpression = (by: Who, face?: Expression) => {
    setChosenFaces((current) => ({ ...current, [by]: face }));
    if (who.length === 1) closePlay();
  };

  // Keep both choices live while the menu is open. Dialogue has its own
  // timers and should never clear the other girl's expression mid-selection.
  const choosingFaces = talk?.kind === "play";
  useEffect(() => {
    if (choosingFaces || !(chosenFaces.sheena || chosenFaces.mimi)) return;
    const id = window.setTimeout(() => setChosenFaces({}), 4300);
    return () => window.clearTimeout(id);
  }, [choosingFaces, chosenFaces]);

  const rememberMove = (move: string) => {
    recentMoves.current = [...recentMoves.current.slice(-2), move];
  };

  const holdPet = (by: Who) => {
    if (dragging.current || (talk && talk.kind !== "line")) return;
    hush();
    setDozing(false);
    const style = playStyle(by);
    const holds = holdPool(style);
    const picked =
      holds.length > 1
        ? pickFresh(holds, recentMoves.current, (item) => item[0])
        : encore.current && style.encore
          ? style.encore
          : holds[0];
    if (holds.length === 1) encore.current = Boolean(style.encore && !encore.current);
    const [move, ja, zh, then] = picked;
    rememberMove(move);
    perform(by, move, then);
    setTalk({ kind: "line", line: { who: by, ja, zh } });
    setSpeaker(by);
    timers.current.push(window.setTimeout(() => setSpeaker(null), 1400), window.setTimeout(hush, LINE_MS));
    playSfx("pat");
  };

  const hoverPet = (by: Who) => {
    const at = Date.now();
    if (at - lastHover.current[by] < 12_000 || talk || dragging.current || dozing || answering) return;
    if (!mochi && (!director.free || troupe.cast[by]?.name === "highfive")) return;
    if (timer?.startedAt || settings.petChatter === "quiet" || at < spoken.current.quietUntil) return;
    lastHover.current[by] = at;
    const move = pickFresh(hoverPool(playStyle(by)), recentMoves.current, (item) => item);
    rememberMove(move);
    perform(by, move);
  };

  const touch = (by: Who) => {
    if (talk?.kind === "play") return closePlay();
    love(by);
    if (talk?.kind === "panel") {
      close();
      return;
    }
    playSfx("pat");
    // Her hand was up, and here is yours.
    if (!mochi && troupe.cast[by]?.name === "highfive") {
      if (isSolo(couple)) speak("slap", by);
      else perform(by, "slap");
      return;
    }
    openPanel(by);
    if (!mochi) director.cue(movesFor("welcome", by, troupe.cast));
  };

  const rub = (by: Who) => {
    if (talk?.kind === "play" || dragging.current) return;
    love(by);
    playSfx("pat");
    if (talk?.kind === "panel") {
      setFaces({ [by]: "soft" });
      timers.current.push(window.setTimeout(() => setFaces({}), 1800));
    } else speak("pat", by, { [by]: "soft" });
  };

  const finishDrop = useCallback(
    (moved: { x: number; y: number }) => {
      if (!dragging.current) return;
      dragging.current = false;
      nativeDrag.current = false;
      // If the window was pushed back onto the screen, they stay where they were let go and land from there.
      if (Math.abs(moved.x) > 0.5 || Math.abs(moved.y) > 0.5) {
        setOffset({ x: -moved.x, y: -moved.y, falling: false });
        window.requestAnimationFrame(() => setOffset({ x: 0, y: 0, falling: true }));
      }
      for (const actor of Object.values(troupe.cast)) actor.play("land");
    },
    [troupe]
  );

  const drop = useCallback(async () => {
    if (!dragging.current || nativeDrag.current) return;
    const moved = await windowDropped().catch(() => ({ x: 0, y: 0 }));
    finishDrop(moved);
  }, [finishDrop]);

  const grab = (by: Who) => {
    if (dragging.current) return;
    dragging.current = true;
    nativeDrag.current = isTauriRuntime();
    setOffset({ x: 0, y: 0, falling: false });
    setTalk(null);
    setDozing(false);
    speak("picked", by, { sheena: "surprise", mimi: by === "mimi" ? "surprise" : "joy" });
    director.cue({ sheena: "lifted", mimi: "lifted" });
    const { lift, maxLift } = layout.get();
    void dragWindow(lift, maxLift)
      .then((handled) => {
        if (!handled) nativeDrag.current = false;
      })
      .catch(() => {
        nativeDrag.current = false;
        void drop();
      });
  };

  const gestures = (by: Who): PetGestures => ({
    onTouch: () => touch(by),
    onGrab: () => grab(by),
    onHold: () => holdPet(by),
    onHover: () => hoverPet(by),
    onPlay: () => openPlay(by)
  });
  const mochiGestures = usePetGestures(gestures(who[0]));

  useEffect(() => onPetDropped(finishDrop), [finishDrop]);
  useEffect(() => {
    let initial = true;
    const stop = onPetBounds((next) => {
      initial = false;
      bounds.set(next);
    });
    void getPetVisibleBounds().then((at) => {
      if (initial) bounds.set(at);
    }).catch(() => undefined);
    return () => {
      initial = false;
      stop();
    };
  }, [bounds]);

  // Fallback for non-macOS drags where the system swallows pointerup.
  useEffect(() => {
    const onPointer = (e: globalThis.PointerEvent) => {
      if (e.buttons === 0 && !nativeDrag.current) void drop();
    };
    const events = ["pointermove", "pointerup", "pointerenter"] as const;
    events.forEach((name) => document.addEventListener(name, onPointer));
    return () => events.forEach((name) => document.removeEventListener(name, onPointer));
  }, [drop]);

  // Carried around, their hair and legs swing behind.
  useEffect(
    () =>
      onWindowMove((dx, dy) => {
        if (dragging.current) for (const actor of Object.values(troupe.cast)) actor.nudge(dx * 4, dy * 4);
      }),
    [troupe]
  );

  // --- a life of their own -------------------------------------------------------------------

  // Faces go with movements.
  useEffect(() => {
    const actors = Object.values(troupe.cast);
    for (const actor of actors) {
      actor.onMotion = () => setMotions((n) => n + 1);
      actor.onDizzy = () => {
        if (!live.current.talk && !dragging.current) speak("dizzy", actor.who);
      };
    }
    return () => actors.forEach((actor) => (actor.onMotion = actor.onDizzy = null));
  }, [troupe, speak]);

  // What they do when nothing else is going on: think along, study along, sit down in the evening.
  const base: MotionName = answering ? "think" : dozing ? "sleep" : mood === "focused" ? "read" : outfit === "pajama" ? "cuddle" : mood === "sleepy" ? "sit" : "stand";
  useEffect(() => {
    for (const actor of Object.values(troupe.cast)) actor.settle(base);
  }, [troupe, base]);

  useEffect(() => {
    if (!initialized) return;
    let timerId = 0;
    const actors = Object.values(troupe.cast);
    let next = 0;
    const act = () => {
      timerId = window.setTimeout(act, between(8000, 18_000));
      if (live.current.talk || dragging.current || dozing || document.hidden || (!mochi && !director.free)) return;
      const s = useAppStore.getState();
      const playful = !s.timer?.startedAt && !s.agentRunning && !s.inlineReply && s.settings.petChatter !== "quiet"
        && Date.now() >= spoken.current.quietUntil && mood !== "sleepy" && mood !== "focused";
      if (mochi) {
        if (playful) perform("sheena", next++ % 2 ? "hop" : "rock");
        return;
      }
      if (playful && Math.random() < 0.28) {
        const actor = actors[next++ % actors.length];
        const seq = pickFresh(idlePool(styles[actor.art]), recentMoves.current, (item) => item[0]);
        rememberMove(seq[0]);
        perform(actor.who, seq[0], seq[1]);
        return;
      }
      void director.improvise(mood === "focused" ? "focus" : mood === "sleepy" ? "sleepy" : "any");
    };
    timerId = window.setTimeout(act, 6000);
    return () => window.clearTimeout(timerId);
  }, [initialized, mood, dozing, director, troupe, perform, mochi]);

  // Nap while nobody is there, and be glad when somebody is back.
  useEffect(() => {
    let sleptAt = 0;
    const id = window.setInterval(() => {
      const away = Date.now() - movedAt.current;
      if (!sleptAt && away > DOZE_AFTER && !live.current.talk && !dragging.current) {
        sleptAt = Date.now() - away;
        setDozing(true);
      } else if (sleptAt && away < 2000) {
        const gone = Date.now() - sleptAt;
        sleptAt = 0;
        setDozing(false);
        if (gone > 20 * 60_000 && Date.now() > spoken.current.quietUntil) speak("welcome", Math.random() < 0.5 ? "mimi" : "sheena", { sheena: "soft", mimi: "joy" });
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [movedAt, speak]);

  // Somebody else has come, or the same one looks different now.
  const seen = useRef(couple);
  useEffect(() => {
    if (seen.current === couple) return;
    const same = baseOf(seen.current) === baseOf(couple);
    seen.current = couple;
    if (same) speak(isModel(couple) ? "round" : "flat", "mimi");
    else speak("welcome", "mimi", { sheena: "soft", mimi: "joy" });
  }, [couple, speak]);

  // Speaking up unasked: first what matters for the plan, otherwise a little chat.
  const latest = useRef({ nudge, question, answering });
  latest.current = { nudge, question, answering };
  const greeted = useRef(false);
  useEffect(() => {
    if (!initialized) return;
    // Only once: whoever comes later has a line of her own.
    if (!greeted.current) speak("talk", "mimi");
    greeted.current = true;
    const id = window.setInterval(() => {
      const at = Date.now();
      setNow(at);
      const s = useAppStore.getState();
      const { nudge: due, question: q } = latest.current;
      const state = {
        now: at,
        lastPlanAt: spoken.current.plan,
        lastChatAt: spoken.current.chat,
        snoozedUntil: spoken.current.quietUntil,
        awayMs: at - movedAt.current,
        timing: s.timer !== null && s.timer.startedAt > 0,
        open: live.current.talk !== null || latest.current.answering || dragging.current,
        chatter: s.settings.petChatter
      };
      const news = !spoken.current.asked.includes(q.id) && !q.id.startsWith("empty");
      if (news && maySpeak(due?.id.startsWith("long-focus") ? "urgent" : "plan", state)) {
        spoken.current.plan = at;
        spoken.current.asked = [...spoken.current.asked, q.id].slice(-60);
        setTalk({ kind: "plan" });
        const by = placed(live.current.moment.couple, q.who);
        director.cue({ [by === "mimi" ? "sheena" : "mimi"]: "nod", [by]: "memo" });
        playSfx("reply");
      } else if (maySpeak("chat", state)) {
        spoken.current.chat = at;
        if (s.settings.petAiLines && !document.hidden) {
          void improvise(cast === "sheena" ? "sheena" : "mimi", true);
        } else speak("talk", "mimi", { sheena: "soft", mimi: "beam" });
      }
    }, 20_000);
    return () => window.clearInterval(id);
  }, [initialized, movedAt, speak, director, improvise, cast]);

  useEffect(() => {
    if (talk?.kind !== "plan") return;
    const wait = () => {
      planTimer.current = window.setTimeout(() => (hovering.current ? wait() : setTalk((t) => (t?.kind === "plan" ? null : t))), PLAN_MS);
    };
    wait();
    return () => window.clearTimeout(planTimer.current);
  }, [talk?.kind]);

  // There is no room for confetti here: rewards turn into words and faces.
  useEffect(() => {
    if (celebrations.length === 0) return;
    const { dropCelebration, pushToast } = useAppStore.getState();
    for (const c of celebrations) {
      if (c.kind === "sticker") pushToast({ tone: "success", message: `掉落了一张贴纸：${c.sticker.emoji} ${c.sticker.name}` });
      if (c.kind === "bond") speak("levelUp", "mimi", { sheena: "joy", mimi: "joy" });
      if (c.kind === "allCore") speak("allDone", "mimi", { sheena: "joy", mimi: "joy" });
      if (c.kind === "coins") speak("done", "mimi", { sheena: "soft", mimi: "joy" });
      dropCelebration(c.id);
    }
  }, [celebrations, speak]);

  const quiet = () => {
    spoken.current.quietUntil = Date.now() + HOUR;
    remember(QUIET_KEY, String(spoken.current.quietUntil));
    close();
    speak("goodnight", "sheena", { sheena: "soft", mimi: "soft" });
  };
  const swap = () => {
    close();
    figure?.change(figure.other);
  };
  const setZoom = (delta: number, immediate = false) => {
    const { settings: s, setSettings } = useAppStore.getState();
    const cur = s.petScale ?? 1;
    const nextScale = clampPetScale(cur + delta);
    if (nextScale === cur) return;
    const next = { ...s, petScale: nextScale };
    setSettings(next);
    window.clearTimeout(scaleSaveTimer.current);
    if (immediate) {
      void dataClient.saveSettings(next).catch(() => undefined);
    } else {
      scaleSaveTimer.current = window.setTimeout(() => {
        void dataClient.saveSettings(useAppStore.getState().settings).catch(() => undefined);
      }, 300);
    }
  };

  const hide = async () => {
    const { settings: s, setSettings, pushToast } = useAppStore.getState();
    const next = { ...s, desktopPet: "off" as const };
    window.clearTimeout(scaleSaveTimer.current);
    try {
      setSettings(await dataClient.saveSettings(next));
      await setPetOpen(false);
    } catch (err) {
      pushToast({ tone: "error", message: `隐藏桌宠失败：${String(err)}` });
    }
  };

  const face = (g: Who): Expression => chosenFaces[g] ?? faces[g] ?? troupe.cast[g]?.face ?? MOOD_FACES[mood][g];

  // The bubble is over whoever speaks, clamped inside the on-screen portion of the window.
  const zoom = clampPetScale(settings.petScale ?? 1);
  const voice = talk?.kind === "line" ? talk.line.who : (talk?.kind === "play" || talk?.kind === "panel") ? talk.by ?? question.who : question.who;
  const near = who.includes(voice) ? voice : who[0];
  const baseFit = mochi ? PAIR : fitOf(couple);
  const scale = baseFit.scale * zoom;
  const headroom = (mochi ? 110 : baseFit.headroom) * zoom;
  const mid = window.innerWidth / 2;
  const homeX = (w: Who) => mid + (troupe.home[w] - mid) * zoom;
  // Derive all anchors from one frame, without rendering the whole app on every pointer sample.
  const layout = useTransform(() => {
    const middle = mochi ? mid : homeX(near) + troupe.walk[near].get() * scale;
    return petLayout(window.innerHeight, headroom, bounds.get(), middle);
  });
  const floor = useTransform(layout, (p) => p.floor);
  const left = useTransform(layout, (p) => p.left);
  const top = useTransform(layout, (p) => p.top === null ? "auto" : `${p.top}px`);
  const bottom = useTransform(layout, (p) => p.bottom === null ? "auto" : `${p.bottom}px`);
  const width = useTransform(layout, (p) => p.bubbleW);
  const transformOrigin = useTransform(layout, (p) => p.tailX === null ? "50% 0%" : `${p.tailX}px 100%`);
  const pinnedTop = layout.get().top !== null;
  const panel = talk?.kind === "panel";
  const running = timer && timer.startedAt > 0;

  if (!initialized) return null;
  return (
    <MotionConfig reducedMotion="user">
      <div
        className="pet-root"
        onWheel={(e) => {
          if (!(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          setZoom(e.deltaY < 0 ? 0.05 : -0.05);
        }}
        onPointerEnter={() => {
          hovering.current = true;
        }}
        onPointerLeave={() => {
          hovering.current = false;
        }}
      >
        <AnimatePresence>
          {(talk || noted) && (
            <motion.div
              key={talk?.kind === "line" ? "line" : talk?.kind === "play" ? "play" : "ask"}
              data-solid
              className="absolute z-10"
              style={{ left, top, bottom, width, transformOrigin }}
              initial={{ opacity: 0, y: pinnedTop ? -8 : 12, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: pinnedTop ? -6 : 6, scale: 0.94 }}
              transition={{ type: "spring", stiffness: 460, damping: 30 }}
            >
              <PetBubble layout={layout}>
                <div className="space-y-3">
                  {/* On top, where its coming and going moves nothing under the pointer. */}
                  {noted && (
                    <div className={panel ? "pr-44" : ""}>
                      <PetNote />
                    </div>
                  )}
                  {talk?.kind === "line" && (mochi ? <p className="text-sm text-ink">{talk.line.zh}</p> : <SpokenLine line={talk.line} />)}
                  {talk?.kind === "play" && (
                    <PetPlayMenu key={near} name={mochi ? settings.mascotName : girlOf(couple, near).name} style={playStyle(near)}
                      greeting={mochi ? undefined : gestureOf(girlOf(couple, near).art).title}
                      expressions={mochi || isModel(couple) ? undefined : who.map((w) => ({ who: w, name: girlOf(couple, w).name, face: chosenFaces[w] }))}
                      onExpression={showExpression}
                      onImprovise={() => void improvise(near, false)} generating={generating}
                      onChoose={(move) => chooseMove(near, move)} onReact={(move) => perform(near, move)} onClose={closePlay} />
                  )}
                  {(talk?.kind === "plan" || (panel && !answering)) && <PetAsk {...question} onChoose={(c) => void choose(c)} />}
                  {panel && (
                    <>
                      <ConfirmationCards />
                      <div className={answering ? "pr-44" : ""}>{answering && <p className="font-round text-xs font-bold text-sage">{settings.mascotName}</p>}</div>
                      <AskBar date={useAppStore.getState().todayDate} compact />
                      {!answering && <button type="button" onClick={() => openPlay(near)} className="rounded-full bg-lavender-soft px-3 py-1 font-round text-xs font-semibold text-lavender hover:brightness-95">陪我玩</button>}
                    </>
                  )}
                </div>
              </PetBubble>
              {panel && (
                <PetTools
                  onHome={() => void showMain()}
                  other={figure?.other}
                  onFigure={swap}
                  onZoomOut={() => setZoom(-0.1, true)}
                  onZoomIn={() => setZoom(0.1, true)}
                  onQuiet={quiet}
                  onHide={() => void hide()}
                  onClose={close}
                />
              )}
              {talk?.kind === "plan" && (
                <button type="button" onClick={() => openPanel()} className="absolute right-3 top-2 rounded-full px-2 py-0.5 text-[11px] text-ink-muted hover:bg-subtle hover:text-ink">
                  聊聊
                </button>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div
          className="absolute inset-x-0 h-0"
          style={{ bottom: floor }}
          initial={false}
          animate={{ x: offset.x, y: offset.y }}
          transition={offset.falling ? { duration: 0.4, ease: [0.5, 0, 0.9, 0.6] } : { duration: 0 }}
        >
          {mochi ? (
            <button
              type="button"
              data-solid
              aria-label={`叫${settings.mascotName}`}
              className="pet-figure absolute bottom-0"
              style={{ left: "50%" }}
              {...mochiGestures}
            >
              <motion.div
                animate={{ rotate: mochiMove === "rock" ? [0, -14, 14, -10, 0] : mochiMove === "curious" ? 14 : 0 }}
                transition={{ duration: mochiMove === "rock" ? 1.4 : 0.25 }}
              >
                <Mascot mood={mochiMove === "hop" ? "celebrate" : mochiMove === "doze" ? "sleepy" : mochiMove === "think" ? "thinking" : mochiMove === "shy" ? "worried" : mood} size={Math.round(110 * zoom)} />
              </motion.div>
            </button>
          ) : (
            layered(troupe.cast).map((actor) => (
              <PetFigure
                key={actor.art}
                actor={actor}
                couple={couple}
                x={homeX(actor.who)}
                walk={troupe.walk[actor.who]}
                scale={scale}
                outfit={outfit}
                expression={face(actor.who)}
                preferExpression={!!chosenFaces[actor.who]}
                talking={speaker === actor.who}
                hearts={hearts.filter((h) => h.who === actor.who)}
                gestures={gestures(actor.who)}
                onRub={() => rub(actor.who)}
              />
            ))
          )}
          {timer && (
            <button
              type="button"
              data-solid
              onClick={() => openPanel()}
              title={timer.title}
              style={{ left: mid }}
              className="absolute -bottom-2.5 -translate-x-1/2 rounded-full border border-hairline bg-surface px-2.5 py-0.5 font-round text-xs font-bold text-ink shadow-pop num"
            >
              {running ? <Clock /> : "暂停中"}
            </button>
          )}
        </motion.div>
      </div>
    </MotionConfig>
  );
}

/** The running session, to the second. */
function Clock() {
  const timer = useAppStore((s) => s.timer);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const seconds = Math.floor(timerElapsedMs(timer, now) / 1000);
  const two = (n: number) => String(n).padStart(2, "0");
  return <>{seconds >= 3600 ? `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}` : two(Math.floor(seconds / 60))}:{two(seconds % 60)}</>;
}

/** Loads the data, keeps it in step with the main window, and sends page changes over there. */
function useAppLife() {
  const settings = useAppStore((s) => s.settings);
  const [epoch, setEpoch] = useState(0);
  const booted = useRef(false);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    // Briefs, weekly plans and reflection are the main window's job.
    void useAppStore.getState().bootstrap({ background: false });
  }, []);

  useEffect(() => onTransportChange(() => setEpoch((n) => n + 1)), []);
  useEffect(() => {
    const { handleAgentEvent, handleSyncEvent } = useAppStore.getState();
    let stop: (() => void) | undefined;
    let cancelled = false;
    void dataClient.onAgentEvent((e) => handleAgentEvent(e)).then((fn) => {
      if (cancelled) fn();
      else stop = fn;
    });
    const stopSync = isRemoteHttpMode() ? onSyncEvent(handleSyncEvent) : isTauriRuntime() ? onLocalChange(handleSyncEvent) : undefined;
    return () => {
      cancelled = true;
      stop?.();
      stopSync?.();
    };
  }, [epoch]);

  useEffect(() => {
    document.documentElement.classList.add("pet-window");
    document.documentElement.setAttribute("data-theme", settings.themeMode || "light");
  }, [settings.themeMode]);
  useEffect(() => {
    setSfxVolume(settings.surpriseLevel > 0 ? settings.soundVolume : 0);
  }, [settings.surpriseLevel, settings.soundVolume]);

  useDayRollover(() => void useAppStore.getState().refreshPortrait());

  // "Go to settings", "continue in the chat": those pages live in the main window.
  useEffect(
    () =>
      useAppStore.subscribe((s) => {
        if (s.activeTab === "today") return;
        void showMain(s.activeTab);
        useAppStore.setState({ activeTab: "today" });
      }),
    []
  );
}
