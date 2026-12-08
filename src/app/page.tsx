'use client';

import { useState, useCallback, useRef } from 'react';
import {
  type Card,
  type SimulationResult,
  SUITS,
  RANKS,
  SUIT_SYMBOLS,
  RANK_DISPLAY,
  HAND_NAMES,
  isRedSuit,
  parseCard,
  createDeck,
  runSimulationAsync,
  type SimulationProgress,
} from '@/lib/poker-engine';
import { getLearningGuide, formatOddsAgainst } from '@/lib/hand-lessons';
import { HandLesson } from '@/components/hand-lesson';
import { Button } from '@/components/ui/button';
import { Card as UICard } from '@/components/ui/card';

// ===== Card Visual Component =====
function CardVisual({
  card,
  onClick,
  isSelected,
  size = 'md',
}: {
  card?: Card;
  onClick?: () => void;
  isSelected?: boolean;
  size?: 'sm' | 'md' | 'lg';
}) {
  const sizeClasses = {
    sm: 'w-10 h-14 text-xs',
    md: 'w-14 h-20 text-sm',
    lg: 'w-16 h-[4.5rem] text-base',
  };

  if (!card) {
    return (
      <div
        className={`${sizeClasses[size]} rounded-lg border-2 border-dashed border-muted-foreground/30 flex items-center justify-center bg-muted/30 cursor-pointer hover:border-muted-foreground/60 hover:bg-muted/50 transition-all`}
        onClick={onClick}
      >
        <span className="text-muted-foreground/50 text-lg">+</span>
      </div>
    );
  }

  const { rank, suit } = parseCard(card);
  const isRed = isRedSuit(suit);

  return (
    <button
      onClick={onClick}
      className={`
        ${sizeClasses[size]} rounded-lg border-2 flex flex-col items-center justify-center font-bold transition-all
        ${isSelected
          ? 'border-yellow-400 bg-yellow-50 ring-2 ring-yellow-300 dark:bg-yellow-950/30'
          : isRed
            ? 'border-red-200 bg-white hover:border-red-400 hover:shadow-md dark:bg-zinc-900 dark:border-red-900 dark:hover:border-red-600'
            : 'border-zinc-300 bg-white hover:border-zinc-500 hover:shadow-md dark:bg-zinc-900 dark:border-zinc-700 dark:hover:border-zinc-500'
        }
        relative select-none
      `}
    >
      <span className={`leading-none ${isRed ? 'text-red-600 dark:text-red-400' : 'text-zinc-800 dark:text-zinc-200'}`}>
        {RANK_DISPLAY[rank]}
      </span>
      <span className={`leading-none ${isRed ? 'text-red-600 dark:text-red-400' : 'text-zinc-800 dark:text-zinc-200'}`}>
        {SUIT_SYMBOLS[suit]}
      </span>
    </button>
  );
}

// ===== Card Selector Grid =====
function CardSelectorGrid({
  usedCards,
  onSelect,
  selectedSlot,
}: {
  usedCards: Set<Card>;
  onSelect: (card: Card) => void;
  selectedSlot: string | null;
}) {
  const allCards = createDeck();

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between mb-1">
        <h3 className="text-sm font-semibold text-foreground/70">Select a Card</h3>
        <span className="text-xs text-muted-foreground">{52 - usedCards.size} remaining</span>
      </div>
      {SUITS.map(suit => (
        <div key={suit} className="flex gap-1">
          <span className={`w-6 flex items-center justify-center text-sm ${isRedSuit(suit) ? 'text-red-500' : 'text-zinc-600 dark:text-zinc-400'}`}>
            {SUIT_SYMBOLS[suit]}
          </span>
          {RANKS.map(rank => {
            const card = `${rank}${suit}` as Card;
            const isUsed = usedCards.has(card);
            return (
              <button
                key={card}
                disabled={isUsed || !selectedSlot}
                onClick={() => onSelect(card)}
                className={`
                  flex-1 min-w-0 h-8 rounded text-xs font-semibold transition-all
                  ${isUsed
                    ? 'bg-muted/30 text-muted-foreground/30 cursor-not-allowed line-through'
                    : selectedSlot
                      ? isRedSuit(suit)
                        ? 'bg-red-50 text-red-700 hover:bg-red-100 hover:shadow dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-950/50 cursor-pointer'
                        : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200 hover:shadow dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700 cursor-pointer'
                      : 'bg-muted/20 text-muted-foreground/40 cursor-default'
                  }
                `}
              >
                {RANK_DISPLAY[rank]}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

// ===== Slot types =====
type SlotType = 'player' | 'community' | 'opponent';

interface CardSlot {
  type: SlotType;
  index: number;
  opponentIndex?: number;
}

function slotKey(slot: CardSlot): string {
  if (slot.type === 'opponent' && slot.opponentIndex !== undefined) {
    return `opp-${slot.opponentIndex}-${slot.index}`;
  }
  return `${slot.type}-${slot.index}`;
}

// ===== Result Bar =====
function ResultBar({ label, value, color, max }: { label: string; value: number; color: string; max: number }) {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-sm">
        <span className="font-medium text-white">{label}</span>
        <span className="font-bold text-white">{(value * 100).toFixed(1)}%</span>
      </div>
      <div className="h-3 bg-muted rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-500 ease-out ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

// ===== Main Page =====
export default function Home() {
  // State
  const [playerCards, setPlayerCards] = useState<(Card | null)[]>([null, null]);
  const [communityCards, setCommunityCards] = useState<(Card | null)[]>([null, null, null, null, null]);
  const [numOpponents, setNumOpponents] = useState(1);
  const [opponentCards, setOpponentCards] = useState<(Card | null)[][]>([[null, null]]);
  const [selectedSlot, setSelectedSlot] = useState<CardSlot | null>(null);
  const [result, setResult] = useState<SimulationResult | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<SimulationProgress | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);

  // Computed: all used cards
  const getUsedCards = useCallback((): Set<Card> => {
    const used = new Set<Card>();
    for (const c of playerCards) if (c) used.add(c);
    for (const c of communityCards) if (c) used.add(c);
    for (const opp of opponentCards) for (const c of opp) if (c) used.add(c);
    return used;
  }, [playerCards, communityCards, opponentCards]);

  // Clear stale results when cards change
  const clearResults = useCallback(() => {
    if (cancelRef.current) {
      cancelRef.current();
      cancelRef.current = null;
    }
    setResult(null);
    setProgress(null);
    setIsRunning(false);
  }, []);

  // Handle card selection from grid
  const handleCardSelect = useCallback((card: Card) => {
    if (!selectedSlot) return;
    clearResults();
    const used = getUsedCards();

    // Remove card from its current slot if it exists elsewhere
    // If this card is already used somewhere else, remove it from there first
    if (used.has(card)) {
      // Check player cards
      setPlayerCards(prev => prev.map(c => c === card ? null : c));
      // Check community cards
      setCommunityCards(prev => prev.map(c => c === card ? null : c));
      // Check opponent cards
      setOpponentCards(prev => prev.map(opp => opp.map(c => c === card ? null : c)));
    }

    // Place card in selected slot
    if (selectedSlot.type === 'player') {
      setPlayerCards(prev => {
        const next = [...prev];
        next[selectedSlot.index] = card;
        return next;
      });
    } else if (selectedSlot.type === 'community') {
      setCommunityCards(prev => {
        const next = [...prev];
        next[selectedSlot.index] = card;
        return next;
      });
    } else if (selectedSlot.type === 'opponent' && selectedSlot.opponentIndex !== undefined) {
      setOpponentCards(prev => {
        const next = prev.map(o => [...o]);
        next[selectedSlot.opponentIndex!][selectedSlot.index] = card;
        return next;
      });
    }

    // Auto-advance to next empty slot of same type
    if (selectedSlot.type === 'player') {
      // After placing card at selectedSlot.index, advance to next slot if available
      if (selectedSlot.index < 1) {
        setSelectedSlot({ type: 'player', index: selectedSlot.index + 1 });
      } else {
        setSelectedSlot(null);
      }
    } else if (selectedSlot.type === 'community') {
      if (selectedSlot.index < 4) {
        setSelectedSlot({ type: 'community', index: selectedSlot.index + 1 });
      } else {
        setSelectedSlot(null);
      }
    } else {
      setSelectedSlot(null);
    }
  }, [selectedSlot, getUsedCards, clearResults]);

  // Handle slot click (to select which slot to fill)
  const handleSlotClick = useCallback((slot: CardSlot) => {
    const key1 = slotKey(slot);
    const key2 = selectedSlot ? slotKey(selectedSlot) : '';
    if (key1 === key2) {
      setSelectedSlot(null);
    } else {
      setSelectedSlot(slot);
    }
  }, [selectedSlot]);

  // Remove a card from a slot
  const handleRemoveCard = useCallback((slot: CardSlot) => {
    clearResults();
    if (slot.type === 'player') {
      setPlayerCards(prev => { const n = [...prev]; n[slot.index] = null; return n; });
    } else if (slot.type === 'community') {
      setCommunityCards(prev => { const n = [...prev]; n[slot.index] = null; return n; });
    } else if (slot.type === 'opponent' && slot.opponentIndex !== undefined) {
      setOpponentCards(prev => {
        const n = prev.map(o => [...o]);
        n[slot.opponentIndex!][slot.index] = null;
        return n;
      });
    }
    setSelectedSlot(null);
  }, [clearResults]);

  // Adjust opponent cards when count changes
  const adjustOpponentCount = useCallback((newCount: number) => {
    setNumOpponents(newCount);
    setOpponentCards(prev => {
      const next = [...prev];
      while (next.length < newCount) next.push([null, null]);
      while (next.length > newCount) next.pop();
      return next;
    });
  }, []);

  // Run simulation
  const handleCalculate = useCallback(() => {
    const pCards = playerCards.filter((c): c is Card => c !== null);
    if (pCards.length !== 2) return;

    // Cancel any previous simulation
    if (cancelRef.current) {
      cancelRef.current();
    }

    const cCards = communityCards.filter((c): c is Card => c !== null);
    const oCards = opponentCards
      .map(opp => opp.filter((c): c is Card => c !== null))
      .filter(opp => opp.length > 0);

    setIsRunning(true);
    setResult(null);
    setProgress(null);

    cancelRef.current = runSimulationAsync(
      {
        playerCards: pCards,
        communityCards: cCards,
        opponentCards: oCards,
        numOpponents,
        numSimulations: 5000,
      },
      (prog) => {
        setProgress(prog);
      },
      (res) => {
        setResult(res);
        setIsRunning(false);
        setProgress(null);
        cancelRef.current = null;
      },
    );
  }, [playerCards, communityCards, opponentCards, numOpponents]);

  // Reset all
  const handleReset = useCallback(() => {
    if (cancelRef.current) {
      cancelRef.current();
      cancelRef.current = null;
    }
    setPlayerCards([null, null]);
    setCommunityCards([null, null, null, null, null]);
    setNumOpponents(1);
    setOpponentCards([[null, null]]);
    setSelectedSlot(null);
    setResult(null);
    setIsRunning(false);
    setProgress(null);
  }, []);

  // Quick fill random hand
  const handleRandomHand = useCallback(() => {
    if (cancelRef.current) {
      cancelRef.current();
      cancelRef.current = null;
    }
    setResult(null);
    setProgress(null);
    setIsRunning(false);

    const deck = createDeck();
    const shuffled = [...deck].sort(() => Math.random() - 0.5);
    let idx = 0;

    const playerHand = [shuffled[idx++], shuffled[idx++]] as Card[];
    const communityCount = [0, 3, 4, 5][Math.floor(Math.random() * 4)] as 0 | 3 | 4 | 5;
    const communityCards = Array.from({ length: 5 }, (_, i) => {
      if (i >= communityCount) return null;
      return shuffled[idx++] as Card;
    });
    const randomOpponentCount = Math.floor(Math.random() * 5) + 1;

    setPlayerCards(playerHand);
    setCommunityCards(communityCards);
    setNumOpponents(randomOpponentCount);
    setOpponentCards(Array.from({ length: randomOpponentCount }, () => [null, null] as (Card | null)[]));
    setSelectedSlot({ type: 'community', index: 0 });
  }, []);

  const playerReady = playerCards.filter(c => c !== null).length === 2;
  const usedCards = getUsedCards();
  const knownPlayerCards = playerCards.filter((card): card is Card => card !== null);
  const knownCommunityCards = communityCards.filter((card): card is Card => card !== null);
  const learningGuide = getLearningGuide(knownPlayerCards, knownCommunityCards, usedCards);

  // Determine if a slot is currently selected
  const isSlotSelected = (slot: CardSlot) => {
    if (!selectedSlot) return false;
    return slotKey(slot) === slotKey(selectedSlot);
  };

  // Get the card for a slot
  const getCardForSlot = (slot: CardSlot): Card | null => {
    if (slot.type === 'player') return playerCards[slot.index];
    if (slot.type === 'community') return communityCards[slot.index];
    if (slot.type === 'opponent' && slot.opponentIndex !== undefined) {
      return opponentCards[slot.opponentIndex]?.[slot.index] ?? null;
    }
    return null;
  };

  // Effective result for display (use progress if running, or final result)
  const displayResult = progress ?? result;

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950 text-zinc-100">
      {/* Header */}
      <header className="border-b border-zinc-800 bg-zinc-950/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-600 flex items-center justify-center text-white font-bold text-lg">
              ♠
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Poker Odds Calculator</h1>
              <p className="text-xs text-zinc-500">Texas Hold&apos;em Equity</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRandomHand}
              className="text-zinc-400 hover:text-white"
            >
              🎲 Random
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleReset}
              className="text-zinc-400 hover:text-white"
            >
              ↺ Reset
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        {/* Your Hand */}
        <section>
          <div className="flex items-center gap-2 mb-3">
            <h2 className="text-sm font-semibold text-emerald-400 uppercase tracking-wider">Your Hand</h2>
            <span className="text-xs text-zinc-500">(select 2 cards)</span>
          </div>
          <div className="flex gap-3">
            {playerCards.map((card, i) => {
              const slot: CardSlot = { type: 'player', index: i };
              const isSelected = isSlotSelected(slot);
              return (
                <div key={i} className="relative group">
                  <div
                    onClick={() => card ? handleRemoveCard(slot) : handleSlotClick(slot)}
                    className={`
                      w-16 h-[4.5rem] rounded-xl border-2 flex flex-col items-center justify-center font-bold transition-all cursor-pointer
                      ${isSelected
                        ? 'border-emerald-400 bg-emerald-950/30 ring-2 ring-emerald-400/30'
                        : card
                          ? isRedSuit(parseCard(card!).suit)
                            ? 'border-red-400/40 bg-gradient-to-br from-red-950/40 to-zinc-900 hover:border-red-400/70'
                            : 'border-zinc-600 bg-gradient-to-br from-zinc-800 to-zinc-900 hover:border-zinc-400'
                          : 'border-dashed border-zinc-600 bg-zinc-900/50 hover:border-emerald-500/50'
                      }
                    `}
                  >
                    {card ? (
                      <>
                        <span className={`text-base leading-none ${isRedSuit(parseCard(card).suit) ? 'text-red-400' : 'text-zinc-200'}`}>
                          {RANK_DISPLAY[parseCard(card).rank]}
                        </span>
                        <span className={`text-sm leading-none ${isRedSuit(parseCard(card).suit) ? 'text-red-400' : 'text-zinc-200'}`}>
                          {SUIT_SYMBOLS[parseCard(card).suit]}
                        </span>
                      </>
                    ) : (
                      <span className="text-zinc-600 text-lg">+</span>
                    )}
                  </div>
                  {card && (
                    <button
                      onClick={() => handleRemoveCard(slot)}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-zinc-700 text-zinc-300 text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-700"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Community Cards */}
        <section>
          <div className="flex items-center gap-2 mb-3">
            <h2 className="text-sm font-semibold text-amber-400 uppercase tracking-wider">Community Cards</h2>
            <span className="text-xs text-zinc-500">(flop, turn, river)</span>
          </div>
          <div className="flex gap-2 flex-wrap">
            {communityCards.map((card, i) => {
              const slot: CardSlot = { type: 'community', index: i };
              const isSelected = isSlotSelected(slot);
              const label = i < 3 ? `F${i + 1}` : i === 3 ? 'Turn' : 'River';
              return (
                <div key={i} className="relative group">
                  <div className="text-[10px] text-zinc-600 text-center mb-0.5">{label}</div>
                  <div
                    onClick={() => card ? handleRemoveCard(slot) : handleSlotClick(slot)}
                    className={`
                      w-14 h-20 rounded-lg border-2 flex flex-col items-center justify-center font-bold transition-all cursor-pointer
                      ${isSelected
                        ? 'border-amber-400 bg-amber-950/30 ring-2 ring-amber-400/30'
                        : card
                          ? isRedSuit(parseCard(card!).suit)
                            ? 'border-red-400/40 bg-gradient-to-br from-red-950/40 to-zinc-900 hover:border-red-400/70'
                            : 'border-zinc-600 bg-gradient-to-br from-zinc-800 to-zinc-900 hover:border-zinc-400'
                          : 'border-dashed border-zinc-600 bg-zinc-900/50 hover:border-amber-500/50'
                      }
                    `}
                  >
                    {card ? (
                      <>
                        <span className={`text-sm leading-none ${isRedSuit(parseCard(card).suit) ? 'text-red-400' : 'text-zinc-200'}`}>
                          {RANK_DISPLAY[parseCard(card).rank]}
                        </span>
                        <span className={`text-xs leading-none ${isRedSuit(parseCard(card).suit) ? 'text-red-400' : 'text-zinc-200'}`}>
                          {SUIT_SYMBOLS[parseCard(card).suit]}
                        </span>
                      </>
                    ) : (
                      <span className="text-zinc-600">+</span>
                    )}
                  </div>
                  {card && (
                    <button
                      onClick={() => handleRemoveCard(slot)}
                      className="absolute -top-0.5 -right-1 w-4 h-4 rounded-full bg-zinc-700 text-zinc-300 text-[10px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-700"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Opponents */}
        <section>
          <div className="flex items-center gap-3 mb-3">
            <h2 className="text-sm font-semibold text-red-400 uppercase tracking-wider">Opponents</h2>
            <div className="flex items-center gap-2">
              <button
                onClick={() => adjustOpponentCount(Math.max(1, numOpponents - 1))}
                className="w-7 h-7 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center hover:bg-zinc-700 transition-colors"
              >
                −
              </button>
              <span className="text-sm font-mono w-6 text-center">{numOpponents}</span>
              <button
                onClick={() => adjustOpponentCount(Math.min(9, numOpponents + 1))}
                className="w-7 h-7 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 flex items-center justify-center hover:bg-zinc-700 transition-colors"
              >
                +
              </button>
            </div>
            <span className="text-xs text-zinc-500">(tap cards to set known hands)</span>
          </div>
          <div className="space-y-2">
            {opponentCards.map((opp, oppIdx) => (
              <div key={oppIdx} className="flex items-center gap-3">
                <span className="text-xs text-zinc-500 w-6">P{oppIdx + 1}</span>
                <div className="flex gap-2">
                  {opp.map((card, cardIdx) => {
                    const slot: CardSlot = { type: 'opponent', index: cardIdx, opponentIndex: oppIdx };
                    const isSelected = isSlotSelected(slot);
                    return (
                      <div key={cardIdx} className="relative group">
                        <div
                          onClick={() => card ? handleRemoveCard(slot) : handleSlotClick(slot)}
                          className={`
                            w-12 h-[4.2rem] rounded-lg border-2 flex flex-col items-center justify-center font-bold transition-all cursor-pointer
                            ${isSelected
                              ? 'border-red-400 bg-red-950/30 ring-2 ring-red-400/30'
                              : card
                                ? isRedSuit(parseCard(card!).suit)
                                  ? 'border-red-400/40 bg-gradient-to-br from-red-950/40 to-zinc-900 hover:border-red-400/70'
                                  : 'border-zinc-600 bg-gradient-to-br from-zinc-800 to-zinc-900 hover:border-zinc-400'
                                : 'border-dashed border-zinc-700 bg-zinc-900/50 hover:border-red-500/50'
                            }
                          `}
                        >
                          {card ? (
                            <>
                              <span className={`text-xs leading-none ${isRedSuit(parseCard(card).suit) ? 'text-red-400' : 'text-zinc-200'}`}>
                                {RANK_DISPLAY[parseCard(card).rank]}
                              </span>
                              <span className={`text-xs leading-none ${isRedSuit(parseCard(card).suit) ? 'text-red-400' : 'text-zinc-200'}`}>
                                {SUIT_SYMBOLS[parseCard(card).suit]}
                              </span>
                            </>
                          ) : (
                            <span className="text-zinc-700 text-sm">+</span>
                          )}
                        </div>
                        {card && (
                          <button
                            onClick={() => handleRemoveCard(slot)}
                            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-zinc-700 text-zinc-300 text-[10px] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-700"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Card Selector Grid */}
        <UICard className="p-4 bg-zinc-900/80 border-zinc-800">
          <CardSelectorGrid
            usedCards={usedCards}
            onSelect={handleCardSelect}
            selectedSlot={selectedSlot ? slotKey(selectedSlot) : null}
          />
          {!selectedSlot && (
            <p className="text-center text-zinc-600 text-sm mt-3">
              Tap an empty card slot above to start selecting
            </p>
          )}
        </UICard>

        {/* Calculate Button */}
        <div className="flex justify-center">
          <Button
            size="lg"
            disabled={!playerReady || isRunning}
            onClick={handleCalculate}
            className={`
              px-12 py-6 text-lg font-bold rounded-xl transition-all
              ${playerReady && !isRunning
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/50 hover:shadow-emerald-800/50'
                : 'bg-zinc-800 text-zinc-500'
              }
            `}
          >
            {isRunning
              ? `Simulating... ${progress ? Math.round(progress.completed / progress.total * 100) : 0}%`
              : playerReady
                ? '♠ Calculate Odds'
                : 'Select Your 2 Cards'
            }
          </Button>
        </div>

        {/* Results */}
        {displayResult && (
          <UICard className="p-6 bg-zinc-900/80 border-zinc-800 space-y-5">
            <div className="text-center mb-2">
              <h2 className="text-lg font-bold text-white">Equity Results</h2>
              {isRunning && progress && (
                <p className="text-xs text-zinc-500">{progress.completed.toLocaleString()} / {progress.total.toLocaleString()} simulations</p>
              )}
              {!isRunning && result && (
                <p className="text-xs text-zinc-500">Based on {result.totalSimulations.toLocaleString()} simulations</p>
              )}
            </div>

            {/* Big equity number */}
            <div className="text-center">
              <div className="text-5xl font-black text-emerald-400">
                {(displayResult.win * 100).toFixed(1)}%
              </div>
              <div className="text-sm text-zinc-500 mt-1">Win Probability</div>
              <div className="text-[11px] text-zinc-500 mt-1">
                {((displayResult.win + displayResult.tie / 2) * 100).toFixed(1)}% pot share counting ties as half a win
              </div>
            </div>

            {/* Win / Tie / Lose bars */}
            <div className="space-y-3">
              <ResultBar label="Win" value={displayResult.win} color="bg-emerald-500" max={1} />
              <ResultBar label="Tie" value={displayResult.tie} color="bg-amber-500" max={1} />
              <ResultBar label="Lose" value={displayResult.lose} color="bg-red-500" max={1} />
            </div>

            {/* Learning guide */}
            {!isRunning && result && (
              <HandLesson
                guide={learningGuide}
                result={result}
                numOpponents={numOpponents}
                playerCards={knownPlayerCards}
                communityCards={knownCommunityCards}
                opponentHands={opponentCards}
              />
            )}

            {/* Hand Breakdown */}
            {!isRunning && result && (
              <div>
                <h3 className="text-sm font-semibold text-zinc-400 mb-2">Your Hand Distribution</h3>
                <div className="space-y-1.5">
                  {Object.entries(result.handBreakdown)
                    .sort(([, a], [, b]) => b - a)
                    .map(([hand, count]) => {
                      const pct = (count / result.totalSimulations) * 100;
                      if (pct < 0.1) return null;
                      return (
                        <div key={hand} className="flex items-center gap-3">
                          <span className="text-xs text-zinc-500 w-28 text-right shrink-0">{hand}</span>
                          <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-emerald-600/60 rounded-full transition-all duration-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs text-zinc-400 w-14 text-right">{pct.toFixed(1)}%</span>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Hands That Beat You */}
            {!isRunning && result && result.losingHandsBreakdown && (() => {
              const totalLosses = Object.values(result.losingHandsBreakdown).reduce((a, b) => a + b, 0);
              if (totalLosses === 0) return null;
              // Compute player's current best hand name from the most common hand in breakdown
              const playerBestHand = Object.entries(result.handBreakdown)
                .sort(([, a], [, b]) => b - a)[0]?.[0] ?? 'Unknown';
              // Hand rank order for sorting (highest first)
              const handRankOrder: Record<string, number> = {};
              (Object.values(HAND_NAMES) as string[]).forEach((name, i) => { handRankOrder[name] = i; });
              return (
                <div className="pt-2 border-t border-zinc-800">
                  <h3 className="text-sm font-semibold text-red-400 mb-2 flex items-center gap-2">
                    <span>Hands That Beat You</span>
                    <span className="text-xs text-zinc-500 font-normal">when you lose with {playerBestHand}</span>
                  </h3>
                  <div className="space-y-1.5">
                    {Object.entries(result.losingHandsBreakdown)
                      .sort(([a], [b]) => (handRankOrder[b] ?? 0) - (handRankOrder[a] ?? 0))
                      .map(([hand, count]) => {
                        const pct = (count / totalLosses) * 100;
                        const lossPct = (count / result.totalSimulations) * 100;
                        if (pct < 0.1) return null;
                        return (
                          <div key={hand} className="flex items-center gap-3">
                            <span className="text-xs text-zinc-400 w-28 text-right shrink-0 font-medium">{hand}</span>
                            <div className="flex-1 h-2 bg-zinc-800 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-red-500/70 rounded-full transition-all duration-500"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-xs text-zinc-500 w-20 text-right shrink-0">
                              <span className="text-red-400">{pct.toFixed(1)}%</span>
                              <span className="text-zinc-600 ml-1">({lossPct.toFixed(1)}%)</span>
                            </span>
                          </div>
                        );
                      })}
                  </div>
                  <p className="text-[10px] text-zinc-600 mt-2">
                    % of losses caused by each hand &middot; (overall % of all simulations in parentheses)
                  </p>
                </div>
              );
            })()}

            {/* Quick odds reference */}
            {!isRunning && result && (
              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-zinc-800">
                <div className="text-center">
                  <div className="text-xs text-zinc-500">Outright Win</div>
                  <div className="text-sm font-bold text-emerald-400">
                    {(displayResult.win * 100).toFixed(1)}%
                  </div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-zinc-500">Pot Share</div>
                  <div className="text-sm font-bold text-sky-400">
                    {((displayResult.win + displayResult.tie / 2) * 100).toFixed(1)}%
                  </div>
                  <div className="text-[10px] text-zinc-600">win + ½ tie</div>
                </div>
                <div className="text-center">
                  <div className="text-xs text-zinc-500">Odds Against</div>
                  <div className="text-sm font-bold text-red-400">
                    {displayResult.lose > 0 && displayResult.win > 0
                      ? formatOddsAgainst(displayResult.lose / displayResult.win)
                      : '—'}
                  </div>
                  <div className="text-[10px] text-zinc-600">lose ÷ win</div>
                </div>
              </div>
            )}
          </UICard>
        )}

        {/* Info Footer */}
        <div className="text-center text-xs text-zinc-600 py-4">
          Headline equity uses a 5,000-deal Monte Carlo simulation. The Learn panel solves every deal exactly when the spot is small enough.
        </div>
      </main>
    </div>
  );
}
