import { lookup } from "node:dns/promises";
import { Agent, type AgentOptions } from "node:https";
import * as ipaddr from "ipaddr.js";
import * as webpush from "web-push";
import type { PushSubscriptionData } from "./push-relay";

const additionalNonPublicRanges = [ipaddr.parseCIDR("3fff::/20")];

type PushAddress = {
  address: string;
  family: number;
};

type PushAddressResolver = (hostname: string) => Promise<PushAddress[]>;
type PushNotificationRequest = typeof webpush.sendNotification;

interface ValidatedPushSenderOptions {
  resolve?: PushAddressResolver;
  sendNotification?: PushNotificationRequest;
  blockedCidrs?: readonly string[];
}

export function createValidatedPushSender({
  resolve = resolveAddresses,
  sendNotification = webpush.sendNotification,
  blockedCidrs = [],
}: ValidatedPushSenderOptions = {}): {
  send(subscription: PushSubscriptionData, payload: string): Promise<void>;
} {
  const parsedBlockedCidrs = [
    ...additionalNonPublicRanges,
    ...parseBlockedCidrs(blockedCidrs),
  ];
  return {
    async send(subscription, payload) {
      const endpoint = new URL(subscription.endpoint);
      if (endpoint.protocol !== "https:") {
        throw new Error("Push subscription endpoints must use HTTPS.");
      }
      const hostname = endpoint.hostname.replace(/^\[|\]$/g, "");
      if (ipaddr.isValid(hostname)) {
        const address = ipaddr.process(hostname);
        const family = address.kind() === "ipv4" ? 4 : 6;
        if (!isPublicAddress(hostname, family, parsedBlockedCidrs)) {
          throw new Error("Non-public push endpoint address rejected.");
        }
      }

      const agent = new Agent({
        lookup: createValidatedLookup(resolve, parsedBlockedCidrs),
      });
      try {
        await sendNotification(subscription, payload, { agent });
      } finally {
        agent.destroy();
      }
    },
  };
}

function createValidatedLookup(
  resolve: PushAddressResolver,
  blockedCidrs: ReturnType<typeof ipaddr.parseCIDR>[],
): NonNullable<AgentOptions["lookup"]> {
  return (hostname, options, callback) => {
    // Validate addresses in the connection lookup to avoid a check-then-resolve race.
    void resolve(hostname).then(
      (addresses) => {
        if (
          addresses.length === 0 ||
          addresses.some(({ address, family }) =>
            !isPublicAddress(address, family, blockedCidrs)
          )
        ) {
          callback(
            new Error("Non-public push endpoint address rejected."),
            "",
            0,
          );
          return;
        }

        const requestedFamily =
          typeof options === "number" ? options : options.family;
        const eligibleAddresses =
          requestedFamily === undefined || requestedFamily === 0
            ? addresses
            : addresses.filter(({ family }) => family === requestedFamily);
        const selectedAddresses = options.all
          ? eligibleAddresses
          : eligibleAddresses.slice(0, 1);
        if (selectedAddresses.length === 0) {
          callback(
            new Error("The push endpoint has no address for this family."),
            "",
            0,
          );
          return;
        }
        if (options.all) {
          callback(null, selectedAddresses);
          return;
        }
        const selected = selectedAddresses[0]!;
        callback(null, selected.address, selected.family);
      },
      (error: unknown) => {
        callback(
          error instanceof Error ? error : new Error(String(error)),
          "",
          0,
        );
      },
    );
  };
}

async function resolveAddresses(hostname: string): Promise<PushAddress[]> {
  return lookup(hostname, { all: true, verbatim: true });
}

function isPublicAddress(
  address: string,
  family: number,
  blockedCidrs: ReturnType<typeof ipaddr.parseCIDR>[],
): boolean {
  if (!ipaddr.isValid(address)) return false;

  const parsed = ipaddr.process(address);
  if (
    (parsed.kind() === "ipv4" && family !== 4) ||
    (parsed.kind() === "ipv6" && family !== 6) ||
    parsed.range() !== "unicast"
  ) {
    return false;
  }
  if (
    blockedCidrs.some(
      ([range, prefix]) =>
        range.kind() === parsed.kind() && parsed.match(range, prefix),
    )
  ) {
    return false;
  }
  return (
    parsed.kind() !== "ipv6" ||
    parsed.match([ipaddr.IPv6.parse("2000::"), 3])
  );
}

function parseBlockedCidrs(
  cidrs: readonly string[],
): ReturnType<typeof ipaddr.parseCIDR>[] {
  return cidrs.map((cidr) => {
    try {
      return ipaddr.parseCIDR(cidr);
    } catch {
      throw new Error(`Invalid push relay blocked CIDR: ${cidr}`);
    }
  });
}
