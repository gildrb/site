import * as stylex from "@stylexjs/stylex";
import { Command, Component, Mount, Subscription, UiSchema } from "@effect/ui";
import { Html, HtmlCommand } from "@effect/ui/html";
import { Context, Effect, Layer, Queue, Schema, Stream, type Cause } from "effect";
import { type Job, type Pass, Pool } from "./archetypon-pool.ts";
import { FORMATS, isFormat, type Format } from "./archetypon-protocol.ts";
import { colors, media, space, typeScale } from "../tokens.stylex.ts";
import { ui } from "../ui.ts";
import { x } from "../x.ts";

export const ConverterProps = Schema.Struct({ wasm: Schema.String });
export type ConverterProps = typeof ConverterProps.Type;

/**
 * Archetypon in the browser. The engine is the tool's own web build, copied unchanged into
 * `public/tools/archetypon/`: module workers that run `archetypon.wasm` on the files they are
 * sent, a few at once (`archetypon-pool.ts`). Nothing leaves the device.
 */
const engine = "/tools/archetypon/worker.js";

const labels: Record<Format, string> = {
  svg: "SVG",
  pdf: "PDF",
  png: "PNG",
  webp: "WebP",
  jpeg: "JPEG",
  ico: "ICO",
};

/** The engine's exit code for an SVG with text but no fonts to set it in. */
const noFonts = 2;
/** The raster sizes, in pixels: every PNG, WebP and JPEG export has all of them. */
const rasterSizes = [16, 32, 48, 64, 128, 256, 512, 1024, 2048, 4096] as const;
const rasterRange = `${rasterSizes[0]}–${rasterSizes[rasterSizes.length - 1]} px`;
/**
 * What each format's file is made of, as the engine makes it (archetypon `lib.rs`): SVG and PDF
 * stay vector; PNG, WebP and JPEG take every raster size; ICO always packs 16, 32 and 48.
 */
const sizeText: Record<Format, string> = {
  svg: "Vector",
  pdf: "Vector",
  png: rasterRange,
  webp: rasterRange,
  jpeg: rasterRange,
  ico: "16, 32, 48",
};
/** What fills behind the artwork of a raster format or the ICO. */
type Background = "transparent" | "white" | "black";
const BackgroundSchema = Schema.Literals(["transparent", "white", "black"]);
const fills: Record<Background, string> = { transparent: "", white: "#ffffff", black: "#000000" };
const backgroundLabels: Record<Background, string> = {
  transparent: "Transparent",
  white: "White",
  black: "Black",
};
/** The formats with a background; SVG and PDF stay vector. */
const FILLED = ["png", "webp", "jpeg", "ico"] as const;
type Filled = (typeof FILLED)[number];
const FilledSchema = Schema.Literals(FILLED);
const isFilled = (format: Format): format is Filled =>
  format === "png" || format === "webp" || format === "jpeg" || format === "ico";
/**
 * What a click on a format's background steps to. JPEG has no transparency, so it only switches
 * between white and black.
 */
function nextBackground(format: Filled, background: Background): Background {
  if (format === "jpeg") return background === "black" ? "white" : "black";
  return background === "transparent" ? "white" : background === "white" ? "black" : "transparent";
}
const startBackgrounds: Readonly<Record<Filled, Background>> = {
  png: "transparent",
  webp: "transparent",
  jpeg: "white",
  ico: "transparent",
};

const FormatSchema = Schema.Literals(FORMATS);
type FormatType = Format;

const Backgrounds = Schema.Struct({
  png: BackgroundSchema,
  webp: BackgroundSchema,
  jpeg: BackgroundSchema,
  ico: BackgroundSchema,
});
type Backgrounds = typeof Backgrounds.Type;

/** The options as picked. */
const Settings = Schema.Struct({
  selected: Schema.Array(FormatSchema),
  backgrounds: Backgrounds,
  quality: Schema.String,
});
type Settings = typeof Settings.Type;

const OutputSchema = Schema.Struct({ path: Schema.String, size: Schema.Number });

const StatusData = Schema.Struct({ text: Schema.String, error: Schema.Boolean });
type StatusData = typeof StatusData.Type;

const DownloadData = Schema.Struct({
  url: Schema.String,
  name: Schema.String,
  bytes: Schema.Number,
});

export const ConverterModel = Schema.Struct({
  /** The staged SVG files' names; the files themselves stay with the engine service. */
  svgs: Schema.Array(Schema.String),
  fonts: Schema.Array(Schema.String),
  selected: Schema.Array(FormatSchema),
  backgrounds: Backgrounds,
  quality: Schema.String,
  /** The settings of the last conversion: once they differ, the options have changed since. */
  applied: Settings,
  results: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      preview: Schema.NullOr(Schema.String),
      size: Schema.NullOr(Schema.String),
      steps: Schema.Array(
        Schema.Struct({
          format: FormatSchema,
          state: Schema.Literals(["pending", "running", "done"]),
        }),
      ),
      files: Schema.Array(OutputSchema),
      error: Schema.NullOr(Schema.String),
    }),
  ),
  fontList: Schema.Array(Schema.Struct({ text: Schema.String, error: Schema.Boolean })),
  status: Schema.NullOr(StatusData),
  download: Schema.NullOr(DownloadData),
  dragging: Schema.Boolean,
  /** How many drag enters are open; counting keeps child elements from flickering the state. */
  dragDepth: Schema.Number,
  /** The stroke across the format toggles: the state the first pressed toggle took. */
  painting: Schema.NullOr(Schema.Struct({ on: Schema.Boolean })),
});
export type ConverterModel = typeof ConverterModel.Type;

export const ConverterMessage = UiSchema.TaggedEnum({
  EnteredTool: {},
  DraggedFilesOver: {},
  DraggedFilesLeft: {},
  DroppedFiles: { files: Schema.Array(Schema.File) },
  PickedFiles: { files: Schema.Array(Schema.File) },
  ClickedChooseFiles: {},
  ClickedClear: {},
  ToggledFormat: { format: FormatSchema, on: Schema.Boolean },
  PressedFormat: { format: FormatSchema, on: Schema.Boolean },
  ClickedFormat: { format: FormatSchema },
  PaintedFormat: { format: FormatSchema, on: Schema.Boolean },
  ReleasedPointer: {},
  ChangedBackground: { format: FilledSchema, background: BackgroundSchema },
  TypedQuality: { value: Schema.String },
  BlurredQuality: {},
  CompletedStashFiles: {
    svgs: Schema.Array(Schema.String),
    fonts: Schema.Array(Schema.String),
    ignored: Schema.Array(Schema.String),
  },
  CompletedWaitBeforeReconvert: {},
  UpdatedPreview: { index: Schema.Number, url: Schema.NullOr(Schema.String) },
  OpenedSvg: { index: Schema.Number, size: Schema.String },
  StartedFormat: { index: Schema.Number, format: FormatSchema },
  FinishedFormat: {
    index: Schema.Number,
    format: FormatSchema,
    files: Schema.Array(OutputSchema),
  },
  FailedSvg: { index: Schema.Number, text: Schema.String },
  AddedFont: { text: Schema.String, error: Schema.Boolean },
  ChangedStatus: { text: Schema.String, error: Schema.Boolean },
  SucceededConvert: { download: DownloadData, status: StatusData },
  FailedConvert: { status: StatusData },
});
export type ConverterMessage = typeof ConverterMessage.Type;

const Picker = Html.ref("Archetypon.picker", "input");

function kind(name: string): "svg" | "font" | null {
  if (/\.svgz?$/i.test(name)) return "svg";
  if (/\.(ttf|otf|ttc)$/i.test(name)) return "font";
  return null;
}

const stem = (name: string) => name.replace(/\.svgz?$/i, "");
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

const sizeDigits = (value: number) => value.toFixed(value < 10 ? 1 : 0);

function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  let value = bytes / 1000;
  for (const unit of ["kB", "MB"] as const) {
    if (value < 1000) return `${sizeDigits(value)} ${unit}`;
    value /= 1000;
  }
  return `${sizeDigits(value)} GB`;
}

function mark(
  result: ConverterModel["results"][number],
  format: FormatType,
  state: "pending" | "running" | "done",
): ConverterModel["results"][number] {
  return {
    ...result,
    steps: result.steps.map((step) => (step.format === format ? { format, state } : step)),
  };
}

/** A data URL, which the site's image policy allows (it does not allow `blob:`). */
async function preview(file: File): Promise<string> {
  const svg = /\.svgz$/i.test(file.name)
    ? await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).blob()
    : file;
  const bytes = new Uint8Array(await svg.arrayBuffer());
  let binary = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

/**
 * The engine passes for the options: the formats that share a background, and the options for
 * them. The engine takes its options once, before the first SVG, so each background is its own
 * pass; the pool joins their archives into one.
 */
type Options = { formats: FormatType[]; passes: Pass[] } | { errors: string[] };

function readOptions({ selected, backgrounds, quality }: Settings): Options {
  const chosen = FORMATS.filter((format) => selected.includes(format));
  const errors: string[] = [];
  if (chosen.includes("jpeg") && (quality === "" || Number(quality) < 1)) {
    errors.push("JPEG quality runs from 1% to 100%.");
  }
  if (chosen.length === 0) errors.push("Pick at least one format.");
  if (errors.length > 0) return { errors };
  // Formats grouped by their fill; SVG and PDF have none and join the first pass.
  const groups = new Map<string, FormatType[]>();
  for (const format of chosen) {
    if (!isFilled(format)) continue;
    const fill = fills[backgrounds[format]];
    groups.set(fill, [...(groups.get(fill) ?? []), format]);
  }
  const vector = chosen.filter((format) => !isFilled(format));
  const [firstFill, firstFormats] = [...groups][0] ?? ["", []];
  groups.set(firstFill, [...vector, ...firstFormats]);
  const passes = [...groups].map(([fill, group]) => ({
    formats: group,
    sizes: [...rasterSizes],
    background: fill,
    quality: quality || "100",
  }));
  return { formats: chosen, passes };
}

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") === true;

/** A whole number up to 100, or nothing while it is being typed. */
const cleanQuality = (text: string) => {
  const digits = text.replace(/\D/g, "").slice(0, 3);
  return digits === "" ? "" : String(Math.min(Number(digits), 100));
};

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Whether two settings snapshots pick the same options, whatever their order. */
const sameSettings = (a: Settings, b: Settings): boolean =>
  a.quality === b.quality &&
  FORMATS.every((format) => a.selected.includes(format) === b.selected.includes(format)) &&
  FILLED.every((format) => a.backgrounds[format] === b.backgrounds[format]);

const settingsOf = (model: ConverterModel): Settings => ({
  selected: model.selected,
  backgrounds: model.backgrounds,
  quality: model.quality,
});

const needsReconvert = (model: ConverterModel): boolean =>
  model.svgs.length > 0 && !sameSettings(model.applied, settingsOf(model));

/**
 * The staged files and the warm workers, one per Converter instance: the Model holds only the
 * files' names, and the service holds the `File`s and the pool, disposing both when it closes.
 */
export type EngineApi = {
  /** The pool of workers, made on first use. */
  readonly pool: Effect.Effect<Pool>;
  readonly svgs: Effect.Effect<ReadonlyArray<File>>;
  readonly fonts: Effect.Effect<ReadonlyArray<File>>;
  /** Stages the picked files by kind, replacing files of the same name. */
  readonly take: (
    picked: ReadonlyArray<File>,
  ) => Effect.Effect<{ svgs: string[]; fonts: string[]; ignored: string[] }>;
  readonly forget: Effect.Effect<void>;
  readonly warm: Effect.Effect<void>;
  /** Warms once the page has gone idle; returns the function that calls it off. */
  readonly warmWhenIdle: Effect.Effect<() => void>;
  readonly cancel: Effect.Effect<void>;
  /** Adopts a download's URL, freeing the one it replaces. */
  readonly keepDownload: (url: string) => Effect.Effect<void>;
};

export class Engine extends Context.Service<Engine, EngineApi>()("archetypon/Engine") {
  static readonly layer = (wasm: string): Layer.Layer<Engine> =>
    Layer.effect(
      Engine,
      Effect.gen(function* () {
        let svgs: File[] = [];
        let fonts: File[] = [];
        let pool: Pool | null = null;
        let download: string | null = null;
        let stopIdle: (() => void) | null = null;
        const workers = () => {
          if (pool === null) pool = new Pool(engine, wasm);
          return pool;
        };
        const staged: EngineApi = {
          pool: Effect.sync(workers),
          svgs: Effect.sync(() => svgs),
          fonts: Effect.sync(() => fonts),
          take: (picked) =>
            Effect.sync(() => {
              const ignored: string[] = [];
              for (const file of picked) {
                const type = kind(file.name);
                if (type === "svg") svgs = upsert(svgs, file);
                else if (type === "font") fonts = upsert(fonts, file);
                else ignored.push(file.name);
              }
              return {
                svgs: svgs.map((file) => file.name),
                fonts: fonts.map((file) => file.name),
                ignored,
              };
            }),
          forget: Effect.sync(() => {
            svgs = [];
            fonts = [];
          }),
          warm: Effect.sync(() => workers().warm()),
          warmWhenIdle: Effect.sync(() => {
            stopIdle = workers().warmWhenIdle();
            return stopIdle;
          }),
          cancel: Effect.sync(() => pool?.cancel()),
          keepDownload: (url) =>
            Effect.sync(() => {
              if (download !== null) URL.revokeObjectURL(download);
              download = url;
            }),
        };
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            stopIdle?.();
            pool?.dispose();
            if (download !== null) URL.revokeObjectURL(download);
          }),
        );
        return staged;
      }),
    );
}

/** Replaces a file of the same name, so dropping an edited file again updates it. */
function upsert(list: readonly File[], file: File): File[] {
  return [...list.filter((item) => item.name !== file.name), file];
}

/** Stages the picked files with the engine service and answers with their names. */
export class StashFiles extends Command.Service<StashFiles>()("archetypon/StashFiles", {
  args: { files: Schema.Array(Schema.File) },
  success: ConverterMessage,
  mode: "switch",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const staged = yield* Engine;
      return ({ files }) =>
        Effect.map(staged.take(files), (taken) =>
          ConverterMessage.CompletedStashFiles({
            svgs: taken.svgs,
            fonts: taken.fonts,
            ignored: taken.ignored,
          }),
        );
    }),
  );
}

/**
 * Runs the staged files through the engine's workers, reporting each step as it happens. A
 * newer run or the component's end stops it, and the workers with it.
 */
export class Convert extends Command.Service<Convert>()("archetypon/Convert", {
  args: { settings: Settings, note: Schema.String },
  success: ConverterMessage,
  mode: "switch",
  stream: true,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const staged = yield* Engine;
      return ({ settings, note }) =>
        Stream.callback<ConverterMessage>((queue) =>
          Effect.promise(() => runJob(staged, queue, settings, note)).pipe(
            Effect.ensuring(staged.cancel),
          ),
        );
    }),
  );
}

/** The engine's workers, started as soon as they may be needed. */
export class WarmEngine extends Command.Service<WarmEngine>()("archetypon/WarmEngine", {
  mode: "switch",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const staged = yield* Engine;
      return () => staged.warm;
    }),
  );
}

/** Stops the running conversion and forgets the staged files. */
export class StopConversion extends Command.Service<StopConversion>()("archetypon/StopConversion", {
  mode: "switch",
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const staged = yield* Engine;
      return () => Effect.flatMap(staged.cancel, () => staged.forget);
    }),
  );
}

/** Applies changed options to the staged files, after a short pause in typing. */
export class WaitBeforeReconvert extends Command.Service<WaitBeforeReconvert>()(
  "archetypon/WaitBeforeReconvert",
  { success: ConverterMessage, mode: "switch" },
) {
  static readonly layer = this.toLayer(() =>
    Effect.sleep("400 millis").pipe(Effect.as(ConverterMessage.CompletedWaitBeforeReconvert())),
  );
}

/**
 * Runs a job on the engine's workers and reports what they say; the pool joins the archives. An
 * SVG counts as converted when every pass converted it.
 */
const runJob = async (
  staged: EngineApi,
  queue: Queue.Queue<ConverterMessage, Cause.Done>,
  settings: Settings,
  note: string,
): Promise<void> => {
  const failures = new Set<string>();
  const converted = new Map<number, number>();
  const fail = (text: string) =>
    Queue.offerUnsafe(queue, ConverterMessage.ChangedStatus({ text, error: true }));

  const [files, fontFiles] = await Effect.runPromise(
    Effect.all([staged.svgs, staged.fonts], { discard: false }),
  );

  let inputs: readonly [Job["svgs"], Job["fonts"]];
  try {
    inputs = await Promise.all([
      Promise.all(
        files.map(async (file) => ({ stem: stem(file.name), data: await file.arrayBuffer() })),
      ),
      Promise.all(
        fontFiles.map(async (file) => ({ name: file.name, data: await file.arrayBuffer() })),
      ),
    ]);
  } catch (error) {
    fail(`The files could not be read: ${reason(error)}`);
    return;
  }
  const [svgs, fonts] = inputs;

  for (const [index, file] of files.entries()) {
    preview(file).then(
      (url) => Queue.offerUnsafe(queue, ConverterMessage.UpdatedPreview({ index, url })),
      () => Queue.offerUnsafe(queue, ConverterMessage.UpdatedPreview({ index, url: null })),
    );
  }

  const options = readOptions(settings);
  if ("errors" in options) {
    fail(options.errors.join(" "));
    return;
  }

  const outcome = await Effect.runPromise(
    Effect.flatMap(staged.pool, (pool) =>
      Effect.promise(() =>
        pool.convert({ svgs, fonts, passes: options.passes }, (message) => {
          switch (message.type) {
            case "font":
              Queue.offerUnsafe(
                queue,
                ConverterMessage.AddedFont({
                  text: message.families.join(", ") || message.name,
                  error: false,
                }),
              );
              return;
            case "font-error":
              failures.add(`${message.name}: ${message.message}`);
              Queue.offerUnsafe(
                queue,
                ConverterMessage.AddedFont({
                  text: `${message.name}: ${message.message}`,
                  error: true,
                }),
              );
              return;
            case "open": {
              Queue.offerUnsafe(
                queue,
                ConverterMessage.OpenedSvg({
                  index: message.index,
                  size: `${message.width} × ${message.height}`,
                }),
              );
              return;
            }
            case "step":
              Queue.offerUnsafe(
                queue,
                ConverterMessage.StartedFormat({ index: message.index, format: message.format }),
              );
              return;
            case "stepped":
              Queue.offerUnsafe(
                queue,
                ConverterMessage.FinishedFormat({
                  index: message.index,
                  format: message.format,
                  files: message.files,
                }),
              );
              return;
            case "converted":
              converted.set(message.index, (converted.get(message.index) ?? 0) + 1);
              return;
            case "failed": {
              const name = files[message.index]?.name ?? "An SVG";
              const text =
                message.code === noFonts
                  ? `${name} has text but no fonts. Drop the .ttf, .otf or .ttc files it uses, or convert its text to outlines.`
                  : message.message;
              failures.add(`${name}: ${text}`);
              Queue.offerUnsafe(queue, ConverterMessage.FailedSvg({ index: message.index, text }));
              return;
            }
          }
        }),
      ),
    ),
  );

  switch (outcome.type) {
    case "done": {
      const { zip } = outcome;
      if (zip === null) {
        fail("Nothing was converted. The problems are listed below.");
        return;
      }
      const done = [...converted.values()].filter(
        (times) => times === options.passes.length,
      ).length;
      const first = files[0];
      const name = files.length === 1 && first ? `${stem(first.name)}.zip` : "archetypon.zip";
      const url = URL.createObjectURL(new Blob([zip], { type: "application/zip" }));
      Queue.offerUnsafe(
        queue,
        ConverterMessage.SucceededConvert({
          download: { url, name, bytes: zip.byteLength },
          status: {
            text: `Converted ${done} of ${count(files.length, "SVG")} in ${(outcome.ms / 1000).toFixed(1)} s.${
              failures.size === 0 ? "" : ` ${count(failures.size, "problem")} below.`
            }${note}`,
            error: failures.size > 0,
          },
        }),
      );
      return;
    }
    case "failed":
      fail(`Conversion failed: ${outcome.message}`);
      return;
    case "crashed":
      fail(`The converter could not start: ${outcome.message}.`);
      return;
    case "cancelled":
      return;
  }
};

/** Warms the engine once the page has gone idle, off its critical path. */
const WarmWhenIdle = Mount.make("WarmEngineWhenIdle", {}, () =>
  Effect.flatMap(Engine, (staged) =>
    Effect.acquireRelease(staged.warmWhenIdle, (stop) => Effect.sync(() => stop())),
  ).pipe(Effect.as(Component.noop)),
);

// The whole page takes drops; the listeners run whether or not a conversion is on.
const dragListeners: Subscription.Subscription<ConverterMessage>[] = [
  Subscription.make(
    "drag-enter",
    Stream.suspend(() =>
      Stream.fromEventListener<DragEvent>(window, "dragenter").pipe(
        Stream.filter(hasFiles),
        Stream.map((event) => {
          event.preventDefault();
          return ConverterMessage.DraggedFilesOver();
        }),
      ),
    ),
  ),
  Subscription.make(
    "drag-over",
    Stream.suspend(() =>
      Stream.fromEventListener<DragEvent>(window, "dragover").pipe(
        Stream.filter(hasFiles),
        Stream.tap((event) =>
          Effect.sync(() => {
            event.preventDefault();
            if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
          }),
        ),
        Stream.drain,
      ),
    ),
  ),
  Subscription.make(
    "drag-leave",
    Stream.suspend(() =>
      Stream.fromEventListener<DragEvent>(window, "dragleave").pipe(
        Stream.filter(hasFiles),
        Stream.map(() => ConverterMessage.DraggedFilesLeft()),
      ),
    ),
  ),
  Subscription.make(
    "drop",
    Stream.suspend(() =>
      Stream.fromEventListener<DragEvent>(window, "drop").pipe(
        Stream.filter(hasFiles),
        Stream.map((event) => {
          event.preventDefault();
          return ConverterMessage.DroppedFiles({
            files: [...(event.dataTransfer?.files ?? [])],
          });
        }),
      ),
    ),
  ),
];

/** Paints the format under the pointer while a stroke across the toggles is open. */
const paintAt = (stroke: boolean): Subscription.Subscription<ConverterMessage> =>
  Subscription.make("format-painting", stroke, (held) =>
    Stream.suspend(() =>
      Stream.fromEventListener<PointerEvent>(window, "pointermove").pipe(
        Stream.map((event): ConverterMessage | undefined => {
          const target = document.elementFromPoint(event.clientX, event.clientY);
          const format = target?.closest<HTMLElement>("[data-toggle]")?.dataset.toggle;
          return isFormat(format)
            ? ConverterMessage.PaintedFormat({ format, on: held })
            : undefined;
        }),
        Stream.filter((message): message is ConverterMessage => message !== undefined),
      ),
    ),
  );

const endPaint: Subscription.Subscription<ConverterMessage> = Subscription.make(
  "paint-end",
  Stream.suspend(() =>
    Stream.fromEventListener<PointerEvent>(window, "pointerup").pipe(
      Stream.as(ConverterMessage.ReleasedPointer()),
    ),
  ),
);

const cancelPaint: Subscription.Subscription<ConverterMessage> = Subscription.make(
  "paint-cancel",
  Stream.suspend(() =>
    Stream.fromEventListener<PointerEvent>(window, "pointercancel").pipe(
      Stream.as(ConverterMessage.ReleasedPointer()),
    ),
  ),
);

type Update = Component.Update<ConverterModel, ConverterMessage, never, ConverterProps>;

/** Replaces the whole Model with `next`, re-converting when the options have changed since. */
const reconverted = ($: Update, next: ConverterModel) =>
  needsReconvert(next) ? $.set(next).run(WaitBeforeReconvert.make()) : $.set(next);

const painted = (model: ConverterModel, format: FormatType, on: boolean): ConverterModel => {
  if (model.selected.includes(format) === on) return model;
  return {
    ...model,
    selected: on
      ? [...model.selected, format]
      : model.selected.filter((picked) => picked !== format),
  };
};

/** Starts a conversion of the staged files, or says why the options do not convert. */
const startConvert = ($: Update, model: ConverterModel, note: string) => {
  const settings = settingsOf(model);
  const options = readOptions(settings);
  if ("errors" in options) {
    return $.set({
      ...model,
      applied: settings,
      status: { text: options.errors.join(" "), error: true },
    });
  }
  return $.set({
    ...model,
    applied: settings,
    download: null,
    fontList: [],
    results: model.svgs.map((name) => ({
      name,
      preview: null,
      size: null,
      steps: options.formats.map((format) => ({ format, state: "pending" as const })),
      files: [],
      error: null,
    })),
    status: { text: `Converting ${count(model.svgs.length, "SVG")}…${note}`, error: false },
  }).run(Convert.make({ settings, note }));
};

/**
 * Archetypon in the browser: the SVG to PNG, WebP, JPEG, ICO and PDF converter. Files dropped
 * anywhere on the page are staged and converted at once by the tool's own web build; the
 * options re-convert them as they change, after a short pause in typing.
 */
export const ConverterNoDeps = Html.component({
  name: "Converter",
  props: ConverterProps,
  model: ConverterModel,
  message: ConverterMessage,
}).make({
  init: () => ({
    svgs: [],
    fonts: [],
    selected: [...FORMATS],
    backgrounds: { ...startBackgrounds },
    quality: "100",
    applied: { selected: [...FORMATS], backgrounds: { ...startBackgrounds }, quality: "100" },
    results: [],
    fontList: [],
    status: null,
    download: null,
    dragging: false,
    dragDepth: 0,
    painting: null,
  }),
  update: {
    EnteredTool: ($) => $.run(WarmEngine.make()),
    DraggedFilesOver: ($) =>
      $.evolve({ dragDepth: $.model.dragDepth + 1, dragging: true }).run(WarmEngine.make()),
    DraggedFilesLeft: ($) =>
      $.evolve({
        dragDepth: Math.max(0, $.model.dragDepth - 1),
        dragging: $.model.dragDepth - 1 > 0,
      }),
    DroppedFiles: ($, { files }) =>
      $.evolve({ dragDepth: 0, dragging: false }).run(StashFiles.make({ files })),
    PickedFiles: ($, { files }) => $.run(StashFiles.make({ files })),
    ClickedChooseFiles: ($) => $.run(HtmlCommand.showPicker(Picker, () => Component.noop)),
    ClickedClear: ($) =>
      $.evolve({
        svgs: [],
        fonts: [],
        results: [],
        fontList: [],
        download: null,
        status: null,
      })
        .run(Command.interrupt(Convert))
        .run(StopConversion.make()),
    ToggledFormat: ($, { format, on }) => reconverted($, painted($.model, format, on)),
    PressedFormat: ($, { format, on }) =>
      reconverted($, { ...painted($.model, format, on), painting: { on } }),
    ClickedFormat: ($, { format }) =>
      reconverted($, painted($.model, format, !$.model.selected.includes(format))),
    PaintedFormat: ($, { format, on }) => $.set(painted($.model, format, on)),
    ReleasedPointer: ($) => $.evolve({ painting: null }),
    ChangedBackground: ($, { format, background }) =>
      reconverted($, {
        ...$.model,
        backgrounds: { ...$.model.backgrounds, [format]: background },
      }),
    TypedQuality: ($, { value }) => reconverted($, { ...$.model, quality: cleanQuality(value) }),
    BlurredQuality: ($) =>
      $.model.quality === "" || $.model.quality === "0"
        ? reconverted($, { ...$.model, quality: "100" })
        : $.model,
    CompletedStashFiles: ($, { svgs, fonts, ignored }) => {
      const model = { ...$.model, svgs, fonts };
      const skipped = ignored.length > 0 ? ` Skipped ${ignored.join(", ")}.` : "";
      if (svgs.length > 0) return startConvert($, model, skipped);
      if (ignored.length > 0) {
        return $.set({
          ...model,
          status: {
            text: `Skipped ${ignored.join(", ")}: only SVG, SVGZ, TTF, OTF and TTC files work.`,
            error: true,
          },
        });
      }
      if (fonts.length > 0) {
        return $.set({
          ...model,
          status: { text: `${count(fonts.length, "font")} ready. Add an SVG.`, error: false },
        });
      }
      return $.model;
    },
    CompletedWaitBeforeReconvert: ($) =>
      needsReconvert($.model) ? startConvert($, $.model, "") : $.model,
    UpdatedPreview: ($, { index, url }) =>
      $.evolve({
        results: (results) =>
          results.map((result, at) => (at === index ? { ...result, preview: url } : result)),
      }),
    OpenedSvg: ($, { index, size }) =>
      $.evolve({
        results: (results) =>
          results.map((result, at) => (at === index ? { ...result, size } : result)),
      }),
    StartedFormat: ($, { index, format }) =>
      $.evolve({
        results: (results) =>
          results.map((result, at) => (at === index ? mark(result, format, "running") : result)),
      }),
    FinishedFormat: ($, { index, format, files }) =>
      $.evolve({
        results: (results) =>
          results.map((result, at) =>
            at === index
              ? { ...mark(result, format, "done"), files: [...result.files, ...files] }
              : result,
          ),
      }),
    FailedSvg: ($, { index, text }) =>
      $.evolve({
        results: (results) =>
          results.map((result, at) =>
            at === index
              ? {
                  ...result,
                  steps: result.steps.map(({ format }) => ({ format, state: "pending" as const })),
                  files: [],
                  error: text,
                }
              : result,
          ),
      }),
    AddedFont: ($, { text, error }) => $.evolve({ fontList: (list) => [...list, { text, error }] }),
    ChangedStatus: ($, { text, error }) => $.evolve({ status: { text, error } }),
    SucceededConvert: ($, { download, status }) => $.evolve({ download, status }),
    FailedConvert: ($, { status }) => $.evolve({ status }),
  },
  subscriptions: ({ model }) => [
    ...dragListeners,
    ...(model.painting === null ? [] : [paintAt(model.painting.on), endPaint, cancelPaint]),
  ],
  view: (h, model) => {
    const empty = model.svgs.length === 0 && model.fonts.length === 0;
    return h.div
      .class(x(styles.tool))
      .on("mouseenter", () => ConverterMessage.EnteredTool())
      .onMount(WarmWhenIdle())
      .children(
        OptionsPanel(h, model),
        h.div.class(x(styles.actions)).children(
          h.button
            .class(x(ui.reset, ui.quiet, ui.respond, ui.focusRing))
            .attr("data-pick", "")
            .on("click", () => ConverterMessage.ClickedChooseFiles())
            .children("Choose files"),
          model.download !== null &&
            h.a
              .class(x(ui.outbound, ui.respond, ui.focusRing, styles.download))
              .attrs({ href: model.download.url, download: model.download.name })
              .children(`Download ${model.download.name} (${formatBytes(model.download.bytes)})`),
          !empty &&
            h.button
              .class(x(ui.reset, ui.quiet, ui.respond, ui.focusRing))
              .attrs({ type: "button" })
              .on("click", () => ConverterMessage.ClickedClear())
              .children("Clear"),
        ),
        h.input
          .ref(Picker)
          .class(x(ui.srOnly))
          .attrs({
            type: "file",
            multiple: "",
            tabindex: "-1",
            "aria-hidden": "true",
            accept: ".svg,.svgz,.ttf,.otf,.ttc,image/svg+xml",
          })
          .value("")
          .on("change", ({ files }) =>
            files.length > 0 ? ConverterMessage.PickedFiles({ files }) : undefined,
          ),
        h.p
          .class(
            x(styles.status, (model.dragging || model.status?.error === true) && styles.problem),
          )
          .attr("role", "status")
          .children(model.dragging ? "Drop the files to add them." : (model.status?.text ?? "")),
        model.fontList.length > 0 &&
          h.ul
            .class(x(styles.list))
            .attr("aria-label", "Fonts")
            .children(
              model.fontList.map((font, index) =>
                h.li
                  .key(`${index}-${font.text}`)
                  .class(x(styles.meta, font.error && styles.problem))
                  .children(font.text),
              ),
            ),
        model.results.length > 0 && ResultsList(h, model.results),
      );
  },
});

/** The options table: one row per file type, its settings beside it. */
function OptionsPanel(h: Html.H<ConverterMessage>, model: ConverterModel) {
  return h.div
    .class(x(ui.text, styles.panel))
    .attrs({ role: "group", "aria-label": "Options" })
    .children(
      h.div.class(x(styles.options)).children(
        h.div
          .class(x(ui.label, styles.row, styles.header))
          .attr("aria-hidden", "true")
          .children(
            h.span.children("Format"),
            h.span.children("Size"),
            h.span.children("Background"),
            h.span.class(x(styles.end)).children("Quality"),
          ),
        ...FORMATS.map((format, index) => {
          const on = model.selected.includes(format);
          return h.div
            .key(format)
            .class(x(styles.row, index > 0 && styles.divided, !on && styles.off))
            .attrs({ role: "group", "aria-label": labels[format] })
            .children(
              FormatToggle(h, format, on),
              h.span.children(sizeText[format]),
              !isFilled(format)
                ? NoneCell(h)
                : h.button
                    .class(x(ui.reset, ui.quiet, ui.respond, ui.focusRing, styles.setting))
                    .attrs({
                      type: "button",
                      "aria-label": `${labels[format]} background: ${backgroundLabels[model.backgrounds[format]]}`,
                    })
                    .on("click", () =>
                      ConverterMessage.ChangedBackground({
                        format,
                        background: nextBackground(format, model.backgrounds[format]),
                      }),
                    )
                    .children(backgroundLabels[model.backgrounds[format]]),
              format === "jpeg"
                ? QualityCell(h, model)
                : h.span.class(x(styles.end)).children(NoneCell(h)),
            );
        }),
      ),
    );
}

/**
 * One format toggle. Like selecting in Photos: press one toggle and drag across the others to
 * give them all the state the first one took. A finger picks on release (click), so dragging
 * across the table still scrolls the page.
 */
function FormatToggle(h: Html.H<ConverterMessage>, format: FormatType, on: boolean) {
  return h.button
    .class(x(ui.reset, ui.respond, ui.focusRing, styles.toggle, styles.formatName, on && styles.on))
    .attrs({ type: "button", "data-toggle": format, "aria-pressed": String(on) })
    .on(
      "pointerdown",
      ({ button, pointerType }) =>
        button !== 0 || pointerType === "touch"
          ? undefined
          : ConverterMessage.PressedFormat({ format, on: !on }),
      { preventDefault: true },
    )
    .on("click", ({ pointerType }) =>
      pointerType === "touch" || pointerType === ""
        ? ConverterMessage.ClickedFormat({ format })
        : undefined,
    )
    .children(labels[format]);
}

/** A cell that does not apply to the format: a quaternary dash, nothing to fill in. */
function NoneCell(h: Html.H<ConverterMessage>) {
  return h.span
    .class(x(styles.none))
    .children(
      h.span.attr("aria-hidden", "true").children("—"),
      h.span.class(x(ui.srOnly)).children("None"),
    );
}

/** The JPEG quality field over its zero padding, both in three tabular columns. */
function QualityCell(h: Html.H<ConverterMessage>, model: ConverterModel) {
  return h.label.class(x(styles.percent, styles.end)).children(
    h.span.class(x(styles.digits)).children(
      h.span
        .class(x(ui.figures, styles.padding))
        .attr("aria-hidden", "true")
        .children(
          "0".repeat(3 - model.quality.length),
          h.span.class(x(styles.typed)).children(model.quality),
        ),
      h.input
        .class(x(ui.figures, styles.input))
        .attrs({
          inputmode: "numeric",
          maxlength: "3",
          autocomplete: "off",
          spellcheck: "false",
          "aria-label": "JPEG quality, in percent, from 1 to 100",
        })
        .value(model.quality)
        .on("input", ({ value }) => ConverterMessage.TypedQuality({ value }))
        .on("blur", () => ConverterMessage.BlurredQuality()),
    ),
    h.span.attr("aria-hidden", "true").children("%"),
  );
}

function ResultsList(h: Html.H<ConverterMessage>, results: ConverterModel["results"]) {
  return h.ol
    .class(x(styles.list))
    .attr("aria-label", "Results")
    .children(
      results.map((result, index) =>
        h.li
          .key(result.name)
          .class(x(styles.result, index > 0 && styles.divided))
          .children(
            result.preview !== null
              ? h.img.class(x(ui.codeSurface, ui.edge, styles.preview)).attrs({
                  src: result.preview,
                  alt: "",
                  width: "48",
                  height: "48",
                })
              : h.span.class(x(ui.codeSurface, ui.edge, styles.preview)),
            h.div.class(x(styles.body)).children(
              h.p.class(x(styles.name)).children(result.name),
              result.size !== null && h.p.class(x(styles.meta)).children(result.size),
              h.ol
                .class(x(styles.steps))
                .attr("aria-label", "Formats")
                .children(
                  result.steps.map((step) =>
                    h.li
                      .key(`${result.name}-${step.format}`)
                      .class(x(styles[step.state]))
                      .children(
                        labels[step.format],
                        h.span
                          .class(x(ui.srOnly))
                          .children(
                            step.state === "done"
                              ? ", done"
                              : step.state === "running"
                                ? ", running"
                                : "",
                          ),
                      ),
                  ),
                ),
              result.error !== null &&
                h.p.class(x(styles.meta, styles.problem)).children(result.error),
              result.files.length > 0 &&
                h.details.class(x(styles.details)).children(
                  h.summary
                    .class(x(ui.quiet, ui.respond, ui.focusRing, styles.summary))
                    .children(
                      `${count(result.files.length, "file")}, ${formatBytes(
                        result.files.reduce((sum, file) => sum + file.size, 0),
                      )}`,
                    ),
                  h.ul.class(x(styles.files)).children(
                    result.files.map((file) =>
                      h.li
                        .key(file.path)
                        .class(x(styles.file))
                        .children(
                          h.span.class(x(styles.path)).children(file.path),
                          h.span.class(x(ui.figures)).children(formatBytes(file.size)),
                        ),
                    ),
                  ),
                ),
            ),
          ),
      ),
    );
}

/** The component the page uses: it provides its own Commands and its engine service. */
export const Converter = ConverterNoDeps.pipe(
  // The layers that need the engine sit inside the one that builds it.
  Component.provide(StashFiles.layer),
  Component.provide(Convert.layer),
  Component.provide(WarmEngine.layer),
  Component.provide(StopConversion.layer),
  Component.provide(WaitBeforeReconvert.layer),
  Component.provide((props: ConverterProps) => Engine.layer(props.wasm)),
);

const styles = stylex.create({
  tool: { display: "flex", flexDirection: "column", gap: space.sectionGap },
  panel: { display: "flex", flexDirection: "column", gap: space.sectionGap },
  /**
   * The project table's system (`portfolio.tsx`, `row.tsx`) on a settings table's columns
   * (`space.settingsColumns`): a label header over a hairline, then one row per format.
   */
  options: {
    display: "grid",
    gridTemplateColumns: space.settingsColumns,
    columnGap: { default: space.tableGap, [media.mobile]: space.mobileTableGap },
    // The header is a row padding short of a row (its line starts at the top), so the table ends
    // a row padding early; this gives it back and keeps what follows on the baseline grid.
    paddingBottom: { default: space.portfolioRowPadding, [media.mobile]: 0 },
  },
  /** A row on the table's columns and pitch, as the homepage's (`row.tsx`): a line and its padding. */
  row: {
    display: "grid",
    gridColumn: "1 / -1",
    gridTemplateColumns: "subgrid",
    // Centered, as the name is: it fills the row's height to be easy to hit.
    alignItems: "center",
    minHeight: {
      default: `calc(${space.linkLineHeight} + 2 * ${space.portfolioRowPadding})`,
      [media.mobile]: space.touchTarget,
    },
    color: colors.primary,
  },
  /** As the project table's header: labels (`ui.label`) on the text's line, a hairline under. */
  header: {
    alignItems: "baseline",
    minHeight: 0,
    paddingBlock: { default: `0 ${space.portfolioRowPadding}`, [media.mobile]: space.touchInset },
    boxShadow: `inset 0 -1px ${colors.hairline}`,
    // The row's own colour would override the label's.
    color: colors.accent,
  },
  /** A format that is off: its whole row and its dash go to the dimmed rows' quaternary. */
  off: { color: colors.quaternary },
  end: { justifySelf: "end" },
  /** A cell that does not apply to its format: a quaternary dash, nothing to fill in. */
  none: { color: colors.quaternary, userSelect: "none" },
  // White is picked, dark grey is not. Nothing else changes color, hover included, so the
  // color always means one thing.
  toggle: {
    color: colors.tertiary,
    // A finger scrolls the page across the table and picks on release.
    touchAction: "manipulation",
  },
  on: { color: colors.primary },
  /** The format's name, at the project names' weight: the row's switch, as tall as the row. */
  formatName: {
    alignSelf: "stretch",
    justifySelf: "start",
    display: "flex",
    alignItems: "center",
    fontWeight: typeScale.emphasisWeight,
  },
  /** A setting in a row, named by its value; quiet like the other interface links (`ui.quiet`). */
  setting: { justifySelf: "start" },
  percent: {
    display: "flex",
    alignItems: "baseline",
    color: "inherit",
  },
  /** The field over its zero padding; both are set in the same three tabular columns. */
  digits: { position: "relative", display: "inline-block" },
  padding: { color: colors.tertiary, whiteSpace: "pre" },
  typed: { visibility: "hidden" },
  /**
   * Always three tabular digits wide and set flush right, so the % never moves: 98 fills the
   * last two columns and the padding's zero the first.
   */
  input: {
    position: "absolute",
    inset: 0,
    appearance: "none",
    width: "100%",
    textAlign: "right",
    padding: 0,
    borderWidth: 0,
    borderRadius: 0,
    backgroundColor: "transparent",
    color: colors.primary,
    fontFamily: "inherit",
    fontSize: "inherit",
    lineHeight: "inherit",
    fontFeatureSettings: "inherit",
    // Typing shows the caret; the field draws no ring or border around itself.
    outline: "none",
  },
  actions: {
    display: "flex",
    flexWrap: "wrap",
    // The table's gap, as between the option labels and their values.
    columnGap: { default: space.tableGap, [media.mobile]: space.mobileTableGap },
    alignItems: "baseline",
  },
  /** Takes no room until it has something to say; it stays in the page so it is announced. */
  status: {
    margin: 0,
    marginTop: { default: 0, ":empty": `calc(${space.sectionGap} * -1)` },
    color: colors.primary,
    minHeight: { default: space.linkLineHeight, ":empty": 0 },
  },
  problem: { color: colors.primary },
  /** Set like the article links (`markdown.tsx`), with `ui.outbound`. */
  download: {
    width: "fit-content",
    color: { default: colors.primary, ":focus-visible": colors.primary },
  },
  list: { margin: 0, padding: 0, listStyle: "none" },
  /** Two units above and below; the preview is two lines tall, the name and its size beside it. */
  result: {
    display: "grid",
    gridTemplateColumns: `calc(2 * ${space.linkLineHeight}) minmax(0, 1fr)`,
    columnGap: space.tableGap,
    alignItems: "start",
    paddingBlock: `calc(2 * ${space.unit})`,
  },
  divided: { boxShadow: `inset 0 1px ${colors.hairline}` },
  /** On the code surface (`ui.codeSurface`, `ui.edge`), as code is. */
  preview: {
    display: "block",
    width: `calc(2 * ${space.linkLineHeight})`,
    height: `calc(2 * ${space.linkLineHeight})`,
    objectFit: "contain",
  },
  body: { minWidth: 0 },
  name: { margin: 0, color: colors.primary, overflowWrap: "anywhere" },
  meta: { margin: 0, color: colors.primary },
  steps: {
    display: "flex",
    flexWrap: "wrap",
    columnGap: space.tableGap,
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  // The converter's one local state scale, between the ladder's rungs: waiting tertiary, work
  // in progress secondary, finished primary.
  pending: { color: colors.tertiary },
  running: { color: colors.secondary },
  done: { color: colors.primary },
  details: { marginTop: `calc(${space.unit} / 2)` },
  summary: {
    cursor: "pointer",
    listStyle: "none",
    "::-webkit-details-marker": { display: "none" },
  },
  files: {
    margin: `${space.unit} 0 0`,
    padding: 0,
    listStyle: "none",
    fontSize: typeScale.labelSize,
    lineHeight: space.linkLineHeight,
    letterSpacing: typeScale.labelTracking,
  },
  file: {
    display: "flex",
    justifyContent: "space-between",
    columnGap: space.tableGap,
    color: colors.primary,
  },
  path: { minWidth: 0, overflowWrap: "anywhere" },
});
