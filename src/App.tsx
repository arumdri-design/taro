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
const AD_DURATION_SEC = 15;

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
            <div className="relative w-full aspect-square overflow-hidden rounded-2xl border border-gold-500/35 mb-4 shadow-xl shadow-black/40">
              <img
                src={reader.image}
                alt={`${reader.name} 점술가`}
                className="absolute inset-0 w-full h-full object-cover object-center transition-all duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-b from-transparent via-night-950/20 to-night-950/80" />

              <div className="relative z-10 flex flex-col justify-end h-full p-4 text-center">
                <p className="mb-3 text-xs sm:text-sm text-white leading-relaxed max-w-xs mx-auto drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
                  &ldquo;{reader.greeting}&rdquo;
                </p>

                <div className="flex items-center justify-center gap-2 pb-1">
                  {readers.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setReader(r)}
                      className={`rounded-full px-4 py-1.5 text-xs font-serif font-bold transition-all border backdrop-blur-sm ${
                        reader.id === r.id
                          ? 'border-gold-400 bg-gold-500/30 text-white shadow-sm shadow-gold-500/20'
                          : 'border-white/35 bg-night-950/55 text-white/85 hover:border-gold-400/70 hover:text-white'
                      }`}
                    >
                      {r.name}
                    </button>
                  ))}
                </div>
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
                    setQuestion(e.
