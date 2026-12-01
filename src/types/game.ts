export type PlayerColor = 'red' | 'green' | 'yellow' | 'blue';
export type GameMode = '2p' | '4p';
export type RoomStatus = 'waiting' | 'playing' | 'finished' | 'abandoned';
export type TurnPhase = 'awaiting_roll' | 'awaiting_move' | 'finished';

export interface AuthorizedProfile {
  user_id: string;
  username: string;
  display_name: string;
  slot_number: number;
}

export interface GameRoom {
  id: string;
  room_code: string;
  mode: GameMode;
  max_players: number;
  status: RoomStatus;
  host_user_id: string;
  current_turn_seat: number | null;
  turn_phase: TurnPhase;
  last_dice_value: number | null;
  consecutive_sixes: number;
  winner_user_id: string | null;
  winner_color: PlayerColor | null;
  turn_version: number;
  last_action_summary: string;
  last_action_at: string;
  created_at: string;
  updated_at: string;
}

export interface RoomPlayer {
  id: string;
  room_id: string;
  user_id: string;
  seat_index: number;
  color: PlayerColor;
  is_ready: boolean;
  is_connected: boolean;
  active_session_id: string | null;
  last_seen_at: string;
  tokens: [number, number, number, number];
  joined_at: string;
  display_name?: string;
  username?: string;
}

export interface GameEvent {
  id: number;
  room_id: string;
  actor_user_id: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface RollDiceResult {
  dice: number;
  outcome: 'awaiting_move' | 'no_moves_skipped' | 'triple_six_forfeit';
  valid_tokens: number[];
  next_seat: number;
}

export interface MoveTokenResult {
  moved: boolean;
  from: number;
  to: number;
  captured_count: number;
  bonus_turn?: boolean;
  next_seat?: number;
  winner: boolean;
}
