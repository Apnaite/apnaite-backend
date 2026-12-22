-- One catalogue entry per film. The editor and its original score share the slug.
DO $films$
DECLARE
  film record;
BEGIN
  FOR film IN
    SELECT * FROM (VALUES
      ('sawan',   'Saawan',  'WEDDING'),
      ('heera',   'Heera',   'ENGAGEMENT'),
      ('udaan',   'Udaan',   'WEDDING'),
      ('mayur',   'Mayur',   'WEDDING'),
      ('marquee', 'Marquee', 'WEDDING'),
      ('raag',    'Raag',    'WEDDING'),
      ('arcade',  'Arcade',  'WEDDING'),
      ('fold',    'Fold',    'ENGAGEMENT'),
      ('baraat',  'Haathi',  'WEDDING'),
      ('reef',    'Reef',    'WEDDING')
    ) AS seed(slug, title, occasion)
  LOOP
    INSERT INTO templates (slug, title, format, occasions, max_functions, capabilities)
    VALUES (film.slug, film.title, 'VIDEO', ARRAY[film.occasion::"EventType"], 1,
            '{"celebrants":2,"family":false,"gallery":false}'::jsonb)
    ON CONFLICT (slug) DO NOTHING;

    INSERT INTO audio_tracks (slug, title, audio_url, duration_seconds)
    VALUES (film.slug, film.title, '/films/' || film.slug || '.mp3', 24)
    ON CONFLICT (slug) DO NOTHING;

    -- Resolve the UUIDs in this database. Preserve any curated playlist and default.
    INSERT INTO template_audio (template_id, audio_id, sort_order, is_default)
    SELECT t.id, a.id, s.position::int, s.position = 1
    FROM templates t
    CROSS JOIN LATERAL unnest(ARRAY[t.slug, 'diya', 'lagoon']) WITH ORDINALITY AS s(track_slug, position)
    JOIN audio_tracks a ON a.slug = s.track_slug
    WHERE t.slug = film.slug AND t.format = 'VIDEO'
      AND NOT EXISTS (SELECT 1 FROM template_audio old WHERE old.template_id = t.id);
  END LOOP;
END;
$films$;
