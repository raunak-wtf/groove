import next from "next";
import { parseArgs } from "node:util";
import { createChatServer } from "./scripts/chat-live.mjs";

const { values } = parseArgs({ options: {
  hostname: { type: "string", short: "H", default: "0.0.0.0" },
  port: { type: "string", short: "p", default: process.env.PORT || "3000" },
}});
const hostname = values.hostname;
const port = Number(values.port);
process.env.GROOVE_CHAT_WORKER ??= "1";
const app = next({ dev: false, hostname, port });
await app.prepare();
const server = createChatServer(app.getRequestHandler());
process.grooveLive = server.live;
server.listen(port, hostname, () => console.log("Groove listening on", hostname, port));
