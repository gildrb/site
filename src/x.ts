import * as stylex from "@stylexjs/stylex";

/** Anything `stylex.props` accepts: a style, `false`, `null`, or a nested array of them. */
export type Style = stylex.StyleXArray<stylex.CompiledStyles | boolean | null | undefined>;

/**
 * The class names of StyleX styles, for an Effect UI builder's `.class`: the same styles the
 * Preact views spread through `stylex.props`, which also sets inline styles for values StyleX
 * cannot precompile — none of these are, so the class list is the whole prop.
 */
export function x(...styles: ReadonlyArray<Style>): string {
  const { className } = stylex.props(...styles);
  return className ?? "";
}
