// 引导步骤组装：在 App 里点「引导」时调用。
import { startTour } from "./tour.js";
import { useI18n } from "../i18n/I18nProvider.jsx";

export function useTourLauncher() {
  const { t } = useI18n();
  return () =>
    startTour({
      next: t("tour.next"),
      prev: t("tour.prev"),
      done: t("tour.done"),
      list: [
        {
          element: "#root",
          popover: { title: t("tour.welcome.title"), description: t("tour.welcome.desc") },
        },
        {
          element: '[data-tour="nav"]',
          popover: { title: t("tour.nav.title"), description: t("tour.nav.desc") },
        },
        {
          element: '[data-tour="controls"]',
          popover: { title: t("tour.theme.title"), description: t("tour.theme.desc") },
        },
        {
          element: '[data-tour="tts-cta"]',
          popover: { title: t("tour.tts.title"), description: t("tour.tts.desc") },
        },
        {
          element: '[data-tour="video-cta"]',
          popover: { title: t("tour.video.title"), description: t("tour.video.desc") },
        },
        {
          element: '[data-tour="asr-cta"]',
          popover: { title: t("tour.asr.title"), description: t("tour.asr.desc") },
        },
        {
          element: '[data-tour="loop-cta"]',
          popover: { title: t("tour.loop.title"), description: t("tour.loop.desc") },
        },
        {
          popover: { title: t("tour.done.title"), description: t("tour.done.desc") },
        },
      ],
    });
}
