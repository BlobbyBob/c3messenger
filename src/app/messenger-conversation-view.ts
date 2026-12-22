import { LitElement, html } from "lit";
import type { C3AuthResult } from "../c3/c3-auth";
import type { MessageDraft } from "../storage/draft-store";
import {
  formatMessageTimestamp,
  renderMessageStatus,
  type DirectConversation,
} from "./messenger-model";
import { messengerIcon } from "./messenger-icons";
import { dispatchMessengerEvent } from "./messenger-events";

export class MessengerConversationView extends LitElement {
  static properties = {
    conversation: { attribute: false },
    draft: { attribute: false },
    authResult: { attribute: false },
    isSending: { type: Boolean },
    isClearingData: { type: Boolean },
    isMarkingMessagesRead: { type: Boolean },
    isLoadingMessages: { type: Boolean },
    pwaUpdateApplying: { type: Boolean },
    isEditingNickname: { state: true },
  };

  declare conversation: DirectConversation | null;
  declare draft: MessageDraft;
  declare authResult: C3AuthResult | null;
  declare isSending: boolean;
  declare isClearingData: boolean;
  declare isMarkingMessagesRead: boolean;
  declare isLoadingMessages: boolean;
  declare pwaUpdateApplying: boolean;
  declare private isEditingNickname: boolean;

  constructor() {
    super();
    this.conversation = null;
    this.draft = { recipient: "", body: "" };
    this.authResult = null;
    this.isSending = false;
    this.isClearingData = false;
    this.isMarkingMessagesRead = false;
    this.isLoadingMessages = false;
    this.pwaUpdateApplying = false;
    this.isEditingNickname = false;
  }

  protected createRenderRoot(): HTMLElement {
    return this;
  }

  private emit<T>(type: string, detail: T): void {
    dispatchMessengerEvent(this, type, detail);
  }

  private async beginNicknameEdit(): Promise<void> {
    this.isEditingNickname = true;
    await this.updateComplete;
    const input = this.querySelector<HTMLInputElement>(
      ".conversation-nickname-input",
    );
    input?.focus();
    input?.select();
  }

  private handleNicknameKeydown(event: KeyboardEvent): void {
    const input = event.currentTarget as HTMLInputElement;
    if (event.key === "Escape") {
      input.value = this.conversation?.nickname ?? "";
      this.isEditingNickname = false;
    } else if (event.key === "Enter") {
      event.preventDefault();
      input.blur();
    }
  }

  private handleNicknameChange(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const username = input.dataset.peer;
    if (!username) return;
    this.emit("nickname-change", {
      username,
      nickname: input.value.trim(),
    });
    this.isEditingNickname = false;
  }

  private handleDraftInput(event: Event): void {
    const input = event.currentTarget as HTMLTextAreaElement;
    const form = input.closest("form");
    const recipient = form?.querySelector<HTMLInputElement>(
      "#message-recipient",
    );
    if (!recipient) return;
    this.emit("draft-change", {
      recipient: recipient.value,
      body: input.value,
    });
  }

  private handleSend(event: Event): void {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    this.emit("send-message", {
      recipient:
        form
          .querySelector<HTMLInputElement>("#message-recipient")
          ?.value.trim() ?? "",
      body: form.querySelector<HTMLTextAreaElement>("#message-body")?.value ?? "",
    });
  }

  protected render() {
    const conversation = this.conversation;
    return html`
      <section
        class="conversation-section"
        aria-labelledby="conversation-title"
        aria-busy=${this.isLoadingMessages ? "true" : "false"}
      >
        <div class="conversation-thread-header">
          <button
            type="button"
            aria-label="Back to conversations"
            ?disabled=${this.isClearingData || this.isMarkingMessagesRead}
            @click=${() => this.emit("close-conversation", undefined)}
          >
            ${messengerIcon("arrow-left")}
            <span class="sr-only">Back to conversations</span>
          </button>
          <h2 id="conversation-title">
            ${conversation
              ? conversation.username
                ? this.isEditingNickname
                  ? html`<div class="conversation-name-group">
                      <input
                        class="conversation-nickname-input"
                        aria-label="Nickname for ${conversation.username}"
                        data-peer=${conversation.username}
                        autocomplete="off"
                        placeholder=${conversation.displayName}
                        .value=${conversation.nickname}
                        ?disabled=${this.isClearingData}
                        @change=${(event: Event) =>
                          this.handleNicknameChange(event)}
                        @blur=${() => {
                          this.isEditingNickname = false;
                        }}
                        @keydown=${(event: KeyboardEvent) =>
                          this.handleNicknameKeydown(event)}
                      />
                      ${conversation.nickname
                        ? html`<span class="conversation-original-name">
                            ${conversation.displayName}
                          </span>`
                        : ""}
                    </div>`
                  : html`
                      <div class="conversation-name-group">
                        <button
                          class="conversation-name-button"
                          type="button"
                          aria-label="Edit nickname for ${conversation.displayName}"
                          @click=${() => this.beginNicknameEdit()}
                        >
                          <span>
                            ${conversation.nickname || conversation.displayName}
                          </span>
                          <span
                            class="conversation-name-edit-icon"
                            aria-hidden="true"
                          >
                            <svg viewBox="0 0 24 24">
                              <path
                                d="m16 4 4 4M4 20l4-.8L20 7.2 16.8 4 4.8 16Z"
                              ></path>
                            </svg>
                          </span>
                        </button>
                        ${conversation.nickname
                          ? html`<span class="conversation-original-name">
                              ${conversation.displayName}
                            </span>`
                          : ""}
                      </div>
                    `
                : conversation.nickname || conversation.displayName
              : "New Direct conversation"}
          </h2>
        </div>
        ${conversation
          ? html`
              <ul
                class="conversation-messages"
                aria-label="Messages with ${conversation.displayName}"
              >
                ${[...conversation.messages]
                  .reverse()
                  .map(
                    (message) => html`
                      <li
                        class=${message.direction === "sent"
                          ? "sent"
                          : "received"}
                        aria-label=${message.direction === "sent"
                          ? "Sent Message"
                          : "Received Message"}
                      >
                        ${message.subject && message.subject !== message.body
                          ? html`<p><strong>${message.subject}</strong></p>`
                          : ""}
                        <p>${message.body}</p>
                        ${renderMessageStatus(message, "details")}
                        <div class="message-time-status">
                          <time datetime=${message.timestamp}>
                            ${formatMessageTimestamp(message.timestamp)}
                          </time>
                          ${renderMessageStatus(message, "inline")}
                        </div>
                      </li>
                    `,
                  )}
              </ul>
            `
          : html`<p class="conversation-empty">
              ${this.authResult?.canSend
                ? "Send a Message to start this conversation."
                : "Connect an account with Message access to start this conversation."}
            </p>`}
      </section>
      ${this.authResult
        ? html`
            <form
              class="message-form conversation-composer"
              aria-label="Message composer"
              @submit=${(event: Event) => this.handleSend(event)}
            >
              <input
                id="message-recipient"
                name="recipient_username"
                type="hidden"
                .value=${conversation
                  ? conversation.username ?? ""
                  : this.draft.recipient}
              />
              <div class="message-composer-row">
                <textarea
                  class="message-composer-input"
                  id="message-body"
                  name="body"
                  rows="1"
                  aria-label="Message"
                  placeholder="Message"
                  required
                  .value=${this.draft.body}
                  @input=${(event: Event) => this.handleDraftInput(event)}
                  ?disabled=${this.isSending ||
                  this.isClearingData ||
                  this.pwaUpdateApplying}
                ></textarea>
                <button
                  type="submit"
                  aria-label="Send message"
                  ?disabled=${this.isSending ||
                  this.isClearingData ||
                  !this.authResult.canSend}
                >
                  ${messengerIcon("box-fairydust")}
                </button>
              </div>
            </form>
          `
        : ""}
    `;
  }
}

if (!customElements.get("messenger-conversation-view")) {
  customElements.define(
    "messenger-conversation-view",
    MessengerConversationView,
  );
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-conversation-view": MessengerConversationView;
  }
}
