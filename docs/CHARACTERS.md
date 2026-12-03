# 캐릭터 소스 구간 맵

캐릭터를 변경하기 전에 구간을 찾는다. 수치만 조정하는 경우 `CONSTANTS`만 읽는다. 캐릭터 훅을 고칠 때는 필요한 구간만 열고, 위치가 달라졌으면 `rg -n "#region" <파일>`로 확인한다. [현행 로스터](game-design/CHARACTER_ROSTER.md) · [캐릭터 설계 표준](game-design/CHARACTER_SYSTEM.md)

| 캐릭터 | 파일 | 구간 시작 줄 | 핵심 행동 |
| --- | --- | --- | --- |
| 도윤 | [`doyun/normal.ts`](../src/characters/doyun/normal.ts) | `TYPES` 7, `CONSTANTS` 14, `HELPERS` 27, `CONFIG` 40, `SKILL_TRIGGER` 60, `UPDATE` 73, `COLLISION` 102, `DAMAGE` 126, `DEATH` 135, `RENDER` 139 | 이동 거리와 교전 충격을 모아 하나의 덩크 궤도에 싣는다. |
| 지호 | [`jiho/normal.ts`](../src/characters/jiho/normal.ts) | `TYPES` 7, `CONSTANTS` 17, `HELPERS` 30, `CONFIG` 42, `SKILL_TRIGGER` 62, `UPDATE` 71, `BASIC_ATTACK` 118, `DAMAGE` 124, `DEATH` 149, `RENDER` 157 | 실제 피격과 평타 기록이 다음 프로그램을 결정한다. |
| 수 | [`su/normal.ts`](../src/characters/su/normal.ts) | `TYPES` 8, `CONSTANTS` 15, `HELPERS` 29, `CONFIG` 39, `SKILL_TRIGGER` 60, `UPDATE` 73, `COLLISION` 122, `DEATH` 128, `RENDER` 135 | 장거리에서 사격선을 먼저 고정하고 탄환을 발사한다. |
| 찬익 | [`chanik/normal.ts`](../src/characters/chanik/normal.ts) | `TYPES` 7, `CONSTANTS` 14, `HELPERS` 26, `CONFIG` 58, `SKILL_TRIGGER` 78, `UPDATE` 88, `DEATH` 116, `RENDER` 120 | 세 번의 순차 포격으로 이동 가능한 공간을 줄인다. |
| 찬휘 | [`chanhwi/normal.ts`](../src/characters/chanhwi/normal.ts) | `TYPES` 6, `CONSTANTS` 15, `HELPERS` 37, `CONFIG` 55, `SKILL_TRIGGER` 76, `UPDATE` 84, `DAMAGE` 105, `DEATH` 115, `RENDER` 119 | 시전한 위치에서 척력을 모아 전장 전체에 거리별 충격파를 방출한다. |
| 동준 | [`dongjun/normal.ts`](../src/characters/dongjun/normal.ts) | `TYPES` 6, `CONSTANTS` 13, `HELPERS` 29, `CONFIG` 53, `SKILL_TRIGGER` 73, `UPDATE` 96, `BASIC_ATTACK` 120, `COLLISION` 136, `DAMAGE` 152, `DEATH` 164, `RENDER` 168 | 유효한 교전 행동을 누적해 다음 계급과 작전을 얻는다. |
| 세연 | [`seyeon/normal.ts`](../src/characters/seyeon/normal.ts) | `TYPES` 7, `CONSTANTS` 14, `HELPERS` 26, `CONFIG` 31, `SKILL_TRIGGER` 51, `UPDATE` 61, `DEATH` 92, `RENDER` 96 | 같은 적을 연속 박자로 맞혀 짧은 매혹과 추가 타격을 만든다. |
| 은수 | [`eunsu/normal.ts`](../src/characters/eunsu/normal.ts) | `TYPES` 8, `CONSTANTS` 16, `HELPERS` 30, `CONFIG` 52, `SKILL_TRIGGER` 72, `UPDATE` 98, `COLLISION` 145, `DEATH` 153, `RENDER` 157 | 이전 이동을 따라오는 분신과 연결선을 만들어 양쪽에서 협공한다. |
| 명석 | [`myeongseok/normal.ts`](../src/characters/myeongseok/normal.ts) | `TYPES` 8, `CONSTANTS` 13, `HELPERS` 26, `CONFIG` 69, `SKILL_TRIGGER` 89, `UPDATE` 100, `BASIC_ATTACK` 120, `DEATH` 127, `RENDER` 131 | 벽과 적을 거치는 볼링공의 경로로 다음 적중을 강화한다. |
| 주주 | [`juju/normal.ts`](../src/characters/juju/normal.ts) | `TYPES` 8, `CONSTANTS` 14, `HELPERS` 30, `CONFIG` 58, `SKILL_TRIGGER` 78, `UPDATE` 91, `DAMAGE` 125, `DEATH` 147, `RENDER` 151 | 인력으로 끌어들인 적을 공전시키고 중심에서 장을 붕괴시킨다. |
| 몽실 | [`mongshil/normal.ts`](../src/characters/mongshil/normal.ts) | `TYPES` 8, `CONSTANTS` 14, `HELPERS` 27, `CONFIG` 32, `SKILL_TRIGGER` 52, `UPDATE` 63, `BASIC_ATTACK` 97, `DEATH` 106, `RENDER` 110 | 가위질로 묻힌 촉매를 독성 영역에서 반응시킨다. |
| 지우 | [`jiwoo/normal.ts`](../src/characters/jiwoo/normal.ts) | `TYPES` 7, `CONSTANTS` 12, `HELPERS` 24, `CONFIG` 40, `SKILL_TRIGGER` 60, `UPDATE` 68, `DAMAGE` 99, `DEATH` 112, `RENDER` 116 | 최근 피해 방향을 기록하고 거울 방어가 끝난 뒤 반향을 발사한다. |
| 준석 | [`junseok/normal.ts`](../src/characters/junseok/normal.ts) | `TYPES` 8, `CONSTANTS` 16, `HELPERS` 29, `CONFIG` 41, `SKILL_TRIGGER` 61, `UPDATE` 81, `BASIC_ATTACK` 110, `COLLISION` 114, `DEATH` 118, `RENDER` 122 | 적의 이동 경로를 가로지르는 경계선을 설치한다. |
| 가은 | [`gaeun/normal.ts`](../src/characters/gaeun/normal.ts) | `TYPES` 8, `CONSTANTS` 14, `HELPERS` 27, `CONFIG` 38, `SKILL_TRIGGER` 58, `UPDATE` 74, `COLLISION` 119, `DAMAGE` 123, `DEATH` 129, `RENDER` 133 | 활공 자원을 소모해 공중 경로를 수정하고 착지 피해를 준다. |
| 윤지 | [`yunji/normal.ts`](../src/characters/yunji/normal.ts) | `TYPES` 8, `CONSTANTS` 16, `HELPERS` 29, `CONFIG` 45, `SKILL_TRIGGER` 65, `UPDATE` 84, `COLLISION` 119, `DEATH` 134, `RENDER` 138 | 벽과 적의 반동으로 월광을 모아 현재 이동 방향을 검격으로 남긴다. |
| 승환 | [`seunghwan/normal.ts`](../src/characters/seunghwan/normal.ts) | `TYPES` 7, `CONSTANTS` 15, `HELPERS` 28, `CONFIG` 49, `SKILL_TRIGGER` 69, `UPDATE` 82, `COLLISION` 145, `DAMAGE` 162, `DEATH` 171, `RENDER` 175 | 짧은 돌진 접촉을 포획 준비와 난타, 던지기로 이어간다. |
| 현쿤 | [`hyeonkun/normal.ts`](../src/characters/hyeonkun/normal.ts) | `TYPES` 7, `CONSTANTS` 12, `HELPERS` 25, `CONFIG` 32, `SKILL_TRIGGER` 52, `UPDATE` 62, `BASIC_ATTACK` 91, `DEATH` 99, `RENDER` 103 | 연막으로 자동 조준을 피하며 노출과 투척 타이밍을 조절한다. |
| 요지 | [`yoji/normal.ts`](../src/characters/yoji/normal.ts) | `TYPES` 6, `CONSTANTS` 11, `HELPERS` 24, `CONFIG` 29, `SKILL_TRIGGER` 49, `UPDATE` 58, `COLLISION` 81, `DEATH` 103, `RENDER` 107 | 같은 적과 반복 접촉해 쌓인 표식을 짧은 교란으로 방출한다. |
| 영찬 | [`youngchan/normal.ts`](../src/characters/youngchan/normal.ts) | `TYPES` 7, `CONSTANTS` 13, `HELPERS` 27, `CONFIG` 36, `SKILL_TRIGGER` 56, `UPDATE` 66, `COLLISION` 130, `DEATH` 138, `RENDER` 145 | 연결로 빼앗은 실제 체력을 회복과 종이컵 자원에 나눈다. |
| 세운 | [`seun/normal.ts`](../src/characters/seun/normal.ts) | `TYPES` 7, `CONSTANTS` 25, `HELPERS` 43, `CONFIG` 172, `SKILL_TRIGGER` 199, `UPDATE` 208, `BASIC_ATTACK` 263, `COLLISION` 274, `DAMAGE` 288, `DEATH` 297, `RENDER` 302 | 해와 팔로 교전하고, 자유롭게 드나드는 영역에서 참격한 뒤 소진된다. [상세 설계](game-design/characters/SEUN.md) |
