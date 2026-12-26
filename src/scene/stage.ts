import {
  Group, MathUtils, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3,
  WebGLRenderer, type Object3D,
} from 'three';
import { LOOP, sizeOf } from '../drive.ts';
import type { Mirror } from '../optics.ts';
import type { GlassLine } from '../setting.ts';
import { forward, type Move, type OtherCar, type Verdict } from '../traffic.ts';
import { MIRRORS, allMirrors, mirrorCentre, sign, type MirrorName, type Side } from '../wigo.ts';
import { createCabin } from './cabin.ts';
import { createOther, createWigo, roll } from './car.ts';
import { GroundPlan } from './ground-plan.ts';
import { WorkingMirror } from './mirror.ts';
import { createWorld, skylight } from './world.ts';

export type View = 'seat' | 'top';

/** Everything that decides what is on screen. */
export interface Picture {
  view: View;
  eye: Vector3;
  mirrors: Record<MirrorName, Mirror>;
  cars: OtherCar[];
  /** How far down the street you are, in metres. */
  travelled: number;
  /** Whether the next picture follows at once, so that this one can leave out what is out of sight. */
  driving: boolean;
  /** What you want to do, how fast in km/h, and whether you can. */
  move: Move;
  speed: number;
  verdicts: Record<Side, Verdict>;
  /** Where the driver is looking, in degrees: right and up. */
  look: { yaw: number; pitch: number };
  /** Middle of the top view on the road, and how many metres it shows from front to back. */
  map: { x: number; z: number; span: number };
  /** Target lines to draw on each glass. */
  guides: Record<MirrorName, GlassLine[]>;
}

const ROAD = new Plane(new Vector3(0, 1, 0), 0);

/** Whether an element is on the part of the page that you can see. */
function inSight(element: Element): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return bottom > 0 && top < innerHeight;
}

export class Stage {
  readonly #renderer: WebGLRenderer;
  readonly #canvas: HTMLCanvasElement;
  readonly #world = createWorld();
  readonly #scene = this.#world.scene;
  readonly #wigo = createWigo();
  readonly #cabin = createCabin();
  readonly #mirrors = allMirrors((name) => new WorkingMirror(name));
  readonly #plan = new GroundPlan();
  /** What no mirror shows. */
  readonly #unseen = new Group();
  readonly #others = new Map<number, Group>();
  readonly #seatCamera = new PerspectiveCamera(60, 1, 0.05, 600);
  readonly #topCamera = new PerspectiveCamera(24, 1, 5, 400);
  readonly #zoomCamera = new PerspectiveCamera(12, 1, 0.2, 600);
  #view: View = 'seat';

  /** Readies everything that `picture` needs, with the slowest part in the background. */
  static async create(canvas: HTMLCanvasElement, picture: Picture): Promise<Stage> {
    const stage = new Stage(canvas);
    await stage.#compile(picture);
    return stage;
  }

  private constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    this.#renderer = new WebGLRenderer({ canvas, antialias: true });
    this.#renderer.debug.checkShaderErrors = import.meta.env.DEV; // Checking takes as long as the rest of the loading.
    this.#renderer.toneMapping = NeutralToneMapping;
    this.#renderer.shadowMap.enabled = true;
    this.#renderer.shadowMap.type = PCFShadowMap;
    // Shadows only change when a car moves, so draw() asks for them once per picture.
    this.#renderer.shadowMap.autoUpdate = false;
    this.#unseen.add(this.#plan.mesh, ...MIRRORS.map((name) => this.#mirrors[name].group));
    this.#scene.add(this.#wigo, this.#cabin, this.#unseen);
    const light = () => (this.#scene.environment = skylight(this.#renderer));
    light();
    // After a phone has taken back its graphics memory, everything is sent again except what was drawn there.
    canvas.addEventListener('webglcontextrestored', light);
  }

  async #compile(picture: Picture): Promise<void> {
    this.#arrange(picture);
    this.#scene.remove(this.#unseen);
    const reflected = this.#mirrors.inside.compile(this.#renderer, this.#scene);
    this.#scene.add(this.#unseen);
    await reflected;
    await this.#renderer.compileAsync(this.#scene, this.#seatCamera);
  }

  /** Draws the main view, and a close-up of each mirror as the driver sees it. */
  draw(picture: Picture, closeUps: Record<MirrorName, HTMLCanvasElement>): void {
    this.drawCloseUps(picture, closeUps);
    if (!picture.driving || inSight(this.#canvas)) this.#show(picture);
  }

  /** Draws only the close-ups. This uses the main canvas as a sketch pad, so call draw() straight after. */
  drawCloseUps(picture: Picture, closeUps: Record<MirrorName, HTMLCanvasElement>): void {
    this.#arrange(picture);
    this.#reflect(picture);
    // Copying out of the main canvas is slow, so the close-ups are drawn above each other and copied together.
    const { height: room } = this.#canvas;
    let [drawn, used]: [(() => void)[], number] = [[], 0];
    const copy = () => {
      for (const act of drawn) act();
      [drawn, used] = [[], 0];
    };
    for (const name of MIRRORS) {
      const target = closeUps[name];
      const ratio = Math.min(devicePixelRatio, 2);
      const [width, height] = [Math.round(target.clientWidth * ratio), Math.round(target.clientHeight * ratio)];
      if (!width || !height || (picture.driving && !inSight(target))) continue;
      if (used + height > room) copy();
      if (target.width !== width || target.height !== height) Object.assign(target, { width, height });
      this.#closeUp(name, picture.eye, { bottom: used, width, height });
      const top = room - used - height;
      drawn.push(() => target.getContext('2d')!.drawImage(this.#canvas, 0, top, width, height, 0, 0, width, height));
      used += height;
    }
    copy();
  }

  /** The point on the road under a point on the page, in the top view. */
  roadAt(clientX: number, clientY: number): { x: number; z: number } {
    const { x, z } = this.#aimAt(clientX, clientY, this.#topCamera).ray.intersectPlane(ROAD, new Vector3())!;
    return { x, z };
  }

  /** The mirror under a point on the page, in the driver's view. */
  mirrorAt(clientX: number, clientY: number): MirrorName | undefined {
    const caster = this.#aimAt(clientX, clientY, this.#seatCamera);
    return MIRRORS.find((name) => caster.intersectObject(this.#mirrors[name].group).length > 0);
  }

  /** Where a point in the scene lands on the canvas, in CSS pixels. */
  screenAt(point: Vector3): { x: number; y: number } {
    const p = point.clone().project(this.#view === 'top' ? this.#topCamera : this.#seatCamera);
    return { x: ((p.x + 1) / 2) * this.#canvas.clientWidth, y: ((1 - p.y) / 2) * this.#canvas.clientHeight };
  }

  #aimAt(clientX: number, clientY: number, camera: PerspectiveCamera): Raycaster {
    const box = this.#canvas.getBoundingClientRect();
    const caster = new Raycaster();
    const [x, y] = [(clientX - box.left) / box.width, (clientY - box.top) / box.height];
    caster.setFromCamera(new Vector2(x * 2 - 1, 1 - y * 2), camera);
    return caster;
  }

  #arrange({ cars, travelled, guides }: Picture): void {
    this.#world.street.position.z = travelled % LOOP;
    roll(this.#wigo, travelled);
    for (const group of this.#others.values()) group.visible = false;
    for (const car of cars) {
      let group = this.#others.get(car.id);
      if (!group) {
        group = createOther(car.colour);
        this.#others.set(car.id, group);
        this.#scene.add(group);
      }
      const [size, ahead] = [sizeOf(car), forward(car.heading)];
      group.visible = size > 0;
      group.scale.setScalar(size);
      group.position.set(car.x, 0, car.z);
      group.rotation.y = -MathUtils.degToRad(car.heading);
      roll(group, car.x * ahead.x + (car.z - travelled) * ahead.z);
    }
    for (const name of MIRRORS) this.#mirrors[name].setGuide(guides[name]);
    this.#renderer.shadowMap.needsUpdate = true;
  }

  /** Hides things until the function it returns is called. */
  #hide(...things: Object3D[]): () => void {
    for (const thing of things) thing.visible = false;
    return () => {
      for (const thing of things) thing.visible = true;
    };
  }

  /** The side mirrors look back past your car. The inside one looks through it. */
  #surroundings = (name: MirrorName): Object3D[] => (name === 'inside' ? [] : [this.#cabin]);

  #reflect({ mirrors, eye }: Picture): void {
    for (const name of MIRRORS) {
      const restore = this.#hide(this.#unseen, ...this.#surroundings(name));
      this.#mirrors[name].update(mirrors[name], eye, this.#renderer, this.#scene);
      restore();
    }
  }

  /** Draws a mirror as the driver sees it at the left edge of the main canvas, measured in its pixels. */
  #closeUp(name: MirrorName, eye: Vector3, { bottom, width, height }: Record<'bottom' | 'width' | 'height', number>): void {
    const renderer = this.#renderer;
    const camera = this.#zoomCamera;
    const middle = mirrorCentre(name);
    middle.x -= sign(name) * 0.008;
    camera.aspect = width / height;
    // Fit the housing: about 25 cm across, seen at an angle.
    const across = (name === 'inside' ? 0.29 : 0.27) / eye.distanceTo(middle);
    camera.fov = MathUtils.radToDeg(2 * Math.atan(across / 2 / camera.aspect));
    camera.position.copy(eye);
    camera.lookAt(middle);
    camera.updateProjectionMatrix();
    const restore = this.#hide(this.#plan.mesh, ...this.#surroundings(name));
    const pixels = renderer.getPixelRatio();
    const area = [0, bottom / pixels, width / pixels, height / pixels] as const;
    renderer.setViewport(...area);
    renderer.setScissor(...area);
    renderer.setScissorTest(true);
    renderer.render(this.#scene, camera);
    renderer.setScissorTest(false);
    restore();
  }

  #show({ view, eye, mirrors, look, map, move, speed, verdicts }: Picture): void {
    this.#view = view;
    const renderer = this.#renderer;
    const { clientWidth: width, clientHeight: height } = this.#canvas;
    const ratio = Math.min(devicePixelRatio, 2);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    const size = renderer.getSize(new Vector2());
    if (size.x !== width || size.y !== height) renderer.setSize(width, height, false);
    renderer.setViewport(0, 0, width, height);
    const camera = view === 'seat' ? this.#seatCamera : this.#topCamera;
    camera.aspect = width / height;
    if (view === 'seat') {
      camera.fov = MathUtils.clamp(60 + (1.2 - camera.aspect) * 14, 52, 74);
      camera.position.copy(eye);
      camera.rotation.set(MathUtils.degToRad(look.pitch), -MathUtils.degToRad(look.yaw), 0, 'YXZ');
    } else {
      const away = map.span / 2 / Math.tan(MathUtils.degToRad(camera.fov / 2));
      camera.position.set(map.x, away, map.z);
      camera.rotation.set(-Math.PI / 2, 0, 0);
      this.#plan.draw(mirrors, eye, move, Math.round(speed), verdicts.left.answer, verdicts.right.answer);
    }
    camera.updateProjectionMatrix();
    const restore = this.#hide(view === 'seat' ? this.#plan.mesh : this.#cabin);
    renderer.render(this.#scene, camera);
    restore();
  }
}
