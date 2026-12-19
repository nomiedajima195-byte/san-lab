'use client';

import React, { useEffect, useRef, useState } from 'react';

type Phase = 'start' | 'boot' | 's1' | 's2' | 'transition_err' | 's4' | 'end';

const CORNERS = ['🍙', '🚗', '☂️', '🔑'];
const AXES = ['テンポ', '秩序', '耐性', '分配'] as const;

interface Log {
  n: string;
  t: number;
  coins: number;
  s1: [number, number, number]; // [hornCount, hornFirstMs, steps]
  s2: [number, number, number, number]; // [swapCount, realignCount, cornerOpens, skipped]
  s3: [number, number]; // [retryClicks, stayMs] (2->4遷移エラー時のログ)
  s4: [number, number, number]; // [selfCoins, pACoins, pBCoins]
}

function toVec(log: Log): [number, number, number, number] {
  const tempo = Math.min(1, log.s1[0] / 8) * 0.6 + (log.t < 45000 ? 0.4 : 0.15);
  const order = Math.min(1, (log.s2[0] + log.s2[1]) / 14) * 0.75 + (log.s2[3] === 0 ? 0.25 : 0);
  const stress = Math.min(1, log.s3[0] / 10) * 0.7 + (log.s1[1] >= 0 && log.s1[1] < 4000 ? 0.3 : 0);
  const share = Math.max(0, Math.min(1, (9 - log.s4[0]) / 6));
  return [
    Number(tempo.toFixed(2)),
    Number(order.toFixed(2)),
    Number(stress.toFixed(2)),
    Number(share.toFixed(2)),
  ];
}

function Waveform({ a, b }: { a: [number, number, number, number]; b?: [number, number, number, number] }) {
  const pts = (v: number[]) => v.map((val, i) => `${40 + i * 110},${110 - val * 85}`).join(' ');
  return (
    <div style={st.vizBox}>
      <div style={st.vizTitle}>摩擦波形（4軸）</div>
      <svg viewBox="0 0 410 130" style={{ width: '100%', height: 120 }}>
        {[0, 0.5, 1].map((g) => (
          <line
            key={g}
            x1={25}
            x2={395}
            y1={110 - g * 85}
            y2={110 - g * 85}
            stroke="#e5e5e5"
            strokeDasharray="3 3"
          />
        ))}
        {b && <polyline fill="none" stroke="#999" strokeWidth="2" strokeDasharray="4 3" points={pts(b)} />}
        <polyline fill="none" stroke="#111" strokeWidth="2.5" points={pts(a)} />
        {AXES.map((label, i) => (
          <text key={label} x={40 + i * 110} y={126} fontSize="11" textAnchor="middle" fill="#555">
            {label}
          </text>
        ))}
      </svg>
    </div>
  );
}

function FrictionMatrix({
  a,
  b,
}: {
  a: [number, number, number, number];
  b: [number, number, number, number];
}) {
  return (
    <div style={st.vizBox}>
      <div style={st.vizTitle}>摩擦マトリクス（|A - B| 推定）</div>
      <div style={st.matrixGrid}>
        <div style={st.mHead} />
        {AXES.map((ax) => (
          <div key={ax} style={st.mHead}>
            {ax}
          </div>
        ))}
        {AXES.map((rowLabel, r) => (
          <React.Fragment key={rowLabel}>
            <div style={st.mHead}>{rowLabel}</div>
            {AXES.map((colLabel, c) => {
              const diff =
                r === c
                  ? Math.abs(a[r] - b[c])
                  : (Math.abs(a[r] - b[c]) + Math.abs(a[c] - b[r])) / 2;
              const level = Math.min(1, diff);
              const bg = `rgba(180, 35, 24, ${0.08 + level * 0.62})`;
              return (
                <div
                  key={`${rowLabel}-${colLabel}`}
                  style={{ ...st.mCell, background: bg, color: level > 0.55 ? '#fff' : '#222' }}
                  title={`${rowLabel} vs ${colLabel}: ${diff.toFixed(2)}`}
                >
                  {diff.toFixed(1)}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}

export default function Page() {
  const [phase, setPhase] = useState<Phase>('start');
  const [nick, setNick] = useState('');
  const [leftSec, setLeftSec] = useState(0);
  const [coins, setCoins] = useState(0);

  // Loading gimmick
  const [loadPct, setLoadPct] = useState(12);
  const [loadMsg, setLoadMsg] = useState('telemetry.bin を展開中...');

  // S1
  const [px, setPx] = useState(12);
  const [npcX, setNpcX] = useState(88);
  const [npcSheltered, setNpcSheltered] = useState(false);
  const [gotCoin, setGotCoin] = useState(false);
  const [hornFlash, setHornFlash] = useState(false);

  // S2 (並べ替え + 1pxズレ)
  const [cards, setCards] = useState<number[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [aligned, setAligned] = useState<boolean[]>([]);
  const [opened, setOpened] = useState<boolean[]>([false, false, false, false]);

  // 2 -> 4 遷移エラー
  const [retries, setRetries] = useState(0);
  const [errLoading, setErrLoading] = useState(false);

  // S4 (分配)
  const [selfCoins, setSelfCoins] = useState(9);
  const [pACoins, setPACoins] = useState(0);
  const [pBCoins, setPBCoins] = useState(0);

  // End
  const [selfLog, setSelfLog] = useState<Log | null>(null);
  const [peerLog, setPeerLog] = useState<Log | null>(null);
  const [code, setCode] = useState('');
  const [peerCode, setPeerCode] = useState('');
  const [compareOut, setCompareOut] = useState('');

  const t0Ref = useRef(0);
  const phaseStartRef = useRef(0);
  const errStartRef = useRef(0);
  const phaseRef = useRef<Phase>('start');
  const coinsRef = useRef(0);
  const selfCoinsRef = useRef(9);
  const pACoinsRef = useRef(0);
  const pBCoinsRef = useRef(0);
  const s1Ref = useRef({ horns: 0, firstHorn: -1, steps: 0, awarded: false });
  const s2Ref = useRef({ swaps: 0, realign: 0, corners: 0, skipped: 0, awarded: false });
  const s3Ref = useRef({ retries: 0, awarded: false });

  phaseRef.current = phase;
  coinsRef.current = coins;
  selfCoinsRef.current = selfCoins;
  pACoinsRef.current = pACoins;
  pBCoinsRef.current = pBCoins;

  const addCoins = (delta: number) => {
    setCoins((prev) => {
      const next = prev + delta;
      coinsRef.current = next;
      return next;
    });
  };

  const enterPhase = (next: Phase, sec = 0) => {
    phaseStartRef.current = performance.now();
    if (next === 'transition_err') {
      errStartRef.current = performance.now();
      setErrLoading(false);
    }
    setLeftSec(sec);
    setPhase(next);
  };

  const handleStart = () => {
    t0Ref.current = performance.now();
    s1Ref.current = { horns: 0, firstHorn: -1, steps: 0, awarded: false };
    s2Ref.current = { swaps: 0, realign: 0, corners: 0, skipped: 0, awarded: false };
    s3Ref.current = { retries: 0, awarded: false };
    setCoins(0);
    coinsRef.current = 0;
    setPx(12);
    setNpcX(88);
    setNpcSheltered(false);
    setGotCoin(false);
    setCards(Array.from({ length: 12 }, (_, i) => i + 1).sort(() => Math.random() - 0.5));
    setSelectedIdx(null);
    setAligned(Array(12).fill(false));
    setOpened([false, false, false, false]);
    setRetries(0);
    setSelfCoins(9);
    setPACoins(0);
    setPBCoins(0);
    selfCoinsRef.current = 9;
    pACoinsRef.current = 0;
    pBCoinsRef.current = 0;
    setCode('');
    setSelfLog(null);
    setPeerLog(null);
    setCompareOut('');
    setLoadPct(8);
    setLoadMsg('セッションを初期化中...');
    enterPhase('boot', 0);
  };

  // 起動時ロード演出（いかにも読み込んでます感）
  useEffect(() => {
    if (phase !== 'boot') return;
    const msgs = [
      'セッションを初期化中...',
      'ノード同期を確認中...',
      'ダミー地形を生成中...',
      '完了',
    ];
    let step = 0;
    const id = window.setInterval(() => {
      step++;
      setLoadPct((p) => Math.min(99, p + 22 + Math.floor(Math.random() * 14)));
      setLoadMsg(msgs[Math.min(msgs.length - 1, step)]);
      if (step >= 3) {
        window.clearInterval(id);
        setTimeout(() => enterPhase('s1', 25), 350);
      }
    }, 420);
    return () => window.clearInterval(id);
  }, [phase]);

  const finishAndEncode = (finalSelf: number, finalA: number, finalB: number) => {
    const stayErr =
      errStartRef.current > 0 ? Math.round(performance.now() - errStartRef.current) : 0;
    const totalCoins = coinsRef.current + finalSelf;
    const log: Log = {
      n: (nick.trim() || '名無し').slice(0, 16),
      t: Math.round(performance.now() - t0Ref.current),
      coins: totalCoins,
      s1: [s1Ref.current.horns, s1Ref.current.firstHorn, s1Ref.current.steps],
      s2: [s2Ref.current.swaps, s2Ref.current.realign, s2Ref.current.corners, s2Ref.current.skipped],
      s3: [s3Ref.current.retries, stayErr],
      s4: [finalSelf, finalA, finalB],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(log));
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    setSelfLog(log);
    setCode(btoa(bin));
    setPhase('end');
  };

  // S1 / S2 / S4 カウントダウン
  useEffect(() => {
    if (phase !== 's1' && phase !== 's2' && phase !== 's4') return;
    const id = window.setInterval(() => {
      setLeftSec((prev) => {
        if (prev <= 1) {
          const cur = phaseRef.current;
          if (cur === 's1') enterPhase('s2', 35);
          else if (cur === 's2') enterPhase('transition_err', 15);
          else if (cur === 's4') {
            finishAndEncode(selfCoinsRef.current, pACoinsRef.current, pBCoinsRef.current);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  // S1 NPC接近＆待避
  useEffect(() => {
    if (phase !== 's1') return;
    const delayMs = 5500 + Math.floor(Math.random() * 4500);
    let sheltered = false;
    const moveId = window.setInterval(() => {
      if (sheltered) return;
      setNpcX((x) => (x > 56 ? x - 3 : x));
    }, 180);
    const shelterTimer = window.setTimeout(() => {
      sheltered = true;
      setNpcSheltered(true);
    }, delayMs);
    return () => {
      window.clearInterval(moveId);
      window.clearTimeout(shelterTimer);
    };
  }, [phase]);

  const handleCardClick = (idx: number) => {
    if (selectedIdx === null) {
      setSelectedIdx(idx);
      return;
    }
    if (selectedIdx === idx) {
      // 同じカードをもう一度押したら1px整列トグル
      s2Ref.current.realign++;
      if (!s2Ref.current.awarded) {
        s2Ref.current.awarded = true;
        addCoins(1);
      }
      setAligned((a) => a.map((v, i) => (i === idx ? !v : v)));
      setSelectedIdx(null);
      return;
    }
    // 2枚を入れ替え（スワップ）→ 入れ替えた2枚は少しズレた状態にする
    s2Ref.current.swaps++;
    if (!s2Ref.current.awarded) {
      s2Ref.current.awarded = true;
      addCoins(1);
    }
    setCards((prev) => {
      const next = [...prev];
      const tmp = next[selectedIdx];
      next[selectedIdx] = next[idx];
      next[idx] = tmp;
      return next;
    });
    setAligned((prev) => {
      const next = [...prev];
      next[selectedIdx] = false;
      next[idx] = false;
      return next;
    });
    setSelectedIdx(null);
  };

  const handleRetryCircle = () => {
    s3Ref.current.retries++;
    setRetries((r) => r + 1);
    setErrLoading(true);
    window.setTimeout(() => {
      setErrLoading(false);
    }, 650);
  };

  const allocCoin = (target: 'A' | 'B') => {
    if (selfCoins <= 0) return;
    setSelfCoins((s) => s - 1);
    if (target === 'A') setPACoins((a) => a + 1);
    else setPBCoins((b) => b + 1);
  };

  const resetSplit = () => {
    setSelfCoins(9);
    setPACoins(0);
    setPBCoins(0);
  };

  const handleCompare = () => {
    try {
      const dec = (s: string): Log => {
        const bin = atob(s.trim());
        const u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        return JSON.parse(new TextDecoder().decode(u8));
      };
      const a = selfLog ?? dec(code);
      const b = dec(peerCode);
      setPeerLog(b);
      const va = toVec(a);
      const vb = toVec(b);
      const maxGap = Math.max(...va.map((v, i) => Math.abs(v - vb[i])));
      const risk = maxGap >= 0.55 ? '高（要スクリーニング）' : maxGap >= 0.3 ? '中（条件付き）' : '低';
      setCompareOut(
        `${a.n} (${a.coins}🪙) vs ${b.n} (${b.coins}🪙)\n` +
          `摩擦推定: ${risk}  |  S1クラクション:${a.s1[0]}/${b.s1[0]}  S2入替:${a.s2[0]}/${b.s2[0]}  ◎:${a.s3[0]}/${b.s3[0]}  残:${a.s4[0]}/${b.s4[0]}`
      );
    } catch {
      setCompareOut('コードが不正です');
    }
  };

  const renderHud = (stepLabel: string) => (
    <div style={st.top}>
      <span>{stepLabel}</span>
      <div style={st.hudRight}>
        {leftSec > 0 && <span>{leftSec}s</span>}
        <span style={st.coinBadge}>🪙 {coins + (phase === 's4' ? selfCoins : 0)}</span>
      </div>
    </div>
  );

  return (
    <main style={st.wrap}>
      <div style={phase === 'transition_err' ? { ...st.card, ...st.errCard } : st.card}>
        {phase === 'start' && (
          <>
            <h1 style={st.h1}>SAN世界一つまらないゲーム</h1>
            <p style={st.p}>スタート後、各ページで好きなように操作してください。</p>
            <p style={st.p}>どんどん次のページに行っても良し、ゆっくりやるも良し。</p>
            <div style={st.col}>
              <input
                value={nick}
                onChange={(e) => setNick(e.target.value)}
                placeholder="ニックネーム"
                style={st.input}
              />
              <button onClick={handleStart} style={st.btnDark}>
                GameSTART
              </button>
            </div>
          </>
        )}

        {phase === 'boot' && (
          <div style={st.loadBox}>
            <div style={st.loadTitle}>LOADING TELEMETRY</div>
            <div style={st.loadBarTrack}>
              <div style={{ ...st.loadBarFill, width: `${loadPct}%` }} />
            </div>
            <div style={st.loadMeta}>
              <span>{loadMsg}</span>
              <span>{loadPct}%</span>
            </div>
          </div>
        )}

        {phase === 's1' && (
          <>
            {renderHud('1 / 3')}
            <div style={st.road}>
              <div style={st.shelter}>待避所 {npcSheltered ? '●' : ''}</div>
              <div style={{ ...st.dot, left: `${px}%`, background: '#222' }} />
              <div
                style={{
                  ...st.dot,
                  left: `${npcSheltered ? 58 : npcX}%`,
                  top: npcSheltered ? 12 : 52,
                  background: '#999',
                }}
              />
              <div style={st.coin}>{gotCoin ? '✓' : '🪙'}</div>
            </div>
            <div style={st.row}>
              <button
                style={st.btn}
                onClick={() => {
                  s1Ref.current.steps++;
                  setPx((x) => {
                    const nx = Math.min(88, x + 8);
                    if (nx >= 84 && !s1Ref.current.awarded) {
                      s1Ref.current.awarded = true;
                      setGotCoin(true);
                      addCoins(1);
                    }
                    return nx;
                  });
                }}
              >
                →
              </button>
              <button
                style={st.btn}
                onClick={() => {
                  if (s1Ref.current.firstHorn < 0) {
                    s1Ref.current.firstHorn = Math.round(performance.now() - phaseStartRef.current);
                  }
                  s1Ref.current.horns++;
                  setHornFlash(true);
                  setTimeout(() => setHornFlash(false), 180);
                }}
              >
                {hornFlash ? 'プーッ！' : 'クラクション'}
              </button>
              <button style={st.btnDark} onClick={() => enterPhase('s2', 35)}>
                次へ
              </button>
            </div>
          </>
        )}

        {phase === 's2' && (
          <>
            {renderHud('2 / 3')}
            <div style={st.hint}>2枚タップで入替 / 同じカードをもう一度タップで整列</div>
            <div style={st.row}>
              {CORNERS.map((ic, i) => (
                <button
                  key={ic}
                  style={st.corner}
                  onClick={() => {
                    if (!opened[i]) {
                      s2Ref.current.corners++;
                      setOpened((o) => o.map((v, idx) => (idx === i ? true : v)));
                    }
                  }}
                >
                  {opened[i] ? ic : '■'}
                </button>
              ))}
            </div>
            <div style={st.grid}>
              {cards.map((num, i) => {
                const isSel = selectedIdx === i;
                return (
                  <button
                    key={`${num}-${i}`}
                    style={{
                      ...st.numCard,
                      transform: aligned[i] ? 'translate(0px, 0px)' : 'translate(1px, 1px) rotate(1.5deg)',
                      borderColor: isSel ? '#111' : aligned[i] ? '#555' : '#ccc',
                      background: isSel ? '#efefef' : '#fff',
                    }}
                    onClick={() => handleCardClick(i)}
                  >
                    {num}
                  </button>
                );
              })}
            </div>
            <div style={st.row}>
              <button
                style={st.btn}
                onClick={() => {
                  s2Ref.current.skipped = 1;
                  enterPhase('transition_err', 15);
                }}
              >
                スキップ
              </button>
              <button style={st.btnDark} onClick={() => enterPhase('transition_err', 15)}>
                次へ
              </button>
            </div>
          </>
        )}

        {phase === 'transition_err' && (
          <>
            {renderHud('2 → 3 遷移中')}
            <div style={st.errSysBox}>
              <div style={st.errCode}>ERR_SYNC_STALL // ALLOC_HANDSHAKE</div>
              <p style={st.errMsg}>
                {errLoading
                  ? '再同期中... [||||||........]'
                  : '分配フェーズを読み込めませんでした。'}
              </p>
              <button aria-label="retry" style={st.circleBtn} onClick={handleRetryCircle}>
                ◎
              </button>
              {retries > 0 && <div style={st.errSub}>attempt: {retries}</div>}
            </div>
            <div style={st.row}>
              <button style={st.btnDark} onClick={() => enterPhase('s4', 25)}>
                分配へ進む
              </button>
            </div>
          </>
        )}

        {phase === 's4' && (
          <>
            {renderHud('3 / 3')}
            <p style={st.p}>
              手元: 🪙 {selfCoins} / 相手A: {pACoins} / 相手B: {pBCoins}
            </p>
            <div style={st.row}>
              <button style={st.btn} onClick={() => allocCoin('A')}>
                相手Aに1枚
              </button>
              <button style={st.btn} onClick={() => allocCoin('B')}>
                相手Bに1枚
              </button>
              <button style={st.btn} onClick={resetSplit}>
                戻す
              </button>
            </div>
            <div style={st.row}>
              <button style={st.btnDark} onClick={() => finishAndEncode(selfCoins, pACoins, pBCoins)}>
                終了
              </button>
            </div>
          </>
        )}

        {phase === 'end' && (
          <>
            {selfLog && (
              <>
                <Waveform a={toVec(selfLog)} b={peerLog ? toVec(peerLog) : undefined} />
                {peerLog && <FrictionMatrix a={toVec(selfLog)} b={toVec(peerLog)} />}
              </>
            )}
            <textarea value={code} readOnly style={st.ta} />
            <div style={st.row}>
              <button style={st.btn} onClick={() => navigator.clipboard?.writeText(code)}>
                コピー
              </button>
              <button style={st.btn} onClick={() => setPhase('start')}>
                最初へ
              </button>
            </div>
            <div style={st.row}>
              <input
                value={peerCode}
                onChange={(e) => setPeerCode(e.target.value)}
                placeholder="相手のコード"
                style={st.input}
              />
              <button style={st.btn} onClick={handleCompare}>
                比較
              </button>
            </div>
            {compareOut && <pre style={st.pre}>{compareOut}</pre>}
          </>
        )}
      </div>
    </main>
  );
}

const st: Record<string, React.CSSProperties> = {
  wrap: { minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, background: '#f5f5f3' },
  card: { width: '100%', maxWidth: 540, background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: 24 },
  errCard: { background: '#d9d9d9', borderColor: '#b5b5b5', color: '#2b2b2b' },
  h1: { fontSize: '1.25rem', margin: '0 0 14px' },
  p: { margin: '0 0 8px', fontSize: '0.95rem' },
  hint: { fontSize: '0.76rem', color: '#666', marginBottom: 4 },
  col: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 },
  row: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 },
  top: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', color: '#555', marginBottom: 10 },
  hudRight: { display: 'flex', alignItems: 'center', gap: 8 },
  coinBadge: { background: '#efefef', border: '1px solid #d4d4d4', borderRadius: 999, padding: '2px 8px', fontWeight: 600, color: '#222' },
  input: { flex: 1, padding: 10, border: '1px solid #ccc', borderRadius: 6, background: '#fff' },
  btn: { padding: '9px 14px', border: '1px solid #bbb', background: '#fff', borderRadius: 6, cursor: 'pointer', color: '#222' },
  btnDark: { padding: '9px 14px', border: '1px solid #222', background: '#222', color: '#fff', borderRadius: 6, cursor: 'pointer' },
  loadBox: { padding: '28px 12px', fontFamily: 'monospace' },
  loadTitle: { fontSize: '0.82rem', letterSpacing: '0.08em', color: '#444', marginBottom: 10 },
  loadBarTrack: { height: 10, background: '#ececec', border: '1px solid #ccc', borderRadius: 2, overflow: 'hidden' },
  loadBarFill: { height: '100%', background: '#333', transition: 'width 0.3s ease' },
  loadMeta: { display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: '#666', marginTop: 8 },
  road: { position: 'relative', height: 110, border: '1px solid #ddd', borderRadius: 8, background: '#fafafa' },
  shelter: { position: 'absolute', left: '54%', top: 2, fontSize: '0.72rem', color: '#666' },
  dot: { position: 'absolute', top: 52, width: 22, height: 22, borderRadius: '50%', transition: 'left 0.15s' },
  coin: { position: 'absolute', right: 12, top: 48, fontSize: '1.2rem' },
  corner: { width: 44, height: 36, border: '1px dashed #bbb', background: '#fafafa', borderRadius: 6, cursor: 'pointer' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 12 },
  numCard: { padding: '14px 0', border: '1px solid #ccc', background: '#fff', borderRadius: 6, cursor: 'pointer', fontWeight: 600 },
  errSysBox: { padding: '32px 20px', border: '1px solid #9f9f9f', borderRadius: 4, background: '#cfcfcf', textAlign: 'center', fontFamily: 'monospace' },
  errCode: { fontSize: '0.75rem', color: '#4d4d4d', marginBottom: 8 },
  errMsg: { margin: '0 0 18px', fontSize: '0.92rem', color: '#222' },
  errSub: { marginTop: 10, fontSize: '0.72rem', color: '#555' },
  circleBtn: { width: 52, height: 52, borderRadius: '50%', border: '1px solid #777', background: '#e5e5e5', color: '#111', fontSize: '1.4rem', cursor: 'pointer' },
  ta: { width: '100%', height: 76, fontFamily: 'monospace', fontSize: '0.78rem', padding: 8, border: '1px solid #ccc', borderRadius: 6, marginTop: 12 },
  pre: { marginTop: 10, padding: 10, background: '#fafafa', border: '1px solid #ddd', borderRadius: 6, fontSize: '0.8rem', whiteSpace: 'pre-wrap' },
  vizBox: { border: '1px solid #e2e2e2', borderRadius: 8, padding: 10, background: '#fafafa', marginTop: 10 },
  vizTitle: { fontSize: '0.78rem', fontWeight: 600, color: '#444', marginBottom: 4 },
  matrixGrid: { display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 3, marginTop: 6 },
  mHead: { fontSize: '0.68rem', textAlign: 'center', color: '#555', padding: '4px 2px', fontWeight: 600 },
  mCell: { fontSize: '0.74rem', textAlign: 'center', padding: '8px 2px', borderRadius: 4, fontWeight: 600 },
};
