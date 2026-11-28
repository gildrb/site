import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { Article } from "../views/article.ts";
import { x } from "../x.ts";
import { caseStyles, frame, frameHead } from "../views/frame.ts";
import { origin, person } from "../site.ts";

/** A page's figure: the media id and its caption. */
const MediaItem = Schema.Struct({
  id: Schema.String,
  caption: Schema.String,
});

/** One parsed block of a page's Markdown (`markdown.ts`). */
const BlockSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literals(["h2", "h3"]), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("p"), text: Schema.String }),
  Schema.Struct({ type: Schema.Literal("list"), items: Schema.Array(Schema.String) }),
  Schema.Struct({ type: Schema.Literal("media"), items: Schema.Array(MediaItem) }),
  Schema.Struct({
    type: Schema.Literal("code"),
    language: Schema.String,
    title: Schema.String,
    code: Schema.String,
  }),
]);

export const MediaSources = Schema.Record(
  Schema.String,
  Schema.Struct({
    src: Schema.String,
    srcset: Schema.optional(Schema.String),
    video: Schema.optional(Schema.String),
  }),
);

export const DocPageProps = Schema.Struct({
  page: Schema.Struct({
    slug: Schema.String,
    name: Schema.String,
    kind: Schema.String,
    description: Schema.String,
  }),
  title: Schema.String,
  blocks: Schema.Array(BlockSchema),
  mediaSources: MediaSources,
});

/**
 * A plain page (about, contact, …) written in `src/content/<slug>.md`. Static: it holds no state
 * of its own; the email button in the sidebar owns its.
 */
export const DocPage = Html.component({
  name: "DocPage",
  props: DocPageProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: ({ props }) =>
    frameHead({
      url: `${origin}/${props.page.slug}`,
      title: `${person.name} → ${props.page.name}`,
      type: "website",
      description: props.page.description,
      home: false,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": props.page.kind,
        "@id": `${origin}/${props.page.slug}#page`,
        url: `${origin}/${props.page.slug}`,
        name: props.title,
        description: props.page.description,
        inLanguage: "en",
        // About and contact pages are about the person; the others about the site.
        ...(props.page.kind === "WebPage"
          ? { about: { "@id": `${origin}/#website` } }
          : { mainEntity: { "@id": `${origin}/#person` } }),
      },
    }),
  view: (h) => {
    const { page, title, blocks, mediaSources } = h.props;
    return frame(h, {
      current: page.name,
      home: false,
      heading: false,
      children: [
        h.article.class(x(caseStyles.column, caseStyles.phoneItem)).children(
          Article(h, {
            title,
            blocks,
            eager: true,
            reading: false,
            mediaSources,
          }),
        ),
      ],
    });
  },
});
