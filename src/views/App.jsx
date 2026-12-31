import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { TopNav } from "@astryxdesign/core/TopNav";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Button } from "@astryxdesign/core/Button";
import { AppShell } from "@astryxdesign/core/AppShell";
import { Badge } from "@astryxdesign/core/Badge";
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
    <HStack gap={6} alignItems="center">
      <Badge color={threads > 1 ? "green" : "gray"} shape="circle">
        {threads > 1 ? t("env.threads", { n: threads }) : t("env.notIsolated")}
      </Badge>
      <Badge color={env.relaxedSimd ? "blue" : "gray"} shape="circle">
        {env.relaxedSimd ? t("env.simd") : t("env.simdBasic")}
      </Badge>
      <Badge color="gray" shape="circle">
        {t("env.cores", { n: env.cores })}
      </Badge>
    </HStack>
  );
}

export function App() {
  const { t, lang, change } = useI18n();
  const { mode, change: setThemeMode } = useThemeMode();
  const { view, goto } = useLab();

  return (
    <AppShell
      topNav={
        <TopNav>
          <HStack gap={12} alignItems="center" style={{ paddingInline: 16, width: "100%" }}>
            <HStack gap={8} alignItems="baseline">
              <Text size={16} weight="bold">
                {t("app.title")}
              </Text>
              <Text size={12} color="secondary" style={{ whiteSpace: "nowrap" }}>
                {t("app.subtitle")}
              </Text>
            </HStack>
            <nav
              data-tour="nav"
              style={{ display: "flex", gap: 2, marginInlineStart: 24, flex: 1, minWidth: 0 }}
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
              <Button
                variant="ghost"
                size="sm"
                label={t("nav.help")}
                data-tour="help"
                onClick={() => startTour()}
              >
                {t("nav.help")}
              </Button>
            </nav>
            <HStack gap={8} alignItems="center" data-tour="controls">
              <SegmentedControl
                value={mode}
                onChange={setThemeMode}
                size="sm"
                aria-label={t("theme.light")}
              >
                <SegmentedControlItem value="light">
                  {t("theme.light")}
                </SegmentedControlItem>
                <SegmentedControlItem value="system">
                  {t("theme.system")}
                </SegmentedControlItem>
                <SegmentedControlItem value="dark">{t("theme.dark")}</SegmentedControlItem>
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
          </HStack>
        </TopNav>
      }
    >
      <VStack gap={16} style={{ maxWidth: 1080, margin: "0 auto", padding: "20px 20px 64px" }}>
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
