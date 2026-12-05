/**
 * The moons of each planet: its real sub-entities, in the order the planet window shows them.
 * One source of truth - the orbit draws these, and the window titles its sections from the same list,
 * so a moon can never point at something the window does not hold.
 *
 * The order itself comes from the destination registry (destinations.ts), so the sky, the drawer and
 * the search never disagree. This file holds only which planet owns which moons.
 */
import { ALL_DESTS, moonsFor, type DestUsage } from './destinations';
export const PLANET_MOONS: Record<string, string[]> = {
  providers: ['Health', 'Keys and limits', 'Order', 'Custom providers', 'Usage', 'Network audit', 'Accounts and permissions'],
  agents: ['Agents and skills', 'Ceilings', 'Runs'],
  tools: ['Armory', 'Servers', 'Library', 'Create'],
  projects: ['Projects', 'Goals', 'Contacts and deals', 'Tasks', 'Routines', 'Pull requests'],
  files: ['Drive and the vault', 'Create a file'],
  devices: ['Your machines', 'Telegram'],
  memory: ['Core memory', 'Knowledge', 'Wiki', 'Everything remembered', 'Reply suggestion'],
  governance: ['Waiting for you', 'Accounts and permissions', 'Audit', 'Pull requests'],
};

/** A moon keeps the orbit readable: past this many, the extras gather behind one MORE moon. */
export const MOON_LIMIT = 6;

export function moonsOf(planetId: string, usage: DestUsage = {}): { shown: string[]; more: string[] } {
  const all = moonsFor(planetId, PLANET_MOONS[planetId] ?? [], usage);
  if (all.length <= MOON_LIMIT) return { shown: all, more: [] };
  return { shown: all.slice(0, MOON_LIMIT), more: all.slice(MOON_LIMIT) };
}

/**
 * The third level: the real sections inside a moon. Same registry the drawer and the search read, so a
 * moon's own moons are the places that moon actually holds - never invented to fill the orbit.
 */
export function moonChildren(planetId: string, moon: string): string[] {
  const kids = ALL_DESTS.filter((d) => d.planet === planetId && d.moon === moon).flatMap((d) => (d.children ?? []).map((c) => c.label));
  return [...new Set(kids)];
}
