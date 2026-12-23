// Run against a disposable TLS PostgreSQL database with CHAT_TEST_DB_URL set.
// All fixtures and DDL stay in pg_temp. Push transport and sessions are stubbed.
if (!process.env.CHAT_TEST_DB_URL)
  throw Error("Set CHAT_TEST_DB_URL to a test database");
const fs = require("fs"),
  assert = require("node:assert/strict");
const sql = require("postgres")(
  process.env.CHAT_TEST_DB_URL.replace("channel_binding=require", ""),
  {
    prepare: false,
    ssl: "require",
    max: 1,
    connect_timeout: 6,
    onnotice: () => {},
  },
);
// Use the same timestamp and JSON serializers as the production db.$client.
require("drizzle-orm/postgres-js").drizzle(sql);
function load(path, imports = {}) {
  const mod = { exports: {} };
  // Load the actual route with a transaction-scoped client and a synthetic session.
  const ts = require("typescript");
  const code = ts.transpileModule(
    fs
      .readFileSync(path, "utf8")
      .replace(
        "select publish_approved_recording(",
        "select pg_temp.publish_approved_recording(",
      ),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
      },
    },
  ).outputText;
  new Function("module", "exports", "require", code)(
    mod,
    mod.exports,
    (id) => imports[id] || require(id),
  );
  return mod.exports;
}
sql
  .begin(async (tx) => {
    await tx`create temporary table "user"(id text primary key,name text,image text) on commit drop`;
    await tx`set local search_path = pg_temp`;
    await tx`create temporary table "session"(id text primary key, user_id text, expires_at timestamptz) on commit drop`;
    await tx
      .unsafe(
        fs
          .readFileSync("scripts/chat.sql", "utf8")
          .replaceAll("CREATE TABLE IF NOT EXISTS", "CREATE TEMPORARY TABLE"),
      )
      .simple();
    await tx`insert into "user" values ('a','A'),('b','B')`;
    await tx`insert into chat_profiles(user_id,username,display_name) values('a','alice','Alice')`;
    const [{ id }] =
      await tx`insert into chat_conversations default values returning id`;
    await tx`insert into chat_members(conversation_id,user_id) values(${id},'a'),(${id},'b')`;
    tx.begin = (fn) => tx.savepoint(fn);
    let who = "a";
    const events = [];
    const imports = {
      "@/db": { db: { $client: tx } },
      "@/lib/chat": load("src/lib/chat.ts"),
      "@/lib/api": {
        handle: (f) => f(),
        ok: (x) => x,
        fail: (error, status = 400) => ({ error, status }),
      },
      "@/lib/session": { requireUser: async () => ({ user: { id: who } }) },
      "@/lib/chat-push": {},
      "next/server": { after: () => {} },
    };
    process.grooveLive = {
      online: () => true,
      publish: (...args) => events.push(args),
    };
    imports["@/lib/chat-live"] = load("src/lib/chat-live.ts", imports);
    const route = load(
      "src/app/api/chat/conversations/[id]/messages/route.ts",
      imports,
    );
    const req = {
      headers: new Headers({ "X-Groove-Expiry": "1" }),
      nextUrl: new URL("http://localhost"),
      json: async () => ({ content: "test" }),
    };
    const result = await route.POST(req, { params: { id } });
    assert.equal(result.message.userName, "Alice");
    assert.deepEqual(events, [
      ["a", id, "message"],
      ["b", id, "message"],
    ]);
    who = "b";
    const page = await route.GET(req, { params: { id } });
    assert.equal(page.messages.length, 1);
    assert.equal(page.messages[0].id, result.message.id);
    await tx`insert into "session" values ('sess','b',now()+interval '1 day')`;
    await tx`insert into chat_devices(session_id,token) values ('sess','fake')`;
    const [{ id: other }] =
      await tx`insert into chat_conversations default values returning id`;
    await tx`insert into chat_members(conversation_id,user_id) values(${other},'a'),(${other},'b')`;
    const [{ id: wrong }] =
      await tx`insert into chat_messages(conversation_id,user_id,content) values(${other},'a','other') returning id`;
    const read = load(
      "src/app/api/chat/conversations/[id]/read/route.ts",
      imports,
    );
    const mark = (through) =>
      read.POST({ json: async () => ({ through }) }, { params: { id } });
    const calls = [];
    global.fetch = async (url, opts) => {
      calls.push(JSON.parse(opts.body).message.data);
      return { ok: true };
    };
    process.env.GROOVE_FCM_PROJECT = "fake";
    const push = load("src/lib/chat-push.ts", {
      ...imports,
      "google-auth-library": {
        GoogleAuth: class {
          getAccessToken() {
            return "fake";
          }
        },
      },
    });
    async function summary(count) {
      await push.pushChat("b", id);
      assert.equal(calls.length, 1);
      const data = calls.pop();
      assert.equal(data.sender, "Alice");
      assert.equal(data.thread, id);
      assert.equal(data.unread, String(count));
      assert.deepEqual(Object.keys(data).sort(), [
        "kind",
        "message",
        "recipient",
        "sender",
        "stamp",
        "thread",
        "unread",
      ]);
      assert.ok(Number(data.stamp) > 0);
      return data.message;
    }
    const first = await summary(1);
    const [{ id: second }] =
      await tx`insert into chat_messages(conversation_id,user_id,content,created_at) values(${id},'a','secret',now()+interval '1 second') returning id`;
    assert.equal(await summary(2), second);
    assert.equal((await mark(wrong)).status, 404);
    assert.ok((await mark(first)).read);
    assert.equal(await summary(1), second);
    await tx`insert into chat_messages(conversation_id,user_id,content,created_at) select ${id},'a','private',now()+i*interval '1 second' from generate_series(2,7) i`;
    const latest = await summary(4);
    await mark(latest);
    await mark(first);
    await push.pushChat("b", id);
    assert.equal(calls.length, 0);
    console.log(
      "PASS unread counts, privacy, isolated senders, stale and cross-thread read actions",
    );
    const actions = load(
      "src/app/api/chat/conversations/[id]/actions/route.ts",
      imports,
    );
    const act = (action, ids, extra = {}) =>
      actions.POST(
        { json: async () => ({ action, ids, ...extra }) },
        { params: { id } },
      );
    const get = () => route.GET(req, { params: { id } });
    assert.equal((await get()).conversation.user.online, false);
    const reply = (
      await route.POST(
        { json: async () => ({ content: "response", replyToId: first }) },
        { params: { id } },
      )
    ).message;
    assert.equal((await get()).conversation.user.online, true);
    await imports["@/lib/chat-live"].presenceChanged("a", false);
    assert.ok((await get()).conversation.user.lastSeen);
    const inbox = load("src/app/api/chat/conversations/route.ts", imports);
    assert.ok(
      (await inbox.GET(req)).conversations.find((c) => c.id === id).user.online,
    );
    assert.equal(
      (await act("edit", [first], { content: "not mine" })).status,
      403,
    );
    assert.equal((await act("delete", [first, reply.id])).status, 403);
    assert.equal(
      (await act("edit", [reply.id], { content: "Updated" })).count,
      1,
    );
    assert.ok((await get()).messages.find((m) => m.id === reply.id).editedAt);
    assert.equal(
      (await act("forward", [first, second], { target: other })).count,
      2,
    );
    const copied = (
      await route.GET(req, { params: { id: other } })
    ).messages.filter((m) => m.forwarded);
    assert.deepEqual(
      copied.map((m) => m.content),
      ["test", "secret"],
    );
    const marks = load("src/app/api/chat/marks/route.ts", imports);
    const list = (query = "") =>
      marks.GET({ nextUrl: new URL("http://localhost/?" + query) });
    assert.equal((await act("save", [first])).count, 1);
    assert.equal((await act("pin", [first])).count, 1);
    assert.equal((await list()).messages.length, 1);
    who = "a";
    assert.equal((await list()).messages.length, 0);
    assert.equal((await list("thread=" + id)).messages.length, 1);
    who = "b";
    assert.equal((await act("hide", [first])).count, 1);
    assert.equal((await list()).messages.length, 0);
    assert.equal((await list("thread=" + id)).messages.length, 0);
    assert.equal(
      (await get()).messages.find((m) => m.id === reply.id).replyToId,
      first,
    );
    console.log(
      "PASS private saves, shared pins, hidden marks, preserved reply binding",
    );
    assert.ok(!(await get()).messages.some((m) => m.id === first));
    assert.equal(
      (await get()).messages.find((m) => m.id === reply.id).replyTo,
      null,
    );
    assert.equal(
      (await act("forward", [first], { target: other })).status,
      403,
    );
    assert.equal((await act("delete", [reply.id])).count, 1);
    who = "a";
    assert.ok((await get()).messages.some((m) => m.id === first));
    assert.ok(!(await get()).messages.some((m) => m.id === reply.id));
    const privateMsg = (
      await route.POST(
        { json: async () => ({ content: "GroovePrivate1.test" }) },
        { params: { id } },
      )
    ).message;
    assert.equal(
      (await act("forward", [privateMsg.id], { target: other })).status,
      403,
    );
    assert.equal(
      (await act("edit", [privateMsg.id], { content: "bad" })).status,
      403,
    );
    who = "c";
    assert.equal((await act("hide", [first])).status, 403);
    console.log(
      "PASS reciprocal presence, inbox, edit authorization, multi-delete, forwarding, private restrictions and hide isolation",
    );
    assert.equal((await route.GET(req, { params: { id } })).status, 404);
    console.log(
      "PASS transaction, display name, both events, recipient read, nonmember rejected",
    );
    const pushes = [];
    imports["@/lib/chat-push"] = {
      pushChat: async (...args) => pushes.push(args),
    };
    const worker = load("src/lib/chat-timer.ts", imports);
    imports["@/lib/chat-timer"] = worker;
    const timed = load(
      "src/app/api/chat/conversations/[id]/timed/route.ts",
      imports,
    );
    const context = { params: { id } };
    const send = (sendAt, lifetime) =>
      timed.POST(
        { json: async () => ({ content: "later", sendAt, lifetime }) },
        context,
      );
    const pending = async () => (await timed.GET(req, context)).messages;
    const cancel = (key) =>
      timed.DELETE(
        { nextUrl: new URL("http://localhost/?message=" + key) },
        context,
      );
    const future = Date.now() + 60000;
    assert.equal((await send(future, 60)).status, 404);
    who = "a";
    assert.equal((await send(Date.now() - 1, 60)).status, 400);
    assert.equal((await send(future, 72)).status, 400);
    assert.equal((await send(future, 60)).scheduled, true);
    const [queued] = await pending();
    assert.ok(queued.id);
    assert.match(queued.createdAt, /T.*Z$/);
    assert.equal(Date.parse(queued.createdAt), future);
    who = "b";
    assert.equal((await pending()).length, 0);
    assert.equal((await cancel(queued.id)).status, 409);
    assert.ok(!(await get()).messages.some((m) => m.id === queued.id));
    who = "a";
    assert.ok((await cancel(queued.id)).cancelled);
    assert.equal((await pending()).length, 0);
    await send(future, 60);
    const [due] = await pending();
    await tx`update chat_scheduled set send_at=now()-interval '1 minute'`;
    // Simulate a restart with a due message in the database. No phone or HTTP request wakes it.
    const stop = worker.startChatWorker();
    try {
      for (let i = 0; i < 200 && !pushes.length; ++i)
        await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      stop();
    }
    assert.equal(pushes.length, 1);
    await worker.drainTimers();
    assert.deepEqual(pushes, [["b", id]]);
    assert.equal((await pending()).length, 0);
    who = "b";
    const delivered = (await get()).messages.filter((m) => m.id === due.id);
    assert.equal(delivered.length, 1);
    assert.ok(delivered[0].expiresAt);
    const legacy = await route.GET({ ...req, headers: new Headers() }, context);
    assert.match(
      legacy.messages.find((m) => m.id === due.id).content,
      /Update Groove/,
    );
    assert.equal(delivered[0].content, "later");
    for (const op of ["save", "pin", "forward"])
      assert.equal((await act(op, [due.id], { target: other })).status, 403);
    await tx`update chat_messages set expires_at=now()-interval '1 minute' where id=${due.id}`;
    assert.ok(!(await get()).messages.some((m) => m.id === due.id));
    await worker.drainTimers();
    assert.equal(
      (await tx`select id from chat_messages where id=${due.id}`).length,
      0,
    );
    assert.equal((await send(null, 3600)).scheduled, false);
    assert.ok((await get()).messages.some((m) => m.expiresAt));
    console.log(
      "PASS schedule, isolation, cancellation, delivery once, expiry cutoff and cleanup",
    );
    const groupRoute = load("src/app/api/chat/groups/route.ts", imports);
    await tx`insert into chat_profiles(user_id,username,display_name) values('b','bobby','Bob')`;
    who = "a";
    const groupAction = (action, content = "", fields = {}) =>
      groupRoute.POST({
        ...req,
        json: async () => ({ id: gid, action, content, ...fields }),
      });
    let gid = "";
    gid = (await groupAction("create", "Listening club")).id;
    assert.ok(gid);
    const readGroup = () =>
      groupRoute.GET({
        ...req,
        nextUrl: new URL("http://localhost?id=" + gid),
      });
    assert.ok((await groupAction("invite", "@Bobby")).id);
    who = "b";
    assert.equal((await readGroup()).status, 404);
    assert.equal((await groupRoute.GET(req)).groups[0].invited, true);
    assert.ok((await groupAction("accept")).id);
    assert.equal((await groupAction("promote", "b")).status, 403);
    assert.equal((await groupAction("announce", "spam")).status, 403);
    assert.ok((await groupAction("send", "@alice hello")).id);
    assert.equal(
      (await groupAction("poll", "Pick one", { options: ["A", "a"] })).status,
      400,
    );
    assert.ok(
      (await groupAction("poll", "Pick one", { options: ["A", "B"] })).id,
    );
    const poll = (await readGroup()).messages.find((x) => x.options);
    assert.deepEqual(poll.options, ["A", "B"]);
    assert.match(poll.createdAt, /T.*Z$/);
    assert.equal(
      (await groupAction("vote", poll.id, { choice: 2 })).status,
      400,
    );
    await groupAction("vote", poll.id, { choice: 0 });
    await groupAction("vote", poll.id, { choice: 1 });
    assert.deepEqual(
      (await readGroup()).messages.find((x) => x.options).votes,
      [0, 1],
    );
    who = "a";
    assert.equal((await groupAction("leave")).status, 409);
    await groupAction("promote", "b");
    who = "b";
    assert.ok((await groupAction("announce", "News")).id);
    assert.equal((await groupAction("remove", "a")).status, 403);
    who = "a";
    await groupAction("transfer", "b");
    who = "b";
    assert.ok((await groupAction("remove", "a")).id);
    who = "a";
    assert.equal((await readGroup()).status, 404);
    assert.equal((await groupAction("send", "no")).status, 404);
    who = "b";
    assert.ok((await groupAction("leave")).id);
    assert.equal((await readGroup()).status, 404);
    console.log(
      "PASS group invitations, history protection, roles, poll replacement, transfer and removal",
    );

    await tx
      .unsafe(
        `
      CREATE TEMPORARY TABLE artists(id uuid primary key default gen_random_uuid(),name text,avatar_file_id text);
      CREATE TEMPORARY TABLE songs(id uuid primary key default gen_random_uuid(),title text,primary_artist_id uuid,audio_file_id text,cover_file_id text,duration_sec int,created_by text);
      CREATE TEMPORARY TABLE song_artists(song_id uuid,artist_id uuid,role text);
      CREATE TEMPORARY TABLE releases(id uuid default gen_random_uuid(),title text,artist_id uuid,kind text,tracks jsonb,created_by text);
    `,
      )
      .simple();
    const ddl = fs.readFileSync("scripts/mobile-sync.sql", "utf8");
    await tx
      .unsafe(
        ddl
          .slice(
            ddl.indexOf("CREATE TABLE IF NOT EXISTS approved_recordings"),
            ddl.indexOf("CREATE INDEX IF NOT EXISTS mobile_tracks_recent"),
          )
          .replaceAll("CREATE TABLE IF NOT EXISTS", "CREATE TEMPORARY TABLE")
          .replace("FUNCTION publish_", "FUNCTION pg_temp.publish_"),
      )
      .simple();
    await tx`insert into approved_recordings(video_id,audio_file_id,title,artist,duration_sec,approved_by)
      values ('yt:aaaaaaaaaaa','localA','Test','Artist',30,'a'),('yt:bbbbbbbbbbb','localB','Alt','Alias',30,'a'),('yt:ccccccccccc','remote','Remote','Artist',50,'a')`;
    let uploads = 0,
      bumps = 0;
    process.env.STORAGE_PROVIDER = "dropin";
    imports["@/lib/server-cache"] = { invalidate: async () => {} };
    imports["@/lib/feed-events"] = { bumpFeedVersion: async () => bumps++ };
    imports["@/lib/mobile-sync"] = load("src/lib/mobile-sync.ts");
    imports["@/lib/storage"] = {
      MAX_FILE_BYTES: 512,
      localFileMeta: async (id) =>
        id === "remote" ? null : { name: id, size: 4, mime: "audio/mpeg" },
      readLocalFile: async () => new Response("test"),
      uploadFile: async () => ({ provider: "dropin", id: "audio" + ++uploads }),
    };
    const importer = load("src/lib/recording-import.ts", imports);
    await importer.matchRecordings([
      "aaaaaaaaaaa",
      "yt:aaaaaaaaaaa",
      "bbbbbbbbbbb",
      "ccccccccccc",
      "xxxxxxxxxxx",
    ]);
    await importer.matchRecordings(["aaaaaaaaaaa", "bbbbbbbbbbb"]);
    assert.equal(uploads, 1);
    assert.equal(bumps, 1);
    assert.equal((await tx`select * from songs`).length, 2);
    assert.equal(
      (
        await tx`select * from approved_recordings where published_at is not null`
      ).length,
      3,
    );
    console.log(
      "PASS approved-only search, repeated results, duplicate audio bytes, existing Dropin file reuse",
    );
    throw new Error("rollback");
  })
  .catch((e) => {
    if (e.message !== "rollback") {
      console.error(
        "Integration test failed",
        e.code || e.name,
        e instanceof assert.AssertionError ? e.message : "",
      );
      process.exitCode = 1;
    }
  })
  .finally(() => sql.end());
