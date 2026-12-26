-- Additive. Apply before enabling the updated clients. Existing plays/likes remain authoritative.
CREATE TABLE IF NOT EXISTS taste_events (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 event_id uuid NOT NULL, session_id uuid NOT NULL, song_id text NOT NULL,
 previous_id text, completed real NOT NULL CHECK(completed BETWEEN 0 AND 1),
 skipped boolean NOT NULL, early boolean NOT NULL, starter boolean NOT NULL,
 bucket smallint NOT NULL CHECK(bucket BETWEEN 0 AND 3),
 created_at timestamptz NOT NULL, PRIMARY KEY(user_id,event_id)
);
CREATE INDEX IF NOT EXISTS taste_session_idx ON taste_events(user_id,session_id) WHERE skipped;
CREATE INDEX IF NOT EXISTS taste_song_idx ON taste_events(user_id,song_id,created_at DESC);
CREATE TABLE IF NOT EXISTS user_searches (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 event_id uuid NOT NULL, query text NOT NULL, clicked_song_id text, clicked_artist_id text,
 created_at timestamptz NOT NULL, PRIMARY KEY(user_id,event_id)
);
CREATE INDEX IF NOT EXISTS taste_search_idx ON user_searches(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS song_transitions (
 song_a_id text NOT NULL, song_b_id text NOT NULL, count bigint NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(song_a_id,song_b_id)
);
CREATE INDEX IF NOT EXISTS taste_next_idx ON song_transitions(song_a_id,count DESC);
CREATE TABLE IF NOT EXISTS taste_preferences (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE, genres text[] NOT NULL
);
CREATE INDEX IF NOT EXISTS taste_plays_idx ON plays(user_id,played_at DESC,song_id);
CREATE OR REPLACE VIEW user_song_stats AS
 SELECT user_id,song_id,avg(completed) avg_completion,
 count(*) FILTER(WHERE previous_id=song_id) loop_count,bool_or(starter) is_session_starter,
 count(*) FILTER(WHERE skipped) skip_count,max(created_at) FILTER(WHERE early) last_skip
 FROM taste_events GROUP BY user_id,song_id;
CREATE OR REPLACE VIEW user_time_profiles AS
 SELECT e.user_id,e.bucket,s.genre,count(*) play_count FROM taste_events e
 JOIN songs s ON s.id::text=e.song_id WHERE NOT e.skipped GROUP BY e.user_id,e.bucket,s.genre;
