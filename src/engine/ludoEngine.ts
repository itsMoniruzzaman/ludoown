import type { GameMode, PlayerColor } from '../types/game';

/**
 * Classic 15x15 Ludo Board Engine
 *
 * Rules mirrored 1-for-1 with `supabase/schema.sql`:
 * - 4 tokens per player, progress values:
 *     -1     : In starting yard (requires a 6 to exit to progress 0)
 *     0..50  : 52-square shared clockwise outer track (global = (seat * 13 + progress) % 52)
 *     51..55 : 5 private colored home-stretch squares
 *     56     : Finished in center home triangle (requires exact roll)
 * - 8 safe squares on outer track: 0, 8, 13, 21, 26, 34, 39, 47
 * - Landing on opponent token(s) on any non-safe outer square captures them back to -1
 * - Bonus turn on rolling a 6, capturing an opponent, or reaching home (56)
 * - Three consecutive 6s forfeit the 3rd roll and pass the turn
 * - First player to get all 4 tokens to 56 wins immediately
 */

export interface GridCoord {
  row: number;
  col: number;
}

export const SEAT_COLORS: Record<number, PlayerColor> = {
  0: 'red',
  1: 'green',
  2: 'yellow',
  3: 'blue',
};

export const COLOR_TO_SEAT: Record<PlayerColor, number> = {
  red: 0,
  green: 1,
  yellow: 2,
  blue: 3,
};

export const SAFE_TRACK_INDICES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);
export const STAR_TRACK_INDICES = new Set<number>([8, 21, 34, 47]);
export const START_TRACK_INDICES: Record<PlayerColor, number> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

export const HOME_PROGRESS = 56;

/**
 * Exact 52-square clockwise outer track coordinates on a 15x15 grid (0-indexed row, col).
 * Index 0 is Red's start (6,1); 13 is Green's start (1,8);
 * 26 is Yellow's start (8,13); 39 is Blue's start (13,6).
 */
export const MAIN_TRACK_COORDS: readonly GridCoord[] = [
  // 0..4: Red arm right
  { row: 6, col: 1 },
  { row: 6, col: 2 },
  { row: 6, col: 3 },
  { row: 6, col: 4 },
  { row: 6, col: 5 },
  // 5..10: Top arm up
  { row: 5, col: 6 },
  { row: 4, col: 6 },
  { row: 3, col: 6 },
  { row: 2, col: 6 }, // 8: Star safe square
  { row: 1, col: 6 },
  { row: 0, col: 6 },
  // 11..12: Top turn
  { row: 0, col: 7 },
  { row: 0, col: 8 },
  // 13..17: Green arm down
  { row: 1, col: 8 }, // 13: Green start
  { row: 2, col: 8 },
  { row: 3, col: 8 },
  { row: 4, col: 8 },
  { row: 5, col: 8 },
  // 18..23: Right arm right
  { row: 6, col: 9 },
  { row: 6, col: 10 },
  { row: 6, col: 11 },
  { row: 6, col: 12 }, // 21: Star safe square
  { row: 6, col: 13 },
  { row: 6, col: 14 },
  // 24..25: Right turn
  { row: 7, col: 14 },
  { row: 8, col: 14 },
  // 26..30: Yellow arm left
  { row: 8, col: 13 }, // 26: Yellow start
  { row: 8, col: 12 },
  { row: 8, col: 11 },
  { row: 8, col: 10 },
  { row: 8, col: 9 },
  // 31..36: Bottom arm down
  { row: 9, col: 8 },
  { row: 10, col: 8 },
  { row: 11, col: 8 },
  { row: 12, col: 8 }, // 34: Star safe square
  { row: 13, col: 8 },
  { row: 14, col: 8 },
  // 37..38: Bottom turn
  { row: 14, col: 7 },
  { row: 14, col: 6 },
  // 39..43: Blue arm up
  { row: 13, col: 6 }, // 39: Blue start
  { row: 12, col: 6 },
  { row: 11, col: 6 },
  { row: 10, col: 6 },
  { row: 9, col: 6 },
  // 44..49: Left arm left
  { row: 8, col: 5 },
  { row: 8, col: 4 },
  { row: 8, col: 3 },
  { row: 8, col: 2 }, // 47: Star safe square
  { row: 8, col: 1 },
  { row: 8, col: 0 },
  // 50..51: Left turn
  { row: 7, col: 0 },
  { row: 6, col: 0 },
];

/** Private 5-square home stretch coordinates for progress 51..55 */
export const HOME_STRETCH_COORDS: Record<PlayerColor, readonly GridCoord[]> = {
  red: [
    { row: 7, col: 1 },
    { row: 7, col: 2 },
    { row: 7, col: 3 },
    { row: 7, col: 4 },
    { row: 7, col: 5 },
  ],
  green: [
    { row: 1, col: 7 },
    { row: 2, col: 7 },
    { row: 3, col: 7 },
    { row: 4, col: 7 },
    { row: 5, col: 7 },
  ],
  yellow: [
    { row: 7, col: 13 },
    { row: 7, col: 12 },
    { row: 7, col: 11 },
    { row: 7, col: 10 },
    { row: 7, col: 9 },
  ],
  blue: [
    { row: 13, col: 7 },
    { row: 12, col: 7 },
    { row: 11, col: 7 },
    { row: 10, col: 7 },
    { row: 9, col: 7 },
  ],
};

/** 4 yard resting positions per color (in continuous 15x15 SVG grid units) */
export const YARD_SLOT_COORDS: Record<PlayerColor, readonly GridCoord[]> = {
  red: [
    { row: 1.85, col: 1.85 },
    { row: 1.85, col: 3.15 },
    { row: 3.15, col: 1.85 },
    { row: 3.15, col: 3.15 },
  ],
  green: [
    { row: 1.85, col: 10.85 },
    { row: 1.85, col: 12.15 },
    { row: 3.15, col: 10.85 },
    { row: 3.15, col: 12.15 },
  ],
  yellow: [
    { row: 10.85, col: 10.85 },
    { row: 10.85, col: 12.15 },
    { row: 12.15, col: 10.85 },
    { row: 12.15, col: 12.15 },
  ],
  blue: [
    { row: 10.85, col: 1.85 },
    { row: 10.85, col: 3.15 },
    { row: 12.15, col: 1.85 },
    { row: 12.15, col: 3.15 },
  ],
};

/** Finished token resting position inside each player's home triangle */
export const HOME_FINISH_COORDS: Record<PlayerColor, GridCoord> = {
  red: { row: 7, col: 6.18 },
  green: { row: 6.18, col: 7 },
  yellow: { row: 7, col: 7.82 },
  blue: { row: 7.82, col: 7 },
};

export function getGlobalTrackIndex(seatIndex: number, progress: number): number | null {
  if (progress < 0 || progress > 50) return null;
  return (seatIndex * 13 + progress) % 52;
}

export function isSafeSquare(globalIndex: number | null): boolean {
  return globalIndex !== null && SAFE_TRACK_INDICES.has(globalIndex);
}

export function canMoveToken(progress: number, diceValue: number): boolean {
  if (!Number.isInteger(diceValue) || diceValue < 1 || diceValue > 6) {
    return false;
  }
  if (progress === -1) {
    return diceValue === 6;
  }
  if (progress >= 0 && progress < HOME_PROGRESS) {
    return progress + diceValue <= HOME_PROGRESS;
  }
  return false;
}

export function getValidTokenIndices(tokens: readonly number[], diceValue: number): number[] {
  const valid: number[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (canMoveToken(tokens[i], diceValue)) {
      valid.push(i);
    }
  }
  return valid;
}

export function getTokenBoardCoord(
  color: PlayerColor,
  tokenIndex: number,
  progress: number
): GridCoord {
  if (progress === -1) {
    return YARD_SLOT_COORDS[color][tokenIndex] ?? YARD_SLOT_COORDS[color][0];
  }
  if (progress >= 0 && progress <= 50) {
    const seat = COLOR_TO_SEAT[color];
    const globalIdx = (seat * 13 + progress) % 52;
    return MAIN_TRACK_COORDS[globalIdx];
  }
  if (progress >= 51 && progress <= 55) {
    return HOME_STRETCH_COORDS[color][progress - 51];
  }
  return HOME_FINISH_COORDS[color];
}

export function getSeatsForMode(mode: GameMode): number[] {
  return mode === '2p' ? [0, 2] : [0, 1, 2, 3];
}

export function getNextSeat(occupiedSeats: readonly number[], currentSeat: number): number {
  const sorted = [...occupiedSeats].sort((a, b) => a - b);
  if (sorted.length === 0) return currentSeat;
  const idx = sorted.indexOf(currentSeat);
  if (idx === -1 || idx === sorted.length - 1) return sorted[0];
  return sorted[idx + 1];
}

export interface DeterministicPlayerState {
  seatIndex: number;
  color: PlayerColor;
  tokens: [number, number, number, number];
}

export interface DeterministicGameState {
  mode: GameMode;
  status: 'playing' | 'finished';
  currentTurnSeat: number;
  turnPhase: 'awaiting_roll' | 'awaiting_move' | 'finished';
  lastDiceValue: number | null;
  consecutiveSixes: number;
  winnerSeat: number | null;
  players: DeterministicPlayerState[];
}

export function createInitialGameState(mode: GameMode): DeterministicGameState {
  const seats = getSeatsForMode(mode);
  return {
    mode,
    status: 'playing',
    currentTurnSeat: seats[0],
    turnPhase: 'awaiting_roll',
    lastDiceValue: null,
    consecutiveSixes: 0,
    winnerSeat: null,
    players: seats.map((seatIndex) => ({
      seatIndex,
      color: SEAT_COLORS[seatIndex],
      tokens: [-1, -1, -1, -1],
    })),
  };
}

/**
 * Pure deterministic reducer mirroring `public.roll_dice` in PostgreSQL.
 * Used for automated unit testing and client-side rule consistency checks.
 */
export function applyDiceRoll(
  state: DeterministicGameState,
  actorSeat: number,
  diceValue: number
): { state: DeterministicGameState; validTokens: number[]; outcome: string } {
  if (state.status !== 'playing') throw new Error('GAME_NOT_ACTIVE');
  if (state.turnPhase !== 'awaiting_roll') throw new Error('NOT_AWAITING_ROLL');
  if (state.currentTurnSeat !== actorSeat) throw new Error('NOT_YOUR_TURN');
  if (!Number.isInteger(diceValue) || diceValue < 1 || diceValue > 6) {
    throw new Error('INVALID_DICE_VALUE');
  }

  const player = state.players.find((p) => p.seatIndex === actorSeat);
  if (!player) throw new Error('PLAYER_NOT_FOUND');

  const occupiedSeats = state.players.map((p) => p.seatIndex);
  const newSixes = diceValue === 6 ? state.consecutiveSixes + 1 : 0;

  if (newSixes >= 3) {
    const nextSeat = getNextSeat(occupiedSeats, actorSeat);
    return {
      state: {
        ...state,
        lastDiceValue: diceValue,
        consecutiveSixes: 0,
        currentTurnSeat: nextSeat,
        turnPhase: 'awaiting_roll',
      },
      validTokens: [],
      outcome: 'triple_six_forfeit',
    };
  }

  const validTokens = getValidTokenIndices(player.tokens, diceValue);
  if (validTokens.length === 0) {
    const nextSeat = getNextSeat(occupiedSeats, actorSeat);
    return {
      state: {
        ...state,
        lastDiceValue: diceValue,
        consecutiveSixes: 0,
        currentTurnSeat: nextSeat,
        turnPhase: 'awaiting_roll',
      },
      validTokens: [],
      outcome: 'no_moves_skipped',
    };
  }

  return {
    state: {
      ...state,
      lastDiceValue: diceValue,
      consecutiveSixes: newSixes,
      turnPhase: 'awaiting_move',
    },
    validTokens,
    outcome: 'awaiting_move',
  };
}

/**
 * Pure deterministic reducer mirroring `public.move_token` in PostgreSQL.
 */
export function applyTokenMove(
  state: DeterministicGameState,
  actorSeat: number,
  tokenIndex: number
): { state: DeterministicGameState; capturedCount: number; bonusTurn: boolean; winner: boolean } {
  if (state.status !== 'playing') throw new Error('GAME_NOT_ACTIVE');
  if (state.turnPhase !== 'awaiting_move' || state.lastDiceValue === null) {
    throw new Error('NOT_AWAITING_MOVE');
  }
  if (state.currentTurnSeat !== actorSeat) throw new Error('NOT_YOUR_TURN');
  if (tokenIndex < 0 || tokenIndex > 3) throw new Error('INVALID_TOKEN_INDEX');

  const actor = state.players.find((p) => p.seatIndex === actorSeat);
  if (!actor) throw new Error('PLAYER_NOT_FOUND');

  const dice = state.lastDiceValue;
  const oldProgress = actor.tokens[tokenIndex];
  if (!canMoveToken(oldProgress, dice)) throw new Error('INVALID_MOVE');

  const newProgress = oldProgress === -1 ? 0 : oldProgress + dice;
  const globalIdx = getGlobalTrackIndex(actorSeat, newProgress);
  const canCapture = globalIdx !== null && !isSafeSquare(globalIdx);

  let capturedCount = 0;

  const updatedPlayers: DeterministicPlayerState[] = state.players.map((p) => {
    if (p.seatIndex === actorSeat) {
      const nextTokens: [number, number, number, number] = [...p.tokens];
      nextTokens[tokenIndex] = newProgress;
      return { ...p, tokens: nextTokens };
    }
    if (!canCapture) return p;

    const nextTokens: [number, number, number, number] = [...p.tokens];
    let changed = false;
    for (let i = 0; i < 4; i += 1) {
      if (getGlobalTrackIndex(p.seatIndex, nextTokens[i]) === globalIdx) {
        nextTokens[i] = -1;
        capturedCount += 1;
        changed = true;
      }
    }
    return changed ? { ...p, tokens: nextTokens } : p;
  });

  const updatedActor = updatedPlayers.find((p) => p.seatIndex === actorSeat)!;
  const winner = updatedActor.tokens.every((t) => t === HOME_PROGRESS);

  if (winner) {
    return {
      state: {
        ...state,
        status: 'finished',
        turnPhase: 'finished',
        winnerSeat: actorSeat,
        players: updatedPlayers,
      },
      capturedCount,
      bonusTurn: false,
      winner: true,
    };
  }

  const bonusTurn = dice === 6 || capturedCount > 0 || newProgress === HOME_PROGRESS;
  const occupiedSeats = state.players.map((p) => p.seatIndex);
  const nextSeat = bonusTurn ? actorSeat : getNextSeat(occupiedSeats, actorSeat);

  return {
    state: {
      ...state,
      currentTurnSeat: nextSeat,
      turnPhase: 'awaiting_roll',
      consecutiveSixes: dice === 6 ? state.consecutiveSixes : 0,
      players: updatedPlayers,
    },
    capturedCount,
    bonusTurn,
    winner: false,
  };
}
