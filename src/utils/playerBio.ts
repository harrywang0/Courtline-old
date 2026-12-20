import type { NBAPlayer } from '../types/nba';

/**
 * The bio pieces shown under a player's name. Details that are not known (an age, height or weight the
 * data source did not supply) are left out instead of being filled with a made-up value.
 */
export function playerBioParts(
  player: Pick<NBAPlayer, 'position' | 'jersey' | 'age' | 'height' | 'weight'>,
  options: { includeBody?: boolean } = {}
): string[] {
  const parts: string[] = [player.position, `#${player.jersey}`];
  if (player.age > 0) parts.push(`Age ${player.age}`);
  if (options.includeBody) {
    if (player.height.trim()) parts.push(player.height.trim());
    if (player.weight > 0) parts.push(`${player.weight} lbs`);
  }
  return parts;
}
