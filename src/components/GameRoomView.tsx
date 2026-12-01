import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  LogOut,
  MessageCircle,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import { HOME_PROGRESS } from '../engine/ludoEngine';
import { useGameRoom } from '../hooks/useGameRoom';
import { soundFX } from '../lib/soundEffects';
import type { AuthorizedProfile, PlayerColor, RoomPlayer } from '../types/game';
import { Dice3D } from './Dice3D';
import { LudoBoard3D } from './LudoBoard3D';

interface GameRoomViewProps {
  roomId: string;
  profile: AuthorizedProfile;
  onExitToDashboard: () => void;
}

const QUICK_EMOTES = ['😂 Haha!', '🔥 Nice!', '😱 Oops!', '👑 King!', '⚡ Hurry!', '👏 GG!'];

const COLOR_HEX: Record<PlayerColor, string> = {
  red: '#e11d24',
  green: '#008a3b',
  yellow: '#facc15',
  blue: '#29a8df',
};

const AVATAR_BG: Record<PlayerColor, string> = {
  red: 'from-red-600 to-red-800 border-red-300',
  green: 'from-emerald-600 to-emerald-800 border-emerald-300',
  yellow: 'from-amber-400 to-amber-600 border-amber-200',
  blue: 'from-sky-500 to-blue-700 border-sky-300',
};

function MiniPinIcon({ color }: { color: PlayerColor }) {
  return (
    <svg viewBox="-16 -32 32 42" className="h-6 w-5 shrink-0 drop-shadow">
      <path
        d="M 0,6 C -8,-3 -13,-9 -13,-16 C -13,-23.5 -7.2,-29 0,-29 C 7.2,-29 13,-23.5 13,-16 C 13,-9 8,-3 0,6 Z"
        fill="#f8fafc"
        stroke="#1e293b"
        strokeWidth="2.2"
      />
      <circle cx="0" cy="-16" r="7.5" fill={COLOR_HEX[color]} />
    </svg>
  );
}

function PlayerHudPod({
  player,
  isTurn,
  isOnline,
  isMe,
  emoteText,
  align,
}: {
  player?: RoomPlayer;
  isTurn: boolean;
  isOnline: boolean;
  isMe: boolean;
  emoteText?: string;
  align: 'left' | 'right';
}) {
  if (!player) {
    return <div className="flex-1" />;
  }

  const homeCount = player.tokens.filter((t) => t === HOME_PROGRESS).length;
  const initials = (player.display_name || 'P').slice(0, 2).toUpperCase();

  return (
    <div
      className={`relative flex min-w-0 flex-1 items-center gap-2 ${
        align === 'right' ? 'flex-row-reverse text-right' : 'flex-row text-left'
      }`}
    >
      {emoteText && (
        <div
          className={`animate-pop-bubble pointer-events-none absolute -top-11 z-30 whitespace-nowrap rounded-2xl border-2 border-amber-300 bg-white px-3 py-1 text-xs font-extrabold text-slate-900 shadow-xl ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {emoteText}
        </div>
      )}

      <div
        className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 bg-gradient-to-br text-sm font-black text-white shadow-md transition ${
          AVATAR_BG[player.color]
        } ${isTurn ? 'animate-turn-glow scale-105' : 'opacity-90'}`}
      >
        {initials}
        <span
          className={`absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-[#0a2463] ${
            isOnline ? 'bg-emerald-400' : 'bg-slate-500'
          }`}
          title={isOnline ? 'Online' : 'Offline'}
        />
      </div>

      <div className="min-w-0 flex-1">
        <div
          className={`flex items-center gap-1 ${
            align === 'right' ? 'justify-end' : 'justify-start'
          }`}
        >
          <MiniPinIcon color={player.color} />
          <p className="truncate text-xs font-extrabold text-white sm:text-sm">
            {player.display_name}
            {isMe ? ' (You)' : ''}
          </p>
        </div>
        <div
          className={`mt-1 flex items-center gap-1 ${
            align === 'right' ? 'justify-end' : 'justify-start'
          }`}
        >
          {[0, 1, 2, 3].map((dot) => (
            <span
              key={dot}
              className={`h-2 w-2 rounded-full border border-white/50 ${
                dot < homeCount ? 'bg-amber-300 shadow-[0_0_6px_#fde047]' : 'bg-slate-900/60'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

export function GameRoomView({ roomId, profile, onExitToDashboard }: GameRoomViewProps) {
  const {
    room,
    players,
    events,
    onlineUserIds,
    activeEmotes,
    myPlayer,
    isMyTurn,
    isStaleSession,
    validTokenIndices,
    loading,
    actionBusy,
    rolling,
    error,
    clearError,
    sendEmote,
    claimSession,
    toggleReady,
    startGame,
    rollDice,
    moveToken,
    leaveRoom,
    abandonGame,
  } = useGameRoom(roomId, profile);

  const [copied, setCopied] = useState(false);
  const [muted, setMuted] = useState(soundFX.isMuted());
  const [autoMove, setAutoMove] = useState(true);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const lastEventIdRef = useRef<number>(0);
  const prevTurnRef = useRef<boolean>(false);

  useEffect(() => {
    if (events.length === 0) return;
    const latest = events[0];
    if (latest.id <= lastEventIdRef.current) return;
    const isInitialLoad = lastEventIdRef.current === 0;
    lastEventIdRef.current = latest.id;
    if (isInitialLoad) return;

    if (latest.event_type === 'token_captured') {
      soundFX.playCapture();
      setToast('💥 Captured! Bonus roll!');
      const t = window.setTimeout(() => setToast(null), 2400);
      return () => window.clearTimeout(t);
    }
    if (latest.event_type === 'game_won') {
      soundFX.playWin();
    } else if (
      latest.event_type === 'token_moved' &&
      Number(latest.payload?.to) === HOME_PROGRESS
    ) {
      soundFX.playHome();
      setToast('🏠 Token Home! Bonus roll!');
      const t = window.setTimeout(() => setToast(null), 2200);
      return () => window.clearTimeout(t);
    }
  }, [events]);

  useEffect(() => {
    if (isMyTurn && !prevTurnRef.current && room?.status === 'playing') {
      soundFX.playYourTurn();
    }
    prevTurnRef.current = isMyTurn;
  }, [isMyTurn, room?.status]);

  useEffect(() => {
    if (
      !autoMove ||
      !room ||
      room.status !== 'playing' ||
      !isMyTurn ||
      room.turn_phase !== 'awaiting_move' ||
      isStaleSession ||
      actionBusy ||
      rolling ||
      validTokenIndices.length !== 1
    ) {
      return;
    }

    const onlyToken = validTokenIndices[0];
    const timer = window.setTimeout(() => {
      void moveToken(onlyToken);
    }, 440);
    return () => window.clearTimeout(timer);
  }, [
    actionBusy,
    autoMove,
    isMyTurn,
    isStaleSession,
    moveToken,
    rolling,
    room,
    validTokenIndices,
  ]);

  const toggleMute = () => {
    const next = !muted;
    soundFX.setMuted(next);
    setMuted(next);
  };

  const handleRoll = async () => {
    soundFX.playDiceRoll();
    await rollDice();
  };

  const handleCopyCode = async () => {
    if (!room) return;
    try {
      await navigator.clipboard.writeText(room.room_code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleLeave = async () => {
    await leaveRoom();
    onExitToDashboard();
  };

  if (loading) {
    return (
      <div className="ludo-king-bg flex h-[100dvh] items-center justify-center text-white">
        <div className="gold-panel flex items-center gap-3 rounded-2xl px-6 py-4 text-sm font-bold">
          <RefreshCw className="h-5 w-5 animate-spin text-amber-300" />
          Loading 3D Ludo Table...
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="ludo-king-bg flex h-[100dvh] flex-col items-center justify-center px-4 text-center">
        <div className="gold-panel max-w-xs rounded-3xl p-6">
          <p className="mb-4 text-sm font-semibold text-white">
            This game room is no longer available.
          </p>
          <button
            type="button"
            onClick={onExitToDashboard}
            className="gold-btn w-full rounded-xl px-5 py-2.5 text-sm font-black text-slate-950"
          >
            Back to Lobby
          </button>
        </div>
      </div>
    );
  }

  const isHost = room.host_user_id === profile.user_id;
  const allJoined = players.length === room.max_players;
  const allReady = players.every((p) => p.is_ready);
  const activeTurnPlayer = players.find((p) => p.seat_index === room.current_turn_seat) ?? null;
  const winnerPlayer = players.find((p) => p.user_id === room.winner_user_id) ?? null;

  const canRoll =
    room.status === 'playing' &&
    isMyTurn &&
    room.turn_phase === 'awaiting_roll' &&
    !isStaleSession &&
    !actionBusy;

  const canSelectToken =
    room.status === 'playing' &&
    isMyTurn &&
    room.turn_phase === 'awaiting_move' &&
    !isStaleSession &&
    !actionBusy;

  const isFourPlayer = room.mode === '4p';
  const topLeftPlayer = isFourPlayer ? players.find((p) => p.seat_index === 0) : undefined;
  const topRightPlayer = isFourPlayer ? players.find((p) => p.seat_index === 1) : undefined;
  const bottomLeftPlayer = isFourPlayer
    ? players.find((p) => p.seat_index === 3)
    : players.find((p) => p.seat_index === 0);
  const bottomRightPlayer = isFourPlayer
    ? players.find((p) => p.seat_index === 2)
    : players.find((p) => p.seat_index === 2);

  return (
    <div className="ludo-king-bg flex min-h-[100dvh] flex-col justify-between px-2 py-2 sm:px-4 sm:py-3">
      <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-between gap-1.5">
        {/* Minimal Floating Game Controls (No Website Header Bar) */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/70 bg-[#081a4b]/90 px-3 py-1 font-mono text-xs font-extrabold tracking-widest text-amber-300 shadow-lg"
            title="Copy Room ID"
          >
            {room.room_code}
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Copy className="h-3.5 w-3.5 text-amber-200/80" />
            )}
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setAutoMove((v) => !v)}
              title="Auto-move single legal pawn"
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold shadow ${
                autoMove
                  ? 'border-amber-300/70 bg-amber-400/20 text-amber-200'
                  : 'border-white/20 bg-[#081a4b]/80 text-slate-300'
              }`}
            >
              <Zap className="h-3 w-3" />
              Auto
            </button>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-[#081a4b]/85 text-white shadow"
            >
              {muted ? (
                <VolumeX className="h-4 w-4 text-slate-400" />
              ) : (
                <Volume2 className="h-4 w-4 text-amber-300" />
              )}
            </button>
            {isHost && room.status === 'playing' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void abandonGame()}
                className="rounded-full border border-red-400/60 bg-red-600/30 px-2.5 py-1 text-[11px] font-bold text-red-100 shadow"
              >
                End
              </button>
            )}
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleLeave()}
              aria-label="Leave game"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-[#081a4b]/85 text-white shadow"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {isStaleSession && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border-2 border-amber-300 bg-amber-500/25 px-3 py-2 text-xs font-semibold text-amber-100">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
              <span>Active in another tab. Take over to play here.</span>
            </div>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void claimSession()}
              className="gold-btn shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-black text-slate-950"
            >
              Take Over
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-2xl border border-red-400/60 bg-red-600/25 px-3 py-2 text-xs font-semibold text-red-100"
          >
            <span>{error}</span>
            <button type="button" onClick={clearError} className="underline">
              OK
            </button>
          </div>
        )}

        {toast && (
          <div className="mx-auto rounded-full border-2 border-amber-300 bg-[#0b2460]/95 px-4 py-1 text-center text-xs font-extrabold text-amber-200 shadow-xl">
            {toast}
          </div>
        )}

        {/* WAITING LOBBY */}
        {room.status === 'waiting' ? (
          <div className="gold-panel my-auto rounded-3xl p-5">
            <div className="mb-5 text-center">
              <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
                Share Room Code
              </p>
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="mt-2 inline-flex items-center gap-3 rounded-2xl border-2 border-amber-300 bg-[#081a4b] px-6 py-3 font-mono text-3xl font-black tracking-[0.28em] text-amber-300 shadow-inner"
              >
                {room.room_code}
                {copied ? (
                  <Check className="h-5 w-5 text-emerald-400" />
                ) : (
                  <Copy className="h-5 w-5 text-amber-200/80" />
                )}
              </button>
              <p className="mt-2 text-xs text-sky-200">
                {players.length} of {room.max_players} players seated
              </p>
            </div>

            <div className="space-y-2.5">
              {players.map((p) => {
                const online = onlineUserIds.has(p.user_id);
                return (
                  <div
                    key={p.id}
                    className="flex items-center justify-between rounded-2xl border border-white/15 bg-[#081a4b]/85 px-3.5 py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <MiniPinIcon color={p.color} />
                      <div>
                        <p className="text-sm font-extrabold text-white">
                          {p.display_name}
                          {p.user_id === room.host_user_id ? ' · Host' : ''}
                          {p.user_id === profile.user_id ? ' (You)' : ''}
                        </p>
                        <p className="text-[11px] capitalize text-sky-200/80">{p.color} corner</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {online ? (
                        <Wifi className="h-4 w-4 text-emerald-400" />
                      ) : (
                        <WifiOff className="h-4 w-4 text-slate-400" />
                      )}
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          p.is_ready
                            ? 'bg-emerald-500/25 text-emerald-300'
                            : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {p.is_ready ? 'Ready' : 'Waiting'}
                      </span>
                    </div>
                  </div>
                );
              })}

              {Array.from({ length: Math.max(0, room.max_players - players.length) }).map(
                (_, idx) => (
                  <div
                    key={`empty-${idx}`}
                    className="flex items-center justify-between rounded-2xl border border-dashed border-sky-300/30 bg-[#081a4b]/40 px-4 py-3 text-xs text-sky-200/70"
                  >
                    <span>Waiting for friend to join...</span>
                    <span>Open Seat</span>
                  </div>
                )
              )}
            </div>

            <div className="mt-5 flex items-center justify-end gap-3">
              {myPlayer && (
                <button
                  type="button"
                  disabled={actionBusy || isStaleSession}
                  onClick={() => void toggleReady()}
                  className="rounded-xl border border-sky-300/40 bg-[#123b94] px-4 py-2.5 text-xs font-extrabold text-white"
                >
                  {myPlayer.is_ready ? 'Not Ready' : 'Ready'}
                </button>
              )}

              {isHost && (
                <button
                  type="button"
                  disabled={!allJoined || !allReady || actionBusy || isStaleSession}
                  onClick={() => void startGame()}
                  className="gold-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-black text-slate-950 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Start 3D Match
                </button>
              )}
            </div>
          </div>
        ) : (
          /* TRUE 3D WEBGL GAME TABLE */
          <div className="flex flex-1 flex-col justify-center gap-2">
            {isFourPlayer && (
              <div className="gold-panel flex items-center justify-between gap-3 rounded-2xl px-3 py-2">
                <PlayerHudPod
                  player={topLeftPlayer}
                  isTurn={
                    topLeftPlayer !== undefined &&
                    room.status === 'playing' &&
                    room.current_turn_seat === topLeftPlayer.seat_index
                  }
                  isOnline={topLeftPlayer ? onlineUserIds.has(topLeftPlayer.user_id) : false}
                  isMe={topLeftPlayer?.user_id === profile.user_id}
                  emoteText={topLeftPlayer ? activeEmotes[topLeftPlayer.user_id]?.text : undefined}
                  align="left"
                />
                <div className="h-7 w-px bg-amber-300/40" />
                <PlayerHudPod
                  player={topRightPlayer}
                  isTurn={
                    topRightPlayer !== undefined &&
                    room.status === 'playing' &&
                    room.current_turn_seat === topRightPlayer.seat_index
                  }
                  isOnline={topRightPlayer ? onlineUserIds.has(topRightPlayer.user_id) : false}
                  isMe={topRightPlayer?.user_id === profile.user_id}
                  emoteText={
                    topRightPlayer ? activeEmotes[topRightPlayer.user_id]?.text : undefined
                  }
                  align="right"
                />
              </div>
            )}

            {/* True 3D Three.js WebGL Board */}
            <LudoBoard3D
              players={players}
              myUserId={profile.user_id}
              currentTurnSeat={room.current_turn_seat}
              validTokenIndices={validTokenIndices}
              canSelectToken={canSelectToken}
              onSelectToken={(idx) => void moveToken(idx)}
            />

            {/* Quick-Chat Bubble + Turn Prompt */}
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setEmoteOpen((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-full border-2 border-slate-800 bg-white px-2.5 py-1 text-xs font-extrabold text-slate-900 shadow-md transition active:scale-95"
                  aria-label="Quick reactions"
                >
                  <MessageCircle className="h-3.5 w-3.5 fill-slate-900" />
                  <span>•••</span>
                </button>

                {emoteOpen && (
                  <div className="gold-panel absolute bottom-10 left-0 z-40 grid w-52 grid-cols-2 gap-1.5 rounded-2xl p-2">
                    {QUICK_EMOTES.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          sendEmote(em);
                          setEmoteOpen(false);
                        }}
                        className="rounded-xl bg-[#081a4b] px-2 py-1.5 text-xs font-bold text-white transition hover:bg-amber-400 hover:text-slate-950"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <p className="truncate text-center text-xs font-bold text-amber-200 drop-shadow">
                {room.status === 'playing' && isMyTurn && room.turn_phase === 'awaiting_roll'
                  ? 'Your turn — Tap the 3D dice!'
                  : room.status === 'playing' && isMyTurn && room.turn_phase === 'awaiting_move'
                    ? `Rolled ${room.last_dice_value} — Tap a glowing 3D pawn!`
                    : room.last_action_summary}
              </p>

              <div className="w-10" />
            </div>

            {/* Royal-Blue & Gold Bottom Player HUD + 3D Cube Dice Dock */}
            <div className="gold-panel relative flex items-center justify-between gap-2.5 rounded-2xl px-3 py-2">
              <PlayerHudPod
                player={bottomLeftPlayer}
                isTurn={
                  bottomLeftPlayer !== undefined &&
                  room.status === 'playing' &&
                  room.current_turn_seat === bottomLeftPlayer.seat_index
                }
                isOnline={bottomLeftPlayer ? onlineUserIds.has(bottomLeftPlayer.user_id) : false}
                isMe={bottomLeftPlayer?.user_id === profile.user_id}
                emoteText={
                  bottomLeftPlayer ? activeEmotes[bottomLeftPlayer.user_id]?.text : undefined
                }
                align="left"
              />

              <div className="z-20 -my-3">
                <Dice3D
                  value={room.last_dice_value}
                  rolling={rolling}
                  canRoll={canRoll}
                  accentColor={activeTurnPlayer?.color ?? 'green'}
                  onRoll={() => void handleRoll()}
                />
              </div>

              <PlayerHudPod
                player={bottomRightPlayer}
                isTurn={
                  bottomRightPlayer !== undefined &&
                  room.status === 'playing' &&
                  room.current_turn_seat === bottomRightPlayer.seat_index
                }
                isOnline={bottomRightPlayer ? onlineUserIds.has(bottomRightPlayer.user_id) : false}
                isMe={bottomRightPlayer?.user_id === profile.user_id}
                emoteText={
                  bottomRightPlayer ? activeEmotes[bottomRightPlayer.user_id]?.text : undefined
                }
                align="right"
              />
            </div>
          </div>
        )}

        {/* Winner Celebration Modal */}
        {room.status === 'finished' && winnerPlayer && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#061336]/85 px-4 backdrop-blur-sm">
            <div className="gold-panel relative w-full max-w-sm overflow-hidden rounded-3xl p-7 text-center">
              <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-around">
                {['#e11d24', '#facc15', '#29a8df', '#008a3b', '#f472b6', '#fde047'].map(
                  (c, idx) => (
                    <span
                      key={idx}
                      className="confetti-piece h-3 w-2 rounded-sm"
                      style={{
                        backgroundColor: c,
                        animationDelay: `${idx * 0.25}s`,
                      }}
                    />
                  )
                )}
              </div>

              <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl border-2 border-amber-300 bg-amber-400/20 text-amber-300 shadow-lg">
                <Crown className="h-10 w-10" />
              </div>
              <p className="text-xs font-black uppercase tracking-widest text-amber-300">
                Victory!
              </p>
              <h2 className="mt-1 text-2xl font-black text-white">
                {winnerPlayer.display_name} Wins!
              </h2>
              <p className="mt-2 text-sm text-sky-100">
                All four <span className="font-bold capitalize">{winnerPlayer.color}</span> pawns
                reached home.
              </p>
              <button
                type="button"
                onClick={onExitToDashboard}
                className="gold-btn mt-6 w-full rounded-xl py-3 text-sm font-black text-slate-950"
              >
                Back to Lobby
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
