-- Template music for Apnaite (PostgreSQL)
-- Apply the two Prisma migrations first. Running this file as-is is read-only.
-- Catalogue rows and the selected audio are keyed by stable slugs across databases.
-- The template_audio foreign keys use local UUIDs.

-- Inspect every template including disabled rows, in playback order.
SELECT t.id AS template_uuid, t.slug AS template, t.format, t.status,
       a.id AS audio_uuid, a.slug AS track, a.title, a.audio_url, a.duration_seconds,
       m.is_default, m.is_visible, m.sort_order, m.is_active AS assigned,
       a.is_active AS track_active
FROM templates t
LEFT JOIN template_audio m ON m.template_id = t.id
LEFT JOIN audio_tracks a ON a.id = m.audio_id
ORDER BY t.format, t.slug, m.is_default DESC, m.sort_order, a.slug;

-- Check for active designs with no playable default, including a disabled default.
SELECT t.slug, t.format
FROM templates t
WHERE t.status = 'ACTIVE' AND t.format IN ('ANIMATED', 'TWO_PAGE', 'VIDEO')
  AND NOT EXISTS (
    SELECT 1 FROM template_audio m JOIN audio_tracks a ON a.id = m.audio_id
    WHERE m.template_id = t.id AND m.is_active AND m.is_default AND a.is_active
  )
ORDER BY t.slug;

-- Run one example at a time after substituting the slugs. All examples are commented out.
-- A. Add an existing track as an alternative, hidden until enabled.
/*
INSERT INTO template_audio (template_id, audio_id, sort_order, is_visible)
SELECT t.id, a.id, 4, false
FROM templates t CROSS JOIN audio_tracks a
WHERE t.slug = 'khatu-shyam' AND a.slug = 'diya'
ON CONFLICT (template_id, audio_id) DO NOTHING;
*/

-- B. Show an alternative. Change true to false to hide it. A default still plays.
/*
UPDATE template_audio m
SET is_visible = true
FROM templates t, audio_tracks a
WHERE m.template_id = t.id AND m.audio_id = a.id
  AND t.slug = 'khatu-shyam' AND a.slug = 'diya' AND NOT m.is_default;
*/

-- C. Change the default atomically. Replace both slugs as needed.
-- Keep the original row and asset in place for existing guest links.
/*
DO $$
DECLARE
  design uuid;
  song uuid;
BEGIN
  SELECT id INTO STRICT design FROM templates WHERE slug = 'khatu-shyam' FOR UPDATE;
  SELECT a.id INTO STRICT song
  FROM audio_tracks a JOIN template_audio m ON m.audio_id = a.id
  WHERE m.template_id = design AND a.slug = 'bombay-summer' AND m.is_active AND a.is_active
  FOR UPDATE OF m, a;
  UPDATE template_audio SET is_default = false WHERE template_id = design AND is_default;
  UPDATE template_audio SET is_default = true, is_visible = true
  WHERE template_id = design AND audio_id = song;
END $$;
*/

-- D. Remove a choice from just one template. Change the default first if necessary.
/*
UPDATE template_audio m SET is_active = false
FROM templates t, audio_tracks a
WHERE t.id = m.template_id AND a.id = m.audio_id
  AND t.slug = 'khatu-shyam' AND a.slug = 'diya' AND NOT m.is_default;
*/

-- E. Register a new recording after deploying its media and required credits.
-- Use a fresh slug and path for a different recording. Then run example A to assign it.
/*
INSERT INTO audio_tracks (slug, title, audio_url, duration_seconds)
VALUES ('my-new-track', 'My new track', '/music/my-new-track.mp3', 90)
ON CONFLICT (slug) DO NOTHING;
*/
