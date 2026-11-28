import { readdirSync } from "node:fs";
import { versioned } from "./versioned.ts";

const images = readdirSync("public/images/optimized");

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

/** The responsive variants of `gil-rodrigues-<id>-<width>.<ext>`, or the single vector file. */
export function sources(id: string): { src: string; srcset?: string } {
  const pattern = new RegExp(`^gil-rodrigues-${id}(?:-(\\d+))?\\.\\w+$`);
  const files = images
    .map((file) => ({ file, width: Number(file.match(pattern)?.[1]) }))
    .filter(({ file }) => pattern.test(file))
    .toSorted((left, right) => left.width - right.width);
  const widest = files.findLast(({ width }) => width <= 960) ?? files[0];
  if (!widest) throw new Error(`No image files for media id: ${id}`);
  const src = versioned(`/images/optimized/${widest.file}`);
  if (!widest.width) return { src };
  const srcset = files
    .map(({ file, width }) => `${versioned(`/images/optimized/${file}`)} ${width}w`)
    .join(", ");
  return { src, srcset };
}
