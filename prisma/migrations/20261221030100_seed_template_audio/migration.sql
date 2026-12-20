BEGIN;

-- MP3 and M4A files ship with the web app. Slugs are stable across environments.
INSERT INTO audio_tracks (slug, title, audio_url, duration_seconds) VALUES
  ('diya', 'Diya', '/films/diya.m4a', 32),
  ('lagoon', 'Lagoon', '/films/lagoon.m4a', 32),
  ('aaj-se', 'Aaj Se', '/music/aaj-se.mp3', 199),
  ('baarish', 'Baarish', '/music/baarish.mp3', 58),
  ('bombay-summer', 'Bombay Summer', '/music/bombay-summer.mp3', 124),
  ('chandni', 'Chandni', '/music/chandni.mp3', 53),
  ('chettinad', 'Chettinad', '/music/chettinad.mp3', 87),
  ('ganesh-vandana', 'Ganesh Vandana', '/music/ganesh-vandana.mp3', 22),
  ('judijodi', 'Judi Jodi', '/music/judijodi.m4a', 53),
  ('kinara', 'Kinara', '/music/kinara.mp3', 51),
  ('mangalam', 'Mangalam', '/music/mangalam.mp3', 9),
  ('mogra', 'Mogra', '/music/mogra.mp3', 49),
  ('naraina', 'Naraina', '/music/naraina.mp3', 211),
  ('prabhat', 'Prabhat', '/music/prabhat.mp3', 64),
  ('rajwada', 'Rajwada', '/music/rajwada.mp3', 10),
  ('sangeet', 'Sangeet', '/music/sangeet.mp3', 10),
  ('shahi', 'Shahi', '/music/shahi.mp3', 14),
  ('shayar-reimagined-v1', 'Shayar (Reimagined)', '/music/shayar-reimagined-v1.mp3', 181),
  ('sukoon', 'Sukoon', '/music/sukoon.mp3', 26),
  ('tu', 'Tu', '/music/tu.mp3', 247)
ON CONFLICT (slug) DO NOTHING;

-- The first song is the default. Reruns never replace editorial choices or
-- re-enable hidden tracks. Look up UUIDs locally rather than copying IDs.
WITH playlist(slug, tracks) AS (VALUES
  ('bloom-and-brass', ARRAY['aaj-se', 'mogra', 'sangeet']),
  ('rambagh-palace', ARRAY['rajwada', 'shahi', 'tu']),
  ('rosewater-folio', ARRAY['tu', 'mogra', 'aaj-se']),
  ('sheesh-mahal', ARRAY['shahi', 'chandni', 'shayar-reimagined-v1']),
  ('shubh-vivah', ARRAY['mangalam', 'ganesh-vandana', 'mogra']),
  ('lotus-dawn', ARRAY['prabhat', 'bombay-summer', 'mogra']),
  ('jashn-noir', ARRAY['naraina', 'sangeet', 'chandni']),
  ('mor-bagh', ARRAY['mogra', 'bombay-summer', 'tu']),
  ('mogra-tide', ARRAY['kinara', 'mogra', 'aaj-se']),
  ('shikara-lake', ARRAY['shayar-reimagined-v1', 'baarish', 'tu']),
  ('palace-express', ARRAY['diya', 'rajwada', 'aaj-se']),
  ('cedar-snow', ARRAY['baarish', 'tu', 'chandni']),
  ('fort-of-stars', ARRAY['chandni', 'shahi', 'shayar-reimagined-v1']),
  ('lakshmi-ashirwad', ARRAY['mangalam', 'prabhat', 'ganesh-vandana']),
  ('kedar-yatra', ARRAY['prabhat', 'bombay-summer', 'mangalam']),
  ('vrindavan-jhula', ARRAY['bombay-summer', 'prabhat', 'mangalam']),
  ('khatu-shyam', ARRAY['prabhat', 'mangalam', 'bombay-summer']),
  ('ram-mandir', ARRAY['prabhat', 'ganesh-vandana', 'mangalam']),
  ('devalaya-temple', ARRAY['ganesh-vandana', 'mangalam', 'prabhat']),
  ('gulmohar-house', ARRAY['aaj-se', 'sukoon', 'mogra']),
  ('kesar-baraat', ARRAY['sangeet', 'naraina', 'rajwada']),
  ('blue-hour', ARRAY['tu', 'chandni', 'baarish']),
  ('gulab-silk', ARRAY['shayar-reimagined-v1', 'mogra', 'sukoon']),
  ('deep-ganga', ARRAY['bombay-summer', 'prabhat', 'chandni']),
  ('pink-city-post', ARRAY['rajwada', 'aaj-se', 'shahi']),
  ('konkan-tide', ARRAY['lagoon', 'kinara', 'tu']),
  ('nilgiri-mist', ARRAY['baarish', 'bombay-summer', 'prabhat']),
  ('malabar-gold', ARRAY['chettinad', 'kinara', 'mangalam']),
  ('vinyl-vows', ARRAY['tu', 'naraina', 'sangeet']),
  ('rang-rez', ARRAY['naraina', 'sangeet', 'aaj-se']),
  ('champaa-temple', ARRAY['chettinad', 'mangalam', 'prabhat']),
  ('chand-bagh', ARRAY['chandni', 'shayar-reimagined-v1', 'mogra']),
  ('patang-sky', ARRAY['sangeet', 'naraina', 'bombay-summer']),
  ('rangoli-aangan', ARRAY['mangalam', 'bombay-summer', 'mogra']),
  ('akash-deep', ARRAY['diya', 'chandni', 'tu']),
  ('ivory-marigold', ARRAY['mogra', 'mangalam', 'aaj-se']),
  ('indigo-heirloom', ARRAY['shahi', 'rajwada', 'bombay-summer']),
  ('champagne-evening', ARRAY['naraina', 'tu', 'chandni']),
  ('berry-birthday', ARRAY['sangeet', 'naraina', 'lagoon']),
  ('olive-terracotta', ARRAY['ganesh-vandana', 'prabhat', 'bombay-summer']),
  ('parrot-garden', ARRAY['bombay-summer', 'mogra', 'tu']),
  ('moonlit-lake', ARRAY['sukoon', 'chandni', 'shayar-reimagined-v1']),
  ('saffron-sun', ARRAY['prabhat', 'mangalam', 'chettinad']),
  ('siya-ram-mithila', ARRAY['judijodi', 'diya', 'bombay-summer']),
  ('siya-ram', ARRAY['judijodi', 'prabhat', 'diya']),
  ('noor-bagh', ARRAY['diya', 'aaj-se', 'shahi']),
  ('jasmine-tide', ARRAY['lagoon', 'tu', 'kinara'])
)
INSERT INTO template_audio (template_id, audio_id, sort_order, is_default)
SELECT t.id, a.id, s.position::int,
       s.position = 1 AND NOT EXISTS (
         SELECT 1 FROM template_audio old WHERE old.template_id = t.id
       )
FROM playlist p
JOIN templates t ON t.slug = p.slug
CROSS JOIN LATERAL unnest(p.tracks) WITH ORDINALITY AS s(track_slug, position)
JOIN audio_tracks a ON a.slug = s.track_slug
ON CONFLICT (template_id, audio_id) DO NOTHING;

COMMIT;
