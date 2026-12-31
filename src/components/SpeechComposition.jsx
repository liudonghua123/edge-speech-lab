// Remotion 合成：波形 + 音高 + 卡拉OK字幕，与合成音频同步。
import { AbsoluteFill, useCurrentFrame, useVideoConfig, Audio as RemotionAudio } from "remotion";

/**
 * @param {{
 *   audioUrl: string,
 *   waveform: number[],      // 峰值包络（0..1）
 *   f0: (number|null)[],     // 每帧音高 Hz，0/null = 清音
 *   f0FrameSec: number,      // 一帧 f0 对应秒数
 *   captions: {text: string, from: number, to: number}[],  // from/to 单位秒
 *   staticFile: boolean,
 * }} props
 */
export function SpeechComposition({
  audioUrl,
  waveform,
  f0,
  f0FrameSec,
  captions,
}) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames, width, height } = useVideoConfig();
  const totalSec = durationInFrames / fps;
  const t = frame / fps;

  const waveW = width;
  const waveMid = height * 0.52;
  const waveH = height * 0.3;

  const voiced = f0.filter((v) => v > 0);
  const lo = voiced.length ? Math.min(...voiced) : 80;
  const hi = voiced.length ? Math.max(...voiced) : 300;
  const span = Math.max(20, hi - lo);
  const f0Y = (v) => height * 0.86 - ((v - lo) / span) * height * 0.22;

  const f0Frames = f0.length;
  const f0X = (i) => (i * f0FrameSec * waveW) / totalSec;

  const active = captions.find((c) => t >= c.from && t < c.to);

  return (
    <AbsoluteFill style={{ background: "#101318" }}>
      <RemotionAudio src={audioUrl} />

      {/* 波形 */}
      {waveform.map((v, i) => {
        const x = (i / waveform.length) * waveW;
        const played = (t / totalSec) * waveW;
        const h = Math.max(2, v * waveH);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: x,
              width: Math.max(1, waveW / waveform.length - 0.5),
              top: waveMid - h / 2,
              height: h,
              borderRadius: 1,
              background: x <= played ? "#3ea181" : "#3a4250",
            }}
          />
        );
      })}

      {/* 音高轨迹 */}
      {f0.map((v, i) =>
        v > 0 ? (
          <div
            key={`f${i}`}
            style={{
              position: "absolute",
              left: f0X(i),
              top: f0Y(v) - 1.5,
              width: Math.max(2, (f0FrameSec * waveW) / totalSec),
              height: 3,
              borderRadius: 1.5,
              background: f0X(i) <= (t / totalSec) * waveW ? "#f5a623" : "#5a6270",
            }}
          />
        ) : null,
      )}

      {/* 进度 */}
      <div
        style={{
          position: "absolute",
          left: (t / totalSec) * waveW,
          top: 0,
          width: 2,
          height,
          background: "rgba(255,255,255,.5)",
        }}
      />

      {/* 卡拉OK字幕 */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 18,
          textAlign: "center",
          fontFamily: "var(--font-family, system-ui)",
          fontSize: 34,
          fontWeight: 600,
          color: active ? "#fff" : "#5a6270",
          letterSpacing: 2,
        }}
      >
        {active?.text ?? ""}
      </div>
    </AbsoluteFill>
  );
}
