import type { InputState } from './types';

const LOOK_SPEED = 0.0024;

/** 키보드와 마우스(포인터 잠금) 입력을 모아 프레임마다 InputState로 돌려준다 */
export class Input {
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private lookX = 0;
  private lookY = 0;
  private wheel = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.justPressed.add(e.code);
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    canvas.addEventListener('click', () => this.lock());
    let dragging = false;
    canvas.addEventListener('pointerdown', () => (dragging = true));
    window.addEventListener('pointerup', () => (dragging = false));
    window.addEventListener('pointermove', (e) => {
      if (document.pointerLockElement !== canvas && !dragging) return;
      this.lookX += e.movementX * LOOK_SPEED;
      this.lookY += e.movementY * LOOK_SPEED;
    });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.wheel += e.deltaY / 100; }, { passive: false });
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
      move: { x: axis(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']), y: axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) },
      look: { x: this.lookX, y: this.lookY },
      zoom: this.wheel,
      vertical: axis(['Space'], ['KeyC']),
      roll: axis(['KeyE'], ['KeyQ']),
      boost: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      brake: this.keys.has('KeyX'),
      pressed: {
        jump: this.justPressed.has('Space'),
        interact: this.justPressed.has('KeyF'),
        toggleFlight: this.justPressed.has('KeyV'),
        help: this.justPressed.has('KeyH'),
      },
    };
    this.lookX = this.lookY = this.wheel = 0;
    this.justPressed.clear();
    return state;
  }
}
