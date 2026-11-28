import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { availableCharacters, createCharacterState } from "../src/characterManager";
import { GameLounge } from "../src/maingame/gameLounge";
import { defaultArena } from "../src/maps";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";

const PREDICTION_WINDOW_MS = 30_000;
const CORRECT_PREDICTION_POINTS = 10;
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
      pickedCharacterId: pick?.characterId ?? null,
      earnedPoints: pick?.awarded ? CORRECT_PREDICTION_POINTS : 0,
      points: score?.points ?? 0,
      reward: CORRECT_PREDICTION_POINTS,
      previous: previousRound?.result && lastPick ? {
        winnerId: previousRound.result.winnerId,
        pickedCharacterId: lastPick.characterId,
        earnedPoints: lastPick.awarded ? CORRECT_PREDICTION_POINTS : 0,
      } : null,
    };
  },
});

export const openRound = mutation({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    const latest = await ctx.db.query("predictionRounds").order("desc").first();
    if (latest?.status === "open") return latest._id;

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
  args: { roundId: v.id("predictionRounds"), characterId: v.string() },
  handler: async (ctx, { roundId, characterId }) => {
    const userId = await requireUser(ctx);
    const round = await ctx.db.get("predictionRounds", roundId);
    if (!round || round.status !== "open" || Date.now() >= round.closesAt) {
      throw new ConvexError("예측 시간이 끝났어요.");
    }
    if (!round.participants.includes(characterId)) {
      throw new ConvexError("이번 경기에 참가하는 캐릭터를 골라 주세요.");
    }
    const existing = await findPick(ctx, roundId, userId);
    if (existing) {
      if (existing.characterId === characterId) return;
      throw new ConvexError("이미 이번 경기의 승자를 골랐어요.");
    }
    await ctx.db.insert("predictionPicks", { roundId, userId, characterId, awarded: false });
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
    if (!left || !right) {
      await ctx.db.patch("predictionRounds", roundId, { status: "cancelled" });
      return;
    }

    let result: { winnerId: string | null; remainingHp: number[] };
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
      await ctx.db.patch("predictionRounds", roundId, { status: "cancelled" });
      return;
    }

    await ctx.db.patch("predictionRounds", roundId, { status: "settled", result });
    if (result.winnerId) await ctx.scheduler.runAfter(0, internal.predictions.awardPoints, { roundId });
  },
});

export const awardPoints = internalMutation({
  args: { roundId: v.id("predictionRounds") },
  handler: async (ctx, { roundId }) => {
    const round = await ctx.db.get("predictionRounds", roundId);
    const winnerId = round?.result?.winnerId;
    if (round?.status !== "settled" || !winnerId) return;
    const winners = await ctx.db.query("predictionPicks")
      .withIndex("by_roundId_and_characterId_and_awarded", (q) =>
        q.eq("roundId", roundId).eq("characterId", winnerId).eq("awarded", false))
      .take(AWARD_BATCH_SIZE);

    for (const pick of winners) {
      const score = await findScore(ctx, pick.userId);
      if (score) {
        await ctx.db.patch("predictionScores", score._id, { points: score.points + CORRECT_PREDICTION_POINTS });
      } else {
        await ctx.db.insert("predictionScores", { userId: pick.userId, points: CORRECT_PREDICTION_POINTS });
      }
      await ctx.db.patch("predictionPicks", pick._id, { awarded: true });
    }
    if (winners.length === AWARD_BATCH_SIZE) {
      await ctx.scheduler.runAfter(0, internal.predictions.awardPoints, { roundId });
    }
  },
});
