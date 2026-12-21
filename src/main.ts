import "./styles.css";
import { createC3Authenticator } from "./c3-auth";
import { createC3MessageClient } from "./c3-messages";
import { createC3Transport } from "./c3-transport";
import { createBrowserMessageStore } from "./message-store";
import { createBrowserOutboxStore } from "./outbox-store";
import { MessengerApp } from "./messenger-app";
import { createBrowserTokenStore } from "./token-store";

const app = document.querySelector("messenger-app");
if (!(app instanceof MessengerApp)) {
  throw new Error("The messenger app element is missing.");
}

const transport = createC3Transport({
  baseUrl: "https://api.events.ccc.de/",
});
app.authenticator = createC3Authenticator(transport);
app.messageClient = createC3MessageClient(transport);
app.messageStore = createBrowserMessageStore();
app.outboxStore = createBrowserOutboxStore();
app.tokenStore = createBrowserTokenStore();
