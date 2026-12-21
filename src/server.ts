import homepage from "../index.html";

const server = Bun.serve({
  routes: {
    "/": homepage,
  },
});

console.log(`Listening at ${server.url}`);
