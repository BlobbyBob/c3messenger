import { LitElement, html } from "lit";
import type { OutboxMessage } from "../storage/outbox-store";
import {
  conversationDeliveryStatus,
  formatShortMessageTimestamp,
  messageStatusIcon,
  nameInitial,
  renderMessageStatus,
  toConversationMessage,
  type DirectConversation,
} from "./messenger-model";
import { messengerIcon } from "./messenger-icons";
import { dispatchMessengerEvent } from "./messenger-events";

export class MessengerContactsView extends LitElement {
  static properties = {
    conversations: { attribute: false },
    queuedMessages: { attribute: false },
    hasAuthResult: { type: Boolean },
    messagesStatus: { type: String },
    contactSearch: { type: String },
    hasMoreMessages: { type: Boolean },
    isLoadingMessages: { type: Boolean },
    isSynchronizingMessages: { type: Boolean },
    isClearingData: { type: Boolean },
    isMarkingMessagesRead: { type: Boolean },
  };

  declare conversations: DirectConversation[];
  declare queuedMessages: OutboxMessage[];
  declare hasAuthResult: boolean;
  declare messagesStatus: string;
  declare contactSearch: string;
  declare hasMoreMessages: boolean;
  declare isLoadingMessages: boolean;
  declare isSynchronizingMessages: boolean;
  declare isClearingData: boolean;
  declare isMarkingMessagesRead: boolean;

  constructor() {
    super();
    this.conversations = [];
    this.queuedMessages = [];
    this.hasAuthResult = false;
    this.messagesStatus = "";
    this.contactSearch = "";
    this.hasMoreMessages = false;
    this.isLoadingMessages = false;
    this.isSynchronizingMessages = false;
    this.isClearingData = false;
    this.isMarkingMessagesRead = false;
  }

  protected createRenderRoot(): HTMLElement {
    return this;
  }

  private emit<T>(type: string, detail: T): void {
    dispatchMessengerEvent(this, type, detail);
  }

  protected render() {
    const searchTerm = this.contactSearch.trim().toLowerCase();
    const filteredConversations = this.conversations.filter((conversation) =>
      [
        conversation.displayName,
        conversation.nickname,
        conversation.username ?? "",
        conversation.messages[0]?.subject ?? "",
        conversation.messages[0]?.body ?? "",
      ]
        .join(" ")
        .toLowerCase()
        .includes(searchTerm),
    );

    return html`
      <div class="contacts-toolbar">
        <label class="sr-only" for="contact-search">
          Search Contacts
        </label>
        <input
          id="contact-search"
          type="search"
          aria-label="Search Contacts"
          placeholder="Search Contacts"
          .value=${this.contactSearch}
          @input=${(event: Event) =>
            this.emit(
              "contact-search",
              (event.currentTarget as HTMLInputElement).value,
            )}
        />
      </div>
      <section
        class="contacts-section"
        aria-labelledby="conversations-heading"
        aria-busy=${this.isLoadingMessages ? "true" : "false"}
      >
        <h2 class="sr-only" id="conversations-heading">
          Direct conversations
        </h2>
        ${filteredConversations.length > 0
          ? html`
              <ul
                class="conversation-list"
                aria-label="Recent Direct conversations"
              >
                ${filteredConversations.map(
                  ({ key, displayName, nickname, messages }) => {
                    const unreadCount = messages.filter(
                      (message) =>
                        message.direction === "received" &&
                        message.read === false,
                    ).length;
                    const latestMessage = messages[0];
                    const contactName = nickname || displayName;
                    const preview = latestMessage
                      ? `${latestMessage.direction === "sent" ? "You: " : ""}${latestMessage.body}`
                      : "No messages yet";
                    const deliveryStatus =
                      latestMessage?.direction === "sent"
                        ? conversationDeliveryStatus(latestMessage)
                        : null;
                    const deliveryIcon = latestMessage
                      ? messageStatusIcon(latestMessage)
                      : null;
                    const previewId = `conversation-preview-${encodeURIComponent(key)}`;
                    const metadataId = `conversation-metadata-${encodeURIComponent(key)}`;

                    return html`
                      <li class="conversation">
                        <h3>
                          <button
                            type="button"
                            class="conversation-open"
                            aria-label="Open conversation with ${contactName}"
                            aria-describedby="${previewId} ${metadataId}"
                            ?disabled=${this.isClearingData ||
                            this.isMarkingMessagesRead}
                            @click=${() => this.emit("open-conversation", key)}
                          >
                            <span
                              class="conversation-avatar"
                              aria-hidden="true"
                            >
                              ${nameInitial(contactName)}
                            </span>
                            <span class="conversation-details">
                              <span class="conversation-name">
                                ${contactName}
                              </span>
                              <span
                                class="conversation-preview"
                                id=${previewId}
                              >
                                ${preview}
                              </span>
                            </span>
                            <span class="conversation-meta" id=${metadataId}>
                              <span class="conversation-time-and-delivery">
                                ${latestMessage
                                  ? html`
                                      <time
                                        class="conversation-time"
                                        datetime=${latestMessage.timestamp}
                                      >
                                        ${formatShortMessageTimestamp(
                                          latestMessage.timestamp,
                                        )}
                                      </time>
                                    `
                                  : html`<span class="conversation-time"></span>`}
                                <span
                                  class="unread-indicator"
                                  aria-label="${unreadCount} unread message${unreadCount === 1 ? "" : "s"}"
                                  ?hidden=${unreadCount === 0}
                                >
                                  ${messengerIcon("star")}
                                </span>
                                ${deliveryStatus && deliveryIcon
                                  ? html`
                                      <span
                                        class="conversation-delivery"
                                        aria-label=${deliveryStatus}
                                        title=${deliveryStatus}
                                      >
                                        ${messengerIcon(deliveryIcon)}
                                        <span class="sr-only">
                                          ${deliveryStatus}
                                        </span>
                                      </span>
                                    `
                                  : ""}
                              </span>
                            </span>
                          </button>
                        </h3>
                      </li>
                    `;
                  },
                )}
              </ul>
            `
          : this.conversations.length > 0
            ? html`<p class="empty-state">No Contacts match your search.</p>`
            : this.messagesStatus === "No recent Messages."
              ? html`<p class="empty-state">
                  No recent Messages. Start a Direct conversation to create a
                  Contact.
                </p>`
              : !this.hasAuthResult
                ? html`<p class="empty-state">
                    Connect an account in Settings to load Contacts and start a
                    Direct conversation.
                  </p>`
                : ""}
        <div class="message-actions">
          ${this.hasMoreMessages
            ? html`
                <button
                  type="button"
                  aria-label="Load older messages"
                  ?disabled=${this.isLoadingMessages ||
                  this.isSynchronizingMessages ||
                  this.isClearingData}
                  @click=${() => this.emit("load-older", undefined)}
                >
                  ${this.isSynchronizingMessages
                    ? "Synchronizing…"
                    : this.isLoadingMessages
                      ? "Loading…"
                      : "Load older messages"}
                </button>
              `
            : ""}
        </div>
      </section>
      ${this.queuedMessages.length > 0
        ? html`
            <section
              class="outgoing-messages-section"
              aria-labelledby="outgoing-heading"
            >
              <h2 id="outgoing-heading">Outgoing Messages</h2>
              <ul aria-label="Outgoing Messages">
                ${this.queuedMessages.map(
                  (message) => html`
                    <li>
                      <p><strong>To ${message.recipientUsername}</strong></p>
                      <p>${message.body}</p>
                      ${renderMessageStatus(toConversationMessage(message))}
                      <button
                        type="button"
                        aria-label="Open conversation with ${message.recipientUsername}"
                        @click=${() =>
                          this.emit(
                            "open-conversation",
                            `peer:${message.recipientUsername}`,
                          )}
                      >
                        Open conversation
                      </button>
                    </li>
                  `,
                )}
              </ul>
            </section>
          `
        : ""}
    `;
  }
}

if (!customElements.get("messenger-contacts-view")) {
  customElements.define("messenger-contacts-view", MessengerContactsView);
}

declare global {
  interface HTMLElementTagNameMap {
    "messenger-contacts-view": MessengerContactsView;
  }
}
