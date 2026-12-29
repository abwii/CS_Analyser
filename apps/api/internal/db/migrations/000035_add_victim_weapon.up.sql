-- What the victim held, named like the weapon of a kill. NULL for a demo
-- processed before.
ALTER TABLE demo_kills ADD COLUMN victim_weapon TEXT;
