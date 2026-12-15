"use client";

import React, { useState, useEffect, useRef } from "react";

// --- 型定義 ---
type TabId = "chaos" | "detour" | "silence";

interface LogEvent {
  t: number;
  type: "tab" | "action" | "easter_egg" | "silence_click" | "freeze_click";
  tab?: TabId;
}

interface CompatibilityProfile {
  name: string;
  duration: number;
  switchCount: number;         // 気分の移り変わり・探索頻度
  chaosMoves: number;          // カオスを整理した回数（秩序欲求）
  eggFound: number;            // 寄り道・イースターエッグ反応数（好奇心・脱線度）
  silenceClicks: number;       // 空白画面での連打回数
  freezeClicks: number;        // 15秒強制ローディング中の連打回数（せっかち・耐性指標）
  freezeFirstClickSec: number | null; // 割り込み発生から最初のクリックまでの秒数 (null = 15秒間一度も触らず静観)
  tabRatio: { chaos: number; detour: number; silence: number };
  timeline: TabId[];           // 10秒刻みの滞在タブ
}

const TEST_DURATION = 180;      // 3分間
const FREEZE_START_SEC = 70;    // 開始70秒で強制ローディング発生
const FREEZE_DURATION_SEC = 15; // 15秒間ロック（85秒時点で解除）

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

export default function SanCompatibilityLab() {
  const [phase, setPhase] = useState<"intro" | "running" | "result">("intro");
  const [nickname, setNickname] = useState("");
  const [activeTab, setActiveTab] = useState<TabId>("chaos");
  const [elapsed, setElapsed] = useState(0);

  // 15秒強制ローディング割り込み用ステート
  const [isFrozen, setIsFrozen] = useState(false);
  const [freezeRemaining, setFreezeRemaining] = useState(0);
  const freezeClicksRef = useRef(0);
  const freezeFirstClickSecRef = useRef<number | null>(null);

  // ログ・統計用
  const logsRef = useRef<LogEvent[]>([]);
  const tabTimeRef = useRef<{ chaos: number; detour: number; silence: number }>({
    chaos: 0,
    detour: 0,
    silence: 0,
  });
  const timelineSamplesRef = useRef<TabId[]>([]);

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

  // --- タブB: 寄り道イースターエッグ用ステート ---
  const [readingStep, setReadingStep] = useState(0);
  const [discoveredEggs, setDiscoveredEggs] = useState<Record<string, boolean>>({});

  // --- タブC: 空白の待機画面用ステート ---
  const [silenceWaitSec, setSilenceWaitSec] = useState(0);
  const [silenceClicks, setSilenceClicks] = useState(0);

  // --- 結果・比較用 ---
  const [myCode, setMyCode] = useState("");
  const [profiles, setProfiles] = useState<CompatibilityProfile[]>([]);
  const [importCode, setImportCode] = useState("");
  const [copyMessage, setCopyMessage] = useState("");

  // テスト開始
  const startTest = () => {
    const label = nickname.trim() || `個体#${Math.floor(100 + Math.random() * 900)}`;
    setNickname(label);
    logsRef.current = [{ t: 0, type: "tab", tab: "chaos" }];
    tabTimeRef.current = { chaos: 0, detour: 0, silence: 0 };
    timelineSamplesRef.current = [];
    setElapsed(0);
    setActiveTab("chaos");

    // 強制ローディング関連リセット
    setIsFrozen(false);
    setFreezeRemaining(0);
    freezeClicksRef.current = 0;
    freezeFirstClickSecRef.current = null;

    // 作業状態リセット
    setChaosItems([...initialItems].sort(() => Math.random() - 0.5));
    setChaosMoves(0);
    setReadingStep(0);
    setDiscoveredEggs({});
    setSilenceWaitSec(0);
    setSilenceClicks(0);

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

        if (next % 10 === 0) {
          timelineSamplesRef.current.push(activeTab);
        }

        // 15秒間の強制ローディング制御
        if (next === FREEZE_START_SEC) {
          setIsFrozen(true);
          setFreezeRemaining(FREEZE_DURATION_SEC);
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

  // 強制ローディング中のクリック・タップ検知
  const handleFreezeScreenClick = () => {
    if (!isFrozen) return;
    freezeClicksRef.current += 1;
    if (freezeFirstClickSecRef.current === null) {
      freezeFirstClickSecRef.current = Math.max(0, elapsed - FREEZE_START_SEC);
    }
    logsRef.current.push({ t: elapsed, type: "freeze_click" });
  };

  // タブ切り替え
  const handleTabChange = (newTab: TabId) => {
    if (newTab === activeTab || isFrozen) return;
    setActiveTab(newTab);
    logsRef.current.push({ t: elapsed, type: "tab", tab: newTab });
  };

  // イースターエッグ発見
  const triggerEgg = (eggId: string) => {
    if (discoveredEggs[eggId] || isFrozen) return;
    setDiscoveredEggs((prev) => ({ ...prev, [eggId]: true }));
    logsRef.current.push({ t: elapsed, type: "easter_egg" });
  };

  // テスト終了・集計
  const finishTest = (finalElapsed: number) => {
    const logs = logsRef.current;
    const switchCount = Math.max(0, logs.filter((l) => l.type === "tab").length - 1);
    const eggFound = Object.keys(discoveredEggs).length;
    const totalSec = Math.max(1, finalElapsed);

    const profile: CompatibilityProfile = {
      name: nickname || "匿名個体",
      duration: finalElapsed,
      switchCount,
      chaosMoves,
      eggFound,
      silenceClicks,
      freezeClicks: freezeClicksRef.current,
      freezeFirstClickSec: freezeFirstClickSecRef.current,
      tabRatio: {
        chaos: Math.round((tabTimeRef.current.chaos / totalSec) * 100),
        detour: Math.round((tabTimeRef.current.detour / totalSec) * 100),
        silence: Math.round((tabTimeRef.current.silence / totalSec) * 100),
      },
      timeline:
        timelineSamplesRef.current.length > 0
          ? timelineSamplesRef.current
          : [activeTab],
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

  // --- 相性（波長シンクロ率）の計算ロジック ---
  const calcSyncAnalysis = (me: CompatibilityProfile, peer: CompatibilityProfile) => {
    const switchDiff = Math.abs(me.switchCount - peer.switchCount);
    const chaosDiff = Math.abs(me.chaosMoves - peer.chaosMoves);
    const eggDiff = Math.abs(me.eggFound - peer.eggFound);
    const silenceDiff = Math.abs(me.silenceClicks - peer.silenceClicks);
    const freezeDiff = Math.abs((me.freezeClicks || 0) - (peer.freezeClicks || 0));

    // ズレが大きいほど減点 (100点満点)
    const penalty =
      switchDiff * 3.5 +
      chaosDiff * 2 +
      eggDiff * 7 +
      silenceDiff * 2.5 +
      freezeDiff * 3;
    const score = Math.max(10, Math.min(99, Math.round(100 - penalty)));

    const notes: string[] = [];

    if (freezeDiff >= 5) {
      notes.push("⚡ 予期せぬ足止め（フリーズ）への耐性が真逆（イライラ連打派 vs 泰然自若・静観派）");
    } else if ((me.freezeClicks || 0) === 0 && (peer.freezeClicks || 0) === 0) {
      notes.push("🧘 どちらもトラブルや待機時間に動じず、15秒間ピクリともせず待てる穏やかな同調関係");
    } else if ((me.freezeClicks || 0) >= 5 && (peer.freezeClicks || 0) >= 5) {
      notes.push("🔥 どちらも高回転・せっかち気質。テンポは抜群に合うが、2人揃うと待ち時間でソワソワしがち");
    }

    if (chaosDiff >= 6) {
      notes.push("⚡ 計画・整理欲求にズレあり（旅行の予定をキッチリ決めたい派 vs 現地で気分で動きたい派）");
    } else {
      notes.push("🤝 空間や予定の「散らかり許容度」が近く、一緒にいて気疲れしにくい");
    }

    if (eggDiff >= 2) {
      notes.push("⚡ 脱線・雑談の感度が真逆（目的へ一直線に行きたい派 vs 途中の変な看板で立ち止まる派）");
    } else if (me.eggFound >= 2 && peer.eggFound >= 2) {
      notes.push("✨ どちらも寄り道・好奇心旺盛。意味のない雑談で永遠に盛り上がれる相棒");
    }

    return { score, notes };
  };

  // 個体の波長タイプラベル
  const describeWaveType = (p: CompatibilityProfile) => {
    const traits: string[] = [];
    if ((p.freezeClicks || 0) === 0) traits.push("不動の静観タイプ");
    else if ((p.freezeClicks || 0) >= 6) traits.push("超せっかち連打型");
    else traits.push("様子見タップ型");

    if (p.chaosMoves >= 7) traits.push("キッチリ秩序派");
    else if (p.chaosMoves <= 2) traits.push("カオス許容派");

    if (p.eggFound >= 2) traits.push("寄り道・脱線好き");
    else traits.push("直線・目的志向");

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

  // 擬似ローディングの進捗率（わざと途中で引っかかる動きを演出）
  const fakeProgress = (() => {
    const passed = FREEZE_DURATION_SEC - freezeRemaining;
    if (passed <= 3) return passed * 22; // 最初の3秒で一気に66%まで進む
    if (passed <= 12) return 66 + (passed - 3) * 2; // その後84%までじわじわ停滞してイライラさせる
    return 85 + (passed - 12) * 5;
  })();

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "32px 20px", fontFamily: "sans-serif", color: "#111" }}>
      {/* CSSアニメーション定義 */}
      <style>{`
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `}</style>

      <header style={{ borderBottom: "2px solid #111", paddingBottom: 12, marginBottom: 24, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, letterSpacing: 1 }}>SAN-Sync // 人間波長・相性チェッカー</h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "#555" }}>質問ゼロ。「時間・空間・ノイズ」への無意識の振る舞いだけで相性を測る実験</p>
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
            <li>終了後に発行される<strong>「波長コード」</strong>を仲間と交換すると、2人のシンクロ率が分かります。</li>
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
          {/* 15秒間強制割り込み：疑似ローディングオーバーレイ */}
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

              {/* 途中で停滞する疑似プログレスバー */}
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
                      logsRef.current.push({ t: elapsed, type: "action", tab: "chaos" });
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
                        logsRef.current.push({ t: elapsed, type: "action", tab: "chaos" });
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
                      logsRef.current.push({ t: elapsed, type: "action", tab: "detour" });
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
                  logsRef.current.push({ t: elapsed, type: "silence_click", tab: "silence" });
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
              途中で切り上げて波長を見る
            </button>
          </div>
        </section>
      )}

      {/* --- 3. 波長比較＆相性ダッシュボード --- */}
      {phase === "result" && (
        <section>
          {/* 自分の波長コード */}
          <div style={{ background: "#f1f5f9", padding: 16, borderRadius: 8, marginBottom: 24 }}>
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
          <div style={{ display: "flex", gap: 8, marginBottom: 28 }}>
            <input
              type="text"
              placeholder="仲間の波長コードをここに貼り付けて相性をチェック..."
              value={importCode}
              onChange={(e) => setImportCode(e.target.value)}
              style={{ flex: 1, padding: "10px 12px", fontSize: 13, borderRadius: 6, border: "1px solid #94a3b8" }}
            />
            <button
              onClick={handleAddPeer}
              style={{ padding: "10px 18px", background: "#8b5cf6", color: "#fff", border: "none", borderRadius: 6, fontSize: 13, fontWeight: "bold", cursor: "pointer" }}
            >
              波長を重ねる
            </button>
          </div>

          {/* 波形リスト＆シンクロ判定 */}
          <h2 style={{ fontSize: 17, marginBottom: 12 }}>波長タイムライン比較（{profiles.length}名）</h2>
          <div style={{ display: "flex", gap: 16, fontSize: 12, marginBottom: 12 }}>
            <span style={{ color: "#8b5cf6", fontWeight: "bold" }}>■ A: 散らかった空間</span>
            <span style={{ color: "#ec4899", fontWeight: "bold" }}>■ B: 退屈な案内文</span>
            <span style={{ color: "#06b6d4", fontWeight: "bold" }}>■ C: 空白の待合室</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            {profiles.map((p, idx) => {
              const sync = idx > 0 ? calcSyncAnalysis(profiles[0], p) : null;
              return (
                <div key={idx} style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: 16, background: "#fff" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
                    <strong style={{ fontSize: 16 }}>
                      {p.name} {idx === 0 && <span style={{ fontSize: 12, color: "#64748b" }}>(あなた)</span>}
                    </strong>
                    <span style={{ fontSize: 12, color: "#475569", background: "#f8fafc", padding: "3px 8px", borderRadius: 4 }}>
                      {describeWaveType(p)}
                    </span>
                  </div>

                  {/* 10秒刻みカラーバー */}
                  <div style={{ display: "flex", height: 26, borderRadius: 4, overflow: "hidden", border: "1px solid #e2e8f0", marginBottom: 12 }}>
                    {p.timeline.map((tid, i) => (
                      <div
                        key={i}
                        title={`${(i + 1) * 10}秒時点: ${tabMeta[tid].short}`}
                        style={{
                          flex: 1,
                          background: tabMeta[tid].color,
                          borderRight: "1px solid rgba(255,255,255,0.3)",
                        }}
                      />
                    ))}
                  </div>

                  {/* 行動メトリクス */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, fontSize: 12, color: "#334155", background: "#f8fafc", padding: 10, borderRadius: 6 }}>
                    <div>
                      <div style={{ color: "#64748b" }}>15秒足止め反応</div>
                      <strong style={{ fontSize: 14 }}>
                        {(p.freezeClicks || 0) === 0
                          ? "0回 (完全静観)"
                          : `${p.freezeClicks}回連打 (${p.freezeFirstClickSec ?? 0}秒後)`}
                      </strong>
                    </div>
                    <div>
                      <div style={{ color: "#64748b" }}>空間整理回数</div>
                      <strong style={{ fontSize: 14 }}>{p.chaosMoves} 回</strong>
                    </div>
                    <div>
                      <div style={{ color: "#64748b" }}>寄り道発見</div>
                      <strong style={{ fontSize: 14 }}>{p.eggFound} / 2 個</strong>
                    </div>
                    <div>
                      <div style={{ color: "#64748b" }}>部屋移動回数</div>
                      <strong style={{ fontSize: 14 }}>{p.switchCount} 回</strong>
                    </div>
                  </div>

                  {/* 仲間（2人目以降）の場合、あなたとの波長シンクロ診断を表示 */}
                  {sync && (
                    <div style={{ marginTop: 12, padding: 12, background: "#f5f3ff", borderRadius: 8, border: "1px solid #ddd6fe" }}>
                      <div style={{ fontSize: 14, fontWeight: "bold", color: "#5b21b6", marginBottom: 6 }}>
                        あなたとの波長シンクロ率：{sync.score}%
                      </div>
                      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "#334155", lineHeight: 1.7 }}>
                        {sync.notes.map((n, ni) => (
                          <li key={ni}>{n}</li>
                        ))}
                      </ul>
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