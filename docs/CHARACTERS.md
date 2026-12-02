# 캐릭터 소스 구간 맵

캐릭터를 변경하기 전에 구간을 찾는다. 수치만 조정하는 경우 `CONSTANTS`만 읽는다. 캐릭터 훅을 고칠 때는 필요한 구간만 열고, 위치가 달라졌으면 `rg -n "#region" <파일>`로 확인한다. [현행 로스터](game-design/CHARACTER_ROSTER.md) · [캐릭터 설계 표준](game-design/CHARACTER_SYSTEM.md)

| 캐릭터 | 파일 | 역할 | 구간 시작 줄 | 핵심 행동 |
| --- | --- | --- | --- | --- |
| 도윤 | [`doyun/normal.ts`](../src/characters/doyun/normal.ts) | Juggernaut | `TYPES` 9, `CONSTANTS` 13, `CONFIG` 42, `SKILL_TRIGGER` 71, `UPDATE` 86, `COLLISION` 135, `DAMAGE` 145, `RENDER` 163, `HELPERS` 201 | 짧게 노린 뒤 덩크 궤도 고정 |
| 지호 | [`jiho/normal.ts`](../src/characters/jiho/normal.ts) | Specialist | `TYPES` 6, `CONSTANTS` 10, `CONFIG` 48, `BASIC_ATTACK` 77, `SKILL_TRIGGER` 103, `UPDATE` 115, `DAMAGE` 254, `RENDER` 266 | 벽 반사 · 컴파일 중 정지 |
| 수 | [`su/normal.ts`](../src/characters/su/normal.ts) | Sniper | `TYPES` 6, `CONSTANTS` 20, `HELPERS` 48, `CONFIG` 97, `SKILL_TRIGGER` 126, `UPDATE` 161, `DAMAGE` 199, `RENDER` 211 | 저격 뒤 표적의 반대 방향으로 이탈 |
| 찬익 | [`chanik/normal.ts`](../src/characters/chanik/normal.ts) | Nuker | `TYPES` 7, `CONSTANTS` 31, `CONFIG` 58, `SKILL_TRIGGER` 87, `UPDATE` 106, `DEATH` 203, `RENDER` 212 | 적의 예상 경로에 포격선 배치 |
| 찬휘 | [`chanhwi/normal.ts`](../src/characters/chanhwi/normal.ts) | Nuker | `CONSTANTS` 6, `CONFIG` 51, `SKILL_TRIGGER` 80, `UPDATE` 97, `DAMAGE` 201, `RENDER` 217 | 중앙으로 이동한 뒤 예고된 원 안에 방출 |
| 동준 | [`dongjun/normal.ts`](../src/characters/dongjun/normal.ts) | Juggernaut | `TYPES` 6, `CONSTANTS` 15, `CONFIG` 51, `SKILL_TRIGGER` 80, `UPDATE` 110, `BASIC_ATTACK` 121, `COLLISION` 127, `DEATH` 134, `RENDER` 144, `HELPERS` 176 | 벽과 충돌로 공적을 모으며 순차 진급 |
| 세연 | [`seyeon/normal.ts`](../src/characters/seyeon/normal.ts) | Disabler | `TYPES` 6, `CONSTANTS` 15, `CONFIG` 40, `SKILL_TRIGGER` 69, `UPDATE` 79, `DAMAGE` 116, `RENDER` 136 | 주변에 간격을 두고 유혹 파동 |
| 은수 | [`eunsu/normal.ts`](../src/characters/eunsu/normal.ts) | Summoner | `TYPES` 5, `CONSTANTS` 13, `CONFIG` 42, `SKILL_TRIGGER` 71, `COLLISION` 152, `UPDATE` 168, `DEATH` 176, `RENDER` 192 | 표적의 반대쪽으로 분신을 보내 협공 |
| 명석 | [`myeongseok/normal.ts`](../src/characters/myeongseok/normal.ts) | Sniper | `TYPES` 9, `CONSTANTS` 42, `CONFIG` 72, `SKILL_TRIGGER` 101, `UPDATE` 134, `BASIC_ATTACK` 261, `DEATH` 279, `RENDER` 286 | 볼링공의 첫 벽 반사에서 조향 |
| 주주 | [`juju/normal.ts`](../src/characters/juju/normal.ts) | Disabler | `TYPES` 6, `CONSTANTS` 23, `HELPERS` 57, `CONFIG` 77, `SKILL_TRIGGER` 106, `UPDATE` 126, `DAMAGE` 229, `RENDER` 274 | 나선 흡입 뒤 중심부에서 이동 감속 |
| 몽실 | [`mongshil/normal.ts`](../src/characters/mongshil/normal.ts) | Supporter | `TYPES` 7, `CONSTANTS` 43, `HELPERS` 80, `CONFIG` 109, `SKILL_TRIGGER` 140, `UPDATE` 158, `BASIC_ATTACK` 216, `DEATH` 251, `RENDER` 260 | 가위의 부채꼴과 잔향 구역을 겹침 |
| 지우 | [`jiwoo/normal.ts`](../src/characters/jiwoo/normal.ts) | Disabler | `TYPES` 6, `CONSTANTS` 18, `HELPERS` 48, `CONFIG` 69, `SKILL_TRIGGER` 90, `UPDATE` 105, `BASIC_ATTACK` 134, `DAMAGE` 161, `DEATH` 186, `RENDER` 196 | 피해를 저장하고 허식의 발동 위치에서 방출 |
| 준석 | [`junseok/normal.ts`](../src/characters/junseok/normal.ts) | Disabler | `TYPES` 7, `CONSTANTS` 19, `CONFIG` 53, `SKILL_TRIGGER` 75, `UPDATE` 104, `BASIC_ATTACK` 145, `COLLISION` 157, `DAMAGE` 163, `DEATH` 169, `RENDER` 179 | 예상 경로에 차단점을 잇는 경계선 |
| 가은 | [`gaeun/normal.ts`](../src/characters/gaeun/normal.ts) | Speedster | `TYPES` 6, `CONSTANTS` 20, `HELPERS` 44, `CONFIG` 54, `SKILL_TRIGGER` 79, `UPDATE` 111, `DAMAGE` 146, `DEATH` 152, `RENDER` 156 | 예고 착지점으로 활공하고 같은 방향으로 재가속 |
| 윤지 | [`yunji/normal.ts`](../src/characters/yunji/normal.ts) | Nuker | `TYPES` 8, `CONSTANTS` 22, `CONFIG` 47, `SKILL_TRIGGER` 72, `UPDATE` 80, `COLLISION` 103, `DAMAGE` 128, `DEATH` 134, `RENDER` 142 | 세 번째 벽 반사에서 적 방향으로 한 번 조향 |
| 승환 | [`seunghwan/normal.ts`](../src/characters/seunghwan/normal.ts) | Disabler | `TYPES` 5, `CONSTANTS` 31, `HELPERS` 61, `CONFIG` 137, `SKILL_TRIGGER` 162, `UPDATE` 178, `BASIC_ATTACK` 233, `DEATH` 239, `RENDER` 245 | 가까운 적 위치에 철장을 예고한 뒤 잠금 |
| 현쿤 | [`hyeonkun/normal.ts`](../src/characters/hyeonkun/normal.ts) | Sniper | `TYPES` 7, `CONSTANTS` 31, `HELPERS` 60, `CONFIG` 90, `SKILL_TRIGGER` 117, `UPDATE` 132, `BASIC_ATTACK` 179, `DEATH` 196, `RENDER` 203 | 재떨이가 직진하다 적이 연막에 들어오면 조향 |
| 요지 | [`yoji/normal.ts`](../src/characters/yoji/normal.ts) | Disabler | `TYPES` 7, `CONSTANTS` 26, `HELPERS` 85, `CONFIG` 130, `SKILL_TRIGGER` 156, `UPDATE` 162, `COLLISION` 215, `DEATH` 260, `RENDER` 267 | 게이지가 차면 벽 반사 후 포획 각도를 만듦 |
| 영찬 | [`youngchan/normal.ts`](../src/characters/youngchan/normal.ts) | Juggernaut | `TYPES` 5, `CONSTANTS` 19, `HELPERS` 50, `CONFIG` 84, `SKILL_TRIGGER` 113, `UPDATE` 132, `DAMAGE` 181, `DEATH` 196, `RENDER` 203 | 근접 흡혈 연결 · 빈사 자폭 |
