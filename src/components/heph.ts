import * as stylex from "@stylexjs/stylex";
import { Command, Component, Mount, Subscription, UiSchema, type View } from "@effect/ui";
import { Html, HtmlCommand } from "@effect/ui/html";
import { Effect, Option, Queue, Schema, Stream } from "effect";
import {
  type Block,
  type Inline,
  armory,
  passages,
  runs,
  type Run,
  type Status,
} from "./heph-data.ts";
import { colors, media, typeScale } from "../tokens.stylex.ts";
import { ui } from "../ui.ts";
import { x } from "../x.ts";

export const TerminalProps = Schema.Struct({
  fill: Schema.Boolean,
  wallpaper: Schema.Struct({
    src: Schema.String,
    srcset: Schema.optional(Schema.String),
    sizes: Schema.optional(Schema.String),
  }),
});
export type TerminalProps = typeof TerminalProps.Type;

/** The window's place and size on the desktop, in pixels. */
const Rect = Schema.Struct({
  x: Schema.Number,
  y: Schema.Number,
  w: Schema.Number,
  h: Schema.Number,
});
type Rect = typeof Rect.Type;

const Sides = Schema.Struct({
  left: Schema.Boolean,
  right: Schema.Boolean,
  top: Schema.Boolean,
  bottom: Schema.Boolean,
});
type Sides = typeof Sides.Type;

/** The desktop's place and size, measured when the hold was taken. */
const Desk = Schema.Struct({
  left: Schema.Number,
  top: Schema.Number,
  width: Schema.Number,
  height: Schema.Number,
});
type Desk = typeof Desk.Type;

const Hold = UiSchema.TaggedEnum({
  Move: { dx: Schema.Number, dy: Schema.Number, desk: Desk },
  Resize: { sides: Sides, start: Rect, px: Schema.Number, py: Schema.Number, desk: Desk },
});
type Hold = typeof Hold.Type;

/** What the transcript shows for each line typed, below that line. */
const Stage = UiSchema.TaggedEnum({
  Reading: {},
  Thinking: {},
  Writing: { shown: Schema.Number },
  Done: {},
});
type Stage = typeof Stage.Type;

const Entry = UiSchema.TaggedEnum({
  Turn: { question: Schema.String, run: Schema.Number, stage: Stage },
  Sources: {
    question: Schema.String,
    run: Schema.NullOr(Schema.Number),
    only: Schema.NullOr(Schema.String),
  },
  Help: { question: Schema.String },
  Note: { question: Schema.String, text: Schema.String },
});
type Entry = typeof Entry.Type;

const Working = Schema.Struct({ label: Schema.String, since: Schema.NullOr(Schema.Number) });
type Working = typeof Working.Type;

export const TerminalModel = Schema.Struct({
  frame: Schema.NullOr(Rect),
  /** The window's rect before a zoom, restored by the next zoom. */
  before: Schema.NullOr(Rect),
  hold: Schema.NullOr(Hold),
  entries: Schema.Array(Entry),
  working: Schema.NullOr(Working),
  now: Schema.Number,
  text: Schema.String,
  selected: Schema.Number,
  closed: Schema.Boolean,
  recalled: Schema.NullOr(Schema.Number),
  /** Whether a text selection is open, so a click in the window keeps it. */
  selecting: Schema.Boolean,
  /** When the answer began being written; null until the first writing tick. */
  began: Schema.NullOr(Schema.Number),
  over: Schema.Boolean,
});
export type TerminalModel = typeof TerminalModel.Type;

export const TerminalMessage = UiSchema.TaggedEnum({
  ClickedShell: {},
  ChangedSelection: { collapsed: Schema.Boolean },
  ClickedCite: { id: Schema.String },
  PressedShowSources: {},
  TypedQuestion: { value: Schema.String },
  SubmittedForm: {},
  PickedCommand: { name: Schema.String },
  PressedArrow: { step: Schema.Literals([-1, 1]) },
  PressedTab: {},
  PressedEscape: {},
  HoveredCommand: { index: Schema.Number },
  HoveredLights: {},
  LeftLights: {},
  ClickedZoomLight: {},
  DoubleClickedTitleBar: {},
  PressedTitleBar: { x: Schema.Number, y: Schema.Number },
  PressedGrip: { sides: Sides, x: Schema.Number, y: Schema.Number },
  DraggedPointer: { x: Schema.Number, y: Schema.Number },
  ReleasedPointer: {},
  ResizedDesktop: {},
  TickedClock: { now: Schema.Number },
  TickedWriting: { now: Schema.Number },
  CompletedTakeWindowHold: { hold: Schema.NullOr(Hold), frame: Schema.NullOr(Rect) },
  CompletedZoomWindow: { frame: Schema.NullOr(Rect), before: Schema.NullOr(Rect) },
  CompletedWaitBeforeThinking: {},
  CompletedWaitBeforeWriting: {},
});
export type TerminalMessage = typeof TerminalMessage.Type;

const Desktop = Html.ref("Terminal.desktop", "div");
const Pane = Html.ref("Terminal.pane", "div");
const Log = Html.ref("Terminal.log", "div");
const Input = Html.ref("Terminal.input", "input");

function opening(): Run {
  const [run] = runs;
  if (!run) throw new Error("The Heph demo needs at least one recorded run");
  return run;
}

/** The recorded run asked about, by its index in `runs`. */
function runAt(index: number): Run {
  const run = runs[index];
  if (!run) throw new Error(`Unknown recorded run ${index}`);
  return run;
}

// Replay pace. The figures each turn prints are the recorded ones.
const readAt = 300;
const thinkFor = 1400;
const charactersPerSecond = 700;

const stop = new Set([
  "how",
  "do",
  "does",
  "the",
  "a",
  "an",
  "is",
  "are",
  "my",
  "i",
  "to",
  "of",
  "in",
  "what",
  "which",
  "can",
  "and",
  "or",
  "it",
  "out",
  "own",
  "me",
  "heph",
]);

function words(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => !stop.has(word));
}

/** The recorded run that shares the most words with the question, if any. */
function closest(question: string): Run | null {
  const asked = new Set(words(question));
  let best: Run | null = null;
  let bestScore = 0;
  for (const run of runs) {
    const score = run.keywords.filter((word) => asked.has(word)).length;
    if (score > bestScore) {
      best = run;
      bestScore = score;
    }
  }
  return best;
}

function inlineLength(inline: Inline): number {
  return inline.$ === "Cite" ? inline.label.length : inline.text.length;
}

function blockLength(block: Block): number {
  return block.inlines.reduce((sum, inline) => sum + inlineLength(inline), 0);
}

function answerLength(run: Run): number {
  return run.answer.reduce((sum, block) => sum + blockLength(block), 0);
}

// The window stops this far from the desktop's edges, and gets no smaller than this.
const inset = 10;
const smallest = { w: 320, h: 200 };

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

/** The rect moved and shrunk until it sits inside the desktop, `inset` from its edges. */
function within(rect: Rect, width: number, height: number): Rect {
  const w = Math.min(rect.w, width - 2 * inset);
  const h = Math.min(rect.h, height - 2 * inset);
  return {
    x: clamp(rect.x, inset, width - inset - w),
    y: clamp(rect.y, inset, height - inset - h),
    w,
    h,
  };
}

/** The rect a drag on some sides of the window makes from where it started. */
function resized(
  hold: { sides: Sides; start: Rect; px: number; py: number; desk: Desk },
  dx: number,
  dy: number,
  width: number,
  height: number,
): Rect {
  const { sides, start } = hold;
  const minW = Math.min(smallest.w, width - 2 * inset);
  const minH = Math.min(smallest.h, height - 2 * inset);
  let { x: atX, y: atY, w, h } = start;
  if (sides.left) {
    atX = clamp(start.x + dx, inset, start.x + start.w - minW);
    w = start.x + start.w - atX;
  }
  if (sides.right) w = clamp(start.w + dx, minW, width - inset - start.x);
  if (sides.top) {
    atY = clamp(start.y + dy, inset, start.y + start.h - minH);
    h = start.y + start.h - atY;
  }
  if (sides.bottom) h = clamp(start.h + dy, minH, height - inset - start.y);
  return { x: atX, y: atY, w, h };
}

const noneSides: Sides = { left: false, right: false, top: false, bottom: false };
const handles = [
  ["n", { ...noneSides, top: true }],
  ["e", { ...noneSides, right: true }],
  ["s", { ...noneSides, bottom: true }],
  ["w", { ...noneSides, left: true }],
  ["nw", { ...noneSides, top: true, left: true }],
  ["ne", { ...noneSides, top: true, right: true }],
  ["se", { ...noneSides, bottom: true, right: true }],
  ["sw", { ...noneSides, bottom: true, left: true }],
] as const;

/**
 * Heph's slash commands, in the order its menu lists them (`COMMANDS` in heph's prompt.py).
 */
const commands = {
  model: ["", "pick the model, add a local server, or log in"],
  armory: ["", "open or create an armory"],
  add: ["[path]", "copy a file or folder into this armory"],
  new: ["", "start a new chat"],
  sources: ["", "show the passages behind the last answer"],
  login: ["", "log in to OpenAI, OpenRouter, DeepSeek, Z.AI or ChatGPT"],
  logout: ["", "remove a login"],
  help: ["", "show commands and keys"],
  exit: ["", "quit"],
} as const satisfies Record<string, readonly [string, string]>;
type Command = keyof typeof commands;
const names = Object.keys(commands).filter((name): name is Command => name in commands);
const aliases: Record<string, Command> = { quit: "exit" };

// The keys this demo answers to, as Heph's /help words them.
const demoKeys: [string, string][] = [
  ["ctrl+o", "show the passages behind the last answer"],
  ["up, down", "earlier questions, or move in the menu"],
  ["tab", "complete the command"],
  ["esc", "close the menu"],
];
const help: [string, string][] = [
  ...names.map((name): [string, string] => [
    `/${name} ${commands[name][0]}`.trimEnd(),
    commands[name][1],
  ]),
  ["", ""],
  ...demoKeys,
];
const helpWidth = Math.max(...help.map(([name]) => name.length)) + 2;

/** How many characters of `name` the letters of `query` cover, in order; null if they don't fit. */
function span(query: string, name: string): number | null {
  const start = name.indexOf(query.charAt(0));
  if (start < 0) return null;
  let at = start;
  for (const char of query.slice(1)) {
    at = name.indexOf(char, at + 1);
    if (at < 0) return null;
  }
  return at - start + 1;
}

/** Edits between a and b: insert, delete, substitute, or swap two neighbours. */
function typos(a: string, b: string): number {
  let before: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i, ...Array.from({ length: b.length }, () => 0)];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let best = Math.min(
        (previous[j] ?? 0) + 1,
        (current[j - 1] ?? 0) + 1,
        (previous[j - 1] ?? 0) + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, (before[j - 2] ?? 0) + 1);
      }
      current[j] = best;
    }
    before = previous;
    previous = current;
  }
  return previous[b.length] ?? 0;
}

/**
 * The names `query` could mean, best first, as Heph's fuzzy.py ranks them: exact, prefix
 * (shorter first), letters in order (tighter first), then up to one typo per three letters.
 */
function rank<Name extends string>(query: string, candidates: readonly Name[]): Name[] {
  const wanted = query.toLowerCase();
  if (!wanted) return [...candidates];
  const scored: [tier: number, score: number, index: number][] = [];
  candidates.forEach((name, index) => {
    const candidate = name.toLowerCase();
    const fits = span(wanted, candidate);
    const edits = typos(wanted, candidate);
    if (candidate === wanted) scored.push([0, 0, index]);
    else if (candidate.startsWith(wanted)) scored.push([1, candidate.length, index]);
    else if (fits !== null) scored.push([2, fits, index]);
    else if (edits <= Math.max(1, Math.floor(wanted.length / 3))) scored.push([3, edits, index]);
  });
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  return scored.flatMap(([, , index]) => candidates.slice(index, index + 1));
}

/** The commands the menu offers for a line: only while it is a `/` and a name, no space yet. */
function menuFor(line: string): Command[] {
  if (!line.startsWith("/") || /\s/.test(line)) return [];
  return rank(line.slice(1), names);
}

/** The command a typed name most likely means, as Heph runs it. */
function commandFor(name: string): Command | null {
  const [found] = rank(name, [...names, ...Object.keys(aliases)]);
  if (found === undefined) return null;
  return aliases[found] ?? names.find((candidate) => candidate === found) ?? null;
}

// Heph's menu shows ten rows at a time and follows the selection.
const menuRows = 10;

// Heph separates the fields of a line with spaces, no dots.
const gap = "   ";

const marks: Record<Status, string> = { verified: "✓", unquoted: "?", failed: "✗", badid: "✗" };

function lastRunOf(entries: readonly Entry[]): number | null {
  const turn = entries.findLast(Entry.is("Turn"));
  return turn !== undefined ? turn.run : null;
}

function lastDoneOf(entries: readonly Entry[]): Run | null {
  const turn = entries.findLast(
    (entry) => Entry.is("Turn")(entry) && Stage.is("Done")(entry.stage),
  );
  return Entry.is("Turn")(turn) ? runAt(turn.run) : null;
}

function questionsOf(entries: readonly Entry[]): string[] {
  return entries.flatMap((entry) => (entry.question === "" ? [] : [entry.question]));
}

/** What asking a line does to the transcript, before the wait for its answer runs. */
type Asked = {
  readonly entries: readonly Entry[];
  readonly working: Working | null;
};

const noteAsked = (entries: readonly Entry[], question: string, text: string): Asked => ({
  entries: [...entries, Entry.Note({ question, text })],
  working: null,
});

const sourcesAsked = (entries: readonly Entry[], question: string, only: string | null): Asked => ({
  entries: [...entries, Entry.Sources({ question, run: lastRunOf(entries), only })],
  working: null,
});

const commandAsked = (entries: readonly Entry[], line: string): Asked => {
  const name = commandFor(line.slice(1).split(/\s/)[0] ?? "");
  switch (name) {
    case "new":
      return { entries: [], working: null };
    case "sources":
      return sourcesAsked(entries, line, null);
    case "help":
      return { entries: [...entries, Entry.Help({ question: line })], working: null };
    case "model":
      return noteAsked(entries, line, `${opening().model}  ${opening().level}  at ${armory.login}`);
    case "armory":
      return noteAsked(entries, line, `${armory.name}  ${armory.files} files`);
    case "add":
    case "login":
    case "logout":
    case "exit":
      return noteAsked(
        entries,
        line,
        `/${name} needs Heph on your computer; this demo only replays answers.`,
      );
    case null:
      return noteAsked(entries, line, `Unknown command ${line}. Type / to see the commands.`);
    default: {
      const _: never = name;
      return _;
    }
  }
};

const ask = (entries: readonly Entry[], working: Working | null, line: string): Asked | null => {
  const question = line.trim();
  if (working !== null || question === "") return null;
  if (question.startsWith("/")) return commandAsked(entries, question);
  const found = closest(question);
  if (found) {
    const index = runs.indexOf(found);
    return {
      entries: [...entries, Entry.Turn({ question, run: index, stage: Stage.Reading() })],
      working: { label: "Searching", since: null },
    };
  }
  return noteAsked(
    entries,
    question,
    `This demo replays answers Heph gave from its guide. Try: ${runs.map((item) => item.question).join("  ")}`,
  );
};

const menuOpen = (model: TerminalModel): boolean => menuFor(model.text).length > 0 && !model.closed;

/** The write loop ticks only while the last turn is being written. */
const isWriting = (model: TerminalModel): boolean => {
  const last = model.entries.at(-1);
  return last !== undefined && Entry.is("Turn")(last) && Stage.is("Writing")(last.stage);
};

/**
 * Measures the window and the desktop once the render commits. Nothing is
 * rendered when the refs are gone (the server, a test).
 */
const measured = Effect.gen(function* () {
  const pane = yield* Measure.make({ ref: Pane }).effect;
  const desk = yield* Measure.make({ ref: Desktop }).effect;
  if (Option.isNone(pane) || Option.isNone(desk)) return undefined;
  return {
    rect: {
      x: pane.value.x - desk.value.x,
      y: pane.value.y - desk.value.y,
      w: pane.value.width,
      h: pane.value.height,
    },
    desk: {
      left: desk.value.x,
      top: desk.value.y,
      width: desk.value.width,
      height: desk.value.height,
    },
  } satisfies { rect: Rect; desk: Desk };
});

/** Measures both rects and starts the hold a press on the title bar or a grip asked for. */
export class TakeWindowHold extends Command.Service<TakeWindowHold>()("terminal/TakeWindowHold", {
  args: {
    kind: Schema.Literals(["Move", "Resize"]),
    sides: Sides,
    px: Schema.Number,
    py: Schema.Number,
  },
  success: TerminalMessage,
  mode: "switch",
}) {
  static readonly layer = this.toLayer(({ kind, sides, px, py }) =>
    measured.pipe(
      Effect.map((now) =>
        now === undefined
          ? TerminalMessage.CompletedTakeWindowHold({ hold: null, frame: null })
          : TerminalMessage.CompletedTakeWindowHold({
              hold:
                kind === "Move"
                  ? Hold.Move({
                      dx: px - now.desk.left - now.rect.x,
                      dy: py - now.desk.top - now.rect.y,
                      desk: now.desk,
                    })
                  : Hold.Resize({ sides, start: now.rect, px, py, desk: now.desk }),
              frame: now.rect,
            }),
      ),
    ),
  );
}

/** Measures both rects and fills the desktop with the window, remembering where it was. */
export class ZoomWindow extends Command.Service<ZoomWindow>()("terminal/ZoomWindow", {
  success: TerminalMessage,
  mode: "switch",
}) {
  static readonly layer = this.toLayer(() =>
    measured.pipe(
      Effect.map((now) =>
        TerminalMessage.CompletedZoomWindow({
          frame:
            now === undefined
              ? null
              : {
                  x: inset,
                  y: inset,
                  w: now.desk.width - 2 * inset,
                  h: now.desk.height - 2 * inset,
                },
          before: now === undefined ? null : now.rect,
        }),
      ),
    ),
  );
}

/** Ends the searching phase of a replay: the turn starts thinking. */
export class WaitBeforeThinking extends Command.Service<WaitBeforeThinking>()(
  "terminal/WaitBeforeThinking",
  { success: TerminalMessage, mode: "queue" },
) {
  static readonly layer = this.toLayer(() =>
    Effect.sleep(`${readAt} millis`).pipe(Effect.as(TerminalMessage.CompletedWaitBeforeThinking())),
  );
}

/** Ends the thinking phase: the turn starts being written. */
export class WaitBeforeWriting extends Command.Service<WaitBeforeWriting>()(
  "terminal/WaitBeforeWriting",
  { success: TerminalMessage, mode: "queue" },
) {
  static readonly layer = this.toLayer(() =>
    Effect.sleep(`${thinkFor} millis`).pipe(
      Effect.as(TerminalMessage.CompletedWaitBeforeWriting()),
    ),
  );
}

const Measure = HtmlCommand.Measure;

/** Reports the desktop resizing, so the window recentres. */
const TrackDesktopSize = Mount.makeStream("TrackDesktopSize", {}, (node: HTMLElement) =>
  Stream.callback<TerminalMessage>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const watch = new ResizeObserver(() =>
          Queue.offerUnsafe(queue, TerminalMessage.ResizedDesktop()),
        );
        watch.observe(node);
        return watch;
      }),
      (watch) => Effect.sync(() => watch.disconnect()),
    ),
  ),
);

/** Scrolls the transcript's newest line into view, after each change to the entries. */
const FollowLog = Mount.makeStream(
  "FollowLog",
  { args: { entries: Schema.Array(Entry) } },
  (node: HTMLElement, _args, changes) =>
    changes.pipe(
      Stream.map(() => {
        node.scrollTop = node.scrollHeight;
        return Component.noop;
      }),
    ),
);

/** Reports each selection change, so a click in the window can keep a selection. */
const TrackSelection = Subscription.make(
  "selection",
  Stream.suspend(() =>
    Stream.fromEventListener(document, "selectionchange").pipe(
      Stream.map(() =>
        TerminalMessage.ChangedSelection({
          collapsed: document.getSelection()?.isCollapsed ?? true,
        }),
      ),
    ),
  ),
);

const tickClock = Subscription.make(
  "clock",
  Stream.suspend(() =>
    Stream.tick("250 millis").pipe(
      Stream.map(() => TerminalMessage.TickedClock({ now: performance.now() })),
    ),
  ),
);

const tickWriting = Subscription.make(
  "writing",
  Stream.suspend(() =>
    Stream.tick("16 millis").pipe(
      Stream.map(() => TerminalMessage.TickedWriting({ now: performance.now() })),
    ),
  ),
);

type Update = Component.Update<TerminalModel, TerminalMessage, never, TerminalProps>;

const askedLine = ($: Update, line: string) => {
  const next = ask($.model.entries, $.model.working, line);
  if (next === null) return $.model;
  const step = $.evolve({
    text: "",
    selected: 0,
    closed: false,
    recalled: null,
    entries: next.entries,
    working: next.working,
  });
  return next.working !== null ? step.run(WaitBeforeThinking.make()) : step;
};

const askedSources = ($: Update, question: string, only: string | null) => {
  const next = sourcesAsked($.model.entries, question, only);
  return $.evolve({ entries: next.entries });
};

const pressedArrow = ($: Update, step: -1 | 1) => {
  const model = $.model;
  if (menuOpen(model)) {
    const matches = menuFor(model.text);
    return $.evolve({ selected: (model.selected + step + matches.length) % matches.length });
  }
  const asked = questionsOf(model.entries);
  if (asked.length === 0) return model;
  const index =
    model.recalled === null
      ? step < 0
        ? asked.length - 1
        : null
      : model.recalled + step >= asked.length
        ? null
        : Math.max(0, model.recalled + step);
  return $.evolve({
    recalled: index,
    text: index === null ? "" : (asked[index] ?? ""),
    closed: true,
  });
};

const pressedTab = ($: Update) => {
  const model = $.model;
  if (!menuOpen(model)) return model;
  const chosen = menuFor(model.text)[model.selected];
  if (chosen === undefined) return model;
  return $.evolve({ text: `/${chosen} `, closed: true });
};

const dragged = ($: Update, atX: number, atY: number) => {
  const { hold: held, frame } = $.model;
  if (held === null || frame === null) return $.model;
  return Hold.match(held, {
    Move: ({ dx, dy, desk }) =>
      $.evolve({
        frame: within(
          {
            ...frame,
            x: Math.round(atX - desk.left - dx),
            y: Math.round(atY - desk.top - dy),
          },
          desk.width,
          desk.height,
        ),
      }),
    Resize: (hold) =>
      $.evolve({
        frame: ((next) => ({
          x: Math.round(next.x),
          y: Math.round(next.y),
          w: Math.round(next.w),
          h: Math.round(next.h),
        }))(resized(hold, atX - hold.px, atY - hold.py, hold.desk.width, hold.desk.height)),
      }),
  });
};

const zoomed = ($: Update) =>
  $.model.before !== null
    ? $.evolve({ frame: $.model.before, before: null })
    : $.run(ZoomWindow.make());

/** The window's three lights, shaded as in macOS 26; green zooms the window. */
const lights = [
  {
    label: "Close",
    tone: "red",
    glyph: h0("M3.7 3.7l5.6 5.6M9.3 3.7l-5.6 5.6", 1.75),
  },
  { label: "Minimize", tone: "yellow", glyph: h0("M3.4 6.5h6.2", 1.7) },
  {
    label: "Zoom",
    tone: "green",
    glyph: { $: "fill" as const, paths: ["M3.6 3.6h5.2L3.6 8.8z", "M10.2 5v5.2H5z"] },
  },
] as const;

function h0(d: string, strokeWidth: number) {
  return { $: "stroke" as const, d, strokeWidth };
}

/** Heph's window: a title bar, the transcript, the prompt and the status bar. */
const Shell = (h: Html.H<TerminalMessage>, model: TerminalModel) => {
  const first = opening();
  const matches = menuFor(model.text);
  const menu = matches.length > 0 && !model.closed;
  const done = lastDoneOf(model.entries);
  return h.div
    .class(x(ui.mono, styles.shell))
    .attrs({ role: "group", "aria-label": "Heph, replaying recorded answers" })
    .on("click", () => TerminalMessage.ClickedShell())
    .children(
      h.div
        .class(x(ui.sans, styles.titlebar))
        .on(
          "pointerdown",
          ({ x: atX, y: atY, button }) =>
            button === 0 ? TerminalMessage.PressedTitleBar({ x: atX, y: atY }) : undefined,
          { preventDefault: true, capturePointer: true },
        )
        .on("dblclick", () => TerminalMessage.DoubleClickedTitleBar())
        .children(Lights(h, model), h.span.class(x(styles.title)).children(`heph ${armory.name}`)),
      h.div
        .ref(Log)
        .class(x(styles.log))
        .attr("aria-live", "polite")
        .onMount(FollowLog({ entries: model.entries }))
        .children(
          h.div
            .class(x(styles.transcript))
            .children(...model.entries.flatMap((entry, index) => EntryView(h, entry, index))),
        ),
      h.div.class(x(styles.bottom)).children(
        model.working !== null
          ? WorkingLine(
              h,
              model.working.label,
              Math.max(0, model.now - (model.working.since ?? model.now)) / 1000,
            )
          : Blank(h),
        h.form
          .class(x(styles.prompt))
          .attr("aria-label", "Ask the Heph demo")
          .on("submit", () => TerminalMessage.SubmittedForm())
          .children(
            h.span.class(x(styles.accent)).attr("aria-hidden", "true").children("❯ "),
            h.input
              .ref(Input)
              .class(x(ui.reset, styles.input))
              .attrs({
                type: "text",
                autocomplete: "off",
                spellcheck: "false",
                "aria-label": "Question",
                "aria-expanded": menu ? "true" : "false",
                "aria-controls": "heph-commands",
                placeholder: `Ask about Heph, like: ${first.question}   / for commands`,
              })
              .value(model.text)
              .on("input", ({ value }) => TerminalMessage.TypedQuestion({ value }))
              .on(
                "keydown",
                ({ key, ctrl }) => {
                  if (ctrl && key.toLowerCase() === "o") {
                    return TerminalMessage.PressedShowSources();
                  }
                  if (key === "ArrowUp") return TerminalMessage.PressedArrow({ step: -1 });
                  if (key === "ArrowDown") return TerminalMessage.PressedArrow({ step: 1 });
                  if (key === "Tab") return TerminalMessage.PressedTab();
                  if (key === "Escape") return TerminalMessage.PressedEscape();
                  return undefined;
                },
                { preventDefault: true },
              ),
          ),
        menu
          ? Menu(h, model, matches)
          : h.div
              .class(x(styles.status))
              .attr("aria-hidden", "true")
              .children(
                h.span
                  .class(x(styles.clip))
                  .children(
                    first.model,
                    " ",
                    h.span.class(x(styles.accent)).children(first.level),
                    done && gap + done.figures.join(gap),
                  ),
                h.span
                  .class(x(styles.optional))
                  .children(`${armory.name}${gap}${armory.files} files`),
              ),
      ),
    );
};

function WorkingLine(h: Html.H<TerminalMessage>, label: string, seconds: number) {
  return h.p
    .class(x(styles.line))
    .children(
      h.span.class(x(styles.shine)).children(`${label}…`),
      h.span.class(x(styles.dim)).children(`  ${Math.floor(seconds)}s`),
    );
}

const Blank = (h: Html.H<TerminalMessage>) => h.div.class(x(styles.blank));

function EntryView(h: Html.H<TerminalMessage>, entry: Entry, index: number): EntryNodes {
  return [
    ...(entry.question !== ""
      ? [
          h.p
            .key(`asked-${index}`)
            .class(x(styles.line, styles.asked))
            .children(h.span.class(x(styles.accent)).children("❯ "), entry.question),
          Blank(h),
        ]
      : []),
    ...EntryBody(h, entry),
    Blank(h),
  ];
}

function EntryBody(h: Html.H<TerminalMessage>, entry: Entry): EntryNodes {
  return Entry.match(entry, {
    Turn: (turn) => TurnView(h, runAt(turn.run), turn.stage),
    Sources: (sources) =>
      SourcesView(h, sources.run === null ? null : runAt(sources.run), sources.only),
    Help: () =>
      help.map(([name, about]) =>
        h.p
          .class(x(styles.line))
          .children(name.padEnd(helpWidth), h.span.class(x(styles.dim)).children(about)),
      ),
    Note: (note) => [h.p.class(x(styles.line, styles.dim)).children(note.text)],
  });
}

/** The children of a transcript entry, as one flat list for `h.children`. */
type EntryNodes = View.Children<TerminalMessage, never>;

function TurnView(h: Html.H<TerminalMessage>, run: Run, stage: Stage): EntryNodes {
  if (Stage.is("Reading")(stage)) return [];
  const writing = Stage.is("Writing")(stage) || Stage.is("Done")(stage);
  return [
    h.p.class(x(styles.line)).children(
      h.b.class(x(styles.strong)).children("Read "),
      `${run.read.count} passages${gap}`,
      run.read.files.map((file, index) =>
        h.span.class(x(styles.accent)).children((index !== 0 ? "  " : "") + file),
      ),
      run.read.more > 0 && h.span.class(x(styles.dim)).children(`  +${run.read.more} more`),
    ),
    ...(writing && run.thought !== null
      ? [
          h.p
            .class(x(styles.line))
            .children(
              h.b.class(x(styles.strong)).children("Thought "),
              h.span.class(x(styles.dim)).children(`for ${run.thought.toFixed(1)}s`),
            ),
        ]
      : []),
    ...(writing
      ? [
          Blank(h),
          Answer(h, run.answer, Stage.is("Writing")(stage) ? stage.shown : Infinity),
          Stage.is("Writing")(stage) && h.span.class(x(styles.caret)),
        ]
      : []),
    ...(Stage.is("Done")(stage)
      ? [
          Blank(h),
          ...run.sources.map((source) =>
            h.p
              .class(x(styles.line))
              .children(
                h.span.class(x(styles[source.status])).children(`${marks[source.status]} `),
                h.b.class(x(styles.strong)).children(source.id),
                h.span.class(x(styles.accent)).children(`  ${source.file}`),
                h.span.class(x(styles.dim)).children(gap + source.verdicts),
              ),
          ),
        ]
      : []),
  ];
}

/** The answer's Markdown, cut at `shown` characters while it is being written. */
function Answer(h: Html.H<TerminalMessage>, blocks: Block[], shown: number) {
  let left = shown;
  const rendered = blocks.flatMap((block) => {
    if (left <= 0) return [];
    const checked = left >= blockLength(block);
    const parts = block.inlines.flatMap((inline) => {
      if (left <= 0) return [];
      const cut = Math.min(inlineLength(inline), left);
      left -= cut;
      return [InlineView(h, inline, cut, checked)];
    });
    return [
      h.p
        .class(x(styles.line, block.$ !== "Paragraph" && styles.item))
        .children(
          block.$ === "Bullet" && h.span.class(x(styles.accent)).children("•"),
          block.$ === "Number" && h.span.class(x(styles.accent)).children(`${block.n}.`),
          h.span.children(parts),
        ),
    ];
  });
  return h.div.class(x(styles.answer)).children(rendered);
}

/** A citation shows its check once its block is complete; a click opens its passage. */
function InlineView(h: Html.H<TerminalMessage>, inline: Inline, cut: number, checked: boolean) {
  switch (inline.$) {
    case "Text":
      return inline.text.slice(0, cut);
    case "Strong":
      return h.b.class(x(styles.strong)).children(inline.text.slice(0, cut));
    case "Code":
      return h.span.class(x(styles.code)).children(inline.text.slice(0, cut));
    case "Cite":
      if (!checked) return inline.label.slice(0, cut);
      return h.button
        .class(x(ui.reset, styles.cite, styles[inline.status]))
        .attrs({ type: "button" })
        .on("click", () => TerminalMessage.ClickedCite({ id: inline.label.slice(1, -1) }))
        .children(inline.label);
    default: {
      const _: never = inline;
      return _;
    }
  }
}

function SourcesView(h: Html.H<TerminalMessage>, run: Run | null, only: string | null): EntryNodes {
  if (!run) {
    return [
      h.p.class(x(styles.line, styles.dim)).children("No passage matched the last question."),
    ];
  }
  const shown = run.evidence.filter((item) => only === null || only.split(", ").includes(item.id));
  return shown.flatMap((item, index) => {
    const passage = passages[item.passage];
    if (!passage) throw new Error(`Unknown passage ${item.passage}`);
    return [
      index > 0 && Blank(h),
      h.p
        .class(x(styles.line))
        .children(
          h.b.class(x(styles.strong)).children(item.id),
          h.span.class(x(styles.accent)).children(`  ${passage.file}`),
          item.cited > 0 &&
            h.span
              .class(x(styles.verified))
              .children(`${gap}cited ${item.cited} ${item.cited === 1 ? "time" : "times"}`),
        ),
      h.p.class(x(styles.line, styles.dim, styles.passage)).children(passage.text),
    ];
  });
}

/** The slash-command menu, drawn as Heph draws it in place of the status bar. */
function Menu(h: Html.H<TerminalMessage>, model: TerminalModel, shown: readonly Command[]) {
  const start = Math.min(
    Math.max(model.selected - Math.floor(menuRows / 2), 0),
    Math.max(shown.length - menuRows, 0),
  );
  const width = Math.max(...shown.map((name) => name.length));
  return h.div.attrs({ id: "heph-commands", role: "listbox", "aria-label": "Commands" }).children([
    ...shown.slice(start, start + menuRows).map((name, row) => {
      const index = start + row;
      const current = index === model.selected;
      return h.p
        .key(name)
        .class(x(styles.line, styles.option, current && styles.accent))
        .attrs({ role: "option", "aria-selected": String(current) })
        .on("pointermove", () => TerminalMessage.HoveredCommand({ index }))
        .on("click", () => TerminalMessage.PickedCommand({ name }))
        .children(
          `${current ? "❯" : " "} ${name.padEnd(width)}  `,
          h.span.class(x(!current && styles.dim)).children(commands[name][1]),
        );
    }),
    shown.length > menuRows &&
      h.p.class(x(styles.line, styles.dim)).children(`  (${model.selected + 1}/${shown.length})`),
  ]);
}

/** The window's lights: their glyphs show while the pointer is over the group. */
function Lights(h: Html.H<TerminalMessage>, model: TerminalModel) {
  return h.div
    .class(x(styles.lights))
    .on("mouseenter", () => TerminalMessage.HoveredLights())
    .on("mouseleave", () => TerminalMessage.LeftLights())
    .on("pointerdown", () => undefined)
    .on("dblclick", () => undefined)
    .children(
      lights.map((light) => {
        const button = h.button
          .class(x(ui.reset, styles.light, styles[light.tone]))
          .attrs({ type: "button", tabindex: "-1", "aria-label": light.label });
        const lit =
          light.tone === "green"
            ? button.on("click", () => TerminalMessage.ClickedZoomLight())
            : button;
        return lit.children(
          h.svg
            .class(x(ui.respond, styles.glyph, model.over && styles.shown))
            .attrs({ viewBox: "0 0 13 13", fill: "none", "aria-hidden": "true" })
            .children(
              light.glyph.$ === "stroke"
                ? h.path.attrs({
                    d: light.glyph.d,
                    stroke: "currentColor",
                    "stroke-width": String(light.glyph.strokeWidth),
                    "stroke-linecap": "round",
                  })
                : h.g
                    .attr("fill", "currentColor")
                    .children(light.glyph.paths.map((d) => h.path.attr("d", d))),
            ),
        );
      }),
    );
}

/**
 * Heph's command line, replaying answers that Heph gave from its own guide, in a window of
 * glass on a 4:3 desktop showing Velázquez's forge of Vulcan. The window moves by its title
 * bar and resizes by its edges and corners, and stops just short of the desktop's edges. The
 * green light or a double click on the title bar zooms it to fill the desktop. With `fill`, the
 * desktop fills the banner window of the case page; otherwise it keeps 4:3.
 */
export const TerminalNoDeps = Html.component({
  name: "Terminal",
  props: TerminalProps,
  model: TerminalModel,
  message: TerminalMessage,
}).make({
  init: () => ({
    frame: null,
    before: null,
    hold: null,
    entries: runs
      .slice(0, 3)
      .map((run, index) => Entry.Turn({ question: run.question, run: index, stage: Stage.Done() })),
    working: null,
    now: 0,
    text: "",
    selected: 0,
    closed: false,
    recalled: null,
    selecting: false,
    began: null,
    over: false,
  }),
  update: {
    ClickedShell: ($) =>
      $.model.selecting ? $.model : $.run(HtmlCommand.focus(Input, () => Component.noop)),
    ChangedSelection: ($, { collapsed }) => $.evolve({ selecting: !collapsed }),
    ClickedCite: ($, { id }) => askedSources($, "", id),
    PressedShowSources: ($) => askedSources($, "", null),
    TypedQuestion: ($, { value }) =>
      $.evolve({ text: value, selected: 0, closed: false, recalled: null }),
    SubmittedForm: ($) => askedLine($, $.model.text),
    PickedCommand: ($, { name }) => askedLine($, `/${name}`),
    PressedArrow: ($, { step }) => pressedArrow($, step),
    PressedTab: ($) => pressedTab($),
    PressedEscape: ($) => $.evolve({ closed: true }),
    HoveredCommand: ($, { index }) => $.evolve({ selected: index }),
    HoveredLights: ($) => $.evolve({ over: true }),
    LeftLights: ($) => $.evolve({ over: false }),
    ClickedZoomLight: ($) => zoomed($).run(HtmlCommand.focus(Input, () => Component.noop)),
    DoubleClickedTitleBar: ($) => zoomed($),
    PressedTitleBar: ($, { x: atX, y: atY }) =>
      $.run(TakeWindowHold.make({ kind: "Move", sides: noneSides, px: atX, py: atY })),
    PressedGrip: ($, { sides, x: atX, y: atY }) =>
      $.run(TakeWindowHold.make({ kind: "Resize", sides, px: atX, py: atY })),
    DraggedPointer: ($, { x: atX, y: atY }) => dragged($, atX, atY),
    ReleasedPointer: ($) => $.evolve({ hold: null }),
    ResizedDesktop: ($) => $.evolve({ frame: null, before: null }),
    TickedClock: ($, { now }) => {
      const working = $.model.working;
      if (working === null) return $.model;
      return $.evolve({ now, working: { ...working, since: working.since ?? now } });
    },
    TickedWriting: ($, { now }) => {
      const model = $.model;
      if (!isWriting(model)) return model;
      const last = model.entries.at(-1);
      if (last === undefined || !Entry.is("Turn")(last)) return model;
      const began = model.began ?? now;
      const shown = Math.round(((now - began) / 1000) * charactersPerSecond);
      const total = answerLength(runAt(last.run));
      const stage = shown < total ? Stage.Writing({ shown }) : Stage.Done();
      return $.evolve({
        began,
        working: shown < total ? model.working : null,
        entries: [
          ...model.entries.slice(0, -1),
          Entry.Turn({ question: last.question, run: last.run, stage }),
        ],
      });
    },
    CompletedTakeWindowHold: ($, { hold, frame }) =>
      $.evolve({ hold, frame: (current) => frame ?? current }),
    CompletedZoomWindow: ($, { frame, before }) =>
      frame === null || before === null ? $.model : $.evolve({ frame, before }),
    CompletedWaitBeforeThinking: ($) => {
      const model = $.model;
      const last = model.entries.at(-1);
      if (last === undefined || !Entry.is("Turn")(last)) return model;
      const run = runAt(last.run);
      return $.evolve({
        entries: [
          ...model.entries.slice(0, -1),
          Entry.Turn({
            question: last.question,
            run: last.run,
            stage: Stage.Thinking(),
          }),
        ],
        working:
          model.working === null
            ? null
            : {
                ...model.working,
                label: run.thought === null ? "Waiting for the model" : "Thinking",
              },
      }).run(WaitBeforeWriting.make());
    },
    CompletedWaitBeforeWriting: ($) => {
      const model = $.model;
      const last = model.entries.at(-1);
      if (last === undefined || !Entry.is("Turn")(last)) return model;
      return $.evolve({
        began: null,
        entries: [
          ...model.entries.slice(0, -1),
          Entry.Turn({
            question: last.question,
            run: last.run,
            stage: Stage.Writing({ shown: 0 }),
          }),
        ],
        working: model.working === null ? null : { ...model.working, label: "Writing" },
      });
    },
  },
  subscriptions: ({ model }) => [
    TrackSelection,
    model.working !== null && tickClock,
    isWriting(model) && tickWriting,
  ],
  view: (h, model) => {
    const { fill, wallpaper } = h.props;
    const pane = h.div.ref(Pane).class(x(styles.pane, model.frame !== null && styles.placed));
    const placed =
      model.frame === null
        ? pane
        : pane.style({
            left: `${model.frame.x}px`,
            top: `${model.frame.y}px`,
            width: `${model.frame.w}px`,
            height: `${model.frame.h}px`,
          });
    return h.div
      .ref(Desktop)
      .class(x(styles.desktop, fill && styles.fill))
      .onMount(TrackDesktopSize())
      .children(
        h.img.class(x(styles.wallpaper)).attrs({
          src: wallpaper.src,
          srcset: wallpaper.srcset,
          sizes: wallpaper.sizes,
          alt: "",
          decoding: "async",
        }),
        placed
          .on("pointermove", ({ x: atX, y: atY }) =>
            TerminalMessage.DraggedPointer({ x: atX, y: atY }),
          )
          .on("pointerup", () => TerminalMessage.ReleasedPointer())
          .on("pointercancel", () => TerminalMessage.ReleasedPointer())
          .children(
            Shell(h, model),
            handles.map(([name, sides]) =>
              h.div
                .key(name)
                .class(x(styles.handle, styles[name]))
                .attr("aria-hidden", "true")
                .on(
                  "pointerdown",
                  ({ x: atX, y: atY, button }) =>
                    button === 0
                      ? TerminalMessage.PressedGrip({ sides, x: atX, y: atY })
                      : undefined,
                  { preventDefault: true, capturePointer: true },
                ),
            ),
          ),
      );
  },
});

/** The component the page uses: it provides its own Commands. */
export const Terminal = TerminalNoDeps.pipe(
  Component.provide(TakeWindowHold.layer),
  Component.provide(ZoomWindow.layer),
  Component.provide(WaitBeforeThinking.layer),
  Component.provide(WaitBeforeWriting.layer),
);

const small = "@container (max-width: 560px)";

const styles = stylex.create({
  desktop: {
    position: "relative",
    width: "100%",
    minWidth: 0,
    aspectRatio: "4 / 3",
    overflow: "hidden",
    containerType: "size",
    backgroundColor: colors.bg,
    // The banner's frame: the hairline of the homepage table's rows, drawn over the artwork.
    "::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      boxShadow: `inset 0 0 0 1px ${colors.hairline}`,
      pointerEvents: "none",
    },
  },
  // Fills the case pages' banner window on desktop (`styles.window` in markdown.tsx).
  fill: { height: { default: null, [media.desktop]: "100%" } },
  wallpaper: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    objectFit: "cover",
    userSelect: "none",
    pointerEvents: "none",
  },
  // The window: centred by its margins until dragged, then where the reader left it. No
  // transform: a half-pixel translate over a backdrop filter blurs the text.
  pane: {
    position: "absolute",
    inset: 0,
    margin: "auto",
    width: { default: "min(72cqw, 760px)", [small]: "88cqw" },
    height: { default: "min(72cqh, 560px)", [small]: "82cqh" },
    touchAction: "none",
  },
  placed: { inset: "auto", margin: 0 },
  /*
   * Liquid glass: the wallpaper comes through, blurred and a little more saturated, under the
   * glass tint (`colors.glass`). The rim is light caught on the edge of the glass, brightest at
   * the top, and a glare fades down from the top edge, both in `colors.glint`. The shadow is deep
   * and soft (`colors.shadow`): the one lifted surface on the site. The corner is a macOS
   * window's, not `space.radius`: the window imitates macOS, as its lights do.
   */
  shell: {
    position: "relative",
    width: "100%",
    height: "100%",
    minWidth: 0,
    display: "grid",
    gridTemplateRows: "auto minmax(0, 1fr) auto",
    gridTemplateColumns: "minmax(0, 1fr)",
    overflow: "hidden",
    borderRadius: "18px",
    backgroundColor: colors.glass,
    backdropFilter: "blur(36px) saturate(1.5)",
    boxShadow: [
      `inset 0 0 0 1px color-mix(in oklch, ${colors.glint} 22%, transparent)`,
      `inset 0 1px 0 color-mix(in oklch, ${colors.glint} 34%, transparent)`,
      `0 0 0 0.5px color-mix(in oklch, ${colors.shadow} 35%, transparent)`,
      `0 2px 6px color-mix(in oklch, ${colors.shadow} 18%, transparent)`,
      `0 40px 90px -20px color-mix(in oklch, ${colors.shadow} 60%, transparent)`,
    ].join(", "),
    color: colors.primary,
    fontSize: { default: "13px", [small]: "10px" },
    lineHeight: 1.35,
    WebkitTextSizeAdjust: "100%",
    "::before": {
      content: "",
      position: "absolute",
      inset: 0,
      borderRadius: "inherit",
      pointerEvents: "none",
      backgroundImage: `linear-gradient(180deg, color-mix(in oklch, ${colors.glint} 14%, transparent), transparent 38%), radial-gradient(120% 60% at 0% 0%, color-mix(in oklch, ${colors.glint} 10%, transparent), transparent 60%)`,
    },
  },
  titlebar: {
    position: "relative",
    height: { default: "34px", [small]: "28px" },
    display: "flex",
    alignItems: "center",
    gap: "10px",
    paddingLeft: { default: "14px", [small]: "10px" },
    cursor: "grab",
    userSelect: "none",
  },
  lights: {
    display: "flex",
    gap: { default: "9px", [small]: "7px" },
  },
  // Shading after the lights of macOS 26: a top-to-bottom gradient, a glow low inside, a thin
  // edge, and a darker rim on the sides only (the conic mask hides it at the top and bottom).
  // A press brightens and swells the light at once, with no transition: nothing on the page
  // animates toward the pointer (`motion`).
  light: {
    position: "relative",
    width: { default: "13px", [small]: "11px" },
    height: { default: "13px", [small]: "11px" },
    borderRadius: "50%",
    cursor: "default",
    transform: { default: "scale(1)", ":active": "scale(1.12)" },
    filter: { default: "brightness(1) saturate(1)", ":active": "brightness(1.2) saturate(1.1)" },
    "::after": {
      content: "",
      position: "absolute",
      inset: 0,
      borderRadius: "50%",
      maskImage:
        "conic-gradient(transparent 20deg, #000 90deg, transparent 160deg, transparent 200deg, #000 270deg, transparent 340deg)",
    },
  },
  red: {
    color: "#8a0000",
    backgroundImage:
      "radial-gradient(60% 46% at 50% 86%, #f5837c 0%, #f5837c 30%, transparent 100%), linear-gradient(to bottom, #f65449 0%, #f05c56 55%, #f16862 100%)",
    boxShadow:
      "inset 0 0 0 0.5px rgb(140 20 15 / 0.2), inset 0 0.75px 0 rgb(255 255 255 / 0.3), inset 0 -0.75px 0 rgb(255 255 255 / 0.16)",
    "::after": { boxShadow: "inset 0 0 0 0.75px rgb(175 20 15 / 0.7)" },
  },
  yellow: {
    color: "#a83000",
    backgroundImage:
      "radial-gradient(60% 46% at 50% 86%, #ffd95a 0%, #ffd95a 30%, transparent 100%), linear-gradient(to bottom, #fbb300 0%, #fbc000 55%, #fece32 100%)",
    boxShadow:
      "inset 0 0 0 0.5px rgb(150 95 0 / 0.2), inset 0 0.75px 0 rgb(255 255 255 / 0.3), inset 0 -0.75px 0 rgb(255 255 255 / 0.16)",
    "::after": { boxShadow: "inset 0 0 0 0.75px rgb(160 90 0 / 0.75)" },
  },
  green: {
    color: "#005300",
    backgroundImage:
      "radial-gradient(60% 46% at 50% 86%, #6fd95c 0%, #6fd95c 30%, transparent 100%), linear-gradient(to bottom, #00be00 0%, #33bf00 55%, #52c43c 100%)",
    boxShadow:
      "inset 0 0 0 0.5px rgb(0 90 0 / 0.2), inset 0 0.75px 0 rgb(255 255 255 / 0.3), inset 0 -0.75px 0 rgb(255 255 255 / 0.16)",
    "::after": { boxShadow: "inset 0 0 0 0.75px rgb(25 105 5 / 0.7)" },
  },
  // Over the lights, their glyphs show at once and fade on leaving (`ui.respond`); `shown` holds
  // the entry at 0s, since the hover is the lights group's, not the glyph's own.
  glyph: {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    opacity: 0,
  },
  shown: { opacity: 1, transitionDuration: "0s" },
  // Invisible grips on the window's edges and corners, a little outside the glass.
  handle: { position: "absolute", zIndex: 1, touchAction: "none" },
  n: { top: "-4px", left: "14px", right: "14px", height: "8px", cursor: "ns-resize" },
  s: { bottom: "-4px", left: "14px", right: "14px", height: "8px", cursor: "ns-resize" },
  w: { left: "-4px", top: "14px", bottom: "14px", width: "8px", cursor: "ew-resize" },
  e: { right: "-4px", top: "14px", bottom: "14px", width: "8px", cursor: "ew-resize" },
  nw: { top: "-4px", left: "-4px", width: "18px", height: "18px", cursor: "nwse-resize" },
  ne: { top: "-4px", right: "-4px", width: "18px", height: "18px", cursor: "nesw-resize" },
  se: {
    bottom: "-4px",
    right: "-4px",
    width: "18px",
    height: "18px",
    cursor: "nwse-resize",
  },
  sw: {
    bottom: "-4px",
    left: "-4px",
    width: "18px",
    height: "18px",
    cursor: "nesw-resize",
  },
  option: { cursor: "default" },
  title: {
    fontSize: { default: "12px", [small]: "10px" },
    fontWeight: typeScale.emphasisWeight,
    color: colors.terminalMuted,
    whiteSpace: "pre",
  },
  // Short transcripts sit at the bottom, as in a terminal; long ones scroll.
  log: {
    position: "relative",
    minHeight: 0,
    paddingTop: 0,
    display: "flex",
    flexDirection: "column",
    overflowY: "auto",
    overscrollBehavior: "contain",
    scrollbarWidth: "none",
    paddingInline: { default: "2ch", [small]: "1.5ch" },
  },
  bottom: {
    position: "relative",
    paddingInline: { default: "2ch", [small]: "1.5ch" },
    paddingBottom: "1lh",
  },
  transcript: { marginTop: "auto" },
  line: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "break-word" },
  cite: {
    display: "inline",
    cursor: "pointer",
    textDecorationLine: { default: null, ":hover": "underline" },
    outline: { default: null, ":focus-visible": `1px solid ${colors.secondary}` },
  },
  blank: { height: "1lh" },
  asked: { color: colors.primary },
  answer: { paddingLeft: "1ch" },
  item: { display: "grid", gridTemplateColumns: "2ch minmax(0, 1fr)" },
  passage: { paddingLeft: "4ch" },
  // Emphasis is color: the face ships weight 400 only, so a bolder weight would be synthesized.
  strong: { color: colors.primary, fontWeight: typeScale.textWeight },
  accent: { color: colors.primary },
  dim: { color: colors.terminalMuted },
  code: { color: colors.secondary },
  // Working label: a shine sweeps through the text (after AICSS's Thinking State, MIT). With
  // reduced motion it rests on its last frame, the label in one color.
  shine: {
    color: "transparent",
    backgroundImage: `linear-gradient(90deg, ${colors.secondary} 0%, ${colors.secondary} 30%, ${colors.terminalMuted} 45%, ${colors.terminalMuted} 55%, ${colors.secondary} 70%, ${colors.secondary} 100%)`,
    backgroundSize: "300% 100%",
    backgroundPosition: "0% 0",
    backgroundClip: "text",
    animationName: {
      default: null,
      [media.motion]: stylex.keyframes({
        "0%, 18%": { backgroundPosition: "100% 0" },
        "82%, 100%": { backgroundPosition: "0% 0" },
      }),
    },
    animationDuration: "2.25s",
    animationTimingFunction: "ease",
    animationIterationCount: "infinite",
  },
  // The block caret after the text being written (after AICSS's Streaming Text, MIT).
  caret: {
    display: "inline-block",
    width: "1ch",
    height: "1.05em",
    marginLeft: "1ch",
    verticalAlign: "text-bottom",
    backgroundColor: colors.primary,
  },
  verified: { color: colors.primary },
  unquoted: { color: colors.secondary },
  failed: { color: colors.terminalMuted, textDecorationLine: "line-through" },
  badid: { color: colors.terminalMuted, textDecorationLine: "line-through" },
  prompt: { display: "flex", whiteSpace: "pre", overflow: "hidden" },
  // Phones zoom into text fields under 16px: the field is set at 16px and scaled back down.
  input: {
    flex: 1,
    minWidth: 0,
    width: { default: null, [small]: "160%" },
    color: colors.primary,
    caretColor: colors.primary,
    lineHeight: "inherit",
    fontSize: { default: null, [small]: "16px" },
    transform: { default: null, [small]: "scale(0.625)" },
    transformOrigin: "left center",
    outline: "none",
    "::placeholder": { color: colors.terminalMuted, opacity: 1 },
  },
  status: {
    display: "flex",
    justifyContent: "space-between",
    gap: "2ch",
    color: colors.terminalMuted,
    whiteSpace: "pre",
  },
  clip: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" },
  optional: { display: { default: null, [small]: "none" } },
});
