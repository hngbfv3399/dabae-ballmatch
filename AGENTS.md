<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`npx convex ai-files install`.

<!-- convex-ai-end -->

# Harness Engineering Guidelines (Token Saving)

## Code Reading Rules
1. Before modifying any character, **MUST read `docs/CHARACTERS.md` first** to find the specific region offset maps.
2. Do NOT use `view_file` on the entire character file. Always request specific line ranges via `#region` references to save context tokens.
3. If you only need to adjust balance values, read ONLY the `#region CONSTANTS` lines.

## Code Writing Rules
1. All character-specific mechanics must reside in their respective file inside `src/characters/`.
2. Do NOT add hardcoded character checks (like `if (char.id === 'name')`) to `gameLounge.ts`. Always define and call appropriate hooks in `CharacterConfig` interface.
3. Every character file must be structured with `#region` / `#endregion` comment boundaries exactly mapping to:
   - `TYPES`
   - `CONSTANTS`
   - `HELPERS`
   - `CONFIG`
   - `SKILL_TRIGGER`
   - `UPDATE`
   - `BASIC_ATTACK` (if any)
   - `COLLISION` (if any)
   - `DAMAGE` (if any)
   - `DEATH` (if any)
   - `RENDER`
4. All balance parameters and skill tuning magic numbers must be grouped under `SKILL_CONSTANTS` in `#region CONSTANTS`. Do NOT use inline magic numbers.
5. 테스트 및 밸런스 패치 완료 후 패치노트 추가 시, 로컬 마크다운 문서(`PATCHNOTE.md`)에 운영 버전 번호(예: `v3.0.7`)로 상세 내역을 기록해야 하며, 버전 번호에는 개발 접미사를 붙이지 않습니다. 패치노트 작성 후 추가로 Git 버전 관리 반영 및 Convex DB 백엔드 연동/배포(`npx convex dev` 또는 `deploy` 등을 통한 스키마 및 실시간 데이터 갱신) 프로세스를 수행하여 변경 사항이 데이터베이스 및 백엔드 서비스와 실시간 동기화되도록 조치해야 합니다.

## 캐릭터 설계 및 밸런스 필수 규칙

- 세운의 해·팔·복마어주자를 변경할 때 [세운 상세 설계](docs/game-design/characters/SEUN.md)를 먼저 확인한다.
- 영역의 경계 연출과 중심 거리 판정을 일치시키고, 필중과 피해 면역을 구분한다. 다중 대상의 개별·전체 원시 피해 예산과 동시 배분을 검증한다.
- 영역의 준비·유지·종료와 예외 정리를 확인한다. 연출 참격 수는 피해 틱 수와 분리하고, 시전·활성·소진 중 장비와 교전 충전 차단을 검증한다.
- 캐릭터 추가·수정 전에 [지역 구간 지도](docs/CHARACTERS.md), [전체 로스터](docs/game-design/CHARACTER_ROSTER.md), [공통 전투 표준](docs/game-design/CHARACTER_SYSTEM.md), [신규 생성 절차](docs/game-design/CHARACTER_CREATION_GUIDE.md)를 읽는다.
- 등록 캐릭터는 `PlayableCharacterConfig`를 사용한다. 피해 유형 7종, 행동·발동·강약점 프로필과 물리 프로필을 제공하고 `CHARACTER_STAT_LIMITS`, `CHARACTER_PHYSICS_LIMITS`의 단위와 범위를 지킨다. UI와 스킬 설명은 런타임 상수와 조건에서 파생시킨다.
- 캐릭터마다 수치 차이를 넘어 고유 메커니즘, 강점, 약점과 상대가 피하거나 끊을 수 있는 조건을 정의한다. 신규 캐릭터는 전체 로스터와 비교해 유사 동작을 조사하고 테마·행동·물리·스킬이 연결되게 설계한다. [유형 설계 기준](docs/game-design/CHARACTER_ARCHETYPES.md)
- 일반 밸런스 패치는 핵심 정체성과 메커니즘을 보존한다. 사용자가 요청한 전면 리워크는 기존 스킬·역할·상성의 교체와 제거를 허용하는 예외다. 두 경우 모두 공통 물리·훅을 재사용하고 공식 변경의 상대별·전장별 파급 근거를 남긴다. [전면 리워크 원칙](docs/game-design/CHARACTER_CREATION_GUIDE.md#패치-운영)
- 스킬은 중첩 상한 또는 유한한 종료 조건, 죽음·부활·팀·소환자·면역·반사·동시 적용을 검증한다. 피해·상태이상과 표적 규칙을 구분한다.
- 모든 상대와의 상성을 검토하고, [밸런스 테스트](docs/BALANCE_TESTING.md)는 기본·무장 해제와 실제 시작 장비를 나눠 동일 조건 전후 및 별도 시드로 확인한다. 미러·팀·전장 차이를 확인하고 영향이 큰 조합은 표본을 늘린다. 통과, 실패, 미실행을 구분하고 목표를 실측으로 표시하지 않는다.
- 변경 후 관련 테스트, 로스터, [피해 유형 상성](docs/MATCHUPS.md), [목표 상성](docs/game-design/TARGET_MATCHUP_MATRIX.md), [실측 상성](docs/game-design/MATCHUP_MATRIX.md), [아이템 궁합](docs/game-design/CHARACTER_ITEM_MATRIX.md), [변경 이력](docs/game-design/BALANCE_CHANGELOG.md) 중 영향을 받은 내용을 갱신한다.

## 장착형 장비 개발 및 검증 규칙

- 장비를 생성·수정·삭제하기 전에 [아이템 시스템](docs/game-design/ITEM_SYSTEM.md), [전체 카탈로그](docs/game-design/ITEM_CATALOG.md), [추첨 규칙](docs/game-design/ITEM_RANDOMIZATION.md), [장비 생성 절차](docs/game-design/ITEM_CREATION_GUIDE.md)를 읽는다.
- 플레이 캐릭터당 장착 슬롯 6개와 영웅 장비 2개를 유지한다. 소모성 아이템, 전투 중 주기적 장비 드롭 및 그 전용 타이머를 도입하지 않는다.
- 공통 `EquipmentItem` 스키마와 전투 훅을 사용한다. 아이템 설명·등급·발동 조건·수치는 카탈로그에서 파생한다. 해당 캐릭터의 고유 스킬이나 기본 능력치를 아이템으로 대체하지 않는다.
- 기존 장비 전체와 모든 캐릭터의 시너지를 확인하고, 불발 자격·배타 계열·중복과 조합 파워 버짓을 검증한다. 새로운 장비 ID는 다른 아이템에 재사용하지 않는다.
- 내부 재사용 시간·발동 한도·신체 접촉/아군/피격 무효·반사·사망/부활·종료 경계를 검증한다. 무한 발동, 재귀 피해 및 무한 중첩을 금지한다.
- [장비 검증 절차](docs/game-design/ITEM_BALANCE_TESTING.md)에 따라 동일 시드에서 무장 해제·단독·위험 조합·실제 추첨을 비교하고 독립 시드로 재검증한다. 장비 데이터 및 UI를 같이 갱신하고, 실행한 조건과 미실행 범위를 기록한다.
- [캐릭터 장비 매트릭스](docs/game-design/CHARACTER_ITEM_MATRIX.md), [조합 표](docs/game-design/ITEM_SYNERGY_MATRIX.md), [장비 변경 이력](docs/game-design/ITEM_CHANGELOG.md)을 영향을 받는 범위에서 갱신한다.

## 전체 전투 리워크

- 전면 리워크를 시작할 때 [현행 메커니즘](docs/game-design/CHARACTER_MECHANICS.md), [전투 시스템](docs/game-design/CHARACTER_SYSTEM.md), [목표 상성](docs/game-design/TARGET_MATCHUP_MATRIX.md), [검증 기준](docs/game-design/BALANCE_GUIDELINES.md)을 읽는다.
- 전면 리워크는 사용자 명세에 따라 이전 역할과 실행 경로를 교체할 수 있다. 각 캐릭터에 준비, 기회 형성, 발동, 성과, 재정비의 흐름과 상대가 개입할 수 있는 조건을 정의한다. 수치만 바뀐 경우에는 밸런스 패치로 기록한다.
- 공용 엔진은 캐릭터 ID 분기 없이 상태·이동·피해·수명 훅을 제공한다. 자연 충전, 고유 자원 및 장비 발동을 별도 예산으로 계산한다. 지속 피해와 반격은 재귀, 아군, 동일 소유자, 사망과 부활 경계를 검증한다.
- 전투는 60Hz 고정 스텝에서 진행한다. 동일 시드의 전투·장비 난수와 시각효과 난수를 분리하고 브라우저·헤드리스·승부예측에서 공용 엔진을 사용한다.
- 기본 및 대형 전장, 장비 유무, 1대1과 실제 다인전·3대3을 각각 검증한다. 테스트 실행 수와 시드, 미실행 범위, 목표와 실측을 기록한다. 스킬 설명과 상세 화면은 같은 런타임 수치와 조건에서 파생한다.
- 운영 서버, 운영 DB, Git 원격 반영은 사용자 승인을 확인한다. 로컬 검증과 전면 리워크 결과는 [리워크 보고서](docs/game-design/CHARACTER_REWORK_REPORT.md)와 패치노트에 남긴다.
