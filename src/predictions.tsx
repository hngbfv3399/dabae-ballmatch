import { ConvexAuthProvider, useAuthActions } from "@convex-dev/auth/react";
import { ConvexReactClient, useConvexAuth, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import type { FunctionReturnType } from "convex/server";
import { createRoot } from "react-dom/client";
import { api } from "../convex/_generated/api";
import { availableCharacters } from "./characterManager";
import { PredictionArena } from "./PredictionArena";

const characters = new Map(availableCharacters.map((character) => [character.id, character]));
const DEFAULT_STAKE = 10;
type Board = NonNullable<FunctionReturnType<typeof api.predictions.getBoard>>;
type Round = NonNullable<Board["round"]>;
type PickSummary = NonNullable<Board["pick"]>;

function displayName(id: string | null) {
  return id ? characters.get(id)?.name ?? id : "무승부";
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : fallback;
}

function formatPoints(points: number) {
  return `${points.toLocaleString("ko-KR")} P`;
}

function resultText(status: Round["status"], winnerId: string | null, pick: PickSummary | null) {
  const result = status === "cancelled" ? "경기 취소" : winnerId ? `${displayName(winnerId)} 승리` : "무승부";
  if (!pick) return result;
  if (pick.netPoints === null) return `${result} · 정산 중`;
  if (pick.netPoints > 0) return `${result} · +${formatPoints(pick.netPoints)} 이익`;
  if (pick.netPoints < 0) return `${result} · −${formatPoints(-pick.netPoints)} 손실`;
  if (!winnerId && pick.stake) return `${result} · ${formatPoints(pick.stake)} 반환`;
  return winnerId ? `${result} · 예측 실패` : result;
}

function LoginForm() {
  const { signIn } = useAuthActions();
  const [flow, setFlow] = useState<"signIn" | "signUp">("signIn");
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const signingUp = flow === "signUp";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    data.set("flow", flow);
    setPending(true);
    setMessage("");
    try {
      await signIn("password", data);
    } catch (error) {
      setMessage(messageFor(error, signingUp ? "가입하지 못했어요. 입력을 확인하거나 로그인해 주세요." : "이메일과 비밀번호를 확인해 주세요."));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="prediction-form" onSubmit={submit}>
      <p>로그인하고 게임 포인트를 걸어 1대1 경기의 승자를 예측하세요.</p>
      <label>이메일<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <label>
        비밀번호
        <input name="password" type="password" autoComplete={signingUp ? "new-password" : "current-password"}
          minLength={8} maxLength={128} required />
      </label>
      {message && <p className="prediction-error" role="alert">{message}</p>}
      <div className="prediction-actions">
        <button className="prediction-primary" disabled={pending} type="submit">
          {pending ? "처리 중…" : signingUp ? "가입하기" : "로그인"}
        </button>
        <button className="prediction-secondary" disabled={pending} type="button" onClick={() => {
          setFlow(signingUp ? "signIn" : "signUp");
          setMessage("");
        }}>{signingUp ? "로그인으로 돌아가기" : "이메일로 가입하기"}</button>
      </div>
    </form>
  );
}

function PredictionBoard() {
  const { signOut } = useAuthActions();
  const board = useQuery(api.predictions.getBoard, {});
  const openRound = useMutation(api.predictions.openRound);
  const submitPick = useMutation(api.predictions.submitPick);
  const claimFreeRefill = useMutation(api.predictions.claimFreeRefill);
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<{ roundId: Round["_id"]; characterId?: string; stake?: string }>();
  const round = board?.round;
  const refillResetAt = board?.refill.resetsAt;

  useEffect(() => {
    if (round?.status !== "open") return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [round?._id, round?.status]);

  useEffect(() => {
    if (refillResetAt === undefined) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, refillResetAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [refillResetAt]);

  async function run(action: () => Promise<unknown>) {
    if (pending) return;
    setPending(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(messageFor(error, "처리 중 문제가 생겼어요. 다시 시도해 주세요."));
    } finally {
      setPending(false);
    }
  }

  if (!board) return <p>승부 예측을 불러오는 중…</p>;

  const secondsLeft = round ? Math.max(0, Math.ceil((round.closesAt - now) / 1000)) : 0;
  const accepting = round?.status === "open" && secondsLeft > 0 && round.participants.every((id) => characters.has(id));
  const finished = round?.status === "settled" || round?.status === "cancelled";
  const activeDraft = draft?.roundId === round?._id ? draft : undefined;
  const stakeInput = activeDraft?.stake ?? String(Math.min(DEFAULT_STAKE, board.points));
  const stake = Number(stakeInput);
  const validStake = Number.isSafeInteger(stake) && stake >= 1 && stake <= board.points &&
    Number.isSafeInteger(board.points + stake);
  const canPick = accepting && !board.pick && board.points > 0;
  const refillsLeft = now >= board.refill.resetsAt ? board.refill.limit : board.refill.remaining;

  function confirmPick(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!round || !activeDraft?.characterId || !canPick || !validStake) return;
    const characterId = activeDraft.characterId;
    void run(() => submitPick({ roundId: round._id, characterId, stake }));
  }
  return (
    <>
      <div className="prediction-wallet">
        <div className="prediction-balance">
          <div role="status">
            <span>내 포인트 <strong>{formatPoints(board.points)}</strong></span>
            <p className="prediction-refill-count">오늘 무료 충전 {refillsLeft}/{board.refill.limit}회 남음</p>
          </div>
          <button className="prediction-secondary" type="button" disabled={pending} onClick={() => void run(signOut)}>로그아웃</button>
        </div>
        {board.points === 0 && (
          refillsLeft === 0 ? <p>한국 시간 자정에 무료 충전 횟수가 초기화돼요.</p>
            : board.refill.waitingForResult ? <p>예측 정산 후 무료로 충전할 수 있어요.</p>
              : <button className="prediction-primary prediction-refill-button" type="button" disabled={pending}
                onClick={() => void run(() => claimFreeRefill({}))}>{formatPoints(board.refill.amount)} 무료 충전</button>
        )}
      </div>
      {round && (
        <section className="prediction-match" aria-label="이번 경기">
          <div className="prediction-match-label">
            <h2>{accepting ? "어느 쪽이 이길까요?" : "1대1 경기"}</h2>
            <strong role="status">{accepting ? `예측 마감까지 ${secondsLeft}초`
              : round.status === "live" ? "실시간 관전" : finished ? "경기 종료" : "전투 준비 중"}</strong>
          </div>
          <form className="prediction-wager" onSubmit={confirmPick}>
            <div className="prediction-fighters">
              {round.participants.map((id, index) => (
                <button className="prediction-fighter" type="button" key={id}
                  aria-pressed={(board.pick?.characterId ?? activeDraft?.characterId) === id}
                  disabled={pending || !canPick}
                  onClick={() => setDraft({ ...activeDraft, roundId: round._id, characterId: id })}>
                  <span className="prediction-dot" style={{ backgroundColor: characters.get(id)?.color }} />
                  <strong>{displayName(id)}</strong>
                  {round.result && <span>남은 HP {round.result.remainingHp[index]}</span>}
                  {board.pick?.characterId === id && <span>내 선택</span>}
                </button>
              ))}
            </div>
            {canPick && (
              <>
                <label className="prediction-stake">
                  걸 포인트
                  <input name="stake" type="number" inputMode="numeric" min={1} max={board.points} step={1}
                    required value={stakeInput} disabled={pending}
                    onChange={(event) => setDraft({ ...activeDraft, roundId: round._id, stake: event.target.value })} />
                </label>
                {validStake && <p className="prediction-return">적중 시 +{formatPoints(stake)} · 실패 시 −{formatPoints(stake)}</p>}
                <button className="prediction-primary" type="submit" disabled={pending || !validStake || !activeDraft?.characterId}>
                  {pending ? "저장 중…" : validStake ? `${formatPoints(stake)} 걸기` : "포인트 걸기"}
                </button>
              </>
            )}
          </form>
          {!finished && board.pick && (
            <p>{board.pick.stake === null ? "승자 선택을 저장했어요." : `${formatPoints(board.pick.stake)}를 걸었어요.`}</p>
          )}
          {round.playback && <PredictionArena key={round._id} roundId={round._id} startsAt={round.playback.startsAt} />}
          {finished && (
            <p className="prediction-result" role="status">
              {resultText(round.status, round.result?.winnerId ?? null, board.pick)}
            </p>
          )}
        </section>
      )}
      {board.previous && (
        <p className="prediction-previous">지난 예측 · {resultText(board.previous.status, board.previous.winnerId, board.previous.pick)}
        </p>
      )}
      {message && <p className="prediction-error" role="alert">{message}</p>}
      {(!round || finished) && round?.payoutsComplete !== false && (
        <button className="prediction-primary" type="button" disabled={pending} onClick={() => void run(openRound)}>
          {pending ? "처리 중…" : "새 경기 열기"}
        </button>
      )}
    </>
  );
}

function Predictions() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  if (isLoading) return <p>로그인 상태를 확인하는 중…</p>;
  return isAuthenticated ? <PredictionBoard /> : <LoginForm />;
}

export function mountPredictions(container: HTMLElement) {
  const client = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);
  const root = createRoot(container);
  return (active: boolean) => root.render(<ConvexAuthProvider client={client}>{active && <Predictions />}</ConvexAuthProvider>);
}
