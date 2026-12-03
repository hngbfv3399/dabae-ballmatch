import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { gunzipSync, strFromU8 } from "fflate/browser";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { getBattleBaseStatEntries } from "./battleStatDisplay";
import { availableCharacters } from "./characterManager";
import { summonOwnerId } from "./characters/targeting";
import { describeRecordedEquipment, ITEM_GRADES } from "./maingame/equipmentCatalog";
import { DUEL_FRAME_RATE, restoreDuelReferences } from "./maingame/duelPlayback";
import type { DuelFrame } from "./maingame/duelPlayback";
import { GameLounge } from "./maingame/gameLounge";
import { createStatusList, getCharacterStatusEffects } from "./maingame/statusEffects";
import { defaultArena } from "./maps";

const configs = new Map(availableCharacters.map((character) => [character.id, character]));

export function PredictionArena({ roundId, startsAt }: { roundId: Id<"predictionRounds">; startsAt: number }) {
  const url = useQuery(api.predictions.getPlayback, { roundId });
  const canvas = useRef<HTMLCanvasElement>(null);
  const statusPanel = useRef<HTMLDivElement>(null);
  const [countdown, setCountdown] = useState<number>();
  const [startingFighters, setStartingFighters] = useState<DuelFrame["characters"]>([]);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!url || !canvas.current) return;
    const surface = canvas.current;
    const controller = new AbortController();
    let arena: GameLounge | undefined;
    let animation: number | undefined;

    async function watch(playbackUrl: string) {
      const response = await fetch(playbackUrl, { signal: controller.signal });
      if (!response.ok) throw new Error("Could not load the match");
      const data = new Uint8Array(await response.arrayBuffer());
      if (controller.signal.aborted) return;
      const frames: DuelFrame[] = JSON.parse(strFromU8(gunzipSync(data)));
      if (!frames.length) throw new Error("The match has no frames");
      setStartingFighters(frames[0].characters.filter((fighter) => !summonOwnerId(fighter)));
      arena = new GameLounge(surface, (fighters, time) => {
        const panel = statusPanel.current;
        if (!panel) return;
        const visible = fighters.filter((fighter) => !summonOwnerId(fighter)).flatMap((fighter) => {
          const effects = getCharacterStatusEffects(fighter, time, fighters);
          if (!effects.length) return [];
          const card = panel.ownerDocument.createElement("div");
          const name = panel.ownerDocument.createElement("strong");
          name.textContent = fighter.name;
          card.append(name, createStatusList(effects));
          return [card];
        });
        panel.replaceChildren(...visible);
        panel.hidden = visible.length === 0;
      }, () => {}, () => {});
      let lastFrame = -1;
      let lastCountdown: number | undefined;
      const restored = new WeakSet<DuelFrame>();

      function draw() {
        const elapsed = Math.max(0, Date.now() - startsAt);
        const index = Math.min(frames.length - 1, Math.floor(elapsed * DUEL_FRAME_RATE / 1000));
        if (index !== lastFrame) {
          const frame = frames[index];
          // A clock correction can revisit a frame. Restore its references only once.
          if (!restored.has(frame)) {
            restoreDuelReferences(frame);
            restored.add(frame);
          }
          try {
            arena?.renderDuelFrame(frame, configs);
          } catch {
            setError(true);
            return;
          }
          lastFrame = index;
          const seconds = Math.ceil(frame.prepSeconds);
          if (seconds !== lastCountdown) {
            lastCountdown = seconds;
            setCountdown(seconds);
          }
        }
        if (index < frames.length - 1) animation = requestAnimationFrame(draw);
      }
      draw();
    }

    void watch(url).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => {
      controller.abort();
      if (animation !== undefined) cancelAnimationFrame(animation);
      arena?.stop();
    };
  }, [url, startsAt, attempt]);

  return (
    <>
      <div className="prediction-arena game-lounge-wrapper">
        <div className="arena-surface">
          <canvas ref={canvas} width={defaultArena.width} height={defaultArena.height} aria-label="1대1 경기 화면" />
          <div className="arena-effects" aria-hidden="true" />
        </div>
        {countdown !== undefined && countdown > 0 && <div className="prediction-countdown" aria-hidden="true">{countdown}</div>}
        {!error && url !== null && countdown === undefined && <p className="prediction-arena-message" role="status">전투 화면을 불러오는 중…</p>}
        {(error || url === null) && (
          <div className="prediction-arena-message">
            <p role="status">전투 화면을 불러오지 못했어요.</p>
            {error && <button type="button" className="prediction-secondary" onClick={() => {
              setError(false);
              setCountdown(undefined);
              setStartingFighters([]);
              setAttempt((count) => count + 1);
            }}>다시 불러오기</button>}
          </div>
        )}
      </div>
      {!error && <div className="prediction-live-status" ref={statusPanel} role="group" aria-label="참가자 상태 효과" hidden />}
      {!error && url && startingFighters.length > 0 && (
        <section aria-label="참가자 기본 스탯">
          <h3 className="battle-stat-heading">기본 스탯</h3>
          <div className="prediction-battle-stats">
            {startingFighters.map((fighter) => (
              <div key={fighter.id}>
                <strong>{fighter.name}</strong>
                <dl className="battle-stat-list" aria-label={`${fighter.name} 기본 스탯`}>
                  {getBattleBaseStatEntries(fighter).map(([label, value]) => (
                    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </section>
      )}
      {!error && url && startingFighters.some(({ battleItems }) => battleItems?.equipment.length) && (
        <details className="prediction-equipment">
          <summary>시작 장비 보기</summary>
          <div className="prediction-equipment-fighters">
            {startingFighters.filter(({ battleItems }) => battleItems?.equipment.length).map(({ id, name, battleItems }) => (
              <div key={id}>
                <strong>{name}</strong>
                <dl className="hud-item-details battle-equipment-grid" aria-label={`${name} 시작 장비`}>
                  {battleItems?.equipment.map((item) => (
                    <div className="hud-item-detail" data-item-grade={item.grade} key={item.name}>
                      <dt>{ITEM_GRADES[item.grade].label} · {item.name}</dt>
                      <dd>{describeRecordedEquipment(item)}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </div>
        </details>
      )}
    </>
  );
}
