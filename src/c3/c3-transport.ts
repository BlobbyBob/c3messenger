export interface C3Transport {
  request(path: string, init?: RequestInit): Promise<Response>;
}

export type FetchImplementation = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export interface C3TransportOptions {
  baseUrl: string | URL;
  fetchImpl?: FetchImplementation;
}

export function createC3Transport({
  baseUrl,
  fetchImpl = globalThis.fetch,
}: C3TransportOptions): C3Transport {
  const apiBaseUrl = new URL(baseUrl);

  return {
    request(path, init) {
      return fetchImpl(new URL(path, apiBaseUrl), init);
    },
  };
}
