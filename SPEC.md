# Spec: Car Aid

## Objective

Let the driver of a Toyota Wigo work out the best setting for the mirrors on a computer, then copy it to
the real car. The driver can:

1. Sit in the driver's seat in 3D, look around, and see both side mirrors and the inside mirror reflect
   the scene.
2. Drive straight on along a street with traffic, and watch the mirrors work.
3. Switch to a top view and move, turn, add or remove other cars.
4. Adjust each mirror by hand (drag the glass, buttons, or arrow keys).
5. See which way each mirror still has to turn, jump to the recommended setting, and get steps for the
   real car that describe what should be visible in the glass.
6. Ask "can I turn left / right?" for the current mirrors and traffic.

## Assumptions

- Left-hand drive, right-hand traffic (the Wigo is sold in the Philippines).
- "Turn" can mean a corner or a lane change, so the driver picks which.
- The inside mirror is flat, because spec sheets list a manual day/night mirror for the Wigo.
- Not published for the Wigo, so estimated: eye position, mirror positions, glass sizes, curvature of the
  side mirrors, opening of the rear window. The recommendation is defined by what is seen in the glass,
  so it survives small errors in these.

## The recommended setting

Side mirrors:

| Check | Source |
|---|---|
| Your own car fills only the inner 15% of the glass, so there is a reference but little is wasted | VicRoads: just see the edge of your own car |
| The horizon shows, as low in the glass as the next check allows: 30% down on the left, 15% on the right | Our choice; no source gives a height |
| The road shows in a 1 m strip beside the car from 4 m behind your eyes, and a 4 m strip from 20 m | UN Regulation 46, 15.2.4.3 |

Inside mirror:

| Check | Source |
|---|---|
| The rear window is in the middle, with the same gap on both sides | AutoDeal: frame the rear window in the centre of the mirror |
| The horizon is 30% down, which puts the top of the rear window along the top of the glass | Our choice; it shows the most road |
| The road shows in a 20 m strip from 60 m behind your eyes to the horizon | UN Regulation 46, 15.2.4.1 |

Some advice (the "SAE" method) is to turn the mirrors out until none of your own car shows. That hides
less of the next lane but leaves no reference, and one still has to look over the shoulder.

## Driving

- You go straight on at 30 km/h. Your car stays at the origin and the street comes past it.
- The street is a 162 m loop: a crossing, then a block of houses. The other cars go round with it, so a
  car that gets 66 m ahead of you comes back from 96 m behind, and the other way round.
- The others keep to their lane and their speed, leave 2 m plus one second of road in front of them, and
  wait at a side street until the road is clear. You brake for a car in front too.
- On the road the question is whether you can change lane. "Turn a corner" takes you back to the crossing.
- Opening the steps for the real car pauses the drive.

## What is open

- The road comes first. The controls of a mirror, the reasons behind "can I turn?", and the other cars open
  when you press their button: one at a time, from the driver's seat and in the top view.
- The button of a mirror also makes you look at it. The inside mirror opens in the same place as the reasons,
  in the middle.
- On the map, a press on a car opens its controls. Dragging it only moves it, so a mirror can stay open while
  you watch what it shows.
- The short answer is always there, on the road: yes, wait or no for each side, and a warning when no mirror
  shows a car on that side.

## Tech stack and commands

TypeScript (strict), three.js, Vite, Vitest. No framework.

```
npm run dev         start the simulator
npm test            unit tests
npm run typecheck   types only
npm run build       one self-contained file: dist/index.html (opens with a double-click)
```

## Structure

```
src/wigo.ts           dimensions and positions, with where each number comes from
src/mirror-shape.ts   glass and housing outline
src/body.ts           shape of the car bodies
src/optics.ts         reflection off a flat or convex mirror
src/setting.ts        how a mirror is set, and the recommended setting
src/traffic.ts        what the driver can see, and whether a turn is clear
src/drive.ts          where everyone is a moment later, while you drive
src/state.ts          everything the driver can change, and what follows from it
src/remember.ts       keeps the last answer of slow work
src/words.ts          everything the page says that depends on the state
src/scene/            three.js: world, cars, cabin, mirrors, drawing on the road
src/page.ts           shows the state on the page
src/input.ts          turns pointer, touch and keyboard into changes of the state
src/main.ts           ties these together
tests/                unit tests for everything above src/scene/
```

Everything that decides an answer lives in the files above `src/scene/`. They do not touch the page or
WebGL, and are tested.

## Boundaries

- Always: the picture in the mirror and the advice use the same geometry.
- Always: when a car is in a blind spot, say so, and tell the driver to look over their shoulder.
- Never: present an estimated dimension as a published one.

## Success criteria

- [x] All mirrors show a correct live reflection; a point drawn in the glass matches the calculated position.
- [x] Dragging, buttons and arrow keys all adjust the mirrors.
- [x] "Use recommended" passes every check above, for every seat position the sliders allow.
- [x] Other cars can be moved, turned, added and removed in the top view, and the mirrors update live.
- [x] A car beside you gives "no"; an empty road gives "yes"; a car no mirror shows is called out.
- [x] Nothing opens until you ask for it, and one press opens or closes a mirror, the reasons or the
      other cars.
- [x] While you drive, a car that passes shows in the inside mirror, then a side mirror, then the window, and
      the moment it is in none of them is called out.
- [x] In 40 random streets, driven for 90 seconds each, no two cars ever touch.
- [x] Driving stays at 60 pictures a second on the laptop it was made on, also with its processor slowed
      down four times at the size of a phone.
- [x] Usable on a phone-sized touch screen, because the real adjustment happens in the car.
- [ ] Tried in the real car.
