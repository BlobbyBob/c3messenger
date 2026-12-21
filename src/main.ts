import "./styles.css";
import { createC3Authenticator } from "./c3-auth";
import { createc3Transport } from "./c3-transport";
import { MessengerApp } from "./messenger-app";
import { createBrowserTokenStore } from "./token-store";

const app = document.querySelector("messenger-app");
if (!(app instanceof MessengerApp)) {
  throw new Error("The messenger app element is missing.");
}

app.authenticator = createC3Authenticator(
  createc3Transport({ baseUrl: "https://api.events.ccc.de/" }),
);
app.tokenStore = createBrowserTokenStore();
