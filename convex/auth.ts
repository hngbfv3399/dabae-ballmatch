import { Password } from "@convex-dev/auth/providers/Password";
import { convexAuth } from "@convex-dev/auth/server";
import { ConvexError } from "convex/values";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [
    Password({
      profile(params) {
        const email = typeof params.email === "string" ? params.email.trim().toLowerCase() : "";
        if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new ConvexError("이메일 주소를 확인해 주세요.");
        }
        return { email };
      },
      validatePasswordRequirements(password) {
        if (password.length < 8 || password.length > 128) {
          throw new ConvexError("비밀번호는 8~128자로 입력해 주세요.");
        }
      },
    }),
  ],
});
