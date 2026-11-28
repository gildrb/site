/**
 * The case-study Markdown subset, as data: what a page's `src/content/<slug>.md` parses into.
 * Pure and shared by the server and the browser; the views render it (see `views/article.ts`).
 */

export type Block =
  | { type: "h2" | "h3" | "p"; text: string }
  | { type: "list"; items: readonly string[] }
  | { type: "media"; items: readonly { id: string; caption: string }[] }
  | { type: "code"; language: string; title: string; code: string };

/** Figures that are live components rather than files in `media.ts`. */
export const demos = new Set(["heph-demo", "curves-demo", "ben-davis-demo"]);

const mediaLine = /^!\[(.*)\]\(media:([a-z0-9-]+)\)$/;

/** The images a page opens with, before any text: a banner, framed by the table's hairline. */
export function bannerOf(blocks: readonly Block[]): Extract<Block, { type: "media" }> | undefined {
  const [first] = blocks;
  return first?.type === "media" ? first : undefined;
}

/**
 * The first recording or image a page shows, the banner where it opens with one. Live demos
 * count where `live` names them; the others are passed over for the next file (`demos`). The
 * homepage previews its row with it (`home.tsx`).
 */
export function leadOf(markdown: string, live: ReadonlySet<string>): string | undefined {
  return parse(markdown)
    .blocks.flatMap((block) => (block.type === "media" ? block.items : []))
    .find(({ id }) => !demos.has(id) || live.has(id))?.id;
}

/** Parses the case-study Markdown subset. */
export function parse(markdown: string): { title: string; blocks: Block[] } {
  const [titleLine = "", ...lines] = markdown.replaceAll("\r\n", "\n").trim().split("\n");
  if (!titleLine.startsWith("# ")) throw new Error("Case Markdown must begin with one # title.");
  const blocks: Block[] = [];
  // The figures an unbroken run of media lines makes; any other line ends the run.
  let mediaRun: { id: string; caption: string }[] = [];
  const flushMedia = () => {
    if (mediaRun.length > 0) blocks.push({ type: "media", items: mediaRun });
    mediaRun = [];
  };
  for (let index = 0; index < lines.length;) {
    const line = lines[index] ?? "";
    const figure = line.match(mediaLine);
    if (!line) {
      flushMedia();
      index += 1;
    } else if (line.startsWith("## ") || line.startsWith("### ")) {
      flushMedia();
      blocks.push({ type: line.startsWith("## ") ? "h2" : "h3", text: line.replace(/^#+ /, "") });
      index += 1;
    } else if (figure) {
      mediaRun.push({ caption: figure[1] ?? "", id: figure[2] ?? "" });
      index += 1;
    } else if (line.startsWith("```")) {
      flushMedia();
      const end = lines.indexOf("```", index + 1);
      if (end === -1) throw new Error("Unclosed fenced code block.");
      blocks.push({
        type: "code",
        language: line.match(/^```(\S*)/)?.[1] ?? "",
        title: line.match(/title="([^"]+)"/)?.[1] ?? "",
        code: lines.slice(index + 1, end).join("\n"),
      });
      index = end + 1;
    } else if (line.startsWith("- ")) {
      flushMedia();
      const items: string[] = [];
      for (; lines[index]?.startsWith("- "); index += 1) items.push((lines[index] ?? "").slice(2));
      blocks.push({ type: "list", items });
    } else {
      flushMedia();
      const text: string[] = [];
      for (; /^(?!#|```|- |!\[)./.test(lines[index] ?? ""); index += 1)
        text.push(lines[index] ?? "");
      if (text.length === 0) throw new Error(`Case Markdown cannot parse the line: ${line}`);
      blocks.push({ type: "p", text: text.join(" ") });
    }
  }
  flushMedia();
  return { title: titleLine.slice(2), blocks };
}

// --- contents anchors and rhythm (shared with the views) ---

/** A heading's text without its inline Markdown, as the contents list shows it. */
export function plain(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[`*]/g, "")
    .trim();
}

type Heading = { id: string; text: string };

export type Anchor = Heading & { top: boolean };
/**
 * Every heading's anchor, by block index, and whether it opens a part of the page. A `##` always
 * does; a `###` does before the first `##` (case studies have none) and is a subheading after it.
 */
export function anchors(blocks: readonly Block[]): Map<number, Anchor> {
  const found = new Map<number, Anchor>();
  const used = new Set<string>();
  let chapter = false;
  blocks.forEach((block, index) => {
    if (block.type !== "h2" && block.type !== "h3") return;
    if (block.type === "h2") chapter = true;
    const text = plain(block.text);
    const base =
      text
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "part";
    let id = base;
    for (let count = 2; used.has(id); count += 1) id = `${base}-${count}`;
    used.add(id);
    found.set(index, { id, text, top: block.type === "h2" || !chapter });
  });
  return found;
}

/** What a block is, for the space above it. */
export type Kind = "part" | "subheading" | "text" | "figure";

/** The space above a block; see `gap`. */
export type Spacing = "partGap" | "headingGap" | "lineGap";

/**
 * The page's vertical rhythm, on the 24px line: a part opens two lines below what came before, a
 * heading sits 8px above its own text, and every other block is one line from the last.
 */
export function gap(kind: Kind, previous: Kind | null): Spacing | null {
  if (previous === null) return null;
  if (kind === "part") return "partGap";
  if (previous === "part" || previous === "subheading") return "headingGap";
  return "lineGap";
}

/** Whether a page shows code or a live demo, so it preloads the monospace face. */
export function monoBlocks(blocks: readonly Block[]): boolean {
  return blocks.some(
    (block) =>
      block.type === "code" ||
      (block.type === "media" && block.items.some(({ id }) => demos.has(id))),
  );
}

/** Live demos the homepage can preview as they run; other demos give way to a file. */
export const livePreviews: ReadonlySet<string> = new Set(["curves-demo"]);
