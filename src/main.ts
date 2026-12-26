import { drive } from './drive.ts';
import { listen } from './input.ts';
import { placeMirror } from './optics.ts';
import { closeUps, find, guidePictures, placeTags, road, show, writeGuide } from './page.ts';
import { Stage, type Picture } from './scene/stage.ts';
import { start, work, type State } from './state.ts';
import { SEAT_RANGE, allMirrors, bothSides, type Seat } from './wigo.ts';

/** The seat is measured in the driver's own car, so it is worth keeping for next time. */
const SEAT_KEY = 'wigo-seat';
function savedSeat(): Seat | null {
  try {
    const seat: Seat = JSON.parse(localStorage.getItem(SEAT_KEY)!);
    return Math.abs(seat.back) <= SEAT_RANGE.back && Math.abs(seat.up) <= SEAT_RANGE.up ? seat : null;
  } catch {
    return null; // Nothing saved, or storage is switched off.
  }
}
function saveSeat(seat: Seat): void {
  try {
    localStorage.setItem(SEAT_KEY, JSON.stringify(seat));
  } catch {
    // The simulator works the same without it.
  }
}

const guide = find<HTMLDialogElement>('#guide');
const state = start(savedSeat() ?? { back: 0, up: 0 });
let found = work(state);
let stage: Stage | undefined;

const picture = (): Picture => ({ ...state, ...found, verdicts: bothSides((side) => found.turns[side].verdict) });

/** Works out what the page should say, and says it. */
function read(): void {
  found = work(state);
  show(state, found);
  if (!guide.open) return;
  writeGuide(found);
  const mirrors = allMirrors((name) => placeMirror(name, found.best[name]));
  stage?.drawCloseUps({ ...picture(), mirrors, cars: [] }, guidePictures);
}

/** While driving, pictures closer together than this are skipped, and the words follow this often, in ms. */
const PACE = { pictures: 10, words: 100 } as const;
/** When the last picture was drawn and when the words were last worked out. */
const last = { picture: 0, words: 0 };
let [waiting, changed] = [false, false];

function draw(now: number): void {
  waiting = false;
  if (state.driving) {
    askForPicture();
    const passed = now - last.picture;
    if (passed < PACE.pictures) return;
    Object.assign(state, drive(state.cars, state, Math.min(passed / 1000, 0.1), state.held));
  }
  last.picture = now;
  if (changed || now - last.words >= PACE.words) {
    changed = false;
    last.words = now;
    read();
  }
  stage?.draw(picture(), closeUps);
  if (stage) placeTags(state, stage);
}

function askForPicture(): void {
  if (waiting) return;
  waiting = true;
  requestAnimationFrame(draw);
}

function change(patch: Partial<State>): void {
  Object.assign(state, patch);
  if (patch.seat) saveSeat(patch.seat);
  changed = true;
  askForPicture();
}

find('#open-guide').addEventListener('click', () => {
  guide.showModal();
  change({ driving: false });
});
find('#close-guide').addEventListener('click', () => guide.close());

read(); // The words first, so that there is something to read while the road loads.
listen({ stage: () => stage!, state, found: () => found, change });
const notice = find('#notice');
try {
  // Building the road holds up the page, so let those words reach the screen before it starts.
  await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
  stage = await Stage.create(road, picture());
  // A small screen starts closer to the car.
  if (road.clientHeight < 500) state.map = { x: 0, z: 6, span: 30 };
  draw(performance.now());
  notice.hidden = true;
  new ResizeObserver(() => change({})).observe(road);
  document.fonts.ready.then(() => change({}));
  // A phone may take the graphics memory back while the page is out of sight.
  road.addEventListener('webglcontextrestored', () => change({}));
} catch (error) {
  console.error(error);
  notice.textContent = 'The 3D view could not start. Turn on hardware acceleration in your browser, or try another one.';
}
document.body.dataset.ready = '';
