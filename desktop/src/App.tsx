import { useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { OverlayWindow } from "@/overlay/OverlayWindow";
import { DashboardPage } from "@/pages/DashboardPage";
import { SectionPage } from "@/pages/SectionPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { useAppStore } from "@/stores/appStore";
import { applyThemePreference, readStoredTheme } from "@/services/theme";

export function App() {
  const [isOverlay, setIsOverlay] = useState(
    () => typeof window !== "undefined" && window.location.hash === "#overlay"
  );
  const { section, refreshAll, setTheme } = useAppStore();

  useEffect(() => {
    const onHash = () => setIsOverlay(window.location.hash === "#overlay");
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (isOverlay) return;
    void refreshAll();
    const onStorage = (e: StorageEvent) => {
      if (e.key === "color-scheme") {
        const next = readStoredTheme();
        applyThemePreference(next);
        setTheme(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [isOverlay, refreshAll, setTheme]);

  if (isOverlay) {
    return <OverlayWindow />;
  }

  return (
    <AppShell>
      {section === "dashboard" && <DashboardPage />}
      {section === "settings" && <SettingsPage />}
      {section !== "dashboard" && section !== "settings" && (
        <SectionPage section={section} />
      )}
    </AppShell>
  );
}

export default App;
