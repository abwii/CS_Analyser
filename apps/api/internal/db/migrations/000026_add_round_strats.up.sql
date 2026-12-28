-- What someone said a round was, seen from the book of a team. These rounds
-- teach the strats to recognise, and tell how often the guesses are right.
CREATE TABLE round_strats (
    team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    demo_id BIGINT NOT NULL REFERENCES demos(id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    -- NULL when the round is none of the strats of the book.
    strat_id BIGINT REFERENCES strats(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, demo_id, round)
);

CREATE INDEX round_strats_strat_idx ON round_strats (strat_id);
CREATE INDEX round_strats_demo_idx ON round_strats (demo_id);
