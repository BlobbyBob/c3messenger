import { LitElement, css, html } from "lit";
import type { C3AuthResult, C3Authenticator } from "./c3-auth";
import type { TokenStore } from "./token-store";

export class MessengerApp extends LitElement {
  static properties = {
    authenticator: { attribute: false },
    tokenStore: { attribute: false },
    authResult: { state: true },
    statusMessage: { state: true },
    isSubmitting: { state: true },
  };

  static styles = css`
    :host {
      display: block;
      min-height: 100vh;
      color: #17212b;
      background: #fff;
      font: 1rem/1.5 system-ui, sans-serif;
    }

    *,
    *::before,
    *::after {
      box-sizing: border-box;
    }

    .shell {
      display: flex;
      min-height: 100vh;
      flex-direction: column;
    }

    .skip-link {
      position: fixed;
      z-index: 1;
      inset-block-start: 1rem;
      inset-inline-start: 1rem;
      padding: 0.65rem 0.9rem;
      transform: translateY(-200%);
      border-radius: 0.25rem;
      color: #fff;
      background: #17212b;
    }

    .skip-link:focus {
      transform: translateY(0);
    }

    header {
      display: flex;
      align-items: center;
      gap: 1rem;
      min-height: 4rem;
      padding: 0.75rem clamp(1rem, 4vw, 2rem);
      border-bottom: 1px solid #d9e0e6;
    }

    .brand {
      color: inherit;
      font-weight: 700;
      text-decoration: none;
    }

    nav {
      display: flex;
      gap: 1rem;
      margin-inline-start: auto;
    }

    nav a {
      padding: 0.4rem 0;
      color: #34495e;
      text-decoration-thickness: 0.08em;
      text-underline-offset: 0.2em;
    }

    a:focus-visible,
    main:focus-visible,
    input:focus-visible,
    button:focus-visible {
      outline: 3px solid #176b87;
      outline-offset: 3px;
    }

    main {
      width: min(58rem, calc(100% - 2rem));
      margin: 0 auto;
      padding-block: clamp(2rem, 8vh, 5rem);
    }

    h1 {
      margin: 0;
      font-size: clamp(2rem, 5vw, 3rem);
      line-height: 1.1;
    }

    p {
      max-width: 42rem;
      margin-block: 1rem 0;
      color: #4a5967;
    }

    .auth-form {
      display: grid;
      gap: 0.6rem;
      max-width: 28rem;
      margin-block-start: 1.5rem;
    }

    input,
    button {
      min-height: 2.75rem;
      padding: 0.6rem 0.75rem;
      border: 1px solid #9aa8b4;
      border-radius: 0.25rem;
      font: inherit;
    }

    button {
      justify-self: start;
      color: #fff;
      background: #176b87;
      border-color: #176b87;
      cursor: pointer;
    }

    button:disabled {
      cursor: wait;
      opacity: 0.7;
    }

    .account-status {
      margin-block-start: 1.5rem;
    }

    @media (max-width: 32rem) {
      header {
        flex-wrap: wrap;
      }

      main {
        width: calc(100% - 1.5rem);
        padding-block: 2rem;
      }
    }
  `;

  declare authenticator: C3Authenticator | undefined;
  declare tokenStore: TokenStore | undefined;
  declare private authResult: C3AuthResult | null;
  declare private statusMessage: string;
  declare private isSubmitting: boolean;

  constructor() {
    super();
    this.authResult = null;
    this.statusMessage = "Enter your 40C3 API token to check access.";
    this.isSubmitting = false;
  }

  protected async firstUpdated(): Promise<void> {
    if (!this.authenticator || !this.tokenStore) {
      return;
    }

    try {
      const token = await this.tokenStore.getToken();
      if (!token || this.authResult) {
        return;
      }

      this.authResult = await this.authenticator.authenticate(token);
      this.statusMessage = "Saved token validated.";
    } catch (error) {
      this.statusMessage = errorMessage(error);
    }
  }

  protected render() {
    return html`
      <a class="skip-link" href="#main-content">Skip to content</a>
      <div class="shell">
        <header>
          <a class="brand" href="#main-content">40C3 Messenger</a>
          <nav aria-label="Primary">
            <a href="#main-content" aria-current="page">Messages</a>
          </nav>
        </header>
        <main id="main-content" tabindex="-1">
          <h1>Messages</h1>
          <p>Your conversations will appear here.</p>
          <section aria-labelledby="account-heading">
            <h2 id="account-heading">Account</h2>
            <form class="auth-form" @submit=${this.handleSubmit}>
              <label for="api-token">40C3 Bearer token</label>
              <input
                id="api-token"
                name="token"
                type="password"
                autocomplete="new-password"
                spellcheck="false"
                required
                ?disabled=${this.isSubmitting}
              />
              <button type="submit" ?disabled=${this.isSubmitting}>
                ${this.isSubmitting ? "Checking token…" : "Connect"}
              </button>
            </form>
            <p role="status" aria-live="polite" aria-atomic="true">
              ${this.statusMessage}
            </p>
            ${this.authResult
              ? html`
                  <div class="account-status">
                    <p>Signed in as ${this.authResult.username || "You"}</p>
                    <p>
                      Message access:
                      ${this.authResult.canReadMessages
                        ? "Available"
                        : "Unavailable"}
                    </p>
                    <p>
                      Sending:
                      ${this.authResult.canSend ? "Available" : "Unavailable"}
                    </p>
                  </div>
                `
              : ""}
          </section>
        </main>
      </div>
    `;
  }

  private readonly handleSubmit = async (event: Event): Promise<void> => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const token = form.querySelector<HTMLInputElement>("#api-token")?.value.trim();

    if (!token) {
      this.statusMessage = "Enter a 40C3 API token.";
      return;
    }
    if (!this.authenticator || !this.tokenStore) {
      this.statusMessage = "Authentication is not configured.";
      return;
    }

    this.authResult = null;
    this.statusMessage = "Checking token…";
    this.isSubmitting = true;

    try {
      const result = await this.authenticator.authenticate(token);
      await this.tokenStore.saveToken(token);
      this.authResult = result;
      this.statusMessage = "Token validated and saved.";
      form.reset();
    } catch (error) {
      this.statusMessage = errorMessage(error);
    } finally {
      this.isSubmitting = false;
    }
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "The token could not be validated.";
}

if (!customElements.get("messenger-app")) {
  customElements.define("messenger-app", MessengerApp);
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-app": MessengerApp;
  }
}
