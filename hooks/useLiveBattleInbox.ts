// hooks/useLiveBattleInbox.ts
// App-level channel a player stays subscribed to everywhere in the app, so a
// live-battle challenge reaches them even if they're not on the Monster Arena
// tab. Modeled on hooks/useMapPresence.ts's presence+broadcast pattern.
import { useCallback, useEffect, useRef, useState } from 'react';
import { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { gradeToNumber } from '@/lib/userSession';

export interface IncomingInvite {
  battleId: string;
  fromId: string;
  fromName: string;
  // 'smart' | 'pure' (lib/battleMode.ts); missing from older clients = smart.
  mode?: string;
}

export interface InviteResponse {
  battleId: string;
  accepted: boolean;
  // True when this is an unanswered-in-time auto-response (see
  // LiveBattleInviteToast's 15s countdown) rather than a real decline tap —
  // lets the challenger's UI say "expired" instead of "declined".
  expired?: boolean;
}

// Shared by every logged-in player at the same grade so "who's online"
// presence is visible across sessions — the per-user player-inbox-{userId}
// channel below is still used for delivering invites, since presence
// tracked there would only ever be seen by that one user (each subscriber
// is alone on it).
//
// Used to be one hardcoded 'live-battle-lobby' literal for the entire
// platform: every presence sync and battle-result broadcast fanned out to
// every connected client regardless of grade, so a Grade 2 player's
// presence updates were pushed to (and paid for by) a Grade 6 player's
// browser too. Scoping by grade — the only grouping the app already tracks
// per user today — bounds fan-out to grade size instead of platform size.
// This is a stand-in for real class/school scoping (Phase 3 of
// buzzing-rolling-engelbart.md, once tenancy exists); grade is coarser than
// class but ships now with zero schema changes and only tightens further
// once class_id lands.
function lobbyChannelFor(grade: string | undefined): string {
  const gradeNum = gradeToNumber(grade);
  return `live-battle-lobby-g${gradeNum}`;
}

// How long a win/loss emoji lingers on a player's map sprite after their
// battle ends before it clears on its own.
const RESULT_FLASH_MS = 6000;

export function useLiveBattleInbox(userId: string, name: string, grade?: string) {
  const lobbyChannelName = lobbyChannelFor(grade);
  const [onlinePlayerIds, setOnlinePlayerIds] = useState<Set<string>>(new Set());
  const [playersInBattle, setPlayersInBattle] = useState<Set<string>>(new Set());
  const [battleResultFlashes, setBattleResultFlashes] = useState<Record<string, boolean>>({});
  const [incomingInvite, setIncomingInvite] = useState<IncomingInvite | null>(null);
  // Challenger-side listeners for accept/decline/expire, called straight from
  // the realtime handler (see subscribeInviteResponse).
  const inviteListenersRef = useRef(new Set<(response: InviteResponse) => void>());
  const channelRef = useRef<RealtimeChannel | null>(null);
  const lobbyRef = useRef<RealtimeChannel | null>(null);
  const inBattleRef = useRef(false);
  const flashTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    if (!userId) return;

    const lobby = supabase.channel(lobbyChannelName, {
      config: { presence: { key: userId } },
    });
    lobbyRef.current = lobby;

    lobby.on('presence', { event: 'sync' }, () => {
      const state = lobby.presenceState<{ userId: string; inBattle?: boolean }>();
      setOnlinePlayerIds(new Set(Object.keys(state)));
      const inBattleIds = Object.entries(state)
        .filter(([, metas]) => metas.some(m => m.inBattle))
        .map(([id]) => id);
      setPlayersInBattle(new Set(inBattleIds));
    });

    // Broadcast (not presence) so a result flash is delivered even to
    // players who are momentarily leaving/rejoining presence around the
    // same time their opponent's battle ends.
    lobby.on('broadcast', { event: 'battle_result_flash' }, ({ payload }) => {
      if (!payload?.userId) return;
      const flashedId = payload.userId as string;
      setBattleResultFlashes(prev => ({ ...prev, [flashedId]: !!payload.won }));
      if (flashTimersRef.current[flashedId]) clearTimeout(flashTimersRef.current[flashedId]);
      flashTimersRef.current[flashedId] = setTimeout(() => {
        setBattleResultFlashes(prev => {
          const next = { ...prev };
          delete next[flashedId];
          return next;
        });
        delete flashTimersRef.current[flashedId];
      }, RESULT_FLASH_MS);
    });

    lobby.subscribe(async status => {
      if (status === 'SUBSCRIBED') {
        await lobby.track({ userId, name, inBattle: inBattleRef.current });
      }
    });

    return () => {
      Object.values(flashTimersRef.current).forEach(clearTimeout);
      flashTimersRef.current = {};
      supabase.removeChannel(lobby);
      lobbyRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, lobbyChannelName]);

  // Re-tracks this player's presence payload with an updated inBattle flag —
  // called when entering/leaving a live battle so other players' training
  // maps and challenge popups can react (blinking icon, "in a battle" notice).
  const setInBattleStatus = useCallback(async (inBattle: boolean) => {
    inBattleRef.current = inBattle;
    await lobbyRef.current?.track({ userId, name, inBattle });
  }, [userId, name]);

  // Broadcasts this player's own win/loss so onlookers' training maps can
  // show a temporary result emoji over their sprite.
  const sendBattleResultFlash = useCallback((won: boolean) => {
    lobbyRef.current?.send({ type: 'broadcast', event: 'battle_result_flash', payload: { userId, won } });
  }, [userId]);

  useEffect(() => {
    if (!userId) return;

    const channel = supabase.channel(`player-inbox-${userId}`, {
      config: { broadcast: { self: true } },
    });
    channelRef.current = channel;

    channel.on('broadcast', { event: 'invite' }, ({ payload }) => {
      if (!payload?.battleId || payload.toId !== userId) return;
      setIncomingInvite({ battleId: payload.battleId, fromId: payload.fromId, fromName: payload.fromName, mode: payload.mode });
    });

    channel.on('broadcast', { event: 'invite_cancelled' }, ({ payload }) => {
      if (payload?.battleId && incomingInvite?.battleId === payload.battleId) {
        setIncomingInvite(null);
      }
    });

    channel.on('broadcast', { event: 'invite_response' }, ({ payload }) => {
      if (!payload?.battleId) return;
      const response = { battleId: payload.battleId, accepted: !!payload.accepted, expired: !!payload.expired };
      inviteListenersRef.current.forEach(listener => listener(response));
    });

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Sends an invite broadcast to the target player's own inbox channel —
  // this client isn't subscribed to it, so open a one-off channel just to send.
  const sendInvite = async (toId: string, battleId: string, mode: string = 'smart') => {
    const inboxChannel = supabase.channel(`player-inbox-${toId}`, { config: { broadcast: { self: false } } });
    await new Promise<void>(resolve => {
      inboxChannel.subscribe(status => {
        if (status === 'SUBSCRIBED') resolve();
      });
    });
    await inboxChannel.send({
      type: 'broadcast',
      event: 'invite',
      payload: { battleId, fromId: userId, fromName: name, toId, mode },
    });
    supabase.removeChannel(inboxChannel);
  };

  const cancelInvite = async (toId: string, battleId: string) => {
    const inboxChannel = supabase.channel(`player-inbox-${toId}`, { config: { broadcast: { self: false } } });
    await new Promise<void>(resolve => {
      inboxChannel.subscribe(status => {
        if (status === 'SUBSCRIBED') resolve();
      });
    });
    await inboxChannel.send({ type: 'broadcast', event: 'invite_cancelled', payload: { battleId } });
    supabase.removeChannel(inboxChannel);
  };

  // Sent by the invitee back to the challenger's inbox after they've updated
  // the live_battles row via lib/liveBattle.ts's respondToInvite() (or
  // expireInvite() when the 15s countdown ran out unanswered).
  const sendInviteResponse = async (toId: string, battleId: string, accepted: boolean, expired = false) => {
    const inboxChannel = supabase.channel(`player-inbox-${toId}`, { config: { broadcast: { self: false } } });
    await new Promise<void>(resolve => {
      inboxChannel.subscribe(status => {
        if (status === 'SUBSCRIBED') resolve();
      });
    });
    await inboxChannel.send({ type: 'broadcast', event: 'invite_response', payload: { battleId, accepted, expired } });
    supabase.removeChannel(inboxChannel);
  };

  const clearIncomingInvite = () => setIncomingInvite(null);
  // Returns an unsubscribe function, for use as an effect's cleanup.
  const subscribeInviteResponse = useCallback((listener: (response: InviteResponse) => void) => {
    const listeners = inviteListenersRef.current;
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);

  // Re-reads the lobby's presence state on demand — presence normally updates
  // live via the 'sync' event above, but this gives the UI a manual "Refresh"
  // action for players who want to confirm the list is current right now.
  const refreshPresence = useCallback(() => {
    const lobby = lobbyRef.current;
    if (!lobby) return;
    const state = lobby.presenceState<{ userId: string; inBattle?: boolean }>();
    setOnlinePlayerIds(new Set(Object.keys(state)));
    const inBattleIds = Object.entries(state)
      .filter(([, metas]) => metas.some(m => m.inBattle))
      .map(([id]) => id);
    setPlayersInBattle(new Set(inBattleIds));
  }, []);

  return {
    onlinePlayerIds, playersInBattle, battleResultFlashes, incomingInvite,
    sendInvite, cancelInvite, sendInviteResponse,
    clearIncomingInvite, subscribeInviteResponse,
    setInBattleStatus, sendBattleResultFlash, refreshPresence,
  };
}
