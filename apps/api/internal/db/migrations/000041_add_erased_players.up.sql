-- People who erased their data. Their SteamID is not kept: only a digest that
-- tells them apart in the demos sent later, and the number that replaces them.
CREATE TABLE erasure_key (
    only_one BOOLEAN PRIMARY KEY DEFAULT true CHECK (only_one),
    secret BYTEA NOT NULL
);
INSERT INTO erasure_key (secret) VALUES (uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));

-- Far below any SteamID, so that the two cannot be confused.
CREATE SEQUENCE erased_player_alias START 1000001;
CREATE TABLE erased_players (
    digest BYTEA PRIMARY KEY,
    alias BIGINT NOT NULL UNIQUE DEFAULT nextval('erased_player_alias')
);

CREATE FUNCTION player_digest(player BIGINT) RETURNS BYTEA LANGUAGE sql STABLE AS $$
    SELECT sha256(secret || int8send(player)) FROM erasure_key
$$;

-- Puts a number in place of a player in a demo. Every figure stays.
CREATE FUNCTION replace_player(demo BIGINT, player BIGINT, alias BIGINT) RETURNS VOID LANGUAGE sql AS $$
    UPDATE demos SET
        players = (
            SELECT coalesce(jsonb_agg(
                CASE WHEN (p ->> 'steamid')::bigint = player THEN p || jsonb_build_object('steamid', alias, 'name', 'Erased player') ELSE p END
                ORDER BY place), '[]')
            FROM jsonb_array_elements(players) WITH ORDINALITY AS all_players (p, place)
        ),
        kills = (
            SELECT coalesce(jsonb_agg(
                k
                || CASE WHEN (k ->> 'attacker_steamid')::bigint = player THEN jsonb_build_object('attacker_steamid', alias, 'attacker_name', 'Erased player') ELSE '{}' END
                || CASE WHEN (k ->> 'victim_steamid')::bigint = player THEN jsonb_build_object('victim_steamid', alias, 'victim_name', 'Erased player') ELSE '{}' END
                ORDER BY place), '[]')
            FROM jsonb_array_elements(kills) WITH ORDINALITY AS all_kills (k, place)
        )
    WHERE id = demo;
    UPDATE player_stats SET steamid = alias WHERE demo_id = demo AND steamid = player;
    UPDATE player_positions SET steamid = alias WHERE demo_id = demo AND steamid = player;
    UPDATE demo_player_rounds SET steamid = alias WHERE demo_id = demo AND steamid = player;
    UPDATE demo_grenades SET steamid = alias WHERE demo_id = demo AND steamid = player;
    UPDATE demo_grenade_blinds SET steamid = alias WHERE demo_id = demo AND steamid = player;
    UPDATE demo_kills SET attacker_steamid = alias WHERE demo_id = demo AND attacker_steamid = player;
    UPDATE demo_kills SET victim_steamid = alias WHERE demo_id = demo AND victim_steamid = player;
    UPDATE demo_kills SET assister_steamid = alias WHERE demo_id = demo AND assister_steamid = player;
$$;

-- Called by the worker once a demo is stored.
CREATE FUNCTION apply_erasures(demo BIGINT) RETURNS VOID LANGUAGE sql AS $$
    SELECT replace_player(demo, found.player, e.alias)
    FROM (SELECT DISTINCT (p ->> 'steamid')::bigint AS player FROM demos, jsonb_array_elements(players) p WHERE id = demo) found
    JOIN erased_players e ON e.digest = player_digest(found.player)
$$;
