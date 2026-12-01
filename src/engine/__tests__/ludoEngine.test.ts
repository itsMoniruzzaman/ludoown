import { describe, expect, it } from 'vitest';
import {
  HOME_PROGRESS,
  MAIN_TRACK_COORDS,
  SAFE_TRACK_INDICES,
  applyDiceRoll,
  applyTokenMove,
  canMoveToken,
  createInitialGameState,
  getGlobalTrackIndex,
  getNextSeat,
  isSafeSquare,
} from '../ludoEngine';

describe('Classic Ludo Engine', () => {
  it('defines a valid 52-square main track with 8 safe squares', () => {
    expect(MAIN_TRACK_COORDS).toHaveLength(52);
    expect(SAFE_TRACK_INDICES.size).toBe(8);
    expect(isSafeSquare(0)).toBe(true);
    expect(isSafeSquare(8)).toBe(true);
    expect(isSafeSquare(13)).toBe(true);
    expect(isSafeSquare(5)).toBe(false);
  });

  it('requires a 6 to exit the starting yard and skips turn when no moves exist', () => {
    const initial = createInitialGameState('2p');
    expect(canMoveToken(-1, 5)).toBe(false);
    expect(canMoveToken(-1, 6)).toBe(true);

    const rolled5 = applyDiceRoll(initial, 0, 5);
    expect(rolled5.outcome).toBe('no_moves_skipped');
    expect(rolled5.state.currentTurnSeat).toBe(2); // 2P opposite corner (yellow)
    expect(rolled5.state.turnPhase).toBe('awaiting_roll');
  });

  it('exits yard on 6 and grants a bonus roll', () => {
    const initial = createInitialGameState('2p');
    const rolled6 = applyDiceRoll(initial, 0, 6);
    expect(rolled6.outcome).toBe('awaiting_move');
    expect(rolled6.validTokens).toEqual([0, 1, 2, 3]);

    const moved = applyTokenMove(rolled6.state, 0, 0);
    expect(moved.state.players[0].tokens[0]).toBe(0);
    expect(moved.bonusTurn).toBe(true);
    expect(moved.state.currentTurnSeat).toBe(0);
    expect(moved.state.turnPhase).toBe('awaiting_roll');
  });

  it('forfeits turn on three consecutive 6s', () => {
    let state = createInitialGameState('4p');
    state = applyTokenMove(applyDiceRoll(state, 0, 6).state, 0, 0).state;
    state = applyTokenMove(applyDiceRoll(state, 0, 6).state, 0, 0).state;
    const thirdSix = applyDiceRoll(state, 0, 6);
    expect(thirdSix.outcome).toBe('triple_six_forfeit');
    expect(thirdSix.state.currentTurnSeat).toBe(1); // Green next in 4P
    expect(thirdSix.state.consecutiveSixes).toBe(0);
  });

  it('captures opponent token on unprotected square and grants bonus turn', () => {
    const state = createInitialGameState('2p');
    // Red at progress 28 -> global (0 + 28) % 52 = 28 (not safe)
    // Yellow at progress 2 -> global (26 + 2) % 52 = 28
    state.players[0].tokens = [25, -1, -1, -1];
    state.players[1].tokens = [2, -1, -1, -1];

    const rolled = applyDiceRoll(state, 0, 3);
    const moved = applyTokenMove(rolled.state, 0, 0);

    expect(getGlobalTrackIndex(0, 28)).toBe(28);
    expect(moved.capturedCount).toBe(1);
    expect(moved.state.players[1].tokens[0]).toBe(-1); // Sent back to yard
    expect(moved.bonusTurn).toBe(true);
    expect(moved.state.currentTurnSeat).toBe(0);
  });

  it('protects opponent tokens on safe squares from capture', () => {
    const state = createInitialGameState('2p');
    // Global square 34 is a star safe square:
    // Red progress 34 -> global 34; Yellow progress 8 -> (26 + 8) % 52 = 34
    state.players[0].tokens = [31, -1, -1, -1];
    state.players[1].tokens = [8, -1, -1, -1];

    const rolled = applyDiceRoll(state, 0, 3);
    const moved = applyTokenMove(rolled.state, 0, 0);

    expect(moved.capturedCount).toBe(0);
    expect(moved.state.players[1].tokens[0]).toBe(8); // Still safe
    expect(moved.bonusTurn).toBe(false);
    expect(moved.state.currentTurnSeat).toBe(2);
  });

  it('requires exact roll to enter final home position and detects winner', () => {
    const state = createInitialGameState('2p');
    state.players[0].tokens = [56, 56, 56, 53]; // Needs exact 3

    expect(canMoveToken(53, 4)).toBe(false);
    expect(canMoveToken(53, 3)).toBe(true);

    const overshoot = applyDiceRoll(state, 0, 4);
    expect(overshoot.outcome).toBe('no_moves_skipped');

    const exact = applyDiceRoll(state, 0, 3);
    const won = applyTokenMove(exact.state, 0, 3);
    expect(won.winner).toBe(true);
    expect(won.state.status).toBe('finished');
    expect(won.state.winnerSeat).toBe(0);
    expect(won.state.players[0].tokens[3]).toBe(HOME_PROGRESS);
  });

  it('rejects out-of-turn rolls and invalid token moves', () => {
    const state = createInitialGameState('4p');
    expect(() => applyDiceRoll(state, 1, 4)).toThrow('NOT_YOUR_TURN');

    const rolled = applyDiceRoll(state, 0, 6);
    expect(() => applyTokenMove(rolled.state, 1, 0)).toThrow('NOT_YOUR_TURN');

    state.players[0].tokens = [55, -1, -1, -1];
    const rolled2 = applyDiceRoll(state, 0, 1);
    expect(() => applyTokenMove(rolled2.state, 0, 1)).toThrow('INVALID_MOVE');
  });

  it('rotates turns clockwise in 4-player mode and alternates in 2-player mode', () => {
    expect(getNextSeat([0, 2], 0)).toBe(2);
    expect(getNextSeat([0, 2], 2)).toBe(0);
    expect(getNextSeat([0, 1, 2, 3], 0)).toBe(1);
    expect(getNextSeat([0, 1, 2, 3], 1)).toBe(2);
    expect(getNextSeat([0, 1, 2, 3], 2)).toBe(3);
    expect(getNextSeat([0, 1, 2, 3], 3)).toBe(0);
  });
});
