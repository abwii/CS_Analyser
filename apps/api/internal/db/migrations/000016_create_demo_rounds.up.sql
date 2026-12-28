-- One row per round that counts towards the score. Times are in seconds since
-- the end of the freeze time, which is also when the economy is read.
CREATE TABLE demo_rounds (
    demo_id BIGINT NOT NULL REFERENCES demos (id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    duration_seconds DOUBLE PRECISION NOT NULL,
    winner TEXT CHECK (winner IN ('attack', 'defense')),
    end_reason TEXT,
    -- Team playing T in this round, named by the side it ended the match on
    -- (2 = T, 3 = CT), like demos.players[].team_number.
    t_team_number SMALLINT CHECK (t_team_number IN (2, 3)),
    bomb_site TEXT CHECK (bomb_site IN ('A', 'B')),
    bomb_planted_seconds DOUBLE PRECISION,
    bomb_defused_seconds DOUBLE PRECISION,
    t_equipment INTEGER NOT NULL,
    t_money INTEGER NOT NULL,
    t_buy TEXT NOT NULL CHECK (t_buy IN ('pistol', 'eco', 'force', 'full')),
    ct_equipment INTEGER NOT NULL,
    ct_money INTEGER NOT NULL,
    ct_buy TEXT NOT NULL CHECK (ct_buy IN ('pistol', 'eco', 'force', 'full')),
    PRIMARY KEY (demo_id, round)
);
