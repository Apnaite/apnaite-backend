BEGIN;

-- These display offsets never create user accounts or affect personal lists.
CREATE TABLE "template_like_seeds" (
  "template_id" UUID PRIMARY KEY REFERENCES "templates"("id") ON DELETE CASCADE ON UPDATE NO ACTION,
  "base_count" INTEGER NOT NULL CHECK ("base_count" >= 0)
);

-- Draw once per design. The public number stays stable across reads and restarts.
CREATE FUNCTION initial_template_likes(template_format text, template_slug text)
RETURNS integer LANGUAGE sql VOLATILE AS $$
  SELECT CASE
    WHEN template_format = 'TWO_PAGE' THEN 1000 + floor(random() * 1200)::int
    WHEN template_slug IN ('sheesh-mahal', 'ram-mandir', 'siya-ram-mithila')
      THEN 9800 + floor(random() * 651)::int
    WHEN template_format = 'VIDEO' OR template_slug IN
      ('rambagh-palace', 'mor-bagh', 'shubh-vivah', 'lotus-dawn', 'khatu-shyam')
      THEN 7600 + floor(random() * 2000)::int
    ELSE 2350 + floor(random() * 5100)::int
  END;
$$;

CREATE FUNCTION add_template_like_seed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO template_like_seeds (template_id, base_count)
  VALUES (NEW.id, initial_template_likes(NEW.format::text, NEW.slug));
  RETURN NEW;
END;
$$;

CREATE TRIGGER seed_new_template_likes AFTER INSERT ON templates
FOR EACH ROW EXECUTE FUNCTION add_template_like_seed();

INSERT INTO template_like_seeds (template_id, base_count)
SELECT id, initial_template_likes(format::text, slug) FROM templates;

COMMIT;
