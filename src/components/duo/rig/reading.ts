import type { Held, Self } from "./making";
import { clamp, curve, type Sketch, wave } from "./pose";
import { cradle } from "./signature";
import { isTheatre, THEATRE } from "./skin";

/** The centre and roll of the book, where each wrist touches the cover,
 * and what draws her attention away from the page. One round lasts 12 s. */
interface Reading {
  x: number;
  y: number;
  roll: number;
  left: number;
  right: number;
  turn: number;
  nod: number;
  tilt: number;
}

const readers: Record<string, (t: number) => Reading> = {
  sheena(t) {
    const mark = curve(t, [[2, 0], [3, 1], [5, 1], [6.2, 0]]);
    return { x: -3, y: 859, roll: -2, left: 61, right: 49 - 39 * mark, turn: 0.11 * mark, nod: 0.38 + 0.16 * mark, tilt: -2 };
  },
  mimi(t) {
    const pop = Math.max(0, wave(t, 1)) * curve(t, [[3, 0], [4, 1], [5.5, 0]]);
    return { x: 9, y: 884 - 30 * pop, roll: 6 - 9 * pop, left: 31, right: 65, turn: -0.24 * pop, nod: 0.48 - 0.38 * pop, tilt: 5 };
  },
  mei(t) {
    const line = wave(t, 1 / 3);
    return { x: 0, y: 844, roll: 0, left: 57, right: 32 + 15 * line, turn: 0.12 * line, nod: 0.31, tilt: 0 };
  },
  yuzu(t) {
    const show = curve(t, [[4, 0], [4.8, 1], [6.2, 1], [7.6, 0]]);
    return { x: 5 - 22 * show, y: 868 - 13 * show, roll: 7 - 16 * show, left: 51 - 27 * show, right: 56, turn: -0.5 * show, nod: 0.39 - 0.27 * show, tilt: 4 - 9 * show };
  },
  haruka(t) {
    const peek = curve(t, [[1, 0], [2.4, 1], [4.8, 0.85], [6, 0]]);
    return { x: 11 * peek, y: 849 + 25 * peek, roll: -3 + 7 * peek, left: 40, right: 60, turn: 0.52 * peek, nod: 0.43 - 0.26 * peek, tilt: 7 * peek };
  },
  yu(t) {
    const rock = wave(t, 1 / 4);
    return { x: 12 * rock, y: 888, roll: 9 * rock, left: 46 + 15 * rock, right: 46 - 15 * rock, turn: -0.17, nod: 0.48, tilt: -7 * rock };
  },
  koito(t) {
    const trace = curve(t, [[4, 0], [5.4, 1], [7.3, 0.45], [8, 0]]);
    return { x: -8, y: 871, roll: -4, left: 60, right: 50 - 43 * trace, turn: 0.16 * trace, nod: 0.76 + 0.09 * trace, tilt: -3 };
  },
  touko(t) {
    const cue = curve(t, [[5, 0], [5.7, 1], [6.4, 0.7], [7.4, 1], [8, 0]]);
    return { x: -9, y: 851 + 22 * cue, roll: -6, left: 25 + 31 * cue, right: 62, turn: -0.37 * cue, nod: 0.35 - 0.4 * cue, tilt: -2 - 3 * cue };
  },
  shimamura(t) {
    // The book slips into her lap. She wakes just enough to catch the edge.
    const drift = curve(t, [[0, 0], [5.5, 1], [7.1, 1], [7.65, -0.15], [9, 0]]);
    return { x: -4, y: 864 + 12 * drift, roll: -3 - 3 * drift, left: 34, right: 29 + 12 * drift, turn: 0.36 * drift, nod: 0.36 + 0.36 * drift, tilt: -5 - 5 * drift };
  },
  adachi(t) {
    // A glance over the left edge, then a quick retreat behind the book.
    const peek = curve(t, [[2.8, 0], [3.7, 1], [4.5, 1], [4.85, 0]]);
    const hide = curve(t, [[4.5, 0], [5.05, 1], [6.6, 0.9], [7.9, 0]]);
    return { x: 5 - 9 * peek, y: 843 + 19 * peek - 21 * hide, roll: 3 - 6 * peek, left: 31 + 18 * hide, right: 57, turn: -0.55 * peek, nod: 0.43 - 0.35 * peek + 0.18 * hide, tilt: 2 - 6 * peek };
  },
  mai(t) {
    const lift = curve(t, [[3, 0], [5, 1], [8, 1], [10, 0]]);
    return { x: 14 - 12 * lift, y: 873 - 23 * lift, roll: 10 - 7 * lift, left: 62, right: 21, turn: 0.25 - 0.28 * lift, nod: 0.22 + 0.15 * lift, tilt: 4 };
  },
  renako(t) {
    const reread = curve(t, [[1, 0], [2, 1], [2.4, -1], [3.4, 1], [3.7, -1], [4.6, 0]]);
    return { x: 5 * reread, y: 848, roll: -2 + 3 * reread, left: 41 - 17 * reread, right: 49, turn: 0.3 * reread, nod: 0.54, tilt: -4 * reread };
  },
  yori(t) {
    const beat = wave(t, 1.5);
    return { x: -9, y: 882, roll: -5, left: 32, right: 53 - 11 * beat, turn: 0.08, nod: 0.44 - 0.13 * beat, tilt: -4 };
  },
  himari(t) {
    const hear = curve(t, [[1.8, 0], [2.2, 1], [4, 0.8], [6, 0]]);
    return { x: -15 * hear, y: 857 + 34 * hear, roll: 4 + 6 * hear, left: 62, right: 28 + 22 * hear, turn: -0.43 * hear, nod: 0.42 - 0.47 * hear, tilt: 9 * hear };
  },
  airi(t) {
    const corner = curve(t, [[6, 0], [7.5, 1], [8, 1], [8.8, 0]]);
    return { x: 6, y: 863, roll: 4, left: 47 - 37 * corner, right: 58, turn: -0.15 * corner, nod: 0.29, tilt: -3 + 5 * corner };
  },
  hinako(t) {
    const close = wave(t, 1 / 12);
    return { x: -6, y: 858 - 16 * close, roll: -3, left: 37, right: 42 + 14 * close, turn: -0.19, nod: 0.57, tilt: -5 - 3 * close };
  },
  kano(t) {
    const sing = wave(t, 1 / 6);
    return { x: -7 * sing, y: 870 + 9 * sing, roll: 5 * sing, left: 42, right: 56, turn: 0.08 * sing, nod: 0.27 + 0.21 * sing, tilt: 6 * sing };
  },
  mahoro(t) {
    const count = Math.abs(wave(t, 0.75));
    return { x: 8, y: 873 - 13 * count, roll: 6, left: 52 - 20 * count, right: 42, turn: -0.11, nod: 0.38 + 0.11 * count, tilt: 3 };
  },
  mahoro2d(t) {
    const breathe = curve(t, [[4.5, 0], [6, 1], [7, 1], [9, 0]]);
    return { x: 12 * breathe, y: 886 + 19 * breathe, roll: -4 + 11 * breathe, left: 43, right: 48 - 30 * breathe, turn: 0.26 * breathe, nod: 0.47 - 0.42 * breathe, tilt: 5 * breathe };
  }
};

export function readerAt(t: number, me: Self) {
  const pose = readers[me.art === "mahoro3d" ? "mahoro2d" : me.art ?? me.who] ?? readers[me.who];
  return pose(t);
}

export function readingGaze(t: number, me: Self): [number, number] {
  const { turn, nod } = readerAt(t, me);
  if (me.art === "koito") {
    // Read down a column, then flick back to the top of the next one.
    const column = t % 2;
    const down = curve(column, [[0, 0], [.2, 0], [1.72, 1], [1.86, 1], [2, 0]]);
    const page = curve(t, [[0, .35], [1.8, .35], [2, .18], [3.8, .18], [4, .03], [5.8, .03], [6, -.14], [7.8, -.14], [8, -.32], [9.8, -.32], [10, -.49], [11.75, -.49], [12, .35]]);
    return [page - turn * .4, .76 + .24 * down];
  }
  return [clamp(1.6 * turn + 0.15 * wave(t, 0.5), -1, 1), clamp(1.9 * nod, 0, 0.95)];
}

export function bookAt(t: number, me: Self, seated: boolean, { x, y, roll } = readerAt(t, me)): Held {
  const centre = y + 3 * wave(t, 1 / 6) - (seated ? 0 : 22);
  return { what: "book", x, y: centre, turn: roll, size: 244 * (isTheatre(me.art) ? THEATRE.width : 1), over: true, fade: true };
}

export function reading(t: number, me: Self, seated: boolean): Sketch {
  const pose = readerAt(t, me);
  const { x, roll, left, right, turn, nod, tilt } = pose;
  const small = isTheatre(me.art);
  const width = small ? THEATRE.width : 1, height = small ? THEATRE.height : 1;
  const centre = bookAt(t, me, seated, pose).y;
  const angle = roll * Math.PI / 180;
  const hand = (side: number, down: number) => {
    const u = side * (small ? 101 : 96), v = down;
    const dx = u * Math.cos(angle) - v * Math.sin(angle);
    const dy = v * Math.cos(angle) + u * Math.sin(angle);
    return cradle(side * (x + dx), centre + dy * width / height, -9 - side * roll, 1);
  };
  return { headNod: nod, headTurn: turn, headTilt: tilt, gaze: 0.1, page: 1, L: hand(-1, left), R: hand(1, right) };
}
