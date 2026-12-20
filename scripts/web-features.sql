-- Additive migration. Existing playlists remain private and keep their ordering.
CREATE TABLE IF NOT EXISTS listener_settings (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 public_profile boolean NOT NULL DEFAULT false, share_activity boolean NOT NULL DEFAULT false,
 bio text NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS listener_follows (
 user_id text REFERENCES "user"(id) ON DELETE CASCADE,
 target_id text REFERENCES "user"(id) ON DELETE CASCADE,
 PRIMARY KEY(user_id,target_id)
);
CREATE TABLE IF NOT EXISTS listener_signals (
 user_id text REFERENCES "user"(id) ON DELETE CASCADE,
 song_id uuid REFERENCES songs(id) ON DELETE CASCADE,
 skips int NOT NULL DEFAULT 0, finishes int NOT NULL DEFAULT 0, hidden boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(user_id,song_id)
);
CREATE TABLE IF NOT EXISTS listening_devices (
 session_id text PRIMARY KEY REFERENCES session(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 name text NOT NULL, queue jsonb NOT NULL, current_id uuid NOT NULL,
 position_sec float8 NOT NULL, playing boolean NOT NULL,
 command text, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS releases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL,
 artist_id uuid NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
 kind text NOT NULL, year int, tracks jsonb NOT NULL, credits text NOT NULL DEFAULT '',
 created_by text REFERENCES "user"(id) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS jam_votes (
 item_id uuid REFERENCES jam_songs(id) ON DELETE CASCADE,
 user_id text REFERENCES "user"(id) ON DELETE CASCADE, PRIMARY KEY(item_id,user_id)
);
ALTER TABLE playlists ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'private',
 ADD COLUMN IF NOT EXISTS pinned boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS folder text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS removed_at timestamptz;
ALTER TABLE playlist_songs ADD COLUMN IF NOT EXISTS position int;

ALTER TABLE listener_settings ADD COLUMN IF NOT EXISTS listenbrainz_token text,
 ADD COLUMN IF NOT EXISTS listenbrainz_user text,
 ADD COLUMN IF NOT EXISTS scrobble_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE listener_settings ADD COLUMN IF NOT EXISTS lastfm_session_key text,
 ADD COLUMN IF NOT EXISTS lastfm_user text,
 ADD COLUMN IF NOT EXISTS lastfm_enabled boolean NOT NULL DEFAULT false;
