import { Effect } from "effect";
import { HtmlHydrate } from "@effect/ui/html";
import { signalHydrationComplete } from "./hydrated.ts";

/**
 * Hydrates what the server rendered of an Effect UI page: the state script carries every
 * instance's state and the root's props, so the page comes alive without refetching or
 * rebuilding anything. The shell marks which component owns the page (`data-page`); only that
 * page's module (and the demos it shows) loads.
 *
 * Once every instance has adopted its server nodes, `gildrb:hydrated` fires: page scripts that
 * decorate the hydrated tree (the homepage preview) wait for it.
 */
const app = document.getElementById("app");
const stateElement = document.getElementById("state");
if (app === null || stateElement === null || stateElement.textContent === null) {
  throw new Error("The page carries no server state to hydrate.");
}

const state = JSON.parse(stateElement.textContent);

switch (app.dataset.page) {
  case "HomePage":
    void import("./pages/home-page.ts").then((module) =>
      Effect.gen(function* () {
        const props = yield* HtmlHydrate.decodeProps(module.HomePage, state);
        const root = yield* HtmlHydrate.hydrateEffect(module.HomePage, props, app, state);
        yield* root.adopted;
        signalHydrationComplete();
        yield* Effect.never;
      }).pipe(
        Effect.scoped,
        Effect.tapCause((cause) => Effect.sync(() => console.error("hydration failed:", cause))),
        Effect.runFork,
      ),
    );
    break;
  case "DocPage":
    void import("./pages/doc-page.ts").then((module) =>
      Effect.gen(function* () {
        const props = yield* HtmlHydrate.decodeProps(module.DocPage, state);
        const root = yield* HtmlHydrate.hydrateEffect(module.DocPage, props, app, state);
        yield* root.adopted;
        signalHydrationComplete();
        yield* Effect.never;
      }).pipe(
        Effect.scoped,
        Effect.tapCause((cause) => Effect.sync(() => console.error("hydration failed:", cause))),
        Effect.runFork,
      ),
    );
    break;
  case "AllPage":
    void import("./pages/all-page.ts").then((module) =>
      Effect.gen(function* () {
        const props = yield* HtmlHydrate.decodeProps(module.AllPage, state);
        const root = yield* HtmlHydrate.hydrateEffect(module.AllPage, props, app, state);
        yield* root.adopted;
        signalHydrationComplete();
        yield* Effect.never;
      }).pipe(
        Effect.scoped,
        Effect.tapCause((cause) => Effect.sync(() => console.error("hydration failed:", cause))),
        Effect.runFork,
      ),
    );
    break;
  case "CasePage":
    void import("./pages/case-page.ts").then((module) =>
      Effect.gen(function* () {
        const props = yield* HtmlHydrate.decodeProps(module.CasePage, state);
        const root = yield* HtmlHydrate.hydrateEffect(module.CasePage, props, app, state);
        yield* root.adopted;
        signalHydrationComplete();
        yield* Effect.never;
      }).pipe(
        Effect.scoped,
        Effect.tapCause((cause) => Effect.sync(() => console.error("hydration failed:", cause))),
        Effect.runFork,
      ),
    );
    break;
  case "ProductPage":
    void import("./pages/case-page.ts").then((module) =>
      Effect.gen(function* () {
        const props = yield* HtmlHydrate.decodeProps(module.ProductPage, state);
        const root = yield* HtmlHydrate.hydrateEffect(module.ProductPage, props, app, state);
        yield* root.adopted;
        signalHydrationComplete();
        yield* Effect.never;
      }).pipe(
        Effect.scoped,
        Effect.tapCause((cause) => Effect.sync(() => console.error("hydration failed:", cause))),
        Effect.runFork,
      ),
    );
    break;
  case undefined:
    throw new Error("The page does not name its component (no data-page on #app).");
  default:
    throw new Error(`Unknown page component: ${app.dataset.page}`);
}
