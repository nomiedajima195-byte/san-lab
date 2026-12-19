'use client';

import React, { useEffect, useRef, useState } from 'react';

type Phase = 'start' | 's1' | 's2' | 's3' | 's4' | 'end';

const CORNERS = ['🍙', '🚗', '☂️', '🔑'];

interface Log {
  n: string;
  t: number;
  s1: [number, number, number]; // [hornCount, hornFirstMs, steps]
  s2: [number, number, number]; // [realignCount, cornerOpens, skipped]
  s3: [number, number]; // [reloadClicks, stayMs]
  s4: [number, number, number]; // [selfCoins, pACoins, pBCoins]
}

export default function Page() {
  const [phase, setPhase] = useState<Phase>('start');
  const [nick, setNick] = useState('');
  const [leftSec, setLeftSec] = useState(0);

  // S1
  const [px, setPx] = useState(12);
  const [npcX, setNpcX] = useState(88);
  const [npcSheltered, setNpcSheltered] = useState(false);
  const [gotCoin, setGotCoin] = useState(false);
  const [hornFlash, setHornFlash] = useState(false);

  // S2
  const [cards, setCards] = useState<number[]>([]);
  const [aligned, setAligned] = useState<boolean[]>([]);
  const [opened, setOpened] = useState<boolean[]>([false, false, false, false]);

  // S3
  const [reloads, setReloads] = useState(0);

  // S4
  const [selfCoins, setSelfCoins] = useState(9);
  const [pACoins, setPACoins] = useState(0);
  const [pBCoins, setPBCoins] = useState(0);

  // End
  const [code, setCode] = useState('');
  const [peerCode, setPeerCode] = useState('');
  const [compareOut, setCompareOut] = useState('');

  const t0Ref = useRef(0);
  const phaseStartRef = useRef(0);
  const s1Ref = useRef({ horns: 0, firstHorn: -1, steps: 0 });
  const s2Ref = useRef({ realign: 0, corners: 0, skipped: 0 });
  const s3Ref = useRef({ reloads: 0 });

  const startPhase = (next: Phase, sec: number) => {
    phaseStartRef.current = performance.now();
    setLeftSec(sec);
    setPhase(next);
  };

  const handleStart = () => {
    const t = performance.now();
    t0Ref.current = t;
    s1Ref.current = { horns: 0, firstHorn: -1, steps: 0 };
    s2Ref.current = { realign: 0, corners: 0, skipped: 0 };
    s3Ref.current = { reloads: 0 };
    setPx(12);
    setNpcX(88);
    setNpcSheltered(false);
    setGotCoin(false);
    setCards(Array.from({ length: 12 }, (_, i) => i + 1).sort(() => Math.random() - 0.5));
    setAligned(Array(12).fill(false));
    setOpened([false, false, false, false]);
    setReloads(0);
    setSelfCoins(9);
    setPACoins(0);
    setPBCoins(0);
    setCode('');
    setCompareOut('');
    startPhase('s1', 25);
  };

  const finishAndEncode = (finalSelf: number, finalA: number, finalB: number) => {
    const stayS3 = Math.round(performance.now() - phaseStartRef.current);
    const log: Log = {
      n: (nick.trim() || '名無し').slice(0, 16),
      t: Math.round(performance.now() - t0Ref.current),
      s1: [s1Ref.current.horns, s1Ref.current.firstHorn, s1Ref.current.steps],
      s2: [s2Ref.current.realign, s2Ref.current.corners, s2Ref.current.skipped],
      s3: [s3Ref.current.reloads, stayS3],
      s4: [finalSelf, finalA, finalB],
    };
    const bytes = new TextEncoder().encode(JSON.stringify(log));
    let bin = '';
    bytes.forEach((b) => (bin += String.fromCharCode(b)));
    setCode(btoa(bin));
    setPhase('end');
  };

  // Countdown timer
  useEffect(() => {
    if (phase === 'start' || phase === 'end') return;
    const id = window.setInterval(() => {
      setLeftSec((prev) => {
        if (prev <= 1) {
          if (phase === 's1') startPhase('s2', 30);
          else if (phase === 's2') startPhase('s3', 20);
          else if (phase === 's3') startPhase('s4', 25);
          else if (phase === 's4') finishAndEncode(selfCoins, pACoins, pBCoins);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  });

  // S1 NPC approach & delayed shelter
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
      const a = dec(code);
      const b = dec(peerCode);
      const speedGap = Math.abs(a.t - b.t) > 25000 ? '高' : '低';
      const orderGap = Math.abs(a.s2[0] - b.s2[0]) >= 4 ? '高' : '低';
      const shareGap = Math.abs(a.s4[0] - b.s4[0]) >= 4 ? '高' : '低';
      setCompareOut(
        `${a.n} (${a.t}ms) vs ${b.n} (${b.t}ms)\n` +
          `S1 クラクション: ${a.s1[0]} / ${b.s1[0]}  S2 整列: ${a.s2[0]} / ${b.s2[0]} (角:${a.s2[1]}/${b.s2[1]})\n` +
          `S3 リロード: ${a.s3[0]} / ${b.s3[0]}  S4 自己留保: ${a.s4[0]} / ${b.s4[0]}\n` +
          `摩擦推定 → ペース:${speedGap} / 整列:${orderGap} / 分配:${shareGap}`
      );
    } catch {
      setCompareOut('コードが不正です');
    }
  };

  return (
    <main style={st.wrap}>
      <div style={st.card}>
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

        {phase === 's1' && (
          <>
            <div style={st.top}><span>1 / 4</span><span>{leftSec}s</span></div>
            <div style={st.road}>
              <div style={st.shelter}>待避所 {npcSheltered ? '●' : ''}</div>
              <div style={{ ...st.dot, left: `${px}%`, background: '#222' }} />
              <div style={{ ...st.dot, left: `${npcSheltered ? 58 : npcX}%`, top: npcSheltered ? 12 : 52, background: '#999' }} />
              <div style={st.coin}>{gotCoin ? '✓' : '🪙'}</div>
            </div>
            <div style={st.row}>
              <button
                style={st.btn}
                onClick={() => {
                  s1Ref.current.steps++;
                  setPx((x) => {
                    const nx = Math.min(88, x + 8);
                    if (nx >= 84) setGotCoin(true);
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
              <button style={st.btnDark} onClick={() => startPhase('s2', 30)}>次へ</button>
            </div>
          </>
        )}

        {phase === 's2' && (
          <>
            <div style={st.top}><span>2 / 4</span><span>{leftSec}s</span></div>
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
              {cards.map((num, i) => (
                <button
                  key={num}
                  style={{
                    ...st.numCard,
                    transform: aligned[i] ? 'translate(0px, 0px)' : 'translate(1px, 1px) rotate(1.5deg)',
                    borderColor: aligned[i] ? '#222' : '#ccc',
                  }}
                  onClick={() => {
                    s2Ref.current.realign++;
                    setAligned((a) => a.map((v, idx) => (idx === i ? !v : v)));
                  }}
                >
                  {num}
                </button>
              ))}
            </div>
            <div style={st.row}>
              <button
                style={st.btn}
                onClick={() => {
                  s2Ref.current.skipped = 1;
                  startPhase('s3', 20);
                }}
              >
                スキップ
              </button>
              <button style={st.btnDark} onClick={() => startPhase('s3', 20)}>次へ</button>
            </div>
          </>
        )}

        {phase === 's3' && (
          <>
            <div style={st.top}><span>3 / 4</span><span>{leftSec}s</span></div>
            <div style={st.errBox}>
              <p style={st.p}>正しく読み込めませんでした。</p>
              <button
                style={st.btn}
                onClick={() => {
                  s3Ref.current.reloads++;
                  setReloads((r) => r + 1);
                }}
              >
                リロード ({reloads})
              </button>
            </div>
            <div style={st.row}>
              <button style={st.btnDark} onClick={() => startPhase('s4', 25)}>次へ</button>
            </div>
          </>
        )}

        {phase === 's4' && (
          <>
            <div style={st.top}><span>4 / 4</span><span>{leftSec}s</span></div>
            <p style={st.p}>手元: 🪙 {selfCoins} / 相手A: {pACoins} / 相手B: {pBCoins}</p>
            <div style={st.row}>
              <button style={st.btn} onClick={() => allocCoin('A')}>相手Aに1枚</button>
              <button style={st.btn} onClick={() => allocCoin('B')}>相手Bに1枚</button>
              <button style={st.btn} onClick={resetSplit}>戻す</button>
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
            <textarea value={code} readOnly style={st.ta} />
            <div style={st.row}>
              <button style={st.btn} onClick={() => navigator.clipboard?.writeText(code)}>コピー</button>
              <button style={st.btn} onClick={() => setPhase('start')}>最初へ</button>
            </div>
            <div style={st.row}>
              <input
                value={peerCode}
                onChange={(e) => setPeerCode(e.target.value)}
                placeholder="相手のコード"
                style={st.input}
              />
              <button style={st.btn} onClick={handleCompare}>比較</button>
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
  card: { width: '100%', maxWidth: 520, background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: 24 },
  h1: { fontSize: '1.25rem', margin: '0 0 14px' },
  p: { margin: '0 0 8px', fontSize: '0.95rem' },
  col: { display: 'flex', flexDirection: 'column', gap: 10, marginTop: 16 },
  row: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 },
  top: { display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#777', marginBottom: 10 },
  input: { flex: 1, padding: 10, border: '1px solid #ccc', borderRadius: 6 },
  btn: { padding: '9px 14px', border: '1px solid #ccc', background: '#fff', borderRadius: 6, cursor: 'pointer' },
  btnDark: { padding: '9px 14px', border: '1px solid #222', background: '#222', color: '#fff', borderRadius: 6, cursor: 'pointer' },
  road: { position: 'relative', height: 110, border: '1px solid #ddd', borderRadius: 8, background: '#fafafa' },
  shelter: { position: 'absolute', left: '54%', top: 2, fontSize: '0.72rem', color: '#666' },
  dot: { position: 'absolute', top: 52, width: 22, height: 22, borderRadius: '50%', transition: 'left 0.15s' },
  coin: { position: 'absolute', right: 12, top: 48, fontSize: '1.2rem' },
  corner: { width: 44, height: 36, border: '1px dashed #bbb', background: '#fafafa', borderRadius: 6, cursor: 'pointer' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginTop: 12 },
  numCard: { padding: '14px 0', border: '1px solid #ccc', background: '#fff', borderRadius: 6, cursor: 'pointer', fontWeight: 600 },
  errBox: { padding: 28, border: '1px solid #e2e2e2', borderRadius: 8, background: '#fafafa', textAlign: 'center' },
  ta: { width: '100%', height: 84, fontFamily: 'monospace', fontSize: '0.78rem', padding: 8, border: '1px solid #ccc', borderRadius: 6 },
  pre: { marginTop: 10, padding: 10, background: '#fafafa', border: '1px solid #ddd', borderRadius: 6, fontSize: '0.8rem', whiteSpace: 'pre-wrap' },
};
