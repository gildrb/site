import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { ArchiveGrid } from "../views/archive.ts";
import { frame, frameHead } from "../views/frame.ts";
import { cases, origin, person } from "../site.ts";

/** The case study a piece of archive work belongs to, as the tile names it. */
const Project = Schema.Struct({
  slug: Schema.String,
  name: Schema.String,
  title: Schema.String,
  date: Schema.String,
});

const WorkSchema = Schema.Struct({
  id: Schema.String,
  from: Schema.Union([
    Schema.Struct({ $: Schema.Literal("Case"), project: Project }),
    Schema.Struct({ $: Schema.Literal("Archive") }),
  ]),
});

export const AllPageProps = Schema.Struct({
  work: Schema.Array(WorkSchema),
  mediaSources: Schema.Record(
    Schema.String,
    Schema.Struct({
      src: Schema.String,
      srcset: Schema.optional(Schema.String),
      video: Schema.optional(Schema.String),
    }),
  ),
});

/** The archive: the artwork of every case study as one grid of images, newest first. */
export const AllPage = Html.component({
  name: "AllPage",
  props: AllPageProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: ($) => $.model,
  head: () =>
    frameHead({
      url: `${origin}/all`,
      title: `${person.name} → Archive`,
      type: "website",
      description: `Logos, typefaces, identities and websites by ${person.name}.`,
      home: false,
      jsonLd: {
        "@context": "https://schema.org",
        "@type": "CollectionPage",
        "@id": `${origin}/all#page`,
        url: `${origin}/all`,
        name: `Archive of work by ${person.name}`,
        isPartOf: { "@id": `${origin}/#website` },
        about: { "@id": `${origin}/#person` },
        author: { "@id": `${origin}/#person` },
        hasPart: cases.map(({ slug }) => ({ "@id": `${origin}/${slug}#case-study` })),
      },
    }),
  view: (h) => {
    const { work, mediaSources } = h.props;
    return frame(h, {
      current: "Archive",
      home: false,
      heading: true,
      children: [ArchiveGrid(h, work, mediaSources)],
    });
  },
});
