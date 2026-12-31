/**
 * 귀로 들을 수 없는 환경에서 OfflineAudioContext로 렌더해 수치를 검사한다.
 * 개발 서버의 효과음 목록(?sounds=1)에서 실행한다.
 */
import type { WorldId } from '../core/types';
import { createBeds, type Motion } from './beds';
import { SR } from './dsp';
import { buildMix } from './engine';
import { LAUNCH_HUSH, LAUNCH_TIMELINE } from './sequence';
import { SOUNDS, SOUND_NAMES, soundBuffer, type SoundName } from './sounds';

/** 압축기는 렌더가 시작되는 순간의 소리를 지나치게 누르므로 조금 뒤에 낸다 */
const LEAD = 0.5;

export interface Report {
  name: string;
  /** 초 */
  duration: number;
  /** 마스터를 거치기 전의 최대 크기 */
  raw: number;
  /** 마스터를 거친 최대 크기와 평균 세기 */
  peak: number;
  rms: number;
  /** 0.4초 구간 평균 세기 중 가장 큰 값. 체감 크기 비교에 쓴다 */
  loud: number;
  /** 들리는 구간이 끝나는 시각(초) */
  audible: number;
  /** ±0.999 이상인 표본 수 */
  clipped: number;
  problem: string;
}

function loudest(data: AudioBuffer, from: number): number {
  const size = Math.round(data.sampleRate * 0.4);
  let max = 0;
  for (let start = from; start < data.length; start += size / 4) {
    let sum = 0;
    for (let c = 0; c < data.numberOfChannels; c++) {
      const ch = data.getChannelData(c);
      for (let i = start; i < Math.min(start + size, ch.length); i++) sum += ch[i] * ch[i];
    }
    max = Math.max(max, Math.sqrt(sum / (size * data.numberOfChannels)));
  }
  return max;
}

function measure(name: string, data: AudioBuffer, raw: number, duration: number, seam = 0, lead = LEAD): Report {
  const from = Math.round(lead * data.sampleRate);
  let peak = 0, sum = 0, clipped = 0, last = 0, bad = 0;
  for (let c = 0; c < data.numberOfChannels; c++) {
    const ch = data.getChannelData(c);
    for (let i = from; i < ch.length; i++) {
      const a = Math.abs(ch[i]);
      if (!Number.isFinite(a)) bad++;
      if (a > peak) peak = a;
      if (a >= 0.999) clipped++;
      if (a > 0.003) last = Math.max(last, i - from);
      sum += a * a;
    }
  }
  const rms = Math.sqrt(sum / ((data.length - from) * data.numberOfChannels));
  const problems = [
    bad ? '잘못된 값' : '',
    peak < 0.03 ? '무음에 가까움' : '',
    clipped ? '찢어짐' : '',
    seam > 0.15 ? `반복 이음매 튐 ${seam.toFixed(2)}` : '',
  ].filter(Boolean);
  return { name, duration, raw, peak, rms, loud: loudest(data, from), audible: last / data.sampleRate, clipped, problem: problems.join(', ') };
}

const peakOf = (b: AudioBuffer): number => {
  let p = 0;
  for (let c = 0; c < b.numberOfChannels; c++) for (const v of b.getChannelData(c)) p = Math.max(p, Math.abs(v));
  return p;
};

/** 여러 소리를 정해진 시각에 겹쳐 렌더한다 */
async function renderMix(items: readonly (readonly [number, SoundName, number])[]): Promise<{ data: AudioBuffer; duration: number }> {
  const duration = Math.max(...items.map(([at, n, v]) => at + soundBuffer(n, v).duration));
  const ctx = new OfflineAudioContext(2, Math.ceil((duration + LEAD + 0.2) * SR), SR);
  const mix = buildMix(ctx);
  for (const [at, name, variant] of items) {
    const source = ctx.createBufferSource();
    source.buffer = soundBuffer(name, variant);
    source.connect(mix.sfx);
    source.start(LEAD + at);
  }
  return { data: await ctx.startRendering(), duration };
}

async function renderBed(place: WorldId, motion: Motion): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, SR * 6, SR);
  const beds = createBeds(ctx, buildMix(ctx).bed);
  beds.setPlace(place);
  beds.setMotion(motion);
  return ctx.startRendering();
}

export async function verifyAll(): Promise<Report[]> {
  const reports: Report[] = [];
  for (const name of SOUND_NAMES) {
    for (let v = 0; v < (SOUNDS[name].variants ?? 1); v++) {
      const buffer = soundBuffer(name, v);
      let seam = 0;
      if (SOUNDS[name].loop) {
        for (let c = 0; c < buffer.numberOfChannels; c++) {
          const ch = buffer.getChannelData(c);
          seam = Math.max(seam, Math.abs(ch[0] - ch[ch.length - 1]));
        }
      }
      const { data } = await renderMix([[0, name, v]]);
      reports.push(measure(v ? `${name}#${v}` : name, data, peakOf(buffer), buffer.duration, seam));
    }
  }

  const idle: Motion = { throttle: 0, boosting: false, speed: 0 };
  const full: Motion = { throttle: 1, boosting: true, speed: 140 };
  for (const place of ['space', 'rocky', 'desert', 'base'] as const) {
    for (const [label, motion] of [['배경', idle], ['배경+부스트', full]] as const) {
      reports.push(measure(`[${label}] ${place}`, await renderBed(place, motion), 0, 5, 0, 1));
    }
  }

  const launch = await renderMix(LAUNCH_TIMELINE.map(([at, name]) => [at, name, 0] as const));
  reports.push(measure(`[사출 전체, 정적 ${LAUNCH_HUSH.at}초]`, launch.data, 0, launch.duration));
  // 가장 시끄러운 소리를 한꺼번에 터뜨려도 찢어지지 않아야 한다
  const stress = await renderMix((['launchBlast', 'explosion', 'explosion', 'cannon', 'beam', 'missile', 'land', 'boostKick'] as const)
    .map((n) => [0, n, 0] as const));
  reports.push(measure('[동시 8개]', stress.data, 0, stress.duration));
  return reports;
}
