// Bundles the React app with esbuild (no Vite required) and writes dist/index.html
import * as esbuild from "esbuild";
import fs from "node:fs";
const watch = process.argv.includes("--watch");
fs.mkdirSync("dist/assets", { recursive: true });
const opts = {
  entryPoints: ["src/main.tsx"], bundle: true, outdir: "dist/assets", entryNames: "app", format: "esm", target: "es2020",
  jsx: "automatic", minify: !watch, sourcemap: watch, loader: { ".svg": "text" }, logLevel: "info",
  define: { "process.env.NODE_ENV": JSON.stringify(watch ? "development" : "production") },
};
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>ENVORA — Environmental Intelligence Platform</title><meta name="theme-color" content="#071426"/>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%2329C5E8'/%3E%3Cstop offset='1' stop-color='%23287BFF'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='32' height='32' rx='8' fill='%23071426'/%3E%3Cpath d='M8 8h14v4H13v3h8v4h-8v3h9v4H8z' fill='url(%23g)'/%3E%3C/svg%3E"/>
<link rel="stylesheet" href="/assets/app.css"/></head><body><div id="root"></div><script type="module" src="/assets/app.js"></script></body></html>`;
fs.writeFileSync("dist/index.html", html);
if (watch) { const ctx = await esbuild.context(opts); await ctx.watch(); await ctx.serve({ servedir: "dist", port: 5173, fallback: "dist/index.html" }); console.log("dev server on http://localhost:5173 (API proxy: run backend on :8000)"); }
else await esbuild.build(opts);
