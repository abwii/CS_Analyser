-- What a team, or one of its players, wants to reach by a given day.
CREATE TABLE goals (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    -- NULL for the whole team.
    steamid BIGINT,
    stat TEXT NOT NULL,
    target DOUBLE PRECISION NOT NULL,
    due_on DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Goals of a player go with their place in the team.
    FOREIGN KEY (team_id, steamid) REFERENCES team_members(team_id, steamid) ON DELETE CASCADE
);

CREATE INDEX goals_team_idx ON goals (team_id, steamid);
