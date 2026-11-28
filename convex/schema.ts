import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

const predictionResult = v.object({
  winnerId: v.union(v.string(), v.null()),
  remainingHp: v.array(v.number()),
});

export default defineSchema({
  ...authTables,

  predictionRounds: defineTable({
    participants: v.array(v.string()),
    closesAt: v.number(),
    status: v.union(v.literal("open"), v.literal("preparing"), v.literal("live"), v.literal("settled"), v.literal("cancelled")),
    payoutsComplete: v.optional(v.boolean()),
    result: v.optional(predictionResult),
    playback: v.optional(v.object({
      storageId: v.id("_storage"),
      startsAt: v.number(),
      endsAt: v.number(),
    })),
    pendingResult: v.optional(predictionResult),
  }),

  predictionPicks: defineTable({
    roundId: v.id("predictionRounds"),
    userId: v.id("users"),
    characterId: v.string(),
    stake: v.optional(v.number()),
    awarded: v.boolean(),
  })
    .index("by_roundId_and_userId", ["roundId", "userId"])
    .index("by_userId", ["userId"])
    .index("by_roundId_and_awarded", ["roundId", "awarded"]),

  predictionScores: defineTable({
    userId: v.id("users"),
    points: v.number(),
    startingPointsGranted: v.optional(v.boolean()),
    dailyRefill: v.optional(v.object({ used: v.number(), resetsAt: v.number() })),
  }).index("by_userId", ["userId"]),

  patchNotes: defineTable({
    version: v.string(),        // e.g. "v1.0.0"
    title: v.string(),          // Patch Title
    isImportant: v.boolean(),   // If true, forces popup even if already read
    createdAt: v.number(),      // Creation timestamp
    content: v.optional(v.array(v.string())), // for backward compatibility
    buffs: v.optional(v.array(v.string())),
    nerfs: v.optional(v.array(v.string())),
    adjustments: v.optional(v.array(v.string())),
    general: v.optional(v.array(v.string())),
  }),

  // 글로벌 캐릭터 전적 통계
  globalStats: defineTable({
    characterId: v.string(), // 캐릭터 고유 ID
    mode: v.string(),        // 플레이 인원 모드 (예: 'all', '2', '3', '4', '5', '6')
    wins: v.number(),
    games: v.number(),
    damageDealt: v.number(),
    damageTaken: v.number(),
    rankSum: v.optional(v.number()), // 누적 순위 합
    mvpCount: v.optional(v.number()), // 누적 MVP 횟수
  }).index("by_mode_and_char", ["mode", "characterId"]),

  // 글로벌 캐릭터 상성(카운터) 통계
  globalCounters: defineTable({
    victimId: v.string(),    // 죽은 캐릭터 ID
    killerId: v.string(),    // 죽인 캐릭터 ID
    mode: v.string(),        // 플레이 인원 모드 (예: 'all', '2', '3', '4', '5', '6')
    count: v.number(),
  }).index("by_mode_victim_and_killer", ["mode", "victimId", "killerId"]),

  // 1대1 판정 티어 기록 테이블
  oneOnOneTiers: defineTable({
    characterId: v.string(), // 캐릭터 고유 ID
    tier: v.string(),        // 판정된 티어 ('S' | 'A' | 'B' | 'C')
    updatedAt: v.number(),   // 업데이트 시점
  }).index("by_char", ["characterId"]),

  bossStats: defineTable({
    bossId: v.string(),
    games: v.number(),
    clears: v.number(),
  }).index("by_boss", ["bossId"]),
});
