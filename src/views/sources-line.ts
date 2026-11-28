import type { Html } from "@effect/ui/html";
import * as stylex from "@stylexjs/stylex";
import type { Link } from "../site.ts";
import { colors } from "../tokens.stylex.ts";
import { ui } from "../ui.ts";
import { x } from "../x.ts";

/** Where a link goes, as people read an address: no scheme, no `www.`, no trailing slash. */
function destination(href: string): string {
  const url = new URL(href);
  const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return `${url.hostname.replace(/^www\./, "")}${path}`;
}

/**
 * "Source" or "Sources", then the address each link goes to, so the parties involved (the code, a
 * site, posts) are named. The source code sits under the opening; other links end the page.
 */
export const SourcesLine = <M>(h: Html.H<M>, links: readonly Link[]) =>
  h.p.class(x(ui.prose, styles.line)).children(
    h.span.class(x(styles.label)).children(links.length === 1 ? "Source: " : "Sources: "),
    links.flatMap(({ label, href }, index) => [
      index > 0 && ", ",
      h.a
        .class(x(ui.focusRing, ui.quiet, ui.respond, styles.address))
        .attrs({
          href,
          rel: "noopener noreferrer",
          "aria-label": `${label}: ${destination(href)}`,
        })
        .children(destination(href)),
    ]),
  );

const styles = stylex.create({
  /** The name in full contrast, as the page's headings. */
  label: { color: colors.primary },
  /** The Sources line: running text, an address may break anywhere rather than overflow. */
  line: { margin: 0, color: colors.primary, overflowWrap: "anywhere" },
  /** Quiet, as the sidebar's links: bronze at rest, full contrast on hover, no underline. */
  address: { overflowWrap: "anywhere" },
});
