CREATE TABLE IF NOT EXISTS chat_profiles (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 username text NOT NULL UNIQUE,
 display_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_conversations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 direct_key text UNIQUE,
 is_group boolean NOT NULL DEFAULT false,
 title text,
 created_by text REFERENCES "user"(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_members (
 conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 last_read_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(conversation_id,user_id)
);
CREATE INDEX IF NOT EXISTS chat_members_user_idx ON chat_members(user_id);
ALTER TABLE chat_members ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS chat_conversations_updated_idx ON chat_conversations(updated_at DESC);
CREATE TABLE IF NOT EXISTS chat_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 content text NOT NULL DEFAULT '',
 reply_to_id uuid,
 attachment_file_id text,
 attachment_name text,
 attachment_mime text,
 attachment_size integer,
 created_at timestamptz NOT NULL DEFAULT now(),
 deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id,created_at);

CREATE INDEX IF NOT EXISTS chat_messages_active_recent_idx
  ON chat_messages(conversation_id, created_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS chat_reactions (
 message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 emoji text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(message_id,user_id,emoji)
);

CREATE TABLE IF NOT EXISTS chat_typing (
 conversation_id uuid NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(conversation_id,user_id)
);

CREATE TABLE IF NOT EXISTS chat_devices (
 session_id text PRIMARY KEY REFERENCES "session"(id) ON DELETE CASCADE,
 token text NOT NULL UNIQUE,
 updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE chat_profiles ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edited_at timestamptz;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS forwarded boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS chat_hidden (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
 PRIMARY KEY(user_id,message_id)
);
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS pinned_at timestamptz;
CREATE INDEX IF NOT EXISTS chat_pins_idx ON chat_messages(conversation_id,pinned_at DESC) WHERE pinned_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS chat_saved (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 message_id uuid NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
 saved_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,message_id)
);
CREATE INDEX IF NOT EXISTS chat_saved_recent ON chat_saved(user_id,saved_at DESC);
