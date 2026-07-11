const http = require("http");
const PREFIX = "/summer/ai-agent-roleplay/admin";
const NEXT_PORT = 9093;
const PROXY_PORT = 9090;

http.createServer((req, res) => {
  const targetPath = PREFIX + req.url;
  const opts = {
    hostname: "127.0.0.1",
    port: NEXT_PORT,
    path: targetPath,
    method: req.method,
    headers: { ...req.headers, host: "localhost:" + NEXT_PORT },
  };
  const proxyReq = http.request(opts, (proxyRes) => {
    res.writeHead(proxyRes.statusCode, proxyRes.headers);
    proxyRes.pipe(res);
  });
  proxyReq.on("error", () => {
    res.statusCode = 502;
    res.end("proxy error");
  });
  req.pipe(proxyReq);
}).listen(PROXY_PORT, () => {
  console.log(`Prefix proxy listening on :${PROXY_PORT} → :${NEXT_PORT}${PREFIX}`);
});
