// driver.js 引导：i18n 感知，稳定选择器（data-tour 属性）。
import { driver } from "driver.js";

let instance = null;

export function startTour(steps) {
  instance?.destroy();
  instance = driver({
    showProgress: true,
    allowClose: true,
    nextBtnText: steps?.next,
    prevBtnText: steps?.prev,
    doneBtnText: steps?.done,
    popoverClass: "evl-driver",
    steps: steps?.list ?? [],
    onDestroyed: () => {
      instance = null;
    },
  });
  instance.drive();
}

export function stopTour() {
  instance?.destroy();
}
