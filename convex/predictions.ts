import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { availableCharacters, createCharacterState } from "../src/characterManager";
import { GameLounge } from "../src/maingame/gameLounge";
import { defaultArena } from "../src/maps";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";

const PREDICTION_WINDOW_MS = 30_000;
const STARTING_POINTS = 100;
const LEGACY_CORRECT_PREDICTION_POINTS = 10;
const AWARD_BATCH_SIZE = 64;

async function requireUser(ctx: MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("로그인이 필요해요.");
  return userId;
}

function findPick(ctx: QueryCtx, roundId: Id<"predictionRounds">, userId: Id<"users">) {
  return ctx.db.query("predictionPicks")
    .withIndex("by_roundId_and_userId", (q) => q.eq("roundId", roundId).eq("userId", userId))
    .unique();
}

function findScore(ctx: QueryCtx, userId: Id<"users">) {
  return ctx.db.query("predictionScores")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

function availablePoints(score: Doc<"predictionScores"> | null): number {
  return (score?.points ?? 0) + (score?.startingPointsGranted ? 0 : STARTING_POINTS);
}

async function saveBalance(ctx: MutationCtx, userId: Id<"users">, score: Doc<"predictionScores"> | null, points: number) {
  const balance = { points, startingPointsGranted: true };
  if (score) await ctx.db.patch("predictionScores", score._id, balance);
  else await ctx.db.insert("predictionScores", { userId, ...balance });
}

function payout(round: Doc<"predictionRounds">, pick: Doc<"predictionPicks">): number {
  const winnerId = round.result?.winnerId;
  if (round.status === "cancelled" || winnerId === null) return pick.stake ?? 0;
  if (winnerId !== pick.characterId) return 0;
  return pick.stake === undefined ? LEGACY_CORRECT_PREDICTION_POINTS : pick.stake * 2;
}

function summarizePick(round: Doc<"predictionRounds">, pick: Doc<"predictionPicks">) {
  const credit = payout(round, pick);
  return {
    characterId: pick.characterId,
    stake: pick.stake ?? null,
    netPoints: round.status === "open" || (!pick.awarded && credit > 0) ? null : credit - (pick.stake ?? 0),
  };
}

export const getBoard = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const [round, score, lastPick] = await Promise.all([
      ctx.db.query("predictionRounds").order("desc").first(),
      findScore(ctx, userId),
      ctx.db.query("predictionPicks").withIndex("by_userId", (q) => q.eq("userId", userId)).order("desc").first(),
    ]);
    const pick = round ? await findPick(ctx, round._id, userId) : null;
    const previousRound = lastPick && lastPick.roundId !== round?._id
      ? await ctx.db.get("predictionRounds", lastPick.roundId) : null;
    return {
      round,
      pick: round && pick ? summarizePick(round, pick) : null,
      points: availablePoints(score),
      previous: previousRound && lastPick ? {
        status: previousRound.status,
        winnerId: previousRound.result?.winnerId ?? null,
        pick: summarizePick(previousRound, lastPick),
      } : null,
    };
  },
});

export const openRound = mutation({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    const latest = await ctx.db.query("predictionRounds").order("desc").first();
    if (latest?.status === "open" || latest?.payoutsComplete === false) return latest._id;

    const leftIndex = Math.floor(Math.random() * availableCharacters.length);
    const rightOffset = 1 + Math.floor(Math.random() * (availableCharacters.length - 1));
    const rightIndex = (leftIndex + rightOffset) % availableCharacters.length;
    const closesAt = Date.now() + PREDICTION_WINDOW_MS;
    const roundId = await ctx.db.insert("predictionRounds", {
      participants: [availableCharacters[leftIndex].id, availableCharacters[rightIndex].id],
      status: "open",
      closesAt,
    });
    await ctx.scheduler.runAt(closesAt, internal.predictions.settleRound, { roundId });
    return roundId;
  },
});

export const submitPick = mutation({
  args: { roundId: v.id("predictionRounds"), characterId: v.string(), stake: v.number() },
  handler: async (ctx, { roundId, characterId, stake }) => {
    const userId = await requireUser(ctx);
    if (!Number.isSafeInteger(stake) || stake < 1) throw new ConvexError("걸 포인트는 1 이상의 정수여야 해요.");
    const [round, existing] = await Promise.all([
      ctx.db.get("predictionRounds", roundId),
      findPick(ctx, roundId, userId),
    ]);
    if (existing) {
      if (existing.characterId === characterId && existing.stake === stake) return;
      throw new ConvexError("이미 이번 경기에 포인트를 걸었어요.");
    }
    if (!round || round.status !== "open" || Date.now() >= round.closesAt) {
      throw new ConvexError("예측 시간이 끝났어요.");
    }
    if (!round.participants.includes(characterId)) {
      throw new ConvexError("이번 경기에 참가하는 캐릭터를 골라 주세요.");
    }
    const score = await findScore(ctx, userId);
    const balance = availablePoints(score);
    if (stake > balance) throw new ConvexError("보유한 포인트보다 많이 걸 수 없어요.");
    if (!Number.isSafeInteger(balance + stake)) throw new ConvexError("걸 포인트가 너무 커요.");
    await saveBalance(ctx, userId, score, balance - stake);
    await ctx.db.insert("predictionPicks", { roundId, userId, characterId, stake, awarded: false });
  },
});

export const settleRound = internalMutation({
  args: { roundId: v.id("predictionRounds") },
  handler: async (ctx, { roundId }) => {
    const round = await ctx.db.get("predictionRounds", roundId);
    if (!round || round.status !== "open" || Date.now() < round.closesAt) return;
    const [leftId, rightId] = round.participants;
    const left = availableCharacters.find((character) => character.id === leftId);
    const right = availableCharacters.find((character) => character.id === rightId);
    let result: Doc<"predictionRounds">["result"];
    if (left && right) {
      try {
        const { width, height } = defaultArena;
        const match = new GameLounge({ width, height }, () => {}, () => {}, () => {});
        const duel = match.runHeadlessDuel([
          createCharacterState(left, 0, 2, width, height),
          createCharacterState(right, 1, 2, width, height),
        ]);
        const remainingHp = [leftId, rightId].map((id) => {
          const hp = duel.characters.find((character) => character.id === id)?.hp ?? 0;
          if (!Number.isFinite(hp)) throw new Error("Invalid HP in prediction duel");
          return Math.max(0, Math.round(hp));
        });
        result = { winnerId: duel.winnerId, remainingHp };
      } catch (error) {
        console.error("Prediction duel failed", error);
      }
    }

    await ctx.db.patch("predictionRounds", roundId, result
      ? { status: "settled", result, payoutsComplete: false }
      : { status: "cancelled", payoutsComplete: false });
    await ctx.scheduler.runAfter(0, internal.predictions.awardPoints, { roundId });
  },
});

export const awardPoints = internalMutation({
  args: { roundId: v.id("predictionRounds") },
  handler: async (ctx, { roundId }) => {
    const round = await ctx.db.get("predictionRounds", roundId);
    if (!round || round.status === "open" || round.payoutsComplete) return;
    const picks = await ctx.db.query("predictionPicks")
      .withIndex("by_roundId_and_awarded", (q) => q.eq("roundId", roundId).eq("awarded", false))
      .take(AWARD_BATCH_SIZE);

    for (const pick of picks) {
      const credit = payout(round, pick);
      if (credit > 0) {
        const score = await findScore(ctx, pick.userId);
        await saveBalance(ctx, pick.userId, score, availablePoints(score) + credit);
      }
      await ctx.db.patch("predictionPicks", pick._id, { awarded: true });
    }
    if (picks.length === AWARD_BATCH_SIZE) {
      await ctx.scheduler.runAfter(0, internal.predictions.awardPoints, { roundId });
    } else {
      await ctx.db.patch("predictionRounds", roundId, { payoutsComplete: true });
    }
  },
});
