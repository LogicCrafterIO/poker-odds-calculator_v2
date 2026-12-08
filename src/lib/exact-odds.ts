// Exact (enumerative) win / tie / lose odds for Texas Hold'em.
//
// Instead of sampling, this counts every remaining board and (when the
// opponent's hand is unknown) every possible opponent hand. The totals are
// therefore exact for the "unknown hands are uniformly random" model.
//
// Heads-up with an unknown opponent is enumerated as:
//   C(unseen, cardsToCome) boards × C(remaining, 2) opponent hands
//
// If every opponent hand is known, only the remaining board is enumerated.

import { type Card } from './poker-engine';

export type ExactProgress = { completed: number; total: number };

export type ExactTally = {
  win: number;
  tie: number;
  lose: number;
  total: number;
};

export type ExactEquityResult = {
  street: 'Preflop' | 'Flop' | 'Turn' | 'River';
  totalDeals: number;
  boardCombos: number;
  opponentCombos: number;
  /** Board combinations that contain at least one of the counted outs. */
  boardHits: number;
  outCount: number;
  opponentHandsKnown: boolean;
  winCount: number;
  tieCount: number;
  loseCount: number;
  win: number;
  tie: number;
  lose: number;
  /** Outcomes split by "the board hit at least one out". */
  hit: ExactTally | null;
  miss: ExactTally | null;
};

export type ExactEquityConfig = {
  playerCards: Card[];
  communityCards: Card[];
  /** Fully known opponent hands. All opponents must be known for this path. */
  knownOpponentHands: Card[][];
  numOpponents: number;
  /** Raw draw cards (flush + straight, duplicates already removed by caller). */
  outCards: Card[];
};

export type ExactUnsupportedReason = 'preflop' | 'multiway' | 'partial-opponent' | 'partial-board';

// ===== Fast 7-card evaluator =====
// Cards are encoded as (suit << 4) | rankIndex, rankIndex 0..12 (2..A).
// The returned number is comparable: higher is a better hand.

const rankCounts = new Uint8Array(13);
const suitCounts = new Uint8Array(4);
const suitMasks = new Uint16Array(4);
const rankBuffer = new Uint8Array(5);
const scratchCards = new Uint8Array(7);

function score(category: number, a = 0, b = 0, c = 0, d = 0, e = 0): number {
  return (category << 20) | (a << 16) | (b << 12) | (c << 8) | (d << 4) | e;
}

function straightHigh(mask: number): number {
  for (let high = 12; high >= 4; high--) {
    const need = 0x1f << (high - 4);
    if ((mask & need) === need) return high;
  }
  // A-2-3-4-5 (wheel)
  if ((mask & 0x100f) === 0x100f) return 3;
  return -1;
}

/** Fills rankBuffer with up to `count` highest ranks, skipping up to two ranks. */
function fillTopRanks(mask: number, count: number, excludeA = -1, excludeB = -1): void {
  let filled = 0;
  for (let rank = 12; rank >= 0 && filled < count; rank--) {
    if (rank === excludeA || rank === excludeB) continue;
    if (mask & (1 << rank)) rankBuffer[filled++] = rank;
  }
  while (filled < count) rankBuffer[filled++] = 0;
}

/**
 * Evaluates exactly seven encoded cards.
 *
 * NOTE: this uses module-level scratch arrays. It is synchronous and
 * non-reentrant, which is fine for the single solver used by the UI.
 */
export function evaluate7(
  c0: number, c1: number, c2: number, c3: number,
  c4: number, c5: number, c6: number,
): number {
  rankCounts.fill(0);
  suitCounts.fill(0);
  suitMasks.fill(0);
  scratchCards[0] = c0;
  scratchCards[1] = c1;
  scratchCards[2] = c2;
  scratchCards[3] = c3;
  scratchCards[4] = c4;
  scratchCards[5] = c5;
  scratchCards[6] = c6;

  let rankMask = 0;
  for (let i = 0; i < 7; i++) {
    const card = scratchCards[i];
    const suit = card >> 4;
    const rank = card & 15;
    rankCounts[rank]++;
    suitCounts[suit]++;
    suitMasks[suit] |= 1 << rank;
    rankMask |= 1 << rank;
  }

  let flushSuit = -1;
  for (let suit = 0; suit < 4; suit++) {
    if (suitCounts[suit] >= 5) {
      flushSuit = suit;
      break;
    }
  }

  if (flushSuit >= 0) {
    const high = straightHigh(suitMasks[flushSuit]);
    if (high >= 0) return score(8, high);
  }

  let quad = -1;
  let trip1 = -1;
  let trip2 = -1;
  let pair1 = -1;
  let pair2 = -1;
  for (let rank = 12; rank >= 0; rank--) {
    const count = rankCounts[rank];
    if (count === 4) quad = rank;
    else if (count === 3) {
      if (trip1 < 0) trip1 = rank;
      else if (trip2 < 0) trip2 = rank;
    } else if (count === 2) {
      if (pair1 < 0) pair1 = rank;
      else if (pair2 < 0) pair2 = rank;
    }
  }

  if (quad >= 0) {
    fillTopRanks(rankMask, 1, quad);
    return score(7, quad, rankBuffer[0]);
  }

  if (trip1 >= 0) {
    const fullHousePair = Math.max(trip2, pair1);
    if (fullHousePair >= 0) return score(6, trip1, fullHousePair);
  }

  if (flushSuit >= 0) {
    fillTopRanks(suitMasks[flushSuit], 5);
    return score(5, rankBuffer[0], rankBuffer[1], rankBuffer[2], rankBuffer[3], rankBuffer[4]);
  }

  const high = straightHigh(rankMask);
  if (high >= 0) return score(4, high);

  if (trip1 >= 0) {
    fillTopRanks(rankMask, 2, trip1);
    return score(3, trip1, rankBuffer[0], rankBuffer[1]);
  }

  if (pair1 >= 0 && pair2 >= 0) {
    fillTopRanks(rankMask, 1, pair1, pair2);
    return score(2, pair1, pair2, rankBuffer[0]);
  }

  if (pair1 >= 0) {
    fillTopRanks(rankMask, 3, pair1);
    return score(1, pair1, rankBuffer[0], rankBuffer[1], rankBuffer[2]);
  }

  fillTopRanks(rankMask, 5);
  return score(0, rankBuffer[0], rankBuffer[1], rankBuffer[2], rankBuffer[3], rankBuffer[4]);
}

export function encodeCard(card: Card): number {
  const suitChar = card.slice(-1);
  const suit = suitChar === 's' ? 0 : suitChar === 'h' ? 1 : suitChar === 'd' ? 2 : 3;
  const rankChar = card.slice(0, -1);
  const rank = rankChar === 'A' ? 14
    : rankChar === 'K' ? 13
      : rankChar === 'Q' ? 12
        : rankChar === 'J' ? 11
          : parseInt(rankChar, 10);
  return (suit << 4) | (rank - 2);
}

export function decodeCard(encoded: number): Card {
  const suit = (encoded >> 4) === 0 ? 's' : (encoded >> 4) === 1 ? 'h' : (encoded >> 4) === 2 ? 'd' : 'c';
  return `${(encoded & 15) + 2}${suit}` as Card;
}

// ===== Combinations =====

function nCk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) {
    result = (result * (n - k + i)) / i;
  }
  return Math.round(result);
}

const bigUnits = [
  { value: 1_000_000_000_000_000, suffix: 'quadrillion' },
  { value: 1_000_000_000_000, suffix: 'trillion' },
  { value: 1_000_000_000, suffix: 'billion' },
];

/** Formats a deal count for display; caps values beyond Number's safe range. */
export function formatDealCount(count: number): string {
  if (!Number.isFinite(count)) return 'more than 9 quadrillion';
  if (count < 1_000_000_000) return count.toLocaleString();
  for (const unit of bigUnits) {
    if (count >= unit.value) {
      return `${(count / unit.value).toFixed(1)} ${unit.suffix}`;
    }
  }
  return count.toLocaleString();
}

function log10Choose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  let total = 0;
  for (let i = 1; i <= k; i++) {
    total += Math.log10((n - k + i) / i);
  }
  return total;
}

/**
 * Approximate deal count as a Number, using logarithms so it stays finite for
 * many unknown opponents (where the exact integer exceeds Number.MAX_SAFE_INTEGER).
 */
export function approximateDealCount(
  unseenCards: number,
  communityCards: number,
  numOpponents: number,
): number {
  const boardNeeded = 5 - communityCards;
  let log10 = log10Choose(unseenCards, boardNeeded);
  let remaining = unseenCards - boardNeeded;
  for (let opponent = 0; opponent < numOpponents; opponent++) {
    log10 += log10Choose(remaining, 2);
    remaining -= 2;
  }
  return 10 ** log10;
}

/** Number of deals for a given board/opponent setup. */
export function exactDealCount(
  unseenCards: number,
  communityCards: number,
  numOpponents: number,
): number {
  const boardNeeded = 5 - communityCards;
  let total = nCk(unseenCards, boardNeeded);
  let remaining = unseenCards - boardNeeded;
  for (let opponent = 0; opponent < numOpponents; opponent++) {
    total *= nCk(remaining, 2);
    if (!Number.isSafeInteger(total)) return Infinity;
    remaining -= 2;
  }
  return total;
}

export function getExactSupport(
  communityCount: number,
  numOpponents: number,
  knownOpponentHands: number,
  hasPartialOpponent: boolean,
): ExactUnsupportedReason | null {
  if (communityCount === 1 || communityCount === 2) return 'partial-board';
  if (hasPartialOpponent) return 'partial-opponent';
  if (knownOpponentHands === numOpponents) return null;
  if (numOpponents === 1 && knownOpponentHands === 0) {
    return communityCount === 0 ? 'preflop' : null;
  }
  return 'multiway';
}

// ===== Solver =====

type MutableTally = { win: number; tie: number; lose: number; total: number };

function makeTally(): MutableTally {
  return { win: 0, tie: 0, lose: 0, total: 0 };
}

export function solveExactAsync(
  config: ExactEquityConfig,
  onProgress: (progress: ExactProgress) => void,
  onComplete: (result: ExactEquityResult) => void,
): () => void {
  const { playerCards, communityCards, knownOpponentHands, numOpponents, outCards } = config;
  const communityCount = communityCards.length;
  if (![0, 3, 4, 5].includes(communityCount)) {
    throw new Error('Exact solver requires a preflop, flop, turn, or river spot.');
  }
  if (playerCards.length !== 2) {
    throw new Error('Exact solver requires exactly two player cards.');
  }

  const allOpponentsKnown = knownOpponentHands.length === numOpponents;
  const headsUpUnknown = numOpponents === 1 && knownOpponentHands.length === 0;
  if (!allOpponentsKnown && !headsUpUnknown) {
    throw new Error('Exact solver needs either all opponent hands or one unknown opponent.');
  }

  const player = playerCards.map(encodeCard);
  const boardBase = communityCards.map(encodeCard);
  const knownHands = knownOpponentHands.map(hand => hand.map(encodeCard));
  const baseLength = communityCount;

  const used = new Uint8Array(64);
  for (const card of [...player, ...boardBase, ...knownHands.flat()]) used[card] = 1;

  const unseen: number[] = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 0; rank < 13; rank++) {
      const card = (suit << 4) | rank;
      if (!used[card]) unseen.push(card);
    }
  }
  const unseenCount = unseen.length;

  const boardNeeded = 5 - baseLength;
  const boardCombos = boardNeeded === 0 ? 1 : nCk(unseenCount, boardNeeded);
  const opponentCombos = allOpponentsKnown ? 1 : nCk(unseenCount - boardNeeded, 2);
  const totalDeals = boardCombos * opponentCombos;

  const outSet = new Uint8Array(64);
  let outCount = 0;
  for (const card of outCards) {
    const encoded = encodeCard(card);
    if (!outSet[encoded]) {
      outSet[encoded] = 1;
      outCount++;
    }
  }

  let winCount = 0;
  let tieCount = 0;
  let loseCount = 0;
  let boardHits = 0;
  const hit = makeTally();
  const miss = makeTally();

  // Precompute every board combination as indices into `unseen`.
  const boardData = boardNeeded > 0 ? new Uint8Array(boardCombos * boardNeeded) : null;
  if (boardNeeded > 0) {
    const current = new Uint8Array(boardNeeded);
    let offset = 0;
    const build = (start: number, depth: number): void => {
      if (depth === boardNeeded) {
        for (let i = 0; i < boardNeeded; i++) boardData![offset++] = current[i];
        return;
      }
      for (let i = start; i <= unseenCount - (boardNeeded - depth); i++) {
        current[depth] = i;
        build(i + 1, depth + 1);
      }
    };
    build(0, 0);
  }

  const fullBoard = new Uint8Array(5);
  for (let i = 0; i < baseLength; i++) fullBoard[i] = boardBase[i];

  const inBoard = new Uint8Array(unseenCount);

  const record = (difference: number, didHit: boolean): void => {
    if (difference > 0) winCount++;
    else if (difference < 0) loseCount++;
    else tieCount++;
    if (outCount > 0 && boardNeeded > 0) {
      if (didHit) {
        hit.total++;
        if (difference > 0) hit.win++;
        else if (difference < 0) hit.lose++;
        else hit.tie++;
      } else {
        miss.total++;
        if (difference > 0) miss.win++;
        else if (difference < 0) miss.lose++;
        else miss.tie++;
      }
    }
  };

  const processBoard = (boardIndex: number): void => {
    let hitOut = false;
    if (boardNeeded > 0) {
      const offset = boardIndex * boardNeeded;
      for (let i = 0; i < boardNeeded; i++) {
        const card = unseen[boardData![offset + i]];
        fullBoard[baseLength + i] = card;
        if (outSet[card]) hitOut = true;
      }
    }
    if (hitOut) boardHits++;

    const playerScore = evaluate7(
      player[0], player[1],
      fullBoard[0], fullBoard[1], fullBoard[2], fullBoard[3], fullBoard[4],
    );

    if (allOpponentsKnown) {
      let outcome: 1 | 0 | -1 = 1;
      for (const hand of knownHands) {
        const oppScore = evaluate7(
          hand[0], hand[1],
          fullBoard[0], fullBoard[1], fullBoard[2], fullBoard[3], fullBoard[4],
        );
        if (oppScore > playerScore) {
          outcome = -1;
          break;
        }
        if (oppScore === playerScore) outcome = 0;
      }
      record(outcome, hitOut);
    } else {
      for (let i = 0; i < boardNeeded; i++) inBoard[boardData![boardIndex * boardNeeded + i]] = 1;
      for (let a = 0; a < unseenCount; a++) {
        if (inBoard[a]) continue;
        const cardA = unseen[a];
        for (let b = a + 1; b < unseenCount; b++) {
          if (inBoard[b]) continue;
          const oppScore = evaluate7(
            cardA, unseen[b],
            fullBoard[0], fullBoard[1], fullBoard[2], fullBoard[3], fullBoard[4],
          );
          record(playerScore - oppScore, hitOut);
        }
      }
      for (let i = 0; i < boardNeeded; i++) inBoard[boardData![boardIndex * boardNeeded + i]] = 0;
    }
  };

  const buildResult = (): ExactEquityResult => {
    const total = winCount + tieCount + loseCount;
    return {
      street: baseLength === 0 ? 'Preflop' : baseLength === 3 ? 'Flop' : baseLength === 4 ? 'Turn' : 'River',
      totalDeals: total,
      boardCombos,
      opponentCombos,
      boardHits,
      outCount,
      opponentHandsKnown: allOpponentsKnown,
      winCount,
      tieCount,
      loseCount,
      win: total > 0 ? winCount / total : 0,
      tie: total > 0 ? tieCount / total : 0,
      lose: total > 0 ? loseCount / total : 0,
      hit: outCount > 0 && boardNeeded > 0 && hit.total > 0 ? { ...hit } : null,
      miss: outCount > 0 && boardNeeded > 0 && miss.total > 0 ? { ...miss } : null,
    };
  };

  const handsPerBoard = allOpponentsKnown ? Math.max(1, knownHands.length) : 1;
  const totalWork = totalDeals * handsPerBoard;

  // Cheap cases (turn/river, known-opponent flop) fit in one synchronous pass.
  if (totalWork <= 250_000) {
    for (let boardIndex = 0; boardIndex < boardCombos; boardIndex++) processBoard(boardIndex);
    onProgress({ completed: totalDeals, total: totalDeals });
    onComplete(buildResult());
    return () => {};
  }

  // Big spots (flop vs a random hand, known-opponent preflop) are chunked.
  let cancelled = false;
  let boardIndex = 0;
  const evaluationsPerChunk = 50_000;
  const boardsPerChunk = Math.max(
    1,
    Math.min(
      boardCombos,
      Math.floor(evaluationsPerChunk / Math.max(1, opponentCombos * handsPerBoard)),
    ),
  );

  const runChunk = (): void => {
    if (cancelled) return;
    const end = Math.min(boardCombos, boardIndex + boardsPerChunk);
    for (; boardIndex < end; boardIndex++) processBoard(boardIndex);
    onProgress({
      completed: boardIndex * opponentCombos,
      total: totalDeals,
    });
    if (boardIndex < boardCombos) {
      setTimeout(runChunk, 0);
    } else {
      onComplete(buildResult());
    }
  };
  runChunk();

  return () => { cancelled = true; };
}

export type IndependenceExample = {
  cards: [Card, Card];
  handRank: number;
};

export type IndependenceSample = {
  board: Card[];
  playerHandRank: number;
  counts: { youBeat: number; tie: number; beatYou: number };
  youBeat: IndependenceExample[];
  tie: IndependenceExample[];
  beatYou: IndependenceExample[];
};

export type IndependenceEstimateResult = {
  opponents: number;
  boardCombos: number;
  oneOpponent: { win: number; tie: number; lose: number; total: number };
  estimate: { win: number; tie: number; lose: number };
  sample: IndependenceSample;
};

function collectSample(
  player: [number, number],
  board: number[],
  unseen: number[],
): IndependenceSample {
  const playerScore = evaluate7(
    player[0], player[1],
    board[0], board[1], board[2], board[3], board[4],
  );

  const counts = { youBeat: 0, tie: 0, beatYou: 0 };
  const youBeat: IndependenceExample[] = [];
  const tie: IndependenceExample[] = [];
  const beatYou: IndependenceExample[] = [];

  const addExample = (
    target: IndependenceExample[],
    cards: [Card, Card],
    handRank: number,
  ): void => {
    const sameRank = target.filter(example => example.handRank === handRank).length;
    if (sameRank >= 2) return;
    if (target.length < 4) {
      target.push({ cards, handRank });
      return;
    }
    let weakestIndex = 0;
    for (let i = 1; i < target.length; i++) {
      if (target[i].handRank < target[weakestIndex].handRank) weakestIndex = i;
    }
    if (handRank > target[weakestIndex].handRank) {
      target[weakestIndex] = { cards, handRank };
    }
  };

  for (let a = 0; a < unseen.length; a++) {
    for (let b = a + 1; b < unseen.length; b++) {
      const opponentScore = evaluate7(
        unseen[a], unseen[b],
        board[0], board[1], board[2], board[3], board[4],
      );
      const exampleCards: [Card, Card] = [decodeCard(unseen[a]), decodeCard(unseen[b])];
      if (opponentScore < playerScore) {
        counts.youBeat++;
        addExample(youBeat, exampleCards, opponentScore >>> 20);
      } else if (opponentScore === playerScore) {
        counts.tie++;
        addExample(tie, exampleCards, opponentScore >>> 20);
      } else {
        counts.beatYou++;
        addExample(beatYou, exampleCards, opponentScore >>> 20);
      }
    }
  }

  youBeat.sort((x, y) => y.handRank - x.handRank);
  beatYou.sort((x, y) => y.handRank - x.handRank);

  return {
    board: board.map(decodeCard),
    playerHandRank: playerScore >>> 20,
    counts,
    youBeat,
    tie,
    beatYou,
  };
}

/**
 * Preflop worked example: pick one deterministic sample board, then count the
 * 990 opponent hands against it. This is illustrative only; the full preflop
 * calculation would average over all C(50,5) = 2,118,760 boards.
 */
export function samplePreflopBoard(playerCards: Card[]): IndependenceSample {
  if (playerCards.length !== 2) {
    throw new Error('Preflop sample requires exactly two player cards.');
  }
  const player: [number, number] = [encodeCard(playerCards[0]), encodeCard(playerCards[1])];
  const used = new Uint8Array(64);
  used[player[0]] = 1;
  used[player[1]] = 1;

  const unseen: number[] = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 0; rank < 13; rank++) {
      const card = (suit << 4) | rank;
      if (!used[card]) unseen.push(card);
    }
  }

  let seed = 2166136261;
  for (const card of player) {
    seed ^= card + 0x9e3779b9;
    seed = Math.imul(seed, 16777619) >>> 0;
  }

  const pool = [...unseen];
  const board: number[] = [];
  for (let i = 0; i < 5; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const index = seed % pool.length;
    board.push(pool.splice(index, 1)[0]);
  }

  return collectSample(player, board, pool);
}

export type PreflopEstimateResult = IndependenceEstimateResult & {
  sampledBoards: number;
  totalBoards: number;
};

/**
 * Sampled-board preflop version of the independence estimate.
 *
 * The full preflop estimate would enumerate C(50,5) = 2,118,760 boards and
 * 990 opponent hands each. This samples `boardSamples` boards (default 10,000)
 * instead, so it is an approximation with board-sampling noise on top of the
 * independence approximation.
 */
export function solvePreflopEstimateAsync(
  config: { playerCards: Card[]; numOpponents: number; boardSamples?: number },
  onProgress: (progress: ExactProgress) => void,
  onComplete: (result: PreflopEstimateResult) => void,
): () => void {
  const { playerCards, numOpponents } = config;
  const boardSamples = Math.max(1, Math.floor(config.boardSamples ?? 10_000));
  if (playerCards.length !== 2) {
    throw new Error('Preflop estimate requires exactly two player cards.');
  }
  if (numOpponents < 1) {
    throw new Error('Preflop estimate requires at least one opponent.');
  }

  const player: [number, number] = [encodeCard(playerCards[0]), encodeCard(playerCards[1])];
  const used = new Uint8Array(64);
  used[player[0]] = 1;
  used[player[1]] = 1;

  const unseen: number[] = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 0; rank < 13; rank++) {
      const card = (suit << 4) | rank;
      if (!used[card]) unseen.push(card);
    }
  }

  let seed = 2166136261;
  for (const card of player) {
    seed ^= card + 0x9e3779b9;
    seed = Math.imul(seed, 16777619) >>> 0;
  }

  let oneWin = 0;
  let oneTie = 0;
  let oneLose = 0;
  let estimateWin = 0;
  let estimateTie = 0;
  let estimateLose = 0;
  let sample: IndependenceSample | null = null;

  const processSample = (sampleIndex: number): void => {
    const pool = [...unseen];
    for (let i = 0; i < 5; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const swapWith = i + (seed % (pool.length - i));
      [pool[i], pool[swapWith]] = [pool[swapWith], pool[i]];
    }
    const board = pool.slice(0, 5);
    const remaining = pool.slice(5);

    const playerScore = evaluate7(
      player[0], player[1],
      board[0], board[1], board[2], board[3], board[4],
    );
    let lose = 0;
    let tie = 0;
    let win = 0;
    for (let a = 0; a < remaining.length; a++) {
      for (let b = a + 1; b < remaining.length; b++) {
        const opponentScore = evaluate7(
          remaining[a], remaining[b],
          board[0], board[1], board[2], board[3], board[4],
        );
        if (opponentScore < playerScore) lose++;
        else if (opponentScore === playerScore) tie++;
        else win++;
      }
    }

    const total = lose + tie + win;
    oneWin += lose;
    oneTie += tie;
    oneLose += win;

    const pWin = Math.pow(lose / total, numOpponents);
    const pNoBeat = Math.pow((lose + tie) / total, numOpponents);
    estimateWin += pWin;
    estimateTie += pNoBeat - pWin;
    estimateLose += 1 - pNoBeat;

    if (sampleIndex === 0) {
      sample = collectSample(player, board, remaining);
    }
  };

  const buildResult = (): PreflopEstimateResult => {
    const oneTotal = oneWin + oneTie + oneLose;
    return {
      opponents: numOpponents,
      boardCombos: boardSamples,
      sampledBoards: boardSamples,
      totalBoards: nCk(unseen.length, 5),
      oneOpponent: {
        win: oneTotal > 0 ? oneWin / oneTotal : 0,
        tie: oneTotal > 0 ? oneTie / oneTotal : 0,
        lose: oneTotal > 0 ? oneLose / oneTotal : 0,
        total: oneTotal,
      },
      estimate: {
        win: estimateWin / boardSamples,
        tie: Math.max(0, estimateTie / boardSamples),
        lose: estimateLose / boardSamples,
      },
      sample: sample!,
    };
  };

  let cancelled = false;
  let boardIndex = 0;
  const boardsPerChunk = 200;

  const runChunk = (): void => {
    if (cancelled) return;
    const end = Math.min(boardSamples, boardIndex + boardsPerChunk);
    for (; boardIndex < end; boardIndex++) processSample(boardIndex);
    onProgress({ completed: boardIndex, total: boardSamples });
    if (boardIndex < boardSamples) setTimeout(runChunk, 0);
    else onComplete(buildResult());
  };
  runChunk();
  return () => { cancelled = true; };
}

/**
 * Fast multiway estimate.
 *
 * For every final board it computes the exact distribution of one random
 * opponent hand (L lose, T tie, W win out of 990 hands). It then treats the
 * N opponents as independent, so:
 *
 *   P(win)    = average[(L / 990)^N]
 *   P(no beat) = average[((L + T) / 990)^N]
 *   P(tie)    = P(no beat) - P(win)
 *   P(lose)   = 1 - P(no beat)
 *
 * This ignores card removal between opponent hands, so it is an approximation.
 * It costs exactly the same as a heads-up exact solve.
 */
export function solveIndependenceEstimateAsync(
  config: { playerCards: Card[]; communityCards: Card[]; numOpponents: number },
  onProgress: (progress: ExactProgress) => void,
  onComplete: (result: IndependenceEstimateResult) => void,
): () => void {
  const { playerCards, communityCards, numOpponents } = config;
  const communityCount = communityCards.length;
  if (communityCount < 3 || communityCount > 5) {
    throw new Error('Independence estimate requires a flop, turn, or river.');
  }
  if (playerCards.length !== 2) {
    throw new Error('Independence estimate requires exactly two player cards.');
  }
  if (numOpponents < 2) {
    throw new Error('Independence estimate requires at least two opponents.');
  }

  const player = playerCards.map(encodeCard);
  const boardBase = communityCards.map(encodeCard);
  const used = new Uint8Array(64);
  for (const card of [...player, ...boardBase]) used[card] = 1;

  const unseen: number[] = [];
  for (let suit = 0; suit < 4; suit++) {
    for (let rank = 0; rank < 13; rank++) {
      const card = (suit << 4) | rank;
      if (!used[card]) unseen.push(card);
    }
  }
  const unseenCount = unseen.length;
  const boardNeeded = 5 - communityCount;
  const boardCombos = boardNeeded === 0 ? 1 : nCk(unseenCount, boardNeeded);
  const opponentCombos = nCk(unseenCount - boardNeeded, 2);
  const totalDeals = boardCombos * opponentCombos;

  const boardData = boardNeeded > 0 ? new Uint8Array(boardCombos * boardNeeded) : null;
  if (boardNeeded > 0) {
    const current = new Uint8Array(boardNeeded);
    let offset = 0;
    const build = (start: number, depth: number): void => {
      if (depth === boardNeeded) {
        for (let i = 0; i < boardNeeded; i++) boardData![offset++] = current[i];
        return;
      }
      for (let i = start; i <= unseenCount - (boardNeeded - depth); i++) {
        current[depth] = i;
        build(i + 1, depth + 1);
      }
    };
    build(0, 0);
  }

  const fullBoard = new Uint8Array(5);
  for (let i = 0; i < communityCount; i++) fullBoard[i] = boardBase[i];
  const inBoard = new Uint8Array(unseenCount);

  let oneWin = 0;
  let oneTie = 0;
  let oneLose = 0;
  let estimateWin = 0;
  let estimateTie = 0;
  let estimateLose = 0;
  const boardLose = new Uint16Array(boardCombos);

  const processBoard = (boardIndex: number): void => {
    if (boardNeeded > 0) {
      const offset = boardIndex * boardNeeded;
      for (let i = 0; i < boardNeeded; i++) {
        fullBoard[communityCount + i] = unseen[boardData![offset + i]];
      }
    }
    const playerScore = evaluate7(
      player[0], player[1],
      fullBoard[0], fullBoard[1], fullBoard[2], fullBoard[3], fullBoard[4],
    );

    let lose = 0;
    let tie = 0;
    let win = 0;
    for (let i = 0; i < boardNeeded; i++) inBoard[boardData![boardIndex * boardNeeded + i]] = 1;
    for (let a = 0; a < unseenCount; a++) {
      if (inBoard[a]) continue;
      for (let b = a + 1; b < unseenCount; b++) {
        if (inBoard[b]) continue;
        const opponentScore = evaluate7(
          unseen[a], unseen[b],
          fullBoard[0], fullBoard[1], fullBoard[2], fullBoard[3], fullBoard[4],
        );
        if (opponentScore < playerScore) lose++;
        else if (opponentScore === playerScore) tie++;
        else win++;
      }
    }
    for (let i = 0; i < boardNeeded; i++) inBoard[boardData![boardIndex * boardNeeded + i]] = 0;

    const total = lose + tie + win;
    boardLose[boardIndex] = lose;
    oneWin += lose;
    oneTie += tie;
    oneLose += win;

    const pWin = Math.pow(lose / total, numOpponents);
    const pNoBeat = Math.pow((lose + tie) / total, numOpponents);
    estimateWin += pWin;
    estimateTie += pNoBeat - pWin;
    estimateLose += 1 - pNoBeat;
  };

  const collectExamples = (boardIndex: number): IndependenceSample => {
    if (boardNeeded > 0) {
      const offset = boardIndex * boardNeeded;
      for (let i = 0; i < boardNeeded; i++) {
        fullBoard[communityCount + i] = unseen[boardData![offset + i]];
      }
    }
    const playerScore = evaluate7(
      player[0], player[1],
      fullBoard[0], fullBoard[1], fullBoard[2], fullBoard[3], fullBoard[4],
    );

    const counts = { youBeat: 0, tie: 0, beatYou: 0 };
    const youBeat: IndependenceExample[] = [];
    const tie: IndependenceExample[] = [];
    const beatYou: IndependenceExample[] = [];

    const addExample = (
      target: IndependenceExample[],
      cards: [Card, Card],
      handRank: number,
    ): void => {
      const sameRank = target.filter(example => example.handRank === handRank).length;
      if (sameRank >= 2) return;

      if (target.length < 4) {
        target.push({ cards, handRank });
        return;
      }

      // Keep the strongest example set: replace the weakest slot when a
      // stronger hand category appears later in the enumeration.
      let weakestIndex = 0;
      for (let i = 1; i < target.length; i++) {
        if (target[i].handRank < target[weakestIndex].handRank) weakestIndex = i;
      }
      if (handRank > target[weakestIndex].handRank) {
        target[weakestIndex] = { cards, handRank };
      }
    };

    for (let i = 0; i < boardNeeded; i++) inBoard[boardData![boardIndex * boardNeeded + i]] = 1;
    for (let a = 0; a < unseenCount; a++) {
      if (inBoard[a]) continue;
      for (let b = a + 1; b < unseenCount; b++) {
        if (inBoard[b]) continue;
        const opponentScore = evaluate7(
          unseen[a], unseen[b],
          fullBoard[0], fullBoard[1], fullBoard[2], fullBoard[3], fullBoard[4],
        );
        const exampleCards: [Card, Card] = [decodeCard(unseen[a]), decodeCard(unseen[b])];
        if (opponentScore < playerScore) {
          counts.youBeat++;
          addExample(youBeat, exampleCards, opponentScore >>> 20);
        } else if (opponentScore === playerScore) {
          counts.tie++;
          addExample(tie, exampleCards, opponentScore >>> 20);
        } else {
          counts.beatYou++;
          addExample(beatYou, exampleCards, opponentScore >>> 20);
        }
      }
    }
    for (let i = 0; i < boardNeeded; i++) inBoard[boardData![boardIndex * boardNeeded + i]] = 0;

    youBeat.sort((x, y) => y.handRank - x.handRank);
    beatYou.sort((x, y) => y.handRank - x.handRank);

    return {
      board: Array.from(fullBoard).map(decodeCard),
      playerHandRank: playerScore >>> 20,
      counts,
      youBeat,
      tie,
      beatYou,
    };
  };

  const buildResult = (): IndependenceEstimateResult => {
    const oneTotal = oneWin + oneTie + oneLose;
    const averageLosePerBoard = boardCombos > 0 ? oneWin / boardCombos : 0;
    let sampleIndex = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < boardLose.length; i++) {
      const distance = Math.abs(boardLose[i] - averageLosePerBoard);
      if (distance < bestDistance) {
        bestDistance = distance;
        sampleIndex = i;
      }
    }
    return {
      opponents: numOpponents,
      boardCombos,
      oneOpponent: {
        win: oneTotal > 0 ? oneWin / oneTotal : 0,
        tie: oneTotal > 0 ? oneTie / oneTotal : 0,
        lose: oneTotal > 0 ? oneLose / oneTotal : 0,
        total: oneTotal,
      },
      estimate: {
        win: estimateWin / boardCombos,
        tie: Math.max(0, estimateTie / boardCombos),
        lose: estimateLose / boardCombos,
      },
      sample: collectExamples(sampleIndex),
    };
  };

  if (totalDeals <= 250_000) {
    for (let boardIndex = 0; boardIndex < boardCombos; boardIndex++) processBoard(boardIndex);
    onProgress({ completed: totalDeals, total: totalDeals });
    onComplete(buildResult());
    return () => {};
  }

  let cancelled = false;
  let boardIndex = 0;
  const boardsPerChunk = Math.max(1, Math.floor(50_000 / Math.max(1, opponentCombos)));
  const runChunk = (): void => {
    if (cancelled) return;
    const end = Math.min(boardCombos, boardIndex + boardsPerChunk);
    for (; boardIndex < end; boardIndex++) processBoard(boardIndex);
    onProgress({ completed: boardIndex * opponentCombos, total: totalDeals });
    if (boardIndex < boardCombos) setTimeout(runChunk, 0);
    else onComplete(buildResult());
  };
  runChunk();
  return () => { cancelled = true; };
};

export { nCk };
