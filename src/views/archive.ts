import type { Html } from "@effect/ui/html";
import type { View } from "@effect/ui";
import * as stylex from "@stylexjs/stylex";
import type { MediaSource } from "./article.ts";
import { destination, share, sortData, workSizes, type Load, type TileWork } from "../archive.ts";
import { media as artwork } from "../media.ts";
import { baseline, colors, media, space, typeScale } from "../tokens.stylex.ts";
import { ui } from "../ui.ts";
import { x } from "../x.ts";

/** One work in the stream: the artwork at its own ratio, enlarging in place (`zoom.ts`). */
function Tile<M>(
  h: Html.H<M>,
  work: TileWork,
  load: Load,
  mediaSources: Readonly<Record<string, MediaSource>>,
) {
  const item = artwork[work.id];
  if (item === undefined) throw new Error(`Unknown media id: ${work.id}`);
  const source = mediaSources[work.id];
  if (!source) throw new Error(`No media source for id: ${work.id}`);
  const { label, href } = destination(work);
  const art: View.Content<M> = item.video
    ? h.video.class(x(ui.edge, ui.artCorner, styles.art)).attrs({
        width: String(item.width),
        height: String(item.height),
        poster: source.src,
        src: source.video,
        muted: "",
        loop: "",
        playsinline: "",
        preload: "none",
        "aria-label": item.alt,
        "data-autoplay": "",
      })
    : h.img
        .class(
          x(
            !item.mark && ui.edge,
            !item.mark && ui.artCorner,
            styles.art,
            item.mark && styles.mark,
          ),
        )
        .attrs({
          alt: item.alt,
          width: String(item.width),
          height: String(item.height),
          decoding: "async",
          fetchpriority: load === "first" ? "high" : undefined,
          loading: load === "lazy" ? "lazy" : undefined,
          src: source.src,
          srcset: source.srcset,
          sizes: workSizes,
        });
  return h.figure
    .class(x(styles.tile))
    .attrs({ ...sortData(work), "data-work": work.id })
    .children(
      h.button
        .class(
          x(
            ui.reset,
            ui.focusRing,
            styles.frame,
            styles.zoom,
            item.mark === "center" && styles.centered,
          ),
        )
        .style({
          width: `${share(item)}%`,
          "--ratio": String(item.height / item.width),
        })
        .attrs({
          type: "button",
          "aria-label": `Enlarge: ${item.alt}`,
          "aria-expanded": "false",
          "data-zoom": "",
        })
        .children(art),
      h.figcaption.class(x(styles.caption)).children(
        work.from.$ === "Case"
          ? h.a
              .class(x(ui.quiet, ui.respond, ui.focusRing))
              .attr("href", href)
              .children(label)
          : h.span.class(x(styles.plain)).children(label),
      ),
    );
}

/** The archive page's stream of work; `?sort=` from the homepage table reorders it (see `client.ts`). */
export const ArchiveGrid = <M>(
  h: Html.H<M>,
  work: readonly TileWork[],
  mediaSources: Readonly<Record<string, MediaSource>>,
) =>
  h.div
    .class(x(styles.grid, styles.page))
    .attr("data-all-cases", "")
    .children(
      work.map((item, index) =>
        Tile(
          h,
          item,
          index === work.findIndex(({ id }) => artwork[id]?.video !== true)
            ? "first"
            : index < 5
              ? "eager"
              : "lazy",
          mediaSources,
        ),
      ),
    );

const styles = stylex.create({
  grid: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    // One empty line between works, as between any two groups (`groupGap`).
    gap: space.groupGap,
  },
  page: {
    gridColumn: { default: null, [media.mobile]: "1 / -1" },
    order: { default: null, [media.mobile]: 5 },
  },
  tile: { minWidth: 0, margin: 0 },
  /**
   * A work at its own ratio: nothing crops it to a cell, the column's width sets its size and a
   * taller work simply runs further down the page. Its height is rounded to the nearest unit
   * (`--ratio`, set per work), cropping at most half a unit, so the caption and every work below
   * stay on the baseline grid.
   */
  frame: { display: "block", width: "100%", containerType: "inline-size" },
  /** A centred mark: the button is narrower than the column, so it centres itself. */
  centered: { marginInline: "auto" },
  zoom: { cursor: { default: "auto", [media.desktop]: "zoom-in" } },
  art: {
    display: "block",
    width: "100%",
    height: `round(nearest, calc(100cqi * var(--ratio)), ${space.unit})`,
    objectFit: "cover",
    userSelect: "none",
    WebkitUserDrag: "none",
  },
  /** Marks (logos): the page's ink in light mode. */
  mark: { filter: colors.artworkFilter },
  caption: {
    display: "block",
    marginTop: space.unit,
    fontSize: typeScale.labelSize,
    lineHeight: space.linkLineHeight,
    // A label's size on the text's line: onto the text's baseline, as `ui.label`.
    position: "relative",
    top: baseline.label,
    letterSpacing: typeScale.labelTracking,
  },
  plain: { color: colors.tertiary },
});
