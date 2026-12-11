import { defineConfig, type Plugin } from "vite";

function apiHealthPlugin(): Plugin {
  const attach = (middlewares: { use: (fn: (req: { url?: string; method?: string }, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: string) => void }, next: () => void) => void) => void }) => {
    middlewares.use((req, res, next) => {
      if (req.url === "/pricing" || req.url === "/pricing/") {
        req.url = "/pricing.html";
      }
      if (req.url === "/api/health" && req.method === "GET") {
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/json");
        res.setHeader("Cache-Control", "no-store");
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      if (req.url?.startsWith("/api/")) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }
      next();
    });
  };

  return {
    name: "ripple-api-health",
    configureServer(server) {
      attach(server.middlewares);
    },
    configurePreviewServer(server) {
      attach(server.middlewares);
    },
  };
}

export default defineConfig({
  root: ".",
  plugins: [apiHealthPlugin()],
  define: {
    __POSTHOG_KEY__: JSON.stringify(
      process.env.POSTHOG_KEY ?? process.env.VITE_POSTHOG_KEY ?? "",
    ),
    __CHECKOUT_URL__: JSON.stringify(
      process.env.CHECKOUT_URL ??
        process.env.VITE_CHECKOUT_URL ??
        "https://checkout.dodopayments.com/buy/pdt_0Ntq2huBRuVrSSsRceUm3?quantity=1&redirect_url=https://ripple.ombajare31.workers.dev%2F",
    ),
  },
  build: {
    target: "es2022",
    outDir: "dist",
    reportCompressedSize: true,
    rollupOptions: {
      input: "index.html",
    },
  },
});
