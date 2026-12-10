const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const PORT = process.env.PORT || 10000;
const ROOT = __dirname;

function send(res, status, type, body) {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}
function decodeHtml(value) {
  return value
    .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
}
function stripTags(value) {
  return decodeHtml(value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim());
}
async function search(query, type) {
  const params = new URLSearchParams({ q: query });
  if (type === "Bilder") { params.set("ia", "images"); params.set("iax", "images"); }
  if (type === "Videos") { params.set("ia", "videos"); params.set("iax", "videos"); }
  if (type === "News") { params.set("iar", "news"); params.set("ia", "news"); }
  const response = await fetch("https://html.duckduckgo.com/html/?" + params, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; JOGLE/1.0; search)" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Suchanbieter antwortet mit HTTP " + response.status);
  const html = await response.text();
  const results = [];
  const pattern = /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null && results.length < 10) {
    let url = decodeHtml(match[1]);
    const redirect = url.match(/[?&]uddg=([^&]+)/);
    if (redirect) { try { url = decodeURIComponent(redirect[1]); } catch {} }
    if (!/^https?:\/\//i.test(url)) continue;
    const rest = html.slice(pattern.lastIndex, pattern.lastIndex + 1200);
    const snippetMatch = rest.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/[^>]+>/i);
    results.push({ title: stripTags(match[2]), url, snippet: snippetMatch ? stripTags(snippetMatch[1]) : "" });
  }
  return results;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/api/health") return send(res, 200, "application/json; charset=utf-8", JSON.stringify({ ok: true, service: "JOGLE" }));
  if (url.pathname === "/api/search") {
    const query = (url.searchParams.get("q") || "").trim().slice(0, 200);
    const type = url.searchParams.get("type") || "Web";
    if (!query) return send(res, 400, "application/json; charset=utf-8", JSON.stringify({ error: "Bitte einen Suchbegriff eingeben." }));
    try {
      const results = await search(query, type);
      return send(res, 200, "application/json; charset=utf-8", JSON.stringify({ query, type, results, provider: "DuckDuckGo" }));
    } catch (error) {
      return send(res, 502, "application/json; charset=utf-8", JSON.stringify({ error: "Die Suche ist gerade nicht erreichbar. Bitte versuche es später erneut." }));
    }
  }
  const requested = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\/+/, "");
  const file = path.resolve(ROOT, requested);
  if (!file.startsWith(ROOT + path.sep)) return send(res, 403, "text/plain; charset=utf-8", "Forbidden");
  fs.readFile(file, (error, data) => {
    if (error) return send(res, 404, "text/plain; charset=utf-8", "Nicht gefunden");
    const ext = path.extname(file);
    const types = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".png": "image/png", ".svg": "image/svg+xml" };
    send(res, 200, types[ext] || "application/octet-stream", data);
  });
});
server.listen(PORT, "0.0.0.0", () => console.log("JOGLE läuft auf Port " + PORT));
