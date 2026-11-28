// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { Ssr } from "@effect/ui/html/testing";
import { TestHost } from "@effect/ui/testing";
import { Email, EmailMessage } from "./components/email.ts";

test("email copies and shows Copied", async () => {
  const program = Effect.gen(function* () {
    const ssr = yield* Ssr.ssr(Email, {});
    expect(ssr.adopted).toContain("/Email[email]");
    const button = ssr.container.querySelector("button");
    expect(button?.textContent).toContain("g@gildrb.com");
    // Send the message through the root first: isolates component logic from DOM delivery.
    ssr.root.send(EmailMessage.ClickedCopy());
    yield* Effect.sleep("50 millis");
    expect(ssr.model?.state).toBe("copied");
    expect(button?.textContent).toContain("Copied");
  });
  await Effect.runPromise(
    program.pipe(Effect.scoped, Effect.provide([TestHost.layer(), TestClock.layer()])),
  );
});
