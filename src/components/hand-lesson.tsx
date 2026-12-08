'use client';

import { useEffect, useState, type ReactNode } from 'react';

import {
  type Card,
  type SimulationResult,
  HAND_NAMES,
  RANK_DISPLAY,
  SUIT_SYMBOLS,
  parseCard,
} from '@/lib/poker-engine';
import {
  type ExactEquityResult,
  type ExactProgress,
  type IndependenceEstimateResult,
  type IndependenceSample,
  type PreflopEstimateResult,
  approximateDealCount,
  exactDealCount,
  formatDealCount,
  getExactSupport,
  nCk,
  solveExactAsync,
  solveIndependenceEstimateAsync,
  solvePreflopEstimateAsync,
} from '@/lib/exact-odds';
import {
  type LearningGuide,
  POT_ODDS_REFERENCE,
  chanceToHit,
  formatOddsAgainst,
  percent,
  readEquity,
} from '@/lib/hand-lessons';

type HandLessonProps = {
  guide: LearningGuide;
  result: SimulationResult;
  numOpponents: number;
  playerCards: Card[];
  communityCards: Card[];
  opponentHands: (Card | null)[][];
};

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-md border border-zinc-800/80 bg-zinc-900/60 px-2.5 py-2">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</div>
      <div className="text-base font-bold tabular-nums text-white">{value}</div>
      <div className="text-[10px] text-zinc-500">{sub}</div>
    </div>
  );
}

function Panel({
  title,
  children,
  tone = 'sky',
}: {
  title: string;
  children: ReactNode;
  tone?: 'sky' | 'amber';
}) {
  return (
    <div className="space-y-2 rounded-md border border-zinc-800/80 bg-zinc-900/40 p-3">
      <div
        className={`text-[10px] font-semibold uppercase tracking-wider ${
          tone === 'amber' ? 'text-amber-300/80' : 'text-sky-300/80'
        }`}
      >
        {title}
      </div>
      {children}
    </div>
  );
}

function MathLine({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-1 font-mono text-[11px] leading-relaxed text-zinc-400">
      {children}
    </div>
  );
}

function Highlight({ children }: { children: ReactNode }) {
  return <span className="font-semibold text-sky-300">{children}</span>;
}

function signedPoints(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}`;
}

function cardLabel(card: Card): string {
  const { rank, suit } = parseCard(card);
  return `${RANK_DISPLAY[rank]}${SUIT_SYMBOLS[suit]}`;
}

function handCategoryName(rank: number): string {
  return HAND_NAMES[rank as keyof typeof HAND_NAMES] ?? 'Unknown';
}

function formatBigDeals(deals: number): string {
  if (!Number.isFinite(deals)) return 'an astronomical number of';
  if (deals < 1e15) return Math.round(deals).toLocaleString();
  const exponent = Math.floor(Math.log10(deals));
  const mantissa = deals / 10 ** exponent;
  return `${mantissa.toFixed(1)} × 10^${exponent}`;
}

function formatBigYears(deals: number): string {
  const seconds = deals / 1e7;
  if (seconds < 60) return `${Math.round(seconds)} seconds`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)} minutes`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} hours`;
  const days = seconds / 86400;
  if (days < 365) return `${Math.round(days)} days`;
  const years = days / 365.25;
  if (years < 1e4) return `${Math.round(years).toLocaleString()} years`;
  if (years < 1e6) return `${(years / 1e3).toFixed(1)} thousand years`;
  if (years < 1e9) return `${(years / 1e6).toFixed(1)} million years`;
  if (years < 1e12) return `${(years / 1e9).toFixed(1)} billion years`;
  return `${(years / 1e12).toFixed(1)} trillion years`;
}

/** Renders "1 − (38/47 × 37/46)" for the two-card case. */
function twoCardFormula(outs: number, unseen: number): string {
  const miss = Math.max(0, unseen - outs);
  return `1 − (${miss}/${unseen} × ${Math.max(0, miss - 1)}/${Math.max(1, unseen - 1)})`;
}

type WorkedExampleProps = {
  sample: IndependenceSample;
  playerCards: Card[];
  runoutCount: number;
  runoutName: string;
  runoutPlural: string;
  averageNote: string;
  showStreetCounts?: boolean;
};

function WorkedExample({
  sample,
  playerCards,
  runoutCount,
  runoutName,
  runoutPlural,
  averageNote,
  showStreetCounts = false,
}: WorkedExampleProps) {
  return (
    <div className="space-y-1.5 rounded-md border border-zinc-700/70 bg-zinc-950/40 p-2">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
        Worked example — one {runoutName}
      </div>
      <div className="font-mono text-[11px] text-white">
        Your hand {playerCards.map(cardLabel).join(' ')} · board {sample.board.map(cardLabel).join(' ')} · your
        best: {handCategoryName(sample.playerHandRank)}
      </div>
      <div className="text-[11px] text-zinc-300">
        On this board you beat {sample.counts.youBeat} · tie {sample.counts.tie} · lose to {sample.counts.beatYou} of
        the 990 hands.
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-wider text-emerald-300">
            You beat ({sample.counts.youBeat})
          </div>
          {sample.youBeat.length > 0 ? (
            sample.youBeat.map(example => (
              <div key={`beat-${example.cards.join('-')}`} className="font-mono text-[11px] text-white">
                {cardLabel(example.cards[0])}
                {cardLabel(example.cards[1])} → {handCategoryName(example.handRank)}
              </div>
            ))
          ) : (
            <div className="text-[11px] text-zinc-500">none</div>
          )}
        </div>
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-wider text-amber-300">
            Ties ({sample.counts.tie})
          </div>
          {sample.tie.length > 0 ? (
            sample.tie.map(example => (
              <div key={`tie-${example.cards.join('-')}`} className="font-mono text-[11px] text-white">
                {cardLabel(example.cards[0])}
                {cardLabel(example.cards[1])} → {handCategoryName(example.handRank)}
              </div>
            ))
          ) : (
            <div className="text-[11px] text-zinc-500">none</div>
          )}
        </div>
        <div className="space-y-0.5">
          <div className="text-[10px] uppercase tracking-wider text-red-300">
            Beat you ({sample.counts.beatYou})
          </div>
          {sample.beatYou.length > 0 ? (
            sample.beatYou.map(example => (
              <div key={`lose-${example.cards.join('-')}`} className="font-mono text-[11px] text-white">
                {cardLabel(example.cards[0])}
                {cardLabel(example.cards[1])} → {handCategoryName(example.handRank)}
              </div>
            ))
          ) : (
            <div className="text-[11px] text-zinc-500">none</div>
          )}
        </div>
      </div>
      <div className="text-[11px] leading-relaxed text-zinc-500">
        {showStreetCounts && (
          <>Runouts by street: preflop C(50,5) = 2,118,760 · flop C(47,2) = 1,081 · turn 46 · river 1. </>
        )}
        This is one of the {runoutCount.toLocaleString()} {runoutPlural}, not the average; {averageNote}. Boards
        vary a lot — on some you make a flush or straight and beat almost every hand, on others you miss. These are
        exact opponent hole cards from this {runoutName}; the counts are the full 990-hand tally. Up to four
        illustrative hands are shown per bucket.
      </div>
    </div>
  );
}

export function HandLesson({
  guide,
  result,
  numOpponents,
  playerCards,
  communityCards,
  opponentHands,
}: HandLessonProps) {
  const playerKey = playerCards.join(',');
  const communityKey = communityCards.join(',');
  const knownOpponentHands = opponentHands
    .map(hand => hand.filter((card): card is Card => card !== null))
    .filter(hand => hand.length > 0);
  const hasPartialOpponent = knownOpponentHands.some(hand => hand.length === 1);
  const fullOpponentHands = knownOpponentHands.filter(hand => hand.length === 2);
  const fullOpponentKey = fullOpponentHands.map(hand => hand.join(',')).join('|');
  const outKey = [...new Set(guide.draws.flatMap(draw => draw.cards))].join(',');
  const unsupported = getExactSupport(
    communityCards.length,
    numOpponents,
    fullOpponentHands.length,
    hasPartialOpponent,
  );
  const exactKey = `${playerKey}|${communityKey}|${fullOpponentKey}|${numOpponents}|${outKey}`;
  const allOpponentsUnknown = fullOpponentHands.length === 0 && !hasPartialOpponent;
  const canEstimate = unsupported === 'multiway'
    && allOpponentsUnknown
    && communityCards.length >= 3
    && communityCards.length <= 5
    && numOpponents >= 2;
  const estimateKey = `estimate|${playerKey}|${communityKey}|${numOpponents}`;
  const estimateRunoutLabel = guide.cardsToCome === 2
    ? 'turn+river combination'
    : guide.cardsToCome === 1
      ? 'river card'
      : 'final board';

  const [exactState, setExactState] = useState<{ key: string; value: ExactEquityResult } | null>(null);
  const [progressState, setProgressState] = useState<{ key: string; value: ExactProgress } | null>(null);
  const exact = exactState?.key === exactKey ? exactState.value : null;
  const exactProgress = progressState?.key === exactKey ? progressState.value : null;

  useEffect(() => {
    if (unsupported) return;

    const player = playerKey ? playerKey.split(',') as Card[] : [];
    const community = communityKey ? communityKey.split(',') as Card[] : [];
    const known = fullOpponentKey
      ? fullOpponentKey.split('|').map(hand => hand.split(',') as Card[])
      : [];
    const outs = outKey ? outKey.split(',') as Card[] : [];

    let cancelled = false;
    const cancel = solveExactAsync(
      {
        playerCards: player,
        communityCards: community,
        knownOpponentHands: known,
        numOpponents,
        outCards: outs,
      },
      progress => {
        if (!cancelled) setProgressState({ key: exactKey, value: progress });
      },
      solved => {
        if (!cancelled) {
          setExactState({ key: exactKey, value: solved });
          setProgressState(null);
        }
      },
    );
    return () => {
      cancelled = true;
      cancel();
    };
  }, [playerKey, communityKey, fullOpponentKey, numOpponents, outKey, exactKey, unsupported]);

  const [estimateState, setEstimateState] = useState<{ key: string; value: IndependenceEstimateResult } | null>(null);
  const [estimateProgressState, setEstimateProgressState] = useState<{ key: string; value: ExactProgress } | null>(null);
  const estimate = estimateState?.key === estimateKey ? estimateState.value : null;
  const estimateProgress = estimateProgressState?.key === estimateKey ? estimateProgressState.value : null;

  useEffect(() => {
    if (!canEstimate) return;

    const player = playerKey ? playerKey.split(',') as Card[] : [];
    const community = communityKey ? communityKey.split(',') as Card[] : [];
    let cancelled = false;
    const cancel = solveIndependenceEstimateAsync(
      { playerCards: player, communityCards: community, numOpponents },
      progress => {
        if (!cancelled) setEstimateProgressState({ key: estimateKey, value: progress });
      },
      solved => {
        if (!cancelled) {
          setEstimateState({ key: estimateKey, value: solved });
          setEstimateProgressState(null);
        }
      },
    );
    return () => {
      cancelled = true;
      cancel();
    };
  }, [canEstimate, estimateKey, playerKey, communityKey, numOpponents]);

  const canPreflopEstimate = communityCards.length === 0
    && playerCards.length === 2
    && numOpponents >= 1
    && fullOpponentHands.length === 0
    && !hasPartialOpponent;
  const preflopEstimateKey = `preflop-estimate|${playerKey}|${numOpponents}`;
  const [preflopState, setPreflopState] = useState<{ key: string; value: PreflopEstimateResult } | null>(null);
  const [preflopProgressState, setPreflopProgressState] = useState<{ key: string; value: ExactProgress } | null>(null);
  const preflopEstimate = preflopState?.key === preflopEstimateKey ? preflopState.value : null;
  const preflopProgress = preflopProgressState?.key === preflopEstimateKey
    ? preflopProgressState.value
    : null;

  useEffect(() => {
    if (!canPreflopEstimate) return;

    const player = playerKey ? playerKey.split(',') as Card[] : [];
    let cancelled = false;
    const cancel = solvePreflopEstimateAsync(
      { playerCards: player, numOpponents, boardSamples: 10_000 },
      progress => {
        if (!cancelled) setPreflopProgressState({ key: preflopEstimateKey, value: progress });
      },
      solved => {
        if (!cancelled) {
          setPreflopState({ key: preflopEstimateKey, value: solved });
          setPreflopProgressState(null);
        }
      },
    );
    return () => {
      cancelled = true;
      cancel();
    };
  }, [canPreflopEstimate, preflopEstimateKey, playerKey, numOpponents]);

  const isExact = exact !== null;
  const stats = exact ?? result;
  const equity = readEquity(stats, numOpponents);
  const digits = isExact ? 2 : 1;
  const opponentLabel = `${numOpponents} opponent${numOpponents === 1 ? '' : 's'}`;
  const edge = (equity.splitEquity - equity.baseline) * 100;
  const level = Math.abs(edge) < 0.5;
  const edgeWord = level ? 'level with' : edge > 0 ? 'above' : 'below';
  const oddsAgainstText = formatOddsAgainst(equity.oddsAgainst);
  const totalDealCount = exact ? exact.totalDeals : result.totalSimulations;
  const winDeals = exact ? exact.winCount : Math.round(equity.win * totalDealCount);
  const lossDeals = exact ? exact.loseCount : Math.round(equity.lose * totalDealCount);
  const preflopDealCount = unsupported === 'preflop'
    ? exactDealCount(guide.unseenCards, 0, numOpponents)
    : null;
  const multiwayInfo = unsupported === 'multiway'
    ? (() => {
      const deals = approximateDealCount(guide.unseenCards, communityCards.length, numOpponents);
      const factors = [`C(${guide.unseenCards},${guide.cardsToCome})`];
      let remaining = guide.unseenCards - guide.cardsToCome;
      for (let opponent = 0; opponent < numOpponents; opponent++) {
        factors.push(`C(${remaining},2)`);
        remaining -= 2;
      }
      return {
        deals,
        factors: factors.join(' × '),
        boardOnly: nCk(guide.unseenCards - 2 * numOpponents, guide.cardsToCome),
      };
    })()
    : null;
  const outsFormula = exact
    ? guide.cardsToCome === 2
      ? `1 − C(${guide.unseenCards - exact.outCount},2) ÷ C(${guide.unseenCards},2)`
      : `${exact.outCount} ÷ ${guide.unseenCards}`
    : '';
  const dirtyCards = guide.dirtyOuts.map(card => {
    const { rank, suit } = parseCard(card);
    return `${RANK_DISPLAY[rank]}${SUIT_SYMBOLS[suit]}`;
  });
  const rawOutsSum = guide.draws.reduce((total, draw) => total + draw.outs, 0);
  const estimateWinGap = estimate ? (estimate.estimate.win - result.win) * 100 : 0;
  const estimateTieGap = estimate ? (estimate.estimate.tie - result.tie) * 100 : 0;
  const estimateLoseGap = estimate ? (estimate.estimate.lose - result.lose) * 100 : 0;
  const preflopWinGap = preflopEstimate ? (preflopEstimate.estimate.win - result.win) * 100 : 0;
  const preflopTieGap = preflopEstimate ? (preflopEstimate.estimate.tie - result.tie) * 100 : 0;
  const preflopLoseGap = preflopEstimate ? (preflopEstimate.estimate.lose - result.lose) * 100 : 0;
  const hitShare = exact?.hit ? exact.hit.total / exact.totalDeals : 0;
  const missShare = exact?.miss ? exact.miss.total / exact.totalDeals : 0;
  const hitWinShare = exact?.hit ? exact.hit.win / exact.hit.total : 0;
  const hitTieShare = exact?.hit ? exact.hit.tie / exact.hit.total : 0;
  const hitLoseShare = exact?.hit ? exact.hit.lose / exact.hit.total : 0;
  const missWinShare = exact?.miss ? exact.miss.win / exact.miss.total : 0;
  const missTieShare = exact?.miss ? exact.miss.tie / exact.miss.total : 0;
  const missLoseShare = exact?.miss ? exact.miss.lose / exact.miss.total : 0;

  return (
    <div className="space-y-3 rounded-lg border border-sky-900/70 bg-sky-950/20 p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="text-sm font-semibold text-sky-300">Learn From This Hand</h3>
        <p className="text-[11px] text-zinc-500">
          {guide.street}
          {' · '}
          {guide.unseenCards} cards not seen
          {' · '}
          {opponentLabel}
          {guide.madeHandName ? ` · you play ${guide.madeHandName}` : ''}
        </p>
      </div>

      <p className="text-xs leading-relaxed text-zinc-300">
        {exact ? (
          <>
            Counting every deal: you win outright{' '}
            <span className="font-semibold text-emerald-300">{percent(equity.win, digits)}</span>, split{' '}
            <span className="font-semibold text-amber-300">{percent(equity.tie, digits)}</span>, and lose{' '}
            <span className="font-semibold text-red-300">{percent(equity.lose, digits)}</span>. Counting a split as
            half a win, your share of the pot is{' '}
            <span className="font-semibold text-white">{percent(equity.splitEquity, digits)}</span>.
          </>
        ) : (
          <>
            The simulation estimates you win outright{' '}
            <span className="font-semibold text-emerald-300">{percent(equity.win, digits)}</span>, split{' '}
            <span className="font-semibold text-amber-300">{percent(equity.tie, digits)}</span>, and lose{' '}
            <span className="font-semibold text-red-300">{percent(equity.lose, digits)}</span>. Counting a split as
            half a win, your share of the pot is{' '}
            <span className="font-semibold text-white">{percent(equity.splitEquity, digits)}</span>.
          </>
        )}{' '}
        {level ? (
          <>That is essentially the {percent(equity.baseline)} random-hand average for {opponentLabel}.</>
        ) : (
          <>
            That is{' '}
            <span className="font-semibold text-sky-300">
              {Math.abs(edge).toFixed(1)} points {edgeWord}
            </span>{' '}
            the {percent(equity.baseline)} random-hand average for {opponentLabel}.
          </>
        )}
      </p>

      <Panel title={exact ? 'Exact win / tie / lose' : 'Win / tie / lose percentages'}>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">
            {exact ? 'Every deal counted' : 'Simulation estimate'}
          </span>
          <span className="text-[10px] text-zinc-500">
            {exact
              ? `${exact.street} · ${exact.totalDeals.toLocaleString()} deals`
              : `${result.totalSimulations.toLocaleString()} simulated deals`}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Win outright" value={percent(equity.win, digits)} sub="you win the pot" />
          <Stat label="Tie / draw" value={percent(equity.tie, digits)} sub="the pot is split" />
          <Stat label="Lose" value={percent(equity.lose, digits)} sub="an opponent wins" />
          <Stat label="Pot share" value={percent(equity.splitEquity, digits)} sub="win + ½ × tie" />
        </div>

        {exact ? (
          <div className="space-y-1 rounded-md border border-zinc-800/70 bg-zinc-950/50 p-2.5">
            <MathLine>
              <span>deals =</span>
              <span>
                C({guide.unseenCards},{guide.cardsToCome}) = {exact.boardCombos.toLocaleString()}{' '}
                {exact.boardCombos === 1 ? 'board' : 'boards'}
              </span>
              {exact.opponentHandsKnown ? (
                <>
                  <span>· all opponent hands fixed</span>
                  <span>=</span>
                  <Highlight>{exact.totalDeals.toLocaleString()}</Highlight>
                </>
              ) : (
                <>
                  <span>×</span>
                  <span>
                    C({guide.unseenCards - guide.cardsToCome},2) ={' '}
                    {exact.opponentCombos.toLocaleString()} opponent hands
                  </span>
                  <span>=</span>
                  <Highlight>{exact.totalDeals.toLocaleString()}</Highlight>
                </>
              )}
            </MathLine>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Each deal compares your best five-card hand with{' '}
              {numOpponents === 1 ? "the opponent's" : "all opponents'"} best five-card hand
              {numOpponents === 1 ? '' : 's'}; equal ranks count as a tie.
            </p>
            <MathLine>
              <span>win = {exact.winCount.toLocaleString()} ÷ {exact.totalDeals.toLocaleString()} =</span>
              <Highlight>{percent(exact.win, 2)}</Highlight>
            </MathLine>
            <MathLine>
              <span>tie = {exact.tieCount.toLocaleString()} ÷ {exact.totalDeals.toLocaleString()} =</span>
              <Highlight>{percent(exact.tie, 2)}</Highlight>
            </MathLine>
            <MathLine>
              <span>lose = {exact.loseCount.toLocaleString()} ÷ {exact.totalDeals.toLocaleString()} =</span>
              <Highlight>{percent(exact.lose, 2)}</Highlight>
            </MathLine>
            <MathLine>
              <span>
                check: {exact.winCount.toLocaleString()} + {exact.tieCount.toLocaleString()} +{' '}
                {exact.loseCount.toLocaleString()} =
              </span>
              <Highlight>{exact.totalDeals.toLocaleString()}</Highlight>
              <span>deals</span>
            </MathLine>
          </div>
        ) : (
          <div className="space-y-1 rounded-md border border-zinc-800/70 bg-zinc-950/50 p-2.5">
            <MathLine>
              <span>win % = {winDeals.toLocaleString()} ÷ {totalDealCount.toLocaleString()} =</span>
              <Highlight>{percent(equity.win, digits)}</Highlight>
              <span>· lose % = {lossDeals.toLocaleString()} ÷ {totalDealCount.toLocaleString()} =</span>
              <Highlight>{percent(equity.lose, digits)}</Highlight>
            </MathLine>
            {!unsupported && !exactProgress && (
              <MathLine>
                <span>solving every deal…</span>
              </MathLine>
            )}
            {exactProgress && exactProgress.total > 0 && (
              <>
                <MathLine>
                  <span>solving every deal…</span>
                  <Highlight>
                    {Math.round((exactProgress.completed / exactProgress.total) * 100)}%
                  </Highlight>
                  <span>
                    ({exactProgress.completed.toLocaleString()} / {exactProgress.total.toLocaleString()})
                  </span>
                </MathLine>
                <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-sky-500 transition-all"
                    style={{
                      width: `${Math.min(100, (exactProgress.completed / exactProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {exact && !exact.hit && (
          <p className="text-[11px] leading-relaxed text-zinc-500">
            {guide.cardsToCome === 0
              ? 'No cards left to come — the exact counts above are made-hand vs made-hand.'
              : guide.street === 'Preflop'
                ? 'Preflop has no board outs; the starting-hand maths below covers the draws you can flop.'
                : 'No flush or straight draw outs were found, so the exact counts above are made-hand vs made-hand.'}
          </p>
        )}

        <div className="space-y-1 rounded-md border border-zinc-800/70 bg-zinc-950/50 p-2.5">
          <MathLine>
            <span>pot share =</span>
            <span>{percent(equity.win, digits)}</span>
            <span>+ ½ ×</span>
            <span>{percent(equity.tie, digits)}</span>
            <span>=</span>
            <Highlight>{percent(equity.splitEquity, digits)}</Highlight>
          </MathLine>
          <MathLine>
            <span>odds against winning = lose ÷ win =</span>
            <span>{percent(equity.lose, 2)}</span>
            <span>÷</span>
            <span>{percent(equity.win, 2)}</span>
            <span>=</span>
            <Highlight>{oddsAgainstText}</Highlight>
          </MathLine>
          <MathLine>
            <span>random-hand average with {opponentLabel} = 1 ÷ ({numOpponents} + 1) =</span>
            <Highlight>{percent(equity.baseline, 1)}</Highlight>
          </MathLine>
        </div>

        {exact?.hit && exact.miss && (
          <div className="space-y-1.5 rounded-md border border-sky-900/60 bg-sky-950/20 p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300/80">
              Outs → exact outcomes
            </div>
            <MathLine>
              <span>{exact.outCount} raw outs · boards with at least one out:</span>
              <span>
                {exact.boardHits.toLocaleString()} ÷ {exact.boardCombos.toLocaleString()} =
              </span>
              <Highlight>{percent(exact.boardHits / exact.boardCombos, 1)}</Highlight>
            </MathLine>
            <MathLine>
              <span>outs formula:</span>
              <span>{outsFormula}</span>
              <span>=</span>
              <Highlight>
                {percent(chanceToHit(exact.outCount, guide.unseenCards, guide.cardsToCome), 1)}
              </Highlight>
            </MathLine>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-md border border-emerald-900/60 bg-emerald-950/20 p-2">
                <div className="text-[10px] uppercase tracking-wider text-emerald-300/80">
                  Hit at least one out
                </div>
                <div className="text-xs font-semibold text-white">
                  {exact.hit.total.toLocaleString()} deals (
                  {percent(exact.hit.total / exact.totalDeals, 1)})
                </div>
                <div className="font-mono text-[11px] text-zinc-400">
                  win {percent(exact.hit.win / exact.hit.total, 1)} · tie{' '}
                  {percent(exact.hit.tie / exact.hit.total, 1)} · lose{' '}
                  {percent(exact.hit.lose / exact.hit.total, 1)}
                </div>
              </div>
              <div className="rounded-md border border-zinc-800/70 bg-zinc-950/40 p-2">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Missed every out</div>
                <div className="text-xs font-semibold text-white">
                  {exact.miss.total.toLocaleString()} deals (
                  {percent(exact.miss.total / exact.totalDeals, 1)})
                </div>
                <div className="font-mono text-[11px] text-zinc-400">
                  win {percent(exact.miss.win / exact.miss.total, 1)} · tie{' '}
                  {percent(exact.miss.tie / exact.miss.total, 1)} · lose{' '}
                  {percent(exact.miss.lose / exact.miss.total, 1)}
                </div>
              </div>
            </div>
            <div className="space-y-1 rounded-md border border-zinc-800/70 bg-zinc-950/40 p-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Recombine the two buckets
              </div>
              <MathLine>
                <span>win ≈ {percent(hitShare, 1)} × {percent(hitWinShare, 1)} + {percent(missShare, 1)} ×{' '}
                  {percent(missWinShare, 1)} =</span>
                <Highlight>{percent(equity.win, 2)}</Highlight>
              </MathLine>
              <MathLine>
                <span>tie ≈ {percent(hitShare, 1)} × {percent(hitTieShare, 1)} + {percent(missShare, 1)} ×{' '}
                  {percent(missTieShare, 1)} =</span>
                <Highlight>{percent(equity.tie, 2)}</Highlight>
              </MathLine>
              <MathLine>
                <span>lose ≈ {percent(hitShare, 1)} × {percent(hitLoseShare, 1)} + {percent(missShare, 1)} ×{' '}
                  {percent(missLoseShare, 1)} =</span>
                <Highlight>{percent(equity.lose, 2)}</Highlight>
              </MathLine>
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-500">
              This uses raw outs; the draws section below discounts dirty outs. Hitting an out is not the same as
              winning: in the &quot;hit&quot; bucket the opponent can still redraw, and in the &quot;miss&quot;
              bucket you can still win with your made hand. The two buckets add up to every deal.
            </p>
          </div>
        )}

        {exact && (
          <MathLine>
            <span className="text-zinc-600">
              simulation check ({result.totalSimulations.toLocaleString()} deals):
            </span>
            <span>
              {percent(result.win, 1)} win · {percent(result.tie, 1)} tie · {percent(result.lose, 1)} lose
            </span>
          </MathLine>
        )}

        {unsupported && (
          <div className="space-y-1.5 rounded-md border border-amber-900/60 bg-amber-950/20 p-2.5 text-[11px] leading-relaxed text-white">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-white">
              Exact solver not run — simulation used
            </div>
            {unsupported === 'preflop' && (
              <p>
                The exact solver checks every possible deal. Preflop it would need{' '}
                <span className="font-mono">
                  C({guide.unseenCards},5) × C({guide.unseenCards - 5},2) ={' '}
                  {preflopDealCount !== null ? preflopDealCount.toLocaleString() : ''} deals
                </span>{' '}
                ({preflopDealCount !== null ? formatDealCount(preflopDealCount) : ''}), about{' '}
                <span className="font-semibold text-sky-300">
                  {preflopDealCount !== null ? formatBigYears(preflopDealCount) : ''}
                </span>{' '}
                at 10 million deals/second. It therefore falls back to the{' '}
                {result.totalSimulations.toLocaleString()}-deal simulation above. Sampling a few thousand deals is
                the efficient option here. Enter both opponent hole cards to enumerate the five-card board exactly.
              </p>
            )}
            {unsupported === 'multiway' && multiwayInfo && (
              <div className="space-y-1.5">
                <p>
                  The exact solver checks every possible deal, and each unknown opponent multiplies the count.
                  With {numOpponents} unknown opponents it would need:
                </p>
                <div className="font-mono text-[11px] leading-relaxed text-white">
                  {multiwayInfo.factors} ≈{' '}
                  <span className="font-semibold text-sky-300">{formatBigDeals(multiwayInfo.deals)}</span> deals
                </div>
                <p>
                  At 10 million deals per second that is about{' '}
                  <span className="font-semibold text-sky-300">{formatBigYears(multiwayInfo.deals)}</span>, so it
                  stops and falls back to the {result.totalSimulations.toLocaleString()}-deal simulation above.
                  Sampling a few thousand deals is the efficient option here. Enter all opponent hole cards and only
                  the board is enumerated ({multiwayInfo.boardOnly.toLocaleString()} deals here).
                </p>

                {canEstimate && (
                  estimate ? (
                    <div className="space-y-2 rounded-md border border-sky-800/70 bg-sky-950/30 p-2.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                        Fast independence estimate (approximate)
                      </div>
                      <p className="text-[11px] leading-relaxed text-white">
                        This is not a precomputed lookup table. It is calculated live from your two cards and the
                        board; the only precomputed part is the fast 7-card hand evaluator. L<sub>b</sub> and T
                        <sub>b</sub> change on every board, so there is no small table to memorize — the method is
                        the reusable part.
                      </p>
                      <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-white">
                        <li>
                          There {estimate.boardCombos === 1 ? 'is' : 'are'}{' '}
                          {estimate.boardCombos.toLocaleString()} possible {estimateRunoutLabel}
                          {estimate.boardCombos === 1 ? '' : 's'}. Take one at a time.
                        </li>
                        <li>
                          After the runout is fixed, 52 − 2 − 5 = 45 cards remain unseen, so there are C(45,2) =
                          990 possible opponent hands. For each one, add the 5 board cards, rank the best 5 of 7,
                          and compare with your best 5 of 7.
                          Count how many you beat (L<sub>b</sub>), how many tie (T<sub>b</sub>), and how many
                          beat you (W<sub>b</sub>).
                        </li>
                        <li>
                          If {estimate.opponents} opponents were independent, the chance all of them lose is
                          (L<sub>b</sub>/990)<sup>{estimate.opponents}</sup>. The chance none of them beats you is
                          ((L<sub>b</sub>+T<sub>b</sub>)/990)<sup>{estimate.opponents}</sup>.
                        </li>
                        <li>
                          Average those probabilities over all {estimate.boardCombos.toLocaleString()} runouts. The
                          difference between &quot;none beat you&quot; and &quot;all lose&quot; is the tie chance.
                        </li>
                      </ol>
                      <p className="text-[11px] leading-relaxed text-zinc-300">
                        This is not just (overall one-opponent win rate)<sup>{estimate.opponents}</sup>: every board
                        has its own L<sub>b</sub>, so the powers are computed per board and then averaged.
                      </p>
                      <div className="space-y-0.5 rounded-md bg-zinc-950/50 p-2 font-mono text-[11px] leading-relaxed text-white">
                        <div>
                          win ≈ avg[(L<sub>b</sub>/990)<sup>{estimate.opponents}</sup>] ={' '}
                          <span className="font-semibold text-sky-300">{percent(estimate.estimate.win, 2)}</span>
                        </div>
                        <div>
                          tie ≈ avg[((L<sub>b</sub>+T<sub>b</sub>)/990)<sup>{estimate.opponents}</sup>] − win ={' '}
                          <span className="font-semibold text-sky-300">{percent(estimate.estimate.tie, 2)}</span>
                        </div>
                        <div>
                          lose ≈ 1 − avg[((L<sub>b</sub>+T<sub>b</sub>)/990)<sup>{estimate.opponents}</sup>] ={' '}
                          <span className="font-semibold text-sky-300">{percent(estimate.estimate.lose, 2)}</span>
                        </div>
                      </div>
                      <div className="font-mono text-[11px] text-white">
                        average per runout: L<sub>b</sub> ≈{' '}
                        {(estimate.oneOpponent.win * 990).toFixed(1)} · T<sub>b</sub> ≈{' '}
                        {(estimate.oneOpponent.tie * 990).toFixed(1)} · beat you ≈{' '}
                        {(estimate.oneOpponent.lose * 990).toFixed(1)} (out of 990)
                      </div>
                      <div className="font-mono text-[11px] text-zinc-300">
                        one random opponent (exact): win {percent(estimate.oneOpponent.win, 1)} · tie{' '}
                        {percent(estimate.oneOpponent.tie, 1)} · lose {percent(estimate.oneOpponent.lose, 1)} — these
                        are just L<sub>b</sub>/990, T<sub>b</sub>/990 and W<sub>b</sub>/990.
                      </div>
                      <WorkedExample
                        sample={estimate.sample}
                        playerCards={playerCards}
                        runoutCount={estimate.boardCombos}
                        runoutName="runout"
                        runoutPlural="runouts"
                        averageNote="the averages above are across all of them"
                        showStreetCounts
                      />

                      <div className="font-mono text-[11px] text-zinc-300">
                        Monte Carlo ({result.totalSimulations.toLocaleString()} deals): win{' '}
                        {percent(result.win, 1)} · tie {percent(result.tie, 1)} · lose {percent(result.lose, 1)}
                      </div>
                      <div className="text-[11px] leading-relaxed text-zinc-300">
                        Cost: {estimate.oneOpponent.total.toLocaleString()} head-to-head comparisons, typically
                        under a second. Gap: win {signedPoints(estimateWinGap)} pts · tie{' '}
                        {signedPoints(estimateTieGap)} · lose {signedPoints(estimateLoseGap)}. The estimate is close,
                        not exact, because the opponents share one deck: if one opponent holds a card, the next
                        opponent cannot. The independence formula lets every opponent draw from a fresh 990-hand
                        deck. The gap also includes Monte Carlo noise.
                      </div>
                    </div>
                  ) : (
                    <div className="text-[11px] text-white">
                      Fast independence estimate:{' '}
                      {estimateProgress && estimateProgress.total > 0
                        ? `${Math.round((estimateProgress.completed / estimateProgress.total) * 100)}%`
                        : 'comparing your hand with one opponent on every board…'}
                    </div>
                  )
                )}
              </div>
            )}
            {unsupported === 'partial-opponent' && (
              <p>Enter both hole cards (or neither) for the opponent to run the exact solver.</p>
            )}
            {unsupported === 'partial-board' && (
              <p>Select a full flop (3 cards), turn (4), or river (5) to run the exact solver.</p>
            )}

            {canPreflopEstimate && (
              preflopEstimate ? (
                <div className="space-y-2 rounded-md border border-sky-800/70 bg-sky-950/30 p-2.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                    Preflop fast estimate (approximate)
                  </div>
                  <p className="text-[11px] leading-relaxed text-white">
                    Samples {preflopEstimate.sampledBoards.toLocaleString()} of{' '}
                    {preflopEstimate.totalBoards.toLocaleString()} possible preflop boards; each sampled board
                    checks all 990 opponent hands.
                  </p>
                  <div className="font-mono text-[11px] text-white">
                    one random opponent (sampled): win {percent(preflopEstimate.oneOpponent.win, 1)} · tie{' '}
                    {percent(preflopEstimate.oneOpponent.tie, 1)} · lose{' '}
                    {percent(preflopEstimate.oneOpponent.lose, 1)}
                  </div>
                  <div className="font-mono text-[11px] text-white">
                    {preflopEstimate.opponents}-opponent estimate: win{' '}
                    <span className="font-semibold text-sky-300">
                      {percent(preflopEstimate.estimate.win, 2)}
                    </span>{' '}
                    · tie {percent(preflopEstimate.estimate.tie, 2)} · lose{' '}
                    {percent(preflopEstimate.estimate.lose, 2)}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-300">
                    Monte Carlo ({result.totalSimulations.toLocaleString()} deals): win{' '}
                    {percent(result.win, 1)} · tie {percent(result.tie, 1)} · lose {percent(result.lose, 1)}
                  </div>
                  <div className="text-[11px] leading-relaxed text-zinc-300">
                    Gap: win {signedPoints(preflopWinGap)} pts · tie {signedPoints(preflopTieGap)} · lose{' '}
                    {signedPoints(preflopLoseGap)}. This samples{' '}
                    {preflopEstimate.sampledBoards.toLocaleString()} boards, not all{' '}
                    {preflopEstimate.totalBoards.toLocaleString()}, so it has board-sampling noise on top of the
                    independence error. The full exact preflop estimate would average every board.
                  </div>
                  <WorkedExample
                    sample={preflopEstimate.sample}
                    playerCards={playerCards}
                    runoutCount={preflopEstimate.totalBoards}
                    runoutName="sample board"
                    runoutPlural="possible preflop boards"
                    averageNote={`the estimate above averages ${preflopEstimate.sampledBoards.toLocaleString()} sampled boards`}
                  />
                </div>
              ) : (
                <div className="text-[11px] text-white">
                  Preflop fast estimate:{' '}
                  {preflopProgress && preflopProgress.total > 0
                    ? `${Math.round((preflopProgress.completed / preflopProgress.total) * 100)}% — ${preflopProgress.completed.toLocaleString()} / ${preflopProgress.total.toLocaleString()} sampled boards`
                    : 'sampling boards and checking 990 opponent hands each…'}
                </div>
              )
            )}
          </div>
        )}

        <p className="text-[11px] leading-relaxed text-zinc-500">
          Win and lose are exclusive: a split is counted as a tie, so win + tie + lose = 100%. Pot share is the
          number to compare with pot odds because a split pays half the pot. With multiple opponents a three-way
          split pays a third, so pot share is a slight upper bound.
          {exact
            ? exact.opponentHandsKnown
              ? ' All opponent hands are fixed, so only the board was enumerated.'
              : ' The unknown opponent was enumerated over every possible two-card hand.'
            : ''}
        </p>
      </Panel>

      {guide.cardsToCome > 0 && guide.draws.length > 0 && (
        <Panel title="Your draws: outs → percentages">
          <div className="space-y-2">
            {guide.draws.map(draw => {
              const nextCard = chanceToHit(draw.outs, guide.unseenCards, 1);
              const byRiver = chanceToHit(draw.outs, guide.unseenCards, 2);
              const rule = draw.outs * (guide.cardsToCome === 1 ? 2 : 4);
              const exactChance = guide.cardsToCome === 1 ? nextCard : byRiver;
              const ruleGap = rule - exactChance * 100;
              return (
                <div key={draw.kind} className="space-y-1 rounded-md border border-zinc-800/70 bg-zinc-950/40 p-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                    <span className="text-xs font-semibold text-white">{draw.label}</span>
                    <span className="text-xs font-bold text-sky-300">{draw.outs} outs</span>
                  </div>
                  <p className="text-[11px] text-zinc-400">{draw.detail}</p>
                  <MathLine>
                    <span>next card:</span>
                    <span>{draw.outs} ÷ {guide.unseenCards}</span>
                    <span>=</span>
                    <Highlight>{percent(nextCard)}</Highlight>
                  </MathLine>
                  {guide.cardsToCome === 2 && (
                    <MathLine>
                      <span>by the river: {twoCardFormula(draw.outs, guide.unseenCards)} =</span>
                      <Highlight>{percent(byRiver)}</Highlight>
                    </MathLine>
                  )}
                  <MathLine>
                    <span>rule of {guide.cardsToCome === 1 ? '2' : '4'}:</span>
                    <span>{draw.outs} × {guide.cardsToCome === 1 ? 2 : 4} = {rule}%</span>
                    <span className="text-zinc-600">
                      (exact {percent(exactChance)}; shortcut {ruleGap >= 0 ? '+' : '−'}
                      {Math.abs(ruleGap).toFixed(1)} pts)
                    </span>
                  </MathLine>
                </div>
              );
            })}
          </div>

          <div className="space-y-1 rounded-md border border-zinc-800/70 bg-zinc-950/50 p-2.5">
            <MathLine>
              <span>combined outs:</span>
              {guide.draws.length > 1 ? (
                <>
                  <span>{guide.draws.map(draw => draw.outs).join(' + ')}</span>
                  {guide.overlapOuts > 0 && <span>− {guide.overlapOuts} shared</span>}
                  <span>= {guide.combinedOuts}</span>
                </>
              ) : (
                <span>{guide.combinedOuts}</span>
              )}
              <span>→</span>
              <Highlight>{percent(chanceToHit(guide.combinedOuts, guide.unseenCards, 1))}</Highlight>
              <span>next card</span>
              {guide.cardsToCome === 2 && (
                <>
                  <span>·</span>
                  <Highlight>{percent(chanceToHit(guide.combinedOuts, guide.unseenCards, 2))}</Highlight>
                  <span>by the river</span>
                </>
              )}
            </MathLine>
            {guide.overlapOuts > 0 && (
              <p className="text-[11px] leading-relaxed text-zinc-500">
                The {guide.overlapOuts} shared card{guide.overlapOuts === 1 ? '' : 's'} complete
                {guide.overlapOuts === 1 ? 's' : ''} both draws. Adding {guide.draws[0].outs} +{' '}
                {guide.draws[1].outs} = {rawOutsSum} would count {guide.overlapOuts === 1 ? 'it' : 'them'} twice
                and overstate your chances.
              </p>
            )}
            {dirtyCards.length > 0 && (
              <>
                <MathLine>
                  <span>dirty outs: {dirtyCards.join(', ')} →</span>
                  <span>{guide.combinedOuts} − {guide.dirtyOuts.length} =</span>
                  <Highlight>{guide.cleanOuts} clean</Highlight>
                  <span>→</span>
                  <Highlight>{percent(chanceToHit(guide.cleanOuts, guide.unseenCards, 1))}</Highlight>
                  <span>next card</span>
                </MathLine>
                <p className="text-[11px] leading-relaxed text-amber-300/90">
                  The board already has three cards of that suit. Those outs complete your straight, but they can
                  also make a flush for an opponent holding that suit, so they are only partly yours. Good players
                  discount dirty outs instead of counting every out fully.
                </p>
              </>
            )}
            {guide.boardPaired && (
              <p className="text-[11px] leading-relaxed text-amber-300/90">
                The board is paired. A straight or flush can still lose to a full house, so these draw percentages
                are a ceiling, not a guarantee.
              </p>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            An out is a card that improves your hand, not a card that wins the pot. Opponents can redraw to a
            bigger hand, so treat these percentages as the ceiling on your draw.
          </p>
        </Panel>
      )}

      {guide.startingHand && (
        <Panel title="Preflop starting-hand maths">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-xs font-semibold text-white">{guide.startingHand.label}</span>
            <span className="text-xs font-bold text-sky-300">{guide.startingHand.flopOuts} improvement outs</span>
          </div>
          <MathLine>
            <span>{guide.startingHand.improvementLabel}:</span>
            <span>
              1 − ({guide.unseenCards - guide.startingHand.flopOuts}/{guide.unseenCards} ×{' '}
              {guide.unseenCards - guide.startingHand.flopOuts - 1}/{guide.unseenCards - 1} ×{' '}
              {guide.unseenCards - guide.startingHand.flopOuts - 2}/{guide.unseenCards - 2})
            </span>
            <span>=</span>
            <Highlight>{percent(guide.startingHand.flopChance)}</Highlight>
          </MathLine>
          <MathLine>
            <span>by the river (5 board cards):</span>
            <Highlight>{percent(guide.startingHand.riverChance)}</Highlight>
            <span className="text-zinc-600">— improving is not the same as winning</span>
          </MathLine>
          {guide.startingHand.flushDrawChance !== null && (
            <MathLine>
              <span>flop a flush draw or flush (suited):</span>
              <Highlight>{percent(guide.startingHand.flushDrawChance)}</Highlight>
              <span className="text-zinc-600">; a flopped flush draw completes about 35% of the time by the river</span>
            </MathLine>
          )}
          {guide.startingHand.isPair && (
            <p className="text-[11px] leading-relaxed text-zinc-500">
              Set-mining rule: you flop a set about once in 8.5 tries. To call purely for the set you want implied
              odds of roughly 10 : 1, because you will not get paid every time you hit.
            </p>
          )}
          <p className="text-[11px] leading-relaxed text-zinc-500">
            Preflop there is no board, so there are no draw outs yet. These are the chances of making a hand, not
            the chance of winning; position and the number of opponents decide how far that hand goes.
          </p>
        </Panel>
      )}

      <Panel title="Rules of thumb to carry forward">
        <ul className="list-disc space-y-1.5 pl-4 text-[11px] leading-relaxed text-zinc-400">
          <li>
            <span className="text-zinc-200">Rule of 2 and 4:</span> outs × 2 ≈ % with one card to come; outs × 4 ≈
            % with two. Above 8 outs the ×4 shortcut runs hot, so subtract roughly (outs − 8) points.
          </li>
          <li>
            <span className="text-zinc-200">Odds ↔ percentages:</span> 4 : 1 means 1 win in 5 = 20%. Break-even %
            = call ÷ (pot after your call). A ½-pot bet of 50 into 100 needs 50 ÷ 200 = 25%.
          </li>
          <li>
            <span className="text-zinc-200">Count clean outs only.</span> A card can improve you and still lose: a
            straight card of a suit the board has three of can make an opponent a flush. Discount those dirty outs.
          </li>
          <li>
            <span className="text-zinc-200">Ties are half a win.</span> Compare pot share (win + ½ tie) with pot
            odds, not the raw win bar.
          </li>
          <li>
            <span className="text-zinc-200">More opponents, smaller share.</span> With {numOpponents} random
            opponent{numOpponents === 1 ? '' : 's'}, an average hand wins 1 ÷ ({numOpponents} + 1) ={' '}
            {percent(equity.baseline)}. Your {percent(equity.splitEquity)} is {edgeWord} that line.
          </li>
          <li>
            <span className="text-zinc-200">Implied odds:</span> if your draw&apos;s % is below the break-even %,
            you need to win extra chips on later streets to make the call pay.
          </li>
        </ul>
      </Panel>

      <Panel title="Pot-odds cheat sheet">
        <div className="flex flex-wrap gap-1.5">
          {POT_ODDS_REFERENCE.map(reference => (
            <span
              key={reference.label}
              className="rounded-full border border-zinc-700/60 bg-zinc-800/70 px-2 py-1 text-[11px] text-zinc-300"
            >
              {reference.label} bet → <span className="font-semibold text-sky-300">{percent(reference.breakEven)}</span>
            </span>
          ))}
        </div>
        <MathLine>
          <span>example: opponent bets 50 into 100 → you call 50 to win 150; break-even = 50 ÷ (150 + 50) =</span>
          <Highlight>25%</Highlight>
        </MathLine>
        {equity.splitEquity >= 0.5 ? (
          <MathLine>
            <span>your pot share is {percent(equity.splitEquity)}, above 50%, so closing the action you can call
              any bet size on pot odds alone.</span>
          </MathLine>
        ) : (
          <MathLine>
            <span>your {percent(equity.splitEquity)} pot share breaks even up to a call of</span>
            <Highlight>
              ≈ {equity.maxCallPotFraction !== null ? `${equity.maxCallPotFraction.toFixed(2)}× the pot` : 'any size'}
            </Highlight>
            <span>
              ({equity.splitEquity.toFixed(3)} ÷ (1 − 2 × {equity.splitEquity.toFixed(3)}) ≈{' '}
              {equity.maxCallPotFraction !== null ? equity.maxCallPotFraction.toFixed(2) : 'any size'})
            </span>
          </MathLine>
        )}
        <p className="text-[11px] leading-relaxed text-zinc-500">
          &quot;Half pot&quot; means the opponent bets half of the pot that existed before their bet. The call is
          compared with the pot after your call, which is why the required equity is lower than the bet size.
        </p>
      </Panel>

      {guide.holeCardInsight && (
        <p className="text-[11px] leading-relaxed text-zinc-400">{guide.holeCardInsight}</p>
      )}

      <p className="text-[10px] leading-relaxed text-zinc-500">
        Cards not seen are counted from the calculator&apos;s point of view: known opponent cards are removed from
        the deck. The equity is a Monte Carlo estimate against random unknown hands; it does not model a real
        betting range. Pot sizes exclude rake and future betting.
      </p>
    </div>
  );
}
