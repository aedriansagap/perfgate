import { createServer } from "node:http";

const port = Number(process.env.PORT ?? 8787);
const delayMs = Number(process.env.PERFGATE_INJECT_DELAY_MS ?? 0);

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

  const respond = () => {
    if (req.method === "GET" && url.pathname === "/api/health") {
      res.writeHead(200, {
        "content-type": "application/json",
        "x-service": "perfgate-demo",
      });
      res.end(
        JSON.stringify({
          status: "ok",
          uptime: Math.round(process.uptime()),
          version: "0.1.0",
        })
      );
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/projects") {
      res.writeHead(200, {
        "content-type": "application/json",
        "x-service": "perfgate-demo",
      });
      res.end(
        JSON.stringify({
          total: 3,
          items: [
            { id: "perfgate", status: "active", p95TargetMs: 120 },
            { id: "agentic-ticketing", status: "active", p95TargetMs: 220 },
            { id: "typeclash", status: "active", p95TargetMs: 90 },
          ],
        })
      );
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/search") {
      let rawBody = "";
      req.on("data", (chunk) => {
        rawBody += chunk;
      });
      req.on("end", () => {
        let query = "";
        try {
          const parsed = JSON.parse(rawBody || "{}");
          query = typeof parsed.query === "string" ? parsed.query : "";
        } catch {
          res.writeHead(400, { "content-type": "application/json" });
          res.end(JSON.stringify({ error: "invalid_json" }));
          return;
        }
        res.writeHead(200, {
          "content-type": "application/json",
          "x-service": "perfgate-demo",
        });
        res.end(
          JSON.stringify({
            query,
            hits: [{ id: "perfgate", score: 0.98 }],
          })
        );
      });
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  };

  if (url.pathname === "/api/projects" && delayMs > 0) {
    setTimeout(respond, delayMs);
  } else {
    respond();
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`PerfGate demo server listening at http://127.0.0.1:${port} (delay=${delayMs}ms)`);
});
