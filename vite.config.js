import { defineConfig, loadEnv } from "vite";
import tailwindcss from "@tailwindcss/vite";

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

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const geminiKey = env.VITE_GEMINI_API_KEY || env.GEMINI_API_KEY || "";
  return {
    plugins: [tailwindcss(), apkDownloadHeaders()],
    define: {
      __WAYORA_GEMINI_KEY__: JSON.stringify(geminiKey),
    },
    build: {
      target: "es2020",
      cssMinify: true,
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes("node_modules")) return undefined;
            if (id.includes("three")) return "vendor-three";
            if (id.includes("maplibre-gl")) return "vendor-maplibre";
            if (id.includes("framer-motion")) return "vendor-motion";
            if (id.includes("@supabase")) return "vendor-supabase";
            if (id.includes("lucide-react")) return "vendor-icons";
            if (id.includes("@turf") || id.includes("luxon")) return "vendor-geo";
            if (id.includes("react-dom") || id.includes("/react/")) return "vendor-react";
            return undefined;
          },
        },
      },
    },
    server: {
      watch: {
        ignored: ["**/.taste-skill/**", "**/public/downloads/**", "**/android/**"],
      },
    },
  };
});
