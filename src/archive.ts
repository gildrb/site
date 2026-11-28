import { parse } from "./markdown.ts";
import { type Media, media as artwork } from "./media.ts";
import { type Case, cases } from "./site.ts";

/**
 * The artwork's width as a percentage of the column, as CSS: the whole column for a screenshot
 * or recording, which shows whole at its own ratio; 60% for a logo mark, so a mark and a
 * screenshot read at one optical size.
 */
export function share(item: Media): string {
  return item.mark ? "60" : "100";
}

/**
 * One piece of artwork and where it comes from: a case study, or the archive alone for work
 * that has no project page.
 */
export type Work = { id: string; from: { $: "Case"; project: Case } | { $: "Archive" } };

/**
 * The archive: every `archive` media item, newest case first, each case's in its page's order and
 * then those tagged with its `project`; last the items that belong to no case, in `media.ts`
 * order.
 */
export function collect(markdown: Readonly<Record<string, string>>): Work[] {
  const entries = Object.entries(artwork).filter(([, item]) => item.archive === true);
  for (const [id, { project }] of entries) {
    if (project !== undefined && !cases.some(({ slug }) => slug === project)) {
      throw new Error(`Archive media ${id} names an unknown project: ${project}`);
    }
  }
  const work: Work[] = cases.flatMap((project) => {
    const body = markdown[project.slug];
    if (body === undefined) throw new Error(`Missing src/content/${project.slug}.md`);
    const ids = parse(body).blocks.flatMap((block) =>
      block.type === "media" ? block.items.map(({ id }) => id) : [],
    );
    const tagged = entries.filter(([, item]) => item.project === project.slug).map(([id]) => id);
    return [...ids, ...tagged]
      .filter((id, index, all) => artwork[id]?.archive === true && all.indexOf(id) === index)
      .map((id) => ({ id, from: { $: "Case", project } }));
  });
  const shown = new Set(work.map(({ id }) => id));
  const alone: Work[] = entries
    .filter(([id]) => !shown.has(id))
    .map(([id]) => ({ id, from: { $: "Archive" } }));
  return [...work, ...alone];
}

/** The work's label and where it leads: the case study, or the archive opened on this work. */
export function destination(work: TileWork): { label: string; href: string } {
  switch (work.from.$) {
    case "Case":
      return { label: work.from.project.name, href: `/${work.from.project.slug}` };
    case "Archive":
      return { label: "Archive", href: `/all?open=${work.id}` };
    default: {
      const _: never = work.from;
      return _;
    }
  }
}

/** What `?sort=` on the archive page orders by; archive-only work has no date. */
export function sortData(work: TileWork): Record<string, string> {
  switch (work.from.$) {
    case "Case": {
      const { date, title } = work.from.project;
      return { "data-date": date, "data-title": title };
    }
    case "Archive":
      return { "data-date": "", "data-title": "Archive" };
    default: {
      const _: never = work.from;
      return _;
    }
  }
}

// One work a row in the content column, each at its own ratio. Phones take the viewport less
// the two 12px gutters, up to the column's 496px, where the page centres on it (`layout.tsx`);
// tablets the viewport less the sidebar's room; desktop the column's 496px.
export const workSizes =
  "(max-width: 767px) min(calc(100vw - 24px), 496px), (max-width: 815px) calc(100vw - 320px), 496px";

/**
 * A work as a tile shows it: the artwork's id and the project's naming fields. A full `Case`
 * is one; the page's props carry just these.
 */
export type TileWork = {
  id: string;
  from:
    | { $: "Case"; project: { name: string; slug: string; title: string; date: string } }
    | { $: "Archive" };
};

/**
 * How a work's image loads: the archive's first image is its largest paint, so it comes first;
 * the next few load with the page; everything below waits until it is near.
 */
export type Load = "first" | "eager" | "lazy";
