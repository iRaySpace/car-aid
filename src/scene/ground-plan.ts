import {
  CanvasTexture, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, type Vector3,
} from 'three';
import { footprint, outlook, type Mirror } from '../optics.ts';
import { remember } from '../remember.ts';
import { LANE_WIDTH, drivePath, type Move, type Verdict } from '../traffic.ts';
import { MIRRORS, SIDES, WIGO, allMirrors, sign, type MirrorName, type Side } from '../wigo.ts';

/** The stretch of road the drawing covers, in metres. */
const AREA = { left: -15, right: 15, front: -30, back: 44 };
const SCALE = 36;

/** A car shows if any of it does, so the coverage is everything seen at these heights together. */
const CAR_HEIGHTS = [0.3, 0.6, 0.9, 1.2];

const COLOUR = { seen: '#1f7ae0', hidden: '#d7263d', yes: '#12a150', wait: '#e07a00', no: '#d7263d' } as const;

type Answer = Verdict['answer'];

/** The top view's drawing on the road: what the mirrors cover, what nothing covers, and where a turn goes. */
export class GroundPlan {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly #ink: CanvasRenderingContext2D;
  readonly #texture: CanvasTexture;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = (AREA.right - AREA.left) * SCALE;
    canvas.height = (AREA.back - AREA.front) * SCALE;
    this.#ink = canvas.getContext('2d')!;
    this.#ink.setTransform(SCALE, 0, 0, SCALE, -AREA.left * SCALE, -AREA.front * SCALE);
    this.#texture = new CanvasTexture(canvas);
    this.#texture.colorSpace = SRGBColorSpace;
    this.#texture.anisotropy = 8;
    this.mesh = new Mesh(
      new PlaneGeometry(AREA.right - AREA.left, AREA.back - AREA.front).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({ map: this.#texture, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.mesh.position.set((AREA.left + AREA.right) / 2, 0.19, (AREA.front + AREA.back) / 2);
  }

  /** The drawing moves along with you, so on the road it rarely has to be made again. */
  readonly draw = remember(
    (mirrors: Record<MirrorName, Mirror>, eye: Vector3, move: Move, kmh: number, left: Answer, right: Answer) => {
      this.#ink.clearRect(AREA.left, AREA.front, AREA.right - AREA.left, AREA.back - AREA.front);
      const seen = allMirrors((name) => this.#coverage(outlook(mirrors[name], eye), eye));
      this.#tint(seen);
      for (const side of SIDES) this.#hatch(side, eye, Object.values(seen).flat());
      this.#path('left', move, kmh, COLOUR[left]);
      this.#path('right', move, kmh, COLOUR[right]);
      this.#texture.needsUpdate = true;
    },
  );

  /** Where a car would show in a mirror, one area for each height. */
  #coverage(mirror: Mirror, eye: Vector3): Path2D[] {
    return CAR_HEIGHTS.map((height) => {
      const area = new Path2D();
      footprint(mirror, eye, height, 70).forEach(([x, z], i) => (i ? area.lineTo(x, z) : area.moveTo(x, z)));
      area.closePath();
      return area;
    });
  }

  /** The blind spot: the next lane, back from your shoulder, less everything the mirrors show. */
  #hatch(side: Side, eye: Vector3, seen: Path2D[]): void {
    const ink = this.#ink;
    const out = sign(side);
    const [near, far] = [out * (WIGO.width / 2 + 0.12), out * LANE_WIDTH * 1.5];
    ink.save();
    const lane = new Path2D();
    lane.rect(Math.min(near, far), eye.z, Math.abs(far - near), AREA.back - eye.z);
    ink.clip(lane);
    for (const area of seen) {
      const outside = new Path2D(area);
      outside.rect(-200, -200, 400, 400);
      ink.clip(outside, 'evenodd');
    }
    ink.fillStyle = COLOUR.hidden;
    ink.globalAlpha = 0.3;
    ink.fill(lane);
    ink.globalAlpha = 0.85;
    ink.strokeStyle = COLOUR.hidden;
    ink.lineWidth = 0.1;
    ink.beginPath();
    for (let z = eye.z - 12; z < AREA.back; z += 0.62) {
      ink.moveTo(-6, z);
      ink.lineTo(6, z + 12);
    }
    ink.stroke();
    ink.globalAlpha = 1;
    this.#label('Hidden', out * (LANE_WIDTH - 0.1), eye.z + 1.1);
    ink.restore();
  }

  /** What at least one mirror shows, all in the same tint. */
  #tint(seen: Record<MirrorName, Path2D[]>): void {
    const ink = this.#ink;
    ink.save();
    ink.fillStyle = COLOUR.seen;
    for (const name of MIRRORS) {
      ink.save();
      // Your own car stands in the way of the rest.
      const [out, open] = [sign(name), new Path2D()];
      if (out) open.rect(out > 0 ? WIGO.width / 2 : AREA.left, AREA.front, AREA.right - WIGO.width / 2, 100);
      else open.rect(AREA.left, WIGO.length / 2, AREA.right - AREA.left, 100);
      ink.clip(open);
      for (const area of seen[name]) ink.fill(area);
      ink.restore();
    }
    // Everything drawn so far becomes as clear as this fill.
    ink.globalCompositeOperation = 'destination-in';
    ink.globalAlpha = 0.36;
    ink.fillRect(AREA.left, AREA.front, AREA.right - AREA.left, AREA.back - AREA.front);
    ink.restore();
    this.#label('Seen', 0, 5.4);
  }

  /** Lettering painted on the road. */
  #label(text: string, x: number, z: number): void {
    const ink = this.#ink;
    ink.font = '700 0.8px Overpass, sans-serif';
    ink.textAlign = 'center';
    ink.fillStyle = '#fff';
    ink.fillText(text, x, z);
  }

  /** An arrow along the way the car's headlamp on that side will go. */
  #path(side: Side, move: Move, kmh: number, colour: string): void {
    const ink = this.#ink;
    const [ahead, across] = [WIGO.length / 2 + 0.25, sign(side) * 0.5];
    const path = drivePath(side, move, kmh).map(({ x, z, heading }) => {
      const turn = MathUtils.degToRad(heading);
      const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
      return { x: x + sin * ahead + cos * across, z: z - cos * ahead + sin * across, turn };
    });
    ink.save();
    ink.strokeStyle = colour;
    ink.fillStyle = colour;
    ink.lineWidth = 0.34;
    ink.lineCap = 'round';
    ink.beginPath();
    path.forEach(({ x, z }, i) => (i ? ink.lineTo(x, z) : ink.moveTo(x, z)));
    ink.stroke();
    const { x, z, turn } = path.at(-1)!;
    ink.translate(x, z);
    ink.rotate(turn);
    ink.beginPath();
    ink.moveTo(0, -1.3);
    ink.lineTo(0.75, 0.05);
    ink.lineTo(-0.75, 0.05);
    ink.fill();
    ink.restore();
  }
}
