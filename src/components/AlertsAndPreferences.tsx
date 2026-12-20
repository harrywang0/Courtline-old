import React, { useState } from 'react';
import { Bell, BellRing, Check, LogIn, LogOut, Moon, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import type { User } from 'firebase/auth';
import { NBA_TEAM_LIST } from '../data/nbaTeams';
import type {
  MilestoneAlert,
  NBAPlayer,
  NotificationSettings,
  StatScope,
  UserPreferencesState,
} from '../types/nba';
import { formatAlertTime } from '../utils/liveAlerts';
import type { PushPermissionState } from '../utils/notifications';
import { PlayerAvatar } from './PlayerAvatar';
import { PWAInstallButton } from './PWAInstallButton';

interface AlertsAndPreferencesProps {
  user: User | null;
  authLoading: boolean;
  syncStatus: string;
  preferences: UserPreferencesState;
  alerts: MilestoneAlert[];
  players: NBAPlayer[];
  pushPermission: PushPermissionState;
  onUpdatePreferences: (patch: Partial<UserPreferencesState>) => void;
  onRequestPushPermission: () => Promise<void>;
  onSendTestNotification: () => void;
  onMarkAlertRead: (alertId: string) => void;
  onMarkAllAlertsRead: () => void;
  onRemoveWatchlistPlayer: (playerId: string) => void;
  onSelectPlayer: (player: NBAPlayer) => void;
  onSignIn: () => void;
  onSignOut: () => void;
}

const ALERT_RULES: {
  key: keyof NotificationSettings;
  title: string;
  description: string;
}[] = [
  {
    key: 'notifyCloseGames',
    title: 'Close Game Alerts',
    description: 'Notify when any live game is within 5 points in the 4th quarter.',
  },
  {
    key: 'notifyOvertime',
    title: 'Overtime Thrillers',
    description: 'Notify immediately whenever a matchup heads into overtime.',
  },
  {
    key: 'notifyTripleDoubles',
    title: 'Triple-Double Watch',
    description: 'Notify the moment a player records double figures in 3 categories.',
  },
  {
    key: 'notifyFortyPointGames',
    title: '40+ Point Explosions',
    description: 'Notify when any active player crosses 40 points in a game.',
  },
  {
    key: 'notifyCareerMilestones',
    title: 'Career Milestones',
    description: 'Notify when a player on your watchlist passes a career scoring milestone (10,000 points, then every 5,000).',
  },
  {
    key: 'notifyWatchlistOnly',
    title: 'Watchlist Players Only',
    description: 'Limit player milestone alerts strictly to stars on your watchlist.',
  },
];

export const AlertsAndPreferences: React.FC<AlertsAndPreferencesProps> = ({
  user,
  authLoading,
  syncStatus,
  preferences,
  alerts,
  players,
  pushPermission,
  onUpdatePreferences,
  onRequestPushPermission,
  onSendTestNotification,
  onMarkAlertRead,
  onMarkAllAlertsRead,
  onRemoveWatchlistPlayer,
  onSelectPlayer,
  onSignIn,
  onSignOut,
}) => {
  const [filterUnread, setFilterUnread] = useState(false);

  const watchedPlayers = players.filter((p) => preferences.favoritePlayerIds.includes(p.id));
  const visibleAlerts = filterUnread ? alerts.filter((a) => !a.read) : alerts;
  const unreadCount = alerts.filter((a) => !a.read).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
            Alerts, Watchlist &amp; Preferences
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Configure live milestone push notifications, night-game display settings, and secure cloud sync.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <PWAInstallButton />
          <button
            type="button"
            onClick={onSendTestNotification}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-semibold rounded-lg bg-[#EA580C] text-white hover:bg-[#DC4F08] transition-colors whitespace-nowrap shrink-0"
          >
            <BellRing className="w-4 h-4" aria-hidden="true" />
            Send Test Alert
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Push Notification Rules + Live Milestone Feed */}
        <div className="lg:col-span-7 space-y-6">
          {/* Push Notification Controls */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-white/8">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Push Notification Rules
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Browser push status:{' '}
                  <span className="font-semibold text-slate-900 dark:text-slate-200">
                    {pushPermission === 'granted'
                      ? 'Enabled'
                      : pushPermission === 'denied'
                        ? 'Blocked in browser settings (in-app alerts active)'
                        : pushPermission === 'unsupported'
                          ? 'In-app live banner active'
                          : 'Not yet enabled'}
                  </span>
                </p>
              </div>

              {pushPermission === 'default' && (
                <button
                  type="button"
                  onClick={() => void onRequestPushPermission()}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold rounded-lg border border-[#EA580C] text-[#EA580C] hover:bg-[#EA580C] hover:text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Bell className="w-4 h-4" aria-hidden="true" />
                  Enable Browser Push
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-white/8">
              {ALERT_RULES.map((rule) => {
                const enabled = preferences[rule.key];
                return (
                  <div
                    key={rule.key}
                    className="py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {rule.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {rule.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      aria-label={`Toggle ${rule.title}`}
                      onClick={() => onUpdatePreferences({ [rule.key]: !enabled })}
                      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EA580C] ${
                        enabled ? 'bg-[#EA580C]' : 'bg-slate-300 dark:bg-white/15'
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                          enabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Live Milestone & Game Events Feed */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Milestone &amp; Game Event Feed
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {unreadCount} unread alerts
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFilterUnread((v) => !v)}
                  aria-pressed={filterUnread}
                  className={`min-h-[36px] px-3 text-xs font-semibold rounded-md border transition-colors ${
                    filterUnread
                      ? 'border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]'
                      : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Unread only
                </button>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllAlertsRead}
                    className="min-h-[36px] px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  >
                    Mark all read
                  </button>
                )}
              </div>
            </div>

            {visibleAlerts.length === 0 ? (
              <p className="py-6 text-sm text-slate-500 dark:text-slate-400 text-center">
                All caught up — no unread milestone alerts right now.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/8">
                {visibleAlerts.map((alert) => (
                  <div
                    key={alert.id}
                    className="py-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            !alert.read
                              ? 'text-[#EA580C]'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {alert.team} · {alert.playerName}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">
                          ·
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {formatAlertTime(alert.createdAt)}
                        </span>
                        {alert.demo && (
                          <span className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide bg-amber-500/15 text-amber-700 dark:text-amber-300">
                            Demo
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        {alert.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {alert.detail}
                      </p>
                    </div>

                    {!alert.read && (
                      <button
                        type="button"
                        aria-label={`Mark ${alert.title} as read`}
                        onClick={() => onMarkAlertRead(alert.id)}
                        className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 shrink-0"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Account Sync + Display Preferences + Watchlist */}
        <div className="lg:col-span-5 space-y-6">
          {/* Secure Account & Cloud Sync */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Account &amp; Cloud Sync
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {syncStatus}
                </p>
              </div>
              <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            </div>

            {user ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F14] border border-slate-200/80 dark:border-white/10">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {user.displayName ?? 'Authenticated User'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {user.email ?? 'Google Account Connected'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="min-h-[40px] px-3 text-xs font-semibold rounded-lg border border-slate-200 dark:border-white/15 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/5 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Sign in securely with Google to back up your watched players, saved custom comparisons, night-mode theme, and alert rules across mobile and desktop.
                </p>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={onSignIn}
                  className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold rounded-lg bg-slate-900 dark:bg-white text-white dark:text-[#0B0F14] hover:opacity-90 transition-opacity inline-flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  {authLoading ? 'Connecting...' : 'Sign In with Google'}
                </button>
              </div>
            )}
          </section>

          {/* Personal Display & League Preferences */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Personal Preferences
            </h2>

            <div className="space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                  Interface Theme (Night Game Mode)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ theme: 'dark' })}
                    aria-pressed={preferences.theme === 'dark'}
                    className={`min-h-[44px] px-3 rounded-lg border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                      preferences.theme === 'dark'
                        ? 'border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]'
                        : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Moon className="w-4 h-4" aria-hidden="true" />
                    Dark Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ theme: 'light' })}
                    aria-pressed={preferences.theme === 'light'}
                    className={`min-h-[44px] px-3 rounded-lg border text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors ${
                      preferences.theme === 'light'
                        ? 'border-[#EA580C] bg-[#EA580C]/10 text-[#EA580C]'
                        : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Sun className="w-4 h-4" aria-hidden="true" />
                    Light Mode
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="pref-default-scope"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Default Stat Timeframe
                </label>
                <select
                  id="pref-default-scope"
                  value={preferences.defaultStatScope}
                  onChange={(e) =>
                    onUpdatePreferences({ defaultStatScope: e.target.value as StatScope })
                  }
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
                >
                  <option value="season">Current Season Averages</option>
                  <option value="career">Career Historical Averages</option>
                  <option value="last20">Last 20 Games Form</option>
                  <option value="last10">Last 10 Games Form</option>
                  <option value="live">Tonight&apos;s Live Box Scores</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="pref-fav-team"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Favorite Franchise
                </label>
                <select
                  id="pref-fav-team"
                  value={preferences.favoriteTeam}
                  onChange={(e) => onUpdatePreferences({ favoriteTeam: e.target.value })}
                  className="w-full min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#0B0F14] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-[#EA580C]"
                >
                  <option value="">No favorite selected</option>
                  {NBA_TEAM_LIST.map((t) => (
                    <option key={t.tricode} value={t.tricode}>
                      {t.city} {t.name} ({t.wins}-{t.losses})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </section>

          {/* Watched Players List */}
          <section className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#121821] p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                Player Watchlist
              </h2>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {watchedPlayers.length}/30
              </span>
            </div>

            {watchedPlayers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                Star any NBA player from Live Games or Players Directory to track milestones here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/8">
                {watchedPlayers.map((player) => (
                  <div
                    key={player.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectPlayer(player)}
                      className="flex items-center gap-2.5 min-w-0 text-left flex-1 group"
                    >
                      <PlayerAvatar
                        team={player.team}
                        jersey={player.jersey}
                        name={player.name}
                        headshotUrl={player.headshotUrl}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-[#EA580C] truncate">
                          {player.name}
                        </p>
                        <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {player.team} · {player.seasonStats.ppg.toFixed(1)} PPG · {player.seasonStats.rpg.toFixed(1)} REB · {player.seasonStats.apg.toFixed(1)} AST
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${player.name} from watchlist`}
                      onClick={() => onRemoveWatchlistPlayer(player.id)}
                      className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-500 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
