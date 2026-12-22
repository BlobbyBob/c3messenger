import { LitElement, html } from "lit";
import { dispatchMessengerEvent } from "./messenger-events";

export class MessengerNewContactDialog extends LitElement {
  static properties = {
    isOpen: { type: Boolean },
    isClearingData: { type: Boolean },
    error: { type: String },
  };

  declare isOpen: boolean;
  declare isClearingData: boolean;
  declare error: string;

  constructor() {
    super();
    this.isOpen = false;
    this.isClearingData = false;
    this.error = "";
  }

  protected createRenderRoot(): HTMLElement {
    return this;
  }

  private emit(type: string, detail?: unknown): void {
    dispatchMessengerEvent(this, type, detail);
  }

  protected updated(changedProperties: Map<PropertyKey, unknown>): void {
    if (!changedProperties.has("isOpen")) return;
    if (this.isOpen) {
      this.querySelector<HTMLInputElement>("#new-contact-username")?.focus();
    } else {
      this.querySelector<HTMLButtonElement>(".new-chat-button")?.focus();
    }
  }

  private handleKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      this.emit("new-contact-close");
      return;
    }
    if (event.key !== "Tab") return;

    const focusableElements = Array.from(
      this.querySelectorAll<HTMLElement>(
        ".new-chat-dialog input:not(:disabled), .new-chat-dialog button:not(:disabled)",
      ),
    );
    const first = focusableElements[0];
    const last = focusableElements.at(-1);
    if (!first || !last) return;
    const root = this.getRootNode();
    if (!(root instanceof ShadowRoot)) return;

    if (event.shiftKey && root.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (
      !event.shiftKey &&
      root.activeElement === last
    ) {
      event.preventDefault();
      first.focus();
    }
  }

  private handleSubmit(event: Event): void {
    event.preventDefault();
    const username = this.querySelector<HTMLInputElement>(
      "#new-contact-username",
    )?.value.trim();
    this.emit("new-contact-submit", username ?? "");
  }

  protected render() {
    return html`
      ${this.isOpen
        ? html`
            <div
              class="new-chat-backdrop"
              @click=${(event: MouseEvent) => {
                if (event.target === event.currentTarget) {
                  this.emit("new-contact-close");
                }
              }}
            >
              <section
                class="new-chat-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="new-chat-heading"
                @keydown=${(event: KeyboardEvent) =>
                  this.handleKeydown(event)}
              >
                <h2 id="new-chat-heading">Start a new chat</h2>
                <form
                  class="new-chat-form"
                  @submit=${(event: Event) => this.handleSubmit(event)}
                >
                  <label for="new-contact-username">
                    Contact username
                  </label>
                  <input
                    id="new-contact-username"
                    name="contact_username"
                    type="text"
                    autocomplete="off"
                    placeholder="Enter a 40C3 username"
                    required
                    ?disabled=${this.isClearingData}
                    @input=${() => this.emit("new-contact-input")}
                  />
                  ${this.error
                    ? html`<p role="alert">${this.error}</p>`
                    : ""}
                  <div class="new-chat-actions">
                    <button
                      class="new-chat-cancel"
                      type="button"
                      @click=${() => this.emit("new-contact-close")}
                    >
                      Cancel
                    </button>
                    <button type="submit" ?disabled=${this.isClearingData}>
                      Start chat
                    </button>
                  </div>
                </form>
              </section>
            </div>
          `
        : ""}
      <button
        class="new-chat-button"
        type="button"
        aria-label="Start a Direct conversation"
        ?disabled=${this.isClearingData}
        @click=${() => this.emit("new-contact-open")}
      >
        <span aria-hidden="true">+</span>
      </button>
    `;
  }
}

if (!customElements.get("messenger-new-contact-dialog")) {
  customElements.define(
    "messenger-new-contact-dialog",
    MessengerNewContactDialog,
  );
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-new-contact-dialog": MessengerNewContactDialog;
  }
}
