import { Server } from "node:http";
import { randomUUID } from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";

// Next adds its own upgrade listener on first HTTP use. Dispatch chat
// separately so Next cannot close an accepted socket for the same URL.
class GrooveServer extends Server {
  emit(event, ...args) {
    if (event === "upgrade" && args[0].url === "/api/chat/live")
      return super.emit("chatUpgrade", ...args);
    return super.emit(event, ...args);
  }
}

export function createChatServer(handler, now = Date.now) {
  const server = new GrooveServer(handler);
  // Enable HTTP upgrades before the first request. No other WS endpoints in production.
  server.on("upgrade", (_req, socket) => socket.destroy());
  server.live = installChatLive(server, now);
  return server;
}

// Single Node process. No message bodies or bearer tokens on the wire here.
function installChatLive(server, now) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 });
  const tickets = new Map();
  const accounts = new Map();
  const leaving = new Map();
  const timer = setInterval(() => {
    for (const [token, ticket] of tickets)
      if (ticket.until <= now()) tickets.delete(token);
    for (const ws of wss.clients) {
      if (!ws.alive || ws.until <= now()) ws.terminate();
      else {
        ws.alive = false;
        ws.ping();
      }
    }
  }, 25000);
  timer.unref();
  server.on("close", () => {
    clearInterval(timer);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  });
  server.on("chatUpgrade", (req, socket, head) => {
    if (req.url !== "/api/chat/live") return socket.destroy();
    const token = req.headers["x-groove-ticket"];
    const ticket = tickets.get(token);
    tickets.delete(token);
    if (!ticket || ticket.until <= now()) {
      socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => {
      const group = accounts.get(ticket.user) ?? new Set();
      if (group.size >= 8) return ws.terminate();
      const first = !group.size && !leaving.has(ticket.user);
      clearTimeout(leaving.get(ticket.user));
      leaving.delete(ticket.user);
      group.add(ws);
      accounts.set(ticket.user, group);
      ws.alive = true;
      ws.until = now() + 600000;
      ws.on("pong", () => { ws.alive = true; });
      ws.on("message", () => ws.terminate());
      ws.on("error", () => ws.terminate());
      ws.on("close", () => {
        group.delete(ws);
        if (!group.size) {
          accounts.delete(ticket.user);
          // Avoid flicker when switching between the inbox and a thread.
          const timeout = setTimeout(() => {
            leaving.delete(ticket.user);
            ticket.presence?.(ticket.user, false);
          }, 5000);
          timeout.unref();
          leaving.set(ticket.user, timeout);
        }
      });
      ws.send("ready");
      if (first) ticket.presence?.(ticket.user, true);
    });
  });
  return {
    online(user) { return accounts.has(user) || leaving.has(user); },
    issue(user, presence) {
      if (tickets.size >= 4096) return null;
      const token = randomUUID();
      tickets.set(token, { user, presence, until: now() + 15000 });
      return token;
    },
    publish(user, id, kind) {
      for (const ws of accounts.get(user) ?? []) {
        if (ws.bufferedAmount > 8192) ws.terminate();
        else if (ws.readyState === WebSocket.OPEN) ws.send(kind + ":" + id);
      }
    },
  };
}
