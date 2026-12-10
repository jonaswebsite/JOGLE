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
  return decodeHtml(value.replace(/<[^>]*>/g, " ").replace(/\\s+/g, " ").trim());
}
function parseResults(html) {
  const results = [];
  const anchors = /<a\\b([^>]*)>([\\s\\S]*?)<\\/a>/gi;
  let match;
  while ((match = anchors.exec(html)) !== null && results.length < 10) {
    const attrs = match[1];
    if (!/result__a|result-link/i.test(attrs)) continue;
    const href = attrs.match(/href=["']([^"']+)["']/i);
    if (!href) continue;
    let url = decodeHtml(href[1]);
    const redirect = url.match(/[?&]uddg=([^&]+)/);
    if (redirect) { try { url = decodeURIComponent(redirect[1]); } catch {} }
    if (!/^https?:\\/\\//i.test(url)) continue;
    const rest = html.slice(anchors.lastIndex, anchors.lastIndex + 1800);
    const snippetMatch = rest.match(/class=["'][^"']*(?:result__snippet|result-snippet)[^"']*["'][^>]*>([\\s\\S]*?)<\\/[^>]+>/i);
    results.push({ title: stripTags(match[2]), url, snippet: snippetMatch ? stripTags(snippetMatch[1]) : "" });
  }
  return results;
}
async function search(query, type) {
  const params = new URLSearchParams({ q: query });
  if (type === "Bilder") { params.set("ia", "images"); params.set("iax", "images"); }
  if (type === "Videos") { params.set("ia", "videos"); params.set("iax", "videos"); }
  if (type === "News") { params.set("iar", "news"); params.set("ia", "news"); }

  const endpoints = [
    "https://html.duckduckgo.com/html/?" + params,
    "https://lite.duckduckgo.com/lite/?" + new URLSearchParams({ q: query })
  ];
  const errors = [];
  for (const endpoint of endpoints) {
    try {
      const response = await fetch(endpoint, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml"
        },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const html = await response.text();
      const results = parseResults(html);
      if (results.length) return results;
      throw new Error("Suchanbieter lieferte keine auswertbaren Treffer");
    } catch (error) {
      errors.push(error.message);
      console.error("JOGLE Suchanbieter fehlgeschlagen:", endpoint.split("?")[0], error.message);
    }
  }
  throw new Error(errors.join(" | "));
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
      console.error("JOGLE-Suche fehlgeschlagen:", error.message);
      return send(res, 502, "application/json; charset=utf-8", JSON.stringify({ error: "Der Suchanbieter ist momentan nicht erreichbar. Bitte versuche es gleich noch einmal." }));
    }
  }
  const requested = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname).replace(/^\\/+/, "");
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
