import type { InputState } from './types';

const LOOK_SPEED = 0.0024;
/** 같은 이동 키를 이 시간(ms) 안에 다시 누르면 회피 기동이다 */
const DOUBLE_TAP = 260;
const DODGE_KEYS: Record<string, [number, number]> = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0] };

/** 키보드와 마우스(포인터 잠금) 입력을 모아 프레임마다 InputState로 돌려준다 */
export class Input {
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private wheel = 0;
  private dodge: { x: number; y: number } | null = null;
  private lastTap = { code: '', time: 0 };
  private stick = { x: 0, y: 0 };

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        this.justPressed.add(e.code);
        this.watchTap(e.code, e.timeStamp);
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('click', (e) => { if ((e as PointerEvent).pointerType !== 'touch') this.lock(); });
    let dragging = false;
    canvas.addEventListener('pointerdown', () => (dragging = true));
    window.addEventListener('pointerup', () => (dragging = false));
    // 시점이 잠긴 동안의 마우스 버튼은 무기 입력이다. 잠금용 첫 클릭으로는 발사되지 않는다
    window.addEventListener('mousedown', (e) => { if (document.pointerLockElement === canvas) this.setKey(`Mouse${e.button}`, true); });
    window.addEventListener('mouseup', (e) => this.setKey(`Mouse${e.button}`, false));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement !== canvas && !dragging) return;
      this.lookX += e.movementX * LOOK_SPEED;
      this.lookY += e.movementY * LOOK_SPEED;
    });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += e.deltaY / 100; }, { passive: false });
  }

  private watchTap(code: string, time: number): void {
    const way = DODGE_KEYS[code];
    if (!way) return;
    const twice = this.lastTap.code === code && time - this.lastTap.time < DOUBLE_TAP;
    if (twice) this.dodge = { x: way[0], y: way[1] };
    // 세 번째 입력이 또 회피가 되지 않게 비운다
    this.lastTap = { code: twice ? '' : code, time };
  }

  /** 터치 버튼이 키를 대신 누른다 */
  setKey(code: string, down: boolean): void {
    if (down && !this.keys.has(code)) this.justPressed.add(code);
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  setStick(x: number, y: number): void {
    this.stick.x = x;
    this.stick.y = y;
  }

  addLook(x: number, y: number): void {
    this.lookX += x;
    this.lookY += y;
  }

  addZoom(amount: number): void {
    this.wheel += amount;
  }

  lock(): void {
    // 포인터 잠금이 거부돼도 드래그로 시점을 돌릴 수 있다
    try { void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {}); } catch { /* 미지원 브라우저 */ }
  }

  /** 시작 화면에서 쌓인 입력을 버리고 빈 상태를 돌려준다 */
  idle(): InputState {
    this.keys.clear();
    this.lookX = this.lookY = this.wheel = 0;
    this.justPressed.clear();
    return this.poll();
  }

  /** 프레임당 한 번만 호출한다 */
  poll(): InputState {
    const axis = (pos: string[], neg: string[]) =>
      Number(pos.some((k) => this.keys.has(k))) - Number(neg.some((k) => this.keys.has(k)));
    const state: InputState = {
      move: {
        x: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']) || this.stick.x,
        y: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) || this.stick.y,
      },
      look: { x: this.lookX, y: this.lookY },
      zoom: this.wheel,
      vertical: axis(['Space'], ['KeyC']),
      roll: axis(['KeyE'], ['KeyQ']),
      boost: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      brake: this.keys.has('KeyX'),
      fire: this.keys.has('Mouse0'),
      aim: this.keys.has('Mouse2'),
      pressed: {
        jump: this.justPressed.has('Space'),
        interact: this.justPressed.has('KeyF'),
        toggleFlight: this.justPressed.has('KeyV'),
        help: this.justPressed.has('KeyH'),
        board: this.justPressed.has('KeyG'),
        switchWeapon: this.justPressed.has('KeyR'),
        saber: this.justPressed.has('KeyT'),
        mission: this.justPressed.has('KeyN'),
      },
      dodge: this.dodge,
    };
    this.lookX = this.lookY = this.wheel = 0;
    this.justPressed.clear();
    this.dodge = null;
    return state;
  }
}
