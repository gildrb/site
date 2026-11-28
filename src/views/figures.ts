import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { ui } from "../ui.ts";
import { x } from "../x.ts";

/**
 * Sets an ISO date (`2026-09-08`, `2026-09`) or a range of years (`2018–2026`) in steady
 * columns: tabular digits, proportional hyphens and dashes. Only the digits take `tnum`; the
 * spacing is corrected so the figures read at the density of their row.
 */
export const Figures = <M>(h: Html.H<M>, text: string): View.Children<M, never> =>
  text
    .split(/(\d+|-|–)/)
    .filter((part) => part !== "")
    .map((part) =>
      part === "-"
        ? h.span.class(x(ui.separator)).children(part)
        : part === "–"
          ? h.span.class(x(ui.rangeDash)).children(part)
          : /^\d+$/.test(part)
            ? h.span.class(x(ui.figures)).children(part)
            : part,
    );
