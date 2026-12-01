const ERROR_MAP: Record<string, string> = {
  UNAUTHORIZED_ACCOUNT: 'This account is not authorized to access this private Ludo club.',
  INVALID_GAME_MODE: 'Invalid game mode selected.',
  INVALID_SESSION_ID: 'Session could not be verified. Please refresh the page.',
  ROOM_NOT_FOUND: 'No game room found with that Room ID.',
  ROOM_ABANDONED: 'This match has already ended.',
  ROOM_ALREADY_STARTED: 'This match has already started and is locked to its seated players.',
  ROOM_FULL: 'This room is already full.',
  NOT_IN_ROOM: 'You are not seated in this room.',
  STALE_SESSION:
    'Your account is active in another tab or device. Click "Take Over Session" to play here.',
  GAME_ALREADY_STARTED: 'The match has already started.',
  ONLY_HOST_CAN_START: 'Only the room host can start the match.',
  ONLY_HOST_CAN_END: 'Only the room host can end the match.',
  WAITING_FOR_PLAYERS: 'All required players must join before starting.',
  PLAYERS_NOT_READY: 'All players must be marked ready before starting.',
  GAME_NOT_ACTIVE: 'This match is not currently active.',
  STALE_TURN_VERSION: 'Game state just updated. Syncing latest board...',
  NOT_AWAITING_ROLL: 'Dice has already been rolled for this turn.',
  NOT_AWAITING_MOVE: 'Roll the dice before moving a token.',
  NOT_YOUR_TURN: 'It is not your turn yet.',
  INVALID_TOKEN_INDEX: 'Invalid token selected.',
  INVALID_MOVE: 'That token cannot legally move with the current dice value.',
};

export function formatServerError(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message: unknown }).message)
        : String(err ?? 'Something went wrong.');

  for (const [code, friendly] of Object.entries(ERROR_MAP)) {
    if (raw.includes(code)) {
      return friendly;
    }
  }

  if (raw.toLowerCase().includes('invalid login credentials')) {
    return 'Invalid username or password.';
  }
  if (raw.toLowerCase().includes('failed to fetch') || raw.toLowerCase().includes('network')) {
    return 'Network connection lost. Please check your internet and try again.';
  }
  return raw;
}
