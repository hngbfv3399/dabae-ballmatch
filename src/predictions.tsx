import { ConvexAuthProvider, useAuthActions } from "@convex-dev/auth/react";
import { ConvexReactClient, useConvexAuth, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { api } from "../convex/_generated/api";
import { availableCharacters } from "./characterManager";

const characters = new Map(availableCharacters.map((character) => [character.id, character]));

function displayName(id: string | null) {
  return id ? characters.get(id)?.name ?? id : "무승부";
}

function messageFor(error: unknown, fallback: string) {
  return error instanceof ConvexError && typeof error.data === "string" ? error.data : fallback;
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
      <p>로그인하고 1대1 경기의 승자를 맞혀 포인트를 모아 보세요.</p>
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
  const [now, setNow] = useState(Date.now);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const round = board?.round;

  useEffect(() => {
    if (round?.status !== "open") return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [round?._id, round?.status]);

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
  const accepting = round?.status === "open" && secondsLeft > 0;
  const won = Boolean(round?.result?.winnerId && round.result.winnerId === board.pickedCharacterId);
  return (
    <>
      <div className="prediction-balance">
        <span>내 포인트 <strong>{board.points.toLocaleString("ko-KR")} P</strong></span>
        <button className="prediction-secondary" type="button" disabled={pending} onClick={() => void run(signOut)}>로그아웃</button>
      </div>
      {round && (
        <section className="prediction-match" aria-label="이번 경기">
          <div className="prediction-match-label">
            <span>서버 1대1</span>
            <strong>{accepting ? `마감까지 ${secondsLeft}초` : round.status === "open" ? "결과 계산 중" : "경기 종료"}</strong>
          </div>
          <div className="prediction-fighters">
            {round.participants.map((id, index) => (
              <button className="prediction-fighter" type="button" key={id}
                aria-pressed={board.pickedCharacterId === id}
                disabled={pending || !accepting || board.pickedCharacterId !== null}
                onClick={() => void run(() => submitPick({ roundId: round._id, characterId: id }))}>
                <span className="prediction-dot" style={{ backgroundColor: characters.get(id)?.color }} />
                <strong>{displayName(id)}</strong>
                {round.result && <span>남은 HP {round.result.remainingHp[index]}</span>}
                {board.pickedCharacterId === id && <span>내 선택</span>}
              </button>
            ))}
          </div>
          {accepting && (board.pickedCharacterId
            ? <p>선택을 저장했어요. 마감 후 결과가 표시됩니다.</p>
            : <p>승자 한 명을 선택하세요. 적중하면 +{board.reward} P.</p>)}
          {round.status === "cancelled" && <p>경기를 마치지 못했어요. 새 경기를 열 수 있어요.</p>}
          {round.result && (
            <p className="prediction-result" role="status">
              {round.result.winnerId ? `${displayName(round.result.winnerId)} 승리` : "무승부"}
              {won && (board.earnedPoints > 0 ? ` · +${board.earnedPoints} P` : " · 포인트 정산 중")}
              {board.pickedCharacterId && round.result.winnerId && !won && " · 예측 실패"}
            </p>
          )}
        </section>
      )}
      {board.previous && (
        <p className="prediction-previous">지난 예측 · {displayName(board.previous.pickedCharacterId)} 선택
          {" · "}{board.previous.winnerId ? `${displayName(board.previous.winnerId)} 승리` : "무승부"}
          {board.previous.earnedPoints > 0 && ` · +${board.previous.earnedPoints} P`}
        </p>
      )}
      {message && <p className="prediction-error" role="alert">{message}</p>}
      {round?.status !== "open" && (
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
  createRoot(container).render(<ConvexAuthProvider client={client}><Predictions /></ConvexAuthProvider>);
}
