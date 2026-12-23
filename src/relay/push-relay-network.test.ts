import { describe, expect, it } from "bun:test";
import type { Agent } from "node:https";
import type { PushSubscriptionData } from "./push-relay";
import { createValidatedPushSender } from "./push-relay-network";

describe("validated push delivery", () => {
  it("rejects loopback DNS answers before the HTTPS connection proceeds", async () => {
    let deliveryStarted = false;
    const sender = createValidatedPushSender({
      resolve: async () => [{ address: "127.0.0.1", family: 4 }],
      sendNotification: async (_subscription, _payload, options) => {
        deliveryStarted = true;
        if (!options?.agent) throw new Error("The guarded agent is missing.");
        await resolveWithAgent(options.agent, "push.example.test");
        return { statusCode: 201, body: "", headers: {} };
      },
    });

    await expect(
      sender.send(subscription, '{"type":"new-messages"}'),
    ).rejects.toThrow("Non-public push endpoint address rejected.");
    expect(deliveryStarted).toBe(true);
  });

  it("rejects IPv4 and IPv6 loopback literals before starting a request", async () => {
    let deliveryStarted = false;
    const sender = createValidatedPushSender({
      sendNotification: async () => {
        deliveryStarted = true;
        return { statusCode: 201, body: "", headers: {} };
      },
    });

    await expect(
      sender.send(
        { ...subscription, endpoint: "https://127.0.0.1/device" },
        '{"type":"new-messages"}',
      ),
    ).rejects.toThrow("Non-public push endpoint address rejected.");
    await expect(
      sender.send(
        { ...subscription, endpoint: "https://[::1]/device" },
        '{"type":"new-messages"}',
      ),
    ).rejects.toThrow("Non-public push endpoint address rejected.");
    expect(deliveryStarted).toBe(false);
  });

  it("rejects addresses in deployment-specific internal ranges", async () => {
    const sender = createValidatedPushSender({
      resolve: async () => [{ address: "8.8.8.8", family: 4 }],
      blockedCidrs: ["8.8.8.0/24"],
      sendNotification: async (_subscription, _payload, options) => {
        if (!options?.agent) throw new Error("The guarded agent is missing.");
        await resolveWithAgent(options.agent, "push.example.test");
        return { statusCode: 201, body: "", headers: {} };
      },
    });

    await expect(
      sender.send(subscription, '{"type":"new-messages"}'),
    ).rejects.toThrow("Non-public push endpoint address rejected.");
  });

  it("fails when a configured blocked CIDR is invalid", () => {
    expect(() =>
      createValidatedPushSender({ blockedCidrs: ["10.0.0.0/99"] }),
    ).toThrow("Invalid push relay blocked CIDR: 10.0.0.0/99");
  });

  it("rejects a public hostname if any DNS answer is private", async () => {
    const sender = createValidatedPushSender({
      resolve: async () => [
        { address: "8.8.8.8", family: 4 },
        { address: "10.0.0.12", family: 4 },
      ],
      sendNotification: async (_subscription, _payload, options) => {
        if (!options?.agent) throw new Error("The guarded agent is missing.");
        await resolveWithAgent(options.agent, "push.example.test");
        return { statusCode: 201, body: "", headers: {} };
      },
    });

    await expect(
      sender.send(subscription, '{"type":"new-messages"}'),
    ).rejects.toThrow("Non-public push endpoint address rejected.");
  });

  it("resolves and connects to the current public address for every delivery", async () => {
    const answers = ["8.8.8.8", "1.1.1.1"];
    const connectedAddresses: string[] = [];
    let lookups = 0;
    const sender = createValidatedPushSender({
      resolve: async (hostname) => {
        expect(hostname).toBe("push.example.test");
        return [{ address: answers[lookups++]!, family: 4 }];
      },
      sendNotification: async (target, _payload, options) => {
        expect(target.endpoint).toBe(subscription.endpoint);
        if (!options?.agent) throw new Error("The guarded agent is missing.");
        const address = await resolveWithAgent(
          options.agent,
          "push.example.test",
        );
        connectedAddresses.push(address);
        return { statusCode: 201, body: "", headers: {} };
      },
    });

    await sender.send(subscription, '{"type":"new-messages"}');
    await sender.send(subscription, '{"type":"new-messages"}');

    expect(lookups).toBe(2);
    expect(connectedAddresses).toEqual(answers);
  });

  it("rejects IPv6 addresses outside global unicast", async () => {
    for (const address of ["fd12:3456::1", "3fff::1"]) {
      const sender = createValidatedPushSender({
        resolve: async () => [{ address, family: 6 }],
        sendNotification: async (_subscription, _payload, options) => {
          if (!options?.agent) throw new Error("The guarded agent is missing.");
          await resolveWithAgent(options.agent, "push.example.test");
          return { statusCode: 201, body: "", headers: {} };
        },
      });

      await expect(
        sender.send(subscription, '{"type":"new-messages"}'),
      ).rejects.toThrow("Non-public push endpoint address rejected.");
    }
  });

  it("allows a global IPv6 webhook address", async () => {
    let connectedAddress = "";
    const sender = createValidatedPushSender({
      resolve: async () => [
        { address: "2606:4700:4700::1111", family: 6 },
      ],
      sendNotification: async (_subscription, _payload, options) => {
        if (!options?.agent) throw new Error("The guarded agent is missing.");
        connectedAddress = await resolveWithAgent(
          options.agent,
          "push.example.test",
        );
        return { statusCode: 201, body: "", headers: {} };
      },
    });

    await sender.send(subscription, '{"type":"new-messages"}');

    expect(connectedAddress).toBe("2606:4700:4700::1111");
  });
});

const subscription: PushSubscriptionData = {
  endpoint: "https://push.example.test/device",
  keys: { p256dh: "AQIDBA", auth: "BQYHCA" },
};

function resolveWithAgent(agent: Agent, hostname: string): Promise<string> {
  const lookup = agent.options.lookup;
  if (!lookup) throw new Error("The agent does not have a DNS lookup hook.");
  return new Promise((resolve, reject) => {
    lookup(hostname, {}, (error, address) => {
      if (error) reject(error);
      else if (typeof address !== "string") {
        reject(new Error("The guarded lookup did not select one address."));
      } else {
        resolve(address);
      }
    });
  });
}
