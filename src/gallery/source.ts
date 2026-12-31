export interface ModelEntry {
  id: string;
  name: string;
  description: string;
  file: string;
  renders?: string[];
}

export const MODELS_URL = new URL(`${import.meta.env.BASE_URL}models/`, window.location.href);

/** 파일이 아직 없는 경우 */
export class ModelMissingError extends Error {}

export async function loadModelList(): Promise<ModelEntry[]> {
  const response = await fetch(new URL('models.json', MODELS_URL), { cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const list: unknown = await response.json();
  if (!Array.isArray(list)) throw new Error('models.json은 배열이어야 합니다');
  return (list as ModelEntry[]).filter((m) => m && m.id && m.name && m.file);
}

/** 모델 파일을 받아 온다. 개발 서버는 없는 파일에 HTML을 돌려줄 수 있어 내용까지 확인한다 */
export async function fetchModel(
  file: string,
  onProgress: (received: number) => void,
  signal: AbortSignal,
): Promise<{ url: URL; buffer: ArrayBuffer }> {
  const url = new URL(file, MODELS_URL);
  const response = await fetch(url, { signal, cache: 'no-cache' });
  if (response.status === 404 || response.headers.get('content-type')?.includes('text/html')) {
    throw new ModelMissingError();
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  let buffer: ArrayBuffer;
  if (response.body) {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const reader = response.body.getReader();
    let received = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      received += value.length;
      onProgress(received);
    }
    buffer = await new Blob(chunks).arrayBuffer();
  } else {
    buffer = await response.arrayBuffer();
  }

  // GLB는 "glTF", glTF JSON은 "{"로 시작한다
  const head = new TextDecoder().decode(buffer.slice(0, 64)).trimStart();
  if (!head.startsWith('glTF') && !head.startsWith('{')) throw new ModelMissingError();
  return { url, buffer };
}
