import { create } from "zustand";
import {
  formatIpcError,
  getAppInfo,
  getAudioDevices,
  getAudioEngineStatus,
  getBackendStatus,
  getDesktopShellConfig,
  getHotkeyStatus,
  getPhaseStatus,
  getRecentGenerations,
  getRecentTranscriptions,
  getSttEngineOverview,
  getTextInsertionStatus,
  getTtsProviderOverview,
  startBackendSidecar,
  stopBackendSidecar,
} from "@/services/tauri";
import { applyThemePreference, initialThemeChoice } from "@/services/theme";
import type {
  AppInfo,
  AudioDeviceSummary,
  AudioEngineStatus,
  BackendStatus,
  DesktopShellConfig,
  HotkeyStatus,
  NavSection,
  PhaseItem,
  RecentGeneration,
  RecentTranscription,
  SttEngineOverview,
  TextInsertionStatus,
  ThemePreference,
  TtsProviderOverview,
} from "@/types/desktop";

interface AppStore {
  section: NavSection;
  mobileNavOpen: boolean;
  theme: ThemePreference;
  loading: boolean;
  sidecarBusy: boolean;
  error: string | null;
  appInfo: AppInfo | null;
  backend: BackendStatus | null;
  phases: PhaseItem[];
  sttOverview: SttEngineOverview | null;
  ttsOverview: TtsProviderOverview | null;
  audioStatus: AudioEngineStatus | null;
  hotkeyStatus: HotkeyStatus | null;
  textInsertionStatus: TextInsertionStatus | null;
  shellConfig: DesktopShellConfig | null;
  devices: AudioDeviceSummary[];
  recentGenerations: RecentGeneration[];
  recentTranscriptions: RecentTranscription[];
  setSection: (section: NavSection) => void;
  setMobileNavOpen: (open: boolean) => void;
  setTheme: (theme: ThemePreference) => void;
  refreshAll: () => Promise<void>;
  startSidecar: () => Promise<void>;
  stopSidecar: () => Promise<void>;
}

export const useAppStore = create<AppStore>((set, get) => ({
  section: "dashboard",
  mobileNavOpen: false,
  theme: typeof window !== "undefined" ? initialThemeChoice() : "light",
  loading: false,
  sidecarBusy: false,
  error: null,
  appInfo: null,
  backend: null,
  phases: [],
  sttOverview: null,
  ttsOverview: null,
  audioStatus: null,
  hotkeyStatus: null,
  textInsertionStatus: null,
  shellConfig: null,
  devices: [],
  recentGenerations: [],
  recentTranscriptions: [],

  setSection: (section) => set({ section, mobileNavOpen: false }),
  setMobileNavOpen: (mobileNavOpen) => set({ mobileNavOpen }),
  setTheme: (theme) => {
    applyThemePreference(theme);
    set({ theme });
  },

  refreshAll: async () => {
    set({ loading: true, error: null });
    try {
      const [
        appInfo,
        backend,
        phases,
        sttOverview,
        ttsOverview,
        audioStatus,
        hotkeyStatus,
        textInsertionStatus,
        shellConfig,
      ] = await Promise.all([
        getAppInfo(),
        getBackendStatus(),
        getPhaseStatus(),
        getSttEngineOverview(),
        getTtsProviderOverview(),
        getAudioEngineStatus(),
        getHotkeyStatus(),
        getTextInsertionStatus(),
        getDesktopShellConfig(),
      ]);

      let devices: AudioDeviceSummary[] = [];
      let recentGenerations: RecentGeneration[] = [];
      let recentTranscriptions: RecentTranscription[] = [];

      if (backend.online) {
        const [devRes, genRes, trRes] = await Promise.allSettled([
          getAudioDevices(),
          getRecentGenerations(10),
          getRecentTranscriptions(10),
        ]);
        if (devRes.status === "fulfilled") devices = devRes.value;
        if (genRes.status === "fulfilled") recentGenerations = genRes.value;
        if (trRes.status === "fulfilled") recentTranscriptions = trRes.value;
      }

      set({
        appInfo,
        backend,
        phases,
        sttOverview,
        ttsOverview,
        audioStatus,
        hotkeyStatus,
        textInsertionStatus,
        shellConfig,
        devices,
        recentGenerations,
        recentTranscriptions,
        loading: false,
      });
    } catch (err) {
      set({
        loading: false,
        error: formatIpcError(err, "Failed to inspect desktop state"),
      });
    }
  },

  startSidecar: async () => {
    set({ sidecarBusy: true, error: null });
    try {
      const backend = await startBackendSidecar();
      set({ backend, sidecarBusy: false });
      await get().refreshAll();
    } catch (err) {
      set({
        sidecarBusy: false,
        error: formatIpcError(err, "Failed to start backend sidecar"),
      });
    }
  },

  stopSidecar: async () => {
    set({ sidecarBusy: true, error: null });
    try {
      const backend = await stopBackendSidecar();
      set({ backend, sidecarBusy: false });
      await get().refreshAll();
    } catch (err) {
      set({
        sidecarBusy: false,
        error: formatIpcError(err, "Failed to stop backend sidecar"),
      });
    }
  },
}));
