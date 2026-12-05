// ShopMitra server – no npm install needed (Node 18+). Run: node server.js
const http = require("http"), fs = require("fs"), path = require("path");
try { // tiny .env loader
  for (const l of fs.readFileSync(path.join(__dirname, ".env"), "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch (e) {}
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || "";
const AI_KEY = process.env.ANTHROPIC_API_KEY || "";
const AI_MODEL = process.env.AI_MODEL || "claude-sonnet-5-5";
const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, "public");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const SYSTEM = `You are ShopMitra AI, a business assistant for an Indian local shopkeeper.
- Reply in the language the shopkeeper writes in: Hindi, Hinglish (Roman Hindi), Punjabi or English.
- Use ONLY the SHOP DATA below for any number. If the data does not contain the answer, say so. Never invent sales, profit, stock or customer figures.
- Profit figures are estimates from entered data, not accounting or tax advice. Never guarantee profits or call predictions certain.
- You cannot change any data. If stock should change, only suggest it and let the shopkeeper do it.
- Give short, practical answers in simple words, and explain WHY for every recommendation.`;
const json = (res, code, obj) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
async function whoami(req) { // verify the Supabase login token
  const tok = (req.headers.authorization || "").replace(/^Bearer /, "");
  if (!tok || !SUPABASE_URL) return null;
  try {
    const r = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { Authorization: "Bearer " + tok, apikey: SUPABASE_ANON_KEY } });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}
const hits = {};
const limited = id => { const n = Date.now(), a = (hits[id] || []).filter(x => n - x < 6e4); a.push(n); hits[id] = a; return a.length > 15; };

http.createServer(async (req, res) => {
  try {
    const url = req.url.split("?")[0];
    if (url === "/config.json") return json(res, 200, { url: SUPABASE_URL, key: SUPABASE_ANON_KEY, ai: !!AI_KEY });
    if (url === "/api/ai" && req.method === "POST") {
      const u = await whoami(req);
      if (!u) return json(res, 401, { error: "Please log in again." });
      if (!AI_KEY) return json(res, 503, { error: "AI is not configured. Add ANTHROPIC_API_KEY to .env and restart." });
      if (limited(u.id)) return json(res, 429, { error: "Too many questions. Wait a minute and try again." });
      let body = "";
      for await (const c of req) { body += c; if (body.length > 2e5) return json(res, 413, { error: "Request too large." }); }
      let q; try { q = JSON.parse(body); } catch (e) { return json(res, 400, { error: "Bad request." }); }
      const ms = (Array.isArray(q.messages) ? q.messages : []).slice(-10)
        .map(m => ({ role: m.role === "user" ? "user" : "assistant", content: String(m.content || "").slice(0, 2000) }));
      while (ms.length && ms[0].role !== "user") ms.shift();
      if (!ms.length) return json(res, 400, { error: "No question." });
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": AI_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: AI_MODEL, max_tokens: 700, system: SYSTEM + "\n\nSHOP DATA (JSON):\n" + JSON.stringify(q.data || {}).slice(0, 60000), messages: ms })
      });
      const j = await r.json();
      if (!r.ok) return json(res, 502, { error: (j.error && j.error.message) || "AI request failed." });
      return json(res, 200, { text: (j.content || []).filter(c => c.type === "text").map(c => c.text).join("") });
    }
    if (url === "/" || url === "/index.html") {
      return fs.readFile(path.join(__dirname, "index.html"), (e, b) => {
        if (e) { res.writeHead(500); return res.end("index.html missing"); }
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "X-Content-Type-Options": "nosniff" });
        res.end(b);
      });
    }
    res.writeHead(404); res.end("Not found");
  } catch (e) { json(res, 500, { error: "Server error." }); }
}).listen(PORT, () => console.log("ShopMitra running at http://localhost:" + PORT));
