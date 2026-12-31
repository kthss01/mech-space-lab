/** 클래스와 자식을 지정해 요소를 만든다 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.append(...children);
  return el;
}

/** 값이 바뀐 경우에만 텍스트를 갱신한다 */
export function setText(el: Element, value: string): void {
  if (el.textContent !== value) el.textContent = value;
}
