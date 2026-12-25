import type { EcosystemApp, UserPublic } from "@shared/types";
import { create } from "zustand";
import {
  fetchConfig,
  fetchMe,
  login as loginRequest,
  logout as logoutRequest,
  register as registerRequest,
  resendVerification as resendVerificationRequest,
  verifyEmail as verifyEmailRequest,
} from "@/api/auth";
import { useThemeStore } from "./themeStore";

export interface AuthStore {
  user: UserPublic | null;
  status: "unknown" | "authenticated" | "anonymous";
  googleEnabled: boolean;
  allowedOrigins: string[];
  apps: EcosystemApp[];
  init(): Promise<void>;
  login(email: string, password: string): Promise<void>;
  register(email: string, name: string, password: string): Promise<void>;
  verifyEmail(email: string, code: string): Promise<void>;
  resendVerification(email: string): Promise<void>;
  logout(): Promise<void>;
  setUser(user: UserPublic): void;
}

export const useAuthStore = create<AuthStore>((set) => ({
  user: null,
  status: "unknown",
  googleEnabled: false,
  allowedOrigins: [],
  apps: [],
  setUser: (user) => {
    useThemeStore.getState().setTheme(user.theme);
    set({ user });
  },
  init: async () => {
    const [cfgRes, meRes] = await Promise.allSettled([fetchConfig(), fetchMe()]);
    const cfg = cfgRes.status === "fulfilled" ? cfgRes.value : null;
    const user = meRes.status === "fulfilled" ? meRes.value : null;
    if (user) useThemeStore.getState().setTheme(user.theme);
    set({
      googleEnabled: cfg?.google ?? false,
      allowedOrigins: cfg?.allowedOrigins ?? [],
      apps: cfg?.apps ?? [],
      user,
      status: user ? "authenticated" : "anonymous",
    });
  },
  login: async (email, password) => {
    const user = await loginRequest(email, password);
    useThemeStore.getState().setTheme(user.theme);
    set({ user, status: "authenticated" });
  },
  register: async (email, name, password) => {
    await registerRequest(email, name, password);
  },
  verifyEmail: async (email, code) => {
    const user = await verifyEmailRequest(email, code);
    useThemeStore.getState().setTheme(user.theme);
    set({ user, status: "authenticated" });
  },
  resendVerification: async (email) => {
    await resendVerificationRequest(email);
  },
  logout: async () => {
    try {
      await logoutRequest();
    } finally {
      set({ user: null, status: "anonymous" });
    }
  },
}));
