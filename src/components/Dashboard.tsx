import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Crown,
  Dice5,
  LogOut,
  Plus,
  RefreshCw,
  UserCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatServerError } from '../lib/errorMessages';
import { getTabSessionId } from '../lib/session';
import { supabase } from '../lib/supabase';
import type { GameMode, GameRoom } from '../types/game';

interface DashboardProps {
  onOpenRoom: (roomId: string) => void;
}

interface RoomSummary extends GameRoom {
  player_count: number;
  is_member: boolean;
}

export function Dashboard({ onOpenRoom }: DashboardProps) {
  const { profile, signOut } = useAuth();
  const sessionId = useMemo(() => getTabSessionId(), []);
  const [selectedMode, setSelectedMode] = useState<GameMode>('2p');
  const [joinCode, setJoinCode] = useState('');
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    if (!profile) return;
    setLoadingRooms(true);
    try {
      const { data: roomRows, error: roomErr } = await supabase
        .from('game_rooms')
        .select('*')
        .in('status', ['waiting', 'playing'])
        .order('updated_at', { ascending: false })
        .limit(12);

      if (roomErr) throw roomErr;
      const list = (roomRows as GameRoom[] | null) ?? [];
      if (list.length === 0) {
        setRooms([]);
        return;
      }

      const roomIds = list.map((r) => r.id);
      const { data: playerRows } = await supabase
        .from('room_players')
        .select('room_id, user_id')
        .in('room_id', roomIds);

      const countMap = new Map<string, number>();
      const memberSet = new Set<string>();
      for (const row of playerRows ?? []) {
        const rid = row.room_id as string;
        countMap.set(rid, (countMap.get(rid) ?? 0) + 1);
        if (row.user_id === profile.user_id) {
          memberSet.add(rid);
        }
      }

      const summaries: RoomSummary[] = list.map((r) => ({
        ...r,
        player_count: countMap.get(r.id) ?? 0,
        is_member: memberSet.has(r.id),
      }));

      setRooms(summaries);
    } catch (err) {
      setError(formatServerError(err));
    } finally {
      setLoadingRooms(false);
    }
  }, [profile]);

  useEffect(() => {
    void loadRooms();

    const channel = supabase
      .channel('dashboard-rooms-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'game_rooms' }, () => {
        void loadRooms();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'room_players' }, () => {
        void loadRooms();
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadRooms]);

  const handleCreateRoom = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('create_game_room', {
        p_mode: selectedMode,
        p_session_id: sessionId,
      });
      if (rpcErr) throw rpcErr;
      const created = data as GameRoom;
      onOpenRoom(created.id);
    } catch (err) {
      setError(formatServerError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async (codeToJoin: string) => {
    const cleaned = codeToJoin.trim().toUpperCase();
    if (!cleaned || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc('join_game_room', {
        p_room_code: cleaned,
        p_session_id: sessionId,
      });
      if (rpcErr) throw rpcErr;
      const joined = data as GameRoom;
      onOpenRoom(joined.id);
    } catch (err) {
      setError(formatServerError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleJoinRoom(joinCode);
  };

  const myActiveRooms = rooms.filter((r) => r.is_member);
  const openLobbies = rooms.filter((r) => !r.is_member && r.status === 'waiting');

  return (
    <div className="ludo-king-bg min-h-[100dvh] px-3.5 py-5 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-5">
        {/* Top Player Profile Header */}
        <header className="gold-panel flex items-center justify-between rounded-2xl px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="relative flex h-11 w-11 items-center justify-center rounded-xl border-2 border-amber-300 bg-gradient-to-br from-sky-500 to-blue-800 text-sm font-black text-white shadow">
              {(profile?.display_name || 'P').slice(0, 2).toUpperCase()}
              <Crown className="absolute -top-2.5 h-4 w-4 fill-amber-400 text-amber-200" />
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-amber-300">
                Ludo Club
              </p>
              <h1 className="text-base font-black text-white">
                {profile?.display_name}{' '}
                <span className="text-xs font-medium text-sky-200/80">(@{profile?.username})</span>
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-[#071946] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#0f2f7c]"
          >
            <LogOut className="h-3.5 w-3.5 text-amber-300" />
            Sign Out
          </button>
        </header>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-red-400/60 bg-red-600/25 px-4 py-3 text-sm font-semibold text-red-100"
          >
            {error}
          </div>
        )}

        {/* Active Matches / Reconnect */}
        <section className="gold-panel rounded-3xl p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-xs font-black uppercase tracking-widest text-amber-300">
              <Dice5 className="h-4 w-4" />
              Active Matches
            </h2>
            <button
              type="button"
              onClick={() => void loadRooms()}
              className="inline-flex items-center gap-1 rounded-lg bg-white/10 px-2.5 py-1 text-[11px] font-bold text-sky-100"
            >
              <RefreshCw className={`h-3 w-3 ${loadingRooms ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          {myActiveRooms.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-sky-300/30 bg-[#081a4b]/60 px-4 py-4 text-center text-xs font-medium text-sky-200/80">
              No active matches right now. Start a 2P or 4P table below!
            </p>
          ) : (
            <div className="space-y-2.5">
              {myActiveRooms.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/50 bg-[#081a4b]/90 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-black tracking-widest text-amber-300">
                        {r.room_code}
                      </span>
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white">
                        {r.mode === '2p' ? '2 Players' : '4 Players'}
                      </span>
                      <span className="rounded-full bg-emerald-500/25 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                        {r.status === 'playing' ? 'Live' : `${r.player_count}/${r.max_players}`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-sky-200/80">{r.last_action_summary}</p>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleJoinRoom(r.room_code)}
                    className="gold-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-black text-slate-950"
                  >
                    {r.status === 'playing' ? 'Resume' : 'Enter'}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Create Room & Join Room */}
        <div className="grid gap-4 sm:grid-cols-2">
          <section className="gold-panel rounded-3xl p-5">
            <h2 className="mb-1 text-base font-black text-white">Create Table</h2>
            <p className="mb-4 text-xs text-sky-200/80">Pick 2-player or 4-player classic Ludo.</p>

            <div className="mb-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedMode('2p')}
                className={`flex flex-col items-start rounded-2xl border-2 p-3 text-left transition ${
                  selectedMode === '2p'
                    ? 'border-amber-300 bg-amber-400/20 text-white shadow-inner'
                    : 'border-white/15 bg-[#081a4b]/75 text-sky-200'
                }`}
              >
                <UserCheck className="mb-1.5 h-5 w-5 text-amber-300" />
                <span className="text-sm font-extrabold">2 Players</span>
                <span className="text-[10px] text-sky-200/80">Red vs Yellow</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedMode('4p')}
                className={`flex flex-col items-start rounded-2xl border-2 p-3 text-left transition ${
                  selectedMode === '4p'
                    ? 'border-amber-300 bg-amber-400/20 text-white shadow-inner'
                    : 'border-white/15 bg-[#081a4b]/75 text-sky-200'
                }`}
              >
                <Users className="mb-1.5 h-5 w-5 text-emerald-400" />
                <span className="text-sm font-extrabold">4 Players</span>
                <span className="text-[10px] text-sky-200/80">All 4 colors</span>
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCreateRoom()}
              className="gold-btn flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-black uppercase tracking-wide text-slate-950 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Create {selectedMode === '2p' ? '2P' : '4P'} Room
            </button>
          </section>

          <section className="gold-panel rounded-3xl p-5">
            <h2 className="mb-1 text-base font-black text-white">Join with Code</h2>
            <p className="mb-4 text-xs text-sky-200/80">Enter your friend&apos;s 6-character code.</p>

            <form onSubmit={handleJoinSubmit} className="space-y-3">
              <input
                type="text"
                value={joinCode}
                onChange={(e) =>
                  setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))
                }
                placeholder="ROOM ID"
                maxLength={6}
                className="w-full rounded-xl border-2 border-sky-400/40 bg-[#071946] px-4 py-3 text-center font-mono text-lg font-black uppercase tracking-[0.28em] text-amber-300 placeholder-sky-300/35 outline-none focus:border-amber-300"
              />
              <button
                type="submit"
                disabled={busy || joinCode.trim().length < 6}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-emerald-300 bg-gradient-to-b from-emerald-400 to-emerald-600 px-4 py-3 text-sm font-black uppercase tracking-wide text-slate-950 shadow-[0_4px_0_#065f46] disabled:cursor-not-allowed disabled:opacity-45"
              >
                Join Table
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </section>
        </div>

        {/* Open Lobbies */}
        {openLobbies.length > 0 && (
          <section className="gold-panel rounded-3xl p-4 sm:p-5">
            <h2 className="mb-3 text-xs font-black uppercase tracking-widest text-amber-300">
              Open Friend Tables
            </h2>
            <div className="space-y-2.5">
              {openLobbies.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-[#081a4b]/85 px-4 py-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-black tracking-widest text-amber-300">
                        {r.room_code}
                      </span>
                      <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white">
                        {r.mode === '2p' ? '2P' : '4P'} · {r.player_count}/{r.max_players}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-sky-200/75">{r.last_action_summary}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy || r.player_count >= r.max_players}
                    onClick={() => void handleJoinRoom(r.room_code)}
                    className="gold-btn rounded-xl px-4 py-2 text-xs font-black text-slate-950 disabled:opacity-40"
                  >
                    {r.player_count >= r.max_players ? 'Full' : 'Join'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
