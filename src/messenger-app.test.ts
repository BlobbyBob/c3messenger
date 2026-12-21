import { afterEach, describe, expect, it } from "bun:test";
import "./messenger-app";

describe("40C3 Messenger shell", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  it("provides a semantic message view and a skip link", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    const main = root?.querySelector("main");

    expect(root?.querySelector("header")).not.toBeNull();
    expect(root?.querySelector('nav[aria-label="Primary"]')).not.toBeNull();
    expect(main?.id).toBe("main-content");
    expect(main?.querySelector("h1")?.textContent).toBe("Messages");
    expect(root?.querySelector('a[href="#main-content"]')?.textContent?.trim()).toBe(
      "Skip to content",
    );
  });

  it("allows keyboard users to focus the skip link", async () => {
    const app = document.createElement("messenger-app");
    document.body.append(app);
    await app.updateComplete;

    const root = app.shadowRoot;
    const skipLink = root?.querySelector<HTMLAnchorElement>(
      'a[href="#main-content"]',
    );
    skipLink?.focus();

    expect(root?.activeElement).toBe(skipLink);
  });
});
