"use client";

import React, { useState, useEffect, useRef } from "react";

// --- 型定義 ---
type TabId = "structure" | "pioneer" | "precision";

interface LogEvent {
  t: number; // 開始からの経過秒 (0 - 180)
  type: "tab" | "action" | "alert_show" | "alert_click";
  tab?: TabId;
}

interface WaveformProfile {
  name: string;
  duration: number;
  switchCount: number;
  actionCount: number;
  alertLatency: number | null; // 秒 (null = 無視)
  tabRatio: { structure: number; pioneer: number; precision: number };
  timeline: TabId[]; // 10秒刻みの滞在タブ (最大18スロット)
}

const TEST_DURATION = 180; // 3分間 (動作確認用に短くしたい場合は 30 などに変更)
const ALERT_TRIGGER_SEC = 75; // 1分15秒時点で擬似アラート発生

// UTF-8対応 Base64 エンコード/デコード
function encodeProfile(profile: WaveformProfile): string {
  const json = JSON.stringify(profile);
  return btoa(encodeURIComponent(json));
}

function decodeProfile(code: string): WaveformProfile | null {
  try {
    const json = decodeURIComponent(atob(code.trim()));
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed.name === "string" && Array.isArray(parsed.timeline)) {
      return parsed as WaveformProfile;
    }
    return null;
  } catch {
    return null;
  }
}

export default function SanLabPrototype() {
  // 画面フェーズ: intro | running | result
  const [phase, setPhase] = useState<"intro" | "running" | "result">("intro");
  const [nickname, setNickname] = useState("");
  const [activeTab, setActiveTab] = useState<TabId>("structure");
  const [elapsed, setElapsed] = useState(0);

  // 擬似アラート状態
  const [alertVisible, setAlertVisible] = useState(false);
  const [alertHandled, setAlertHandled] = useState(false);
  const alertShownAtRef = useRef<number | null>(null);

  // 行動ログ記録用
  const logsRef = useRef<LogEvent[]>([]);
  const tabTimeRef = useRef<{ structure: number; pioneer: number; precision: number }>({
    structure: 0,
    pioneer: 0,
    precision: 0,
  });
  const timelineSamplesRef = useRef<TabId[]>([]);

  // 3つのミニ作業用のステート
  // タブA: 構造・バグ探し
  const [bugFixed, setBugFixed] = useState<Record<number, boolean>>({});
  // タブB: カオス・新規アイデア出し
  const [ideaInput, setIdeaInput] = useState("");
  const [ideas, setIdeas] = useState<string[]>([]);
  // タブC: 精密仕分け
  const [sortIndex, setSortIndex] = useState(0);
  const [sortScore, setSortScore] = useState(0);

  // 結果・比較用
  const [myCode, setMyCode] = useState("");
  const [profiles, setProfiles] = useState<WaveformProfile[]>([]);
  const [importCode, setImportCode] = useState("");
  const [copyMessage, setCopyMessage] = useState("");

  // --- ミニ作業用データ ---
  const bugItems = [
    { id: 1, text: "ルール1: 全員が朝7時に起きる。ただし夜型シフトの者は朝9時に就寝する。", bug: "矛盾あり" },
    { id: 2, text: "ルール2: 資源配分は全員均等とする。ただし貢献度上位10%に全資源の95%を配る。", bug: "矛盾あり" },
    { id: 3, text: "ルール3: 会議はすべて非同期テキストで行う。毎日10時に全員対面で集合する。", bug: "矛盾あり" },
    { id: 4, text: "ルール4: 発言は完全に自由である。許可のない提案は罰則の対象となる。", bug: "矛盾あり" },
  ];

  const sortCodes = [
    { code: "AX-774-B", valid: true },
    { code: "AX-774-8", valid: false },
    { code: "BX-102-A", valid: true },
    { code: "BX-1O2-A", valid: false },
    { code: "CX-909-C", valid: true },
    { code: "CX-909-G", valid: false },
    { code: "DX-551-B", valid: true },
    { code: "DX-551-D", valid: false },
  ];

  // --- テスト開始 ---
  const startTest = () => {
    const label = nickname.trim() || `個体#${Math.floor(100 + Math.random() * 900)}`;
    setNickname(label);
    logsRef.current = [{ t: 0, type: "tab", tab: "structure" }];
    tabTimeRef.current = { structure: 0, pioneer: 0, precision: 0 };
    timelineSamplesRef.current = [];
    setElapsed(0);
    setActiveTab("structure");
    setAlertVisible(false);
    setAlertHandled(false);
    alertShownAtRef.current = null;
    setBugFixed({});
    setIdeas([]);
    setSortIndex(0);
    setSortScore(0);
    setPhase("running");
  };

  // --- タイマーと行動サンプリング ---
  useEffect(() => {
    if (phase !== "running") return;

    const timer = setInterval(() => {
      setElapsed((prev) => {
        const next = prev + 1;

        // 滞在時間カウント
        tabTimeRef.current[activeTab] += 1;

        // 10秒ごとに現在の滞在タブをサンプリング (最大18スロット)
        if (next % 10 === 0) {
          timelineSamplesRef.current.push(activeTab);
        }

        // 擬似アラートのトリガー
        if (next === ALERT_TRIGGER_SEC && !alertHandled) {
          setAlertVisible(true);
          alertShownAtRef.current = next;
          logsRef.current.push({ t: next, type: "alert_show" });
        }

        // 終了判定
        if (next >= TEST_DURATION) {
          clearInterval(timer);
          finishTest(next);
        }
        return next;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [phase, activeTab, alertHandled]);

  // --- タブ切り替え記録 ---
  const handleTabChange = (newTab: TabId) => {
    if (newTab === activeTab) return;
    setActiveTab(newTab);
    logsRef.current.push({ t: elapsed, type: "tab", tab: newTab });
  };

  // --- アクション記録 ---
  const recordAction = (tab: TabId) => {
    logsRef.current.push({ t: elapsed, type: "action", tab });
  };

  // --- 擬似アラート対応 ---
  const handleAlertClick = () => {
    if (!alertVisible) return;
    setAlertVisible(false);
    setAlertHandled(true);
    logsRef.current.push({ t: elapsed, type: "alert_click" });
  };

  // --- テスト終了・波形集計 ---
  const finishTest = (finalElapsed: number) => {
    const logs = logsRef.current;
    const switchCount = logs.filter((l) => l.type === "tab").length - 1;
    const actionCount = logs.filter((l) => l.type === "action").length;

    const showEv = logs.find((l) => l.type === "alert_show");
    const clickEv = logs.find((l) => l.type === "alert_click");
    const alertLatency =
      showEv && clickEv ? Math.max(1, clickEv.t - showEv.t) : null;

    const totalSec = Math.max(1, finalElapsed);
    const tabRatio = {
      structure: Math.round((tabTimeRef.current.structure / totalSec) * 100),
      pioneer: Math.round((tabTimeRef.current.pioneer / totalSec) * 100),
      precision: Math.round((tabTimeRef.current.precision / totalSec) * 100),
    };

    const profile: WaveformProfile = {
      name: nickname || "匿名個体",
      duration: finalElapsed,
      switchCount: Math.max(0, switchCount),
      actionCount,
      alertLatency,
      tabRatio,
      timeline:
        timelineSamplesRef.current.length > 0
          ? timelineSamplesRef.current
          : [activeTab],
    };

    const code = encodeProfile(profile);
    setMyCode(code);
    setProfiles([profile]);
    setPhase("result");
  };

  // --- 仲間の波形コードを追加 ---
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
    setCopyMessage("コピーしました！仲間に送ってください");
    setTimeout(() => setCopyMessage(""), 2500);
  };

  // タブごとの色定義
  const tabMeta: Record<TabId, { label: string; color: string; short: string }> = {
    structure: { label: "A: 構造・矛盾チェック", color: "#3b82f6", short: "構造" },
    pioneer: { label: "B: 新規アイデア放出", color: "#f59e0b", short: "開拓" },
    precision: { label: "C: 精密コード仕分け", color: "#10b981", short: "精密" },
  };

  // 簡易OSタイプ判定ラベル（観察用）
  const inferTendency = (p: WaveformProfile) => {
    const tags: string[] = [];
    if (p.switchCount >= 5) tags.push("高頻度探索型 (7R傾向)");
    else if (p.switchCount <= 1) tags.push("一点没頭・定着型 (4R傾向)");
    else tags.push("バランス遷移型");

    if (p.alertLatency !== null && p.alertLatency <= 5) tags.push("即応・危機管理反応");
    else if (p.alertLatency === null) tags.push("ノイズ遮断・過集中");

    const maxTab = (Object.keys(p.tabRatio) as TabId[]).reduce((a, b) =>
      p.tabRatio[a] > p.tabRatio[b] ? a : b
    );
    tags.push(`主戦場: ${tabMeta[maxTab].short}`);
    return tags.join(" / ");
  };

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "32px 20px", fontFamily: "sans-serif", color: "#111" }}>
      <header style={{ borderBottom: "2px solid #111", paddingBottom: 12, marginBottom: 24, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, letterSpacing: 1 }}>SAN-Lab // 行動波形観測プロトタイプ</h1>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: "#555" }}>自己申告ゼロ・操作リズムの足跡だけで脳のOS波形を比較する実験おもちゃ</p>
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
            <li>画面に<strong>3つの異なる作業タブ（A・B・C）</strong>が用意されています。</li>
            <li><strong>順番も時間配分も完全に自由</strong>です。全部終わらせる必要はありません。</li>
            <li>自分が「なんとなく触りたくなるもの」を3分間自由に触ってください。</li>
            <li>終了後、あなたの動きのクセから生成された<strong>「波形コード」</strong>が発行されます。</li>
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
              3分間の観測を開始する
            </button>
          </div>
        </section>
      )}

      {/* --- 2. 実行画面（3つのミニ作業＋擬似アラート） --- */}
      {phase === "running" && (
        <section style={{ position: "relative" }}>
          {/* 擬似アラート（割り込み刺激） */}
          {alertVisible && (
            <div
              onClick={handleAlertClick}
              style={{
                position: "fixed",
                bottom: 24,
                right: 24,
                background: "#dc2626",
                color: "#fff",
                padding: "14px 18px",
                borderRadius: 8,
                boxShadow: "0 10px 25px rgba(0,0,0,0.25)",
                cursor: "pointer",
                zIndex: 50,
                fontWeight: "bold",
                fontSize: 13,
              }}
            >
              ⚠️ システム同期ズレ検知：クリックして再調整
            </div>
          )}

          {/* タブ切り替えバー */}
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

          {/* 作業エリア本体 */}
          <div style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: 24, minHeight: 280, background: "#fff" }}>
            {/* タブA: 構造・矛盾チェック */}
            {activeTab === "structure" && (
              <div>
                <h3 style={{ marginTop: 0, fontSize: 16, color: "#3b82f6" }}>A: 制度設計の矛盾（バグ）を指摘してください</h3>
                <p style={{ fontSize: 13, color: "#64748b" }}>論理的に破綻している箇所をクリックして修正フラグを立てます。</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
                  {bugItems.map((item) => (
                    <div
                      key={item.id}
                      onClick={() => {
                        setBugFixed((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                        recordAction("structure");
                      }}
                      style={{
                        padding: 12,
                        borderRadius: 6,
                        border: "1px solid #e2e8f0",
                        background: bugFixed[item.id] ? "#eff6ff" : "#f8fafc",
                        cursor: "pointer",
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 14,
                      }}
                    >
                      <span>{item.text}</span>
                      <span style={{ fontWeight: "bold", color: bugFixed[item.id] ? "#2563eb" : "#94a3b8" }}>
                        {bugFixed[item.id] ? "✓ バグ修正済" : "未検証"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* タブB: 新規アイデア放出 */}
            {activeTab === "pioneer" && (
              <div>
                <h3 style={{ marginTop: 0, fontSize: 16, color: "#f59e0b" }}>B: 新しい実験国家のルールを自由に放り込んでください</h3>
                <p style={{ fontSize: 13, color: "#64748b" }}>実現可能性は不要。思いついたアイデアを単語でも短文でも追加できます。</p>
                <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
                  <input
                    type="text"
                    placeholder="例：昼寝を義務化する、通貨に有効期限をつける..."
                    value={ideaInput}
                    onChange={(e) => setIdeaInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && ideaInput.trim()) {
                        setIdeas((prev) => [ideaInput.trim(), ...prev]);
                        setIdeaInput("");
                        recordAction("pioneer");
                      }
                    }}
                    style={{ flex: 1, padding: "10px 12px", borderRadius: 6, border: "1px solid #cbd5e1", fontSize: 14 }}
                  />
                  <button
                    onClick={() => {
                      if (!ideaInput.trim()) return;
                      setIdeas((prev) => [ideaInput.trim(), ...prev]);
                      setIdeaInput("");
                      recordAction("pioneer");
                    }}
                    style={{ padding: "10px 16px", background: "#f59e0b", color: "#fff", border: "none", borderRadius: 6, fontWeight: "bold", cursor: "pointer" }}
                  >
                    追加
                  </button>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
                  {ideas.map((idea, idx) => (
                    <span key={idx} style={{ background: "#fef3c7", color: "#92400e", padding: "6px 12px", borderRadius: 20, fontSize: 13 }}>
                      {idea}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* タブC: 精密コード仕分け */}
            {activeTab === "precision" && (
              <div>
                <h3 style={{ marginTop: 0, fontSize: 16, color: "#10b981" }}>C: 規格コードの正誤を精密に仕分けてください</h3>
                <p style={{ fontSize: 13, color: "#64748b" }}>規則：「先頭2文字が英大文字 - 数字3桁 - 末尾1文字がA/B/C」なら正常、それ以外はエラー。</p>
                <div style={{ marginTop: 20, textAlign: "center", padding: 24, background: "#f8fafc", borderRadius: 8 }}>
                  <div style={{ fontSize: 28, fontFamily: "monospace", fontWeight: "bold", letterSpacing: 2, marginBottom: 16 }}>
                    {sortCodes[sortIndex % sortCodes.length].code}
                  </div>
                  <div style={{ display: "flex", justifyContent: "center", gap: 12 }}>
                    <button
                      onClick={() => {
                        const current = sortCodes[sortIndex % sortCodes.length];
                        if (current.valid) setSortScore((s) => s + 1);
                        setSortIndex((i) => i + 1);
                        recordAction("precision");
                      }}
                      style={{ padding: "10px 24px", background: "#10b981", color: "#fff", border: "none", borderRadius: 6, fontWeight: "bold", cursor: "pointer" }}
                    >
                      正常 (OK)
                    </button>
                    <button
                      onClick={() => {
                        const current = sortCodes[sortIndex % sortCodes.length];
                        if (!current.valid) setSortScore((s) => s + 1);
                        setSortIndex((i) => i + 1);
                        recordAction("precision");
                      }}
                      style={{ padding: "10px 24px", background: "#64748b", color: "#fff", border: "none", borderRadius: 6, fontWeight: "bold", cursor: "pointer" }}
                    >
                      エラー (NG)
                    </button>
                  </div>
                  <div style={{ marginTop: 12, fontSize: 12, color: "#64748b" }}>
                    処理数: {sortIndex} 件 / 正解数: {sortScore} 件
                  </div>
                </div>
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

      {/* --- 3. 波形比較ダッシュボード --- */}
      {phase === "result" && (
        <section>
          {/* 自分の波形コード共有ボックス */}
          <div style={{ background: "#f1f5f9", padding: 16, borderRadius: 8, marginBottom: 24 }}>
            <div style={{ fontSize: 13, fontWeight: "bold", marginBottom: 6 }}>あなたの波形コード（これをコピーしてLINEやDiscordで仲間に共有）</div>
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

          {/* 仲間のコード貼り付けフォーム */}
          <div style={{ display: "flex", gap: 8, marginBottom: 28 }}>
            <input
              type="text"
              placeholder="仲間から送られた波形コードをここに貼り付けて重ねる..."
              value={importCode}
              onChange={(e) => setImportCode(e.target.value)}
              style={{ flex: 1, padding: "10px 12px", fontSize: 13, borderRadius: 6, border: "1px solid #94a3b8" }}
            />
            <button
              onClick={handleAddPeer}
              style={{ padding: "10px 18px", background: "#2563eb", color: "#fff", border: "none", borderRadius: 6, fontSize: 13, fontWeight: "bold", cursor: "pointer" }}
            >
              波形を重ねる
            </button>
          </div>

          {/* 波形比較リスト */}
          <h2 style={{ fontSize: 17, marginBottom: 12 }}>行動波形比較タイムライン（{profiles.length}名）</h2>
          <div style={{ display: "flex", gap: 16, fontSize: 12, marginBottom: 12 }}>
            <span style={{ color: "#3b82f6", fontWeight: "bold" }}>■ A: 構造・矛盾</span>
            <span style={{ color: "#f59e0b", fontWeight: "bold" }}>■ B: 新規開拓</span>
            <span style={{ color: "#10b981", fontWeight: "bold" }}>■ C: 精密仕分け</span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {profiles.map((p, idx) => (
              <div key={idx} style={{ border: "1px solid #cbd5e1", borderRadius: 10, padding: 16, background: "#fff" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
                  <strong style={{ fontSize: 16 }}>{p.name}</strong>
                  <span style={{ fontSize: 12, color: "#475569", background: "#f8fafc", padding: "3px 8px", borderRadius: 4 }}>
                    {inferTendency(p)}
                  </span>
                </div>

                {/* 10秒刻みの時系列カラーバー（波形の遷移） */}
                <div style={{ display: "flex", height: 26, borderRadius: 4, overflow: "hidden", border: "1px solid #e2e8f0", marginBottom: 10 }}>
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

                {/* 定量テレメトリー指標 */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, fontSize: 12, color: "#334155", background: "#f8fafc", padding: 10, borderRadius: 6 }}>
                  <div>
                    <div style={{ color: "#64748b" }}>タブ切替回数</div>
                    <strong style={{ fontSize: 15 }}>{p.switchCount} 回</strong>
                  </div>
                  <div>
                    <div style={{ color: "#64748b" }}>総アクション数</div>
                    <strong style={{ fontSize: 15 }}>{p.actionCount} 回</strong>
                  </div>
                  <div>
                    <div style={{ color: "#64748b" }}>割り込み反応</div>
                    <strong style={{ fontSize: 15 }}>
                      {p.alertLatency !== null ? `${p.alertLatency} 秒で対応` : "完全無視"}
                    </strong>
                  </div>
                  <div>
                    <div style={{ color: "#64748b" }}>滞在比率 (A/B/C)</div>
                    <strong>
                      {p.tabRatio.structure}% / {p.tabRatio.pioneer}% / {p.tabRatio.precision}%
                    </strong>
                  </div>
                </div>
              </div>
            ))}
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