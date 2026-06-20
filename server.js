const http = require("http");
const fs = require("fs/promises");
const path = require("path");

const root = __dirname;
const dataDir = path.join(root, "data");
const contextFile = path.join(dataDir, "context.json");
const sessionsFile = path.join(dataDir, "sessions.json");
const port = Number(process.env.PORT || 5177);
const host = process.env.HOST || "0.0.0.0";
const gatewayOrigin = process.env.GATEWAY_ORIGIN || "http://116.62.109.200:8000";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

function createSession(data = {}) {
  const now = new Date().toISOString();
  return {
    id: data.id || `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    title: normalizeTitle(data.title) || "新对话",
    summary: typeof data.summary === "string" ? data.summary : "",
    messages: normalizeMessages(data.messages),
    createdAt: data.createdAt || now,
    updatedAt: data.updatedAt || now,
  };
}

function normalizeTitle(title) {
  return typeof title === "string" ? title.trim().slice(0, 48) : "";
}

function normalizeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((message) => message && typeof message.role === "string" && typeof message.content === "string")
    .map((message) => ({
      role: message.role,
      content: message.content,
    }))
    .slice(-64);
}

function titleFromMessages(messages) {
  const firstUserMessage = messages.find((message) => message.role === "user" && message.content.trim());
  if (!firstUserMessage) return "";
  return firstUserMessage.content.replace(/\s+/g, " ").trim().slice(0, 22);
}

function sessionMeta(session) {
  const lastMessage = [...session.messages].reverse().find((message) => message.content.trim());
  return {
    id: session.id,
    title: session.title,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    messageCount: session.messages.length,
    preview: lastMessage ? lastMessage.content.slice(0, 72) : session.summary.slice(0, 72),
  };
}

function normalizeStore(data) {
  const sessions = Array.isArray(data.sessions) ? data.sessions.map(createSession) : [];
  if (!sessions.length) sessions.push(createSession());
  const activeExists = sessions.some((session) => session.id === data.activeSessionId);
  return {
    activeSessionId: activeExists ? data.activeSessionId : sessions[0].id,
    sessions: sessions.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt)),
  };
}

async function readLegacyContext() {
  try {
    const raw = await fs.readFile(contextFile, "utf8");
    const data = JSON.parse(raw);
    return {
      summary: typeof data.summary === "string" ? data.summary : "",
      messages: normalizeMessages(data.messages),
      updatedAt: data.updatedAt || null,
    };
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("context read failed", error.message);
    return { summary: "", messages: [], updatedAt: null };
  }
}

async function readStore() {
  try {
    const raw = await fs.readFile(sessionsFile, "utf8");
    return normalizeStore(JSON.parse(raw));
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("sessions read failed", error.message);
    const legacy = await readLegacyContext();
    const migratedSession = createSession({
      title: titleFromMessages(legacy.messages) || "恢复的对话",
      summary: legacy.summary,
      messages: legacy.messages,
      createdAt: legacy.updatedAt || undefined,
      updatedAt: legacy.updatedAt || undefined,
    });
    const store = normalizeStore({
      activeSessionId: migratedSession.id,
      sessions: [migratedSession],
    });
    await writeStore(store);
    return store;
  }
}

async function writeStore(store) {
  await fs.mkdir(dataDir, { recursive: true });
  const payload = normalizeStore(store);
  await fs.writeFile(sessionsFile, JSON.stringify(payload, null, 2), "utf8");
  return payload;
}

async function readContext() {
  const store = await readStore();
  const active = store.sessions.find((session) => session.id === store.activeSessionId) || store.sessions[0];
  return active;
}

async function writeContext(data, sessionId) {
  const store = await readStore();
  const id = sessionId || store.activeSessionId;
  const session = store.sessions.find((item) => item.id === id);
  if (!session) {
    const error = new Error("session not found");
    error.status = 404;
    throw error;
  }

  const messages = normalizeMessages(data.messages);
  session.summary = typeof data.summary === "string" ? data.summary : "";
  session.messages = messages;
  const incomingTitle = normalizeTitle(data.title);
  if (incomingTitle && session.title === "新对话") session.title = incomingTitle;
  if (session.title === "新对话") session.title = titleFromMessages(messages) || session.title;
  session.updatedAt = new Date().toISOString();
  await writeStore(store);
  return session;
}

async function createNewSession(data = {}) {
  const store = await readStore();
  const session = createSession({ title: normalizeTitle(data.title) || "新对话" });
  store.sessions.unshift(session);
  store.activeSessionId = session.id;
  await writeStore(store);
  return { store, session };
}

async function activateSession(id) {
  const store = await readStore();
  if (!store.sessions.some((session) => session.id === id)) {
    const error = new Error("session not found");
    error.status = 404;
    throw error;
  }
  store.activeSessionId = id;
  await writeStore(store);
  return store;
}

async function deleteSession(id) {
  const store = await readStore();
  if (store.sessions.length <= 1) {
    store.sessions = [createSession()];
    store.activeSessionId = store.sessions[0].id;
    await writeStore(store);
    return store;
  }
  store.sessions = store.sessions.filter((session) => session.id !== id);
  if (!store.sessions.length || store.activeSessionId === id) store.activeSessionId = store.sessions[0].id;
  await writeStore(store);
  return store;
}

function storeResponse(store) {
  const activeSession = store.sessions.find((session) => session.id === store.activeSessionId) || store.sessions[0];
  return {
    activeSessionId: activeSession.id,
    sessions: store.sessions.map(sessionMeta),
    activeSession,
  };
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": payload.length,
    "cache-control": "no-store",
  });
  res.end(payload);
}

async function proxyGateway(req, res, pathname) {
  const target = new URL(gatewayOrigin);
  const upstreamPath = pathname.replace(/^\/gateway/, "") || "/";
  const requestOptions = {
    protocol: target.protocol,
    hostname: target.hostname,
    port: target.port || (target.protocol === "https:" ? 443 : 80),
    method: req.method,
    path: `${upstreamPath}${new URL(req.url, `http://${req.headers.host}`).search}`,
    headers: {
      ...req.headers,
      host: target.host,
      origin: gatewayOrigin,
      referer: gatewayOrigin,
    },
  };
  delete requestOptions.headers["content-length"];

  const transport = target.protocol === "https:" ? require("https") : http;
  const proxyReq = transport.request(requestOptions, (proxyRes) => {
    const headers = { ...proxyRes.headers };
    delete headers["access-control-allow-origin"];
    delete headers["access-control-allow-credentials"];
    res.writeHead(proxyRes.statusCode || 502, headers);
    proxyRes.pipe(res);
  });

  proxyReq.on("error", (error) => {
    sendJson(res, 502, { error: `gateway proxy failed: ${error.message}` });
  });

  req.pipe(proxyReq);
}

async function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname);
  const filePath = path.normalize(path.join(root, pathname));
  if (!filePath.startsWith(root)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  try {
    const data = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    res.writeHead(200, {
      "content-type": mimeTypes[ext] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(data);
  } catch (error) {
    res.writeHead(error.code === "ENOENT" ? 404 : 500);
    res.end(error.code === "ENOENT" ? "Not found" : "Server error");
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === "/gateway" || url.pathname.startsWith("/gateway/")) {
      await proxyGateway(req, res, url.pathname);
      return;
    }
    if (url.pathname === "/api/context" && req.method === "GET") {
      sendJson(res, 200, await readContext());
      return;
    }
    if (url.pathname === "/api/context" && req.method === "POST") {
      sendJson(res, 200, await writeContext(await readJsonBody(req)));
      return;
    }
    if (url.pathname === "/api/sessions" && req.method === "GET") {
      sendJson(res, 200, storeResponse(await readStore()));
      return;
    }
    if (url.pathname === "/api/sessions" && req.method === "POST") {
      const { store } = await createNewSession(await readJsonBody(req));
      sendJson(res, 200, storeResponse(store));
      return;
    }
    const contextMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/context$/);
    if (contextMatch && req.method === "POST") {
      sendJson(res, 200, await writeContext(await readJsonBody(req), decodeURIComponent(contextMatch[1])));
      return;
    }
    const activateMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)\/activate$/);
    if (activateMatch && req.method === "POST") {
      sendJson(res, 200, storeResponse(await activateSession(decodeURIComponent(activateMatch[1]))));
      return;
    }
    const deleteMatch = url.pathname.match(/^\/api\/sessions\/([^/]+)$/);
    if (deleteMatch && req.method === "DELETE") {
      sendJson(res, 200, storeResponse(await deleteSession(decodeURIComponent(deleteMatch[1]))));
      return;
    }
    if (url.pathname === "/api/health" && req.method === "GET") {
      sendJson(res, 200, { server: "ok", contextFile, sessionsFile, gatewayOrigin });
      return;
    }
    await serveStatic(req, res);
  } catch (error) {
    sendJson(res, error.status || 500, { error: error.message });
  }
});

server.listen(port, host, () => {
  console.log(`Jarvis local UI server listening on http://${host}:${port}`);
  console.log(`Sessions file: ${sessionsFile}`);
});
