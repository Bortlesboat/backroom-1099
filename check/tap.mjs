// Sits between OpenClaw and the model and keeps a copy of every request, so check/sweep.ts can search
// the exact bytes the model was sent. Usage: node check/tap.mjs PORT UPSTREAM_URL LOG_FILE
import { appendFileSync } from "node:fs";
import { createServer, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const [port, upstream, log] = process.argv.slice(2);
const target = new URL(upstream);
const forward = target.protocol === "https:" ? httpsRequest : httpRequest;

createServer((req, res) => {
  const parts = [];
  req.on("data", (d) => parts.push(d));
  req.on("end", () => {
    const body = Buffer.concat(parts), started = Date.now(), reply = [];
    const headers = { ...req.headers, host: target.host, "content-length": body.length };
    delete headers["transfer-encoding"];
    const out = forward({ hostname: target.hostname, port: target.port || (target.protocol === "https:" ? 443 : 80), path: req.url, method: req.method, headers }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.on("data", (d) => { reply.push(d); res.write(d); });
      r.on("end", () => {
        res.end();
        appendFileSync(log, JSON.stringify({ at: new Date(started).toISOString(), ms: Date.now() - started, path: req.url, status: r.statusCode, sent: body.toString("utf8"), got: Buffer.concat(reply).toString("utf8") }) + "\n", { mode: 0o600 });
      });
    });
    out.on("error", (e) => { res.writeHead(502); res.end(String(e.message)); });
    out.end(body);
  });
}).listen(Number(port), "127.0.0.1", () => console.log(`tap on ${port} -> ${target.origin}`));
