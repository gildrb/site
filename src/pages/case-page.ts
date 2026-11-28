import { Component } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema } from "effect";
/** The heavy demos load in chunks of their own: most case studies show none of them. */
const Specimen = Component.lazy("Specimen", () =>
  import("../components/curves.ts").then((module) => module.Specimen),
);
const Fold = Component.lazy("Fold", () =>
  import("../components/ben-davis.ts").then((module) => module.Fold),
);
const Terminal = Component.lazy("Terminal", () =>
  import("../components/heph.ts").then((module) => module.Terminal),
);
const Converter = Component.lazy("Converter", () =>
  import("../components/archetypon.ts").then((module) => module.Converter),
);
import { Row } from "../views/row.ts";
import { SourcesLine } from "../views/sources-line.ts";
import { Article, type Demo, type MediaSource } from "../views/article.ts";
import { caseStyles, frame, frameHead } from "../views/frame.ts";
import { origin, person, type Project, projects } from "../site.ts";
import { x } from "../x.ts";

/** The build-time URLs the page's live figures load. */
const DemoAssets = Schema.Struct({
  curvesFont: Schema.String,
  benDavisPlayer: Schema.String,
  benDavisAnimation: Schema.String,
  hephWallpaper: Schema.Struct({
    src: Schema.String,
    srcset: Schema.optional(Schema.String),
  }),
  /** Archetypon's engine, on its page only. */
  converterWasm: Schema.String,
});

const Link = Schema.Struct({ label: Schema.String, href: Schema.String });

const Blocks = Schema.Array(
  Schema.Union([
    Schema.Struct({ type: Schema.Literals(["h2", "h3"]), text: Schema.String }),
    Schema.Struct({ type: Schema.Literal("p"), text: Schema.String }),
    Schema.Struct({ type: Schema.Literal("list"), items: Schema.Array(Schema.String) }),
    Schema.Struct({
      type: Schema.Literal("media"),
      items: Schema.Array(Schema.Struct({ id: Schema.String, caption: Schema.String })),
    }),
    Schema.Struct({
      type: Schema.Literal("code"),
      language: Schema.String,
      title: Schema.String,
      code: Schema.String,
    }),
  ]),
);

const MediaSource = Schema.Struct({
  src: Schema.String,
  srcset: Schema.optional(Schema.String),
  video: Schema.optional(Schema.String),
});

const MediaSourcesField = Schema.Record(Schema.String, MediaSource);

/** The parsed page text, the picture the homepage previews, and the demos' build-time URLs. */
const CaseArticleProps = {
  title: Schema.String,
  blocks: Blocks,
  mediaSources: MediaSourcesField,
  demoAssets: DemoAssets,
  lead: Schema.optional(Schema.String),
};

type DemoAssetsData = {
  curvesFont: string;
  benDavisPlayer: string;
  benDavisAnimation: string;
  hephWallpaper: { src: string; srcset?: string | undefined };
  converterWasm: string;
};

/** The live demos on the page: each figure's component and the props that do not depend on it. */
function demosOf<M>(h: Html.H<M>, assets: DemoAssetsData): Demo<M> {
  return (id, banner, sizes) => {
    switch (id) {
      case "heph-demo":
        return Terminal(h, {
          key: "heph-demo",
          props: {
            fill: banner,
            wallpaper: {
              src: assets.hephWallpaper.src,
              srcset: assets.hephWallpaper.srcset,
              sizes,
            },
          },
          fallback: () => h.span,
        });
      case "curves-demo":
        return Specimen(h, {
          key: "curves-demo",
          props: { fill: banner, cover: false, font: assets.curvesFont, running: true },
          fallback: () => h.span,
        });
      case "ben-davis-demo":
        return Fold(h, {
          key: "ben-davis-demo",
          props: {
            fill: banner,
            player: assets.benDavisPlayer,
            animation: assets.benDavisAnimation,
          },
          fallback: () => h.span,
        });
      default:
        return false;
    }
  };
}

/**
 * The three projects after this one in the homepage's order, wrapping round to the newest;
 * projects with no page of Gil's (`slug` null) are left out. Products with a site of their own
 * stay.
 */
function next(href: string): Project[] {
  const own = projects.filter((project) => project.slug !== null);
  const at = own.findIndex((project) => project.href === href);
  return [1, 2, 3]
    .map((step) => own[(at + step) % own.length])
    .filter((project): project is Project => project !== undefined && project.href !== href);
}

/** The next projects: one empty line below the text, on desktop at the column's foot. */
function Next(h: Html.H<never>, list: readonly Project[]) {
  return h.nav
    .class(x(caseStyles.column, caseStyles.phoneItem, caseStyles.next))
    .attr("aria-label", "More projects")
    .children(
      h.div
        .class(x(caseStyles.nextList))
        .children(list.map((project, index) => Row(h, project, index === 0, false))),
    );
}

const CaseItem = Schema.Struct({
  slug: Schema.String,
  name: Schema.String,
  title: Schema.String,
  descriptor: Schema.String,
  date: Schema.String,
  headline: Schema.String,
  description: Schema.String,
  ogDescription: Schema.String,
  /** A stamped site path (see `versioned`), when the page has its own preview image. */
  ogImage: Schema.optional(Schema.String),
  repository: Schema.NullOr(Schema.String),
  links: Schema.Array(Link),
});

/** Every case study: an article with a banner, its lead picture travelling from the homepage. */
export const CasePage = Html.component({
  name: "CasePage",
  props: Schema.Struct({ item: CaseItem, ...CaseArticleProps }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: ({ props }) =>
    frameHead({
      url: `${origin}/${props.item.slug}`,
      title: props.item.headline,
      type: "article",
      description: props.item.description,
      shareDescription: props.item.ogDescription,
      image: props.item.ogImage,
      home: false,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "Article",
        "@id": `${origin}/${props.item.slug}#case-study`,
        url: `${origin}/${props.item.slug}`,
        headline: props.title,
        description: props.item.description,
        ...(props.item.ogImage === undefined ? {} : { image: `${origin}${props.item.ogImage}` }),
        about: {
          "@type": "CreativeWork",
          name: props.item.title,
          dateCreated: props.item.date,
          genre: props.item.descriptor,
          creator: { "@id": `${origin}/#person` },
        },
        author: {
          "@type": "Person",
          "@id": `${origin}/#person`,
          name: person.name,
          url: `${origin}/`,
        },
        inLanguage: "en",
      },
    }),
  view: (h) => {
    const { item, title, blocks, mediaSources, demoAssets, lead } = h.props;
    return frame(h, {
      current: item.name,
      home: false,
      heading: false,
      children: [
        h.article.class(x(caseStyles.column, caseStyles.phoneItem)).children(
          Article(h, {
            title,
            blocks,
            eager: true,
            reading: true,
            lead,
            mediaSources,
            demo: demosOf(h, demoAssets),
            codeLine:
              item.repository === null
                ? undefined
                : SourcesLine(h, [{ label: "Source code", href: item.repository }]),
            sourcesLine: item.links.length > 0 ? SourcesLine(h, item.links) : undefined,
          }),
        ),
        Next(h, next(`/${item.slug}`)),
      ],
    });
  },
});

const ProductItem = Schema.Struct({
  slug: Schema.String,
  name: Schema.String,
  headline: Schema.String,
  description: Schema.String,
  repository: Schema.String,
  category: Schema.String,
  operatingSystem: Schema.String,
  converter: Schema.Boolean,
  links: Schema.Array(Link),
});

/** A product: an article on what it solves, with Archetypon's converter right after the opening. */
export const ProductPage = Html.component({
  name: "ProductPage",
  props: Schema.Struct({ item: ProductItem, ...CaseArticleProps }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: ({ props }) =>
    frameHead({
      url: `${origin}/${props.item.slug}`,
      title: props.item.headline,
      type: "website",
      description: props.item.description,
      home: false,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "@id": `${origin}/${props.item.slug}#software`,
        url: `${origin}/${props.item.slug}`,
        name: props.item.name,
        description: props.item.description,
        applicationCategory: props.item.category,
        operatingSystem: props.item.operatingSystem,
        ...(props.item.converter ? { browserRequirements: "Requires WebAssembly" } : {}),
        offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
        isAccessibleForFree: true,
        codeRepository: props.item.repository,
        author: {
          "@type": "Person",
          "@id": `${origin}/#person`,
          name: person.name,
          url: `${origin}/`,
        },
        inLanguage: "en",
      },
    }),
  view: (h) => {
    const { item, title, blocks, mediaSources, demoAssets, lead } = h.props;
    return frame(h, {
      current: item.name,
      home: false,
      heading: false,
      children: [
        h.article.class(x(caseStyles.column, caseStyles.phoneItem)).children(
          Article(h, {
            title,
            blocks,
            eager: true,
            reading: true,
            lead,
            mediaSources,
            demo: demosOf(h, demoAssets),
            codeLine: SourcesLine(h, [{ label: "Source code", href: item.repository }]),
            sourcesLine: item.links.length > 0 ? SourcesLine(h, item.links) : undefined,
            tool: !item.converter
              ? undefined
              : Converter(h, {
                  key: "converter",
                  props: { wasm: demoAssets.converterWasm },
                  fallback: () => h.span,
                }),
          }),
        ),
        Next(h, next(`/${item.slug}`)),
      ],
    });
  },
});
