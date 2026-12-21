import { LitElement, css, html } from "lit";

export class MessengerApp extends LitElement {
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
    main:focus-visible {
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
        </main>
      </div>
    `;
  }
}

if (!customElements.get("messenger-app")) {
  customElements.define("messenger-app", MessengerApp);
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-app": MessengerApp;
  }
}
