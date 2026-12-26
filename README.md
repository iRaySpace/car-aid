# Car Aid

Find the best setting for the mirrors of a Toyota Wigo on a screen, watch them work while you drive, then
copy that setting to the real car.

## Run it

```
npm install
npm run dev
```

`npm run build` makes `dist/index.html`, one file that opens with a double-click.

## Use it

1. **Driver's seat**: drag the view to look around. **Left**, **Inside** and **Right mirror** look at a
   mirror and open its controls. The same button closes them again, and so does **Ahead**. Turn the mirror
   by dragging its glass, with its arrows, or with the arrow keys, until what it shows meets the yellow
   lines: the horizon in all three, with your car's edge in the side mirrors and the rear window in the
   inside one. **Use recommended** does it for you.
2. **Drive**: go straight on at 30 km/h and watch the traffic pass through the mirrors, the blind spots
   and your window. Pause whenever you like, to look around or to turn a mirror.
3. **Top view**: drag other cars to where you want them, also while you drive. Press one to change its
   speed or the way it faces. **Other cars** lists them all, and adds new ones. Blue is the road your
   mirrors show; red is what they miss. The mirror buttons work here too.
4. **Can I turn?**, the small sign at the bottom of the road, answers for the traffic around you and warns
   of a car that no mirror shows. Press it for the reasons, or to look over your shoulder. On the road it
   is about changing lane.
5. **Do it in my car**: match the simulator to your own seat with a tape measure, then make the real
   mirrors look like the pictures.

## What is known and what is not

| | |
|---|---|
| Length, width, height, wheelbase | Published |
| The inside mirror has a manual day/night lever | Published; mirrors like that have flat glass |
| Shape of the side mirrors and their glass | Traced from a photo of a real one |
| Size (16.5 cm wide) and curvature (1.2 m radius) of the side mirrors' glass | Estimated |
| Size (24.5 by 6 cm) of the inside mirror, and the opening of the rear window | Estimated |
| Where the mirrors and your eyes are | Estimated; the seat sliders correct for your own position |
| Your corners (6 m right, 10 m left, at 12 km/h) and lane changes (3 s at 30 km/h) | Assumed |
| Other drivers keep to their lane and their speed, and brake for a car in front | Assumed |
| A car counts as seen once a tenth of the sides facing you shows; less is easy to miss | Assumed |

The setting is defined by what you see in the glass, so an error in an estimate changes the
centimetres a little, not the method. Mirrors never show everything: look over your shoulder before
you move.

How the recommendation is worked out, and how the code is laid out: [SPEC.md](SPEC.md).
