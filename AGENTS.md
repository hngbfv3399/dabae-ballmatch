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
5. 테스트 및 밸런스 패치 완료 후 패치노트 추가 시, 로컬 마크다운 문서(`PATCH_NOTES.md`)에 상세 내역을 기록해야 하며, 추가로 Git 버전 관리 반영 및 Convex DB 백엔드 연동/배포(`npx convex dev` 또는 `deploy` 등을 통한 스키마 및 실시간 데이터 갱신) 프로세스를 수행하여 변경 사항이 데이터베이스 및 백엔드 서비스와 실시간 동기화되도록 조치해야 합니다.

## 캐릭터 설계 및 밸런스 필수 규칙

- 캐릭터 추가·수정 전에 [지역 구간 지도](docs/CHARACTERS.md), [전체 로스터](docs/game-design/CHARACTER_ROSTER.md), [공통 전투 표준](docs/game-design/CHARACTER_SYSTEM.md), [신규 생성 절차](docs/game-design/CHARACTER_CREATION_GUIDE.md)를 읽는다.
- 등록 캐릭터는 `PlayableCharacterConfig`를 사용한다. 피해 유형 7종, 행동·발동·강약점 프로필을 제공하고, 기본 스탯의 단위와 `CHARACTER_STAT_LIMITS`를 지킨다. UI에는 런타임과 같은 기본값 공급원을 사용한다.
- 전체 캐릭터를 비교해 핵심 정체성과 고유 스킬을 보존한다. 기존 전투 물리·훅을 재사용하며, 공통 공식을 변경할 경우 상대별·전장별 파급 근거를 남긴다.
- 스킬은 중첩 상한 또는 유한한 종료 조건, 죽음·부활·팀·소환자·면역·반사·동시 적용을 검증한다. 피해·상태이상과 표적 규칙을 구분한다.
- 수치 또는 메커니즘 변경 전후에는 [밸런스 테스트](docs/BALANCE_TESTING.md)를 동일 조건으로 실행하고, 신규 캐릭터의 모든 상대 조합과 미러전은 별도 시드로도 확인한다. 통과한 테스트와 실패·미실행 항목을 구분하고 승률을 조작하거나 추정치를 실측으로 표시하지 않는다.
- 변경 후 로스터, [피해 유형 상성](docs/MATCHUPS.md), [실측 상성](docs/game-design/MATCHUP_MATRIX.md), [변경 이력](docs/game-design/BALANCE_CHANGELOG.md) 중 영향을 받은 문서를 갱신한다.
