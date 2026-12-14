import express from "express";
import path from "path";
import helmet from "helmet";

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  const isDev = process.env.NODE_ENV !== "production";

  // Security Headers
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: [
            "'self'",
            ...(isDev ? ["'unsafe-inline'"] : []),
            "https://www.google.com/recaptcha/",
            "https://www.gstatic.com/recaptcha/",
            "https://www.clarity.ms",
            "https://scripts.clarity.ms",
          ],
          frameSrc: ["'self'", "https://www.google.com/recaptcha/"],
          objectSrc: ["'none'"],
          styleSrc: [
            "'self'",
            "'unsafe-inline'",
            "https://fonts.googleapis.com",
          ],
          imgSrc: ["'self'", "data:", "https://i.ibb.co", "https://raw.githubusercontent.com", "*"],
          fontSrc: ["'self'", "https://fonts.gstatic.com"],
          connectSrc: [
            "'self'",
            "ws:",
            "wss:",
            "https://generativelanguage.googleapis.com",
            "https://vitals.vercel-insights.com",
            "https://raw.githubusercontent.com",
            "https://*.clarity.ms",
            "*",
          ],
          frameAncestors: ["*"],
          ...(isDev ? { upgradeInsecureRequests: null } : {}),
        },
      },
      crossOriginOpenerPolicy: false,
      xFrameOptions: false,
      crossOriginResourcePolicy: { policy: "cross-origin" },
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      xContentTypeOptions: true,
      hsts: isDev ? false : { maxAge: 31536000, includeSubDomains: true, preload: true },
    })
  );

  app.get("/healthz", (_req, res) => {
    res.status(200).json({ ok: true });
  });

  // Vite middleware for development
  if (isDev) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const allowedApiRoutes = new Set(["ask-naitik", "chat-start", "config", "feedback"]);
    const apiDir = path.resolve(process.cwd(), "api");

    app.use(express.json({ limit: "100kb" }));
    app.use("/api", async (req, res) => {
      try {
        const route = req.path.replace(/^\/+/, "").split("?")[0];
        if (!allowedApiRoutes.has(route)) {
          return res.status(404).json({ error: "Not found" });
        }
        const modulePath = path.resolve(apiDir, `${route}.js`);
        if (!modulePath.startsWith(apiDir + path.sep)) {
          return res.status(403).json({ error: "Forbidden" });
        }
        const mod = await import(modulePath);
        if (typeof mod.default === "function") {
          return await mod.default(req, res);
        }
        return res.status(404).json({ error: "Not found" });
      } catch (err) {
        console.error("API route error:", err);
        return res.status(500).json({ error: "Internal server error" });
      }
    });

    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    // NOTE: Express 4 format for catch-all
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
