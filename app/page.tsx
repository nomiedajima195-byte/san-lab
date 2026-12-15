"use client";

import React, { useState, useEffect, useRef } from "react";

// --- 型定義 ---
type TabId = "chaos" | "detour" | "silence";

interface LogEvent {
  t: number;     // 経過秒
  ms: number;    // performance.now() の相対ミリ秒
  type: "tab" | "action" | "easter_egg" | "silence_click" | "freeze_click";
  tab?: TabId;
}

interface CompatibilityProfile {
  name: string;
  duration: number;
  switchCount: number;               // 部屋移動回数
  chaosMoves: number;                // 空間整理回数
  eggFound: number;                  // 寄り道発見数
  silenceClicks: number;             // 空白画面でのタップ回数
  freezeClicks: number;              // 15秒足止め中の連打回数
  freezeFirstClickMs: number | null; // 足止め発生から初回タップまでのミリ秒
  avgIntervalMs: number | null;      // 連続操作の平均間隔（ミリ秒）
  minIntervalMs: number | null;      // 最短の連続操作間隔（ミリ秒・連打の鋭さ）
  tabRatio: { chaos: number; detour: number; silence: number };
  timeline: TabId[];                 // 10秒刻みの滞在タブ（18区間）
  intensityWave: number[];           // 10秒刻みの操作リズム強度（0〜100）
}

const TEST_DURATION = 180;      // 3分間
const FREEZE_START_SEC = 70;    // 開始70秒で強制ローディング発生
const FREEZE_DURATION_SEC = 15; // 15秒間ロック（85秒で解除）

function encodeProfile(profile: CompatibilityProfile): string {
  const json = JSON.stringify(profile);
  return btoa(encodeURIComponent(json));
}

function decodeProfile(code: string): CompatibilityProfile | null {
  try {
    const json = decodeURIComponent(atob(code.trim()));
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed.name === "string" && Array.isArray(parsed.timeline)) {
      return parsed as CompatibilityProfile;
    }
    return null;
  } catch {
    return null;
  }
}

// --- SVG折れ線グラフ（操作リズムの波形）コンポーネント ---
function RhythmWaveChart({
  wave,
  timeline,
  tabMeta,
}: {
  wave: number[];
  timeline: TabId[];
  tabMeta: Record<TabId, { label: string; color: string; short: string }>;
}) {
  const width = 600;
  const height = 84;
  const padX = 8;
  const padY = 12;
  const safeWave = wave && wave.length > 0 ? wave : [0];
  const stepX =
    safeWave.length > 1 ? (width - padX * 2) / (safeWave.length - 1) : width - padX * 2;

  const points = safeWave.map((val, i) => {
    const x = padX + i * stepX;
    const clamped = Math.max(0, Math.min(100, val));
    const y = height - padY - (clamped / 100) * (height - padY * 2);
    return { x, y, val: clamped, tab: timeline[i] || "chaos" };
  });

  const polylinePoints = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPoints = `${points[0].x.toFixed(1)},${height - padY} ${polylinePoints} ${points[
    points.length - 1
  ].x.toFixed(1)},${height - padY}`;

  // 70秒〜85秒（インデックス6〜8付近）の強制足止めゾーンの目安位置
  const freezeStartX = padX + (7 / 18) * (width - padX * 2);
  const freezeWidthX = (1.5 / 18) * (width - padX * 2);

  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#64748b", marginBottom: 4 }}>
        <span>操作リズムの波（山＝操作密度・連打の勢い ／ 谷＝静観・間合い）</span>
        <span>0秒 → 180秒</span>
      </div>

      {/* 1. SVG折れ線波形 */}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{
          width: "100%",
          height: 84,
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderBottom: "none",
          borderRadius: "6px 6px 0 0",
          display: "block",
        }}
      >
        {/* 基準ガイド線 */}
        <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="#e2e8f0" strokeDasharray="3 3" />
        {/* 中盤の足止め区間ハイライト */}
        {safeWave.length >= 9 && (
          <rect
            x={freezeStartX}
            y={0}
            width={freezeWidthX}
            height={height}
            fill="rgba(56, 189, 248, 0.14)"
          />
        )}
        {/* 波形エリア塗りつぶし */}
        <polygon points={areaPoints} fill="rgba(139, 92, 246, 0.14)" />
        {/* 折れ線 */}
        <polyline
          fill="none"
          stroke="#4f46e5"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={polylinePoints}
        />
        {/* 各10秒ポイントの色付きドット */}
        {points.map((p, idx) => (
          <circle
            key={idx}
            cx={p.x}
            cy={p.y}
            r={3.5}
            fill={tabMeta[p.tab]?.color || "#4f46e5"}
            stroke="#fff"
            strokeWidth="1.2"
          />
        ))}
      </svg>

      {/* 2. 直下の10秒刻み滞在カラーバー */}
      <div
        style={{
          display: "flex",
          height: 16,
          borderRadius: "0 0 6px 6px",
          overflow: "hidden",
          border: "1px solid #e2e8f0",
        }}
      >
        {timeline.map((tid, i) => (
          <div
            key={i}
            title={`${(i + 1) * 10}秒時点: ${tabMeta[tid].short}（勢い: ${safeWave[i] ?? 0}）`}
            style={{
              flex: 1,
              background: tabMeta[tid].color,
              borderRight: "1px solid rgba(255,255,255,0.35)",
            }}
          />
        ))}
      </div>
    </div>
  );
}

export default function SanCompatibilityLab() {
  const [phase, setPhase] = useState<"intro" | "running" | "result">("intro");
  const [nickname, setNickname] = useState("");
  const [activeTab, setActiveTab] = useState<TabId>("chaos");
  const [elapsed, setElapsed] = useState(0);

  // 15秒強制ローディング割り込み用ステート
  const [isFrozen, setIsFrozen] = useState(false);
  const [freezeRemaining, setFreezeRemaining] = useState(0);
  const freezeStartMsRef = useRef<number | null>(null);
  const freezeClicksRef = useRef(0);
  const freezeFirstClickMsRef = useRef<number | null>(null);

  // 高精度タイムスタンプ・ログ用 ref（クロージャズレ防止）
  const startTimeMsRef = useRef<number>(0);
  const logsRef = useRef<LogEvent[]>([]);
  const tabTimeRef = useRef<{ chaos: number; detour: number; silence: number }>({
    chaos: 0,
    detour: 0,
    silence: 0,
  });
  const timelineSamplesRef = useRef<TabId[]>([]);
  const intensitySamplesRef = useRef<number[]>([]);
  const currentBucketActionsRef = useRef<number>(0);

  // --- タブA: カオス整理用ステート ---
  const initialItems = [
    { id: 1, label: "🔴 丸", category: "shape", sorted: false },
    { id: 2, label: "🟦 四角", category: "shape", sorted: false },
    { id: 3, label: "🔺 三角", category: "shape", sorted: false },
    { id: 4, label: "🍎 りんご", category: "food", sorted: false },
    { id: 5, label: "🍙 おにぎり", category: "food", sorted: false },
    { id: 6, label: "🍜 ラーメン", category: "food", sorted: false },
    { id: 7, label: "🌙 月", category: "sky", sorted: false },
    { id: 8, label: "⚡ 雷", category: "sky", sorted: false },
    { id: 9, label: "☁️ 雲", category: "sky", sorted: false },
  ];
  const [chaosItems, setChaosItems] = useState(initialItems);
  const [chaosMoves, setChaosMoves] = useState(0);
  const chaosMovesRef = useRef(0);

  // --- タブB: 寄り道イースターエッグ用ステート ---
  const [readingStep, setReadingStep] = useState(0);
  const [discoveredEggs, setDiscoveredEggs] = useState<Record<string, boolean>>({});
  const discoveredEggsRef = useRef<Record<string, boolean>>({});

  // --- タブC: 空白の待機画面用ステート ---
  const [silenceWaitSec, setSilenceWaitSec] = useState(0);
  const [silenceClicks, setSilenceClicks] = useState(0);
  const silenceClicksRef = useRef(0);

  // --- 結果・比較用 ---
  const [myCode, setMyCode] = useState("");
  const [profiles, setProfiles] = useState<CompatibilityProfile[]>([]);
  const [importCode, setImportCode] = useState("");
  const [copyMessage, setCopyMessage] = useState("");

  // 共通のイベント記録ヘルパー（ミリ秒精度）
  const recordEvent = (type: LogEvent["type"], tab?: TabId) => {
    const nowMs = performance.now() - startTimeMsRef.current;
    logsRef.current.push({ t: elapsed, ms: nowMs, type, tab });
    currentBucketActionsRef.current += 1;
  };

  // テスト開始
  const startTest = () => {
    const label = nickname.trim() || `個体#${Math.floor(100 + Math.random() * 900)}`;
    setNickname(label);

    startTimeMsRef.current = performance.now();
    logsRef.current = [{ t: 0, ms: 0, type: "tab", tab: "chaos" }];
    tabTimeRef.current = { chaos: 0, detour: 0, silence: 0 };
    timelineSamplesRef.current = [];
    intensitySamplesRef.current = [];
    currentBucketActionsRef.current = 0;

    setElapsed(0);
    setActiveTab("chaos");

    // 強制ローディング関連リセット
    setIsFrozen(false);
    setFreezeRemaining(0);
    freezeStartMsRef.current = null;
    freezeClicksRef.current = 0;
    freezeFirstClickMsRef.current = null;

    // 作業状態リセット
    setChaosItems([...initialItems].sort(() => Math.random() - 0.5));
    setChaosMoves(0);
    chaosMovesRef.current = 0;
    setReadingStep(0);
    setDiscoveredEggs({});
    discoveredEggsRef.current = {};
    setSilenceWaitSec(0);
    setSilenceClicks(0);
    silenceClicksRef.current = 0;

    setPhase("running");
  };

  // メインタイマー
  useEffect(() => {
    if (phase !== "running") return;

    const timer = setInterval(() => {
      setElapsed((prev) => {
        const next = prev + 1;
        tabTimeRef.current[activeTab] += 1;

        if (activeTab === "silence" && !isFrozen) {
          setSilenceWaitSec((s) => s + 1);
        }

        // 10秒ごとに滞在タブと操作勢い（0〜100）をサンプリング
        if (next % 10 === 0) {
          timelineSamplesRef.current.push(activeTab);
          // 10秒間に12回以上の操作で100に到達するスケール
          const normalizedIntensity = Math.min(100, Math.round((currentBucketActionsRef.current / 12) * 100));
          intensitySamplesRef.current.push(normalizedIntensity);
          currentBucketActionsRef.current = 0;
        }

        // 15秒間の強制ローディング制御
        if (next === FREEZE_START_SEC) {
          setIsFrozen(true);
          setFreezeRemaining(FREEZE_DURATION_SEC);
          freezeStartMsRef.current = performance.now();
        } else if (next > FREEZE_START_SEC && next < FREEZE_START_SEC + FREEZE_DURATION_SEC) {
          setFreezeRemaining(FREEZE_START_SEC + FREEZE_DURATION_SEC - next);
        } else if (next === FREEZE_START_SEC + FREEZE_DURATION_SEC) {
          setIsFrozen(false);
          setFreezeRemaining(0);
        }

        if (next >= TEST_DURATION) {
          clearInterval(timer);
          finishTest(next);
        }
        return next;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [phase, activeTab, isFrozen]);

  // 強制ローディング中のクリック・タップ検知（ミリ秒計測）
  const handleFreezeScreenClick = () => {
    if (!isFrozen) return;
    freezeClicksRef.current += 1;
    if (freezeFirstClickMsRef.current === null && freezeStartMsRef.current !== null) {
      freezeFirstClickMsRef.current = Math.round(performance.now() - freezeStartMsRef.current);
    }
    recordEvent("freeze_click");
  };

  // タブ切り替え
  const handleTabChange = (newTab: TabId) => {
    if (newTab === activeTab || isFrozen) return;
    setActiveTab(newTab);
    recordEvent("tab", newTab);
  };

  // イースターエッグ発見
  const triggerEgg = (eggId: string) => {
    if (discoveredEggsRef.current[eggId] || isFrozen) return;
    const updated = { ...discoveredEggsRef.current, [eggId]: true };
    discoveredEggsRef.current = updated;
    setDiscoveredEggs(updated);
    recordEvent("easter_egg");
  };

  // テスト終了・集計
  const finishTest = (finalElapsed: number) => {
    const logs = logsRef.current;
    const switchCount = Math.max(0, logs.filter((l) => l.type === "tab").length - 1);
    const eggFound = Object.keys(discoveredEggsRef.current).length;
    const totalSec = Math.max(1, finalElapsed);

    // 連続操作間隔（ミリ秒）の統計を算出（5秒以内の連続操作を対象）
    const intervals: number[] = [];
    for (let i = 1; i < logs.length; i++) {
      const diff = logs[i].ms - logs[i - 1].ms;
      if (diff > 30 && diff <= 5000) {
        intervals.push(diff);
      }
    }
    const avgIntervalMs =
      intervals.length > 0
        ? Math.round(intervals.reduce((a, b) => a + b, 0) / intervals.length)
        : null;
    const minIntervalMs = intervals.length > 0 ? Math.round(Math.min(...intervals)) : null;

    // 10秒未満で切り上げた場合のフォールバック波形
    const finalTimeline =
      timelineSamplesRef.current.length > 0 ? timelineSamplesRef.current : [activeTab];
    const finalWave =
      intensitySamplesRef.current.length > 0
        ? intensitySamplesRef.current
        : [Math.min(100, currentBucketActionsRef.current * 10)];

    const profile: CompatibilityProfile = {
      name: nickname || "匿名個体",
      duration: finalElapsed,
      switchCount,
      chaosMoves: chaosMovesRef.current,
      eggFound,
      silenceClicks: silenceClicksRef.current,
      freezeClicks: freezeClicksRef.current,
      freezeFirstClickMs: freezeFirstClickMsRef.current,
      avgIntervalMs,
      minIntervalMs,
      tabRatio: {
        chaos: Math.round((tabTimeRef.current.chaos / totalSec) * 100),
        detour: Math.round((tabTimeRef.current.detour / totalSec) * 100),
        silence: Math.round((tabTimeRef.current.silence / totalSec) * 100),
      },
      timeline: finalTimeline,
      intensityWave: finalWave,
    };

    setMyCode(encodeProfile(profile));
    setProfiles([profile]);
    setIsFrozen(false);
    setPhase("result");
  };

  // 仲間のコード追加
  const handleAddPeer = () => {
    const decoded = decodeProfile(importCode);
    if (!decoded) {
      alert("波形コードの形式が正しくありません。");
      return;
    }
    setProfiles((prev) => [...prev, decoded]);
    setImportCode("");
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(myCode);
    setCopyMessage("コピーしました！仲間に送って重ねてみてください");
    setTimeout(() => setCopyMessage(""), 2500);
  };

  // --- 行動生体認証の視点に基づく「波形の傾向・可能性解説」生成 ---
  const generateWaveInsights = (p: CompatibilityProfile): string[] => {
    const insights: string[] = [];

    // 1. 操作リズム（マイクロ間隔と波の山谷）の解釈
    if (p.avgIntervalMs !== null && p.avgIntervalMs < 650) {
      insights.push(
        `【操作テンポ：高密度・即応型（平均間隔 約${(p.avgIntervalMs / 1000).toFixed(2)}秒）】指先の入力間隔が非常に短く、対象に対して素早く反応・処理を進めようとするリズムが出ています。テンポよく物事を片付けたい傾向がある一方、反応が返ってこない状況ではフラストレーションを感じやすい可能性があります。`
      );
    } else if (p.avgIntervalMs !== null && p.avgIntervalMs > 1600) {
      insights.push(
        `【操作テンポ：熟考・マイペース型（平均間隔 約${(p.avgIntervalMs / 1000).toFixed(2)}秒）】操作と操作の間にゆったりとした「間（ま）」を取る波形です。衝動的に画面を叩くよりも、状況を観察してから一手ずつ動く傾向（あるいは落ち着いた低回転ペース）がうかがえます。`
      );
    } else {
      insights.push(
        `【操作テンポ：バランス・状況適応型】急ぎすぎず止まりすぎない一定の入力リズムが保たれており、画面の状況に合わせて無理なくペースを調整している様子が見られます。`
      );
    }

    // 2. 秩序欲求 vs 曖昧さ耐性（カオス整理の反応）
    if (p.chaosMoves >= 7) {
      insights.push(
        `【空間・秩序への反応：整頓志向の可能性】散らかった状態を目にすると、無意識にルールや枠組みに沿って並べ直したくなる傾向が出ています。日常でも予定や段取りが整理されている方が安心しやすいタイプかもしれません。`
      );
    } else if (p.chaosMoves <= 2) {
      insights.push(
        `【空間・秩序への反応：カオス許容・自由型】目の前が雑然としていても無理に整えようとせず、そのまま受け流せる耐性があります。計画通りに進まない状況や曖昧な空気でもストレスを溜めにくい可能性があります。`
      );
    }

    // 3. 寄り道・好奇心 vs 効率志向
    if (p.eggFound >= 2) {
      insights.push(
        `【刺激への感度：探索・脱線を楽しむ傾向】本筋とは無関係な違和感や仕掛け（イースターエッグ）をすべて拾い上げており、目的達成よりも「途中の面白がり・寄り道」にエネルギーを割く好奇心型の波形です。`
      );
    } else if (p.eggFound === 0) {
      insights.push(
        `【刺激への感度：直線・ノイズ遮断型】余計な装飾や脇道に視線を奪われず、目の前の流れを淡々と進める傾向があります（あるいは単純に仕掛けに気づかず通過した可能性もあります）。`
      );
    }

    // 4. 15秒足止め（予期せぬ停滞）への反応
    const fClicks = p.freezeClicks || 0;
    if (fClicks === 0) {
      insights.push(
        `【予期せぬ停滞への反応：静観・待機耐性】15秒間の強制フリーズ中に一度も画面に触れておらず、「止まっている時間」をそのまま受け入れて待てる落ち着きが波形に表れています。`
      );
    } else {
      const secText =
        p.freezeFirstClickMs !== null
          ? `発生から${(p.freezeFirstClickMs / 1000).toFixed(1)}秒で最初のタップを検知し、`
          : "";
      const burstNote =
        p.minIntervalMs !== null && p.minIntervalMs < 250
          ? `最短${p.minIntervalMs}ms間隔の鋭い連打も見られるため、`
          : "";
      insights.push(
        `【予期せぬ停滞への反応：確認・能動アクション型】足止め中に${secText}計${fClicks}回のタップがありました。${burstNote}「何か反応を引き出したい・状況を動かしたい」という能動性や、待ち時間への違和感が指先に表れた可能性があります。`
      );
    }

    return insights;
  };

  // --- 2人の波形比較（シンクロ率 ＋ 真逆の対比ポイント分離表示） ---
  const calcSyncAnalysis = (me: CompatibilityProfile, peer: CompatibilityProfile) => {
    const switchDiff = Math.abs(me.switchCount - peer.switchCount);
    const chaosDiff = Math.abs(me.chaosMoves - peer.chaosMoves);
    const eggDiff = Math.abs(me.eggFound - peer.eggFound);
    const silenceDiff = Math.abs(me.silenceClicks - peer.silenceClicks);
    const freezeDiff = Math.abs((me.freezeClicks || 0) - (peer.freezeClicks || 0));

    // シンクロ率（類似度）
    const penalty =
      switchDiff * 3.5 +
      chaosDiff * 2 +
      eggDiff * 7 +
      silenceDiff * 2.5 +
      freezeDiff * 3;
    const score = Math.max(10, Math.min(99, Math.round(100 - penalty)));

    const similarities: string[] = [];
    const contrasts: string[] = [];

    // 足止め耐性の比較
    if (freezeDiff >= 5) {
      contrasts.push(
        `足止め反応が真逆（あなた: ${me.freezeClicks || 0}回 vs ${peer.name}: ${peer.freezeClicks || 0}回）。待ち時間やトラブル時の「焦り方・待ち方」のテンポに面白い対比があります。`
      );
    } else {
      similarities.push(
        `予期せぬ待ち時間への反応（あなた: ${me.freezeClicks || 0}回 ／ ${peer.name}: ${peer.freezeClicks || 0}回）が近く、時間の流れ方の感覚が同調しています。`
      );
    }

    // 整理欲求の比較
    if (chaosDiff >= 6) {
      contrasts.push(
        `空間・予定の整理欲求にギャップあり（あなた: ${me.chaosMoves}回 vs ${peer.name}: ${peer.chaosMoves}回）。「きっちり段取りたい派」と「成り行き任せ派」の補完関係になりそうです。`
      );
    } else {
      similarities.push(
        `散らかりや曖昧さへの許容度が近く、一緒に過ごしていても生活リズムの摩擦が起きにくい組み合わせです。`
      );
    }

    // 寄り道感度の比較
    if (eggDiff >= 2) {
      contrasts.push(
        `寄り道・脱線の感度が正反対（あなた: ${me.eggFound}個 vs ${peer.name}: ${peer.eggFound}個）。目的へ一直線に進む人と、途中の変なもので立ち止まる人の対比が出ています。`
      );
    } else if (me.eggFound >= 2 && peer.eggFound >= 2) {
      similarities.push(
        `どちらも寄り道ポイントをすべて拾う好奇心旺盛タイプ。本題から外れた雑談で長く盛り上がれる可能性があります。`
      );
    }

    // 操作テンポの比較
    if (me.avgIntervalMs && peer.avgIntervalMs) {
      const intervalGap = Math.abs(me.avgIntervalMs - peer.avgIntervalMs);
      if (intervalGap >= 800) {
        contrasts.push(
          `指先の操作テンポに約${(intervalGap / 1000).toFixed(1)}秒のクロック差があり、会話や行動の初速に違いが出やすい組み合わせです。`
        );
      }
    }

    return { score, similarities, contrasts };
  };

  // 個体の波長タイプラベル
  const describeWaveType = (p: CompatibilityProfile) => {
    const traits: string[] = [];
    if ((p.freezeClicks || 0) === 0) traits.push("静観マイペース型");
    else if ((p.freezeClicks || 0) >= 6) traits.push("高回転・即応型");
    else traits.push("様子見アクション型");

    if (p.chaosMoves >= 7) traits.push("秩序志向");
    else if (p.chaosMoves <= 2) traits.push("カオス許容");

    if (p.eggFound >= 2) traits.push("寄り道探索");
    else traits.push("直線集中");

    return traits.join(" / ");
  };

  const tabMeta: Record<TabId, { label: string; color: string; short: string }> = {
    chaos: { label: "A: 散らかった空間", color: "#8b5cf6", short: "空間" },
    detour: { label: "B: 退屈な案内文", color: "#ec4899", short: "案内" },
    silence: { label: "C: 空白の待合室", color: "#06b6d4", short: "待機" },
  };

  const detourTexts = [
    "第1条：この文章は、特定の目的を持たないまま淡々と読み進めるための標準的なテキストです。特に急ぐ必要はありません。",
    "第2条：多くの人は、意味のない長文を読むとき、無意識に視線を飛ばすか、あるいは別の刺激を探し始めます。",
    "第3条：ここまで読んだあなたは、すでに全体の半分を通過しました。画面のどこかに奇妙な違和感があるかもしれません。",
    "第4条：最後の段落です。何も起きないまま終わることもあれば、小さな発見が隠れていることもあります。",
  ];

  // 擬似ローディングの進捗率
  const fakeProgress = (() => {
    const passed = FREEZE_DURATION_SEC - freezeRemaining;
    if (passed <= 3) return passed * 22;
    if (passed <= 12) return 66 + (passed - 3) * 2;
    return 85 + (passed - 12) * 5;
  })();

  return (
    <main style={{ maxWidth: 840, margin: "0 auto", padding: "32px 20px", fontFamily: "sans-serif", color: "#111" }}>
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>

      <header style={{ borderBottom: "2px solid #111", paddingBottom: 12, marginBottom: 24, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, letterSpacing: 1 }}>SAN-Sync // 人間波長・行動リズム観測</h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "#555" }}>質問ゼロ。「時間・空間・ノイズ」への操作リズムから無意識のクセを可視化する実験</p>
        </div>
        {phase === "running" && (
          <div style={{ fontSize: 20, fontWeight: "bold", fontFamily: "monospace", background: "#111", color: "#fff", padding: "6px 14px", borderRadius: 6 }}>
            残り {Math.max(0, TEST_DURATION - elapsed)} 秒
          </div>
        )}
      </header>

      {/* --- 1. イントロ画面 --- */}
      {phase === "intro" && (
        <section style={{ background: "#f8fafc", border: "1px solid #cbd5e1", borderRadius: 10, padding: 24 }}>
          <h2 style={{ marginTop: 0, fontSize: 18 }}>実験ルール（所要時間：3分）</h2>
          <ul style={{ lineHeight: 1.8, fontSize: 14, color: "#334155" }}>
            <li>画面には<strong>3つの奇妙な部屋（A・B・C）</strong>があります。</li>
            <li><strong>正解もノルマもありません。</strong>どの部屋にいても、何を触っても、何もしなくても自由です。</li>
            <li>3分間、自分が「なんとなく居心地がいい・気になる」ように過ごしてください。</li>
            <li>終了後に<strong>あなたの操作リズム波形と傾向解説</strong>、および仲間と重ねるための<strong>「波長コード」</strong>が発行されます。</li>
          </ul>

          <div style={{ marginTop: 20, display: "flex", gap: 10, alignItems: "center" }}>
            <input
              type="text"
              placeholder="表示名（ニックネーム・任意）"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              style={{ padding: "10px 14px", fontSize: 14, borderRadius: 6, border: "1px solid #94a3b8", width: 240 }}
            />
            <button
              onClick={startTest}
              style={{ padding: "10px 22px", fontSize: 14, fontWeight: "bold", background: "#111", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer" }}
            >
              3分間の波長観測を始める
            </button>
          </div>
        </section>
      )}

      {/* --- 2. 実行画面（3つの相性テスト ＋ 15秒強制ローディング割り込み） --- */}
      {phase === "running" && (
        <section style={{ position: "relative" }}>
          {isFrozen && (
            <div
              onClick={handleFreezeScreenClick}
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(15, 23, 42, 0.88)",
                backdropFilter: "blur(4px)",
                zIndex: 100,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                color: "#fff",
                cursor: "wait",
                userSelect: "none",
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  border: "4px solid rgba(255,255,255,0.2)",
                  borderTopColor: "#38bdf8",
                  borderRadius: "50%",
                  animation: "spin 1s linear infinite",
                  marginBottom: 18,
                }}
              />
              <div style={{ fontSize: 17, fontWeight: "bold", letterSpacing: 1, marginBottom: 6 }}>
                システム同期・環境データ再構築中...
              </div>
              <div style={{ fontSize: 13, color: "#94a3b8", marginBottom: 20 }}>
                そのまましばらくお待ちください（自動復帰します）
              </div>

              <div style={{ width: 260, height: 8, background: "#334155", borderRadius: 99, overflow: "hidden" }}>
                <div
                  style={{
                    width: `${Math.min(99, fakeProgress)}%`,
                    height: "100%",
                    background: "#38bdf8",
                    transition: "width 0.8s ease",
                  }}
                />
              </div>
              <div style={{ marginTop: 8, fontSize: 12, fontFamily: "monospace", color: "#cbd5e1" }}>
                {Math.min(99, fakeProgress)}%
              </div>
            </div>
          )}

          {/* タブ切り替え */}
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            {(Object.keys(tabMeta) as TabId[]).map((tid) => {
              const isSelected = activeTab === tid;
              return (
                <button
                  key={tid}
                  onClick={() => handleTabChange(tid)}
                  style={{
                    flex: 1,
                    padding: "12px 10px",
                    fontSize: 13,
                    fontWeight: "bold",
                    borderRadius: 8,
                    border: isSelected ? `2px solid ${tabMeta[tid].color}` : "1px solid #cbd5e1",
                    background: isSelected ? "#fff" : "#f1f5f9",
                    color: isSelected ? tabMeta[tid].color : "#475569",
                    cursor: "pointer",
                  }}
                >
                  {tabMeta[tid].label}
                </button>
              );
            })}
          </div>

          <div style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: 24, minHeight: 300, background: "#fff" }}>
            {/* テスト1: カオス整理 */}
            {activeTab === "chaos" && (
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <h3 style={{ marginTop: 0, fontSize: 16, color: "#8b5cf6" }}>A: 雑然と散らかったカード</h3>
                  <button
                    onClick={() => {
                      setChaosItems([...chaosItems].sort(() => Math.random() - 0.5));
                      setChaosMoves((m) => m + 1);
                      chaosMovesRef.current += 1;
                      recordEvent("action", "chaos");
                    }}
                    style={{ fontSize: 12, padding: "4px 10px", background: "#f3e8ff", color: "#6b21a8", border: "none", borderRadius: 4, cursor: "pointer" }}
                  >
                    かき混ぜる
                  </button>
                </div>
                <p style={{ fontSize: 13, color: "#64748b" }}>
                  カードをクリックすると種類ごとに整列します。片付けても、散らかしたまま眺めても自由です。
                </p>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10, marginTop: 16 }}>
                  {chaosItems.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => {
                        setChaosMoves((m) => m + 1);
                        chaosMovesRef.current += 1;
                        recordEvent("action", "chaos");
                        setChaosItems((prev) =>
                          [...prev]
                            .map((x) => (x.id === item.id ? { ...x, sorted: !x.sorted } : x))
                            .sort((a, b) => a.category.localeCompare(b.category) || a.id - b.id)
                        );
                      }}
                      style={{
                        padding: "16px 10px",
                        textAlign: "center",
                        borderRadius: 8,
                        border: item.sorted ? "2px solid #8b5cf6" : "1px dashed #cbd5e1",
                        background: item.sorted ? "#f5f3ff" : "#fafafa",
                        cursor: "pointer",
                        fontSize: 15,
                        fontWeight: item.sorted ? "bold" : "normal",
                        transform: item.sorted ? "none" : `rotate(${(item.id % 5) - 2}deg)`,
                      }}
                    >
                      {item.label}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* テスト2: 寄り道イースターエッグ */}
            {activeTab === "detour" && (
              <div style={{ position: "relative" }}>
                <h3 style={{ marginTop: 0, fontSize: 16, color: "#ec4899" }}>B: 淡々とした案内文</h3>
                <p style={{ fontSize: 13, color: "#64748b" }}>「次へ」を押して読み進めるだけのページです。</p>

                <div style={{ padding: 20, background: "#fdf2f8", borderRadius: 8, marginTop: 14, lineHeight: 1.8, fontSize: 14 }}>
                  {detourTexts[readingStep % detourTexts.length]}
                  {readingStep % detourTexts.length === 2 && (
                    <span
                      onClick={() => triggerEgg("egg_text")}
                      style={{ marginLeft: 8, fontSize: 12, color: "#db2777", textDecoration: "underline", cursor: "pointer" }}
                    >
                      （※実はこの行の裏側に小さなメモが挟まっている）
                    </span>
                  )}
                </div>

                <div style={{ marginTop: 16, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <button
                    onClick={() => {
                      setReadingStep((s) => s + 1);
                      recordEvent("action", "detour");
                    }}
                    style={{ padding: "8px 18px", background: "#ec4899", color: "#fff", border: "none", borderRadius: 6, fontWeight: "bold", cursor: "pointer" }}
                  >
                    次の段落を読む →
                  </button>

                  <span
                    onClick={() => triggerEgg("egg_corner")}
                    title="なんだろう？"
                    style={{ fontSize: 18, cursor: "pointer", opacity: discoveredEggs["egg_corner"] ? 1 : 0.45 }}
                  >
                    {discoveredEggs["egg_corner"] ? "👾 発見！" : "🍄"}
                  </span>
                </div>

                {Object.keys(discoveredEggs).length > 0 && (
                  <div style={{ marginTop: 14, padding: 10, background: "#fefce8", border: "1px solid #fde047", borderRadius: 6, fontSize: 12, color: "#854d0e" }}>
                    ✨ 寄り道ポイントを発見しました（発見数: {Object.keys(discoveredEggs).length} / 2）
                  </div>
                )}
              </div>
            )}

            {/* テスト3: 空白の待機画面 */}
            {activeTab === "silence" && (
              <div
                onClick={() => {
                  setSilenceClicks((c) => c + 1);
                  silenceClicksRef.current += 1;
                  recordEvent("silence_click", "silence");
                }}
                style={{
                  textAlign: "center",
                  padding: "48px 20px",
                  background: "#f8fafc",
                  borderRadius: 8,
                  cursor: "pointer",
                  userSelect: "none",
                }}
              >
                <div style={{ fontSize: 13, color: "#94a3b8", letterSpacing: 2, marginBottom: 12 }}>
                  - 空白の待合室 -
                </div>
                <p style={{ fontSize: 14, color: "#64748b", margin: 0 }}>
                  ここにはボタンも作業もありません。ただ時間が流れています。
                </p>
                <div style={{ marginTop: 24, fontSize: 12, color: "#cbd5e1", fontFamily: "monospace" }}>
                  滞在経過: {silenceWaitSec} 秒
                </div>
                {silenceClicks > 0 && (
                  <div style={{ marginTop: 12, fontSize: 11, color: "#94a3b8" }}>
                    （画面タップ検知: {silenceClicks}回）
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ marginTop: 16, textAlign: "right" }}>
            <button
              onClick={() => finishTest(Math.max(1, elapsed))}
              style={{ fontSize: 12, color: "#64748b", background: "none", border: "1px solid #cbd5e1", padding: "6px 12px", borderRadius: 4, cursor: "pointer" }}
            >
              途中で切り上げて波形を見る
            </button>
          </div>
        </section>
      )}

      {/* --- 3. 波形可視化・傾向解説＆相性比較ダッシュボード --- */}
      {phase === "result" && (
        <section>
          {/* 自分の波長コード */}
          <div style={{ background: "#f1f5f9", padding: 16, borderRadius: 8, marginBottom: 20 }}>
            <div style={{ fontSize: 13, fontWeight: "bold", marginBottom: 6 }}>
              あなたの波長コード（コピーして仲間に送り、お互いのコードを重ねてみてください）
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                readOnly
                value={myCode}
                style={{ flex: 1, padding: "8px 10px", fontSize: 12, fontFamily: "monospace", borderRadius: 4, border: "1px solid #cbd5e1", background: "#fff" }}
              />
              <button
                onClick={handleCopyCode}
                style={{ padding: "8px 16px", background: "#111", color: "#fff", border: "none", borderRadius: 4, fontSize: 13, fontWeight: "bold", cursor: "pointer" }}
              >
                コピー
              </button>
            </div>
            {copyMessage && <div style={{ fontSize: 12, color: "#10b981", marginTop: 4 }}>{copyMessage}</div>}
          </div>

          {/* 仲間のコード追加 */}
          <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
            <input
              type="text"
              placeholder="仲間の波長コードをここに貼り付けて波形を重ねる..."
              value={importCode}
              onChange={(e) => setImportCode(e.target.value)}
              style={{ flex: 1, padding: "10px 12px", fontSize: 13, borderRadius: 6, border: "1px solid #94a3b8" }}
            />
            <button
              onClick={handleAddPeer}
              style={{ padding: "10px 18px", background: "#8b5cf6", color: "#fff", border: "none", borderRadius: 6, fontSize: 13, fontWeight: "bold", cursor: "pointer" }}
            >
              波形を重ねる
            </button>
          </div>

          {/* 凡例 */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, fontSize: 12, marginBottom: 14, alignItems: "center" }}>
            <strong style={{ fontSize: 15 }}>観測波形と傾向リーディング（{profiles.length}名）</strong>
            <span style={{ color: "#8b5cf6", fontWeight: "bold" }}>■ A: 散らかった空間</span>
            <span style={{ color: "#ec4899", fontWeight: "bold" }}>■ B: 退屈な案内文</span>
            <span style={{ color: "#06b6d4", fontWeight: "bold" }}>■ C: 空白の待合室</span>
            <span style={{ color: "#0284c7", background: "#e0f2fe", padding: "1px 6px", borderRadius: 4 }}>水色帯: 15秒足止め区間</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            {profiles.map((p, idx) => {
              const insights = generateWaveInsights(p);
              const sync = idx > 0 ? calcSyncAnalysis(profiles[0], p) : null;
              return (
                <div key={idx} style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: 18, background: "#fff" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 10 }}>
                    <strong style={{ fontSize: 17 }}>
                      {p.name} {idx === 0 && <span style={{ fontSize: 12, color: "#64748b" }}>(あなた)</span>}
                    </strong>
                    <span style={{ fontSize: 12, fontWeight: "bold", color: "#4338ca", background: "#eef2ff", padding: "4px 10px", borderRadius: 4 }}>
                      {describeWaveType(p)}
                    </span>
                  </div>

                  {/* SVG折れ線波形 ＋ 滞在カラーバー */}
                  <RhythmWaveChart wave={p.intensityWave} timeline={p.timeline} tabMeta={tabMeta} />

                  {/* 行動メトリクス一覧 */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, fontSize: 12, color: "#334155", background: "#f8fafc", padding: 10, borderRadius: 6, marginBottom: 14 }}>
                    <div>
                      <div style={{ color: "#64748b" }}>15秒足止め反応</div>
                      <strong style={{ fontSize: 13 }}>
                        {(p.freezeClicks || 0) === 0
                          ? "0回 (完全静観)"
                          : `${p.freezeClicks}回 (${p.freezeFirstClickMs !== null ? `${(p.freezeFirstClickMs / 1000).toFixed(1)}秒後` : "反応あり"})`}
                      </strong>
                    </div>
                    <div>
                      <div style={{ color: "#64748b" }}>操作テンポ平均</div>
                      <strong style={{ fontSize: 13 }}>
                        {p.avgIntervalMs !== null ? `${(p.avgIntervalMs / 1000).toFixed(2)} 秒間隔` : "静観メイン"}
                      </strong>
                    </div>
                    <div>
                      <div style={{ color: "#64748b" }}>空間整理 ／ 寄り道</div>
                      <strong style={{ fontSize: 13 }}>
                        {p.chaosMoves}回 ／ {p.eggFound}個
                      </strong>
                    </div>
                    <div>
                      <div style={{ color: "#64748b" }}>部屋移動回数</div>
                      <strong style={{ fontSize: 13 }}>{p.switchCount} 回</strong>
                    </div>
                  </div>

                  {/* 波形の傾向・可能性解説（行動生体認証の視点） */}
                  <div style={{ background: "#fafafa", border: "1px solid #e2e8f0", borderRadius: 8, padding: 12 }}>
                    <div style={{ fontSize: 12, fontWeight: "bold", color: "#334155", marginBottom: 6 }}>
                      🔍 この波形から読み取れる可能性・行動傾向
                    </div>
                    <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#475569", lineHeight: 1.75 }}>
                      {insights.map((text, i) => (
                        <li key={i} style={{ marginBottom: 4 }}>
                          {text}
                        </li>
                      ))}
                    </ul>
                    <div style={{ marginTop: 6, fontSize: 11, color: "#94a3b8" }}>
                      ※操作リズムは性格の断定ではなく、その時の気分・端末環境・好奇心の向かい方を映す観察メモです。
                    </div>
                  </div>

                  {/* 2人目以降の場合：シンクロ率と「真逆の対比」を分けて表示 */}
                  {sync && (
                    <div style={{ marginTop: 14, padding: 14, background: "#f5f3ff", borderRadius: 8, border: "1px solid #ddd6fe" }}>
                      <div style={{ fontSize: 14, fontWeight: "bold", color: "#5b21b6", marginBottom: 8 }}>
                        あなたとの波長シンクロ率：{sync.score}%
                      </div>

                      {sync.similarities.length > 0 && (
                        <div style={{ marginBottom: sync.contrasts.length > 0 ? 8 : 0 }}>
                          <div style={{ fontSize: 12, fontWeight: "bold", color: "#059669", marginBottom: 2 }}>
                            🤝 似ている・噛み合いやすい波長
                          </div>
                          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#334155", lineHeight: 1.7 }}>
                            {sync.similarities.map((s, si) => (
                              <li key={si}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {sync.contrasts.length > 0 && (
                        <div>
                          <div style={{ fontSize: 12, fontWeight: "bold", color: "#d97706", marginBottom: 2 }}>
                            ⚡ 真逆の対比（面白がり・補完ポイント）
                          </div>
                          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: "#334155", lineHeight: 1.7 }}>
                            {sync.contrasts.map((c, ci) => (
                              <li key={ci}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 24 }}>
            <button
              onClick={() => setPhase("intro")}
              style={{ padding: "8px 16px", fontSize: 13, background: "#fff", border: "1px solid #cbd5e1", borderRadius: 6, cursor: "pointer" }}
            >
              もう一度観測する
            </button>
          </div>
        </section>
      )}
    </main>
  );
}