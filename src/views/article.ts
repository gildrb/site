import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import * as stylex from "@stylexjs/stylex";
import {
  anchors,
  bannerOf,
  demos,
  gap,
  type Anchor,
  type Block,
  type Kind,
  type Spacing,
} from "../markdown.ts";
import { CommandBlock } from "../components/command.ts";
import { media } from "../media.ts";
import { baseline, colors, media as breakpoints, space, typeScale } from "../tokens.stylex.ts";
import { ui } from "../ui.ts";
import { x } from "../x.ts";

// The case pages' column: four fields, 496px from 816px up (the 752px layout and its 32px
// margins); between 768px and 815px the viewport less the margins, the sidebar and its gutter.
// Two images in a row share it, less their 24px gap. A banner spans the same fields as the text.
// Phones (`media.mobile`, to 767px) take the viewport less the two 12px gutters, up to the
// column's 496px, where the page centres on it (`layout.tsx`).
const singleSizes =
  "(max-width: 767px) min(calc(100vw - 24px), 496px), (max-width: 815px) calc(100vw - 320px), 496px";
const gridSizes =
  "(max-width: 767px) min(calc(100vw - 24px), 496px), (max-width: 815px) calc(50vw - 172px), 236px";

/** The `sizes` of an image alone or one of a row of two. */
export function sizesFor(grid: boolean): string {
  return grid ? gridSizes : singleSizes;
}

/** A list of children being built: what `.children` accepts. */
type Nodes<M> = Array<View.Content<M> | string | false | null | undefined>;

/** The build-time URLs of one media id: its responsive variants, and its recording when it is one. */
export type MediaSource = { src: string; srcset?: string | undefined; video?: string | undefined };

/** A live demo figure: the page renders it where a `media:` id names one; false passes through. */
export type Demo<M> = (id: string, banner: boolean, sizes: string) => View.Content<M> | false;

type ArticleProps<M> = {
  title: string;
  blocks: readonly Block[];
  /** The first image loads with the HTML, since it is usually the largest paint. */
  eager: boolean;
  /** A page with contents: the images it opens with are a banner, framed by a hairline. */
  reading: boolean;
  /** The picture the homepage previews for this page (`leadOf`), which travels with the title. */
  lead?: string | undefined;
  /** The build-time URLs of every media id the page shows. */
  mediaSources: Readonly<Record<string, MediaSource>>;
  /** Live demos, where one of the page's figures is a component and not a file. */
  demo?: Demo<M> | undefined;
  /** The source code, under the opening. */
  codeLine?: View.Content<M> | undefined;
  /** Where else the work lives, at the end. */
  sourcesLine?: View.Content<M> | undefined;
  /** A tool that follows the opening (Archetypon's converter). */
  tool?: View.Content<M> | undefined;
};

const inline =
  /`([^`]+)`|\[([^\]]+)\]\(((?:https?:\/\/|mailto:|\/)[^\s)]*)\)|\*\*([^*]+)\*\*|\*([^*]+)\*/g;

/** One paragraph's inline Markdown: code, links, strong and emphasis, as builders. */
export const Inline = <M>(h: Html.H<M>, text: string): View.Children<M, never> => {
  const source = text.trim();
  const nodes: Nodes<M> = [];
  let last = 0;
  for (const match of source.matchAll(inline)) {
    const [whole, code, label, href = "", strong, em] = match;
    nodes.push(source.slice(last, match.index));
    last = match.index + whole.length;
    if (code) {
      nodes.push(h.code.class(x(ui.mono, ui.codeSurface, styles.code)).children(code));
    } else if (label) {
      nodes.push(
        h.a
          .class(x(ui.outbound, styles.link, ui.respond, ui.focusRing))
          .attrs({ href, rel: href.startsWith("http") ? "noopener noreferrer" : undefined })
          .children(label),
      );
    } else if (strong) {
      nodes.push(h.strong.class(x(styles.strong)).children(strong));
    } else {
      nodes.push(h.em.children(em));
    }
  }
  nodes.push(source.slice(last));
  return nodes;
};

/** The button each figure's media sits in; `zoom.ts` enlarges it on click where there is room. */
function Zoom<M>(h: Html.H<M>, id: string, fill: boolean, mark: boolean, content: View.Content<M>) {
  const item = media[id];
  if (!item) throw new Error(`Unknown media id: ${id}`);
  return h.button
    .class(
      x(
        ui.reset,
        ui.focusRing,
        styles.zoom,
        mark && item.mark && styles.mark,
        mark && item.mark === "center" && styles.centered,
        fill && styles.fill,
      ),
    )
    .attrs({
      type: "button",
      "aria-label": `Enlarge: ${item.alt}`,
      "aria-expanded": "false",
      "data-zoom": "",
    })
    .children(content);
}

/** The classes and attributes an image and a recording share: ratio, size, and the grid's crop. */
function gridMedia<M>(
  h: Html.H<M>,
  item: (typeof media)[string],
  fill: boolean,
  mark: boolean,
  video: boolean,
) {
  const tag = (video ? h.video : h.img).style({ "--ratio": String(item.height / item.width) });
  const classes = mark
    ? x(styles.image, styles.markOnGrid, styles.markImage, fill && styles.contain)
    : x(ui.edge, ui.artCorner, styles.image, styles.onGrid, fill && styles.cover);
  return tag.class(classes).attrs({
    width: String(item.width),
    height: String(item.height),
  });
}

function Image<M>(
  h: Html.H<M>,
  id: string,
  sizes: string,
  eager: boolean,
  fill: boolean,
  mediaSources: Readonly<Record<string, MediaSource>>,
) {
  const item = media[id];
  if (!item) throw new Error(`Unknown media id: ${id}`);
  const source = mediaSources[id];
  if (!source) throw new Error(`No media source for id: ${id}`);
  return Zoom(
    h,
    id,
    fill,
    true,
    gridMedia(h, item, fill, Boolean(item.mark), false).attrs({
      alt: item.alt,
      decoding: "async",
      loading: eager ? undefined : "lazy",
      fetchpriority: eager ? "high" : undefined,
      src: source.src,
      srcset: source.srcset,
      sizes,
    }),
  );
}

/**
 * A recording: a still poster until `video.ts` plays it, silently and on a loop, while it is on
 * screen and motion is allowed. It enlarges as an image does (`zoom.ts`), the copy playing on
 * from the same moment.
 */
function Video<M>(
  h: Html.H<M>,
  id: string,
  fill: boolean,
  mediaSources: Readonly<Record<string, MediaSource>>,
) {
  const item = media[id];
  if (!item) throw new Error(`Unknown media id: ${id}`);
  const source = mediaSources[id];
  if (!source) throw new Error(`No media source for id: ${id}`);
  return Zoom(
    h,
    id,
    fill,
    false,
    gridMedia(h, item, fill, false, true).attrs({
      poster: source.src,
      src: source.video,
      muted: "",
      loop: "",
      playsinline: "",
      preload: "none",
      "aria-label": item.alt,
      "data-autoplay": "",
    }),
  );
}

function Figures<M>(
  h: Html.H<M>,
  items: readonly { id: string; caption: string }[],
  options: {
    eager: boolean;
    banner: boolean;
    lead: string | undefined;
    mediaSources: Readonly<Record<string, MediaSource>>;
    demo: Demo<M> | undefined;
  },
) {
  const grid = items.length > 1;
  const sizes = sizesFor(grid);
  return h.div.class(x(styles.media, grid && styles.grid)).children(
    items.map(({ id, caption }, index) =>
      h.figure
        .class(
          x(
            styles.figure,
            options.banner && styles.window,
            options.banner && ui.artCorner,
            // The demos draw their own frame, rounded with them on small screens.
            options.banner && !demos.has(id) && styles.frame,
          ),
        )
        .attr("data-lead", id === options.lead ? "" : undefined)
        .children(
          (() => {
            // A demo takes the figure; false (or no demo for the id) falls through to the file.
            const demo = options.demo?.(id, options.banner, sizes);
            if (demo) return demo;
            return options.mediaSources[id]?.video !== undefined
              ? Video(h, id, options.banner, options.mediaSources)
              : Image(
                  h,
                  id,
                  sizes,
                  options.eager && index === 0,
                  options.banner,
                  options.mediaSources,
                );
          })(),
          caption !== "" &&
            h.figcaption.class(x(styles.small, styles.caption)).children(Inline(h, caption)),
        ),
    ),
  );
}

type Token = [kind: keyof typeof codeTokenStyles | null, text: string];

/** Each token's shape and its tint; `null` marks the tokens the loop's statements classify. */
const tokenRules: readonly (readonly [RegExp, Token[0]])[] = [
  [/^#[^\n]*/, "comment"],
  [/^"(?:\\.|[^"\\])*"|^'(?:\\.|[^'\\])*'/, "string"],
  [/^\s+/, null],
  [/^-?(?:\d+(?:\.\d+)?|\.\d+)[a-zA-Z]*/, "number"],
  [/^[a-zA-Z_][\w.-]*/, null],
];

/** The token at `rest`'s start: the first matching rule, else an unterminated string or a char. */
function tokenAt(rest: string): [string, Token[0]] {
  for (const [pattern, kind] of tokenRules) {
    const text = pattern.exec(rest)?.[0];
    if (text !== undefined) return [text, kind];
  }
  return /^["']/.test(rest) ? [rest, "string"] : [rest.charAt(0), null];
}

/** Tokenizes TOML well enough to tint keys, strings, numbers, comments and punctuation. */
export function toml(source: string): Token[] {
  const tokens: Token[] = [];
  let tableDepth = 0;
  let arrayDepth = 0;
  let valueContext = false;
  let lineStart = true;
  for (let rest = source; rest;) {
    const [text, kind] = tokenAt(rest);
    let tokenKind: Token[0] = kind;
    if (!kind && /^[a-zA-Z_]/.test(text)) {
      const next = rest.slice(text.length).match(/^\s*([=.\]])/)?.[1];
      tokenKind = tableDepth > 0 || next === "=" ? "key" : "value";
      valueContext = false;
    } else if (!kind && "[]{},.".includes(text)) {
      tokenKind = "punctuation";
      if (text === "[" && (arrayDepth > 0 || valueContext)) {
        arrayDepth += 1;
        valueContext = false;
      } else if (text === "[") {
        if (tableDepth > 0 || lineStart) tableDepth += 1;
        else arrayDepth += 1;
      } else if (text === "]") {
        if (arrayDepth > 0) arrayDepth -= 1;
        else if (tableDepth > 0) tableDepth -= 1;
      }
    } else if (!kind && text === "=") {
      tokenKind = "operator";
      valueContext = true;
    }
    lineStart = tokenKind === null && /^\s+$/.test(text) ? lineStart || text.includes("\n") : false;
    tokens.push([tokenKind, text]);
    rest = rest.slice(text.length);
  }
  return tokens;
}

/** A code block: its label, and the tinted lines on the code surface. */
function Code<M>(
  h: Html.H<M>,
  language: string,
  title: string,
  code: string,
  /** The shell block's number on the page; null when this block is not shell. */
  shellBlock: number | null,
): View.Children<M, never> {
  const label =
    title !== "" && h.p.class(x(styles.small, styles.codeLabel)).children(Inline(h, title));
  if (language === "sh") {
    const commands = code.split("\n").filter((line) => line.trim() !== "");
    return [label, CommandBlock(h, { key: `command-${shellBlock}`, props: { commands } })];
  }
  const tokens: Token[] = language === "toml" ? toml(code) : [[null, code]];
  return [
    label,
    h.pre
      .class(x(ui.mono, ui.edge, styles.pre))
      .children(
        h.code.children(
          tokens.flatMap(([kind, text]) =>
            text
              .split(/([\u2190-\u2199])/)
              .map((part, index) =>
                index % 2
                  ? h.span.class(x(ui.sans)).children(part)
                  : kind
                    ? h.span.class(x(codeTokenStyles[kind])).children(part)
                    : part,
              ),
          ),
        ),
      ),
  ];
}

/**
 * Renders a page's parsed Markdown, every page alike: the title for screen readers (the page's
 * name sits above it), then the blocks. The first paragraph is the opening, at full contrast,
 * wherever it stands. `codeLine` (the source code) follows it, then `tool` (Archetypon's
 * converter), then the rest; `sourcesLine` (where else the work lives) ends the page.
 */
export function Article<M>(h: Html.H<M>, props: ArticleProps<M>): View.Children<M, never> {
  const found = anchors(props.blocks);
  const firstMedia = props.blocks.find((block) => block.type === "media");
  const banner = props.reading ? bannerOf(props.blocks) : undefined;
  const opening = props.blocks.findIndex((block) => block.type === "p");
  const nodes: Nodes<M> = [];
  let previous: Kind | null = null;
  let shellBlocks = 0;
  let pendingTool: View.Content<M> | null = props.tool ?? null;
  const place = (
    kind: Kind,
    render: (
      layout: readonly [false | (typeof styles)[Spacing], false | typeof styles.measure],
    ) => View.Content<M>,
    width: false | typeof styles.measure = styles.measure,
  ) => {
    const spacing = gap(kind, previous);
    nodes.push(render([spacing !== null && styles[spacing], width]));
    previous = kind;
  };
  const placeTool = () => {
    if (pendingTool === null) return;
    const content = pendingTool;
    pendingTool = null;
    place("figure", (spacing) => h.div.class(x(spacing)).children(content));
  };
  for (const [index, block] of props.blocks.entries()) {
    const anchor: Anchor | undefined = found.get(index);
    if (index === opening + 1 && opening !== -1) {
      if (props.codeLine !== undefined) {
        place("text", (spacing) => h.div.class(x(spacing)).children(props.codeLine));
      }
      placeTool();
    }
    switch (block.type) {
      case "h2":
      case "h3": {
        const top = anchor?.top === true;
        place(top ? "part" : "subheading", (spacing) => {
          const tag = top ? h.h2 : h.h3;
          return tag
            .class(
              x(
                ui.prose,
                styles.heading,
                top ? [ui.heading, styles.part] : [ui.text, styles.subheading],
                spacing,
              ),
            )
            .attrs({ id: anchor?.id })
            .children(Inline(h, block.text));
        });
        break;
      }
      case "p":
        place("text", (spacing) =>
          h.p.class(x(ui.prose, styles.prose, spacing)).children(Inline(h, block.text)),
        );
        break;
      case "list":
        place("text", (spacing) =>
          h.ul
            .class(x(styles.list, spacing))
            .children(
              block.items.map((item, itemIndex) =>
                h.li
                  .class(x(ui.prose, styles.prose, styles.item, itemIndex > 0 && styles.nextItem))
                  .children(Inline(h, item)),
              ),
            ),
        );
        break;
      case "media":
        place(
          "figure",
          (spacing) =>
            h.div.class(x(spacing)).children(
              Figures(h, block.items, {
                eager: props.eager && block === firstMedia,
                banner: block === banner,
                lead: props.lead,
                mediaSources: props.mediaSources,
                demo: props.demo,
              }),
            ),
          false,
        );
        break;
      case "code":
        if (block.language === "sh") shellBlocks += 1;
        place("figure", (spacing) =>
          h.div
            .class(x(spacing))
            .children(
              Code(
                h,
                block.language,
                block.title,
                block.code,
                block.language === "sh" ? shellBlocks : null,
              ),
            ),
        );
        break;
      default: {
        const _: never = block;
        return _;
      }
    }
  }
  placeTool();
  if (props.sourcesLine !== undefined) {
    place("text", (spacing) => h.div.class(x(spacing)).children(props.sourcesLine));
  }
  return [
    h.h1.class(x(ui.prose, styles.heading, ui.srOnly)).children(Inline(h, props.title)),
    ...nodes,
  ];
}

const articleStyles = stylex.create({
  /**
   * Every heading: on the page's line, clear of the top when jumped to. Phones: below the sticky
   * name bar (a line, padded by `sectionGap` above and a unit below, `layout.tsx`), then two units
   * clear of it.
   */
  heading: {
    color: colors.primary,
    lineHeight: space.linkLineHeight,
    scrollMarginTop: {
      default: space.pageInset,
      [breakpoints.mobile]: `calc(${space.sectionGap} + ${space.linkLineHeight} + 3 * ${space.unit})`,
    },
  },
  /** A part of the page: as large as the name and the breadcrumb, never larger. */
  part: { fontWeight: typeScale.textWeight },
  /** A step inside a part: running-text size (`ui.text`), set apart by weight. */
  subheading: { fontWeight: typeScale.emphasisWeight },
  prose: { color: colors.primary, fontWeight: typeScale.textWeight },
  /** The text's width. */
  measure: { maxWidth: space.contentColumn },
  partGap: { marginTop: `calc(2 * ${space.linkLineHeight})` },
  headingGap: { marginTop: space.unit },
  lineGap: { marginTop: space.linkLineHeight },
  /** Three units: room for the square marker and its space outside the text. */
  list: { paddingLeft: `calc(3 * ${space.unit})`, listStyleType: "square" },
  item: { "::marker": { color: colors.tertiary } },
  nextItem: { marginTop: space.unit },
  /** Set with `ui.outbound` and `ui.respond`. */
  link: { color: { default: colors.primary, ":focus-visible": colors.primary } },
  /**
   * Inline code: the code size on its sentence's line, never spreading the lines (`lineHeight: 1`).
   * On `ui.codeSurface` with `ui.edge`. An inline box is as tall as its font's glyph
   * box: Commit Mono's ascent and descent are 0.9em and 0.2em, which browsers round to whole
   * pixels at 16px (14.4 → 14, 3.2 → 3), so 17px, and the descenders of g and y would touch the
   * edge. The padding fills it to the label's line, 20px: (20 - 17) / 2 = 1.5px each way, which
   * leaves 2px of the 24px line above and below, so chips on two lines never meet. Half a unit at
   * each side, half the surface corner: a chip at text size. A chip that breaks over two lines
   * closes at both ends.
   */
  code: {
    fontSize: typeScale.monoSize,
    fontWeight: typeScale.textWeight,
    // A box shorter than the line, so the mono face's own ascent and descent never push the line
    // past 24px and the lines below off the baseline grid; padding and fill are unaffected.
    lineHeight: 1,
    paddingBlock: "calc((20px - 17px) / 2)",
    paddingInline: `calc(${space.unit} / 2)`,
    borderRadius: `calc(${space.radius} / 2)`,
    boxDecorationBreak: "clone",
    WebkitBoxDecorationBreak: "clone",
    color: colors.primary,
  },
  strong: { color: colors.primary, fontWeight: typeScale.emphasisWeight },
  small: {
    color: colors.tertiary,
    fontSize: typeScale.labelSize,
    lineHeight: space.linkLineHeight,
    // A label's size on the text's line: onto the text's baseline, as `ui.label`.
    position: "relative",
    top: baseline.label,
    letterSpacing: typeScale.labelTracking,
  },
  /** A row of figures; its width is what a banner's window height is taken from. */
  media: { width: "100%", containerType: "inline-size" },
  grid: {
    display: "grid",
    gridTemplateColumns: {
      default: "repeat(2, minmax(0, 1fr))",
      [breakpoints.mobile]: "1fr",
    },
    gap: space.sectionGap,
  },
  /** A figure's width is what its image's rounded height is taken from (`onGrid`). */
  figure: { minWidth: 0, containerType: "inline-size" },
  /**
   * A banner's window on desktop: 4:3, but never so tall that the first heading leaves the first
   * screen, and rounded down to a unit so the text under it stays on the baseline grid. Every
   * case page's text starts at the same height; the artwork is cut at the window's edge and keeps
   * going past it.
   */
  window: {
    height: {
      default: null,
      [breakpoints.desktop]: `round(down, min(calc(100cqi * 3 / 4), calc(100svh - 240px)), ${space.unit})`,
    },
    overflow: "hidden",
  },
  /** A banner's frame: the homepage table's hairline, over the artwork. */
  frame: {
    position: "relative",
    "::after": {
      content: '""',
      position: "absolute",
      inset: 0,
      borderRadius: "inherit",
      cornerShape: "inherit",
      boxShadow: `inset 0 0 0 1px ${colors.hairline}`,
      pointerEvents: "none",
    },
  },
  /** Fills the banner window on desktop: artwork is cropped, a mark is shown whole. */
  fill: { height: { default: null, [breakpoints.desktop]: "100%" } },
  cover: {
    height: {
      default: `round(nearest, calc(100cqi * var(--ratio)), ${space.unit})`,
      [breakpoints.desktop]: "100%",
    },
    objectFit: "cover",
    objectPosition: "50% 0",
  },
  contain: {
    height: {
      default: `round(nearest, calc(88cqi * var(--ratio)), ${space.unit})`,
      [breakpoints.desktop]: "100%",
    },
    objectFit: "contain",
  },
  /** Every image and recording: rectangular, as the homepage's previews (`preview.ts`). */
  image: {
    display: "block",
    width: "100%",
    height: "auto",
    userSelect: "none",
    WebkitUserDrag: "none",
  },
  /**
   * An image or recording at its own ratio (`--ratio`), its height rounded to the nearest unit,
   * cropping at most half a unit, so the caption and the text below stay on the baseline grid.
   */
  onGrid: {
    height: `round(nearest, calc(100cqi * var(--ratio)), ${space.unit})`,
    objectFit: "cover",
  },
  /** The same for a mark, which is 88% of its figure's width (`mark`). */
  markOnGrid: {
    height: `round(nearest, calc(88cqi * var(--ratio)), ${space.unit})`,
    objectFit: "contain",
  },
  /** The button around each image; `zoom.ts` enlarges it on click where there is room. */
  zoom: {
    display: "block",
    width: "100%",
    cursor: { default: "auto", [breakpoints.desktop]: "zoom-in" },
  },
  mark: { width: "88%" },
  markImage: { filter: colors.artworkFilter },
  centered: { marginInline: "auto" },
  caption: { marginTop: space.unit },
  codeLabel: { marginBottom: space.unit },
  /**
   * A code block, on `ui.codeSurface` with `ui.edge`. A unit above and below the lines, two units at the sides,
   * the shell block's inset (`command.tsx`).
   */
  pre: {
    overflowX: "auto",
    paddingBlock: space.unit,
    paddingInline: `calc(2 * ${space.unit})`,
    color: colors.primary,
    fontSize: typeScale.monoSize,
    lineHeight: typeScale.monoLeading,
    tabSize: 4,
  },
});

const codeTokenStyles = stylex.create({
  key: { color: colors.primary },
  value: { color: colors.secondary },
  string: { color: colors.secondary },
  number: { color: colors.secondary },
  comment: { color: colors.tertiary },
  punctuation: { color: colors.tertiary },
  operator: { color: colors.tertiary },
});

const styles = articleStyles;
