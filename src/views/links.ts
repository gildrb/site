import type { View } from "@effect/ui";
import type { Html } from "@effect/ui/html";
import { contacts, profiles, signature, type Link } from "../site.ts";
import { media, rootMarker, space } from "../tokens.stylex.ts";
import { ui, untranslated } from "../ui.ts";
import * as stylex from "@stylexjs/stylex";
import { x, type Style } from "../x.ts";

/** Where the links stand: an inner page's sidebar, the homepage's, or the homepage list's end. */
type Place = "Page" | "Home" | "List";

/** The signature ("© 2026 Gil Rodrigues"), on a label's line. */
export const Signature = <M>(h: Html.H<M>, style: Style) =>
  h.p.class(x(ui.label, style)).children(signature);

/**
 * Contact, then the profile links, then the signature on desktop. Phones set Links and Contact
 * side by side, Links on the left. `email` is the copy button: a component in the page shell.
 */
export const Links = <M>(h: Html.H<M>, place: Place, email: View.Content<M>) => {
  const link = (item: Link, placement: Style, me: boolean) =>
    h.a
      .class(x(ui.quiet, ui.respond, ui.focusRing, styles.link, placement))
      .attrs({
        href: item.href,
        rel: me ? "me noopener noreferrer" : "noopener noreferrer",
        itemProp: place === "List" || !me ? undefined : "sameAs",
        ...untranslated,
      })
      .children(h.span.attr("data-nosnippet", "").children(item.label));
  return h.nav
    .class(x(ui.text, styles.links, placeStyle(place)))
    .attrs({
      "aria-label": "Public profiles and contact",
      "data-home-links": place === "Home" ? "" : undefined,
    })
    .children(
      h.div
        .class(x(styles.linkGroup))
        .children(
          h.p
            .class(x(ui.label, styles.label, styles.contactLabel))
            .children(h.span.attr("data-nosnippet", "").children("Contact")),
          email,
          ...contacts.map((item) => link(item, null, false)),
        ),
      h.div
        .class(x(styles.linkGroup, styles.profiles))
        .children(
          h.p
            .class(x(ui.label, styles.label, styles.profileLabel, styles.profileGroup))
            .children(h.span.attr("data-nosnippet", "").children("Links")),
          ...profiles.map((item) => link(item, styles.profileGroup, true)),
        ),
      Signature(h, [styles.label, styles.sidebarSignature]),
    );
};

function placeStyle(place: Place): Style {
  switch (place) {
    case "Page":
      return styles.page;
    case "Home":
      return styles.home;
    case "List":
      return styles.list;
    default: {
      const _: never = place;
      return _;
    }
  }
}

const linksStyles = stylex.create({
  links: {
    display: "flex",
    flexDirection: { default: "column", [media.mobile]: "row" },
    rowGap: space.linkGap,
    gridColumn: { default: null, [media.mobile]: "1 / -1" },
  },
  /** Phones: after the page's content, one empty line below it; the signature follows. */
  page: {
    order: { default: null, [media.mobile]: 6 },
    marginTop: { default: null, [media.mobile]: space.groupGap },
  },
  home: {
    display: { default: "flex", [media.mobile]: "none" },
    // Desktop: beside the lists, so the Projects label stands on Contact's line.
    gridRow: 2,
    alignSelf: { default: null, [media.desktop]: "start" },
  },
  /** Phones: one empty line below Archive, as a later group's label stands below its rows. */
  list: {
    display: { default: "none", [media.mobile]: "flex" },
    paddingTop: `calc(8 * ${space.unit} - ${space.linkLineHeight} - ${space.touchInset})`,
    paddingBottom: space.touchInset,
  },
  /** Desktop: one list, as if ungrouped. Phones: Links and Contact side by side (`profiles`). */
  linkGroup: {
    display: { default: "contents", [media.mobile]: "flex" },
    flexDirection: "column",
    rowGap: space.linkGap,
    flex: { default: null, [media.mobile]: "1 1 0" },
    minWidth: 0,
  },
  /** Phones: Links first, on the left half; Contact takes the right half. */
  profiles: {
    order: { default: null, [media.mobile]: -1 },
    flex: { default: null, [media.mobile]: "0 0 50%" },
  },
  label: { width: "fit-content" },
  profileLabel: { marginTop: { default: null, [media.desktop]: space.sidebarBaselinePitch } },
  /** Desktop: under the profile links, a label's pitch below, as Links stands below Contact. */
  sidebarSignature: {
    display: { default: "none", [media.desktop]: "block" },
    marginTop: space.sidebarBaselinePitch,
    whiteSpace: "nowrap",
  },
  /** Compact (a dense homepage too short for the whole sidebar, see `align.ts`): contact stays. */
  profileGroup: {
    display: {
      default: null,
      [stylex.when.ancestor("[data-compact]", rootMarker)]: { [media.desktop]: "none" },
    },
  },
  link: {
    paddingBlock: `calc(${space.linkGap} / 2)`,
    marginBlock: `calc(${space.linkGap} / -2)`,
  },
  contactLabel: {
    marginTop: {
      default: `calc(${space.sectionGap} - ${space.sectionContentGap})`,
      [media.desktop]: 0,
      [media.mobile]: 0,
    },
  },
});

const styles = linksStyles;
