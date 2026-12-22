import React from 'react';
import Game from './components/BoardGame';
import RemoteControl from './components/RemoteControl';
import AdminPanel from './pages/AdminPanel';

export default function App() {
  const isAdmin = window.location.pathname.startsWith('/admin');
  if (window.location.pathname.startsWith('/remote')) return <RemoteControl />;
  return isAdmin ? <AdminPanel /> : <Game />;
}