import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Moon,
  Sparkles,
  Copy,
  AlertTriangle,
  Volume2,
  VolumeX,
  User,
  Check,
  Calendar as CalendarIcon,
} from 'lucide-react';
import Starfield from '@/components/Starfield';
import TarotCardView from '@/components/TarotCardView';
import useAmbientBgm from '@/hooks/useAmbientBgm';
import { tarotCards, type TarotCard } from '@/data/tarotCards';
import { readers, type Reader } from '@/data/readers';
import {
  getTarotReading,
  getSajuReading,
  type DrawnCard,
} from '@/services/gemini';
import type { SajuInput, SajuGender, SajuCalendar } from '@/data/sajuTypes';

type Stage = 'question' | 'shuffle' | 'select' | 'loading' | 'result' | 'saju-result';

interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
  today_fortune_fact?: string;
}

interface StructuredFortuneResult {
  hook_text: string;
  full_reading: FortuneFullReading;
}

const SLOT_LABELS = ['첫 번째 카드', '두 번째 카드', '세 번째 카드'] as const;
const MAX_PICKS = 3;
const TOTAL_SHOWN = Math.min(78, tarotCards.length);
const CARDS_PER_ROW = 8;
const AD_DURATION_SEC = 15;

function formatReaderGreeting(selectedReader: Reader): string {
  const raw = selectedReader.greeting ?? '';
  if (selectedReader.id === 'kai' || selectedReader.name === '카이') {
    return raw.replace('답을 알고 있습니다.', '답을 알고 있습니다.\n');
  }
  return raw;
}

function pickRandomCards(count: number): DrawnCard[] {
  const pool = [...tarotCards];
  const picked: DrawnCard[] = [];
  const limit = Math.min(count, pool.length);

  for (let i = 0; i < limit; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    const card = pool.splice(idx, 1)[0];
    if (card) {
      picked.push({ card, reversed: Math.random() < 0.4 });
    }
  }
  return picked;
}

function getCardBriefInfo(card: TarotCard | undefined, reversed: boolean) {
  if (!card) {
    return {
      keywords: '',
      meaning: '새로운 흐름과 내면의 신호가 교차하는 시점입니다.',
    };
  }
  const directionData = reversed ? card.reversed : card.upright;
  const rawKeywords = directionData?.keywords ?? [];
  const keywords = Array.isArray(rawKeywords)
    ? rawKeywords.slice(0, 3).join(' · ')
    : '';
  const meaning =
    directionData?.meaning ||
    '새로운 흐름과 내면의 신호가 교차하는 시점입니다.';

  return { keywords, meaning };
}

function parseFortunePayload(raw: unknown): StructuredFortuneResult {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (
      typeof obj.hook_text === 'string' &&
      obj.full_reading &&
      typeof obj.full_reading === 'object'
    ) {
      const fr = obj.full_reading as Record<string, unknown>;
      return {
        hook_text: obj.hook_text,
        full_reading: {
          inner_conflict: String(fr.inner_conflict ?? ''),
          flow_and_warning: String(fr.flow_and_warning ?? ''),
          action_advice: String(fr.action_advice ?? ''),
          today_fortune_fact:
            typeof fr.today_fortune_fact === 'string' ? fr.today_fortune_fact : '',
        },
      };
    }
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed.hook_text === 'string' && parsed.full_reading) {
        return parseFortunePayload(parsed);
      }
    } catch {
      // 일반 문자열 폴백
    }

    const firstSentence = trimmed.split(/(?<=[.!?다요])\s+/)[0] || trimmed;
    return {
      hook_text: firstSentence,
      full_reading: {
        inner_conflict: trimmed,
        flow_and_warning: trimmed,
        action_advice: trimmed,
        today_fortune_fact: '',
      },
    };
  }

  return {
    hook_text: '겉으로 드러낸 말과 속마음의 결이 이미 어긋나 있습니다.',
    full_reading: {
      inner_conflict: '',
      flow_and_warning: '',
      action_advice: '',
      today_fortune_fact: '',
    },
  };
}

export default function App() {
  const [stage, setStage] = useState<Stage>('question');
  const [question, setQuestion] = useState('');

  // 사주 입력 상태 (질문 입력란 위쪽에 배치)
  const [sajuName, setSajuName] = useState('');
  const [sajuGender, setSajuGender] = useState<SajuGender>('male');
  const [sajuCalendar, setSajuCalendar] = useState<SajuCalendar>('solar');
  const [sajuYear, setSajuYear] = useState('1995');
  const [sajuMonth, setSajuMonth] = useState('5');
  const [sajuDay, setSajuDay] = useState('15');
  const [sajuHour, setSajuHour] = useState('모름');

  const [deck, setDeck] = useState<DrawnCard[]>([]);
  const [picked, setPicked] = useState<number[]>([]);
  const [revealingIndex, setRevealingIndex] = useState<number | null>(null);
  const [revealFlipped, setRevealFlipped] = useState(false);

  // 타로 결과 + 상세풀이 15초 광고 상태
  const [fortuneResult, setFortuneResult] = useState<StructuredFortuneResult | null>(null);
  const [isAdPlaying, setIsAdPlaying] = useState(false);
  const [adSecondsLeft, setAdSecondsLeft] = useState(AD_DURATION_SEC);
  const [isFullReadingOpen, setIsFullReadingOpen] = useState(false);

  // 결과 화면 -> 사주풀이 팝업 / 15초 광고 / 사주풀이 결과 상태
  const [showSajuAdPrompt, setShowSajuAdPrompt] = useState(false);
  const [isSajuAdPlaying, setIsSajuAdPlaying] = useState(false);
  const [sajuAdSecondsLeft, setSajuAdSecondsLeft] = useState(AD_DURATION_SEC);
  const [sajuAdFinished, setSajuAdFinished] = useState(false);
  const [sajuResult, setSajuResult] = useState<StructuredFortuneResult | null>(null);
  const [isSajuApiLoading, setIsSajuApiLoading] = useState(false);

  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [reader, setReader] = useState<Reader>(readers[0]);
  const bgm = useAmbientBgm();

  const detailAdTimerRef = useRef<number | null>(null);
  const sajuAdTimerRef = useRef<number | null>(null);
  const autoSubmittedPickRef = useRef(false);

  const apiKey = 'server-managed';

  const clearDetailAdTimer = useCallback(() => {
    if (detailAdTimerRef.current !== null) {
      window.clearInterval(detailAdTimerRef.current);
      detailAdTimerRef.current = null;
    }
  }, []);

  const clearSajuAdTimer = useCallback(() => {
    if (sajuAdTimerRef.current !== null) {
      window.clearInterval(sajuAdTimerRef.current);
      sajuAdTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearDetailAdTimer();
      clearSajuAdTimer();
    };
  }, [clearDetailAdTimer, clearSajuAdTimer]);

  useEffect(() => {
    if (sajuAdFinished && sajuResult && !isSajuApiLoading) {
      setIsSajuAdPlaying(false);
      setShowSajuAdPrompt(false);
      setStage('saju-result');
    }
  }, [sajuAdFinished, sajuResult, isSajuApiLoading]);

  const buildSajuPayload = useCallback((): SajuInput | undefined => {
    const y = parseInt(sajuYear, 10);
    const m = parseInt(sajuMonth, 10);
    const d = parseInt(sajuDay, 10);
    if (!y || !m || !d) return undefined;

    return {
      name: sajuName.trim() || '내담자',
      gender: sajuGender,
      calendar: sajuCalendar,
      birthYear: y,
      birthMonth: m,
      birthDay: d,
      birthHour: sajuHour === '모름' ? undefined : parseInt(sajuHour, 10),
    };
  }, [sajuName, sajuGender, sajuCalendar, sajuYear, sajuMonth, sajuDay, sajuHour]);

  const deckRows = useMemo(() => {
    const rows: Array<{ item: DrawnCard; idx: number }[]> = [];
    for (let i = 0; i < deck.length; i += CARDS_PER_ROW) {
      rows.push(
        deck.slice(i, i + CARDS_PER_ROW).map((item, offset) => ({
          item,
          idx: i + offset,
        }))
      );
    }
    return rows;
  }, [deck]);

  const revealedCards = useMemo(
    () =>
      picked
        .map((cardIdx, posIdx) => {
          const drawn = deck[cardIdx];
          if (!drawn || !drawn.card) return null;
          return {
            ...drawn,
            position: SLOT_LABELS[posIdx] ?? `${posIdx + 1}번째 카드`,
          };
        })
        .filter((item): item is DrawnCard & { position: string } => Boolean(item)),
    [deck, picked]
  );

  const revealingItem = useMemo(() => {
    if (revealingIndex === null) return null;
    const drawn = deck[revealingIndex];
    if (!drawn || !drawn.card) return null;
    const brief = getCardBriefInfo(drawn.card, drawn.reversed);
    return {
      ...drawn,
      position: SLOT_LABELS[picked.length] ?? `${picked.length + 1}번째 카드`,
      keywords: brief.keywords,
      meaning: brief.meaning,
    };
  }, [revealingIndex, deck, picked.length]);

  const fullReadingText = useMemo(() => {
    if (!fortuneResult) return '';
    const { inner_conflict, flow_and_warning, action_advice } = fortuneResult.full_reading;
    return [
      inner_conflict ? `[내면 갈등 및 기질·카드 충돌]\n${inner_conflict}` : '',
      flow_and_warning ? `[상황 흐름 및 현실적 경고]\n${flow_and_warning}` : '',
      action_advice ? `[당장 취할 현실적 대처]\n${action_advice}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }, [fortuneResult]);

  const sajuFullReadingText = useMemo(() => {
    if (!sajuResult) return '';
    const { inner_conflict, flow_and_warning, action_advice, today_fortune_fact } =
      sajuResult.full_reading;
    return [
      sajuResult.hook_text ? `[사주 본원 핵심]\n${sajuResult.hook_text}` : '',
      inner_conflict ? `[타고난 사주 기질과 원국 구조]\n${inner_conflict}` : '',
      flow_and_warning ? `[인생 대운·세운 흐름과 주의점]\n${flow_and_warning}` : '',
      action_advice ? `[기질을 살리는 현실적 대처]\n${action_advice}` : '',
      today_fortune_fact ? `[오늘의 운세 (질문 팩트 체크)]\n${today_fortune_fact}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }, [sajuResult]);

  const goHome = useCallback(() => {
    clearDetailAdTimer();
    clearSajuAdTimer();
    autoSubmittedPickRef.current = false;
    setStage('question');
    setQuestion('');
    setDeck([]);
    setPicked([]);
    setRevealingIndex(null);
    setRevealFlipped(false);
    setFortuneResult(null);
    setIsAdPlaying(false);
    setAdSecondsLeft(AD_DURATION_SEC);
    setIsFullReadingOpen(false);
    setShowSajuAdPrompt(false);
    setIsSajuAdPlaying(false);
    setSajuAdSecondsLeft(AD_DURATION_SEC);
    setSajuAdFinished(false);
    setSajuResult(null);
    setIsSajuApiLoading(false);
    setError('');
  }, [clearDetailAdTimer, clearSajuAdTimer]);

  const beginShuffle = useCallback(() => {
    if (!question.trim()) return;
    const y = parseInt(sajuYear, 10);
    const m = parseInt(sajuMonth, 10);
    const d = parseInt(sajuDay, 10);
    if (!y || !m || !d) {
      setError('사주 기반 타로 풀이를 위해 생년월일(연·월·일)을 입력해 주세요.');
      return;
    }

    try {
      bgm.start();
    } catch {
      // 무시
    }
    clearDetailAdTimer();
    clearSajuAdTimer();
    autoSubmittedPickRef.current = false;
    setStage('shuffle');
    setDeck(pickRandomCards(TOTAL_SHOWN));
    setPicked([]);
    setRevealingIndex(null);
    setRevealFlipped(false);
    setFortuneResult(null);
    setIsAdPlaying(false);
    setAdSecondsLeft(AD_DURATION_SEC);
    setIsFullReadingOpen(false);
    setShowSajuAdPrompt(false);
    setIsSajuAdPlaying(false);
    setSajuAdSecondsLeft(AD_DURATION_SEC);
    setSajuAdFinished(false);
    setSajuResult(null);
    setIsSajuApiLoading(false);
    setError('');
    setTimeout(() => setStage('select'), 1600);
  }, [question, sajuYear, sajuMonth, sajuDay, bgm, clearDetailAdTimer, clearSajuAdTimer]);

  const pickCard = (index: number) => {
    if (
      stage !== 'select' ||
      revealingIndex !== null ||
      picked.includes(index) ||
      picked.length >= MAX_PICKS ||
      !deck[index]
    ) {
      return;
    }

    setRevealFlipped(false);
    setRevealingIndex(index);

    requestAnimationFrame(() => {
      setTimeout(() => {
        setRevealFlipped(true);
      }, 100);
    });
  };

  const showReading = useCallback(
    async (explicitPicked?: number[]) => {
      const targetIndices = explicitPicked ?? picked;
      if (targetIndices.length < MAX_PICKS) return;

      const drawn = targetIndices
        .slice(0, MAX_PICKS)
        .map((cardIdx) => deck[cardIdx])
        .filter((item): item is DrawnCard => Boolean(item && item.card));

      if (drawn.length < MAX_PICKS) return;

      clearDetailAdTimer();
      clearSajuAdTimer();
      setStage('loading');
      setError('');
      setIsAdPlaying(false);
      setAdSecondsLeft(AD_DURATION_SEC);
      setIsFullReadingOpen(false);
      setShowSajuAdPrompt(false);
      setIsSajuAdPlaying(false);
      setSajuAdFinished(false);

      try {
        const saju = buildSajuPayload();

        const responseData = await (getTarotReading as unknown as (
          params: Record<string, unknown>,
          key: string
        ) => Promise<unknown>)(
          {
            question: question.trim(),
            cards: drawn,
            saju,
            reader,
          },
          apiKey
        );

        setFortuneResult(parseFortunePayload(responseData));
        setStage('result');
      } catch (err) {
        autoSubmittedPickRef.current = false;
        setError(err instanceof Error ? err.message : '알 수 없는 오류가 발생했어요.');
        setStage('select');
      }
    },
    [
      picked,
      deck,
      clearDetailAdTimer,
      clearSajuAdTimer,
      buildSajuPayload,
      question,
      reader,
    ]
  );

  // 카드 3장 선택이 완료되면 팝업을 닫고 즉시 다음 단계(loading -> result)로 이동
  const handlePopupClick = () => {
    if (!revealFlipped || revealingIndex === null) return;

    const targetIdx = revealingIndex;
    const nextPicked = picked.includes(targetIdx) ? picked : [...picked, targetIdx];

    setRevealingIndex(null);
    setRevealFlipped(false);
    setPicked(nextPicked);

    if (nextPicked.length >= MAX_PICKS && !autoSubmittedPickRef.current) {
      autoSubmittedPickRef.current = true;
      void showReading(nextPicked);
    }
  };

  const handleOpenFullReadingWithAd = () => {
    if (!fortuneResult || isAdPlaying || isFullReadingOpen) return;

    clearDetailAdTimer();
    setIsAdPlaying(true);
    setAdSecondsLeft(AD_DURATION_SEC);

    detailAdTimerRef.current = window.setInterval(() => {
      setAdSecondsLeft((prev) => {
        if (prev <= 1) {
          clearDetailAdTimer();
          setIsAdPlaying(false);
          setIsFullReadingOpen(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

  const handleClickSajuButton = () => {
    if (isSajuAdPlaying) return;
    setError('');
    setShowSajuAdPrompt(true);
  };

  const handleCloseSajuPopup = () => {
    if (isSajuAdPlaying) return;
    setShowSajuAdPrompt(false);
  };

  const handleProceedSajuWithAd = async () => {
    const saju = buildSajuPayload();
    if (!saju) {
      setError('사주 풀이를 위해 생년월일(연·월·일)을 입력해 주세요.');
      return;
    }

    setError('');
    clearSajuAdTimer();
    setSajuAdFinished(false);
    setIsSajuAdPlaying(true);
    setSajuAdSecondsLeft(AD_DURATION_SEC);

    sajuAdTimerRef.current = window.setInterval(() => {
      setSajuAdSecondsLeft((prev) => {
        if (prev <= 1) {
          clearSajuAdTimer();
          setSajuAdFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    if (sajuResult) {
      return;
    }

    setIsSajuApiLoading(true);
    try {
      const trimmedQuestion = question.trim();
      const responseData = await (getSajuReading as unknown as (
        input: SajuInput & {
          readingMode: 'fundamental_saju_with_today_fact';
          todayQuestion?: string;
        },
        r: Reader,
        key: string
      ) => Promise<unknown>)(
        {
          ...saju,
          readingMode: 'fundamental_saju_with_today_fact',
          todayQuestion: trimmedQuestion || undefined,
        },
        reader,
        apiKey
      );

      const parsed = parseFortunePayload(responseData);
      const fallbackFact = trimmedQuestion
        ? `"${trimmedQuestion}" 사안에 대해서는 감정적 기대보다 현재 주어진 조건과 사실관계를 냉정하게 구분해 판단하는 것이 핵심입니다.`
        : '오늘 하루는 급하게 결론을 내리기보다 확인된 사실 위주로 움직이는 것이 유리합니다.';

      setSajuResult({
        ...parsed,
        full_reading: {
          ...parsed.full_reading,
          today_fortune_fact:
            parsed.full_reading.today_fortune_fact?.trim() || fallbackFact,
        },
      });
    } catch (err) {
      clearSajuAdTimer();
      setIsSajuAdPlaying(false);
      setSajuAdFinished(false);
      setError(err instanceof Error ? err.message : '사주 풀이 중 오류가 발생했어요.');
    } finally {
      setIsSajuApiLoading(false);
    }
  };

  const copyResult = async () => {
    const isSajuStage = stage === 'saju-result';
    const shareBody = isSajuStage
      ? sajuFullReadingText
      : isFullReadingOpen
        ? `${fortuneResult?.hook_text ?? ''}\n\n${fullReadingText}`.trim()
        : (fortuneResult?.hook_text ?? '');

    const payload = isSajuStage
      ? `[밤하늘 사주 풀이 - ${reader.name} 상담가]\n성함: ${sajuName || '내담자'}\n생년월일: ${sajuYear}-${sajuMonth}-${sajuDay} (${sajuCalendar === 'lunar' ? '음력' : '양력'})\n\n${shareBody}`
      : `[밤하늘 타로 상담 - ${reader.name} 점술가]\n고민: ${question}\n카드: ${revealedCards
          .map((c) => `${c.position} - ${c.card.nameKo}(${c.reversed ? '역방향' : '정방향'})`)
          .join(', ')}\n\n${shareBody}`;

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(payload);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = payload;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('복사에 실패했어요. 텍스트를 직접 선택해 주세요.');
    }
  };

  const selectHeader = (title: string, subtitle?: React.ReactNode) => (
    <div className="flex flex-col items-center text-center mb-1 animate-fade-in">
      <div className="w-12 h-12 rounded-full overflow-hidden border border-gold-400/60 shadow-md mb-1.5 mx-auto">
        <img src={reader.image} alt={reader.name} className="w-full h-full object-cover" />
      </div>
      <p className="text-[11px] text-gold-400 font-serif tracking-widest">{reader.nameEn}</p>
      <h2 className="font-serif text-base sm:text-xl font-bold text-gold-200 mt-0.5">{title}</h2>
      {subtitle && <div className="mt-0.5 text-xs text-mystic-300/80">{subtitle}</div>}
    </div>
  );

  const lunaReader = readers[0];
  const kaiReader = readers[1] ?? readers[0];

  return (
    <div className="starfield-bg min-h-screen min-h-dvh text-mystic-300 font-sans relative overflow-x-hidden flex flex-col">
      <Starfield />

      {/* 헤더 */}
      <header className="relative z-10 flex items-center justify-between px-4 pt-3 sm:px-6 sm:pt-5 w-full max-w-lg mx-auto shrink-0">
        <div className="flex items-center gap-2 cursor-pointer" onClick={goHome}>
          <Moon className="w-5 h-5 text-gold-400" />
          <span className="font-serif font-bold text-gold-200 text-sm sm:text-base">
            밤하늘 타로 상담소
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              try {
                bgm.toggle();
              } catch {
                // 무시
              }
            }}
            className="p-2 rounded-full border border-gold-500/30 text-gold-400 hover:bg-gold-500/10 transition-colors"
            aria-label={bgm.playing ? '배경음악 끄기' : '배경음악 켜기'}
          >
            {bgm.playing ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="relative z-10 w-full max-w-lg mx-auto px-4 sm:px-6 flex-1 pb-10">
        {/* 1단계: 점술가 선택 + 사주 입력폼(질문 입력란 위) + 고민 입력 */}
        {stage === 'question' && (
          <section className="mt-4 animate-fade-in-up">
            <div className="relative w-full aspect-[1024/560] overflow-hidden rounded-2xl border border-gold-500/35 mb-4 shadow-xl shadow-black/40">
              <img
                src={reader.image}
                alt={`${reader.name} 점술가`}
                className="absolute inset-0 w-full h-full object-cover object-center transition-all duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-night-950/35 via-night-950/15 to-night-950/85" />

              {/* 점술가 선택 버튼: 상단 왼쪽(루나) / 상단 오른쪽(카이) */}
              {lunaReader && (
                <button
                  type="button"
                  onClick={() => setReader(lunaReader)}
                  className={`absolute top-3 left-3 z-10 rounded-full px-4 py-1.5 text-xs font-serif font-bold transition-all border backdrop-blur-sm ${
                    reader.id === lunaReader.id
                      ? 'border-gold-400 bg-gold-500/30 text-white shadow-sm shadow-gold-500/20'
                      : 'border-white/35 bg-night-950/55 text-white/85 hover:border-gold-400/70 hover:text-white'
                  }`}
                >
                  {lunaReader.name}
                </button>
              )}

              {kaiReader && (
                <button
                  type="button"
                  onClick={() => setReader(kaiReader)}
                  className={`absolute top-3 right-3 z-10 rounded-full px-4 py-1.5 text-xs font-serif font-bold transition-all border backdrop-blur-sm ${
                    reader.id === kaiReader.id
                      ? 'border-gold-400 bg-gold-500/30 text-white shadow-sm shadow-gold-500/20'
                      : 'border-white/35 bg-night-950/55 text-white/85 hover:border-gold-400/70 hover:text-white'
                  }`}
                >
                  {kaiReader.name}
                </button>
              )}

              {/* 문구: 이미지 영역 하단 가운데 배치 */}
              <div className="absolute bottom-3 inset-x-0 z-10 flex justify-center px-4 text-center pointer-events-none">
                <p className="text-xs sm:text-sm text-white leading-relaxed max-w-sm mx-auto whitespace-pre-line drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
                  &ldquo;{formatReaderGreeting(reader)}&rdquo;
                </p>
              </div>
            </div>

            <div className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-3 space-y-3">
              {/* 사주 입력폼: 기존 고민 입력란 위쪽에 배치 */}
              <div className="rounded-xl bg-night-800/80 border border-gold-500/25 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gold-400 font-serif">사주 정보 (해석 기준)</span>
                  <span className="text-[10px] text-mystic-300/60">기질·흐름 대조</span>
                </div>

                <div>
                  <div className="relative flex items-center">
                    <User className="w-3.5 h-3.5 text-gold-400/60 absolute left-2.5" />
                    <input
                      type="text"
                      value={sajuName}
                      onChange={(e) => setSajuName(e.target.value)}
                      placeholder="성함 또는 닉네임 (선택)"
                      className="w-full rounded-lg bg-night-900 border border-gold-500/20 pl-8 pr-2.5 py-1.5 text-xs text-gold-100 placeholder:text-mystic-300/40 focus:outline-none focus:border-gold-400"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="grid grid-cols-2 gap-1 bg-night-900 p-0.5 rounded-lg border border-gold-500/20">
                    <button
                      type="button"
                      onClick={() => setSajuGender('male')}
                      className={`py-1 text-[11px] font-serif rounded-md transition-colors ${
                        sajuGender === 'male'
                          ? 'bg-gold-500 text-night-950 font-bold'
                          : 'text-mystic-300'
                      }`}
                    >
                      남성
                    </button>
                    <button
                      type="button"
                      onClick={() => setSajuGender('female')}
                      className={`py-1 text-[11px] font-serif rounded-md transition-colors ${
                        sajuGender === 'female'
                          ? 'bg-gold-500 text-night-950 font-bold'
                          : 'text-mystic-300'
                      }`}
                    >
                      여성
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1 bg-night-900 p-0.5 rounded-lg border border-gold-500/20">
                    <button
                      type="button"
                      onClick={() => setSajuCalendar('solar')}
                      className={`py-1 text-[11px] font-serif rounded-md transition-colors ${
                        sajuCalendar === 'solar'
                          ? 'bg-gold-500 text-night-950 font-bold'
                          : 'text-mystic-300'
                      }`}
                    >
                      양력
                    </button>
                    <button
                      type="button"
                      onClick={() => setSajuCalendar('lunar')}
                      className={`py-1 text-[11px] font-serif rounded-md transition-colors ${
                        sajuCalendar === 'lunar'
                          ? 'bg-gold-500 text-night-950 font-bold'
                          : 'text-mystic-300'
                      }`}
                    >
                      음력
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="number"
                    value={sajuYear}
                    onChange={(e) => setSajuYear(e.target.value)}
                    placeholder="년도 (예: 1995)"
                    className="rounded-lg bg-night-900 border border-gold-500/20 px-2 py-1.5 text-xs text-gold-100 text-center focus:outline-none focus:border-gold-400"
                  />
                  <input
                    type="number"
                    value={sajuMonth}
                    onChange={(e) => setSajuMonth(e.target.value)}
                    placeholder="월"
                    className="rounded-lg bg-night-900 border border-gold-500/20 px-2 py-1.5 text-xs text-gold-100 text-center focus:outline-none focus:border-gold-400"
                  />
                  <input
                    type="number"
                    value={sajuDay}
                    onChange={(e) => setSajuDay(e.target.value)}
                    placeholder="일"
                    className="rounded-lg bg-night-900 border border-gold-500/20 px-2 py-1.5 text-xs text-gold-100 text-center focus:outline-none focus:border-gold-400"
                  />
                </div>

                <select
                  value={sajuHour}
                  onChange={(e) => setSajuHour(e.target.value)}
                  className="w-full rounded-lg bg-night-900 border border-gold-500/20 px-2.5 py-1.5 text-xs text-gold-100 focus:outline-none focus:border-gold-400"
                >
                  <option value="모름">태어난 시간: 시간 모름 (또는 무관)</option>
                  <option value="0">자시 (23:30 ~ 01:29)</option>
                  <option value="2">축시 (01:30 ~ 03:29)</option>
                  <option value="4">인시 (03:30 ~ 05:29)</option>
                  <option value="6">묘시 (05:30 ~ 07:29)</option>
                  <option value="8">진시 (07:30 ~ 09:29)</option>
                  <option value="10">사시 (09:30 ~ 11:29)</option>
                  <option value="12">오시 (11:30 ~ 13:29)</option>
                  <option value="14">미시 (13:30 ~ 15:29)</option>
                  <option value="16">신시 (15:30 ~ 17:29)</option>
                  <option value="18">유시 (17:30 ~ 19:29)</option>
                  <option value="20">술시 (19:30 ~ 21:29)</option>
                  <option value="22">해시 (21:30 ~ 23:29)</option>
                </select>
              </div>

              {/* 기존 타로 고민 입력란 */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs text-gold-400 font-serif">
                    오늘의 고민
                  </label>
                  <span className="text-[10px] text-mystic-300/50">{question.length}/500</span>
                </div>
                <textarea
                  value={question}
                  onChange={(e) => {
                    setQuestion(e.target.value);
                    if (!sajuName && e.target.value.trim()) {
                      setSajuName(e.target.value.trim().slice(0, 10));
                    }
                  }}
                  placeholder="예: 요즘 연애운이 궁금해요. 좋은 인연이 있을까요?"
                  rows={2}
                  maxLength={500}
                  className="w-full resize-none rounded-xl bg-night-800 border border-gold-500/25 px-3 py-2 text-xs sm:text-sm text-gold-100 placeholder:text-mystic-300/40 leading-snug focus:outline-none focus:border-gold-400 transition-colors"
                />
              </div>

              <div className="flex items-center justify-between gap-1.5 overflow-x-auto">
                {['연애운', '직업운', '재물운', '오늘의 운세'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setQuestion(`${tag}이 궁금해요. 앞으로 어떻게 될까요?`)}
                    className="flex-1 whitespace-nowrap rounded-full border border-mystic-500/40 bg-mystic-500/10 px-2 py-1 text-[11px] text-mystic-300 hover:border-gold-400 hover:text-gold-300 transition-colors"
                  >
                    {tag}
                  </button>
                ))}
              </div>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                onClick={beginShuffle}
                disabled={!question.trim()}
                className="w-full flex items-center justify-center gap-1.5 rounded-xl py-3 text-xs sm:text-sm font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg shadow-gold-500/20 disabled:opacity-40 disabled:shadow-none hover:brightness-110 transition-all active:scale-[0.98]"
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                타로카드로 확인하기
              </button>
            </div>
          </section>
        )}

        {/* 셔플 중 */}
        {stage === 'shuffle' && (
          <section className="mt-20 sm:mt-28 flex flex-col items-center animate-fade-in">
            <div className="flex gap-2 mb-8">
              {[0, 1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="w-14 sm:w-16 aspect-[270/450] rounded-lg border border-gold-500/40 bg-night-900 overflow-hidden animate-shuffle"
                  style={{ animationDelay: `${i * 0.1}s` }}
                >
                  <img
                    src="/images/card-back.png"
                    alt="카드 뒷면"
                    className="w-full h-full object-cover"
                  />
                </div>
              ))}
            </div>
            <p className="font-serif text-gold-300 text-sm animate-pulse">
              카드를 준비하고 있어요...
            </p>
          </section>
        )}

        {/* 2단계: 한 줄 8장 동일 크기 일정 간격 겹침 배열 + 세로 스크롤 카드 선택 */}
        {stage === 'select' && (
          <section className="flex flex-col gap-4 w-full pt-2 animate-fade-in-up">
            <div>
              {selectHeader(
                `${reader.name}가 세 장의 카드를 기다립니다`,
                <p>
                  원하는 카드를 눌러 선택하세요 ({picked.length}/{MAX_PICKS}장 선택됨)
                </p>
              )}

              <div className="mt-2.5 grid grid-cols-3 gap-2.5">
                {SLOT_LABELS.map((slotName, i) => {
                  const selectedIdx = picked[i];
                  const selectedDrawn =
                    selectedIdx !== undefined ? deck[selectedIdx] : undefined;

                  return (
                    <div
                      key={slotName}
                      className={`rounded-xl border p-2 flex flex-col items-center justify-between transition-all ${
                        selectedDrawn
                          ? 'border-gold-400/80 bg-gold-500/15 text-gold-200 shadow-sm shadow-gold-500/10'
                          : 'border-dashed border-gold-500/35 bg-night-900/50 text-mystic-300/60'
                      }`}
                    >
                      <span className="text-[10px] font-serif font-bold text-gold-300 mb-1">
                        {slotName}
                      </span>

                      {selectedDrawn ? (
                        <div className="w-12 sm:w-14 aspect-[270/450] relative">
                          <TarotCardView
                            card={selectedDrawn.card}
                            reversed={selectedDrawn.reversed}
                            revealed
                            selected
                            index={i}
                            fit="cover"
                          />
                        </div>
                      ) : (
                        <div className="w-12 sm:w-14 aspect-[270/450] rounded-lg border border-gold-500/20 bg-night-950/60 flex items-center justify-center">
                          <span className="text-[10px] text-mystic-300/40">
                            {i + 1}번째
                          </span>
                        </div>
                      )}

                      <span className="mt-1 text-[10px] font-medium truncate max-w-full">
                        {selectedDrawn
                          ? `${selectedDrawn.card.nameKo} (${selectedDrawn.reversed ? '역' : '정'})`
                          : '카드 대기'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* 한 줄 8장씩 동일 크기로 일정 간격 겹쳐 배치하는 세로 스크롤 덱 */}
            <div className="rounded-2xl gold-border bg-night-900/65 backdrop-blur-sm p-3">
              <div className="flex items-center justify-between mb-2.5 px-0.5">
                <span className="text-xs font-serif text-gold-300">
                  카드 덱 ({TOTAL_SHOWN}장 · 한 줄 {CARDS_PER_ROW}장)
                </span>
                <span className="text-[11px] text-mystic-300/65">
                  위아래 스크롤로 선택
                </span>
              </div>

              <div className="max-h-[56vh] overflow-y-auto px-1 py-1.5 space-y-2.5">
                {deckRows.map((row, rowIdx) => (
                  <div
                    key={`deck-row-${rowIdx}`}
                    className="flex items-center justify-center w-full"
                  >
                    {row.map(({ item, idx }, colIdx) => {
                      const isPicked = picked.includes(idx);
                      const isDisabled =
                        revealingIndex !== null || (!isPicked && picked.length >= MAX_PICKS);

                      return (
                        <button
                          key={`${item.card.id}-${idx}`}
                          type="button"
                          disabled={isDisabled || isPicked}
                          onClick={() => pickCard(idx)}
                          aria-label={`${idx + 1}번째 카드 선택`}
                          style={colIdx > 0 ? { marginLeft: '-10px' } : undefined}
                          className={`relative w-11 sm:w-12 aspect-[270/450] shrink-0 rounded-md overflow-hidden border transition-all focus:outline-none ${
                            isPicked
                              ? 'border-gold-400 opacity-45 z-10 ring-2 ring-gold-400/70'
                              : isDisabled
                                ? 'border-gold-500/20 opacity-50'
                                : 'border-gold-500/45 hover:border-gold-300 hover:-translate-y-1 hover:z-20 active:scale-95 shadow-md'
                          }`}
                        >
                          <img
                            src="/images/card-back.png"
                            alt={`타로 카드 ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* 카드 개별 선택 시 자동 뒤집힘 및 터치 유도 창 */}
        {revealingIndex !== null && revealingItem && (
          <div
            onClick={handlePopupClick}
            className="fixed inset-0 z-50 flex items-center justify-center bg-night-950/85 backdrop-blur-md p-4 animate-fade-in cursor-pointer"
          >
            <div
              className="w-full max-w-xs rounded-2xl gold-border bg-night-900 p-4 text-center shadow-2xl animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-xs text-gold-400 font-serif mb-0.5">
                {revealingItem.position}
              </p>
              <h3 className="text-base font-bold font-serif text-gold-200 mb-2.5">
                선택하신 카드
              </h3>

              <div
                onClick={handlePopupClick}
                className="w-[216px] mx-auto mb-3 aspect-[270/450] cursor-pointer shadow-2xl relative"
              >
                <TarotCardView
                  card={revealingItem.card}
                  reversed={revealingItem.reversed}
                  revealed={revealFlipped}
                  fit="cover"
                />
              </div>

              {revealFlipped ? (
                <div className="space-y-2 animate-fade-in" onClick={handlePopupClick}>
                  <div>
                    <p className="text-sm font-serif font-bold text-gold-200">
                      {revealingItem.card.nameKo}
                      {revealingItem.reversed ? ' (역방향)' : ' (정방향)'}
                    </p>
                    <p className="mt-1 text-xs text-mystic-300/80 leading-relaxed px-1">
                      {revealingItem.meaning}
                    </p>
                  </div>

                  <p className="text-xs text-gold-400 animate-pulse pt-1 font-serif font-bold">
                    {picked.length + 1 >= MAX_PICKS
                      ? '✨ 터치하면 바로 풀이가 시작됩니다 ✨'
                      : '✨ 화면을 터치해주세요 ✨'}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-mystic-300/60 animate-pulse py-2 font-serif">
                  카드를 확인하는 중...
                </p>
              )}
            </div>
          </div>
        )}

        {/* 로딩 */}
        {stage === 'loading' && (
          <section className="mt-8 flex flex-col items-center animate-fade-in">
            <div className="relative w-16 h-16 mb-4">
              <div className="absolute inset-0 rounded-full border-2 border-gold-500/20" />
              <div className="absolute inset-0 rounded-full border-t-2 border-gold-400 animate-spin" />
              <Sparkles
                className="absolute inset-0 m-auto w-7 h-7 text-gold-300 animate-pulse"
                strokeWidth={1.2}
              />
            </div>
            <p className="font-serif text-gold-300 text-base animate-pulse">
              사주 기질과 카드의 흐름을 읽고 있습니다...
            </p>
          </section>
        )}

        {/* 결과 화면 */}
        {stage === 'result' && (
          <section className="mt-6 animate-fade-in-up space-y-4">
            <div className="text-center mb-4">
              <h2 className="font-serif text-xl sm:text-2xl font-bold gold-text">
                {reader.name}가 전하는 이야기
              </h2>
              <p className="mt-1.5 text-xs text-mystic-300/70 leading-relaxed">
                &ldquo;{question.trim()}&rdquo;
              </p>
            </div>

            {!isFullReadingOpen ? (
              <div className="grid grid-cols-3 gap-2 w-full mb-2">
                {revealedCards.map((drawn, i) => (
                  <div key={i} className="w-full aspect-[270/450] relative">
                    <TarotCardView
                      card={drawn.card}
                      reversed={drawn.reversed}
                      revealed
                      label={drawn.position}
                      index={i}
                      fit="cover"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex justify-center gap-3 mb-2">
                {revealedCards.map((drawn, i) => (
                  <div key={i} className="w-24 sm:w-28 aspect-[270/450] relative">
                    <TarotCardView
                      card={drawn.card}
                      reversed={drawn.reversed}
                      revealed
                      label={drawn.position}
                      index={i}
                      fit="cover"
                    />
                  </div>
                ))}
              </div>
            )}

            {fortuneResult?.hook_text && (
              <article className="rounded-2xl gold-border bg-night-900/85 backdrop-blur-sm p-4 sm:p-5">
                <p className="text-[11px] font-serif text-gold-400 mb-1.5">핵심 통찰</p>
                <p className="text-sm sm:text-base text-gold-100 font-serif font-bold leading-relaxed">
                  {fortuneResult.hook_text}
                </p>
              </article>
            )}

            {/* 상세풀이 전용 15초 광고 */}
            {!isFullReadingOpen ? (
              <div className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-4 sm:p-5 text-center space-y-4">
                <p className="text-sm sm:text-base text-gold-100 font-serif leading-relaxed whitespace-pre-line">
                  {'상세 풀이를 진행하는 동안\n15초 광고가 노출됩니다\n상세 풀이를 확인하시겠습니까?'}
                </p>
                {!isAdPlaying ? (
                  <button
                    type="button"
                    onClick={handleOpenFullReadingWithAd}
                    className="w-full rounded-xl py-3 text-xs sm:text-sm font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg shadow-gold-500/20 hover:brightness-110 transition-all"
                  >
                    {`${reader.name}의 상세 풀이 보기`}
                  </button>
                ) : (
                  <div className="w-full rounded-xl border border-gold-400/50 bg-night-800 py-3 text-xs font-bold text-gold-300">
                    상세풀이 광고 재생 중... {adSecondsLeft}초 남았습니다
                  </div>
                )}
              </div>
            ) : (
              fortuneResult && (
                <>
                  <article className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-5 sm:p-6 space-y-5">
                    <div>
                      <h3 className="text-xs font-serif font-bold text-gold-300 mb-1.5">
                        내면 갈등과 기질·카드 충돌
                      </h3>
                      <p className="text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                        {fortuneResult.full_reading.inner_conflict}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-xs font-serif font-bold text-gold-300 mb-1.5">
                        상황 흐름과 현실적 경고
                      </h3>
                      <p className="text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                        {fortuneResult.full_reading.flow_and_warning}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-xs font-serif font-bold text-gold-300 mb-1.5">
                        지금 당장 취할 현실적 대처
                      </h3>
                      <p className="text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                        {fortuneResult.full_reading.action_advice}
                      </p>
                    </div>
                  </article>

                  {error && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                      <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  {/* 결과복사 - 사주풀이 - 새로운 질문하기 */}
                  <div className="grid grid-cols-3 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={copyResult}
                      className="flex items-center justify-center gap-1 rounded-xl py-3 text-xs font-bold border border-gold-500/40 bg-night-800 text-gold-300 hover:bg-gold-500/10 transition-all"
                    >
                      {copied ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0" />
                          복사완료
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          결과복사
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleClickSajuButton}
                      className="flex items-center justify-center gap-1 rounded-xl py-3 text-xs font-bold border border-gold-400/60 bg-gold-500/15 text-gold-200 hover:bg-gold-500/25 transition-all"
                    >
                      <CalendarIcon className="w-3.5 h-3.5 shrink-0" />
                      사주풀이
                    </button>

                    <button
                      type="button"
                      onClick={goHome}
                      className="flex items-center justify-center rounded-xl py-3 text-xs font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg hover:brightness-110 transition-all"
                    >
                      새로운 질문하기
                    </button>
                  </div>
                </>
              )
            )}
          </section>
        )}

        {/* 사주풀이 중앙 팝업 메뉴 */}
        {showSajuAdPrompt && (
          <div
            onClick={handleCloseSajuPopup}
            className="fixed inset-0 z-50 flex items-center justify-center bg-night-950/85 backdrop-blur-md p-4 animate-fade-in"
          >
            <div
              className="w-full max-w-sm rounded-2xl gold-border bg-night-900 p-5 text-center shadow-2xl space-y-4 animate-scale-up"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-xs font-serif text-gold-400 tracking-wider">근본 사주 풀이</p>
              <p className="text-sm text-gold-100 font-serif leading-relaxed">
                사주 풀이를 진행하는 동안 15초 광고가 노출됩니다 사주 풀이를 확인하시겠습니까?
              </p>

              {!isSajuAdPlaying ? (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleProceedSajuWithAd}
                    className="rounded-xl py-2.5 text-xs font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg hover:brightness-110 transition-all"
                  >
                    진행하기
                  </button>
                  <button
                    type="button"
                    onClick={handleCloseSajuPopup}
                    className="rounded-xl py-2.5 text-xs font-bold border border-gold-500/35 bg-night-800 text-mystic-300 hover:bg-night-700 transition-all"
                  >
                    취소
                  </button>
                </div>
              ) : (
                <div className="w-full rounded-xl border border-gold-400/50 bg-night-800 py-3 text-xs font-bold text-gold-300">
                  {sajuAdSecondsLeft > 0
                    ? `사주 풀이 진행 중... 15초 광고 노출 (${sajuAdSecondsLeft}초)`
                    : '사주 풀이 결과를 마무리하는 중입니다...'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 15초 광고 후 이동하는 사주풀이 결과 화면 */}
        {stage === 'saju-result' && sajuResult && (
          <section className="mt-6 animate-fade-in-up space-y-4">
            <div className="text-center mb-4">
              <h2 className="font-serif text-xl sm:text-2xl font-bold gold-text">
                {reader.name}가 풀이한 사주 명식
              </h2>
              <p className="mt-1.5 text-xs text-mystic-300/75">
                {sajuName || '내담자'} · {sajuYear}년 {sajuMonth}월 {sajuDay}일 (
                {sajuCalendar === 'lunar' ? '음력' : '양력'})
              </p>
            </div>

            {sajuResult.hook_text && (
              <article className="rounded-2xl gold-border bg-night-900/85 backdrop-blur-sm p-4 sm:p-5">
                <p className="text-[11px] font-serif text-gold-400 mb-1.5">사주 본원 핵심</p>
                <p className="text-sm sm:text-base text-gold-100 font-serif font-bold leading-relaxed">
                  {sajuResult.hook_text}
                </p>
              </article>
            )}

            <article className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-5 sm:p-6 space-y-5">
              <div>
                <h3 className="text-xs font-serif font-bold text-gold-300 mb-1.5">
                  타고난 사주 기질과 원국 구조
                </h3>
                <p className="text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                  {sajuResult.full_reading.inner_conflict}
                </p>
              </div>

              <div>
                <h3 className="text-xs font-serif font-bold text-gold-300 mb-1.5">
                  인생 대운·세운 흐름과 주의점
                </h3>
                <p className="text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                  {sajuResult.full_reading.flow_and_warning}
                </p>
              </div>

              <div>
                <h3 className="text-xs font-serif font-bold text-gold-300 mb-1.5">
                  기질을 살리는 현실적 대처
                </h3>
                <p className="text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                  {sajuResult.full_reading.action_advice}
                </p>
              </div>

              {sajuResult.full_reading.today_fortune_fact && (
                <div className="pt-4 border-t border-gold-500/25">
                  <h3 className="text-xs font-serif font-bold text-gold-400 mb-1.5">
                    오늘의 운세 (질문 팩트 체크)
                  </h3>
                  <p className="text-sm text-gold-100/95 leading-[1.7] font-serif whitespace-pre-wrap">
                    {sajuResult.full_reading.today_fortune_fact}
                  </p>
                </div>
              )}
            </article>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={copyResult}
                className="flex items-center justify-center gap-1 rounded-xl py-3 text-xs font-bold border border-gold-500/40 bg-night-800 text-gold-300 hover:bg-gold-500/10 transition-all"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    복사완료
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    결과복사
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setStage('result')}
                className="flex items-center justify-center rounded-xl py-3 text-xs font-bold border border-gold-400/60 bg-gold-500/15 text-gold-200 hover:bg-gold-500/25 transition-all"
              >
                타로결과 보기
              </button>

              <button
                type="button"
                onClick={goHome}
                className="flex items-center justify-center rounded-xl py-3 text-xs font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg hover:brightness-110 transition-all"
              >
                새로운 질문하기
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
