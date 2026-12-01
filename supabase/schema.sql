-- ============================================================================
-- Private Multiplayer Ludo — Supabase PostgreSQL Schema, RLS & Authoritative RPCs
-- ============================================================================
-- Run this entire script once in your Supabase SQL Editor.
-- It creates:
--   1. Strict 4-account allowlist (`authorized_players`)
--   2. Game rooms, seated players, and event audit log
--   3. Row Level Security (RLS) policies locking access to authorized players
--   4. Authoritative PL/pgSQL RPCs (server-side dice rolls, move validation,
--      captures, safe squares, turn rotation, win detection, reconnection,
--      duplicate-session protection, and row-level concurrency locking)
--   5. Supabase Realtime publication for live multiplayer synchronization
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. TABLES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.authorized_players (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 32),
  slot_number smallint NOT NULL UNIQUE CHECK (slot_number BETWEEN 1 AND 4),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.game_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code text NOT NULL UNIQUE CHECK (room_code ~ '^[A-Z0-9]{6}$'),
  mode text NOT NULL CHECK (mode IN ('2p', '4p')),
  max_players smallint NOT NULL CHECK (max_players IN (2, 4)),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished', 'abandoned')),
  host_user_id uuid NOT NULL REFERENCES public.authorized_players(user_id),
  current_turn_seat smallint CHECK (current_turn_seat BETWEEN 0 AND 3),
  turn_phase text NOT NULL DEFAULT 'awaiting_roll' CHECK (turn_phase IN ('awaiting_roll', 'awaiting_move', 'finished')),
  last_dice_value smallint CHECK (last_dice_value BETWEEN 1 AND 6),
  consecutive_sixes smallint NOT NULL DEFAULT 0 CHECK (consecutive_sixes BETWEEN 0 AND 3),
  winner_user_id uuid REFERENCES public.authorized_players(user_id),
  winner_color text CHECK (winner_color IN ('red', 'green', 'yellow', 'blue')),
  turn_version integer NOT NULL DEFAULT 0,
  last_action_summary text NOT NULL DEFAULT 'Room created',
  last_action_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT mode_matches_max_players CHECK (
    (mode = '2p' AND max_players = 2) OR (mode = '4p' AND max_players = 4)
  )
);

CREATE TABLE IF NOT EXISTS public.room_players (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.authorized_players(user_id),
  seat_index smallint NOT NULL CHECK (seat_index BETWEEN 0 AND 3),
  color text NOT NULL CHECK (color IN ('red', 'green', 'yellow', 'blue')),
  is_ready boolean NOT NULL DEFAULT false,
  is_connected boolean NOT NULL DEFAULT true,
  active_session_id text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  tokens jsonb NOT NULL DEFAULT '[-1, -1, -1, -1]'::jsonb,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, user_id),
  UNIQUE (room_id, seat_index),
  UNIQUE (room_id, color),
  CONSTRAINT seat_matches_color CHECK (
    (seat_index = 0 AND color = 'red') OR
    (seat_index = 1 AND color = 'green') OR
    (seat_index = 2 AND color = 'yellow') OR
    (seat_index = 3 AND color = 'blue')
  )
);

CREATE TABLE IF NOT EXISTS public.game_events (
  id bigserial PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES public.game_rooms(id) ON DELETE CASCADE,
  actor_user_id uuid REFERENCES public.authorized_players(user_id),
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_game_rooms_status ON public.game_rooms(status);
CREATE INDEX IF NOT EXISTS idx_game_rooms_code ON public.game_rooms(room_code);
CREATE INDEX IF NOT EXISTS idx_room_players_room ON public.room_players(room_id);
CREATE INDEX IF NOT EXISTS idx_room_players_user ON public.room_players(user_id);
CREATE INDEX IF NOT EXISTS idx_game_events_room ON public.game_events(room_id, id DESC);

-- ----------------------------------------------------------------------------
-- 2. HELPER FUNCTIONS
-- ----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_authorized_player(p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.authorized_players
    WHERE user_id = p_uid AND is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_room_member(p_room_id uuid, p_uid uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.room_players
    WHERE room_id = p_room_id AND user_id = p_uid
  );
$$;

CREATE OR REPLACE FUNCTION public.generate_room_code()
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
  v_bytes bytea;
  v_i int;
BEGIN
  LOOP
    v_bytes := gen_random_bytes(6);
    v_code := '';
    FOR v_i IN 0..5 LOOP
      v_code := v_code || substr(v_chars, (get_byte(v_bytes, v_i) % length(v_chars)) + 1, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.game_rooms WHERE room_code = v_code);
  END LOOP;
  RETURN v_code;
END;
$$;

-- Unbiased cryptographic d6 roll (rejection sampling on 0..251 so 252 % 6 = 0)
CREATE OR REPLACE FUNCTION public.roll_fair_d6()
RETURNS smallint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_byte int;
BEGIN
  LOOP
    v_byte := get_byte(gen_random_bytes(1), 0);
    IF v_byte < 252 THEN
      RETURN ((v_byte % 6) + 1)::smallint;
    END IF;
  END LOOP;
END;
$$;

-- Global track index (0..51) for a token progress value (0..50)
CREATE OR REPLACE FUNCTION public.ludo_global_track_index(p_seat smallint, p_progress int)
RETURNS int
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_progress < 0 OR p_progress > 50 THEN NULL
    ELSE ((p_seat * 13) + p_progress) % 52
  END;
$$;

-- Safe squares on the 52-square main track (4 starts + 4 star squares)
CREATE OR REPLACE FUNCTION public.ludo_is_safe_square(p_global_idx int)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT p_global_idx IN (0, 8, 13, 21, 26, 34, 39, 47);
$$;

-- Can a token at progress `p_progress` legally move by `p_dice`?
CREATE OR REPLACE FUNCTION public.ludo_can_move_token(p_progress int, p_dice smallint)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_progress = -1 THEN p_dice = 6
    WHEN p_progress >= 0 AND p_progress < 56 THEN (p_progress + p_dice) <= 56
    ELSE false
  END;
$$;

-- Next occupied seat clockwise in the room
CREATE OR REPLACE FUNCTION public.ludo_next_seat(p_room_id uuid, p_current_seat smallint)
RETURNS smallint
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seats smallint[];
  v_idx int;
BEGIN
  SELECT array_agg(seat_index ORDER BY seat_index)
  INTO v_seats
  FROM public.room_players
  WHERE room_id = p_room_id;

  IF v_seats IS NULL OR array_length(v_seats, 1) IS NULL THEN
    RETURN p_current_seat;
  END IF;

  v_idx := array_position(v_seats, p_current_seat);
  IF v_idx IS NULL OR v_idx >= array_length(v_seats, 1) THEN
    RETURN v_seats[1];
  ELSE
    RETURN v_seats[v_idx + 1];
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------

ALTER TABLE public.authorized_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_events ENABLE ROW LEVEL SECURITY;

-- Drop existing policies cleanly if re-running
DROP POLICY IF EXISTS "Authorized players can view allowlist" ON public.authorized_players;
DROP POLICY IF EXISTS "Authorized players can view rooms" ON public.game_rooms;
DROP POLICY IF EXISTS "Authorized players can view room_players" ON public.room_players;
DROP POLICY IF EXISTS "Room members can view game_events" ON public.game_events;

-- Authorized players can read the 4-player roster (names/usernames only)
CREATE POLICY "Authorized players can view allowlist"
  ON public.authorized_players
  FOR SELECT
  TO authenticated
  USING (public.is_authorized_player(auth.uid()));

-- Authorized players can view waiting rooms or rooms they belong to
CREATE POLICY "Authorized players can view rooms"
  ON public.game_rooms
  FOR SELECT
  TO authenticated
  USING (
    public.is_authorized_player(auth.uid())
    AND (status = 'waiting' OR public.is_room_member(id, auth.uid()))
  );

-- Authorized players can view seated players in waiting rooms or their own rooms
CREATE POLICY "Authorized players can view room_players"
  ON public.room_players
  FOR SELECT
  TO authenticated
  USING (
    public.is_authorized_player(auth.uid())
    AND (
      public.is_room_member(room_id, auth.uid())
      OR EXISTS (
        SELECT 1 FROM public.game_rooms gr
        WHERE gr.id = room_id AND gr.status = 'waiting'
      )
    )
  );

-- Room members can read game event history for their rooms
CREATE POLICY "Room members can view game_events"
  ON public.game_events
  FOR SELECT
  TO authenticated
  USING (
    public.is_authorized_player(auth.uid())
    AND public.is_room_member(room_id, auth.uid())
  );

-- Note: No direct INSERT/UPDATE/DELETE policies are granted to `authenticated`.
-- ALL state mutations MUST go through the authoritative SECURITY DEFINER RPCs below.

-- ----------------------------------------------------------------------------
-- 4. AUTHORITATIVE RPC FUNCTIONS
-- ----------------------------------------------------------------------------

-- 4.1 Verify and fetch current player profile
CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS TABLE (
  user_id uuid,
  username text,
  display_name text,
  slot_number smallint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  RETURN QUERY
  SELECT ap.user_id, ap.username, ap.display_name, ap.slot_number
  FROM public.authorized_players ap
  WHERE ap.user_id = v_uid AND ap.is_active = true;
END;
$$;

-- 4.2 Create a new 2P or 4P game room
CREATE OR REPLACE FUNCTION public.create_game_room(
  p_mode text,
  p_session_id text
)
RETURNS public.game_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_display_name text;
  v_max_players smallint;
  v_room public.game_rooms;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  IF p_mode NOT IN ('2p', '4p') THEN
    RAISE EXCEPTION 'INVALID_GAME_MODE';
  END IF;

  IF p_session_id IS NULL OR char_length(trim(p_session_id)) < 8 THEN
    RAISE EXCEPTION 'INVALID_SESSION_ID';
  END IF;

  v_max_players := CASE WHEN p_mode = '2p' THEN 2 ELSE 4 END;

  SELECT display_name INTO v_display_name
  FROM public.authorized_players
  WHERE user_id = v_uid;

  INSERT INTO public.game_rooms (
    room_code,
    mode,
    max_players,
    status,
    host_user_id,
    last_action_summary
  )
  VALUES (
    public.generate_room_code(),
    p_mode,
    v_max_players,
    'waiting',
    v_uid,
    v_display_name || ' created a ' || upper(p_mode) || ' room'
  )
  RETURNING * INTO v_room;

  INSERT INTO public.room_players (
    room_id,
    user_id,
    seat_index,
    color,
    is_ready,
    is_connected,
    active_session_id
  )
  VALUES (
    v_room.id,
    v_uid,
    0,
    'red',
    true,
    true,
    p_session_id
  );

  INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
  VALUES (
    v_room.id,
    v_uid,
    'room_created',
    jsonb_build_object('mode', p_mode, 'room_code', v_room.room_code)
  );

  RETURN v_room;
END;
$$;

-- 4.3 Join an existing room by room_code (or reconnect if already seated)
CREATE OR REPLACE FUNCTION public.join_game_room(
  p_room_code text,
  p_session_id text
)
RETURNS public.game_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_display_name text;
  v_code text := upper(trim(coalesce(p_room_code, '')));
  v_room public.game_rooms;
  v_existing public.room_players;
  v_player_count int;
  v_candidate_seats smallint[];
  v_seat smallint;
  v_assigned_seat smallint := NULL;
  v_color text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  IF p_session_id IS NULL OR char_length(trim(p_session_id)) < 8 THEN
    RAISE EXCEPTION 'INVALID_SESSION_ID';
  END IF;

  SELECT * INTO v_room
  FROM public.game_rooms
  WHERE room_code = v_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND';
  END IF;

  SELECT display_name INTO v_display_name
  FROM public.authorized_players
  WHERE user_id = v_uid;

  -- Check if user is already seated (reconnection path)
  SELECT * INTO v_existing
  FROM public.room_players
  WHERE room_id = v_room.id AND user_id = v_uid;

  IF FOUND THEN
    IF v_room.status = 'abandoned' THEN
      RAISE EXCEPTION 'ROOM_ABANDONED';
    END IF;

    UPDATE public.room_players
    SET is_connected = true,
        active_session_id = p_session_id,
        last_seen_at = now()
    WHERE id = v_existing.id;

    INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
    VALUES (
      v_room.id,
      v_uid,
      'player_reconnected',
      jsonb_build_object('display_name', v_display_name, 'color', v_existing.color)
    );

    RETURN v_room;
  END IF;

  -- New joiner checks
  IF v_room.status <> 'waiting' THEN
    RAISE EXCEPTION 'ROOM_ALREADY_STARTED';
  END IF;

  SELECT count(*) INTO v_player_count
  FROM public.room_players
  WHERE room_id = v_room.id;

  IF v_player_count >= v_room.max_players THEN
    RAISE EXCEPTION 'ROOM_FULL';
  END IF;

  -- Classic seat allocation: opposite corners for 2P (0=red, 2=yellow), clockwise for 4P
  IF v_room.mode = '2p' THEN
    v_candidate_seats := ARRAY[0, 2]::smallint[];
  ELSE
    v_candidate_seats := ARRAY[0, 1, 2, 3]::smallint[];
  END IF;

  FOREACH v_seat IN ARRAY v_candidate_seats LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.room_players
      WHERE room_id = v_room.id AND seat_index = v_seat
    ) THEN
      v_assigned_seat := v_seat;
      EXIT;
    END IF;
  END LOOP;

  IF v_assigned_seat IS NULL THEN
    RAISE EXCEPTION 'ROOM_FULL';
  END IF;

  v_color := CASE v_assigned_seat
    WHEN 0 THEN 'red'
    WHEN 1 THEN 'green'
    WHEN 2 THEN 'yellow'
    WHEN 3 THEN 'blue'
  END;

  INSERT INTO public.room_players (
    room_id,
    user_id,
    seat_index,
    color,
    is_ready,
    is_connected,
    active_session_id
  )
  VALUES (
    v_room.id,
    v_uid,
    v_assigned_seat,
    v_color,
    true,
    true,
    p_session_id
  );

  UPDATE public.game_rooms
  SET last_action_summary = v_display_name || ' joined as ' || initcap(v_color),
      last_action_at = now(),
      updated_at = now()
  WHERE id = v_room.id
  RETURNING * INTO v_room;

  INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
  VALUES (
    v_room.id,
    v_uid,
    'player_joined',
    jsonb_build_object('display_name', v_display_name, 'color', v_color, 'seat_index', v_assigned_seat)
  );

  RETURN v_room;
END;
$$;

-- 4.4 Claim/take over active browser session for duplicate-tab protection & reconnection
CREATE OR REPLACE FUNCTION public.claim_room_session(
  p_room_id uuid,
  p_session_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  IF p_session_id IS NULL OR char_length(trim(p_session_id)) < 8 THEN
    RAISE EXCEPTION 'INVALID_SESSION_ID';
  END IF;

  UPDATE public.room_players
  SET active_session_id = p_session_id,
      is_connected = true,
      last_seen_at = now()
  WHERE room_id = p_room_id AND user_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_IN_ROOM';
  END IF;
END;
$$;

-- 4.5 Toggle ready status in lobby
CREATE OR REPLACE FUNCTION public.set_player_ready(
  p_room_id uuid,
  p_ready boolean,
  p_session_id text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
  v_player public.room_players;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  SELECT * INTO v_room FROM public.game_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND';
  END IF;

  IF v_room.status <> 'waiting' THEN
    RAISE EXCEPTION 'GAME_ALREADY_STARTED';
  END IF;

  SELECT * INTO v_player
  FROM public.room_players
  WHERE room_id = p_room_id AND user_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_IN_ROOM';
  END IF;

  IF v_player.active_session_id IS DISTINCT FROM p_session_id THEN
    RAISE EXCEPTION 'STALE_SESSION';
  END IF;

  UPDATE public.room_players
  SET is_ready = p_ready, last_seen_at = now()
  WHERE id = v_player.id;
END;
$$;

-- 4.6 Start the game (host only, requires exact max_players and all ready)
CREATE OR REPLACE FUNCTION public.start_game(
  p_room_id uuid,
  p_session_id text
)
RETURNS public.game_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
  v_player public.room_players;
  v_player_count int;
  v_unready_count int;
  v_first_seat smallint;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  SELECT * INTO v_room FROM public.game_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND';
  END IF;

  IF v_room.host_user_id <> v_uid THEN
    RAISE EXCEPTION 'ONLY_HOST_CAN_START';
  END IF;

  IF v_room.status <> 'waiting' THEN
    RAISE EXCEPTION 'GAME_ALREADY_STARTED';
  END IF;

  SELECT * INTO v_player
  FROM public.room_players
  WHERE room_id = p_room_id AND user_id = v_uid;

  IF v_player.active_session_id IS DISTINCT FROM p_session_id THEN
    RAISE EXCEPTION 'STALE_SESSION';
  END IF;

  SELECT count(*), count(*) FILTER (WHERE NOT is_ready)
  INTO v_player_count, v_unready_count
  FROM public.room_players
  WHERE room_id = p_room_id;

  IF v_player_count <> v_room.max_players THEN
    RAISE EXCEPTION 'WAITING_FOR_PLAYERS';
  END IF;

  IF v_unready_count > 0 THEN
    RAISE EXCEPTION 'PLAYERS_NOT_READY';
  END IF;

  SELECT min(seat_index) INTO v_first_seat
  FROM public.room_players
  WHERE room_id = p_room_id;

  UPDATE public.game_rooms
  SET status = 'playing',
      current_turn_seat = v_first_seat,
      turn_phase = 'awaiting_roll',
      last_dice_value = NULL,
      consecutive_sixes = 0,
      turn_version = turn_version + 1,
      last_action_summary = 'Match started! Red rolls first.',
      last_action_at = now(),
      updated_at = now()
  WHERE id = p_room_id
  RETURNING * INTO v_room;

  INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
  VALUES (
    p_room_id,
    v_uid,
    'game_started',
    jsonb_build_object('mode', v_room.mode, 'first_seat', v_first_seat)
  );

  RETURN v_room;
END;
$$;

-- 4.7 Authoritative server-side dice roll
CREATE OR REPLACE FUNCTION public.roll_dice(
  p_room_id uuid,
  p_expected_version integer,
  p_session_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
  v_player public.room_players;
  v_display_name text;
  v_dice smallint;
  v_new_sixes smallint;
  v_tokens jsonb;
  v_idx int;
  v_prog int;
  v_valid_tokens int[] := ARRAY[]::int[];
  v_next_seat smallint;
  v_next_color text;
  v_summary text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  SELECT * INTO v_room FROM public.game_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND';
  END IF;

  IF v_room.status <> 'playing' THEN
    RAISE EXCEPTION 'GAME_NOT_ACTIVE';
  END IF;

  IF v_room.turn_version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_TURN_VERSION';
  END IF;

  IF v_room.turn_phase <> 'awaiting_roll' THEN
    RAISE EXCEPTION 'NOT_AWAITING_ROLL';
  END IF;

  SELECT * INTO v_player
  FROM public.room_players
  WHERE room_id = p_room_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_IN_ROOM';
  END IF;

  IF v_player.active_session_id IS DISTINCT FROM p_session_id THEN
    RAISE EXCEPTION 'STALE_SESSION';
  END IF;

  IF v_player.seat_index <> v_room.current_turn_seat THEN
    RAISE EXCEPTION 'NOT_YOUR_TURN';
  END IF;

  SELECT display_name INTO v_display_name
  FROM public.authorized_players
  WHERE user_id = v_uid;

  -- Generate unbiased server-side dice value (1..6)
  v_dice := public.roll_fair_d6();
  v_new_sixes := CASE WHEN v_dice = 6 THEN v_room.consecutive_sixes + 1 ELSE 0 END;

  -- Classic triple-six forfeit rule: 3rd consecutive 6 forfeits turn
  IF v_new_sixes >= 3 THEN
    v_next_seat := public.ludo_next_seat(p_room_id, v_room.current_turn_seat);
    SELECT color INTO v_next_color FROM public.room_players WHERE room_id = p_room_id AND seat_index = v_next_seat;
    v_summary := v_display_name || ' rolled three 6s in a row — turn forfeited to ' || initcap(v_next_color) || '.';

    UPDATE public.game_rooms
    SET last_dice_value = v_dice,
        consecutive_sixes = 0,
        current_turn_seat = v_next_seat,
        turn_phase = 'awaiting_roll',
        turn_version = turn_version + 1,
        last_action_summary = v_summary,
        last_action_at = now(),
        updated_at = now()
    WHERE id = p_room_id;

    INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
    VALUES (
      p_room_id,
      v_uid,
      'triple_six_forfeit',
      jsonb_build_object('dice', v_dice, 'next_seat', v_next_seat)
    );

    RETURN jsonb_build_object(
      'dice', v_dice,
      'outcome', 'triple_six_forfeit',
      'valid_tokens', '[]'::jsonb,
      'next_seat', v_next_seat
    );
  END IF;

  -- Compute valid token indices (0..3)
  v_tokens := v_player.tokens;
  FOR v_idx IN 0..3 LOOP
    v_prog := (v_tokens ->> v_idx)::int;
    IF public.ludo_can_move_token(v_prog, v_dice) THEN
      v_valid_tokens := array_append(v_valid_tokens, v_idx);
    END IF;
  END LOOP;

  -- If no legal move exists, automatically pass turn
  IF coalesce(array_length(v_valid_tokens, 1), 0) = 0 THEN
    v_next_seat := public.ludo_next_seat(p_room_id, v_room.current_turn_seat);
    SELECT color INTO v_next_color FROM public.room_players WHERE room_id = p_room_id AND seat_index = v_next_seat;
    v_summary := v_display_name || ' rolled ' || v_dice || ' (no valid moves) — ' || initcap(v_next_color) || '''s turn.';

    UPDATE public.game_rooms
    SET last_dice_value = v_dice,
        consecutive_sixes = 0,
        current_turn_seat = v_next_seat,
        turn_phase = 'awaiting_roll',
        turn_version = turn_version + 1,
        last_action_summary = v_summary,
        last_action_at = now(),
        updated_at = now()
    WHERE id = p_room_id;

    INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
    VALUES (
      p_room_id,
      v_uid,
      'turn_skipped',
      jsonb_build_object('dice', v_dice, 'next_seat', v_next_seat)
    );

    RETURN jsonb_build_object(
      'dice', v_dice,
      'outcome', 'no_moves_skipped',
      'valid_tokens', '[]'::jsonb,
      'next_seat', v_next_seat
    );
  END IF;

  -- Wait for player to pick a valid token
  v_summary := v_display_name || ' rolled a ' || v_dice || ' — choose a token to move.';

  UPDATE public.game_rooms
  SET last_dice_value = v_dice,
      consecutive_sixes = v_new_sixes,
      turn_phase = 'awaiting_move',
      turn_version = turn_version + 1,
      last_action_summary = v_summary,
      last_action_at = now(),
      updated_at = now()
  WHERE id = p_room_id;

  INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
  VALUES (
    p_room_id,
    v_uid,
    'dice_rolled',
    jsonb_build_object('dice', v_dice, 'valid_tokens', to_jsonb(v_valid_tokens))
  );

  RETURN jsonb_build_object(
    'dice', v_dice,
    'outcome', 'awaiting_move',
    'valid_tokens', to_jsonb(v_valid_tokens),
    'next_seat', v_room.current_turn_seat
  );
END;
$$;

-- 4.8 Authoritative token movement, capture, bonus turn, and win detection
CREATE OR REPLACE FUNCTION public.move_token(
  p_room_id uuid,
  p_token_index smallint,
  p_expected_version integer,
  p_session_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
  v_player public.room_players;
  v_display_name text;
  v_dice smallint;
  v_old_prog int;
  v_new_prog int;
  v_new_tokens jsonb;
  v_global_idx int;
  v_opp record;
  v_opp_tokens jsonb;
  v_opp_idx int;
  v_opp_prog int;
  v_opp_changed boolean;
  v_captured_count int := 0;
  v_captured_colors text[] := ARRAY[]::text[];
  v_all_home boolean := true;
  v_bonus_turn boolean := false;
  v_next_seat smallint;
  v_next_color text;
  v_summary text;
  v_i int;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  IF p_token_index < 0 OR p_token_index > 3 THEN
    RAISE EXCEPTION 'INVALID_TOKEN_INDEX';
  END IF;

  SELECT * INTO v_room FROM public.game_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND';
  END IF;

  IF v_room.status <> 'playing' THEN
    RAISE EXCEPTION 'GAME_NOT_ACTIVE';
  END IF;

  IF v_room.turn_version <> p_expected_version THEN
    RAISE EXCEPTION 'STALE_TURN_VERSION';
  END IF;

  IF v_room.turn_phase <> 'awaiting_move' OR v_room.last_dice_value IS NULL THEN
    RAISE EXCEPTION 'NOT_AWAITING_MOVE';
  END IF;

  SELECT * INTO v_player
  FROM public.room_players
  WHERE room_id = p_room_id AND user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'NOT_IN_ROOM';
  END IF;

  IF v_player.active_session_id IS DISTINCT FROM p_session_id THEN
    RAISE EXCEPTION 'STALE_SESSION';
  END IF;

  IF v_player.seat_index <> v_room.current_turn_seat THEN
    RAISE EXCEPTION 'NOT_YOUR_TURN';
  END IF;

  v_dice := v_room.last_dice_value;
  v_old_prog := (v_player.tokens ->> p_token_index)::int;

  IF NOT public.ludo_can_move_token(v_old_prog, v_dice) THEN
    RAISE EXCEPTION 'INVALID_MOVE';
  END IF;

  v_new_prog := CASE
    WHEN v_old_prog = -1 THEN 0
    ELSE v_old_prog + v_dice
  END;

  v_new_tokens := jsonb_set(
    v_player.tokens,
    ARRAY[p_token_index::text],
    to_jsonb(v_new_prog)
  );

  UPDATE public.room_players
  SET tokens = v_new_tokens,
      last_seen_at = now()
  WHERE id = v_player.id;

  SELECT display_name INTO v_display_name
  FROM public.authorized_players
  WHERE user_id = v_uid;

  -- Check captures on unprotected outer-track squares (0..50, not safe)
  v_global_idx := public.ludo_global_track_index(v_player.seat_index, v_new_prog);

  IF v_global_idx IS NOT NULL AND NOT public.ludo_is_safe_square(v_global_idx) THEN
    FOR v_opp IN
      SELECT * FROM public.room_players
      WHERE room_id = p_room_id AND user_id <> v_uid
      FOR UPDATE
    LOOP
      v_opp_tokens := v_opp.tokens;
      v_opp_changed := false;

      FOR v_opp_idx IN 0..3 LOOP
        v_opp_prog := (v_opp_tokens ->> v_opp_idx)::int;
        IF public.ludo_global_track_index(v_opp.seat_index, v_opp_prog) = v_global_idx THEN
          v_opp_tokens := jsonb_set(v_opp_tokens, ARRAY[v_opp_idx::text], to_jsonb(-1));
          v_opp_changed := true;
          v_captured_count := v_captured_count + 1;
          v_captured_colors := array_append(v_captured_colors, v_opp.color);
        END IF;
      END LOOP;

      IF v_opp_changed THEN
        UPDATE public.room_players
        SET tokens = v_opp_tokens
        WHERE id = v_opp.id;
      END IF;
    END LOOP;
  END IF;

  -- Check win condition (all 4 tokens at progress 56)
  FOR v_i IN 0..3 LOOP
    IF (v_new_tokens ->> v_i)::int <> 56 THEN
      v_all_home := false;
      EXIT;
    END IF;
  END LOOP;

  IF v_all_home THEN
    v_summary := v_display_name || ' (' || initcap(v_player.color) || ') won the match!';

    UPDATE public.game_rooms
    SET status = 'finished',
        turn_phase = 'finished',
        winner_user_id = v_uid,
        winner_color = v_player.color,
        turn_version = turn_version + 1,
        last_action_summary = v_summary,
        last_action_at = now(),
        updated_at = now()
    WHERE id = p_room_id;

    INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
    VALUES (
      p_room_id,
      v_uid,
      'game_won',
      jsonb_build_object(
        'winner_color', v_player.color,
        'token_index', p_token_index,
        'from', v_old_prog,
        'to', v_new_prog
      )
    );

    RETURN jsonb_build_object(
      'moved', true,
      'from', v_old_prog,
      'to', v_new_prog,
      'captured_count', v_captured_count,
      'winner', true
    );
  END IF;

  -- Bonus turn on rolling 6, capturing an opponent, or reaching home (56)
  v_bonus_turn := (v_dice = 6) OR (v_captured_count > 0) OR (v_new_prog = 56);

  IF v_bonus_turn THEN
    v_next_seat := v_room.current_turn_seat;
    IF v_captured_count > 0 THEN
      v_summary := v_display_name || ' captured a token and earned a bonus roll!';
    ELSIF v_new_prog = 56 THEN
      v_summary := v_display_name || ' brought a token home and earned a bonus roll!';
    ELSE
      v_summary := v_display_name || ' moved on a 6 — roll again!';
    END IF;
  ELSE
    v_next_seat := public.ludo_next_seat(p_room_id, v_room.current_turn_seat);
    SELECT color INTO v_next_color FROM public.room_players WHERE room_id = p_room_id AND seat_index = v_next_seat;
    v_summary := v_display_name || ' moved — ' || initcap(v_next_color) || '''s turn.';
  END IF;

  UPDATE public.game_rooms
  SET current_turn_seat = v_next_seat,
      turn_phase = 'awaiting_roll',
      consecutive_sixes = CASE WHEN v_dice = 6 THEN consecutive_sixes ELSE 0 END,
      turn_version = turn_version + 1,
      last_action_summary = v_summary,
      last_action_at = now(),
      updated_at = now()
  WHERE id = p_room_id;

  INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
  VALUES (
    p_room_id,
    v_uid,
    CASE WHEN v_captured_count > 0 THEN 'token_captured' ELSE 'token_moved' END,
    jsonb_build_object(
      'token_index', p_token_index,
      'from', v_old_prog,
      'to', v_new_prog,
      'dice', v_dice,
      'captured_count', v_captured_count,
      'captured_colors', to_jsonb(v_captured_colors),
      'bonus_turn', v_bonus_turn,
      'next_seat', v_next_seat
    )
  );

  RETURN jsonb_build_object(
    'moved', true,
    'from', v_old_prog,
    'to', v_new_prog,
    'captured_count', v_captured_count,
    'bonus_turn', v_bonus_turn,
    'next_seat', v_next_seat,
    'winner', false
  );
END;
$$;

-- 4.9 Leave a room cleanly
CREATE OR REPLACE FUNCTION public.leave_game_room(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
  v_display_name text;
  v_remaining_host uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  SELECT * INTO v_room FROM public.game_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT display_name INTO v_display_name
  FROM public.authorized_players
  WHERE user_id = v_uid;

  IF v_room.status = 'waiting' THEN
    DELETE FROM public.room_players
    WHERE room_id = p_room_id AND user_id = v_uid;

    SELECT user_id INTO v_remaining_host
    FROM public.room_players
    WHERE room_id = p_room_id
    ORDER BY seat_index
    LIMIT 1;

    IF v_remaining_host IS NULL THEN
      DELETE FROM public.game_rooms WHERE id = p_room_id;
    ELSE
      UPDATE public.game_rooms
      SET host_user_id = v_remaining_host,
          last_action_summary = v_display_name || ' left the lobby',
          last_action_at = now(),
          updated_at = now()
      WHERE id = p_room_id;
    END IF;
  ELSIF v_room.status = 'playing' THEN
    -- Keep seat intact for reconnection, mark disconnected and log event
    UPDATE public.room_players
    SET is_connected = false,
        last_seen_at = now()
    WHERE room_id = p_room_id AND user_id = v_uid;

    INSERT INTO public.game_events (room_id, actor_user_id, event_type, payload)
    VALUES (
      p_room_id,
      v_uid,
      'player_left',
      jsonb_build_object('display_name', v_display_name)
    );
  END IF;
END;
$$;

-- 4.10 End / abandon an active match (host only, in case a player cannot return)
CREATE OR REPLACE FUNCTION public.abandon_game_room(p_room_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_room public.game_rooms;
  v_display_name text;
BEGIN
  IF v_uid IS NULL OR NOT public.is_authorized_player(v_uid) THEN
    RAISE EXCEPTION 'UNAUTHORIZED_ACCOUNT';
  END IF;

  SELECT * INTO v_room FROM public.game_rooms WHERE id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ROOM_NOT_FOUND';
  END IF;

  IF v_room.host_user_id <> v_uid THEN
    RAISE EXCEPTION 'ONLY_HOST_CAN_END';
  END IF;

  SELECT display_name INTO v_display_name
  FROM public.authorized_players
  WHERE user_id = v_uid;

  UPDATE public.game_rooms
  SET status = 'abandoned',
      turn_phase = 'finished',
      last_action_summary = v_display_name || ' ended the match',
      last_action_at = now(),
      updated_at = now()
  WHERE id = p_room_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. SUPABASE REALTIME PUBLICATION
-- ----------------------------------------------------------------------------

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'game_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.game_rooms;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'room_players'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.room_players;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'game_events'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.game_events;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. EXPLICIT GRANTS FOR AUTHENTICATED ROLE (Required alongside RLS)
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON public.authorized_players, public.game_rooms, public.room_players, public.game_events TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
