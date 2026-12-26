-- Run after chat.sql. Use the same path for existing listeners and new signups.
CREATE OR REPLACE FUNCTION public.groove_create_chat_profile(uid text, account_name text)
RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  label text := left(btrim(regexp_replace(coalesce(account_name,''), '[[:space:]]+', ' ', 'g')), 80);
  stem text;
  candidate text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.chat_profiles WHERE user_id = uid) THEN RETURN; END IF;
  -- OAuth and older signups may supply an email address as the account name.
  IF label = '' OR strpos(account_name, '@') > 0 THEN label := 'Listener'; END IF;
  stem := btrim(left(regexp_replace(lower(label), '[^a-z0-9]+', '_', 'g'), 23), '_');
  IF stem = '' OR stem = 'listener' OR stem IN
    ('admin','administrator','groove','help','official','root','staff','support','system')
  THEN stem := 'listener'; END IF;
  IF stem !~ '^[a-z]' THEN stem := 'g' || left(stem,22); END IF;
  FOR attempt IN 1..8 LOOP
    -- At least five characters for older clients. Random suffixes avoid exposing IDs.
    candidate := rtrim(stem, '_') || '_' || left(gen_random_uuid()::text, 6);
    INSERT INTO public.chat_profiles(user_id,username,display_name)
      VALUES(uid,candidate,label) ON CONFLICT DO NOTHING;
    IF FOUND OR EXISTS (SELECT 1 FROM public.chat_profiles WHERE user_id = uid) THEN RETURN; END IF;
  END LOOP;
  RAISE EXCEPTION 'Could not allocate a unique chat username';
END $$;

CREATE OR REPLACE FUNCTION public.groove_on_new_listener()
RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  PERFORM public.groove_create_chat_profile(NEW.id, NEW.name);
  RETURN NEW;
END $$;

CREATE OR REPLACE TRIGGER groove_auto_chat_profile
AFTER INSERT ON public."user"
FOR EACH ROW EXECUTE FUNCTION public.groove_on_new_listener();

SELECT public.groove_create_chat_profile(u.id, u.name)
FROM public."user" u WHERE NOT EXISTS
  (SELECT 1 FROM public.chat_profiles p WHERE p.user_id=u.id);
