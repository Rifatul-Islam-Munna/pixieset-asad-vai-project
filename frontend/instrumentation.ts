import type { Instrumentation } from "next";

// Keep production error details server-side. Log the route pattern, not the
// request URL, query, cookies, headers, tokens, or response body.
export const onRequestError: Instrumentation.onRequestError = (error, _request, context) => {
  const detail = error instanceof Error ? error as Error & { digest?: string } : undefined;
  console.error("[server-render]", {
    digest: detail?.digest,
    name: detail?.name ?? "UnknownError",
    route: context.routePath,
    type: context.routeType,
    source: context.renderSource,
  });
};
