BEGIN;

-- The four openings share the same animated wedding editor.
INSERT INTO templates (slug, title, format, occasions, max_functions, capabilities)
SELECT t.slug, t.title, 'ANIMATED', ARRAY['WEDDING'::"EventType"], 6,
       '{"celebrants":2,"family":true,"gallery":true}'::jsonb
FROM (VALUES
  ('aks', 'Aks'),
  ('waqt', 'Waqt'),
  ('first-print', 'First Print'),
  ('neel', 'Neel')
) AS t(slug, title)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO audio_tracks (slug, title, audio_url, duration_seconds)
VALUES ('aks', 'Aks', '/music/aks.mp3', 50)
ON CONFLICT (slug) DO NOTHING;

-- Resolve UUIDs locally. Keep any playlist choices an editor has already made.
INSERT INTO template_audio (template_id, audio_id, sort_order, is_default)
SELECT t.id, a.id, s.position::int,
       s.position = 1 AND NOT EXISTS (
         SELECT 1 FROM template_audio old WHERE old.template_id = t.id
       )
FROM templates t
CROSS JOIN unnest(ARRAY['aks', 'chandni', 'mogra']) WITH ORDINALITY AS s(track_slug, position)
JOIN audio_tracks a ON a.slug = s.track_slug
WHERE t.slug IN ('aks', 'waqt', 'first-print', 'neel')
ON CONFLICT (template_id, audio_id) DO NOTHING;

COMMIT;
