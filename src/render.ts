import { Effect } from "effect";
import { HtmlServer } from "@effect/ui/html";
import { collect } from "./archive.ts";
import { EffectDocument, scriptJson } from "./document.ts";
import { files as generatedFiles } from "./files.ts";
import type { Assets } from "./document.ts";
import { CasePage, ProductPage } from "./pages/case-page.ts";
import { AllPage } from "./pages/all-page.ts";
import { leadSelector, travelName, travelRule } from "./morph.ts";
import { DocPage } from "./pages/doc-page.ts";
import { setShareImage } from "./views/frame.ts";
import { HomePage } from "./pages/home-page.ts";
import { demos, livePreviews, leadOf, monoBlocks, parse, type Block } from "./markdown.ts";
import { developers } from "./site.ts";
import { previewGrid } from "./preview-frame.ts";
import type { Fit, PreviewData } from "./preview.ts";
import { media as artwork } from "./media.ts";

import { sizesFor } from "./views/article.ts";
import type { Work } from "./archive.ts";
import { media } from "./media.ts";
import { sources } from "./sources.ts";
import type { MediaSource } from "./views/article.ts";
import {
  builtProducts,
  type Case,
  cases,
  origin,
  pages,
  type Product,
  products,
  projects,
} from "./site.ts";
import { versioned } from "./versioned.ts";
import { colors, space } from "./tokens.stylex.ts";

// For the build (`vite.config.ts`): the share image comes first, since the pages link it, and the
// stamped copies of `public/` files last, once rendering has named them all.
export { ogImage } from "./og.tsx";
export { stamp, versionedCopies } from "./versioned.ts";

/** Where the rendered share image lives before stamping. */
export const shareImagePath = "/images/og-image.png";

const contentSources = import.meta.glob<string>("./content/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});
const markdown = Object.fromEntries(
  Object.entries(contentSources).map(([path, source]) => [
    path.replace(/^\.\/content\/|\.md$/g, ""),
    source,
  ]),
);

function text(slug: string): string {
  const body = markdown[slug];
  if (body === undefined) throw new Error(`Missing src/content/${slug}.md`);
  return body;
}

const projectsBySlug = new Map<string, Case | Product>(
  [...cases, ...products].map((item) => [item.slug, item]),
);

/**
 * The Markdown a reader or agent receives: a project's page as written, then its source code and
 * links, as the HTML page lists them around the text. Plain pages are served as written.
 */
function published(slug: string): string {
  const body = text(slug);
  const item = projectsBySlug.get(slug);
  if (item === undefined) return body;
  const links = [
    ...(item.repository === null ? [] : [{ label: "Source code", href: item.repository }]),
    ...item.links,
  ];
  if (links.length === 0) return body;
  const list = links.map(({ label, href }) => `- [${label}](${href})`).join("\n");
  return `${body.trimEnd()}\n\n## ${links.length === 1 ? "Source" : "Sources"}\n\n${list}\n`;
}

/** A homepage row's preview: the row's link and its page's lead image or recording (`leadOf`). */
type Preview = { href: string; id: string };

/**
 * The homepage rows with a picture to preview: a picture made for the row (`Media.preview`),
 * else its page's lead image, recording or live demo.
 */
const rowPreviews: Preview[] = projects.flatMap(({ href, slug }) => {
  const body = slug === null ? undefined : markdown[slug];
  const id =
    Object.keys(media).find((key) => media[key]?.preview === href) ??
    (body === undefined ? undefined : leadOf(body, livePreviews));
  return id === undefined ? [] : [{ href, id }];
});

/** The build-time URLs of every media id a page's blocks show, recordings included. */
function mediaSourcesOf(blocks: readonly Block[]): Record<string, MediaSource> {
  const out: Record<string, MediaSource> = {};
  for (const block of blocks) {
    if (block.type !== "media") continue;
    for (const { id } of block.items) {
      // A live demo loads no file of its own; its URLs travel in the demo assets.
      if (demos.has(id) || id in out) continue;
      const { src, srcset } = sources(id);
      out[id] = media[id]?.video
        ? { src, srcset, video: versioned(`/videos/gil-rodrigues-${id}.mp4`) }
        : { src, srcset };
    }
  }
  return out;
}

/** The page's Markdown alternates: the whole text, and the page's own source when it has one. */
function markdownAlternates(slug: string | null, name: string): string {
  const links = [
    `<link rel="alternate" type="text/markdown" href="${origin}/llms.txt" title="LLM reference for Gil Rodrigues" />`,
    `<link rel="alternate" type="text/markdown" href="${origin}/llms-full.txt" title="Full public website text for Gil Rodrigues" />`,
  ];
  if (slug !== null) {
    links.push(
      `<link rel="alternate" type="text/markdown" href="${origin}/content/${slug}.md" title="Markdown source for ${name}" />`,
    );
  }
  return links.join("\n    ");
}

/**
 * The page's travel rule, for the cross-document view transition its homepage row opens
 * (`morph.ts`): the page's name and lead picture carry their names under `scripting: none`.
 */
function travelExtras(travel: string | null): string {
  const name = travel === null ? null : travelName(travel);
  if (name === null) return "";
  return `<style>@media (scripting:none){${travelRule('[data-morph="page"]', name, "Title")}${travelRule(leadSelector, name, "Image")}}</style>`;
}

/** One plain page, rendered on the server and shipped with its state for hydration. */
async function renderDocPage(assets: Assets, page: (typeof pages)[number]): Promise<string> {
  const parsed = parse(text(page.slug));
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(
      DocPage,
      {
        page: {
          slug: page.slug,
          name: page.name,
          kind: page.kind,
          description: page.description,
        },
        title: parsed.title,
        blocks: parsed.blocks,
        mediaSources: mediaSourcesOf(parsed.blocks),
      },
      { includeProps: true },
    ),
  );
  return EffectDocument({
    assets,
    page: "DocPage",
    rendered: {
      html: rendered.html,
      head: rendered.head,
      htmlAttributes: rendered.htmlAttributes,
      bodyAttributes: rendered.bodyAttributes,
      state: HtmlServer.serializeState(rendered.state),
    },
    mono: monoBlocks(parsed.blocks),
    extras: markdownAlternates(page.slug, page.name),
  });
}

/** The archive page, rendered on the server and shipped with its state for hydration. */
async function renderAllPage(assets: Assets, work: readonly Work[]): Promise<string> {
  const blocks: Block[] = [{ type: "media", items: work.map(({ id }) => ({ id, caption: "" })) }];
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(
      AllPage,
      {
        work,
        mediaSources: mediaSourcesOf(blocks),
      },
      { includeProps: true },
    ),
  );
  return EffectDocument({
    assets,
    page: "AllPage",
    rendered: {
      html: rendered.html,
      head: rendered.head,
      htmlAttributes: rendered.htmlAttributes,
      bodyAttributes: rendered.bodyAttributes,
      state: HtmlServer.serializeState(rendered.state),
    },
    mono: false,
    extras: markdownAlternates(null, "Archive") + travelExtras("/all"),
  });
}

/**
 * One case study, rendered on the server and shipped with its state for hydration. The Heph
 * page waits for its terminal's port and still renders on the old pipeline.
 */
async function renderCasePage(assets: Assets, item: Case): Promise<string> {
  const body = text(item.slug);
  const parsed = parse(body);
  // The page's first image preloads with the HTML, since it is usually the largest paint.
  const mediaBlock = parsed.blocks.find((block) => block.type === "media");
  const hero = mediaBlock?.items[0]?.id;
  const heroExtra = (() => {
    if (mediaBlock === undefined || hero === undefined || demos.has(hero)) return "";
    const { src, srcset } = sources(hero);
    const sizes = sizesFor(mediaBlock.items.length > 1);
    return `<link rel="preload" as="image" href="${src}"${srcset ? ` imagesrcset="${srcset}" imagesizes="${sizes}"` : ""} fetchpriority="high" />`;
  })();
  const demoAssets = {
    curvesFont: versioned("/fonts/curves.woff2"),
    benDavisPlayer: versioned("/ben-davis/lottie.min.js"),
    benDavisAnimation: versioned("/ben-davis/ben-davis-hover.json"),
    hephWallpaper: sources("heph-forge"),
    converterWasm: versioned("/tools/archetypon/archetypon.wasm"),
  };
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(
      CasePage,
      {
        item: {
          slug: item.slug,
          name: item.name,
          title: item.title,
          descriptor: item.descriptor,
          date: item.date,
          headline: item.headline,
          description: item.description,
          ogDescription: item.ogDescription,
          ogImage:
            item.ogImage === undefined ? undefined : versioned(`/images/optimized/${item.ogImage}`),
          repository: item.repository,
          links: [...item.links],
        },
        title: parsed.title,
        blocks: parsed.blocks,
        mediaSources: mediaSourcesOf(parsed.blocks),
        demoAssets,
        lead: leadOf(body, livePreviews),
      },
      { includeProps: true },
    ),
  );
  return EffectDocument({
    assets,
    page: "CasePage",
    rendered: {
      html: rendered.html,
      head: rendered.head,
      htmlAttributes: rendered.htmlAttributes,
      bodyAttributes: rendered.bodyAttributes,
      state: HtmlServer.serializeState(rendered.state),
    },
    mono: monoBlocks(parsed.blocks),
    extras: markdownAlternates(item.slug, item.name) + travelExtras(`/${item.slug}`) + heroExtra,
  });
}

/**
 * One product page, rendered on the server and shipped with its state for hydration. Archetypon's
 * converter runs on its page; the others describe themselves.
 */
async function renderProductPage(assets: Assets, item: Product): Promise<string> {
  const body = text(item.slug);
  const parsed = parse(body);
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(
      ProductPage,
      {
        item: {
          slug: item.slug,
          name: item.name,
          headline: item.headline,
          description: item.description,
          repository: item.repository,
          category: item.category,
          operatingSystem: item.operatingSystem,
          converter: item.converter,
          links: [...item.links],
        },
        title: parsed.title,
        blocks: parsed.blocks,
        mediaSources: mediaSourcesOf(parsed.blocks),
        demoAssets: {
          curvesFont: versioned("/fonts/curves.woff2"),
          benDavisPlayer: versioned("/ben-davis/lottie.min.js"),
          benDavisAnimation: versioned("/ben-davis/ben-davis-hover.json"),
          hephWallpaper: sources("heph-forge"),
          converterWasm: versioned("/tools/archetypon/archetypon.wasm"),
        },
        lead: leadOf(body, livePreviews),
      },
      { includeProps: true },
    ),
  );
  return EffectDocument({
    assets,
    page: "ProductPage",
    rendered: {
      html: rendered.html,
      head: rendered.head,
      htmlAttributes: rendered.htmlAttributes,
      bodyAttributes: rendered.bodyAttributes,
      state: HtmlServer.serializeState(rendered.state),
    },
    mono: monoBlocks(parsed.blocks),
    extras: markdownAlternates(item.slug, item.name) + travelExtras(`/${item.slug}`),
  });
}

/** Machine-readable versions of the homepage, advertised to crawlers and agents. */
const homeAlternates = (): string => {
  const links: [string, string, string, string][] = [
    ["alternate", "text/markdown", "/index.html.md", "Markdown version"],
    ["alternate", "text/markdown", "/llms.txt", "LLM reference"],
    ["alternate", "text/markdown", "/llms-full.txt", "Full site text"],
    ["alternate", "application/rss+xml", "/feed.xml", "Feed"],
    ["author", "text/plain", "/humans.txt", "humans.txt"],
    ["sitemap", "application/xml", "/sitemap.xml", "Sitemap"],
    ["service-doc", "text/html", `/${developers.slug}`, developers.description],
  ];
  return links
    .map(
      ([rel, type, path, linkTitle]) =>
        `<link rel="${rel}" type="${type}" href="${origin}${path}" title="${linkTitle}" />`,
    )
    .join("\n    ");
};

/** A homepage row's title, by the row's link. */
const rowTitle = (href: string): string => `[data-portfolio] a[href="${href}"] [data-morph="row"]`;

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
 * or in keyboard focus, entering as `preview.ts`'s pictures do, and only where the room fits it.
 * Its still is a background, fetched on the first hover; it stays through the fade out. The shown
 * frame and each row's title carry their names for the trip to the row's page (`staticMorphCss`).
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

/**
 * The Archive row's pictures, in turn, as Gil picked them: presented work, no scale tests or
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

/** The homepage, rendered on the server and shipped with its state for hydration. */
async function renderHomePage(
  assets: Assets,
  work: readonly Work[],
  previews: readonly Preview[],
): Promise<string> {
  const data = previewData(previews, work);
  const rendered = await Effect.runPromise(
    HtmlServer.renderToHtml(
      HomePage,
      {
        more: work.filter(({ from }) => from.$ === "Archive" || !from.project.listed).length,
        shareImage: assets.shareImage,
      },
      { includeProps: true },
    ),
  );
  return EffectDocument({
    assets,
    page: "HomePage",
    rendered: {
      html: rendered.html,
      head: rendered.head,
      htmlAttributes: rendered.htmlAttributes,
      bodyAttributes: rendered.bodyAttributes,
      state: HtmlServer.serializeState(rendered.state),
    },
    mono: false,
    extras: [
      homeAlternates(),
      `<script type="application/json" id="preview-data">${scriptJson(data)}</script>`,
      `<style>@media (scripting:none){${staticPreviewCss(data)}}</style>`,
    ].join("\n    "),
  });
}

/** Every generated file of the site, keyed by its path in the output directory. */
export async function render(assets: Assets): Promise<Record<string, string>> {
  setShareImage(assets.shareImage);
  const work = collect(markdown);
  const files: Record<string, string> = {
    "index.html": await renderHomePage(assets, work, rowPreviews),
    "all.html": await renderAllPage(assets, work),
    ...Object.fromEntries(
      await Promise.all(
        cases.map(
          async (item) => [`${item.slug}.html`, await renderCasePage(assets, item)] as const,
        ),
      ),
    ),
    ...Object.fromEntries(
      await Promise.all(
        builtProducts.map(
          async (item) => [`${item.slug}.html`, await renderProductPage(assets, item)] as const,
        ),
      ),
    ),
    ...(await Promise.all(
      pages.map(async (page) => [`${page.slug}.html`, await renderDocPage(assets, page)] as const),
    ).then((entries) => Object.fromEntries(entries))),
    ...Object.fromEntries(
      Object.keys(markdown).map((slug) => [`content/${slug}.md`, published(slug)]),
    ),
    ...generatedFiles,
    "llms-full.txt": fullText(),
  };
  return files;
}

/** The whole public text in one Markdown file, for agents that should not crawl. */
function fullText(): string {
  const sections = [
    {
      heading: "Homepage",
      path: `${origin}/`,
      source: "/index.html.md",
      body: generatedFiles["index.html.md"] ?? "",
    },
    ...[...cases, ...pages, ...builtProducts].map(({ slug, name }) => ({
      heading: name,
      path: `${origin}/${slug}`,
      source: `/content/${slug}.md`,
      body: published(slug),
    })),
  ];
  return `# gildrb.com

> Every public page of ${origin}/ in one Markdown file.

${sections.map(({ heading, path }) => `- [${heading}](${path})`).join("\n")}

---

${sections
  .map(({ heading, path, source, body }) =>
    [`## ${heading}`, "", `Page: ${path}`, `Markdown: ${origin}${source}`, "", body.trim()].join(
      "\n",
    ),
  )
  .join("\n\n---\n\n")}
`;
}
