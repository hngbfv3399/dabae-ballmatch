import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { availableCharacters } from "../src/characterManager";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, mutation, query } from "./_generated/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";

const PREDICTION_WINDOW_MS = 30_000;
const PLAYBACK_LEAD_MS = 1_500;
const PLAYBACK_TIMEOUT_MS = 30_000;
const STARTING_POINTS = 100;
const FREE_REFILL_POINTS = 100;
const DAILY_REFILL_LIMIT = 3;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const KST_OFFSET_MS = 9 * HOUR_MS;
const LEGACY_CORRECT_PREDICTION_POINTS = 10;
const AWARD_BATCH_SIZE = 64;
const CHARACTER_IDS: ReadonlySet<string> = new Set(availableCharacters.map(({ id }) => id));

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

function findLastPick(ctx: QueryCtx, userId: Id<"users">) {
  return ctx.db.query("predictionPicks")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .order("desc")
    .first();
}

function findScore(ctx: QueryCtx, userId: Id<"users">) {
  return ctx.db.query("predictionScores")
    .withIndex("by_userId", (q) => q.eq("userId", userId))
    .unique();
}

function availablePoints(score: Doc<"predictionScores"> | null): number {
  return (score?.points ?? 0) + (score?.startingPointsGranted ? 0 : STARTING_POINTS);
}

function dailyRefillWindow(score: Doc<"predictionScores"> | null, now: number) {
  const resetsAt = (Math.floor((now + KST_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - KST_OFFSET_MS;
  const used = score?.dailyRefill?.resetsAt === resetsAt ? score.dailyRefill.used : 0;
  return { resetsAt, used };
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
    netPoints: isActive(round) || (!pick.awarded && credit > 0) ? null : credit - (pick.stake ?? 0),
  };
}

function isActive(round: Doc<"predictionRounds">) {
  return round.status === "open" || round.status === "preparing" || round.status === "live";
}

function hasCurrentParticipants(round: Doc<"predictionRounds">) {
  return round.participants.length === 2 && round.participants[0] !== round.participants[1]
    && round.participants.every((id) => CHARACTER_IDS.has(id));
}

export const getBoard = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const [round, score, lastPick] = await Promise.all([
      ctx.db.query("predictionRounds").order("desc").first(),
      findScore(ctx, userId),
      findLastPick(ctx, userId),
    ]);
    const pick = round ? await findPick(ctx, round._id, userId) : null;
    const previousRound = lastPick && lastPick.roundId !== round?._id
      ? await ctx.db.get("predictionRounds", lastPick.roundId) : null;
    const currentPick = round && pick ? summarizePick(round, pick) : null;
    const previous = previousRound && lastPick ? {
      status: previousRound.status,
      winnerId: previousRound.result?.winnerId ?? null,
      pick: summarizePick(previousRound, lastPick),
    } : null;
    const { resetsAt, used } = dailyRefillWindow(score, Date.now());
    return {
      round: round ? {
        _id: round._id,
        participants: round.participants,
        status: round.status,
        closesAt: round.closesAt,
        payoutsComplete: round.payoutsComplete,
        result: round.result,
        playback: round.playback ? { startsAt: round.playback.startsAt, endsAt: round.playback.endsAt } : null,
      } : null,
      pick: currentPick,
      points: availablePoints(score),
      previous,
      refill: {
        amount: FREE_REFILL_POINTS,
        limit: DAILY_REFILL_LIMIT,
        remaining: DAILY_REFILL_LIMIT - used,
        resetsAt,
        waitingForResult: (currentPick ?? previous?.pick)?.netPoints === null,
      },
    };
  },
});

export const claimFreeRefill = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUser(ctx);
    const score = await findScore(ctx, userId);
    if (!score || availablePoints(score) !== 0) {
      throw new ConvexError("포인트가 0 P일 때 무료로 충전할 수 있어요.");
    }
    const { resetsAt, used } = dailyRefillWindow(score, Date.now());
    if (used >= DAILY_REFILL_LIMIT) {
      throw new ConvexError("오늘 무료 충전을 모두 사용했어요.");
    }

    const lastPick = await findLastPick(ctx, userId);
    const round = lastPick ? await ctx.db.get("predictionRounds", lastPick.roundId) : null;
    if (lastPick && round && summarizePick(round, lastPick).netPoints === null) {
      throw new ConvexError("예측 정산 후 무료로 충전할 수 있어요.");
    }

    await ctx.db.patch("predictionScores", score._id, {
      points: FREE_REFILL_POINTS,
      startingPointsGranted: true,
      dailyRefill: { resetsAt, used: used + 1 },
    });
  },
});

export const getPlayback = query({
  args: { roundId: v.id("predictionRounds") },
  handler: async (ctx, { roundId }) => {
    if (!await getAuthUserId(ctx)) return null;
    const round = await ctx.db.get("predictionRounds", roundId);
    if (!round?.playback || (round.status !== "live" && round.status !== "settled")) return null;
    return ctx.storage.getUrl(round.playback.storageId);
  },
});

export const openRound = mutation({
  args: {},
  handler: async (ctx) => {
    await requireUser(ctx);
    const latest = await ctx.db.query("predictionRounds").order("desc").first();
    if (latest && (isActive(latest) || latest.payoutsComplete === false)) return latest._id;
    if (latest?.playback) {
      await ctx.storage.delete(latest.playback.storageId);
      await ctx.db.patch("predictionRounds", latest._id, { playback: undefined });
    }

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
    if (!hasCurrentParticipants(round)) throw new ConvexError("이번 경기는 참가자 변경으로 취소될 예정이에요.");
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
    await ctx.db.patch("predictionRounds", roundId, { status: "preparing" });
    if (!hasCurrentParticipants(round)) {
      await ctx.scheduler.runAfter(0, internal.predictions.cancelPreparation, { roundId });
      return;
    }
    await ctx.scheduler.runAfter(0, internal.predictionPlayback.record, { roundId, participants: round.participants });
    await ctx.scheduler.runAfter(PLAYBACK_TIMEOUT_MS, internal.predictions.cancelPreparation, { roundId });
  },
});

export const startPlayback = internalMutation({
  args: {
    roundId: v.id("predictionRounds"),
    storageId: v.id("_storage"),
    durationMs: v.number(),
    winnerId: v.union(v.string(), v.null()),
    remainingHp: v.array(v.number()),
  },
  handler: async (ctx, { roundId, storageId, durationMs, winnerId, remainingHp }) => {
    const round = await ctx.db.get("predictionRounds", roundId);
    if (round?.status !== "preparing") return false;
    const startsAt = Date.now() + PLAYBACK_LEAD_MS;
    const endsAt = startsAt + durationMs;
    await ctx.db.patch("predictionRounds", roundId, {
      status: "live",
      playback: { storageId, startsAt, endsAt },
      pendingResult: { winnerId, remainingHp },
    });
    await ctx.scheduler.runAt(endsAt, internal.predictions.finishPlayback, { roundId });
    return true;
  },
});

export const cancelPreparation = internalMutation({
  args: { roundId: v.id("predictionRounds"), abandonedStorageId: v.optional(v.id("_storage")) },
  handler: async (ctx, { roundId, abandonedStorageId }) => {
    const round = await ctx.db.get("predictionRounds", roundId);
    if (abandonedStorageId && abandonedStorageId !== round?.playback?.storageId) {
      await ctx.storage.delete(abandonedStorageId);
    }
    if (round?.status !== "preparing") return;
    await ctx.db.patch("predictionRounds", roundId, { status: "cancelled", payoutsComplete: false });
    await ctx.scheduler.runAfter(0, internal.predictions.awardPoints, { roundId });
  },
});

export const finishPlayback = internalMutation({
  args: { roundId: v.id("predictionRounds") },
  handler: async (ctx, { roundId }) => {
    const round = await ctx.db.get("predictionRounds", roundId);
    if (round?.status !== "live" || !round.playback || !round.pendingResult) return;
    if (Date.now() < round.playback.endsAt) {
      await ctx.scheduler.runAt(round.playback.endsAt, internal.predictions.finishPlayback, { roundId });
      return;
    }
    await ctx.db.patch("predictionRounds", roundId, {
      status: "settled",
      result: round.pendingResult,
      pendingResult: undefined,
      payoutsComplete: false,
    });
    await ctx.scheduler.runAfter(0, internal.predictions.awardPoints, { roundId });
  },
});

export const awardPoints = internalMutation({
  args: { roundId: v.id("predictionRounds") },
  handler: async (ctx, { roundId }) => {
    const round = await ctx.db.get("predictionRounds", roundId);
    if (!round || isActive(round) || round.payoutsComplete) return;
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
