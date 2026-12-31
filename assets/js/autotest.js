// 冒烟测试：地址带 ?autotest=1 时自动把三个面板各跑一遍，结果写进页面顶部的文本框。
// 用法：node serve.mjs 后打开 http://localhost:8080/?autotest=1
import { TINYASR_MODELS } from "./models.js";
import { sleep, wavBlob } from "./util.js";

export async function autotest(lab, $) {
  const log = (() => {
    let box = document.getElementById("autotest-log");
    if (!box) {
      box = document.createElement("textarea");
      box.id = "autotest-log";
      box.readOnly = true;
      box.rows = 14;
      box.style.cssText =
        "position:fixed;left:8px;bottom:8px;width:min(720px,92vw);height:220px;z-index:99;font:12px/1.5 ui-monospace,monospace;background:#101413;color:#e8edea;border:1px solid #2a322e;border-radius:10px;padding:10px";
      document.body.append(box);
    }
    return (line = "") => {
      box.value += `${line}\n`;
      box.scrollTop = box.scrollHeight;
    };
  })();

  const waitFor = async (test, label, timeout = 90000) => {
    const start = performance.now();
    while (!test()) {
      if (performance.now() - start > timeout) throw new Error(`超时：${label}`);
      await sleep(200);
    }
  };
  const problems = [];
  const step = async (name, fn) => {
    log(`▶ ${name}`);
    try {
      await fn();
    } catch (error) {
      problems.push(`${name}：${error.message}`);
      log(`  ✗ ${error.message}`);
    }
    log();
  };

  await step("TTS 合成台", async () => {
    lab.goto("tts");
    await waitFor(() => !$("tts-speak").disabled, "TTS 模型加载");
    $("tts-speak").click();
    await waitFor(() => $("tts-stats").children.length > 0, "合成完成");
    log(`  状态：${$("tts-status").textContent}`);
    log(`  格子数：${document.querySelectorAll("#tts-reading .cell").length}，拼音：${[...document.querySelectorAll("#tts-reading .cell i")].map((i) => i.textContent).join(" ").trim()}`);
    log(`  统计：${$("tts-stats").innerText.replace(/\s+/g, " ")}`);
    log(`  波形画布：${$("tts-wave").width}×${$("tts-wave").height}，保存链接：${$("tts-save").hidden ? "无" : "有"}`);
  });

  await step("ASR 识别台（把刚合成的声音当成文件丢进去）", async () => {
    if (!lab.lastSpeech) throw new Error("上一步没有留下音频");
    lab.goto("asr");
    await waitFor(() => !$("asr-mic").disabled, "识别引擎就绪");
    const file = new File([wavBlob(lab.lastSpeech.audio, lab.lastSpeech.sampleRate)], "selftest.wav", { type: "audio/wav" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    document.dispatchEvent(new DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
    await waitFor(() => /完成|失败|解不开/.test($("asr-status").textContent), "转写结束");
    log(`  状态：${$("asr-status").textContent}`);
    log(`  文本：${$("asr-out").innerText.trim()}`);
    log(`  可点词数：${document.querySelectorAll("#asr-out .w.click").length}，导出 TXT：${$("asr-export-txt").disabled ? "禁用" : "可用"}`);
  });

  await step("闭环评测", async () => {
    lab.goto("loop");
    const wanted = (new URLSearchParams(location.search).get("sets") || "").split(",").filter(Boolean);
    const list = wanted.length ? wanted : ["custom"];
    for (const name of list) {
      if (name === "custom") {
        $("loop-set").value = "custom";
        $("loop-set").dispatchEvent(new Event("change"));
        $("loop-custom").value = "今天天气不错，我们去公园走走吧。\n重要的事情说三遍：不要，不要，不要。";
      } else {
        $("loop-set").value = name;
        $("loop-set").dispatchEvent(new Event("change"));
      }
      $("loop-run").click();
      await waitFor(() => !$("loop-summary").hidden && !$("loop-run").disabled, `评测 ${name}`, 240000);
      log(`  [${name}] ${$("loop-summary").innerText.replace(/\s+/g, " ")}`);
      for (const row of document.querySelectorAll("#loop-table tbody tr")) {
        const cells = [...row.children].map((td) => td.innerText.replace(/\s+/g, " ").trim());
        log(`    ${cells[0]} | ${cells[1]} | ${cells[2]} | 错字 ${cells[3]} | CER ${cells[4]} | 合成 ${cells[5]} | 识别 ${cells[6]}`);
      }
    }
    log(`  模型：${TINYASR_MODELS[Number($("loop-model").value)].file}，语言：${$("loop-lang").value}`);
  });

  log(problems.length ? `冒烟测试发现问题：\n- ${problems.join("\n- ")}` : "冒烟测试通过。");
  document.title = problems.length ? "冒烟测试：有问题" : "冒烟测试：通过";
}
