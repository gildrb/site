import * as stylex from "@stylexjs/stylex";
import type { Work } from "../archive.tsx";
import { profile } from "../files.ts";
import { Island } from "../island.tsx";
import { Email } from "../islands/email.tsx";
import { Portfolio } from "../islands/portfolio.tsx";
import { Links } from "../links.tsx";
import {
  type Assets,
  Document,
  JsonLd,
  Main,
  Name,
  scriptJson,
  Shell,
  Sidebar,
} from "../layout.tsx";
import { sources } from "../markdown.tsx";
import { media as artwork } from "../media.ts";
import { about, cases, developers, origin, person, profiles, projects } from "../site.ts";
import { colors, media, motion, space } from "../tokens.stylex.ts";
import { ui } from "../ui.tsx";
import { shareFrame } from "../og.tsx";
import { travelName, travelRule } from "../morph.ts";
import { previewGrid, slotStyles } from "../preview-frame.ts";
import type { Fit, PreviewData } from "../preview.ts";
import { versioned } from "../versioned.ts";

/** A homepage row's preview: the row's link and its page's lead image or recording (`leadOf`). */
export type Preview = { href: string; id: string };

const title = `${person.name} (${person.handle})`;

/** What search results and link previews show under the name. */
const description =
  "Designer and programmer, based in Germany. Clients include: Exo Labs, Local Studio, Local AI, n0thing and mL7.";

/** Machine-readable versions of this page, advertised to crawlers and agents. */
const alternates: [rel: string, type: string, path: string, title: string][] = [
  ["alternate", "text/markdown", "/index.html.md", "Markdown version"],
  ["alternate", "text/markdown", "/llms.txt", "LLM reference"],
  ["alternate", "text/markdown", "/llms-full.txt", "Full site text"],
  ["alternate", "application/rss+xml", "/feed.xml", "Feed"],
  ["author", "text/plain", "/humans.txt", "humans.txt"],
  ["sitemap", "application/xml", "/sitemap.xml", "Sitemap"],
  // RFC 8631: the service documentation, found by agents without any text on the page.
  ["service-doc", "text/html", `/${developers.slug}`, developers.description],
];

function Head({ shareImage, data }: { shareImage: string; data: readonly PreviewData[] }) {
  return (
    <>
      <meta name="description" content={description} />
      <meta name="author" content={person.name} />
      <meta
        name="robots"
        content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1"
      />
      <link rel="canonical" href={`${origin}/`} />
      {alternates.map(([rel, type, path, linkTitle]) => (
        <link key={path} rel={rel} type={type} href={`${origin}${path}`} title={linkTitle} />
      ))}
      {profiles.map(({ href }) => (
        <link key={href} rel="me" href={href} />
      ))}
      <meta property="og:type" content="profile" />
      <meta property="og:url" content={`${origin}/`} />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      <meta property="og:site_name" content={person.name} />
      <meta property="og:image" content={`${origin}${shareImage}`} />
      <meta property="og:image:width" content={String(shareFrame.width)} />
      <meta property="og:image:height" content={String(shareFrame.height)} />
      <meta property="og:image:alt" content={title} />
      <meta property="profile:first_name" content={person.givenName} />
      <meta property="profile:last_name" content={person.familyName} />
      <meta property="profile:username" content={person.handle} />
      <meta name="twitter:card" content="summary_large_image" />
      <JsonLd value={profile} />
      {/* The desktop previews' pictures as data (`Previews`): read after the first paint, so
          they wait here rather than weigh on the page's body. */}
      <script
        type="application/json"
        id="preview-data"
        dangerouslySetInnerHTML={{ __html: scriptJson(data) }}
      />
      <style
        dangerouslySetInnerHTML={{ __html: `@media (scripting:none){${staticPreviewCss(data)}}` }}
      />
    </>
  );
}

export function Home({
  assets,
  work,
  previews,
}: {
  assets: Assets;
  work: readonly Work[];
  previews: readonly Preview[];
}) {
  const data = previewData(previews, work);
  return (
    <Document
      assets={assets}
      title={title}
      head={<Head shareImage={assets.shareImage} data={data} />}
      mono={false}
      home
    >
      <Shell home>
        <Sidebar home label={{ "aria-labelledby": "site-title" }}>
          <Name />
          <Links place="Home" email={<Island name="email" component={Email} props={{}} />} />
        </Sidebar>
        <Main home>
          <section {...stylex.props(styles.summary)} aria-labelledby="profile-summary-title">
            <h2 {...stylex.props(ui.label, styles.heading)} id="profile-summary-title">
              About
            </h2>
            <p {...stylex.props(ui.text)}>{about.shown}</p>
          </section>
          <Island
            name="portfolio"
            component={Portfolio}
            // Works the table does not lead to: archive-only ones and those of unlisted cases.
            props={{
              more: work.filter(({ from }) => from.$ === "Archive" || !from.project.listed).length,
            }}
          />
          <Previews />
        </Main>
      </Shell>
    </Document>
  );
}

/** Live demos the homepage can preview as they run (`preview.ts`); other demos give way to a file. */
export const livePreviews: ReadonlySet<string> = new Set(["curves-demo"]);

/**
 * Desktop: the lead picture of the row under the pointer or selected with the keys, in the room
 * below the table, and nothing at rest. It shows as the row lights, at once, and leaves with the
 * row's fade (`motion.response`). Only the empty room is markup, so it never shifts the page;
 * the pictures travel as data in the head (`previewData`), which `preview.ts` turns into
 * elements after the first paint, loads, fits to the room and shows one at a time. Decoration:
 * the row already names what it shows. Without JavaScript one empty frame takes the lit row's
 * still from CSS in the head (`staticPreviewCss`, under `scripting: none`), so the body carries
 * no picture.
 */
function Previews() {
  return (
    <>
      {/* A project's picture, over the room the table opens under Projects (`slotStyles`). */}
      <div
        {...stylex.props(slotStyles.height, styles.slotFrame)}
        aria-hidden="true"
        data-slot-frame
      />
      <div {...stylex.props(styles.previews)} aria-hidden="true" data-previews>
        {/* Without JavaScript only (`staticPreviewCss`); otherwise an empty box of no size. */}
        <div data-preview-still />
      </div>
    </>
  );
}

/** What a row shows without JavaScript: a still, the first of the archive's. */
function stillOf(item: PreviewData): string | null {
  switch (item.$) {
    case "Image":
      return item.src;
    case "Video":
    case "Specimen":
      return item.poster;
    case "Cycle":
      return item.highlights[0]?.src ?? null;
    default: {
      const unknown: never = item;
      return unknown;
    }
  }
}

/**
 * Without JavaScript: the frame at the room's top takes the still of the row under the pointer
 * or in keyboard focus (`stillOf`), entering as `preview.ts`'s pictures do, and only where the
 * room fits it (`previewFrame`). Its still is a background, fetched on the first hover; it
 * stays through the fade out (`allow-discrete`). The shown frame and each row's title carry
 * their names for the trip to the row's page (`staticMorphCss`).
 */
function staticPreviewCss(data: readonly PreviewData[]): string {
  const height = previewGrid.column * previewGrid.ratio;
  const frame = "[data-preview-still]";
  const shown = data.flatMap((item) => {
    const still = stillOf(item);
    if (still === null) return [];
    const name = travelName(item.href);
    const selector = `:root:has([data-rows] a[href="${item.href}"]:is(:hover,:focus-visible)) ${frame}`;
    return [
      `${selector}{opacity:1;transform:none;filter:none;background-image:url("${still}")}`,
      name === null ? "" : travelRule(selector, name, "Image"),
    ];
  });
  const titles = projects.flatMap(({ href }) => {
    const name = travelName(href);
    return name === null ? [] : [travelRule(rowTitle(href), name, "Title")];
  });
  const archive = travelName("/all");
  return [
    "[data-previews]{opacity:1;container-type:size}",
    [
      `${frame}{position:absolute;top:0;left:0;width:min(${previewGrid.column}px,100%);aspect-ratio:${1 / previewGrid.ratio}`,
      "background:center top/cover no-repeat",
      `border-radius:calc(2 * ${space.radius});corner-shape:squircle;box-shadow:inset 0 0 0 1px ${colors.hairline}`,
      "opacity:0;transform:scale(.96);filter:blur(8px)",
      "transition:opacity 260ms ease-out,transform 560ms cubic-bezier(.34,1.36,.64,1),filter 320ms ease-out,background-image 520ms allow-discrete}",
    ].join(";"),
    `@container (height>=${height}px) or (aspect-ratio<=${1 / previewGrid.ratio}){${shown.join("")}}`,
    ...titles,
    ...(archive === null ? [] : [travelRule(rowTitle("/all"), archive, "Title")]),
  ].join("\n");
}

/** A homepage row's title, by the row's link. */
function rowTitle(href: string): string {
  return `[data-portfolio] a[href="${href}"] [data-morph="row"]`;
}

/**
 * The Archive row's pictures, in turn, as Gil picked them: presented work (finished marks,
 * campaigns, a brand board, a construction beside its mark, Heph in use), no scale tests or
 * editor screenshots; from the work the table does not lead to, alternating projects.
 */
const archiveHighlights: readonly { id: string; fit: Fit }[] = [
  { id: "filen-wordmark", fit: "Cover" },
  { id: "archive-chrome-chevron", fit: "Contain" },
  { id: "ben-davis-construction", fit: "Contain" },
  { id: "archive-raccoon-mascot", fit: "Contain" },
  { id: "heph-highlight", fit: "Cover" },
  { id: "archive-book-mark", fit: "Contain" },
  { id: "filen-zero-knowledge-campaign", fit: "Cover" },
  { id: "archive-logo-system-card", fit: "Contain" },
  { id: "filen-brand-system-board", fit: "Cover" },
  { id: "archive-peaks-mark", fit: "Cover" },
  { id: "archive-embossed-monogram", fit: "Cover" },
];

/**
 * Each previewed row's picture, as `preview.ts` reads it from `#preview-data`, and the Archive
 * row's highlights. A highlight is archive work, or a picture made for this row that names its
 * project; either way not of a row the table lists, so no row's pictures repeat under Archive.
 */
function previewData(previews: readonly Preview[], work: readonly Work[]): PreviewData[] {
  const rows: PreviewData[] = previews.map(({ href, id }) => {
    if (id === "curves-demo") {
      const font = versioned("/fonts/curves.woff2");
      return { $: "Specimen", href, font, poster: sources("curves-poster").src };
    }
    const item = artwork[id];
    if (!item) throw new Error(`Unknown media id: ${id}`);
    const { src, srcset } = sources(id);
    return item.video
      ? { $: "Video", href, poster: src, src: versioned(`/videos/gil-rodrigues-${id}.mp4`) }
      : { $: "Image", href, src, srcset: srcset ?? null };
  });
  const highlights = archiveHighlights.map(({ id, fit }) => {
    const piece = work.find((each) => each.id === id);
    const project =
      piece === undefined
        ? cases.find(({ slug }) => slug === artwork[id]?.project)
        : piece.from.$ === "Case"
          ? piece.from.project
          : null;
    if (project === undefined) {
      throw new Error(`Archive highlight ${id} is neither archive work nor names its project.`);
    }
    if (project?.listed === true) {
      throw new Error(`Archive highlight ${id} belongs to a row the table lists.`);
    }
    const { src, srcset } = sources(id);
    return { src, srcset: srcset ?? null, fit };
  });
  return [...rows, { $: "Cycle", href: "/all", highlights }];
}

const styles = stylex.create({
  /** Phones only: desktop starts the table on Contact's line. */
  summary: {
    display: { default: null, [media.desktop]: "none" },
    maxWidth: space.contentColumn,
    gridColumn: { default: null, [media.mobile]: "1 / -1" },
    gridRow: { default: null, [media.mobile]: 3 },
    // Phones: the table's label baseline two line intervals (64px) below the About line's, as on
    // desktop; the label's own touch inset is part of that distance.
    marginBottom: {
      default: space.groupGap,
      [media.mobile]: `calc(8 * ${space.unit} - ${space.linkLineHeight} - ${space.touchInset})`,
    },
  },
  heading: {
    marginBottom: { default: space.sectionContentGap, [media.desktop]: space.linkGap },
  },
  /**
   * The room below the table, to the page's bottom inset (the layout's last row): the pictures
   * hang from its top, on the fields from the text's left edge (`preview.ts` sizes them). The
   * whole fades as a row does: in at once, out over `motion.response`.
   */
  previews: {
    display: { default: "none", [media.desktop]: "block" },
    gridRow: 3,
    position: "relative",
    minHeight: 0,
    // Unclipped: a picture arrives from 40px above or below its place (`previewStyles.preview`)
    // and its spring overshoots; the fixed homepage viewport keeps it from sizing the page.
    pointerEvents: "none",
    opacity: { default: 0, ":is([data-shown])": 1 },
    transitionProperty: "opacity",
    transitionDuration: { default: motion.response, ":is([data-shown])": "0s" },
    transitionTimingFunction: motion.responseEasing,
  },
  /**
   * Fixed over the table's spacer, which `preview.ts` measures; clipped to the spacer's height as
   * it opens, so the picture is uncovered with Work's slide and never overlaps it.
   */
  slotFrame: {
    display: { default: "none", [media.desktop]: "block" },
    position: "fixed",
    overflow: "clip",
    pointerEvents: "none",
  },
});
