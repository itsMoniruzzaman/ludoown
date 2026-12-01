import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Dashboard } from './components/Dashboard';
import { GameRoomView } from './components/GameRoomView';
import { LoginPage } from './components/LoginPage';
import { useAuth } from './context/AuthContext';

function readRoomIdFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('room');
    return id && id.trim().length > 0 ? id.trim() : null;
  } catch {
    return null;
  }
}

export default function App() {
  const { profile, loading } = useAuth();
  const [activeRoomId, setActiveRoomId] = useState<string | null>(() => readRoomIdFromUrl());

  useEffect(() => {
    const onPopState = () => setActiveRoomId(readRoomIdFromUrl());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openRoom = useCallback((roomId: string) => {
    setActiveRoomId(roomId);
    const url = new URL(window.location.href);
    url.searchParams.set('room', roomId);
    window.history.pushState({}, '', url.toString());
  }, []);

  const exitToDashboard = useCallback(() => {
    setActiveRoomId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.pushState({}, '', url.toString());
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-300">
        <div className="flex items-center gap-3 text-sm font-medium">
          <RefreshCw className="h-5 w-5 animate-spin text-amber-400" />
          Checking private session...
        </div>
      </div>
    );
  }

  if (!profile) {
    return <LoginPage />;
  }

  if (activeRoomId) {
    return (
      <GameRoomView
        roomId={activeRoomId}
        profile={profile}
        onExitToDashboard={exitToDashboard}
      />
    );
  }

  return <Dashboard onOpenRoom={openRoom} />;
}
