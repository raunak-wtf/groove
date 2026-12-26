-- The existing mobile endpoint advances played_at only on a play. Capture that
-- change atomically, including writes from servers still on the previous build.
CREATE TABLE IF NOT EXISTS public.youtube_plays (
  user_id text NOT NULL,
  video_id text NOT NULL,
  played_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, video_id, played_at),
  FOREIGN KEY (user_id, video_id) REFERENCES public.mobile_tracks(user_id, video_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS youtube_plays_video_idx ON public.youtube_plays(video_id);
CREATE INDEX IF NOT EXISTS youtube_plays_time_idx ON public.youtube_plays(played_at);

CREATE OR REPLACE FUNCTION public.groove_capture_youtube_play() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.played_at IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.played_at IS DISTINCT FROM OLD.played_at) THEN
    INSERT INTO public.youtube_plays(user_id,video_id,played_at)
    VALUES (NEW.user_id,NEW.video_id,NEW.played_at) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS groove_youtube_play ON public.mobile_tracks;
CREATE TRIGGER groove_youtube_play AFTER INSERT OR UPDATE OF played_at ON public.mobile_tracks
FOR EACH ROW EXECUTE FUNCTION public.groove_capture_youtube_play();

-- One known play per listener and video. Never infer repeats from taste signals.
INSERT INTO public.youtube_plays(user_id,video_id,played_at)
SELECT user_id,video_id,played_at FROM public.mobile_tracks WHERE played_at IS NOT NULL
ON CONFLICT DO NOTHING;
