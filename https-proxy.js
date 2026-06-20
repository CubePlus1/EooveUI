const fs = require("fs");
const http = require("http");
const https = require("https");

const host = process.env.HTTPS_HOST || "0.0.0.0";
const port = Number(process.env.HTTPS_PORT || 8443);
const targetHost = process.env.TARGET_HOST || "127.0.0.1";
const targetPort = Number(process.env.TARGET_PORT || 5177);

const server = https.createServer(
  {
    key: fs.readFileSync(`${__dirname}/certs/lan.key`),
    cert: fs.readFileSync(`${__dirname}/certs/lan.crt`),
  },
  (req, res) => {
    const proxyReq = http.request(
      {
        hostname: targetHost,
        port: targetPort,
        method: req.method,
        path: req.url,
        headers: {
          ...req.headers,
          host: `${targetHost}:${targetPort}`,
          "x-forwarded-proto": "https",
          "x-forwarded-host": req.headers.host || "",
        },
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
        proxyRes.pipe(res);
      },
    );

    proxyReq.on("error", (error) => {
      res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end(`HTTPS proxy error: ${error.message}`);
    });

    req.pipe(proxyReq);
  },
);

server.listen(port, host, () => {
  console.log(`Jarvis HTTPS proxy listening on https://${host}:${port}`);
  console.log(`Proxy target: http://${targetHost}:${targetPort}`);
});
