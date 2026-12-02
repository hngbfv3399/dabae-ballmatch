import { gzipSync, strToU8 } from "fflate/browser";
import { v } from "convex/values";
import { availableCharacters, createCharacterState } from "../src/characterManager";
import { DUEL_FRAME_RATE } from "../src/maingame/duelPlayback";
import { GameLounge } from "../src/maingame/gameLounge";
import { defaultArena } from "../src/maps";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { internalAction } from "./_generated/server";

export const record = internalAction({
  args: { roundId: v.id("predictionRounds"), participants: v.array(v.string()) },
  handler: async (ctx, { roundId, participants }) => {
    let storageId: Id<"_storage"> | undefined;
    try {
      const [left, right] = participants.map((id) => availableCharacters.find((character) => character.id === id));
      if (participants.length !== 2 || !left || !right || left === right) throw new Error("Invalid prediction duel");
      const { width, height } = defaultArena;
      const match = new GameLounge({ width, height }, () => {}, () => {}, () => {});
      // Storage retries for the same round replay the same initialized fight.
      let seed = 0;
      for (const character of roundId) seed = Math.imul(seed, 31) + character.charCodeAt(0) | 0;
      const duel = match.recordDuel([
        createCharacterState(left, 0, 2, width, height),
        createCharacterState(right, 1, 2, width, height),
      ], seed);
      const remainingHp = participants.map((id) => {
        const hp = duel.characters.find((character) => character.id === id)?.hp;
        if (hp === undefined || !Number.isFinite(hp)) throw new Error("Invalid HP in prediction duel");
        return Math.max(0, Math.round(hp));
      });
      const compressed = new Uint8Array(gzipSync(strToU8(`[${duel.frames.join(",")}]`)));
      storageId = await ctx.storage.store(new Blob([compressed], { type: "application/octet-stream" }));
      const started: boolean = await ctx.runMutation(internal.predictions.startPlayback, {
        roundId, storageId, durationMs: Math.ceil((duel.frames.length - 1) * 1000 / DUEL_FRAME_RATE),
        winnerId: duel.winnerId, remainingHp,
      });
      if (!started) await ctx.storage.delete(storageId);
    } catch (error) {
      console.error("Prediction duel playback failed", error);
      await ctx.runMutation(internal.predictions.cancelPreparation, { roundId, abandonedStorageId: storageId });
    }
  },
});
