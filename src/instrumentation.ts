export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.GROOVE_CHAT_WORKER === "1"
  ) {
    const { startChatWorker } = await import("./lib/chat-timer");
    startChatWorker();
  }
}
