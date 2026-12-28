-- The pool started with six of the seven competitive maps, too few for the
-- veto orders of competitions. A pool already completed by hand is left alone.
INSERT INTO competitive_maps (name, active)
SELECT 'de_cache', true
WHERE (SELECT count(*) FROM competitive_maps WHERE active) < 7
ON CONFLICT (name) DO NOTHING;
