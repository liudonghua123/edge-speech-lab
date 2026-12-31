// 概览页：两个模型卡片、闭环入口、环境徽章、引导入口。
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Card } from "@astryxdesign/core/Card";
import { Button } from "@astryxdesign/core/Button";
import { Badge } from "@astryxdesign/core/Badge";
import { Divider } from "@astryxdesign/core/Divider";
import { useI18n } from "../i18n/I18nProvider.jsx";
import { useLab } from "./LabProvider.jsx";
import { useTourLauncher } from "./useTourLauncher.js";

function ModelCard({ title, badge, points, demo, cta, showVideo }) {
  const { t } = useI18n();
  const { goto } = useLab();
  return (
    <Card style={{ flex: 1, minWidth: 300 }}>
      <VStack gap={10}>
        <HStack gap={8} alignItems="center">
          <Heading level={3}>{title}</Heading>
          <Badge color="blue" shape="circle">
            {badge}
          </Badge>
        </HStack>
        <VStack gap={4}>
          {points.map((p) => (
            <Text key={p} size={13} color="secondary">
              • {p}
            </Text>
          ))}
        </VStack>
        <HStack gap={8}>
          <Button variant="primary" size="sm" label={cta} data-tour={`${demo}-cta`} onClick={() => goto(demo)}>
            {cta}
          </Button>
          {showVideo && (
            <Button
              variant="secondary"
              size="sm"
              label={t("tts.playVideo")}
              data-tour="video-cta"
              onClick={() => goto("tts")}
            >
              {t("tts.playVideo")}
            </Button>
          )}
        </HStack>
      </VStack>
    </Card>
  );
}

export function OverviewView() {
  const { t } = useI18n();
  const { env, goto } = useLab();
  const launchTour = useTourLauncher();

  return (
    <VStack gap={20}>
      <VStack gap={6}>
        <Heading level={1}>{t("app.title")}</Heading>
        <Text color="secondary" size={15}>
          {t("app.subtitle")}
        </Text>
      </VStack>

      <HStack gap={12} wrap="wrap">
        <ModelCard
          title="mili-tts"
          badge="TTS · 24 kHz"
          points={[
            t("overview.tts1"),
            t("overview.tts2"),
            t("overview.tts3"),
          ]}
          demo="tts"
          cta={t("nav.tts")}
          showVideo
        />
        <ModelCard
          title="tinyasr"
          badge="ASR · 75+ langs"
          points={[t("overview.asr1"), t("overview.asr2"), t("overview.asr3")]}
          demo="asr"
          cta={t("nav.asr")}
        />
      </HStack>

      <Card>
        <VStack gap={10}>
          <Heading level={3}>{t("nav.loop")}</Heading>
          <Text size={13} color="secondary">
            {t("loop.desc")}
          </Text>
          <HStack gap={8}>
            <Button
              variant="secondary"
              size="sm"
              label={t("nav.loop")}
              data-tour="loop-cta"
              onClick={() => goto("loop")}
            >
              {t("nav.loop")}
            </Button>
          </HStack>
        </VStack>
      </Card>

      <Card>
        <VStack gap={8}>
          <Heading level={3}>{t("env.isolated")}</Heading>
          <HStack gap={8} wrap="wrap">
            <Badge color={env.threads > 1 ? "green" : "gray"} shape="circle">
              {env.threads > 1 ? t("env.threads", { n: env.threads }) : t("env.notIsolated")}
            </Badge>
            <Badge color={env.relaxedSimd ? "blue" : "gray"} shape="circle">
              {env.relaxedSimd ? t("env.simd") : t("env.simdBasic")}
            </Badge>
            <Badge color="gray" shape="circle">
              {t("env.cores", { n: env.cores })}
            </Badge>
          </HStack>
          <Divider />
          <HStack gap={8}>
            <Button variant="ghost" size="sm" label={t("nav.help")} onClick={launchTour}>
              {t("nav.help")} →
            </Button>
          </HStack>
        </VStack>
      </Card>
    </VStack>
  );
}
