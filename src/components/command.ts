import { Command, Component, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Effect, Schema } from "effect";
import { announce } from "../announce.ts";
import { colors, fade, media, space, typeScale } from "../tokens.stylex.ts";
import { ui } from "../ui.ts";
import * as stylex from "@stylexjs/stylex";
import { x } from "../x.ts";

export const CommandMessage = UiSchema.TaggedEnum({
  ClickedCopy: {},
  SucceededCopyCommands: {},
  FailedCopyCommands: {},
  CompletedWaitBeforeIdle: {},
});

/** Copies the lines; announces the outcome through the live region. */
export class CopyCommands extends Command.Service<CopyCommands>()("command/CopyCommands", {
  args: { text: Schema.String },
  success: CommandMessage,
  mode: "switch",
}) {
  static readonly layer = this.toLayer(({ text }) => {
    const what = text.includes("\n") ? "Commands" : "Command";
    return Effect.tryPromise({
      try: () => navigator.clipboard.writeText(text),
      catch: (cause) => cause,
    }).pipe(
      Effect.andThen(Effect.sync(() => announce(`${what} copied to clipboard`))),
      Effect.as(CommandMessage.SucceededCopyCommands()),
      Effect.catch(() =>
        Effect.sync(() => announce(`${what} could not be copied`)).pipe(
          Effect.as(CommandMessage.FailedCopyCommands()),
        ),
      ),
    );
  });
}

/** Ends the copied or failed state shortly after it shows. */
export class WaitBeforeIdle extends Command.Service<WaitBeforeIdle>()("command/WaitBeforeIdle", {
  success: CommandMessage,
  mode: "switch",
}) {
  static readonly layer = this.toLayer(() =>
    Effect.sleep("1200 millis").pipe(Effect.as(CommandMessage.CompletedWaitBeforeIdle())),
  );
}

/**
 * One shell block (product pages): each line a command after a `$`, and one button that copies
 * them all, so a paste runs them in order.
 */
export const CommandBlockNoDeps = Html.component({
  name: "Command",
  props: Schema.Struct({
    commands: Schema.Array(Schema.String),
  }),
  model: Schema.Struct({
    state: Schema.Literals(["idle", "copied", "failed"]),
  }),
  message: CommandMessage,
}).make({
  init: () => ({ state: "idle" }),
  update: {
    ClickedCopy: ($, _message) =>
      $.props.commands.length > 0
        ? $.run(CopyCommands.make({ text: $.props.commands.join("\n") }))
        : $.model,
    SucceededCopyCommands: ($) => $.evolve({ state: "copied" }).run(WaitBeforeIdle.make()),
    FailedCopyCommands: ($) => $.evolve({ state: "failed" }).run(WaitBeforeIdle.make()),
    CompletedWaitBeforeIdle: ($) => $.evolve({ state: "idle" }),
  },
  view: (h, model) => {
    const { commands } = h.props;
    const text = commands.join("\n");
    const single = commands.length === 1;
    return h.div.class(x(ui.codeSurface, styles.block)).children(
      h.code.class(x(ui.mono, styles.lines)).children(
        commands.map((command) => {
          // A trailing ` #` comment (`porthmeus vp dev # or the short form: p vp dev`) is prose,
          // not command: it renders in the quiet rung, unspoken and unselected. Copying keeps it
          // whole — the shell takes a comment line as a comment.
          const at = command.indexOf("#");
          const comment = command.includes(" #") ? command.slice(at) : null;
          return h.span
            .key(command)
            .class(x(styles.line))
            .children(
              h.span.class(x(styles.prompt)).attr("aria-hidden", "true").children("$"),
              h.span
                .class(x(styles.command))
                .children(comment === null ? command : command.slice(0, at)),
              comment !== null &&
                h.span.class(x(styles.comment)).attr("aria-hidden", "true").children(comment),
            );
        }),
      ),
      h.button
        .class(
          x(
            ui.reset,
            ui.respond,
            ui.focusRing,
            styles.copy,
            model.state === "copied" && styles.done,
          ),
        )
        .attrs({
          type: "button",
          "aria-label":
            model.state === "failed"
              ? "Copy failed"
              : single
                ? `Copy ${text}`
                : "Copy the commands",
        })
        .on("click", CommandMessage.ClickedCopy())
        .children(
          model.state === "copied"
            ? h.svg
                .class(x(styles.icon))
                .attr("viewBox", "0 0 16 16")
                .attr("aria-hidden", "true")
                .children(h.path.attr("d", "M3 8.5 6.5 12 13 4.5"))
            : h.svg
                .class(x(styles.icon))
                .attr("viewBox", "0 0 16 16")
                .attr("aria-hidden", "true")
                .children(
                  h.rect.attrs({ x: "5.75", y: "1.75", width: "8.5", height: "8.5", rx: "2" }),
                  h.rect.attrs({ x: "1.75", y: "5.75", width: "8.5", height: "8.5", rx: "2" }),
                ),
        ),
    );
  },
});

/** The component the pages use: it provides its own Commands. */
export const CommandBlock = CommandBlockNoDeps.pipe(
  Component.provide(CopyCommands.layer),
  Component.provide(WaitBeforeIdle.layer),
);

const styles = stylex.create({
  /**
   * A shell block as a panel with depth, after superlogical.com's prompt blocks: the hairline is
   * a gradient border — near-transparent at the top, full hairline strength at the bottom, so it
   * fades downward — drawn as two backgrounds (the fill on `padding-box`, the edge on
   * `border-box`) under a transparent 1px border. No shadow: the panel sits flat on the page, as
   * every surface does. The border takes a pixel a side, so the insets give it back to keep the
   * block's size. The copy button stays a transparent icon: the lines fade out (`fade.end`)
   * before it, so no command runs beneath it.
   */
  block: {
    display: "grid",
    gridTemplateColumns: `minmax(0, 1fr) ${space.toggleSize}`,
    alignItems: "start",
    width: "100%",
    paddingBlock: `calc(${space.unit} / 2 - 1px)`,
    paddingRight: `calc(${space.unit} / 2 - 1px)`,
    backgroundImage: `linear-gradient(${colors.codeBg}, ${colors.codeBg}), linear-gradient(to bottom, ${colors.edgeTop}, ${colors.edgeBottom})`,
    backgroundClip: "padding-box, border-box",
    backgroundOrigin: "padding-box, border-box",
    borderWidth: "1px",
    borderStyle: "solid",
    borderColor: "transparent",
  },
  lines: {
    display: "grid",
    paddingBlock: `calc(${space.unit} / 2)`,
    paddingLeft: `calc(2 * ${space.unit})`,
    overflowX: "auto",
    scrollbarWidth: "none",
    maskImage: fade.end,
    color: colors.primary,
    fontSize: typeScale.monoSize,
    lineHeight: typeScale.monoLeading,
  },
  line: {
    display: "grid",
    gridTemplateColumns: "2ch max-content",
    paddingRight: space.tableGap,
  },
  prompt: { color: colors.tertiary, userSelect: "none" },
  command: { whiteSpace: "pre" },
  comment: { color: colors.tertiary, whiteSpace: "pre", userSelect: "none" },
  /**
   * A transparent icon, no box: the panel is quiet, so primary contrast reads as pressable.
   * The lines fade out before it (`fade.end`), so no command runs beneath it.
   */
  copy: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: space.toggleSize,
    height: space.toggleSize,
    color: {
      default: colors.tertiary,
      ":hover": { [media.hover]: colors.primary },
      ":focus-visible": colors.primary,
    },
  },
  done: { color: colors.primary },
  /** The label's 14px plus its own stroke's room, with a unit of air, centred in the target. */
  icon: {
    width: `calc(9 * ${space.unit} / 4)`,
    height: `calc(9 * ${space.unit} / 4)`,
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.25,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  },
});
