import { MathUtils } from 'three';
import { AREA } from './drive.ts';
import { clampAim } from './optics.ts';
import { closeUps, find, road } from './page.ts';
import type { Stage, View } from './scene/stage.ts';
import { PANELS, WAITING, addCar, makeRoom, type Findings, type State } from './state.ts';
import { fits, gapTo, type Move, type OtherCar } from './traffic.ts';
import { MIRRORS, SIDES, mirrorCentre, type MirrorName } from './wigo.ts';

export interface Simulator {
  /** The 3D view. Only asked for when the pointer is on it, so once it has loaded. */
  stage: () => Stage;
  state: State;
  /** What was worked out for the picture on screen. */
  found: () => Findings;
  /** Changes the state and draws it. */
  change: (patch: Partial<State>) => void;
}

/**
 * How wide the close-up of a mirror is, in degrees of your view, and how far the glass has to turn to move
 * what it shows by one degree, so that the picture stays under the finger. Flat glass doubles every turn.
 */
const CLOSE_UP = { left: 18, right: 18, inside: 30 } as const;
const TURN_PER_DEGREE = { left: 1.1, right: 1.1, inside: 0.5 } as const;
/** Degrees the glass turns per second while an arrow is held, and per press of a key. */
const TURN_SPEED = 5;
const KEY_TURN = 0.4;

const LOOK_LIMIT = { yaw: 155, up: 25, down: -40 } as const;
/** How far below each mirror to look, so that the inside one hangs clear of its controls. */
const BELOW = { left: 0, right: 0, inside: 9 } as const;
/** Over the shoulder, through the window behind the door pillar. */
const SHOULDER = { left: -150, right: 122 } as const;
/** How many metres the map can show from front to back. */
const SPAN = { least: 10, most: 90 } as const;
/** A press this many pixels from a car still takes hold of it. */
const NEAR = 16;
/** A press that moves fewer pixels than this is a tap: a finger is never quite still. */
const TAP = 8;

const ARROWS: Record<string, readonly [x: number, y: number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
};

type Follow = (dx: number, dy: number, event: PointerEvent) => void;

/** Follows a pointer from press to release. `begin` says what each move does, or nothing to let it go. */
function onDrag(target: HTMLElement, begin: (event: PointerEvent) => Follow | undefined, end?: (event: PointerEvent) => void): void {
  target.addEventListener('pointerdown', (down) => {
    const follow = down.button === 0 ? begin(down) : undefined;
    if (!follow) return;
    const grabbed = down.target as Element;
    const watch = new AbortController();
    let last = down;
    grabbed.setPointerCapture(down.pointerId);
    const move = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      follow(event.clientX - last.clientX, event.clientY - last.clientY, event);
      last = event;
    };
    const stop = (event: PointerEvent) => {
      if (event.pointerId !== down.pointerId) return;
      watch.abort();
      end?.(event);
    };
    target.addEventListener('pointermove', move, watch);
    target.addEventListener('pointerup', stop, watch);
    target.addEventListener('pointercancel', stop, watch);
  });
}

/** Runs `act` while a button is held, with the seconds since the last time. */
function onHold(button: HTMLElement, act: (seconds: number) => void): void {
  onDrag(button, () => {
    act(KEY_TURN / TURN_SPEED);
    let [last, holding] = [performance.now() + 250, true];
    const again = (now: number) => {
      if (!holding) return;
      if (now > last) {
        act((now - last) / 1000);
        last = now;
      }
      requestAnimationFrame(again);
    };
    requestAnimationFrame(again);
    button.addEventListener('lostpointercapture', () => (holding = false), { once: true });
    return () => {};
  });
  // A click without a pointer comes from the keyboard or a screen reader.
  button.addEventListener('click', (event) => event.detail === 0 && act(KEY_TURN / TURN_SPEED));
}

/** Drawing happens in the next frame; this runs right after it. Used to move the focus out of what was hidden. */
const afterDraw = (act: () => void) => requestAnimationFrame(act);

const carOf = (event: Event) => {
  const holder = (event.target as Element).closest<HTMLElement>('[data-car]');
  return holder ? Number(holder.dataset.car) : undefined;
};

export function listen({ stage, state, found, change }: Simulator): void {

  /* Mirrors */

  const turnGlass = (name: MirrorName, pan: number, tilt: number) => {
    const aim = clampAim({ pan: state.aim[name].pan + pan, tilt: state.aim[name].tilt + tilt });
    change({ aim: { ...state.aim, [name]: aim } });
  };
  /** The picture follows the finger, so the view goes the other way. */
  const dragGlass = (name: MirrorName, degreesPerPixel: number): Follow => {
    const turn = degreesPerPixel * TURN_PER_DEGREE[name];
    return (dx, dy) => turnGlass(name, -dx * turn, dy * turn);
  };

  for (const name of MIRRORS) {
    const card = find(`#${name}`);
    const glass = closeUps[name];
    onDrag(glass, () => dragGlass(name, CLOSE_UP[name] / glass.clientWidth));
    for (const button of card.querySelectorAll<HTMLElement>('[data-turn]')) {
      const [pan, tilt] = button.dataset.turn!.split(' ').map(Number) as [number, number];
      onHold(button, (seconds) => turnGlass(name, pan * TURN_SPEED * seconds, tilt * TURN_SPEED * seconds));
    }
    card.addEventListener('keydown', (event) => {
      const arrow = ARROWS[event.key];
      if (!arrow) return;
      event.preventDefault();
      turnGlass(name, arrow[0] * KEY_TURN, arrow[1] * KEY_TURN);
    });
    find('.set', card).addEventListener('click', () => {
      change({ aim: { ...state.aim, [name]: found().best[name] } });
    });
  }

  /* Looking around */

  const look = (yaw: number, pitch: number) =>
    change({
      look: {
        yaw: MathUtils.clamp(yaw, -LOOK_LIMIT.yaw, LOOK_LIMIT.yaw),
        pitch: MathUtils.clamp(pitch, LOOK_LIMIT.down, LOOK_LIMIT.up),
      },
    });

  let glance = 0;
  /** Turns the driver's head, unless something else moves it first. */
  const turnHead = (yaw: number, pitch: number) => {
    const from = { ...state.look };
    const [turn, began] = [++glance, performance.now()];
    const time = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 350;
    change({ view: 'seat' });
    const step = (now: number) => {
      if (turn !== glance) return;
      const t = MathUtils.smoothstep(now - began, 0, time);
      look(MathUtils.lerp(from.yaw, yaw, t), MathUtils.lerp(from.pitch, pitch, t));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const turnHeadTo = (name: MirrorName) => {
    const way = mirrorCentre(name).sub(found().eye).normalize();
    turnHead(MathUtils.radToDeg(Math.atan2(way.x, -way.z)), MathUtils.radToDeg(Math.asin(way.y)) - BELOW[name]);
  };

  const openMirror = () => MIRRORS.find((name) => name === state.open);
  for (const panel of PANELS) {
    find(`[aria-controls=${panel}]`).addEventListener('click', () => {
      change({ open: state.open === panel ? null : panel, picked: null });
      const mirror = openMirror();
      if (mirror && state.view === 'seat') turnHeadTo(mirror);
    });
  }
  find('#ahead').addEventListener('click', () => {
    if (openMirror()) change({ open: null });
    turnHead(0, -7);
  });
  for (const side of SIDES) {
    const button = find(`.answer[data-side=${side}] button`);
    button.addEventListener('click', () => {
      turnHead(SHOULDER[side], -8);
      find('#scene').scrollIntoView({ block: 'nearest' });
    });
  }

  /* Other cars */

  const updateCar = (id: number, patch: Partial<OtherCar>) =>
    change({ cars: state.cars.map((car) => (car.id === id ? { ...car, ...patch } : car)) });

  const moveCar = (id: number, x: number, z: number) => {
    const car = state.cars.find((other) => other.id === id)!;
    const place = { x: MathUtils.clamp(x, -AREA.x, AREA.x), z: MathUtils.clamp(z, AREA.front, AREA.back) };
    if (fits({ ...car, ...place }, state.cars)) updateCar(id, place);
  };

  /** The car under a finger that has not moved yet. Letting go of it there opens its controls. */
  let tapped: number | null = null;
  const dragCar = (id: number, down: PointerEvent): Follow => {
    const { x, z } = state.cars.find((car) => car.id === id)!;
    const grabbed = stage().roadAt(down.clientX, down.clientY);
    tapped = id;
    change({ held: id });
    return (_dx, _dy, event) => {
      if (tapped !== null && Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < TAP) return;
      tapped = null;
      const now = stage().roadAt(event.clientX, event.clientY);
      moveCar(id, x + now.x - grabbed.x, z + now.z - grabbed.z);
    };
  };

  /** Opens a car's controls, with the map in sight. */
  const openCar = (picked: number, cars = state.cars) => {
    change({ cars, picked, view: 'top', open: 'traffic' });
    afterDraw(() => {
      find('#car-back').focus({ preventScroll: true });
      for (const part of ['#scene', '#traffic']) find(part).scrollIntoView({ block: 'nearest' });
    });
  };

  const tags = find('#tags');
  tags.addEventListener('click', (event) => event.detail === 0 && openCar(carOf(event)!));
  tags.addEventListener('keydown', (event) => {
    const [id, arrow] = [carOf(event), ARROWS[event.key]];
    if (id === undefined || !arrow) return;
    event.preventDefault();
    const step = event.shiftKey ? 1 : 0.25;
    const car = state.cars.find((other) => other.id === id)!;
    moveCar(id, car.x + arrow[0] * step, car.z - arrow[1] * step);
  });

  find('#cars').addEventListener('click', (event) => {
    const id = carOf(event);
    if (id !== undefined) openCar(id);
  });
  find('#car-back').addEventListener('click', () => {
    const id = state.picked;
    change({ picked: null });
    afterDraw(() => find(`.pick[data-car="${id}"]`).focus());
  });
  find('#car-remove').addEventListener('click', () => {
    change({ cars: state.cars.filter((car) => car.id !== state.picked), picked: null });
    afterDraw(() => find('#add-car').focus());
  });
  find('#add-car').addEventListener('click', () => {
    const car = addCar(state.cars);
    if (car) openCar(car.id, [...state.cars, car]);
  });
  find<HTMLInputElement>('#car-speed').addEventListener('input', (event) => {
    updateCar(state.picked!, { speed: Number((event.target as HTMLInputElement).value) });
  });
  find<HTMLSelectElement>('#car-facing').addEventListener('change', (event) => {
    const car = state.cars.find(({ id }) => id === state.picked)!;
    // A car across the lane needs more room than one along it.
    updateCar(car.id, makeRoom({ ...car, heading: Number((event.target as HTMLSelectElement).value) }, state.cars));
  });

  /* The big picture */

  const setMap = (x: number, z: number, span: number) =>
    change({
      map: { x: MathUtils.clamp(x, -AREA.x, AREA.x), z: MathUtils.clamp(z, AREA.front, AREA.back), span },
    });
  const pan = (dx: number, dy: number) => {
    const { x, z, span } = state.map;
    const metres = span / road.clientHeight;
    setMap(x - dx * metres, z - dy * metres, span);
  };
  /** Zooms around a spot on the page, or else around the middle of the map. */
  const zoom = (factor: number, spot?: { clientX: number; clientY: number }) => {
    const { x, z, span } = state.map;
    const next = MathUtils.clamp(span * factor, SPAN.least, SPAN.most);
    const { left, top, width, height } = road.getBoundingClientRect();
    const [dx, dy] = spot ? [spot.clientX - left - width / 2, spot.clientY - top - height / 2] : [0, 0];
    const metres = (span - next) / height;
    setMap(x + dx * metres, z + dy * metres, next);
  };

  const fingers = new Map<number, PointerEvent>();
  /** How far apart two fingers are, and the spot between them. */
  const pinch = () => {
    const [a, b] = [...fingers.values()];
    if (!a || !b) return null;
    return {
      apart: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
      spot: { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 },
    };
  };
  /** The car under the pointer, by its name or by its place on the road. */
  const carUnder = (event: PointerEvent) => {
    const at = stage().roadAt(event.clientX, event.clientY);
    const pixels = road.clientHeight / state.map.span;
    const [nearest] = state.cars
      .map((car) => ({ id: car.id, gap: gapTo(car, at) * pixels }))
      .filter(({ gap }) => gap < NEAR)
      .sort((a, b) => a.gap - b.gap);
    return carOf(event) ?? nearest?.id;
  };
  const onMap = (down: PointerEvent): Follow => {
    fingers.set(down.pointerId, down);
    tapped = null; // Two fingers are not a tap.
    const id = fingers.size === 1 ? carUnder(down) : undefined;
    let follow: Follow = id === undefined ? pan : dragCar(id, down);
    return (dx, dy, event) => {
      const before = pinch();
      fingers.set(event.pointerId, event);
      const after = pinch();
      if (!before || !after) return follow(dx, dy, event);
      follow = pan; // A car under the first finger is let go.
      if (state.held !== null) change({ held: null });
      pan(dx / 2, dy / 2);
      zoom(before.apart / after.apart, after.spot);
    };
  };
  const letGo = ({ pointerId, type }: PointerEvent) => {
    fingers.delete(pointerId);
    if (state.held !== null) change({ held: null });
    // The phone can end a press too, for a call or a swipe of its own. That is not a tap.
    if (tapped !== null && type === 'pointerup') openCar(tapped);
    tapped = null;
  };
  onDrag(tags, onMap, letGo);
  onDrag(
    road,
    (down) => {
      glance++;
      if (state.view === 'top') return onMap(down);
      const degrees = 60 / road.clientHeight;
      const name = stage().mirrorAt(down.clientX, down.clientY);
      if (name) return dragGlass(name, degrees);
      return (dx, dy) => look(state.look.yaw - dx * degrees, state.look.pitch + dy * degrees);
    },
    letGo,
  );
  road.addEventListener('keydown', (event) => {
    const arrow = ARROWS[event.key];
    if (!arrow) return;
    event.preventDefault();
    if (state.view === 'seat') look(state.look.yaw + arrow[0] * 4, state.look.pitch + arrow[1] * 3);
    else pan(-arrow[0] * 40, arrow[1] * 40);
  });
  find('#scene').addEventListener(
    'wheel',
    (event) => {
      // On a page that scrolls, a plain wheel should scroll it; pinching a trackpad comes with ctrlKey.
      const page = document.documentElement;
      if (state.view !== 'top' || (!event.ctrlKey && page.scrollHeight > page.clientHeight)) return;
      event.preventDefault();
      zoom(Math.exp(event.deltaY * (event.ctrlKey ? 0.01 : 0.002)), event);
    },
    { passive: false },
  );
  for (const button of document.querySelectorAll<HTMLElement>('[data-zoom]')) {
    button.addEventListener('click', () => zoom(Number(button.dataset.zoom)));
  }

  find('#view').addEventListener('change', (event) => change({ view: (event.target as HTMLInputElement).value as View }));
  // Driving takes you away from the crossing, and turning a corner takes you back to it.
  find('#drive').addEventListener('click', () => {
    change(state.driving ? { driving: false } : { driving: true, move: 'lane' });
  });
  find('#move').addEventListener('change', (event) => {
    const move = (event.target as HTMLInputElement).value as Move;
    change(move === 'corner' ? WAITING : { move });
  });
  for (const key of ['back', 'up'] as const) {
    find<HTMLInputElement>(`#seat-${key}`).addEventListener('input', (event) => {
      change({ seat: { ...state.seat, [key]: Number((event.target as HTMLInputElement).value) } });
    });
  }
}
