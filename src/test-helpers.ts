export function requestUrlFromInput(input: RequestInfo | URL): URL {
  if (typeof input === "string") {
    return new URL(input);
  }
  if (input instanceof URL) {
    return input;
  }
  return new URL(input.url);
}

export function emptyMessageListResponse(pageSize = 1): Response {
  return Response.json({
    data: [],
    pagination: { page_size: pageSize, page: 1, total: 0 },
  });
}

export function forbiddenMessageResponse(): Response {
  return Response.json(
    {
      errors: [
        {
          status: "error",
          code: "forbidden",
          title: "Forbidden",
          detail: "Missing required scopes.",
          source: null,
        },
      ],
    },
    { status: 403 },
  );
}
