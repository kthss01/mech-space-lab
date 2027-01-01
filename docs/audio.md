# 효과음

모든 소리는 Web Audio로 직접 만든다. 외부 음원이나 생성 서비스는 쓰지 않으며, 음원 파일도 없다.
한 번 울리는 소리는 시작할 때 파형을 미리 계산해 두고(`src/audio/sounds/`), 추진기·바람·배경음은 실시간으로 합성한다(`src/audio/beds.ts`).

## 부르는 방법

```ts
import { play, hush } from '../audio';

play('beam');
play('explosion', { position: target.position, refDistance: 80 }); // 카메라 기준 3D 위치
const burn = play('entryBurn', { loop: true });                     // 반복
burn?.setVolume(0.6);
burn?.stop(1.5);                                                    // 1.5초 동안 줄이며 정지
```

| 옵션 | 뜻 |
| --- | --- |
| `position` | 월드 좌표. 좌우, 거리에 따른 음량, 먹먹함이 적용된다 |
| `refDistance` | 이 거리까지는 줄어들지 않는다(기본 35m) |
| `volume`, `rate`, `pan`, `delay` | 음량, 재생 속도, 좌우(`position`이 없을 때), 지연(초) |
| `loop` | 핸들의 `stop()`을 부를 때까지 반복 |

`play`는 아직 첫 입력이 없어 소리를 낼 수 없으면 `null`을 돌려준다. 핸들은 항상 `?.`로 쓴다.
`hush(초)`는 추진기·바람·배경음만 잠시 죽인다.

## 게임 루프 연결 (`src/main.ts`에 연결됨)

`createAudio()`를 한 번 부르고 매 프레임 `audio.update(dt, state, camera, world.id)`를 부른다.

- `state`는 조종 중인 기체의 `MechState`다. **조종사가 걷거나 탑승·사출 연출 중이면 `null`을 넘긴다.** 추진기와 동작음이 멈추고 배경음만 남는다.
- `world.id`가 `space`·`rocky`·`desert`·`base`이면 그 장소의 배경음이 자동으로 나온다.
- 다른 기체로 갈아타면 `audio.setVehicle(vehicle.spec)`를 부른다(걸음 간격이 보폭을 따른다). `ground`가 없는 함선은 발걸음이 나지 않는다.

`step`, `stepRun`, `servo`, `jump`, `land`, `flightStart`, `flightEnd`, `wingOpen`, `wingClose`, `boostKick`은 상태를 보고 자동으로 나오므로 따로 부르지 않는다.
`.ui-button`을 누르거나 마우스를 올리면 `uiConfirm`·`uiSelect`도 자동으로 나온다.

## 통합할 때 연결할 목록

### 탑승 (조종사·탑승)

| 이름 | 부를 때 |
| --- | --- |
| `footstepHuman` | 조종사의 발이 바닥에 닿을 때마다(걷기 클립의 접지 시점) |
| `lift` | 승강 장치가 움직이기 시작할 때(약 3.2초) |
| `hatchOpen` | `setHatch`가 열리기 시작할 때 |
| `hatchClose` | 닫히기 시작할 때(약 0.95초에 '쿵') |
| `cockpitPower` | 착석 후 계기가 켜질 때(약 2.2초에 준비 신호) |

### 사출 (우주 기지)

권장 시간표(`src/audio/sequence.ts`, 약 9초 + 여운):

| 시각 | 호출 | 화면 |
| --- | --- | --- |
| 0.0 | `play('launchLock')` | 발이 사출대에 물림. 큰 충격은 0.2·0.55·1.2초 |
| 0.9 | `play('launchAlarm')` | 경고등. 0.8초 주기 3번. 길게 쓰려면 `loop: true` |
| 2.6 | `play('launchDoor')` | 격벽문. 2.8초 뒤(5.4초)에 다 열려 '쿵' |
| 5.0 | `play('launchLights')` | 유도등이 점점 빠르게 켜짐 |
| 6.3 | `play('launchIgnite')` | 점화. 2.3초 동안 커지다가 뚝 끊김 |
| 8.5 | `hush(0.6)` | 정적 |
| 9.1 | `play('launchBlast')` | 급가속. 통로의 고리를 지나는 소리가 처음 1.5초에 몰림 |
| 11.0 | `play('launchExit')` | 통로를 벗어나 우주로 |

`launchDoor`처럼 화면의 움직임과 맞춰야 하는 소리는 위 시각에 맞춰 연출 길이를 잡거나 `rate`로 늘이고 줄인다.

### 무기

| 이름 | 부를 때 | 옵션 |
| --- | --- | --- |
| `beam` | 빔 라이플 발사 | |
| `cannon` | 기관포 한 발마다(동시 5개까지, 간격 25ms 이상) | |
| `missile` | 미사일 한 발 발사 | |
| `weaponSwitch` | R로 무기 교체 | |
| `overheat` | 과열된 순간 한 번 | |
| `impact` | 탄이 맞은 곳 | `position` |
| `explosion` | 대상 파괴, 미사일 폭발 | `position`, 먼 거리면 `refDistance: 80` 이상 |

### 전투와 빔 검 (연결됨)

`src/combat/`과 `src/weapons/`에서 부른다.

| 이름 | 소리 |
| --- | --- |
| `enemyBeam` | 적 빔 |
| `enemyHeavy` | 적 집중 포격 |
| `enemyCharge` | 적 조준 |
| `enemyDash` | 적 돌진 |
| `enemySlash` | 적 베기 |
| `shieldHit` | 실드 피격 |
| `shieldBreak` | 실드 소진 |
| `shieldUp` | 실드 회복 |
| `armorHit` | 장갑 피격 |
| `flak` | 대공포 |
| `carrierGun` | 전함 주포 |

| 이름 | 소리 |
| --- | --- |
| `saberDraw` | 빔 검 꺼내기 |
| `saberSheath` | 빔 검 넣기 |
| `saberSwing` | 빔 검 휘두르기 |
| `saberHeavy` | 빔 검 내려찍기 |
| `saberHit` | 빔 검 명중 |
| `saberBlock` | 빔 검 막기 |
| `saberParry` | 빔 검 튕겨 내기 |
| `saberHum` | 빔 검 울림 |

### 이동 (대기권 돌파, 비행선)

| 이름 | 부를 때 |
| --- | --- |
| `entryBurn` | 마찰열 구간 시작에 `loop: true`, 끝에 `stop(1)` |
| `cloudBreak` | 구름층에 닿기 약 0.8초 전(0.85초에 뚫는 소리) |
| `cruise` | 순항 중 `loop: true`, 끝에 `stop(1)` |
| `dock` | 도킹 접촉 약 0.5초 전 |

## 조작과 확인

- `M` 음소거, 화면 위의 조절기로 음량. 값은 `localStorage`(`mech-space-lab.audio`)에 저장된다.
- 개발 서버에서 `?sounds=1`: 모든 소리를 눌러 듣고, 이어지는 소리를 조절하고, '수치 검사'로 최대 크기·길이·무음·찢어짐을 확인한다.
- 창이 가려지면 소리가 멈춘다. 동시 재생은 24개까지이며 넘치면 중요도가 낮은 것부터 멈춘다.
