import React from 'react';
import { NBA_TEAMS } from '../data/nbaTeams';

interface PlayerAvatarProps {
  team: string;
  jersey: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  team,
  jersey,
  name,
  size = 'md',
}) => {
  const teamInfo = NBA_TEAMS[team];
  const bg = teamInfo?.primaryColor ?? '#1E293B';
  const accent = teamInfo?.secondaryColor ?? '#EA580C';

  const dimensions =
    size === 'sm'
      ? 'w-9 h-9 text-xs'
      : size === 'lg'
        ? 'w-14 h-14 text-lg'
        : 'w-10 h-10 text-sm';

  return (
    <div
      aria-label={`${name}, number ${jersey}, ${team}`}
      className={`${dimensions} shrink-0 rounded-lg flex flex-col items-center justify-center font-mono font-semibold tabular-nums text-white select-none border border-white/15`}
      style={{
        backgroundColor: bg,
        boxShadow: `inset 0 -2px 0 0 ${accent}`,
      }}
    >
      <span className="leading-none">#{jersey}</span>
      <span className="text-[9px] font-sans font-semibold tracking-wider leading-none mt-0.5 text-white/90">
        {team}
      </span>
    </div>
  );
};
