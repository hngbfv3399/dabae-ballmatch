# 캐릭터 소스 구간 맵

캐릭터를 변경하기 전에 구간을 찾는다. 수치만 조정하는 경우 `CONSTANTS`만 읽는다. 캐릭터 훅을 고칠 때는 필요한 구간만 열고, 위치가 달라졌으면 `rg -n "#region" <파일>`로 확인한다. [현행 로스터](game-design/CHARACTER_ROSTER.md) · [캐릭터 설계 표준](game-design/CHARACTER_SYSTEM.md)

| 캐릭터 | 파일 | 구간 시작 줄 | 핵심 행동 |
| --- | --- | --- | --- |
| 도윤 | [`doyun/normal.ts`](../src/characters/doyun/normal.ts) | `TYPES` 6, `CONSTANTS` 13, `HELPERS` 26, `CONFIG` 39, `SKILL_TRIGGER` 59, `UPDATE` 72, `COLLISION` 101, `DAMAGE` 125, `DEATH` 134, `RENDER` 138 | 이동 거리와 교전 충격을 모아 하나의 덩크 궤도에 싣는다. |
| 지호 | [`jiho/normal.ts`](../src/characters/jiho/normal.ts) | `TYPES` 5, `CONSTANTS` 15, `HELPERS` 28, `CONFIG` 40, `SKILL_TRIGGER` 60, `UPDATE` 69, `BASIC_ATTACK` 116, `DAMAGE` 122, `DEATH` 147, `RENDER` 155 | 실제 피격과 평타 기록이 다음 프로그램을 결정한다. |
| 수 | [`su/normal.ts`](../src/characters/su/normal.ts) | `TYPES` 7, `CONSTANTS` 14, `HELPERS` 28, `CONFIG` 38, `SKILL_TRIGGER` 59, `UPDATE` 72, `COLLISION` 120, `DEATH` 126, `RENDER` 133 | 장거리에서 사격선을 먼저 고정하고 탄환을 발사한다. |
| 찬익 | [`chanik/normal.ts`](../src/characters/chanik/normal.ts) | `TYPES` 7, `CONSTANTS` 14, `HELPERS` 26, `CONFIG` 38, `SKILL_TRIGGER` 58, `UPDATE` 65, `DEATH` 107, `RENDER` 111 | 세 번의 예측 포격으로 이동 가능한 공간을 줄인다. |
| 찬휘 | [`chanhwi/normal.ts`](../src/characters/chanhwi/normal.ts) | `TYPES` 6, `CONSTANTS` 12, `HELPERS` 26, `CONFIG` 35, `SKILL_TRIGGER` 55, `UPDATE` 65, `COLLISION` 93, `DAMAGE` 99, `DEATH` 110, `RENDER` 114 | 접근 충격과 HP 피해를 척력 방출의 압력으로 바꾼다. |
| 동준 | [`dongjun/normal.ts`](../src/characters/dongjun/normal.ts) | `TYPES` 5, `CONSTANTS` 12, `HELPERS` 28, `CONFIG` 52, `SKILL_TRIGGER` 72, `UPDATE` 95, `BASIC_ATTACK` 119, `COLLISION` 135, `DAMAGE` 151, `DEATH` 163, `RENDER` 167 | 유효한 교전 행동을 누적해 다음 계급과 작전을 얻는다. |
| 세연 | [`seyeon/normal.ts`](../src/characters/seyeon/normal.ts) | `TYPES` 6, `CONSTANTS` 13, `HELPERS` 25, `CONFIG` 30, `SKILL_TRIGGER` 50, `UPDATE` 60, `DEATH` 91, `RENDER` 95 | 같은 적을 연속 박자로 맞혀 짧은 매혹과 추가 타격을 만든다. |
| 은수 | [`eunsu/normal.ts`](../src/characters/eunsu/normal.ts) | `TYPES` 7, `CONSTANTS` 15, `HELPERS` 29, `CONFIG` 51, `SKILL_TRIGGER` 71, `UPDATE` 97, `COLLISION` 144, `DEATH` 152, `RENDER` 156 | 이전 이동을 따라오는 분신과 연결선을 만들어 양쪽에서 협공한다. |
| 명석 | [`myeongseok/normal.ts`](../src/characters/myeongseok/normal.ts) | `TYPES` 6, `CONSTANTS` 11, `HELPERS` 24, `CONFIG` 67, `SKILL_TRIGGER` 87, `UPDATE` 98, `BASIC_ATTACK` 118, `DEATH` 125, `RENDER` 129 | 벽과 적을 거치는 볼링공의 경로로 다음 적중을 강화한다. |
| 주주 | [`juju/normal.ts`](../src/characters/juju/normal.ts) | `TYPES` 7, `CONSTANTS` 12, `HELPERS` 26, `CONFIG` 39, `SKILL_TRIGGER` 59, `UPDATE` 68, `DAMAGE` 106, `DEATH` 126, `RENDER` 130 | 인력으로 끌어들인 적을 공전시키고 중심에서 장을 붕괴시킨다. |
| 몽실 | [`mongshil/normal.ts`](../src/characters/mongshil/normal.ts) | `TYPES` 7, `CONSTANTS` 13, `HELPERS` 26, `CONFIG` 31, `SKILL_TRIGGER` 51, `UPDATE` 62, `BASIC_ATTACK` 96, `DEATH` 105, `RENDER` 109 | 가위질로 묻힌 촉매를 독성 영역에서 반응시킨다. |
| 지우 | [`jiwoo/normal.ts`](../src/characters/jiwoo/normal.ts) | `TYPES` 6, `CONSTANTS` 11, `HELPERS` 23, `CONFIG` 39, `SKILL_TRIGGER` 59, `UPDATE` 67, `DAMAGE` 98, `DEATH` 111, `RENDER` 115 | 최근 피해 방향을 기록하고 거울 방어가 끝난 뒤 반향을 발사한다. |
| 준석 | [`junseok/normal.ts`](../src/characters/junseok/normal.ts) | `TYPES` 7, `CONSTANTS` 15, `HELPERS` 28, `CONFIG` 40, `SKILL_TRIGGER` 60, `UPDATE` 80, `BASIC_ATTACK` 109, `COLLISION` 113, `DEATH` 117, `RENDER` 121 | 적의 이동 경로를 가로지르는 경계선을 설치한다. |
| 가은 | [`gaeun/normal.ts`](../src/characters/gaeun/normal.ts) | `TYPES` 7, `CONSTANTS` 13, `HELPERS` 26, `CONFIG` 37, `SKILL_TRIGGER` 57, `UPDATE` 73, `COLLISION` 118, `DAMAGE` 122, `DEATH` 128, `RENDER` 132 | 활공 자원을 소모해 공중 경로를 수정하고 착지 피해를 준다. |
| 윤지 | [`yunji/normal.ts`](../src/characters/yunji/normal.ts) | `TYPES` 7, `CONSTANTS` 15, `HELPERS` 28, `CONFIG` 44, `SKILL_TRIGGER` 64, `UPDATE` 83, `COLLISION` 118, `DEATH` 133, `RENDER` 137 | 벽과 적의 반동으로 월광을 모아 현재 이동 방향을 검격으로 남긴다. |
| 승환 | [`seunghwan/normal.ts`](../src/characters/seunghwan/normal.ts) | `TYPES` 6, `CONSTANTS` 14, `HELPERS` 27, `CONFIG` 48, `SKILL_TRIGGER` 68, `UPDATE` 81, `COLLISION` 144, `DAMAGE` 161, `DEATH` 170, `RENDER` 174 | 짧은 돌진 접촉을 포획 준비와 난타, 던지기로 이어간다. |
| 현쿤 | [`hyeonkun/normal.ts`](../src/characters/hyeonkun/normal.ts) | `TYPES` 6, `CONSTANTS` 11, `HELPERS` 24, `CONFIG` 31, `SKILL_TRIGGER` 51, `UPDATE` 61, `BASIC_ATTACK` 90, `DEATH` 98, `RENDER` 102 | 연막으로 자동 조준을 피하며 노출과 투척 타이밍을 조절한다. |
| 요지 | [`yoji/normal.ts`](../src/characters/yoji/normal.ts) | `TYPES` 5, `CONSTANTS` 10, `HELPERS` 23, `CONFIG` 28, `SKILL_TRIGGER` 48, `UPDATE` 57, `COLLISION` 80, `DEATH` 102, `RENDER` 106 | 같은 적과 반복 접촉해 쌓인 표식을 짧은 교란으로 방출한다. |
| 영찬 | [`youngchan/normal.ts`](../src/characters/youngchan/normal.ts) | `TYPES` 6, `CONSTANTS` 12, `HELPERS` 26, `CONFIG` 35, `SKILL_TRIGGER` 55, `UPDATE` 65, `COLLISION` 129, `DEATH` 137, `RENDER` 144 | 연결로 빼앗은 실제 체력을 회복과 종이컵 자원에 나눈다. |
