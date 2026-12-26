import { Vector3 } from 'three';
import type { Stage } from './scene/stage.ts';
import { GLASS_MIDLINE, GLASS_SPAN, TARGET, blindStretch } from './setting.ts';
import { placeMirror } from './optics.ts';
import { MOST_CARS, PANELS, type Findings, type State } from './state.ts';
import { NEXT_CAR_OUT, OTHER_SIZE, type OtherCar } from './traffic.ts';
import {
  GLASS_WIDTH, INSIDE_GLASS, MIRRORS, SEAT_RANGE, SIDES, WIGO, allMirrors, mirrorCentre, type MirrorName, type Side,
} from './wigo.ts';
import {
  briefWords, cm, fineCm, hiddenWords, horizonWords, landmarkWords, metres, seatWords, sightWords, turnWords,
} from './words.ts';

export function find<T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing on the page matches ${selector}`);
  return found;
}

const copyOf = (template: string) => find<HTMLTemplateElement>(template).content.cloneNode(true) as DocumentFragment;

/** Leaves text alone when it is already right, so that a screen reader does not repeat it. */
function say(element: Element, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/* Parts that exist once per mirror or side */

for (const name of MIRRORS) {
  const card = find(`#${name}`);
  card.append(copyOf('#mirror-card'));
  const title = find('h2', card);
  title.id = `${name}-title`;
  title.textContent = `${name[0]!.toUpperCase()}${name.slice(1)} mirror`;
  find('.glass', card).ariaLabel = `Your view of the ${name} mirror. Drag it, or use the arrow keys, to turn it.`;
  find('.checks', card).ariaLabel = `Turn the ${name} mirror`;
  find('.set', card).ariaLabel = `Use recommended setting for the ${name} mirror`;
}
find('#inside .hidden-road').remove(); // It is not there to show what is beside you.
for (const side of SIDES) {
  const answer = find(`.answer[data-side=${side}]`);
  answer.append(copyOf('#answer'));
  find('button', answer).textContent = `Look over my ${side} shoulder`;
}
for (const key of ['back', 'up'] as const) {
  const slider = find<HTMLInputElement>(`#seat-${key}`);
  slider.min = String(-SEAT_RANGE[key]);
  slider.max = String(SEAT_RANGE[key]);
}

export const road = find<HTMLCanvasElement>('#road');
export const closeUps = allMirrors((name) => find<HTMLCanvasElement>(`#${name} .glass`));
export const guidePictures = allMirrors((name) => find<HTMLCanvasElement>(`#guide-${name}`));

/* Keeping the page in step with the state */

export function show(state: State, found: Findings): void {
  const { view, open, move, driving } = state;
  say(find('#drive span'), driving ? 'Pause' : 'Drive');
  find('#drive use').setAttribute('href', driving ? '#pause' : '#play');
  find<HTMLInputElement>(`#view-${view}`).checked = true;
  find<HTMLInputElement>(`#move-${move}`).checked = true;
  road.dataset.view = view;
  road.ariaLabel =
    view === 'seat'
      ? 'View from the driver’s seat. Drag, or use the arrow keys, to look around.'
      : 'View from above. Drag a car to move it, or tap it to change it. Drag the road, or use the arrow keys, to move the map.';
  find('#ahead').hidden = view !== 'seat';
  find('#zoom').hidden = find('#tags').hidden = view !== 'top';
  for (const panel of PANELS) {
    find(`#${panel}`).hidden = panel !== open;
    find(`[aria-controls=${panel}]`).ariaExpanded = String(panel === open);
  }
  for (const name of MIRRORS) showMirror(name, found);
  for (const side of SIDES) showAnswer(side, state, found);
  const { question, unseen } = briefWords(move, found.turns);
  say(find('#ask'), question);
  say(find('#open-turn small'), unseen);
  showSeat(state, found);
  showTraffic(state, found);
}

function showMirror(name: MirrorName, { fixes, hidden }: Findings): void {
  const card = find(`#${name}`);
  const fix = fixes[name];
  card.dataset.set = String(!fix.pan && !fix.tilt);
  const checks = [
    ['landmark', `${fix.pan} 0`, landmarkWords(name, fix)],
    ['horizon', `0 ${fix.tilt}`, horizonWords(fix)],
  ] as const;
  for (const [check, way, words] of checks) {
    const row = find(`[data-check=${check}]`, card);
    row.classList.toggle('good', way === '0 0');
    // Point out which arrow to press.
    for (const arrow of row.querySelectorAll<HTMLElement>('[data-turn]')) {
      arrow.classList.toggle('wanted', arrow.dataset.turn === way);
    }
    say(find('span', row), words);
  }
  if (name !== 'inside') say(find('.hidden-road', card), hiddenWords(hidden[name]));
}

/** The answer for one side: in full, and in short on the button that opens it. */
function showAnswer(side: Side, { move, driving }: State, { turns }: Findings): void {
  const box = find(`.answer[data-side=${side}]`);
  // On the road the answer keeps changing. A screen reader should not read out every one.
  find('.verdict', box).ariaLive = driving ? 'off' : 'polite';
  const { question, answer, why } = turnWords(side, move, turns[side]);
  say(find('h2', box), question);
  const plate = find('.sign', box);
  const brief = find(`#open-turn [data-side=${side}]`);
  const word = { yes: 'Yes', wait: 'Wait', no: 'No' }[answer];
  plate.dataset.answer = find('.sign', brief).dataset.answer = answer;
  say(plate, word);
  say(find('b', brief), word);
  say(find('.why', box), why);
}

function showSeat({ seat }: State, { eye }: Findings): void {
  const words = seatWords(seat);
  for (const key of ['back', 'up'] as const) {
    const slider = find<HTMLInputElement>(`#seat-${key}`);
    slider.value = String(seat[key]);
    slider.setAttribute('aria-valuetext', words[key]);
    say(find(`#seat-${key}-now`), words[key]);
  }
  for (const side of SIDES) say(find(`#to-${side}`), cm(eye.distanceTo(mirrorCentre(side))));
  say(find('#to-ground'), cm(eye.y));
}

/** Each car has a row in the list and a tag in the top view. */
const labels = new Map<number, { row: HTMLElement; tag: HTMLElement }>();

function addLabels({ id, name, colour }: OtherCar): { row: HTMLElement; tag: HTMLElement } {
  const button = (className: string) => {
    const made = document.createElement('button');
    Object.assign(made, { type: 'button', className });
    made.dataset.car = String(id);
    made.append(document.createElement('b'), ' ', document.createElement('span'));
    find('b', made).textContent = name;
    return made;
  };
  const [pick, tag, row] = [button('pick'), button('tag'), document.createElement('li')];
  tag.title = 'Drag the car to move it, or use the arrow keys. Tap it to change its speed or the way it faces.';
  const swatch = document.createElement('i');
  swatch.style.setProperty('--colour', colour);
  pick.prepend(swatch);
  row.append(pick);
  find('#cars').append(row);
  find('#tags').append(tag);
  const made = { row, tag };
  labels.set(id, made);
  return made;
}

function showTraffic({ cars, picked }: State, { sights }: Findings): void {
  for (const [id, { row, tag }] of labels) {
    if (cars.some((car) => car.id === id)) continue;
    row.remove();
    tag.remove();
    labels.delete(id);
  }
  for (const car of cars) {
    const { row, tag } = labels.get(car.id) ?? addLabels(car);
    const places = sights.get(car.id)!;
    for (const label of [row, tag]) {
      label.classList.toggle('unseen', !places.length);
      say(find('span', label), sightWords(places));
    }
    tag.ariaPressed = String(car.id === picked);
  }
  find('#no-cars').hidden = cars.length > 0;
  find<HTMLButtonElement>('#add-car').disabled = cars.length >= MOST_CARS;

  const car = cars.find(({ id }) => id === picked);
  find('#car-list').hidden = Boolean(car);
  find('#car-edit').hidden = !car;
  if (!car) return;
  say(find('#car-name'), car.name);
  say(find('#car-speed-now'), car.speed ? `${car.speed} km/h` : 'Parked');
  find<HTMLInputElement>('#car-speed').value = String(car.speed);
  find<HTMLSelectElement>('#car-facing').value = String(car.heading);
}

/** Puts each name beside its car, on the side away from you. */
export function placeTags({ cars, view }: State, stage: Stage): void {
  if (view !== 'top') return;
  const place = (element: HTMLElement, x: number, z: number, shift: string) => {
    const at = stage.screenAt(new Vector3(x, 1, z));
    element.style.transform = `translate(${at.x}px, ${at.y}px) translate(${shift})`;
  };
  place(find('#you'), 0, 0.6, '-50%, -50%');
  for (const { id, x, z, heading } of cars) {
    const [reach, out] = [heading % 180 ? OTHER_SIZE.length / 2 : OTHER_SIZE.width / 2, Math.abs(x) < 1.2 ? 0 : Math.sign(x)];
    const { tag } = labels.get(id)!;
    if (out) place(tag, x + out * (reach + 0.3), z, out < 0 ? '-100%, -50%' : '0, -50%');
    else place(tag, x, z + OTHER_SIZE.length / 2 + 0.3, '-50%, 0');
  }
}

/** Fills in the instructions for the real car, for the driver's own seat position. */
export function writeGuide({ eye, best, guides }: Findings): void {
  for (const name of MIRRORS) {
    const { top, bottom } = GLASS_MIDLINE[name];
    say(find(`#${name}-horizon`), fineCm((top - bottom) * TARGET[name].horizon));
  }
  for (const side of SIDES) {
    const { inner, outer } = GLASS_SPAN[side];
    say(find(`#${side}-sliver`), fineCm(Math.abs(outer - inner) * TARGET[side].landmark));
    say(find(`#${side}-hidden`), metres(blindStretch(placeMirror(side, best[side]), eye, NEXT_CAR_OUT)));
  }
  // Where the left side of the rear window crosses the middle of the glass.
  const { x, z } = guides.inside[1]!;
  say(find('#inside-gap'), fineCm(-z / x - GLASS_SPAN.inside.inner));
  say(find('#glass-sizes'), `${fineCm(GLASS_WIDTH)} wide outside and ${fineCm(INSIDE_GLASS.width)} wide inside`);
  // UN Regulation 46 wants the road beside the car to show from 4 m behind the driver's eyes.
  say(find('#bottle-back'), metres(eye.z + 4 - WIGO.length / 2));
}
