import type { Correction } from './setting.ts';
import type { Turn } from './state.ts';
import { OTHER_SIZE, type Move, type OtherCar, type Sight } from './traffic.ts';
import { MIRRORS, SIDES, sign, type MirrorName, type Seat, type Side } from './wigo.ts';

/* Everything the page says that depends on the state. */

export const cm = (metres: number) => `${Math.round(metres * 100)} cm`;
/** For small distances on the glass, where a millimetre counts. */
export const fineCm = (metres: number) => `${(metres * 100).toFixed(1)} cm`;
export const metres = (value: number) => `${value.toFixed(1)} m`;

/** What to do about each reading. The lines are the target lines drawn on the glass. */
export function landmarkWords(name: MirrorName, { pan }: Correction): string {
  if (name === 'inside') {
    if (!pan) return 'Good: the rear window is in the middle.';
    return `Turn it ${pan === 1 ? 'right' : 'left'} until the rear window fits between the lines.`;
  }
  if (!pan) return 'Good: a sliver of your own car shows.';
  return `Turn it ${pan === sign(name) ? 'out' : 'in'} until your car’s edge meets the upright yellow line.`;
}

export function horizonWords({ tilt }: Correction): string {
  if (!tilt) return 'Good: the horizon is at the best height.';
  return `Tip it ${tilt === 1 ? 'up' : 'down'} until the horizon meets the level yellow line.`;
}

/** How much of the next lane beside you goes unseen. */
export function hiddenWords(stretch: number): string {
  if (stretch === Infinity) return 'Hidden beside you: the whole next lane.';
  return `Hidden beside you: ${metres(stretch)}, ${stretch >= OTHER_SIZE.length ? 'a whole' : 'part of a'} car.`;
}

const the = ({ name }: OtherCar) => `the ${name.toLowerCase()}`;

export function turnWords(side: Side, move: Move, { verdict, car, sight, showsIfSet }: Turn) {
  const question = move === 'corner' ? `Can I turn ${side}?` : `Can I move ${side}?`;
  const { answer } = verdict;
  if (!car) return { question, answer, why: 'Nothing is in the way.' };
  if (answer === 'yes') {
    return { question, answer, why: `The way is clear, but no mirror shows ${the(car)}.` };
  }
  const reason = answer === 'no' ? `You would hit ${the(car)}.` : `T${the(car).slice(1)} would have to brake for you.`;
  return { question, answer, why: `${reason} ${whereToLook(sight, showsIfSet)}` };
}

function whereToLook(sight: Sight | null, showsIfSet: boolean): string {
  if (sight === 'window') return 'You can see it through the window.';
  if (sight) return `Your ${sight} mirror shows it.`;
  return `No mirror shows it${showsIfSet ? '. The recommended setting would.' : ', even at the recommended setting.'}`;
}

/** What goes with the answers in short: the question, and a warning of what no mirror shows. */
export function briefWords(move: Move, turns: Record<Side, Turn>): { question: string; unseen: string } {
  const sides = SIDES.filter((side) => turns[side].car && !turns[side].sight);
  return {
    question: move === 'corner' ? 'Can I turn?' : 'Can I change lane?',
    unseen: ['', `Hidden car on the ${sides[0]}`, 'Hidden cars on both sides'][sides.length]!,
  };
}

/** Where a car can be seen, for its label. */
export function sightWords(sights: Sight[]): string {
  if (!sights.length) return 'Hidden';
  if (sights.includes('window')) return 'In your window';
  if (sights.length === MIRRORS.length) return 'All mirrors';
  const names = sights.join(' + ');
  return `${names[0]!.toUpperCase()}${names.slice(1)} mirror`;
}

export function seatWords({ back, up }: Seat): { back: string; up: string } {
  const off = (value: number, more: string, less: string) =>
    Math.abs(value) < 0.005 ? 'Standard' : `${cm(Math.abs(value))} ${value > 0 ? more : less}`;
  return { back: off(back, 'further back', 'further forward'), up: off(up, 'higher', 'lower') };
}
