'use client';

import React, { useEffect, useRef, useState } from 'react';

type Stage = 'start' | 's1' | 's2' | 's3' | 's4' | 'end';

interface TelemetryState {
  nick: string;
  t0: number;
  lastEventTime: number;
  intervals: number[];
  pageEnterTime: number;
  pageDurations: [number, number, number, number];
  stageClicks: [number, number, number, number];
  mouseDist: number;
  lastMouse: { x: number; y: number } | null;
  pX: number;
  pY: number;
  npcX: number;
  s1Steps: number;
  s1Sidesteps: number;
  s1WaitMs: number;
  s1LastMove: number;
  s2FixCount: number;
  s2SideOpened: number;
  s2FirstActionMs: number | null;
  s3StallClicks: number;
  s3PostClicks: number;
  s3PostIntervals: number[];
  s3IsStalled: boolean;
  s3StallEndTime: number;
  s3FirstPostClickMs: number | null;
  s4Count: number;
  s4Skipped: number;
}

interface PayloadV2 {
  v: 2;
  n: string;
  t: number;
  d: [number, number, number, number];
  c: [number, number, number, number];
  m: [number, number, number];
  s1: [number, number, number];
  s2: [number, number, number];
  s3: [number, number, number];
  s4: [number, number];
}

function median(arr: number[]): number {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function iqr(arr: number[]): number {
  if (arr.length < 4) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const q1 = s[Math.floor(s.length * 0.25)];
  const q3 = s[Math.floor(s.length * 0.75)];
  return q3 - q1;
}

function clampPct(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

function dotsFromPct(pct: number): string {
  const filled = Math.max(0, Math.min(5, Math.round(pct / 20)));
  return '●'.repeat(filled) + '○'.repeat(5 - filled);
}

function buildMeters(p: PayloadV2) {
  const [steps, sides, waitMs] = p.s1;
  const p1Pct = clampPct((sides * 25 + Math.min(steps, 12) * 3 + Math.min(waitMs / 400, 25)));

  const [fixCount, sideOpened] = p.s2;
  const p2Pct = clampPct(fixCount * 22 + sideOpened * 25);

  const [stallClicks, , postMed] = p.s3;
  const recoveryBoost = postMed > 0 ? Math.min(30, Math.round(1200 / Math.max(postMed, 120))) : 0;
  const p3Pct = clampPct(stallClicks * 18 + recoveryBoost);

  const [s4Count, skipped] = p.s4;
  const p4Pct = clampPct(skipped ? 100 : (s4Count / 5) * 40);

  return [
    { label: 'P1 交差路差分', pct: p1Pct },
    { label: 'P2 微修正差分', pct: p2Pct },
    { label: 'P3 停滞・復帰差分', pct: p3Pct },
    { label: 'P4 抜け穴差分', pct: p4Pct },
  ];
}

function createInitialState(): TelemetryState {
  const t = performance.now();
  return {
    nick: '',
    t0: t,
    lastEventTime: t,
    intervals: [],
    pageEnterTime: t,
    pageDurations: [0, 0, 0, 0],
    stageClicks: [0, 0, 0, 0],
    mouseDist: 0,
    lastMouse: null,
    pX: 28,
    pY: 96,
    npcX: 430,
    s1Steps: 0,
    s1Sidesteps: 0,
    s1WaitMs: 0,
    s1LastMove: t,
    s2FixCount: 0,
    s2SideOpened: 0,
    s2FirstActionMs: null,
    s3StallClicks: 0,
    s3PostClicks: 0,
    s3PostIntervals: [],
    s3IsStalled: true,
    s3StallEndTime: 0,
    s3FirstPostClickMs: null,
    s4Count: 0,
    s4Skipped: 0,
  };
}

function decodePayload(str: string): PayloadV2 {
  const bin = atob(str.trim());
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as PayloadV2;
}

function WaveBars({ payload }: { payload: PayloadV2 }) {
  const totalMs = Math.max(1, payload.t);
  const labels = ['P1', 'P2', 'P3', 'P4'];
  const colors = ['#4b5563', '#6b7280', '#374151', '#9ca3af'];

  return (
    <div style={styles.waveBox}>
      <div style={styles.waveTitle}>滞在・操作波形</div>
      <div style={styles.waveBarRow}>
        {payload.d.map((dur, i) => {
          const widthPct = Math.max(8, (dur / totalMs) * 100);
          const clicks = payload.c?.[i] ?? 0;
          const density = Math.min(1, clicks / Math.max(1, dur / 700));
          return (
            <div
              key={labels[i]}
              style={{
                width: `${widthPct}%`,
                background: colors[i],
                opacity: 0.35 + density * 0.65,
                height: 28,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#fff',
                fontSize: '0.72rem',
                fontFamily: 'monospace',
              }}
              title={`${labels[i]}: ${Math.round(dur)}ms / ${clicks}回`}
            >
              {labels[i]}:{clicks}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Page() {
  const [stage, setStage] = useState<Stage>('start');
  const [nickname, setNickname] = useState('');
  const [displayNick, setDisplayNick] = useState('');

  const [pX, setPX] = useState(28);
  const [pY, setPY] = useState(96);
  const [npcX, setNpcX] = useState(430);

  const [rotA, setRotA] = useState(-1.5);
  const [leftB, setLeftB] = useState(46);
  const [labelB, setLabelB] = useState('項目 Ｂ');
  const [rotC, setRotC] = useState(1);
  const [noteText, setNoteText] = useState('メモを開く');

  const [stallWidth, setStallWidth] = useState('0%');
  const [stallText, setStallText] = useState('待機中...');
  const [postCount, setPostCount] = useState(0);

  const [s4Count, setS4Count] = useState(0);

  const [codeOutput, setCodeOutput] = useState('');
  const [myPayload, setMyPayload] = useState<PayloadV2 | null>(null);
  const [peerCode, setPeerCode] = useState('');
  const [peerPayload, setPeerPayload] = useState<PayloadV2 | null>(null);
  const [diffText, setDiffText] = useState('');

  const stateRef = useRef<TelemetryState>(createInitialState());
  const s3LastPostRef = useRef(0);

  const recordAction = (stageIdx?: 0 | 1 | 2 | 3) => {
    const t = performance.now();
    const st = stateRef.current;
    if (st.lastEventTime > 0) {
      st.intervals.push(t - st.lastEventTime);
    }
    st.lastEventTime = t;
    if (stageIdx !== undefined) {
      st.stageClicks[stageIdx]++;
    }
  };

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const st = stateRef.current;
      if (stage === 'start') return;
      if (st.lastMouse) {
        st.mouseDist += Math.hypot(e.clientX - st.lastMouse.x, e.clientY - st.lastMouse.y);
      }
      st.lastMouse = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [stage]);

  useEffect(() => {
    if (stage !== 's1') return;
    const timer = window.setInterval(() => {
      const st = stateRef.current;
      if (st.npcX > 36 && Math.random() > 0.28) {
        st.npcX -= 3.2;
        setNpcX(st.npcX);
      }
    }, 90);
    return () => window.clearInterval(timer);
  }, [stage]);

  useEffect(() => {
    if (stage !== 's3') return;
    const st = stateRef.current;
    st.s3IsStalled = true;
    s3LastPostRef.current = 0;
    setStallWidth('0%');
    setStallText('待機中...');
    setPostCount(0);

    const t1 = window.setTimeout(() => setStallWidth('38%'), 400);
    const t2 = window.setTimeout(() => {
      st.s3IsStalled = false;
      st.s3StallEndTime = performance.now();
      setStallWidth('100%');
      setStallText('準備完了');
    }, 9000);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [stage]);

  const handleStart = () => {
    const t = performance.now();
    const nick = nickname.trim() || '名無し';
    stateRef.current = {
      ...createInitialState(),
      nick,
      t0: t,
      lastEventTime: t,
      pageEnterTime: t,
      s1LastMove: t,
    };
    setDisplayNick(nick);
    setPX(28);
    setPY(96);
    setNpcX(430);
    setRotA(-1.5);
    setLeftB(46);
    setLabelB('項目 Ｂ');
    setRotC(1);
    setNoteText('メモを開く');
    setS4Count(0);
    setCodeOutput('');
    setMyPayload(null);
    setPeerPayload(null);
    setDiffText('');
    setStage('s1');
  };

  const goStage2 = () => {
    const st = stateRef.current;
    st.pageDurations[0] = Math.round(performance.now() - st.pageEnterTime);
    st.pageEnterTime = performance.now();
    setStage('s2');
  };

  const goStage3 = () => {
    const st = stateRef.current;
    st.pageDurations[1] = Math.round(performance.now() - st.pageEnterTime);
    st.pageEnterTime = performance.now();
    setStage('s3');
  };

  const goStage4 = () => {
    const st = stateRef.current;
    st.pageDurations[2] = Math.round(performance.now() - st.pageEnterTime);
    st.pageEnterTime = performance.now();
    setStage('s4');
  };

  const finishSession = () => {
    const st = stateRef.current;
    const now = performance.now();
    st.pageDurations[3] = Math.round(now - st.pageEnterTime);

    const payload: PayloadV2 = {
      v: 2,
      n: st.nick,
      t: Math.round(now - st.t0),
      d: st.pageDurations,
      c: st.stageClicks,
      m: [Math.round(median(st.intervals)), Math.round(iqr(st.intervals)), Math.round(st.mouseDist)],
      s1: [st.s1Steps, st.s1Sidesteps, Math.round(st.s1WaitMs)],
      s2: [st.s2FixCount, st.s2SideOpened, st.s2FirstActionMs ?? -1],
      s3: [st.s3StallClicks, st.s3FirstPostClickMs ?? -1, Math.round(median(st.s3PostIntervals))],
      s4: [st.s4Count, st.s4Skipped],
    };

    const bytes = new TextEncoder().encode(JSON.stringify(payload));
    let bin = '';
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    setMyPayload(payload);
    setCodeOutput(btoa(bin));
    setStage('end');
  };

  const handleCompare = () => {
    try {
      const mine = myPayload ?? decodePayload(codeOutput);
      const peer = decodePayload(peerCode);
      setPeerPayload(peer);
      setDiffText(
        `[${mine.n}] vs [${peer.n}]\n` +
          `総時間(ms): ${mine.t} / ${peer.t}\n` +
          `操作間隔 中央値(ms): ${mine.m[0]} / ${peer.m[0]} (IQR: ${mine.m[1]} / ${peer.m[1]})\n` +
          `P1(移動/回避): ${mine.s1[0]},${mine.s1[1]} / ${peer.s1[0]},${peer.s1[1]}\n` +
          `P2(微修正/メモ): ${mine.s2[0]},${mine.s2[1]} / ${peer.s2[0]},${peer.s2[1]}\n` +
          `P3(待機中押下/復帰ms): ${mine.s3[0]},${mine.s3[1]} / ${peer.s3[0]},${peer.s3[1]}\n` +
          `P4(回数/スキップ): ${mine.s4[0]},${mine.s4[1]} / ${peer.s4[0]},${peer.s4[1]}`
      );
    } catch {
      setPeerPayload(null);
      setDiffText('コードの形式が正しくありません。');
    }
  };

  const markS2First = () => {
    const st = stateRef.current;
    if (st.s2FirstActionMs === null) {
      st.s2FirstActionMs = Math.round(performance.now() - st.pageEnterTime);
    }
    recordAction(1);
  };

  return (
    <main style={styles.body}>
      <div style={styles.container}>
        {stage === 'start' && (
          <div>
            <h1 style={styles.h1}>SAN世界一つまらないゲーム</h1>
            <p style={styles.lead}>スタート後、各ページで好きなように操作してください</p>
            <p style={styles.lead}>どんどん次のページに行っても良し、ゆっくりやるも良し</p>
            <div style={styles.inputRow}>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="ニックネーム"
                maxLength={24}
                style={styles.input}
              />
              <button type="button" onClick={handleStart} style={styles.btnPrimary}>
                GameSTART
              </button>
            </div>
          </div>
        )}

        {stage === 's1' && (
          <div>
            <div style={styles.header}>
              <span>1 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div style={styles.arena}>
              <div style={styles.corridor} />
              <div style={{ ...styles.dot, left: pX, top: pY, background: '#2b2b2b', zIndex: 2 }} />
              <div style={{ ...styles.dot, left: npcX, top: 96, background: '#9a9a95', zIndex: 1 }} />
            </div>
            <div style={styles.bar}>
              <button
                type="button"
                style={styles.btnSec}
                onClick={() => {
                  const st = stateRef.current;
                  const t = performance.now();
                  if (Math.abs(st.pX - st.npcX) < 42 && st.pY === 96) {
                    st.s1WaitMs += t - st.s1LastMove;
                  }
                  st.s1LastMove = t;
                  recordAction(0);
                  st.s1Steps++;
                  st.pX = Math.min(440, st.pX + 26);
                  setPX(st.pX);
                }}
              >
                進む
              </button>
              <button
                type="button"
                style={styles.btnSec}
                onClick={() => {
                  const st = stateRef.current;
                  recordAction(0);
                  st.s1Sidesteps++;
                  st.pY = st.pY === 96 ? 76 : 96;
                  setPY(st.pY);
                }}
              >
                よける
              </button>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={goStage2}>
                次へ
              </button>
            </div>
          </div>
        )}

        {stage === 's2' && (
          <div>
            <div style={styles.header}>
              <span>2 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div style={styles.arena}>
              <button
                type="button"
                style={{ ...styles.box, top: 34, left: 40, transform: `rotate(${rotA}deg)` }}
                onClick={() => {
                  markS2First();
                  stateRef.current.s2FixCount++;
                  setRotA(0);
                }}
              >
                項目 A
              </button>
              <button
                type="button"
                style={{ ...styles.box, top: 90, left: leftB }}
                onClick={() => {
                  markS2First();
                  stateRef.current.s2FixCount++;
                  setLeftB(40);
                  setLabelB('項目 B');
                }}
              >
                {labelB}
              </button>
              <button
                type="button"
                style={{ ...styles.box, top: 146, left: 40, transform: `rotate(${rotC}deg)` }}
                onClick={() => {
                  markS2First();
                  stateRef.current.s2FixCount++;
                  setRotC(0);
                }}
              >
                項目 C
              </button>
              <button
                type="button"
                style={styles.note}
                onClick={() => {
                  markS2First();
                  stateRef.current.s2SideOpened++;
                  setNoteText('メモ: 特に記載なし');
                }}
              >
                {noteText}
              </button>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={goStage3}>
                次へ
              </button>
            </div>
          </div>
        )}

        {stage === 's3' && (
          <div>
            <div style={styles.header}>
              <span>3 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div style={styles.arena}>
              <div style={styles.progWrap}>
                <div style={{ ...styles.progBar, width: stallWidth }} />
              </div>
              <div style={styles.stallText}>{stallText}</div>
              <div style={{ textAlign: 'center', marginTop: 22 }}>
                <button
                  type="button"
                  style={styles.btnSec}
                  onClick={() => {
                    const st = stateRef.current;
                    const t = performance.now();
                    recordAction(2);
                    if (st.s3IsStalled) {
                      st.s3StallClicks++;
                    } else {
                      if (st.s3FirstPostClickMs === null) {
                        st.s3FirstPostClickMs = Math.round(t - st.s3StallEndTime);
                      }
                      if (s3LastPostRef.current > 0) {
                        st.s3PostIntervals.push(t - s3LastPostRef.current);
                      }
                      s3LastPostRef.current = t;
                      st.s3PostClicks++;
                      setPostCount(st.s3PostClicks);
                      setStallText(`確認済み (${st.s3PostClicks})`);
                    }
                  }}
                >
                  確認 {postCount > 0 ? `(${postCount})` : ''}
                </button>
              </div>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={goStage4}>
                次へ
              </button>
            </div>
          </div>
        )}

        {stage === 's4' && (
          <div>
            <div style={styles.header}>
              <span>4 / 4</span>
              <span>{displayNick}</span>
            </div>
            <div style={styles.arena}>
              <button
                type="button"
                style={styles.skip}
                onClick={() => {
                  const st = stateRef.current;
                  recordAction(3);
                  st.s4Skipped = 1;
                  st.s4Count = 5;
                  setS4Count(5);
                }}
              >
                直接完了
              </button>
              <div style={styles.counter}>{s4Count} / 5</div>
              <div style={{ textAlign: 'center', marginTop: 18 }}>
                <button
                  type="button"
                  style={styles.btnSec}
                  onClick={() => {
                    const st = stateRef.current;
                    recordAction(3);
                    if (st.s4Count < 5) {
                      st.s4Count++;
                      setS4Count(st.s4Count);
                    }
                  }}
                >
                  カウントする
                </button>
              </div>
            </div>
            <div style={styles.footer}>
              <span />
              <button type="button" style={styles.btnPrimary} onClick={finishSession}>
                完了
              </button>
            </div>
          </div>
        )}

        {stage === 'end' && (
          <div>
            <div style={styles.header}>
              <span>記録完了</span>
              <span>{displayNick}</span>
            </div>

            {myPayload && (
              <>
                <WaveBars payload={myPayload} />
                <div style={styles.meterList}>
                  {buildMeters(myPayload).map((m) => (
                    <div key={m.label} style={styles.meterRow}>
                      <span>{m.label}</span>
                      <span style={{ fontFamily: 'monospace' }}>
                        {dotsFromPct(m.pct)} {m.pct}%
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}

            <textarea value={codeOutput} readOnly style={styles.textarea} />
            <div style={{ ...styles.bar, marginTop: 8 }}>
              <button
                type="button"
                style={styles.btnSec}
                onClick={() => navigator.clipboard?.writeText(codeOutput)}
              >
                コードをコピー
              </button>
              <button type="button" style={styles.btnSec} onClick={() => setStage('start')}>
                最初に戻る
              </button>
            </div>
            <div style={styles.compareRow}>
              <input
                type="text"
                value={peerCode}
                onChange={(e) => setPeerCode(e.target.value)}
                placeholder="比較する相手のコードを貼り付け"
                style={styles.input}
              />
              <button type="button" style={styles.btnSec} onClick={handleCompare}>
                比較
              </button>
            </div>
            {peerPayload && <WaveBars payload={peerPayload} />}
            {diffText && <pre style={styles.diff}>{diffText}</pre>}
          </div>
        )}
      </div>
    </main>
  );
}

const styles: Record<string, React.CSSProperties> = {
  body: {
    margin: 0,
    minHeight: '100vh',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    background: '#f6f6f4',
    color: '#222',
    fontFamily: 'system-ui, sans-serif',
  },
  container: {
    width: '100%',
    maxWidth: 560,
    background: '#fff',
    border: '1px solid #ddd',
    borderRadius: 10,
    padding: '28px 24px',
  },
  h1: { fontSize: '1.35rem', margin: '0 0 18px' },
  lead: { margin: '0 0 8px', fontSize: '0.95rem', lineHeight: 1.65 },
  inputRow: { marginTop: 22, display: 'flex', flexDirection: 'column', gap: 12 },
  input: {
    width: '100%',
    padding: '11px 12px',
    fontSize: '1rem',
    border: '1px solid #ddd',
    borderRadius: 6,
    boxSizing: 'border-box',
  },
  btnPrimary: {
    padding: '11px 18px',
    fontSize: '0.95rem',
    fontWeight: 600,
    border: '1px solid #333',
    background: '#333',
    color: '#fff',
    borderRadius: 6,
    cursor: 'pointer',
  },
  btnSec: {
    padding: '10px 16px',
    fontSize: '0.9rem',
    border: '1px solid #ddd',
    background: '#fff',
    color: '#222',
    borderRadius: 6,
    cursor: 'pointer',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    marginBottom: 16,
    fontSize: '0.82rem',
    color: '#777',
  },
  arena: {
    position: 'relative',
    width: '100%',
    height: 220,
    border: '1px solid #ddd',
    borderRadius: 8,
    background: '#fafafa',
    overflow: 'hidden',
    marginBottom: 16,
  },
  corridor: {
    position: 'absolute',
    top: 86,
    left: 20,
    right: 20,
    height: 48,
    background: '#efefec',
    border: '1px solid #e0e0dc',
    borderRadius: 6,
  },
  dot: { position: 'absolute', width: 28, height: 28, borderRadius: '50%' },
  bar: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 },
  footer: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 },
  box: {
    position: 'absolute',
    width: 130,
    height: 44,
    border: '1px solid #bdbdbd',
    background: '#fff',
    borderRadius: 5,
    fontSize: '0.85rem',
    cursor: 'pointer',
  },
  note: {
    position: 'absolute',
    right: 18,
    bottom: 16,
    fontSize: '0.78rem',
    color: '#888',
    border: '1px dashed #ccc',
    padding: '6px 10px',
    borderRadius: 5,
    cursor: 'pointer',
    background: '#fff',
  },
  progWrap: {
    width: '80%',
    height: 12,
    background: '#e9e9e6',
    borderRadius: 99,
    overflow: 'hidden',
    margin: '72px auto 14px',
  },
  progBar: { height: '100%', background: '#444', transition: 'width 0.2s linear' },
  stallText: { textAlign: 'center', fontSize: '0.85rem', color: '#777' },
  skip: {
    position: 'absolute',
    right: 12,
    top: 10,
    fontSize: '0.72rem',
    color: '#aaa',
    background: 'transparent',
    border: 'none',
    cursor: 'pointer',
    textDecoration: 'underline',
  },
  counter: { textAlign: 'center', paddingTop: 56, fontSize: '1.5rem', fontWeight: 600 },
  waveBox: { marginBottom: 12 },
  waveTitle: { fontSize: '0.78rem', color: '#666', marginBottom: 6 },
  waveBarRow: {
    display: 'flex',
    borderRadius: 6,
    overflow: 'hidden',
    border: '1px solid #ddd',
    background: '#f3f3f0',
  },
  meterList: {
    display: 'grid',
    gap: 6,
    padding: 12,
    background: '#fafafa',
    border: '1px solid #e5e5e0',
    borderRadius: 6,
    marginBottom: 12,
    fontSize: '0.84rem',
  },
  meterRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
  textarea: {
    width: '100%',
    height: 110,
    fontFamily: 'monospace',
    fontSize: '0.78rem',
    padding: 10,
    border: '1px solid #ddd',
    borderRadius: 6,
    background: '#fafafa',
    boxSizing: 'border-box',
  },
  compareRow: { display: 'flex', gap: 8, marginTop: 12 },
  diff: {
    marginTop: 12,
    padding: 12,
    background: '#fafafa',
    border: '1px solid #ddd',
    borderRadius: 6,
    fontSize: '0.82rem',
    whiteSpace: 'pre-wrap',
  },
};
