-- Kills with where both players stood. Seconds count from the end of the
-- freeze time and go on after the round is over: compare them with
-- demo_rounds.duration_seconds to leave those out.
CREATE TABLE demo_kills (
    demo_id BIGINT NOT NULL REFERENCES demos (id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    round INTEGER NOT NULL,
    seconds DOUBLE PRECISION NOT NULL,
    weapon TEXT,
    headshot BOOLEAN NOT NULL,
    -- The attacker is NULL for a fall or the bomb.
    attacker_steamid BIGINT,
    attacker_team TEXT CHECK (attacker_team IN ('attack', 'defense')),
    attacker_x DOUBLE PRECISION,
    attacker_y DOUBLE PRECISION,
    attacker_z DOUBLE PRECISION,
    attacker_callout TEXT,
    victim_steamid BIGINT NOT NULL,
    victim_team TEXT NOT NULL CHECK (victim_team IN ('attack', 'defense')),
    victim_x DOUBLE PRECISION,
    victim_y DOUBLE PRECISION,
    victim_z DOUBLE PRECISION,
    victim_callout TEXT,
    assister_steamid BIGINT,
    -- The assist is a flash rather than damage.
    flash_assist BOOLEAN NOT NULL,
    PRIMARY KEY (demo_id, number)
);

-- What each player had in a round, once the team had bought.
CREATE TABLE demo_player_rounds (
    demo_id BIGINT NOT NULL REFERENCES demos (id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    steamid BIGINT NOT NULL,
    team TEXT NOT NULL CHECK (team IN ('attack', 'defense')),
    equipment INTEGER NOT NULL,
    money INTEGER NOT NULL,
    -- NULL when the player only had a pistol.
    primary_weapon TEXT,
    -- Price of the grenades still held when dying. NULL for a survivor.
    unused_utility INTEGER,
    PRIMARY KEY (demo_id, round, steamid)
);
