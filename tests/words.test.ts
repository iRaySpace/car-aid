import { describe, expect, it } from 'vitest';
import type { Turn } from '../src/state.ts';
import type { OtherCar } from '../src/traffic.ts';
import { MIRRORS } from '../src/wigo.ts';
import { briefWords, hiddenWords, horizonWords, landmarkWords, seatWords, sightWords, turnWords } from '../src/words.ts';

const car: OtherCar = { id: 0, name: 'Red car', colour: '#c00', x: 3, z: 4, heading: 0, speed: 30 };
const turn = (answer: Turn['verdict']['answer'], sight: Turn['sight'], showsIfSet = true): Turn => ({
  verdict: { answer, car: answer === 'yes' ? null : car, after: 1 },
  car,
  sight,
  showsIfSet,
});

describe('the answer about a turn', () => {
  it.each([
    [{ ...turn('yes', null), car: null }, 'Nothing is in the way.'],
    [turn('yes', null), 'The way is clear, but no mirror shows the red car.'],
    [turn('wait', 'right'), 'The red car would have to brake for you. Your right mirror shows it.'],
    [turn('wait', 'inside'), 'The red car would have to brake for you. Your inside mirror shows it.'],
    [turn('no', 'window'), 'You would hit the red car. You can see it through the window.'],
    [turn('no', null), 'You would hit the red car. No mirror shows it. The recommended setting would.'],
    [turn('no', null, false), 'You would hit the red car. No mirror shows it, even at the recommended setting.'],
  ])('%#: says why', (given, why) => {
    expect(turnWords('right', 'corner', given)).toEqual({ question: 'Can I turn right?', answer: given.verdict.answer, why });
  });

  it('asks about moving over when changing lane', () => {
    expect(turnWords('left', 'lane', turn('yes', null)).question).toBe('Can I move left?');
  });
});

describe('the answer in short', () => {
  const clear: Turn = { ...turn('yes', null), car: null };

  it('asks about what you want to do', () => {
    expect(briefWords('corner', { left: clear, right: clear }).question).toBe('Can I turn?');
    expect(briefWords('lane', { left: clear, right: clear }).question).toBe('Can I change lane?');
  });

  it.each([
    ['', { left: clear, right: clear }],
    ['', { left: turn('no', 'left'), right: turn('wait', 'window') }],
    ['Hidden car on the left', { left: turn('no', null), right: clear }],
    ['Hidden car on the right', { left: turn('wait', 'inside'), right: turn('yes', null) }],
    ['Hidden cars on both sides', { left: turn('no', null), right: turn('wait', null, false) }],
  ])('warns of what no mirror shows, even with the way clear: "%s"', (unseen, turns) => {
    expect(briefWords('corner', turns).unseen).toBe(unseen);
  });
});

it('says which way to turn the glass, and how far', () => {
  expect(landmarkWords('left', { pan: -1, tilt: 0 })).toBe('Turn it out until your car’s edge meets the upright yellow line.');
  expect(landmarkWords('left', { pan: 1, tilt: 0 })).toMatch(/^Turn it in until/);
  expect(landmarkWords('right', { pan: 1, tilt: 0 })).toMatch(/^Turn it out until/);
  expect(landmarkWords('right', { pan: -1, tilt: 0 })).toMatch(/^Turn it in until/);
  expect(landmarkWords('inside', { pan: 1, tilt: 0 })).toMatch(/^Turn it right until the rear window fits/);
  expect(landmarkWords('inside', { pan: -1, tilt: 0 })).toMatch(/^Turn it left until/);
  expect(horizonWords({ pan: 0, tilt: 1 })).toBe('Tip it up until the horizon meets the level yellow line.');
  expect(horizonWords({ pan: 0, tilt: -1 })).toMatch(/^Tip it down until/);
  for (const name of MIRRORS) expect(landmarkWords(name, { pan: 0, tilt: 0 })).toMatch(/^Good/);
  expect(horizonWords({ pan: 0, tilt: 0 })).toMatch(/^Good/);
});

it('names every mirror that shows a car', () => {
  expect(sightWords([])).toBe('Hidden');
  expect(sightWords(['window'])).toBe('In your window');
  expect(sightWords(['left'])).toBe('Left mirror');
  expect(sightWords(['right', 'inside'])).toBe('Right + inside mirror');
  expect(sightWords(['left', 'right', 'inside'])).toBe('All mirrors');
});

it('compares what is hidden with a car', () => {
  expect(hiddenWords(3.42)).toBe('Hidden beside you: 3.4 m, part of a car.');
  expect(hiddenWords(8.3)).toBe('Hidden beside you: 8.3 m, a whole car.');
  expect(hiddenWords(Infinity)).toBe('Hidden beside you: the whole next lane.');
});

it('describes the seat', () => {
  expect(seatWords({ back: 0, up: 0 })).toEqual({ back: 'Standard', up: 'Standard' });
  expect(seatWords({ back: -0.05, up: 0.03 })).toEqual({ back: '5 cm further forward', up: '3 cm higher' });
});
