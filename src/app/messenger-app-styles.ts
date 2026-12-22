import { css } from "lit";

export const messengerAppStyles = css`
    :host {
      --40c3-ink: #031202;
      --40c3-green: #75b54b;
      --40c3-dark-green: #3b5831;
      --40c3-pale: #dfeed5;
      --40c3-border: #7eae83;
      --40c3-white: #fff;
      --40c3-warning: #f28931;
      --40c3-error: #eb6f83;
      display: block;
      min-height: 100vh;
      color: var(--40c3-ink);
      background: var(--40c3-white);
      font: 1rem/1.5 "Hack", monospace;
    }

    *,
    *::before,
    *::after {
      box-sizing: border-box;
    }

    .shell {
      display: flex;
      min-height: 100vh;
      min-height: 100dvh;
      flex-direction: column;
      background: var(--40c3-pale);
    }

    .shell.contacts-mode {
      background: var(--40c3-white);
    }

    messenger-contacts-view,
    messenger-conversation-view,
    messenger-settings-view,
    messenger-new-contact-dialog {
      display: contents;
    }

    .pwa-status,
    .app-update {
      width: min(58rem, calc(100% - 2rem));
      margin-inline: auto;
    }

    .pwa-status {
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
    }

    .pwa-status p,
    .app-update p {
      margin-block: 0.5rem;
    }

    .app-update {
      display: grid;
      gap: 0.5rem;
      margin-block: 1rem;
      padding: 1rem;
      border: 1px solid var(--40c3-green);
      border-radius: 0;
    }

    .app-update h2 {
      margin: 0;
    }

    .skip-link {
      position: fixed;
      z-index: 11;
      inset-block-start: 1rem;
      inset-inline-start: 1rem;
      padding: 0.65rem 0.9rem;
      transform: translateY(-200%);
      border-radius: 0;
      color: var(--40c3-white);
      background: var(--40c3-ink);
    }

    .skip-link:focus {
      transform: translateY(0);
    }

    header {
      position: sticky;
      z-index: 10;
      inset-block-start: 0;
      display: flex;
      align-items: center;
      gap: 1.5rem;
      min-height: 4rem;
      padding: 0.5rem clamp(1rem, 4vw, 2rem);
      border-bottom: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      font-family: "Jersey 10", sans-serif;
      font-size: 1.85rem;
      line-height: 1;
      color: inherit;
      text-decoration: none;
      text-transform: uppercase;
    }

    .brand-logo {
      display: block;
      width: 1.75rem;
      height: 2.3rem;
      object-fit: contain;
    }

    nav {
      display: flex;
      gap: 0.5rem;
      margin-inline-start: auto;
    }

    nav button {
      display: grid;
      width: 3rem;
      min-height: 2.75rem;
      padding: 0.4rem;
      place-items: center;
      border-color: transparent;
      color: var(--40c3-ink);
      background: transparent;
    }

    nav button .messenger-icon {
      width: 1.65rem;
      height: 1.65rem;
    }

    nav button:hover:not(:disabled) {
      color: var(--40c3-ink);
      background: var(--40c3-pale);
    }

    nav button[aria-current="page"] {
      border-color: var(--40c3-dark-green);
      color: var(--40c3-ink);
      background: var(--40c3-pale);
      font-weight: 700;
    }

    .toast-region {
      position: fixed;
      z-index: 20;
      inset-block-start: 4.5rem;
      inset-inline-end: 1rem;
      display: grid;
      gap: 0.5rem;
      width: min(25rem, calc(100% - 2rem));
      pointer-events: none;
    }

    .toast {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      align-items: start;
      gap: 0.75rem;
      padding: 0.75rem 0.85rem;
      border: 1px solid var(--40c3-border);
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-white);
      box-shadow: 0 0.25rem 0.9rem rgb(3 18 2 / 12%);
      font-size: 0.875rem;
      pointer-events: auto;
    }

    .toast--warning {
      border-color: var(--40c3-warning);
      background: var(--40c3-pale);
    }

    .toast--error {
      border-color: var(--40c3-error);
      background: var(--40c3-pale);
    }

    .toast-dismiss {
      display: grid;
      width: 1.6rem;
      min-height: 1.6rem;
      padding: 0;
      place-items: center;
      border: 0;
      border-radius: 0;
      color: var(--40c3-dark-green);
      background: transparent;
      font-size: 1.15rem;
      line-height: 1;
    }

    .toast-dismiss:hover {
      color: var(--40c3-ink);
      background: var(--40c3-pale);
    }

    a {
      color: var(--40c3-dark-green);
    }

    a:hover {
      color: var(--40c3-ink);
    }

    a:focus-visible,
    main:focus-visible,
    input:focus-visible,
    button:focus-visible {
      outline: 3px solid var(--40c3-ink);
      outline-offset: 3px;
    }

    main {
      width: min(64rem, calc(100% - 2rem));
      margin: 0 auto;
      padding-block: clamp(1rem, 4vh, 2.5rem);
    }

    .contacts-main {
      width: 100%;
      max-width: none;
      min-height: calc(100dvh - 4rem);
      margin: 0;
      padding: 0 0 calc(5.5rem + env(safe-area-inset-bottom));
    }

    .contacts-main > h1 {
      width: min(64rem, 100%);
      margin-inline: auto;
      padding: 1.15rem clamp(1rem, 4vw, 2rem) 0.65rem;
      font-size: clamp(1.6rem, 4vw, 2rem);
    }

    h1 {
      margin: 0;
      font-family: "Jersey 10", sans-serif;
      font-size: clamp(1.7rem, 4vw, 2.25rem);
      font-weight: 400;
      line-height: 1.2;
      text-transform: uppercase;
    }

    h2 {
      font-family: "Hack", monospace;
      font-weight: 700;
      text-decoration-line: underline;
      text-decoration-color: var(--40c3-green);
      text-decoration-thickness: 0.12em;
      text-underline-offset: 0.18em;
    }

    h3 {
      font-family: "Hack", monospace;
      font-weight: 700;
    }

    p {
      max-width: 42rem;
      margin-block: 1rem 0;
      color: var(--40c3-dark-green);
    }

    main > section,
    .outgoing-messages-section,
    .contacts-toolbar {
      padding: clamp(1rem, 3vw, 1.5rem);
      border: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    main > section,
    .outgoing-messages-section {
      margin-block-start: 1rem;
      border-radius: 0;
    }

    .contacts-toolbar {
      display: grid;
      align-items: center;
      gap: 0.75rem;
      margin: 0;
      padding: 0.65rem clamp(1rem, 4vw, 2rem);
      border: 0;
      border-block: 1px solid var(--40c3-pale);
      border-radius: 0;
      background: var(--40c3-white);
    }

    .contacts-toolbar label {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    .contacts-toolbar input {
      width: 100%;
      max-width: 64rem;
      min-height: 2.8rem;
      padding-inline: 1rem;
      border-color: var(--40c3-dark-green);
      border-radius: 0;
      background: var(--40c3-pale);
    }

    .contacts-section {
      width: 100%;
      margin: 0;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
    }

    .conversation-main {
      width: 100%;
      max-width: none;
      min-height: calc(100dvh - 4rem);
      margin: 0;
      padding: 0;
    }

    .conversation-main > h1 {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    .conversation-section {
      display: flex;
      min-height: calc(100dvh - 4rem);
      flex-direction: column;
      margin: 0;
      padding: 0 0 6.2rem;
      border: 0;
      border-radius: 0;
      background: var(--40c3-white);
    }

    .contacts-section > h2 {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    .auth-form {
      display: grid;
      gap: 0.6rem;
      max-width: 28rem;
      margin-block-start: 1.5rem;
    }

    input,
    textarea,
    button {
      min-height: 2.75rem;
      padding: 0.6rem 0.75rem;
      border: 1px solid var(--40c3-dark-green);
      border-radius: 0;
      font: inherit;
    }

    input::placeholder,
    textarea::placeholder {
      color: var(--40c3-dark-green);
      opacity: 1;
    }

    button {
      justify-self: start;
      color: var(--40c3-ink);
      background: var(--40c3-green);
      border-color: var(--40c3-dark-green);
      cursor: pointer;
    }

    button:hover:not(:disabled) {
      filter: brightness(0.94);
    }

    button:disabled {
      cursor: wait;
      opacity: 0.7;
    }

    button:focus-visible,
    input:focus-visible,
    textarea:focus-visible,
    a:focus-visible {
      outline: 3px solid var(--40c3-ink);
      outline-offset: 2px;
    }

    .account-status {
      margin-block-start: 1.5rem;
    }

    .conversation-list {
      display: grid;
      gap: 0;
      margin: 0;
      padding: 0;
      list-style: none;
      background: var(--40c3-white);
    }

    .conversation {
      display: block;
      padding: 0;
    }

    .conversation + .conversation {
      border-top: 1px solid var(--40c3-pale);
    }

    .conversation h3 {
      margin: 0;
    }

    .conversation-open {
      display: grid;
      grid-template-columns: 3.25rem minmax(0, 1fr) auto;
      align-items: center;
      gap: 0 0.9rem;
      width: 100%;
      min-height: 5.2rem;
      padding: 0.7rem clamp(1rem, 4vw, 2rem);
      border: 0;
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-white);
      font-weight: 400;
      text-align: start;
    }

    .conversation-open:hover {
      background: var(--40c3-pale);
    }

    .conversation-avatar {
      display: grid;
      place-items: center;
      width: 3.25rem;
      height: 3.25rem;
      border: 2px solid var(--40c3-green);
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-pale);
      font-size: 1.25rem;
      font-weight: 650;
    }

    .conversation-details {
      display: grid;
      min-width: 0;
      gap: 0.15rem;
    }

    .conversation-name {
      display: block;
      overflow: hidden;
      color: var(--40c3-ink);
      font-size: 1rem;
      font-weight: 650;
      line-height: 1.2;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .conversation-preview {
      display: block;
      max-width: 100%;
      margin: 0;
      overflow: hidden;
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
      font-weight: 400;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .conversation-meta {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      justify-content: center;
      gap: 0.15rem;
      align-self: stretch;
      min-width: 3.2rem;
      padding-block: 0.1rem;
    }

    .conversation-time-and-delivery {
      display: flex;
      align-items: center;
      gap: 0.25rem;
    }

    .conversation-time {
      color: var(--40c3-dark-green);
      font-size: 0.75rem;
      white-space: nowrap;
    }

    .unread-indicator {
      display: grid;
      align-self: center;
      width: 1.1rem;
      height: 1.1rem;
      color: var(--40c3-dark-green);
      place-items: center;
    }

    .unread-indicator[hidden] {
      display: none;
    }

    .conversation-delivery {
      display: grid;
      width: 0.84rem;
      height: 0.84rem;
      color: var(--40c3-dark-green);
      place-items: center;
    }

    .conversation-delivery .messenger-icon {
      width: 0.84rem;
      height: 0.84rem;
    }

    .messenger-icon {
      display: block;
      width: 1.2rem;
      height: 1.2rem;
      flex: none;
      overflow: visible;
    }

    .delivery-status-icon {
      display: inline-grid;
      width: 0.84rem;
      height: 0.84rem;
      color: currentColor;
      place-items: center;
      vertical-align: middle;
    }

    .delivery-status-icon .messenger-icon {
      width: 0.84rem;
      height: 0.84rem;
    }

    .delivery-status-detail {
      display: block;
      margin-block-start: 0.2rem;
    }

    .delivery-status {
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
    }

    .conversation-thread-header {
      display: flex;
      align-items: center;
      gap: 1rem;
      min-height: 4rem;
      margin: 0;
      padding: 0.5rem clamp(1rem, 4vw, 2rem);
      border-bottom: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    .conversation-thread-header h2 {
      margin: 0;
      font-size: 1.2rem;
    }

    .conversation-thread-header > button {
      display: grid;
      width: 2.75rem;
      min-height: 2.75rem;
      padding: 0.5rem;
      place-items: center;
      border: 1px solid transparent;
      color: var(--40c3-ink);
      background: transparent;
    }

    .conversation-thread-header > button:hover:not(:disabled) {
      border-color: var(--40c3-dark-green);
      color: var(--40c3-ink);
      background: var(--40c3-pale);
    }

    .conversation-thread-header > button .messenger-icon {
      width: 1.5rem;
      height: 0.9rem;
    }

    .conversation-name-button {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      min-height: 2.5rem;
      padding: 0;
      border: 0;
      color: var(--40c3-ink);
      background: transparent;
      font-weight: 700;
    }

    .conversation-name-button:hover {
      color: var(--40c3-dark-green);
      background: transparent;
    }

    .conversation-name-edit-icon {
      display: inline-grid;
      place-items: center;
      color: var(--40c3-dark-green);
    }

    .conversation-name-edit-icon svg {
      width: 0.9rem;
      height: 0.9rem;
      fill: none;
      stroke: currentColor;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-width: 1.8;
    }

    .conversation-name-group {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 0.25rem 0.65rem;
    }

    .conversation-original-name {
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
      font-weight: 400;
    }

    .conversation-nickname-input {
      min-height: 2.5rem;
      max-width: min(22rem, 55vw);
      border-radius: 0;
    }

    .conversation-messages {
      display: grid;
      gap: 0.6rem;
      width: 100%;
      max-height: calc(100dvh - 11rem);
      margin: 0 auto;
      padding: 1rem clamp(1rem, 4vw, 2rem);
      overflow-y: auto;
      list-style: none;
    }

    .conversation-messages li {
      width: fit-content;
      max-width: min(80%, 42rem);
      padding: 0.65rem 0.85rem;
      border-radius: 0;
      background: var(--40c3-pale);
      overflow-wrap: anywhere;
    }

    .conversation-messages li.sent {
      justify-self: end;
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-green);
    }

    .conversation-messages p {
      margin-block: 0.3rem 0;
      color: inherit;
    }

    .conversation-messages .message-time-status {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.755rem;
      margin-block-start: 0.35rem;
    }

    .conversation-messages time {
      display: block;
      color: var(--40c3-dark-green);
      font-size: 0.75rem;
      text-align: end;
    }

    .conversation-messages li.sent time,
    .conversation-messages li.sent .delivery-status {
      color: var(--40c3-ink);
    }

    .conversation-messages .delivery-status {
      margin-block-start: 0.45rem;
    }

    .conversation-empty,
    .empty-state {
      padding: 1rem;
      border-radius: 0;
      background: var(--40c3-pale);
    }

    .settings-grid {
      display: grid;
      gap: 1.25rem;
      margin-block-start: 1.25rem;
    }

    .settings-grid > section {
      display: grid;
      align-content: start;
      gap: 0.75rem;
      margin: 0;
      padding: clamp(1rem, 3vw, 1.5rem);
      border: 1px solid var(--40c3-border);
      border-radius: 0;
      background: var(--40c3-white);
    }

    .settings-grid > section h2 {
      margin: 0;
      font-size: 1.15rem;
      line-height: 1.3;
    }

    .settings-grid > section p {
      margin: 0;
    }

    .settings-grid .auth-form {
      gap: 0.75rem;
      margin-block-start: 0;
    }

    .settings-grid .account-status {
      display: grid;
      gap: 0.35rem;
      margin: 0;
    }

    .settings-grid > .app-update {
      width: auto;
      max-width: none;
    }

    .message-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.75rem;
      margin-block-start: 1rem;
    }

    .contacts-section > .message-actions {
      margin: 0;
      padding: 0.75rem clamp(1rem, 4vw, 2rem);
    }

    .message-form.conversation-composer {
      position: fixed;
      z-index: 4;
      inset-inline: 0;
      inset-block-end: 0;
      display: grid;
      gap: 0.35rem;
      margin: 0;
      padding: 0.6rem clamp(1rem, 4vw, 2rem)
        calc(0.6rem + env(safe-area-inset-bottom));
      border: 0;
      border-top: 1px solid var(--40c3-border);
      background: var(--40c3-white);
    }

    .message-composer-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 2.9rem;
      align-items: end;
      gap: 0.6rem;
      width: min(64rem, 100%);
      margin-inline: auto;
    }

    .message-composer-input {
      width: 100%;
      min-height: 2.9rem;
      max-height: 7rem;
      padding: 0.7rem 1rem;
      resize: none;
      border-color: var(--40c3-dark-green);
      border-radius: 0;
      background: var(--40c3-pale);
    }

    .message-composer-row > button {
      display: grid;
      width: 2.9rem;
      min-height: 2.9rem;
      padding: 0;
      place-items: center;
      justify-self: initial;
      border: 1px solid var(--40c3-dark-green);
      border-radius: 0;
      background: var(--40c3-green);
    }

    .message-composer-row > button:hover {
      color: var(--40c3-white);
      background: var(--40c3-dark-green);
    }

    .message-composer-row svg {
      width: 1.25rem;
      height: 1.25rem;
    }

    .message-composer-row .messenger-icon {
      width: 1.45rem;
      height: 1.45rem;
    }

    .new-chat-button {
      position: fixed;
      z-index: 5;
      inset-inline-start: clamp(1rem, 4vw, 2rem);
      inset-block-end: calc(1rem + env(safe-area-inset-bottom));
      display: grid;
      width: 3.5rem;
      height: 3.5rem;
      min-height: 3.5rem;
      padding: 0;
      place-items: center;
      border: 1px solid var(--40c3-dark-green);
      border-radius: 0;
      color: var(--40c3-ink);
      background: var(--40c3-green);
      box-shadow: 0 0.25rem 0.85rem rgb(3 18 2 / 24%);
      font-size: 2rem;
      font-weight: 300;
      line-height: 1;
    }

    .new-chat-button:hover {
      color: var(--40c3-white);
      background: var(--40c3-dark-green);
    }

    .new-chat-backdrop {
      position: fixed;
      z-index: 10;
      inset: 0;
      display: grid;
      place-items: center;
      padding: 1rem;
      background: rgb(3 18 2 / 48%);
    }

    .new-chat-dialog {
      width: min(28rem, 100%);
      margin: 0;
      padding: 1.5rem;
      border: 0;
      border-radius: 0;
      background: var(--40c3-white);
      box-shadow: 0 1rem 3rem rgb(0 0 0 / 24%);
    }

    .new-chat-dialog h2 {
      margin: 0 0 1rem;
      font-size: 1.25rem;
    }

    .new-chat-form {
      display: grid;
      gap: 0.6rem;
    }

    .new-chat-form label {
      color: var(--40c3-dark-green);
      font-size: 0.9rem;
      font-weight: 600;
    }

    .new-chat-form input {
      width: 100%;
      border-radius: 0;
    }

    .new-chat-actions {
      display: flex;
      justify-content: flex-end;
      gap: 0.6rem;
      margin-block-start: 0.5rem;
    }

    .new-chat-cancel {
      border-color: transparent;
      color: var(--40c3-dark-green);
      background: transparent;
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    @media (min-width: 56rem) {
      .settings-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .settings-grid > section:last-child {
        grid-column: 1 / -1;
      }
    }

    @media (max-width: 40rem) {
      header {
        flex-wrap: wrap;
      }

      main {
        width: calc(100% - 1rem);
        padding-block: 0.75rem;
      }

      .contacts-toolbar {
        padding-inline: 0.75rem;
      }

      .conversation-messages li {
        max-width: 90%;
      }

      .conversation-open {
        grid-template-columns: 3rem minmax(0, 1fr) auto;
        gap: 0 0.7rem;
        padding-inline: 0.75rem;
      }

      .conversation-avatar {
        width: 3rem;
        height: 3rem;
      }
    }
`;
