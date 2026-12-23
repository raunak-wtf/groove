CREATE TABLE IF NOT EXISTS mobile_queue (
 user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
 writer text NOT NULL, queue jsonb NOT NULL, current_index integer NOT NULL,
 position_ms integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS mobile_tracks (
 user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 video_id text NOT NULL, title text NOT NULL, artist text NOT NULL,
 duration integer NOT NULL, played_at timestamptz, liked_at timestamptz,
 PRIMARY KEY(user_id,video_id)
);
CREATE TABLE IF NOT EXISTS mobile_playlist_tracks (
 playlist_id uuid NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
 user_id text NOT NULL, video_id text NOT NULL, added_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(playlist_id,video_id),
 FOREIGN KEY(user_id,video_id) REFERENCES mobile_tracks(user_id,video_id) ON DELETE CASCADE
);

-- Only an editor can stage an already licensed, uploaded recording. Client metadata
-- is never used as the authority for a public song or an artist's identity.
CREATE TABLE IF NOT EXISTS approved_recordings (
 video_id text PRIMARY KEY, audio_file_id text NOT NULL UNIQUE,
 title text NOT NULL, artist text NOT NULL, album text, cover_file_id text,
 avatar_file_id text, duration_sec integer NOT NULL,
 approved_by text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 published_at timestamptz, song_id uuid REFERENCES songs(id) ON DELETE SET NULL
);

ALTER TABLE approved_recordings ADD COLUMN IF NOT EXISTS dropin_audio_id text;
CREATE TABLE IF NOT EXISTS recording_assets (
 sha256 text PRIMARY KEY, dropin_id text NOT NULL UNIQUE
);

CREATE OR REPLACE FUNCTION publish_approved_recording(source_id text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
  source approved_recordings%ROWTYPE;
  performer uuid;
  recording uuid;
  album_id uuid;
BEGIN
  SELECT * INTO source FROM approved_recordings WHERE video_id=source_id AND published_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  source.audio_file_id := coalesce(source.dropin_audio_id,source.audio_file_id);
  PERFORM pg_advisory_xact_lock(hashtext(lower(source.artist)));
  SELECT id INTO performer FROM artists WHERE lower(btrim(name))=lower(source.artist) ORDER BY id LIMIT 1;
  SELECT id INTO recording FROM songs WHERE audio_file_id=source.audio_file_id OR
     (primary_artist_id=performer AND lower(btrim(title))=lower(source.title))
     ORDER BY (audio_file_id=source.audio_file_id) DESC LIMIT 1;
  IF recording IS NULL THEN
    IF performer IS NULL THEN
      INSERT INTO artists(name,avatar_file_id) VALUES(source.artist,source.avatar_file_id) RETURNING id INTO performer;
    END IF;
    INSERT INTO songs(title,primary_artist_id,audio_file_id,cover_file_id,duration_sec,created_by)
      VALUES(source.title,performer,source.audio_file_id,source.cover_file_id,source.duration_sec,source.approved_by)
      RETURNING id INTO recording;
    INSERT INTO song_artists(song_id,artist_id,role) VALUES(recording,performer,'primary');
  ELSE
    SELECT primary_artist_id INTO performer FROM songs WHERE id=recording;
  END IF;
  IF source.album IS NOT NULL AND performer IS NOT NULL THEN
    SELECT id INTO album_id FROM releases WHERE artist_id=performer AND lower(title)=lower(source.album)
      ORDER BY id LIMIT 1 FOR UPDATE;
    IF album_id IS NULL THEN
      INSERT INTO releases(title,artist_id,kind,tracks,created_by)
        VALUES(source.album,performer,'Album',jsonb_build_array(recording),source.approved_by);
    ELSE
      UPDATE releases SET tracks=tracks || jsonb_build_array(recording)
        WHERE id=album_id AND NOT (tracks ? recording::text) AND jsonb_array_length(tracks)<100;
    END IF;
  END IF;
  UPDATE approved_recordings SET song_id=recording,published_at=now() WHERE video_id=source_id;
  RETURN true;
END $$;

CREATE INDEX IF NOT EXISTS mobile_tracks_recent ON mobile_tracks(user_id,played_at DESC) WHERE played_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS mobile_tracks_liked ON mobile_tracks(user_id,liked_at DESC) WHERE liked_at IS NOT NULL;
