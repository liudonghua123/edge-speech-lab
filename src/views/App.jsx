import { useEffect, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { TopNav, TopNavHeading } from "@astryxdesign/core/TopNav";
import { AppShell } from "@astryxdesign/core/AppShell";
import { MobileNav } from "@astryxdesign/core/MobileNav";
import { SideNavItem } from "@astryxdesign/core/SideNav";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { useMediaQuery } from "@astryxdesign/core/hooks";
import { useI18n } from "../i18n/I18nProvider.jsx";
import { useThemeMode } from "../theme/ThemeProvider.jsx";
import { useLab } from "./LabProvider.jsx";
import { OverviewView } from "./OverviewView.jsx";
import { TtsView } from "./TtsView.jsx";
import { AsrView } from "./AsrView.jsx";
import { LoopView } from "./LoopView.jsx";
import { DocsView } from "./DocsView.jsx";
import { startTour } from "./tour.js";

const VIEWS = ["overview", "tts", "asr", "loop", "docs"];

function EnvBadges() {
  const { t } = useI18n();
  const { env } = useLab();
  const threads = env.threads;
  return (
    <HStack gap={6} wrap="wrap" alignItems="center">
      <Badge variant={threads > 1 ? "green" : "neutral"} label={threads > 1 ? t("env.threads", { n: threads }) : t("env.notIsolated")} />
      <Badge variant={env.relaxedSimd ? "blue" : "neutral"} label={env.relaxedSimd ? t("env.simd") : t("env.simdBasic")} />
      <Badge variant="neutral" label={t("env.cores", { n: env.cores })} />
    </HStack>
  );
}

function ThemeLangControls() {
  const { t, lang, change } = useI18n();
  const { mode, change: setThemeMode } = useThemeMode();
  return (
    <HStack gap={8} alignItems="center" wrap="wrap" data-tour="controls">
      <SegmentedControl
        value={mode}
        onChange={setThemeMode}
        size="sm"
        aria-label={t("theme.light")}
      >
        <SegmentedControlItem value="light" label={t("theme.light")} />
        <SegmentedControlItem value="system" label={t("theme.system")} />
        <SegmentedControlItem value="dark" label={t("theme.dark")} />
      </SegmentedControl>
      <Button
        variant="ghost"
        size="sm"
        label={t("lang.switch")}
        data-tour="lang"
        onClick={() => change(lang === "zh" ? "en" : "zh")}
      >
        {t("lang.switch")}
      </Button>
    </HStack>
  );
}

export function App() {
  const { t } = useI18n();
  const { view, goto } = useLab();
  // 与 AppShell mobileNav breakpoint='sm'（640px）保持一致。
  const isCompact = useMediaQuery("(max-width: 639.98px)");
  // 手动受控抽屉：不依赖 AppShell 自动 mobile-bar（headless/真机行为不一致）。
  const [navOpen, setNavOpen] = useState(false);

  // 回到桌面宽度时收起抽屉，避免 dialog 残留。
  useEffect(() => {
    if (!isCompact) setNavOpen(false);
  }, [isCompact]);

  const pick = (v) => {
    goto(v);
    setNavOpen(false);
  };

  // 桌面顶部导航按钮行。
  const desktopNav = (
    <nav
      data-tour="nav"
      style={{ display: "flex", alignItems: "center", gap: 2, flex: 1, minWidth: 0 }}
    >
      {VIEWS.map((v) => (
        <Button
          key={v}
          variant={view === v ? "secondary" : "ghost"}
          size="sm"
          label={t(`nav.${v}`)}
          onClick={() => goto(v)}
        >
          {t(`nav.${v}`)}
        </Button>
      ))}
      <Button variant="ghost" size="sm" label={t("nav.help")} data-tour="help" onClick={() => startTour()}>
        {t("nav.help")}
      </Button>
    </nav>
  );

  // 抽屉内导航（移动端）。
  const drawerNav = (
    <nav
      data-tour="nav"
      style={{ display: "flex", flexDirection: "column", gap: 4, padding: "8px 4px", minWidth: 0 }}
    >
      {VIEWS.map((v) => (
        <SideNavItem key={v} label={t(`nav.${v}`)} isSelected={view === v} onClick={() => pick(v)} />
      ))}
      <SideNavItem label={t("nav.help")} onClick={() => { setNavOpen(false); startTour(); }} />
    </nav>
  );

  return (
    <AppShell mobileNav={false}>
      <TopNav
        heading={<TopNavHeading heading={t("app.title")} />}
        startContent={
          isCompact ? (
            <Button
              variant="ghost"
              size="sm"
              label={t("nav.menu")}
              aria-label={t("nav.menu")}
              aria-expanded={navOpen}
              data-tour="nav-toggle"
              onClick={() => setNavOpen(true)}
            >
              ☰
            </Button>
          ) : (
            desktopNav
          )
        }
        endContent={!isCompact ? <ThemeLangControls /> : null}
      />
      <MobileNav
        isOpen={navOpen}
        onOpenChange={setNavOpen}
        header={t("app.title")}
        label={t("nav.menu")}
        side="start"
      >
        {drawerNav}
        <div style={{ padding: "12px 4px", borderTop: "1px solid color-mix(in srgb, currentColor 12%, transparent)" }}>
          <ThemeLangControls />
        </div>
      </MobileNav>
      <VStack gap={16} style={{ maxWidth: 1080, margin: "0 auto", padding: "20px 16px calc(64px + env(safe-area-inset-bottom))" }}>
        {view !== "overview" && view !== "docs" && <EnvBadges />}
        {view === "overview" && <OverviewView />}
        {view === "tts" && <TtsView />}
        {view === "asr" && <AsrView />}
        {view === "loop" && <LoopView />}
        {view === "docs" && <DocsView />}
      </VStack>
    </AppShell>
  );
}
