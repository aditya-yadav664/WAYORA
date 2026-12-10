import { defineConfig } from "vite";

function apkDownloadHeaders() {
  const applyHeaders = (req, res, next) => {
    if (req.url && req.url.split("?")[0].endsWith(".apk")) {
      res.setHeader("Content-Type", "application/vnd.android.package-archive");
      res.setHeader("Content-Disposition", 'attachment; filename="WAYORA-v1.2.3-b15.apk"');
      res.setHeader("X-Content-Type-Options", "nosniff");
    }
    next();
  };
  return {
    name: "wayora-apk-headers",
    configureServer(server) {
      server.middlewares.use(applyHeaders);
    },
    configurePreviewServer(server) {
      server.middlewares.use(applyHeaders);
    },
  };
}

export default defineConfig({
  plugins: [apkDownloadHeaders()],
  server: {
    watch: {
      ignored: ["**/.taste-skill/**", "**/public/downloads/**", "**/android/**"],
    },
  },
});
