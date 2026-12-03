# 밸런스 테스트 가이드

## 실행

`GameLounge`에서 실제 물리, 피해, 장비, 스킬 훅, 90초 체력 승패 판정을 실행한다. 기본 전장은 800×600px이며 60Hz 고정 스텝이다. 기본 시드 20261201, 서로 다른 캐릭터의 각 조합당 100판, 영웅 2개를 포함한 시작 장비 6개다. 같은 난수로 출발 좌석을 교대하고, 매치마다 난수를 초기화한다. 무승부는 게임 수에는 포함하고 승수에서는 뺀다.

```bash
npm run test:balance
npm run balance:report -- --rounds 100 --seed 20261201 --output /tmp/before.json
npm run balance:report -- --rounds 100 --seed 20261207 --output /tmp/holdout.json
npm run balance:report -- --rounds 100 --seed 20261201 --compare docs/game-design/results/combat-renewal/before/armed.json --matrix /tmp/matchups.md
npm run balance:report -- --scenario mirror --rounds 100 --seed 20261207
npm run balance:report -- --scenario teams --rounds 100 --seed 20261207
npm run balance:report -- --arena large --rounds 100 --seed 20261207
npm run balance:report -- --scenario team-3v3 --rounds 100 --seed 20261207
npm run balance:report -- --scenario control --rounds 100 --seed 20261207
npm run balance:report -- --scenario relic --rounds 100 --seed 20261207
npm run balance:report -- --scenario ffa --players 20 --rounds 50 --seed 20261207
npm run balance:report -- --fighters doyun,seunghwan,yoji --rounds 1000 --seed 20261213
npm run balance:report -- --fighters doyun,junseok,yoji --hz 30 --rounds 100
npm run balance:report -- --only-pairs-with youngchan --rounds 100
npm run balance:report -- --only-pairs-with seun --rounds 100 --seun-metrics --output /tmp/seun.json
npm run equipment:report -- --fighter seun --rounds 12 --output /tmp/seun-equipment.json
npm run balance:report -- --no-gear --rounds 100
npm run balance:report -- --legacy-gear --rounds 100
npm run balance:report -- --unconstrained --rounds 10
npm run balance:report -- --roster
npm run mechanics:report -- --rounds 8 --seed 20261207 --output /tmp/mechanics.json
npm run juju:collapse-report -- --rounds 30 --seed 20261207
npm run juju:collapse-report -- --rounds 30 --seed 20261221 --large --no-gear
```

`test:balance`는 현행 로스터 190개 조합을 두 좌석에서 실행하고 전체 집계가 완전히 재현되는지 다시 실행한다. `--scenario mirror`는 동일 캐릭터의 두 개체를 구분한다. 결과의 `pairs`에서 양측 디자인 좌석별 승수·무승부를 확인한다. `teams`는 2대2 편성을 시드로 뽑고 같은 두 팀의 진영을 교대하므로 `--rounds 100`은 200판이다. `--arena large`는 대형 전장에서 1대1을 수행한다. `--hz`는 고정 시뮬레이션에 전달하는 외부 호출 빈도를 지정한다. 공용 스텝은 항상 60Hz다. 팀전·자유전 시나리오는 라운드 하나마다 두 좌석 또는 진영을 실행한다. 쉘 출력은 요약이고 `--output` JSON에 전체 지표와 상대별 승패가 들어간다. 통계 비교 값은 내려받아 공통 시드와 환경, 장비 조건을 먼저 맞춘다.

전투·장비·시각 효과는 전용 난수 스트림을 사용한다. 승부예측은 동일 라운드 ID에서 동일한 시드를 파생한다. 30·60·120Hz 외부 호출 결과와 시드 리플레이 재현은 상성 회귀 스크립트에서 검사한다.

현재 카탈로그 규칙은 버전 4다. 세 칸 모드는 이전 슬롯 규칙을 시험할 때 사용한다. 이전 장비 수치의 비교는 해당 버전의 녹화 또는 코드로 재현한다. [장비 검증](game-design/ITEM_BALANCE_TESTING.md) · [현행 결과와 원본](game-design/CHARACTER_REWORK_REPORT.md)

## 지표

| 원본 필드 | 의미 및 한계 |
| --- | --- |
| `wins`, `draws`, `winRate`, `winRateCI95`, `winVariance` | 승수·무승부·경기당 승률, Wilson 95% 근사 구간, 승리 지시변수 분산 p(1−p). 좌석을 공유한 시드와 팀 표본의 상관성 때문에 구간은 탐색용 |
| `meanSeconds`, `meanSurvival` | 경기 시간과 생존 시간. 준비와 종료 연출은 제외 |
| `dps`, `damagePerBodyContact`, `bodyContactsPerSecond` | 실제 HP 피해 ÷ 총 경기 시간, 실제 전체 피해 ÷ 몸통 접촉 수, 접촉 ÷ 생존 시간. 접촉당 값에는 원거리 피해도 포함되므로 원인 관계를 뜻하지 않음 |
| `effectiveHits`, `basicAttacks`, `skillActivations`, `skillDamageShare` | 유효 HP 타격, 평타 시도, 공통 발동 훅 진입·기록되는 접촉 기술, 스킬로 분류된 피해 비율. 소환물 피해는 소유자에게 귀속. 요지의 침투 준비는 공용 발동 시점에 집계 |
| `meanObservedHealing` | 두 틱 사이 HP 증가분의 합. 같은 틱의 피해와 상쇄된 회복은 놓칠 수 있음 |
| `ehpEstimate` | 기본 최대 HP × 배율 적용 전 받은 피해 시도합 ÷ 실제 HP 피해합. 과잉 피해와 특정 상대·아이템·무적의 영향을 받는 실전 근사치 |
| `meanAppliedCcSeconds` | 공통 CC의 추가 적용 시간과 개별 포획 기록. 서로 다른 상태끼리의 중첩과 자체 구현 여부로 인해 완전 제어 시간은 아님. 기준선은 과거 중복 적용 기록을 포함 |
| `meanTravelSpeed`, `meanKnockbackInertiaEvents`, `meanWallBounces` | 위치 변화 픽셀/생존초(순간이동 포함), 공통 관성 기준을 넘은 횟수, 벽 반사 횟수. 개별 스킬의 넉백 건수를 전부 세는 값은 아님 |
| `meanWinningHp`, `meanWinSeconds`, `timeouts` | 이긴 캐릭터가 남긴 체력, 승리까지 평균 시간, 90초 도달 경기 수 |

## 해석과 출시 기준

- 사거리·선후공·시드의 영향이 크므로 비교 조건을 고정한다. 다른 시드로 결과를 다시 확인하고 주요 상대 조합은 1,000판을 목표로 한다.
- 승률만으로 밸런스 패치를 결정하지 않는다. DPS·유효 적중·시간대별 강함·보호막·회복·제어 및 캐릭터 콘셉트를 함께 해석한다.
- 극단적인 매치업, 평균이 안정적이어도 분산이 큰 유형, 특정 전장과 아이템에 민감한 캐릭터를 분리한다.
- 정량 비교 이후 실제 플레이에서 재미와 대응 가능성을 점검한다. 브라우저 플레이테스트를 하지 않은 결과는 headless로 명시한다.

[전체 캐릭터 전후 표](game-design/CHARACTER_ROSTER.md) · [상성 매트릭스](game-design/MATCHUP_MATRIX.md) · [검증 기록 및 기술 부채](game-design/BALANCE_CHANGELOG.md)
