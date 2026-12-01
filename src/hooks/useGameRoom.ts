import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getValidTokenIndices } from '../engine/ludoEngine';
import { formatServerError } from '../lib/errorMessages';
import { getTabSessionId } from '../lib/session';
import { supabase } from '../lib/supabase';
import type {
  AuthorizedProfile,
  GameEvent,
  GameRoom,
  MoveTokenResult,
  RollDiceResult,
  RoomPlayer,
} from '../types/game';

export interface ActiveEmote {
  id: number;
  text: string;
}

interface UseGameRoomResult {
  room: GameRoom | null;
  players: RoomPlayer[];
  events: GameEvent[];
  onlineUserIds: Set<string>;
  activeEmotes: Record<string, ActiveEmote>;
  myPlayer: RoomPlayer | null;
  isMyTurn: boolean;
  isStaleSession: boolean;
  validTokenIndices: number[];
  loading: boolean;
  actionBusy: boolean;
  rolling: boolean;
  error: string | null;
  clearError: () => void;
  refreshRoom: () => Promise<void>;
  sendEmote: (text: string) => void;
  claimSession: () => Promise<void>;
  toggleReady: () => Promise<void>;
  startGame: () => Promise<void>;
  rollDice: () => Promise<RollDiceResult | null>;
  moveToken: (tokenIndex: number) => Promise<MoveTokenResult | null>;
  leaveRoom: () => Promise<void>;
  abandonGame: () => Promise<void>;
}

export function useGameRoom(roomId: string, profile: AuthorizedProfile): UseGameRoomResult {
  const sessionId = useMemo(() => getTabSessionId(), []);
  const [room, setRoom] = useState<GameRoom | null>(null);
  const [players, setPlayers] = useState<RoomPlayer[]>([]);
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set([profile.user_id]));
  const [activeEmotes, setActiveEmotes] = useState<Record<string, ActiveEmote>>({});
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const rosterCacheRef = useRef<Map<string, { display_name: string; username: string }>>(new Map());
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const busyRef = useRef(false);

  const showEmoteBubble = useCallback((userId: string, text: string) => {
    const id = Date.now() + Math.random();
    setActiveEmotes((prev) => ({ ...prev, [userId]: { id, text } }));
    window.setTimeout(() => {
      setActiveEmotes((prev) => {
        if (prev[userId]?.id !== id) return prev;
        const copy = { ...prev };
        delete copy[userId];
        return copy;
      });
    }, 2900);
  }, []);

  const fetchRoster = useCallback(async () => {
    if (rosterCacheRef.current.size > 0) return rosterCacheRef.current;
    const { data } = await supabase
      .from('authorized_players')
      .select('user_id, display_name, username');

    const map = new Map<string, { display_name: string; username: string }>();
    for (const row of data ?? []) {
      map.set(row.user_id as string, {
        display_name: row.display_name as string,
        username: row.username as string,
      });
    }
    rosterCacheRef.current = map;
    return map;
  }, []);

  const refreshRoom = useCallback(async () => {
    const roster = await fetchRoster();

    const [roomRes, playersRes, eventsRes] = await Promise.all([
      supabase.from('game_rooms').select('*').eq('id', roomId).maybeSingle(),
      supabase
        .from('room_players')
        .select('*')
        .eq('room_id', roomId)
        .order('seat_index', { ascending: true }),
      supabase
        .from('game_events')
        .select('*')
        .eq('room_id', roomId)
        .order('id', { ascending: false })
        .limit(12),
    ]);

    if (roomRes.error) {
      setError(formatServerError(roomRes.error));
      return;
    }

    setRoom((roomRes.data as GameRoom | null) ?? null);

    if (playersRes.data) {
      const hydrated: RoomPlayer[] = (playersRes.data as RoomPlayer[]).map((p) => {
        const info = roster.get(p.user_id);
        const rawTokens = Array.isArray(p.tokens) ? p.tokens.map(Number) : [-1, -1, -1, -1];
        return {
          ...p,
          tokens: [
            rawTokens[0] ?? -1,
            rawTokens[1] ?? -1,
            rawTokens[2] ?? -1,
            rawTokens[3] ?? -1,
          ],
          display_name: info?.display_name ?? 'Player',
          username: info?.username ?? '',
        };
      });
      setPlayers(hydrated);
    }

    if (eventsRes.data) {
      setEvents(eventsRes.data as GameEvent[]);
    }
  }, [fetchRoster, roomId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const boot = async () => {
      await refreshRoom();
      if (active) setLoading(false);
    };
    void boot();

    const channel = supabase
      .channel(`ludo-room-${roomId}`, {
        config: {
          presence: {
            key: profile.user_id,
          },
          broadcast: {
            self: false,
          },
        },
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'game_rooms', filter: `id=eq.${roomId}` },
        () => {
          void refreshRoom();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'room_players', filter: `room_id=eq.${roomId}` },
        () => {
          void refreshRoom();
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'game_events', filter: `room_id=eq.${roomId}` },
        () => {
          void refreshRoom();
        }
      )
      .on('broadcast', { event: 'emote' }, ({ payload }) => {
        if (payload && typeof payload.user_id === 'string' && typeof payload.text === 'string') {
          showEmoteBubble(payload.user_id, payload.text);
        }
      })
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState();
        const ids = new Set<string>(Object.keys(state));
        setOnlineUserIds(ids);
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          await channel.track({
            user_id: profile.user_id,
            display_name: profile.display_name,
            session_id: sessionId,
            online_at: new Date().toISOString(),
          });
        }
      });

    channelRef.current = channel;

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshRoom();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active = false;
      channelRef.current = null;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void supabase.removeChannel(channel);
    };
  }, [profile.display_name, profile.user_id, refreshRoom, roomId, sessionId, showEmoteBubble]);

  const sendEmote = useCallback(
    (text: string) => {
      showEmoteBubble(profile.user_id, text);
      if (channelRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'emote',
          payload: { user_id: profile.user_id, text },
        });
      }
    },
    [profile.user_id, showEmoteBubble]
  );

  const myPlayer = useMemo(
    () => players.find((p) => p.user_id === profile.user_id) ?? null,
    [players, profile.user_id]
  );

  const isStaleSession = useMemo(() => {
    if (!myPlayer) return false;
    return Boolean(myPlayer.active_session_id && myPlayer.active_session_id !== sessionId);
  }, [myPlayer, sessionId]);

  const isMyTurn = useMemo(() => {
    if (!room || !myPlayer || room.status !== 'playing') return false;
    return room.current_turn_seat === myPlayer.seat_index;
  }, [myPlayer, room]);

  const validTokenIndices = useMemo(() => {
    if (
      !room ||
      !myPlayer ||
      !isMyTurn ||
      room.turn_phase !== 'awaiting_move' ||
      room.last_dice_value === null
    ) {
      return [];
    }
    return getValidTokenIndices(myPlayer.tokens, room.last_dice_value);
  }, [isMyTurn, myPlayer, room]);

  const runAction = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setActionBusy(true);
      setError(null);
      try {
        return await fn();
      } catch (err) {
        setError(formatServerError(err));
        await refreshRoom();
        return null;
      } finally {
        busyRef.current = false;
        setActionBusy(false);
      }
    },
    [refreshRoom]
  );

  const claimSession = useCallback(async () => {
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc('claim_room_session', {
        p_room_id: roomId,
        p_session_id: sessionId,
      });
      if (rpcError) throw rpcError;
      await refreshRoom();
    });
  }, [refreshRoom, roomId, runAction, sessionId]);

  const toggleReady = useCallback(async () => {
    if (!myPlayer) return;
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc('set_player_ready', {
        p_room_id: roomId,
        p_ready: !myPlayer.is_ready,
        p_session_id: sessionId,
      });
      if (rpcError) throw rpcError;
      await refreshRoom();
    });
  }, [myPlayer, refreshRoom, roomId, runAction, sessionId]);

  const startGame = useCallback(async () => {
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc('start_game', {
        p_room_id: roomId,
        p_session_id: sessionId,
      });
      if (rpcError) throw rpcError;
      await refreshRoom();
    });
  }, [refreshRoom, roomId, runAction, sessionId]);

  const rollDice = useCallback(async (): Promise<RollDiceResult | null> => {
    if (!room) return null;
    return runAction(async () => {
      setRolling(true);
      try {
        const { data, error: rpcError } = await supabase.rpc('roll_dice', {
          p_room_id: roomId,
          p_expected_version: room.turn_version,
          p_session_id: sessionId,
        });
        if (rpcError) throw rpcError;
        await refreshRoom();
        return data as RollDiceResult;
      } finally {
        setTimeout(() => setRolling(false), 420);
      }
    });
  }, [refreshRoom, room, roomId, runAction, sessionId]);

  const moveToken = useCallback(
    async (tokenIndex: number): Promise<MoveTokenResult | null> => {
      if (!room) return null;
      return runAction(async () => {
        const { data, error: rpcError } = await supabase.rpc('move_token', {
          p_room_id: roomId,
          p_token_index: tokenIndex,
          p_expected_version: room.turn_version,
          p_session_id: sessionId,
        });
        if (rpcError) throw rpcError;
        await refreshRoom();
        return data as MoveTokenResult;
      });
    },
    [refreshRoom, room, roomId, runAction, sessionId]
  );

  const leaveRoom = useCallback(async () => {
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc('leave_game_room', {
        p_room_id: roomId,
      });
      if (rpcError) throw rpcError;
    });
  }, [roomId, runAction]);

  const abandonGame = useCallback(async () => {
    await runAction(async () => {
      const { error: rpcError } = await supabase.rpc('abandon_game_room', {
        p_room_id: roomId,
      });
      if (rpcError) throw rpcError;
      await refreshRoom();
    });
  }, [refreshRoom, roomId, runAction]);

  const clearError = useCallback(() => setError(null), []);

  return {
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
    refreshRoom,
    sendEmote,
    claimSession,
    toggleReady,
    startGame,
    rollDice,
    moveToken,
    leaveRoom,
    abandonGame,
  };
}
