BEGIN;

-- Kashti uses the two-celebrant animated editor and publishes a wedding.
INSERT INTO templates (slug, title, format, occasions, max_functions, capabilities)
VALUES ('kashti', 'Kashti', 'ANIMATED', ARRAY['WEDDING'::"EventType"], 6,
        '{"celebrants":2,"family":true,"gallery":true}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO audio_tracks (slug, title, audio_url, duration_seconds)
VALUES ('kashti', 'Kashti', '/music/kashti.mp3', 72)
ON CONFLICT (slug) DO NOTHING;

-- Resolve per-environment UUIDs and preserve any existing editorial choices.
INSERT INTO template_audio (template_id, audio_id, sort_order, is_default)
SELECT t.id, a.id, s.position::int,
       s.position = 1 AND NOT EXISTS (
         SELECT 1 FROM template_audio old WHERE old.template_id = t.id
       )
FROM templates t
CROSS JOIN unnest(ARRAY['kashti', 'chandni', 'mogra']) WITH ORDINALITY AS s(track_slug, position)
JOIN audio_tracks a ON a.slug = s.track_slug
WHERE t.slug = 'kashti'
ON CONFLICT (template_id, audio_id) DO NOTHING;

COMMIT;
