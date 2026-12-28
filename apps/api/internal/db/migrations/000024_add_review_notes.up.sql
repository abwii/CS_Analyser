CREATE TABLE review_notes (
    id BIGSERIAL PRIMARY KEY,
    team_id BIGINT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    demo_id BIGINT NOT NULL REFERENCES demos(id) ON DELETE CASCADE,
    round INTEGER NOT NULL,
    seconds DOUBLE PRECISION NOT NULL,
    -- NULL for an administrator, who has no Steam account.
    author_steamid BIGINT,
    -- NULL when the note is for the whole team.
    player_steamid BIGINT,
    text TEXT NOT NULL,
    shapes JSONB NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'to_review' CHECK (status IN ('to_review', 'seen', 'fixed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX review_notes_team_idx ON review_notes (team_id, created_at DESC);
CREATE INDEX review_notes_demo_idx ON review_notes (demo_id);
