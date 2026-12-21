import homepage from "../index.html";

const serviceWorkerResponse = await createServiceWorkerResponse();
const manifestResponse = new Response(
  Bun.file(new URL("../manifest.webmanifest", import.meta.url)),
  {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "application/manifest+json; charset=utf-8",
    },
  },
);
const iconResponse = new Response(
  Bun.file(new URL("../icon.svg", import.meta.url)),
  {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "image/svg+xml; charset=utf-8",
    },
  },
);
const appVersion = Bun.env.APP_VERSION || crypto.randomUUID();
const server = Bun.serve({
  routes: {
    "/": homepage,
    "/manifest.webmanifest": manifestResponse,
    "/icon.svg": iconResponse,
    "/version.json": () =>
      Response.json(
        { version: appVersion },
        { headers: { "Cache-Control": "no-store" } },
      ),
    "/service-worker.js": serviceWorkerResponse,
  },
});

console.log(`Listening at ${server.url}`);

async function createServiceWorkerResponse(): Promise<Response> {
  const localWorkerUrl = new URL("./service-worker.js", import.meta.url);
  const outputWorkerUrl = new URL("../dist/service-worker.js", import.meta.url);
  let builtWorker = Bun.file(localWorkerUrl);
  if (!(await builtWorker.exists())) {
    builtWorker = Bun.file(outputWorkerUrl);
  }
  if (!(await builtWorker.exists())) {
    const build = await Bun.build({
      entrypoints: [new URL("./service-worker.ts", import.meta.url).pathname],
      target: "browser",
      outdir: new URL("../dist", import.meta.url).pathname,
    });
    if (!build.success || !build.outputs[0]) {
      throw new Error("Could not build the Message service worker.");
    }
    builtWorker = Bun.file(outputWorkerUrl);
  }

  return new Response(builtWorker, {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "text/javascript; charset=utf-8",
    },
  });
}
