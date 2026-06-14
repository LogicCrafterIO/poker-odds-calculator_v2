// Poker Odds Calculator Engine - Texas Hold'em with Monte Carlo Simulation

// ===== Types =====
export type Suit = 's' | 'h' | 'd' | 'c'; // spades, hearts, diamonds, clubs
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14; // 2-14 (14=Ace)
export type Card = `${Rank}${Suit}`;

export type HandRank =
  | 0  // High Card
  | 1  // One Pair
  | 2  // Two Pair
  | 3  // Three of a Kind
  | 4  // Straight
  | 5  // Flush
  | 6  // Full House
  | 7  // Four of a Kind
  | 8  // Straight Flush
  | 9; // Royal Flush

export interface HandValue {
  rank: HandRank;
  kickers: number[]; // for tie-breaking
}

export interface SimulationResult {
  win: number;
  tie: number;
  lose: number;
  handBreakdown: Record<string, number>;
  losingHandsBreakdown: Record<string, number>; // opponent hand ranks that beat the player
  totalSimulations: number;
}

// ===== Constants =====
export const SUITS: Suit[] = ['s', 'h', 'd', 'c'];
export const RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
export const SUIT_SYMBOLS: Record<Suit, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const SUIT_NAMES: Record<Suit, string> = { s: 'Spades', h: 'Hearts', d: 'Diamonds', c: 'Clubs' };
export const RANK_DISPLAY: Record<number, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A'
};
export const HAND_NAMES: Record<HandRank, string> = {
  0: 'High Card',
  1: 'One Pair',
  2: 'Two Pair',
  3: 'Three of a Kind',
  4: 'Straight',
  5: 'Flush',
  6: 'Full House',
  7: 'Four of a Kind',
  8: 'Straight Flush',
  9: 'Royal Flush',
};

// ===== Deck =====
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push(`${rank}${suit}` as Card);
    }
  }
  return deck;
}

export function getFullDeckSet(): Set<Card> {
  return new Set(createDeck());
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'h' || suit === 'd';
}

export function parseCard(card: Card): { rank: Rank; suit: Suit } {
  const suit = card.slice(-1) as Suit;
  const rank = parseInt(card.slice(0, -1)) as Rank;
  return { rank, suit };
}

export function cardDisplayName(card: Card): string {
  const { rank, suit } = parseCard(card);
  return `${RANK_DISPLAY[rank]}${SUIT_SYMBOLS[suit]}`;
}

// ===== Hand Evaluation =====
function getCombinations<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  const withFirst = getCombinations(rest, k - 1).map(combo => [first, ...combo]);
  const withoutFirst = getCombinations(rest, k);
  return [...withFirst, ...withoutFirst];
}

function evaluate5Cards(cards: Card[]): HandValue {
  const parsed = cards.map(parseCard);
  const ranks = parsed.map(c => c.rank).sort((a, b) => b - a);
  const suits = parsed.map(c => c.suit);

  const isFlush = suits.every(s => s === suits[0]);

  // Check straight
  let isStraight = false;
  let straightHigh = 0;

  const uniqueRanks = [...new Set(ranks)].sort((a, b) => b - a);
  if (uniqueRanks.length === 5) {
    if (uniqueRanks[0] - uniqueRanks[4] === 4) {
      isStraight = true;
      straightHigh = uniqueRanks[0];
    }
    // Ace-low straight (A-2-3-4-5) - wheel
    if (uniqueRanks[0] === 14 && uniqueRanks[1] === 5 && uniqueRanks[2] === 4 && uniqueRanks[3] === 3 && uniqueRanks[4] === 2) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  // Count rank frequencies
  const freq: Record<number, number> = {};
  for (const r of ranks) {
    freq[r] = (freq[r] || 0) + 1;
  }
  const freqEntries = Object.entries(freq)
    .map(([r, c]) => ({ rank: parseInt(r), count: c }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank);

  // Royal Flush
  if (isFlush && isStraight && straightHigh === 14) {
    return { rank: 9, kickers: [14] };
  }

  // Straight Flush
  if (isFlush && isStraight) {
    return { rank: 8, kickers: [straightHigh] };
  }

  // Four of a Kind
  if (freqEntries[0].count === 4) {
    return { rank: 7, kickers: [freqEntries[0].rank, freqEntries[1].rank] };
  }

  // Full House
  if (freqEntries[0].count === 3 && freqEntries[1].count === 2) {
    return { rank: 6, kickers: [freqEntries[0].rank, freqEntries[1].rank] };
  }

  // Flush
  if (isFlush) {
    return { rank: 5, kickers: ranks };
  }

  // Straight
  if (isStraight) {
    return { rank: 4, kickers: [straightHigh] };
  }

  // Three of a Kind
  if (freqEntries[0].count === 3) {
    const kickers = freqEntries.filter(e => e.count === 1).map(e => e.rank).sort((a, b) => b - a);
    return { rank: 3, kickers: [freqEntries[0].rank, ...kickers] };
  }

  // Two Pair
  if (freqEntries[0].count === 2 && freqEntries[1].count === 2) {
    const pairs = [freqEntries[0].rank, freqEntries[1].rank].sort((a, b) => b - a);
    const kicker = freqEntries.find(e => e.count === 1)!.rank;
    return { rank: 2, kickers: [...pairs, kicker] };
  }

  // One Pair
  if (freqEntries[0].count === 2) {
    const kickers = freqEntries.filter(e => e.count === 1).map(e => e.rank).sort((a, b) => b - a);
    return { rank: 1, kickers: [freqEntries[0].rank, ...kickers] };
  }

  // High Card
  return { rank: 0, kickers: ranks };
}

function compareHands(a: HandValue, b: HandValue): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  for (let i = 0; i < Math.min(a.kickers.length, b.kickers.length); i++) {
    if (a.kickers[i] !== b.kickers[i]) return a.kickers[i] - b.kickers[i];
  }
  return 0;
}

export function getBestHand(cards: Card[]): HandValue {
  if (cards.length < 5) {
    return { rank: 0, kickers: [] };
  }
  const combos = getCombinations(cards, 5);
  let best: HandValue | null = null;
  for (const combo of combos) {
    const val = evaluate5Cards(combo);
    if (!best || compareHands(val, best) > 0) {
      best = val;
    }
  }
  return best!;
}

// ===== Monte Carlo Simulation =====
function shuffleArray<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface SimulationConfig {
  playerCards: Card[];       // 2 cards
  communityCards: Card[];    // 0-5 cards
  opponentCards: Card[][];   // known opponent cards (each sub-array is 0 or 2 cards)
  numOpponents: number;      // total opponents (including those with unknown cards)
  numSimulations: number;    // default ~5000
}

export function runSimulation(config: SimulationConfig): SimulationResult {
  const { playerCards, communityCards, opponentCards, numOpponents, numSimulations } = config;

  let wins = 0;
  let ties = 0;
  let losses = 0;
  const handBreakdown: Record<string, number> = {};

  // Cards that are already dealt and cannot be drawn
  const dealtCards = new Set<Card>([
    ...playerCards,
    ...communityCards,
    ...opponentCards.flat(),
  ]);

  // Available deck (cards not yet dealt)
  const availableDeck = createDeck().filter(c => !dealtCards.has(c));

  const communityNeeded = 5 - communityCards.length;

  for (let sim = 0; sim < numSimulations; sim++) {
    const shuffled = shuffleArray(availableDeck);
    let idx = 0;

    // Fill community cards
    const fullCommunity = [...communityCards];
    for (let i = 0; i < communityNeeded; i++) {
      fullCommunity.push(shuffled[idx++]);
    }

    // Fill opponent hands
    const allOpponentHands: Card[][] = [];
    for (let opp = 0; opp < numOpponents; opp++) {
      if (opp < opponentCards.length && opponentCards[opp].length === 2) {
        allOpponentHands.push([...opponentCards[opp]]);
      } else {
        allOpponentHands.push([shuffled[idx++], shuffled[idx++]]);
      }
    }

    // Evaluate player hand
    const playerHand = getBestHand([...playerCards, ...fullCommunity]);
    const playerHandName = HAND_NAMES[playerHand.rank];
    handBreakdown[playerHandName] = (handBreakdown[playerHandName] || 0) + 1;

    // Evaluate all opponent hands
    let playerWins = true;
    let playerTies = false;

    for (const oppHand of allOpponentHands) {
      const oppBest = getBestHand([...oppHand, ...fullCommunity]);
      const cmp = compareHands(playerHand, oppBest);
      if (cmp < 0) {
        playerWins = false;
        break;
      } else if (cmp === 0) {
        playerTies = true;
      }
    }

    if (!playerWins) {
      losses++;
    } else if (playerTies) {
      ties++;
    } else {
      wins++;
    }
  }

  return {
    win: wins / numSimulations,
    tie: ties / numSimulations,
    lose: losses / numSimulations,
    handBreakdown,
    totalSimulations: numSimulations,
  };
}

// ===== Web Worker Wrapper =====
// Since we can't use actual web workers easily, we'll run simulation in chunks
// using requestIdleCallback / setTimeout to avoid blocking the UI

export type SimulationProgress = {
  win: number;
  tie: number;
  lose: number;
  handBreakdown: Record<string, number>;
  losingHandsBreakdown: Record<string, number>;
  completed: number;
  total: number;
};

export function runSimulationAsync(
  config: SimulationConfig,
  onProgress: (progress: SimulationProgress) => void,
  onComplete: (result: SimulationResult) => void,
): () => void {
  const { numSimulations } = config;
  const chunkSize = 500;
  let completed = 0;
  let wins = 0;
  let ties = 0;
  let losses = 0;
  const handBreakdown: Record<string, number> = {};
  const losingHandsBreakdown: Record<string, number> = {};
  let cancelled = false;

  // Cards that are already dealt
  const dealtCards = new Set<Card>([
    ...config.playerCards,
    ...config.communityCards,
    ...config.opponentCards.flat(),
  ]);
  const availableDeck = createDeck().filter(c => !dealtCards.has(c));
  const communityNeeded = 5 - config.communityCards.length;

  function processChunk() {
    if (cancelled) return;

    const end = Math.min(completed + chunkSize, numSimulations);

    for (let sim = completed; sim < end; sim++) {
      const shuffled = shuffleArray(availableDeck);
      let idx = 0;

      const fullCommunity = [...config.communityCards];
      for (let i = 0; i < communityNeeded; i++) {
        fullCommunity.push(shuffled[idx++]);
      }

      const allOpponentHands: Card[][] = [];
      for (let opp = 0; opp < config.numOpponents; opp++) {
        if (opp < config.opponentCards.length && config.opponentCards[opp].length === 2) {
          allOpponentHands.push([...config.opponentCards[opp]]);
        } else {
          allOpponentHands.push([shuffled[idx++], shuffled[idx++]]);
        }
      }

      const playerHand = getBestHand([...config.playerCards, ...fullCommunity]);
      const playerHandName = HAND_NAMES[playerHand.rank];
      handBreakdown[playerHandName] = (handBreakdown[playerHandName] || 0) + 1;

      let playerWins = true;
      let playerTies = false;
      let bestWinningOppHand: string | null = null;
      let bestWinningOppRank = -1;

      for (const oppHand of allOpponentHands) {
        const oppBest = getBestHand([...oppHand, ...fullCommunity]);
        const cmp = compareHands(playerHand, oppBest);
        if (cmp < 0) {
          playerWins = false;
          // Track the best (highest) opponent hand that beat the player
          if (oppBest.rank > bestWinningOppRank) {
            bestWinningOppRank = oppBest.rank;
            bestWinningOppHand = HAND_NAMES[oppBest.rank];
          }
        } else if (cmp === 0) {
          playerTies = true;
        }
      }

      if (!playerWins) {
        losses++;
        // Record which hand beat the player
        if (bestWinningOppHand) {
          losingHandsBreakdown[bestWinningOppHand] = (losingHandsBreakdown[bestWinningOppHand] || 0) + 1;
        }
      } else if (playerTies) {
        ties++;
      } else {
        wins++;
      }
    }

    completed = end;

    onProgress({
      win: wins / completed,
      tie: ties / completed,
      lose: losses / completed,
      handBreakdown: { ...handBreakdown },
      losingHandsBreakdown: { ...losingHandsBreakdown },
      completed,
      total: numSimulations,
    });

    if (completed < numSimulations && !cancelled) {
      setTimeout(processChunk, 0);
    } else if (!cancelled) {
      onComplete({
        win: wins / numSimulations,
        tie: ties / numSimulations,
        lose: losses / numSimulations,
        handBreakdown: { ...handBreakdown },
        losingHandsBreakdown: { ...losingHandsBreakdown },
        totalSimulations: numSimulations,
      });
    }
  }

  processChunk();

  return () => { cancelled = true; };
}
