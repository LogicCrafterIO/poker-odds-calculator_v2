// Lesson helpers: turn a hand + simulation result into teachable maths.

import {
  type Card,
  type HandRank,
  type Rank,
  type Suit,
  HAND_NAMES,
  RANK_DISPLAY,
  SUIT_SYMBOLS,
  createDeck,
  getBestHand,
  parseCard,
} from './poker-engine';

export type DrawEstimate = {
  kind: 'flush' | 'straight';
  label: string;
  outs: number;
  detail: string;
  /** The exact unseen cards that complete this draw. */
  cards: Card[];
};

export type StartingHandRead = {
  label: string;
  isPair: boolean;
  isSuited: boolean;
  improvementLabel: string;
  flopOuts: number;
  flopChance: number;
  riverChance: number;
  /** Chance of flopping at least a flush draw (suited hands only). */
  flushDrawChance: number | null;
};

export type LearningGuide = {
  street: string;
  cardsToCome: number;
  unseenCards: number;
  unseenDeck: Card[];
  draws: DrawEstimate[];
  combinedOuts: number;
  overlapOuts: number;
  cleanOuts: number;
  dirtyOuts: Card[];
  boardPaired: boolean;
  madeHandName: string | null;
  holeCardInsight: string;
  startingHand: StartingHandRead | null;
};

const STREET_BY_COMMUNITY: Record<number, string> = {
  0: 'Preflop',
  3: 'Flop',
  4: 'Turn',
  5: 'River',
};

export function getStreet(communityCount: number): string {
  return STREET_BY_COMMUNITY[communityCount] ?? 'Partial board';
}

/** Chance of hitting at least `outs` cards in `draws` unseen slots. */
export function chanceAtLeastOne(outs: number, unseenCards: number, draws: number): number {
  if (outs <= 0 || unseenCards <= 0 || draws <= 0) return 0;
  const outsInDeck = Math.min(outs, unseenCards);
  let missAll = 1;
  for (let i = 0; i < draws; i++) {
    missAll *= (unseenCards - outsInDeck - i) / (unseenCards - i);
  }
  return 1 - missAll;
}

/** Exact chance of improving with `outs` over one or two cards to come. */
export function chanceToHit(outs: number, unseenCards: number, cardsToCome: number): number {
  if (outs <= 0 || unseenCards <= 0 || cardsToCome <= 0) return 0;
  return chanceAtLeastOne(outs, unseenCards, Math.min(cardsToCome, 2));
}

function nCk(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) {
    result = (result * (n - k + i)) / i;
  }
  return Math.round(result);
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

function buildStraightDraw(
  playerCards: Card[],
  communityCards: Card[],
  unseenDeck: Card[],
): DrawEstimate | null {
  const visible = [...playerCards, ...communityCards];
  const current = getBestHand(visible);
  if (current.rank >= 4) return null; // already has a straight or better

  // A card that only makes a flush is not a straight out; a straight flush is.
  const cards = unseenDeck.filter(card => {
    const { rank } = getBestHand([...visible, card]);
    return rank === 4 || rank === 8 || rank === 9;
  });
  if (cards.length === 0) return null;

  const ranks = unique(cards.map(card => parseCard(card).rank)).sort((a, b) => a - b);
  const label = cards.length >= 12
    ? 'Twelve-out straight draw'
    : cards.length === 8
      ? 'Open-ended / double-gutshot draw'
      : cards.length === 4
        ? 'Gutshot straight draw'
        : 'Straight draw';

  return {
    kind: 'straight',
    label,
    outs: cards.length,
    detail: `${ranks.map(rank => RANK_DISPLAY[rank]).join(' or ')} completes a straight.`,
    cards,
  };
}

function buildFlushDraw(
  playerCards: Card[],
  communityCards: Card[],
  unseenDeck: Card[],
): DrawEstimate | null {
  const visible = [...playerCards, ...communityCards];
  // A flush is only an out if it improves on the current best hand. With a
  // full house or quads already made, chasing a flush would be a downgrade.
  if (getBestHand(visible).rank >= 5) return null;

  const suitCounts = new Map<Suit, number>();
  for (const card of visible) {
    const { suit } = parseCard(card);
    suitCounts.set(suit, (suitCounts.get(suit) ?? 0) + 1);
  }

  for (const [suit, count] of suitCounts) {
    if (count !== 4) continue;
    // Four of a suit that are all on the board is not *your* draw.
    if (!playerCards.some(card => parseCard(card).suit === suit)) continue;
    const cards = unseenDeck.filter(card => parseCard(card).suit === suit);
    if (cards.length === 0) continue;
    return {
      kind: 'flush',
      label: 'Flush draw',
      outs: cards.length,
      detail: `Any remaining ${SUIT_SYMBOLS[suit]} makes your flush.`,
      cards,
    };
  }
  return null;
}

function buildStartingHand(
  playerCards: Card[],
  unseenDeck: Card[],
  unseenCards: number,
): StartingHandRead | null {
  if (playerCards.length !== 2) return null;
  const [first, second] = playerCards.map(parseCard);
  const isPair = first.rank === second.rank;
  const isSuited = first.suit === second.suit;
  const gap = Math.abs(first.rank - second.rank);
  const playerRanks = unique([first.rank, second.rank]);

  // Cards that pair one of the hole cards (or make a set from a pocket pair).
  const flopOuts = unseenDeck.filter(card => playerRanks.includes(parseCard(card).rank)).length;
  const flopChance = chanceAtLeastOne(flopOuts, unseenCards, 3);
  const riverChance = chanceAtLeastOne(flopOuts, unseenCards, 5);

  let flushDrawChance: number | null = null;
  if (isSuited) {
    const suitedLeft = unseenDeck.filter(card => parseCard(card).suit === first.suit).length;
    const offSuitLeft = unseenCards - suitedLeft;
    const threeCardFlops = nCk(unseenCards, 3);
    if (threeCardFlops > 0) {
      // Exactly 2 suited = draw; 3 suited = flopped flush. Both are useful.
      flushDrawChance = (nCk(suitedLeft, 2) * offSuitLeft + nCk(suitedLeft, 3)) / threeCardFlops;
    }
  }

  const label = isPair
    ? 'Pocket pair'
    : first.rank >= 10 && second.rank >= 10
      ? isSuited
        ? 'Suited broadway'
        : 'Offsuit broadway'
      : isSuited
        ? gap === 1
          ? 'Suited connectors'
          : 'Suited hand'
        : gap === 1
          ? 'Connectors'
          : 'Offsuit hand';

  return {
    label,
    isPair,
    isSuited,
    improvementLabel: isPair ? 'Flopping a set' : 'Pairing a hole card on the flop',
    flopOuts,
    flopChance,
    riverChance,
    flushDrawChance,
  };
}

export function getLearningGuide(
  playerCards: Card[],
  communityCards: Card[],
  knownCards: Set<Card>,
): LearningGuide {
  const unseenDeck = createDeck().filter(card => !knownCards.has(card));
  const unseenCards = unseenDeck.length;
  const street = getStreet(communityCards.length);
  const cardsToCome = Math.max(0, 5 - communityCards.length);

  const draws: DrawEstimate[] = [];
  if (communityCards.length >= 3 && communityCards.length < 5) {
    const flush = buildFlushDraw(playerCards, communityCards, unseenDeck);
    const straight = buildStraightDraw(playerCards, communityCards, unseenDeck);
    if (flush) draws.push(flush);
    if (straight) draws.push(straight);
  }

  const flushDraw = draws.find(draw => draw.kind === 'flush');
  const straightDraw = draws.find(draw => draw.kind === 'straight');
  const overlapOuts = flushDraw && straightDraw
    ? straightDraw.cards.filter(card => flushDraw.cards.includes(card)).length
    : 0;
  const combinedOuts = draws.reduce((total, draw) => total + draw.outs, 0) - overlapOuts;

  // A straight out of a suit the board already has three of can complete an
  // opponent's flush. Flush outs of our own draw are excluded — they are the
  // hand we are chasing, not a dirty out.
  const boardRanks = communityCards.map(card => parseCard(card).rank);
  const boardSuitCounts = new Map<Suit, number>();
  for (const card of communityCards) {
    const { suit } = parseCard(card);
    boardSuitCounts.set(suit, (boardSuitCounts.get(suit) ?? 0) + 1);
  }
  const dangerousSuits = new Set(
    [...boardSuitCounts.entries()].filter(([, count]) => count >= 3).map(([suit]) => suit),
  );
  const boardPaired = new Set(boardRanks).size < boardRanks.length;
  const dirtyOuts = straightDraw
    ? straightDraw.cards.filter(card => {
      const { suit } = parseCard(card);
      return dangerousSuits.has(suit) && !flushDraw?.cards.includes(card);
    })
    : [];
  const cleanOuts = Math.max(0, combinedOuts - dirtyOuts.length);

  const madeHandName = communityCards.length >= 3
    ? HAND_NAMES[getBestHand([...playerCards, ...communityCards]).rank]
    : null;

  const playerRanks = unique(playerCards.map(card => parseCard(card).rank));
  const pairingOuts = unseenDeck.filter(card => playerRanks.includes(parseCard(card).rank)).length;
  let holeCardInsight = '';

  if (communityCards.length === 0) {
    holeCardInsight = '';
  } else if (cardsToCome === 0) {
    holeCardInsight = 'All five community cards are out, so your hand is fixed. The percentages above are now about which opponents you beat, not about drawing out.';
  } else if (playerCards.length === 2 && playerRanks.length === 1) {
    holeCardInsight = pairingOuts > 0
      ? `Your pocket pair has ${pairingOuts} unseen card${pairingOuts === 1 ? '' : 's'} that make a set: ${pairingOuts}/${unseenCards} = ${((pairingOuts / unseenCards) * 100).toFixed(1)}% on the next card. A set is strong, but a board card can still fill a straight or flush.`
      : 'Your pocket pair has no cards left to make a set; improve by pairing the board or by the board pairing.';
  } else {
    holeCardInsight = pairingOuts > 0
      ? `${pairingOuts} unseen cards pair one of your hole cards. Pairing is an improvement, not automatically a win, so it should not be counted as a clean out.`
      : 'No unseen card pairs your hole cards; your hand has to improve through the board.';
  }

  return {
    street,
    cardsToCome,
    unseenCards,
    unseenDeck,
    draws,
    combinedOuts,
    overlapOuts,
    cleanOuts,
    dirtyOuts,
    boardPaired,
    madeHandName,
    holeCardInsight,
    startingHand: communityCards.length === 0
      ? buildStartingHand(playerCards, unseenDeck, unseenCards)
      : null,
  };
}

export type EquityRead = {
  win: number;
  tie: number;
  lose: number;
  splitEquity: number;
  oddsAgainst: number | null;
  baseline: number;
  /** Max call, as a fraction of the current pot, that breaks even. */
  maxCallPotFraction: number | null;
};

export function readEquity(
  result: { win: number; tie: number; lose: number },
  numOpponents: number,
): EquityRead {
  const splitEquity = result.win + result.tie / 2;
  const baseline = 1 / (Math.max(1, numOpponents) + 1);
  // Facing a bet of C into a pot P (before the bet), break-even needs
  // C / (P + 2C) equity. Solving for C gives C/P = equity / (1 - 2 * equity).
  const maxCallPotFraction = splitEquity > 0 && splitEquity < 0.5
    ? splitEquity / (1 - 2 * splitEquity)
    : null;
  return {
    win: result.win,
    tie: result.tie,
    lose: result.lose,
    splitEquity,
    oddsAgainst: result.win > 0 ? result.lose / result.win : null,
    baseline,
    maxCallPotFraction,
  };
}

export function formatOddsAgainst(oddsAgainst: number | null): string {
  if (oddsAgainst === null) return '—';
  if (oddsAgainst === 0) return '0 : 1';
  if (oddsAgainst >= 1) return `${oddsAgainst.toFixed(2)} : 1`;
  return `1 : ${(1 / oddsAgainst).toFixed(2)}`;
}

export function percent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

/**
 * Common bet sizes (as a fraction of the pot before the bet) and the equity
 * needed to call. A bet of fP must be called with fP to win P + fP, so the
 * break-even share is fP / (P + 2fP) = f / (1 + 2f).
 */
export const POT_ODDS_REFERENCE: { label: string; fraction: number; breakEven: number }[] = [
  { label: '⅓ pot', fraction: 1 / 3, breakEven: (1 / 3) / (5 / 3) },
  { label: '½ pot', fraction: 0.5, breakEven: 0.5 / 2 },
  { label: '⅔ pot', fraction: 2 / 3, breakEven: (2 / 3) / (7 / 3) },
  { label: 'full pot', fraction: 1, breakEven: 1 / 3 },
  { label: '2× pot', fraction: 2, breakEven: 2 / 5 },
];

export { RANK_DISPLAY, SUIT_SYMBOLS };
