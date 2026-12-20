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
  Menu,
  X,
  Home,
  Smartphone,
  ShieldCheck,
  FileText,
  Download,
  ExternalLink,
} from 'lucide-react';
import Starfield from '@/components/Starfield';
import TarotCardView from '@/components/TarotCardView';
import useAmbientBgm from '@/hooks/useAmbientBgm';
import { useRewardedAdGate } from '@/hooks/useRewardedAdGate';
import { tarotCards, type TarotCard } from '@/data/tarotCards';
import { readers, type Reader } from '@/data/readers';
import {
  getTarotReading,
  getSajuReading,
  type DrawnCard,
} from '@/services/gemini';
import type { SajuInput, SajuGender, SajuCalendar } from '@/data/sajuTypes';

type Stage = 'question' | 'shuffle' | 'select' | 'loading' | 'result' | 'saju-result';
type InfoModalType = 'app-download' | 'privacy' | 'terms' | null;

interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
  today_fortune_fact?: string;
}

interface StructuredFortuneResult {
  hook_text: string;
  mbti_estimate?: string;
  mbti_rationale?: string;
  mbti_twist?: string;
  full_reading: FortuneFullReading;
}

interface PersistedSessionState {
  stage: Stage;
  question: string;
  sajuName: string;
  sajuGender: SajuGender;
  sajuCalendar: SajuCalendar;
  sajuYear: string;
  sajuMonth: string;
  sajuDay: string;
  sajuHour: string;
  sajuSignature?: string;
  deckIds: Array<{ cardId: string; reversed: boolean }>;
  picked: number[];
  fortuneResult: StructuredFortuneResult | null;
  isFullReadingOpen: boolean;
  sajuResult: StructuredFortuneResult | null;
  sajuQuestion?: string;
  isSajuFullReadingOpen: boolean;
  readerId: string;
}

const APP_TITLE = '운명 AI 타로 상담소';
const SESSION_STORAGE_KEY = 'fate_ai_tarot_session_v1';
const SLOT_LABELS = ['첫 번째 카드', '두 번째 카드', '세 번째 카드'] as const;
const MAX_PICKS = 3;
const TOTAL_SHOWN = Math.min(78, tarotCards.length);
const CARDS_PER_ROW = 8;

const APK_DOWNLOAD_URL = '/downloads/fate-ai-tarot.apk';
const PLAY_STORE_URL = 'https://play.google.com/store';
const MBTI_REGEX = /\b(IN|EN|IS|ES)(TJ|TP|FJ|FP)\b/i;

function getCurrentKoreaYear(): number {
  if (typeof Intl === 'undefined') return 2026;
  try {
    const parts = new Intl.DateTimeFormat('ko-KR', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
    }).formatToParts(new Date());
    const yearStr = parts.find((p) => p.type === 'year')?.value ?? '2026';
    return Number(yearStr.replace(/\D/g, '')) || 2026;
  } catch {
    return 2026;
  }
}

function buildSajuSignature(
  calendar: SajuCalendar,
  year: string,
  month: string,
  day: string,
  hour: string
): string {
  return [calendar, year.trim(), month.trim(), day.trim(), hour.trim()].join('|');
}

function sanitizeCoreAnswerText(text: unknown): string {
  if (typeof text !== 'string') return '';
  let result = text.trim();
  const prefixPattern =
    /^(?:["'“‘\[]*\s*)?(?:[^\n:：,]{1,40}에\s*대한\s*)?(?:질문(?:에\s*대한)?\s*)?(?:핵심\s*풀이|핵심풀이|오늘의\s*운세|결론(?:은)?)\s*(?:[:：]|,|\s+[-–—])\s*/i;

  for (let i = 0; i < 3; i++) {
    const next = result.replace(prefixPattern, '').trim();
    if (next === result) break;
    result = next;
  }

  return result;
}

function sanitizePastYearLead(text: unknown, currentYear = getCurrentKoreaYear()): string {
  if (typeof text !== 'string') return '';
  const leadRegex =
    /(?:^|(?<=[.!?]\s*)|\n)(?:지난\s*)?(?:19\d\d|20\d\d)년(?:\s*(?:에는|엔|부터|까지|상반기|하반기|초|중반|말|전후))?(?:[,:\s]+|$)/g;

  const cleaned = text.replace(leadRegex, (match, offset: number) => {
    const yearMatch = match.match(/(19\d\d|20\d\d)/);
    const year = yearMatch ? Number(yearMatch[1]) : currentYear;
    if (year >= currentYear) return match;
    if (offset === 0) return '';
    return match.endsWith('\n') ? '\n' : ' ';
  });

  return cleaned
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function detectStandaloneAppEnvironment(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandaloneDisplay =
    window.matchMedia?.('(display-mode: standalone)').matches || nav.standalone === true;
  const ua = nav.userAgent || '';
  const isNativeWrapper = Boolean(
    (window as Window & { ReactNativeWebView?: unknown; AndroidBridge?: unknown })
      .ReactNativeWebView ||
      (window as Window & { AndroidBridge?: unknown }).AndroidBridge ||
      /\bwv\b/.test(ua)
  );
  return Boolean(isStandaloneDisplay || isNativeWrapper);
}

function formatReaderGreeting(selectedReader: Reader): string {
  const raw = selectedReader.greeting ?? '';
  if (selectedReader.id === 'luna' || selectedReader.name === '루나') {
    return raw.replace('저에게 들려주었어요.', '저에게 들려주었어요.\n');
  }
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
      meaning: '조건과 흐름이 교차하는 시점입니다.',
    };
  }
  const directionData = reversed ? card.reversed : card.upright;
  const rawKeywords = directionData?.keywords ?? [];
  const keywords = Array.isArray(rawKeywords)
    ? rawKeywords.slice(0, 3).join(' · ')
    : '';
  const meaning =
    directionData?.meaning ||
    '조건과 흐름이 교차하는 시점입니다.';

  return { keywords, meaning };
}

function normalizeMbtiCode(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = raw.toUpperCase().match(MBTI_REGEX);
  return match ? match[0].toUpperCase() : undefined;
}

function parseFortunePayload(raw: unknown, questionText = ''): StructuredFortuneResult {
  const currentYear = getCurrentKoreaYear();
  const q = questionText.trim();
  const fallbackHook = q
    ? `"${q}"에서 지금 먼저 봐야 할 건 현재 판세와 앞으로의 분기점입니다. 상세 풀이에서 숨은 변수와 실제 귀결을 확인하세요.`
    : '현재 판세와 앞으로의 분기점이 맞물려 있습니다. 상세 풀이에서 결정적 변수를 확인하세요.';

  if (typeof raw === 'string') {
    const cleaned = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    try {
      return parseFortunePayload(JSON.parse(cleaned), q);
    } catch {
      const mbtiFromText = normalizeMbtiCode(cleaned);
      const safeText = sanitizePastYearLead(cleaned, currentYear);
      return {
        hook_text: fallbackHook,
        mbti_estimate: mbtiFromText,
        full_reading: {
          inner_conflict: safeText,
          flow_and_warning: safeText,
          action_advice: safeText,
          today_fortune_fact: '',
        },
      };
    }
  }

  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const nested =
      (obj.data && typeof obj.data === 'object'
        ? (obj.data as Record<string, unknown>)
        : obj.result && typeof obj.result === 'object'
          ? (obj.result as Record<string, unknown>)
          : obj) as Record<string, unknown>;

    const fr = (nested.full_reading ?? {}) as Record<string, unknown>;

    const mbtiEstimate =
      normalizeMbtiCode(nested.mbti_estimate) ??
      normalizeMbtiCode(nested.mbti) ??
      normalizeMbtiCode(nested.mbtiType) ??
      normalizeMbtiCode(nested.saju_mbti) ??
      normalizeMbtiCode(fr.mbti_estimate) ??
      normalizeMbtiCode(nested.hook_text) ??
      normalizeMbtiCode(fr.inner_conflict);

    const mbtiRationaleRaw =
      nested.mbti_rationale ??
      nested.mbtiReason ??
      nested.mbti_reason ??
      fr.mbti_rationale ??
      '';

    const mbtiTwistRaw =
      nested.mbti_twist ??
      nested.mbtiTwist ??
      fr.mbti_twist ??
      '';

    const hookRaw =
      typeof nested.hook_text === 'string' && nested.hook_text.trim()
        ? sanitizePastYearLead(nested.hook_text.trim(), currentYear)
        : fallbackHook;

    const rawFact = String(fr.today_fortune_fact ?? nested.today_fortune_fact ?? '');

    return {
      hook_text: hookRaw,
      mbti_estimate: mbtiEstimate,
      mbti_rationale:
        typeof mbtiRationaleRaw === 'string' && mbtiRationaleRaw.trim()
          ? sanitizePastYearLead(mbtiRationaleRaw.trim(), currentYear)
          : undefined,
      mbti_twist:
        typeof mbtiTwistRaw === 'string' && mbtiTwistRaw.trim()
          ? sanitizePastYearLead(mbtiTwistRaw.trim(), currentYear)
          : undefined,
      full_reading: {
        inner_conflict: sanitizePastYearLead(
          String(fr.inner_conflict ?? nested.inner_conflict ?? ''),
          currentYear
        ),
        flow_and_warning: sanitizePastYearLead(
          String(fr.flow_and_warning ?? nested.flow_and_warning ?? ''),
          currentYear
        ),
        action_advice: sanitizePastYearLead(
          String(fr.action_advice ?? nested.action_advice ?? ''),
          currentYear
        ),
        today_fortune_fact: sanitizePastYearLead(
          sanitizeCoreAnswerText(rawFact),
          currentYear
        ),
      },
    };
  }

  return {
    hook_text: fallbackHook,
    full_reading: {
      inner_conflict: '',
      flow_and_warning: '',
      action_advice: '',
      today_fortune_fact: '',
    },
  };
}

function buildQuestionCoreFallback(questionText: string): string {
  const q = questionText.trim();
  if (!q) {
    return '현재 국면에서 성립 조건과 걸림돌을 먼저 가려내는 것이 핵심입니다.';
  }
  return `지금은 "${q}"의 성립 조건과 막히는 변수를 먼저 분리해 보고, 유리한 타이밍이 열릴 때까지 무리한 확장을 피하는 것이 핵심입니다.`;
}

function loadSavedSession(): Partial<PersistedSessionState> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSessionState>;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export default function App() {
  const savedSession = useMemo(() => loadSavedSession(), []);
  const isStandaloneApp = useMemo(() => detectStandaloneAppEnvironment(), []);
  const currentYear = useMemo(() => getCurrentKoreaYear(), []);

  const initialStage: Stage = useMemo(() => {
    const s = savedSession?.stage;
    if (s === 'select' || s === 'result' || s === 'saju-result') return s;
    if (s === 'loading' || s === 'shuffle') return 'select';
    return 'question';
  }, [savedSession]);

  const initialReader: Reader = useMemo(() => {
    if (savedSession?.readerId) {
      const found = readers.find((r) => r.id === savedSession.readerId);
      if (found) return found;
    }
    return readers[0];
  }, [savedSession]);

  const initialDeck: DrawnCard[] = useMemo(() => {
    if (!Array.isArray(savedSession?.deckIds) || savedSession.deckIds.length === 0) {
      return [];
    }
    const mapById = new Map(tarotCards.map((c) => [c.id, c]));
    return savedSession.deckIds
      .map((entry) => {
        const card = mapById.get(entry.cardId);
        if (!card) return null;
        return { card, reversed: Boolean(entry.reversed) };
      })
      .filter((item): item is DrawnCard => Boolean(item));
  }, [savedSession]);

  const [stage, setStage] = useState<Stage>(initialStage);
  const [question, setQuestion] = useState<string>(savedSession?.question ?? '');

  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [activeInfoModal, setActiveInfoModal] = useState<InfoModalType>(null);

  const [sajuName, setSajuName] = useState<string>(savedSession?.sajuName ?? '');
  const [sajuGender, setSajuGender] = useState<SajuGender>(savedSession?.sajuGender ?? 'male');
  const [sajuCalendar, setSajuCalendar] = useState<SajuCalendar>(
    savedSession?.sajuCalendar ?? 'solar'
  );
  const [sajuYear, setSajuYear] = useState<string>(savedSession?.sajuYear ?? '1995');
  const [sajuMonth, setSajuMonth] = useState<string>(savedSession?.sajuMonth ?? '5');
  const [sajuDay, setSajuDay] = useState<string>(savedSession?.sajuDay ?? '15');
  const [sajuHour, setSajuHour] = useState<string>(savedSession?.sajuHour ?? '모름');

  const [deck, setDeck] = useState<DrawnCard[]>(initialDeck);
  const [picked, setPicked] = useState<number[]>(
    Array.isArray(savedSession?.picked) ? savedSession.picked : []
  );
  const [revealingIndex, setRevealingIndex] = useState<number | null>(null);
  const [revealFlipped, setRevealFlipped] = useState(false);

  const [fortuneResult, setFortuneResult] = useState<StructuredFortuneResult | null>(
    savedSession?.fortuneResult
      ? parseFortunePayload(savedSession.fortuneResult, savedSession.question ?? '')
      : null
  );
  const [isFullReadingOpen, setIsFullReadingOpen] = useState<boolean>(
    Boolean(savedSession?.isFullReadingOpen)
  );

  const [sajuResult, setSajuResult] = useState<StructuredFortuneResult | null>(
    savedSession?.sajuResult
      ? parseFortunePayload(savedSession.sajuResult, savedSession.question ?? '')
      : null
  );
  const [sajuQuestion, setSajuQuestion] = useState<string>(savedSession?.sajuQuestion ?? '');
  const [sajuSignature, setSajuSignature] = useState<string>(
    savedSession?.sajuSignature ?? ''
  );
  const [isSajuFullReadingOpen, setIsSajuFullReadingOpen] = useState<boolean>(
    Boolean(savedSession?.isSajuFullReadingOpen)
  );
  const [loadingLabel, setLoadingLabel] = useState<string>(
    '사주 기질과 카드의 흐름을 읽고 있습니다...'
  );

  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [reader, setReader] = useState<Reader>(initialReader);
  const bgm = useAmbientBgm();

  const detailAd = useRewardedAdGate({ simulatedDurationMs: 3000 });
  const sajuDetailAd = useRewardedAdGate({ simulatedDurationMs: 3000 });
  const autoSubmittedPickRef = useRef(false);

  const apiKey = 'server-managed';

  const currentSajuSignature = useMemo(
    () => buildSajuSignature(sajuCalendar, sajuYear, sajuMonth, sajuDay, sajuHour),
    [sajuCalendar, sajuYear, sajuMonth, sajuDay, sajuHour]
  );

  useEffect(() => {
    document.title = APP_TITLE;
  }, []);

  useEffect(() => {
    if (sajuSignature && sajuSignature !== currentSajuSignature) {
      setSajuResult(null);
      setSajuQuestion('');
      setIsSajuFullReadingOpen(false);
    }
  }, [sajuSignature, currentSajuSignature]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const htmlEl = document.documentElement;
    const bodyEl = document.body;

    const prevHtmlOverscroll = htmlEl.style.overscrollBehaviorY;
    const prevBodyOverscroll = bodyEl.style.overscrollBehaviorY;
    const prevBodyWebkitOverflow = (bodyEl.style as CSSStyleDeclaration & {
      webkitOverflowScrolling?: string;
    }).webkitOverflowScrolling;

    (bodyEl.style as CSSStyleDeclaration & { webkitOverflowScrolling?: string }).webkitOverflowScrolling =
      'touch';

    if (stage !== 'question') {
      htmlEl.style.overscrollBehaviorY = 'none';
      bodyEl.style.overscrollBehaviorY = 'none';
    } else {
      htmlEl.style.overscrollBehaviorY = prevHtmlOverscroll || '';
      bodyEl.style.overscrollBehaviorY = prevBodyOverscroll || '';
    }

    return () => {
      htmlEl.style.overscrollBehaviorY = prevHtmlOverscroll;
      bodyEl.style.overscrollBehaviorY = prevBodyOverscroll;
      (bodyEl.style as CSSStyleDeclaration & { webkitOverflowScrolling?: string }).webkitOverflowScrolling =
        prevBodyWebkitOverflow || '';
    };
  }, [stage]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (stage === 'question' && !question.trim() && deck.length === 0 && !sajuResult) {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
        return;
      }

      const payload: PersistedSessionState = {
        stage,
        question,
        sajuName,
        sajuGender,
        sajuCalendar,
        sajuYear,
        sajuMonth,
        sajuDay,
        sajuHour,
        sajuSignature,
        deckIds: deck.map((d) => ({ cardId: d.card.id, reversed: d.reversed })),
        picked,
        fortuneResult,
        isFullReadingOpen,
        sajuResult,
        sajuQuestion,
        isSajuFullReadingOpen,
        readerId: reader.id,
      };
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // 무시
    }
  }, [
    stage,
    question,
    sajuName,
    sajuGender,
    sajuCalendar,
    sajuYear,
    sajuMonth,
    sajuDay,
    sajuHour,
    sajuSignature,
    deck,
    picked,
    fortuneResult,
    isFullReadingOpen,
    sajuResult,
    sajuQuestion,
    isSajuFullReadingOpen,
    reader.id,
  ]);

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
    const inner = sanitizePastYearLead(fortuneResult.full_reading.inner_conflict, currentYear);
    const flow = sanitizePastYearLead(fortuneResult.full_reading.flow_and_warning, currentYear);
    const action = sanitizePastYearLead(fortuneResult.full_reading.action_advice, currentYear);
    const cleanFact = sanitizePastYearLead(
      sanitizeCoreAnswerText(fortuneResult.full_reading.today_fortune_fact),
      currentYear
    );
    return [
      inner ? `[현재 상황과 기질·카드 충돌]\n${inner}` : '',
      flow ? `[앞으로의 전개와 현실 경고]\n${flow}` : '',
      action ? `[현실적 대응]\n${action}` : '',
      cleanFact ? `[질문에 대한 핵심풀이]\n${cleanFact}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }, [fortuneResult, currentYear]);

  const sajuFullReadingText = useMemo(() => {
    if (!sajuResult) return '';
    const inner = sanitizePastYearLead(sajuResult.full_reading.inner_conflict, currentYear);
    const flow = sanitizePastYearLead(sajuResult.full_reading.flow_and_warning, currentYear);
    const action = sanitizePastYearLead(sajuResult.full_reading.action_advice, currentYear);
    const cleanFact = sanitizePastYearLead(
      sanitizeCoreAnswerText(sajuResult.full_reading.today_fortune_fact),
      currentYear
    );
    return [
      sajuResult.mbti_estimate
        ? `[원국 기질 근접 추정: ${sajuResult.mbti_estimate}]${sajuResult.mbti_rationale ? `\n추정 근거: ${sanitizePastYearLead(sajuResult.mbti_rationale, currentYear)}` : ''}${sajuResult.mbti_twist ? `\n반전 포인트: ${sanitizePastYearLead(sajuResult.mbti_twist, currentYear)}` : ''}`
        : '',
      sajuResult.hook_text
        ? `[사주 본원 핵심]\n${sanitizePastYearLead(sajuResult.hook_text, currentYear)}`
        : '',
      inner ? `[현재 명식·상황 진단]\n${inner}` : '',
      flow ? `[앞으로의 흐름과 분기점]\n${flow}` : '',
      action ? `[현실적 대응]\n${action}` : '',
      cleanFact ? `[질문에 대한 핵심풀이]\n${cleanFact}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }, [sajuResult, currentYear]);

  const goHome = useCallback(() => {
    detailAd.cancelAd();
    sajuDetailAd.cancelAd();
    autoSubmittedPickRef.current = false;
    setIsMenuOpen(false);
    setActiveInfoModal(null);
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
      } catch {
        // 무시
      }
    }
    setStage('question');
    setQuestion('');
    setDeck([]);
    setPicked([]);
    setRevealingIndex(null);
    setRevealFlipped(false);
    setFortuneResult(null);
    setIsFullReadingOpen(false);
    setSajuResult(null);
    setSajuQuestion('');
    setSajuSignature('');
    setIsSajuFullReadingOpen(false);
    setError('');
  }, [detailAd, sajuDetailAd]);

  const openInfoModalFromMenu = (modal: InfoModalType) => {
    setIsMenuOpen(false);
    setActiveInfoModal(modal);
  };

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
    detailAd.cancelAd();
    sajuDetailAd.cancelAd();
    autoSubmittedPickRef.current = false;
    setIsMenuOpen(false);
    setStage('shuffle');
    setDeck(pickRandomCards(TOTAL_SHOWN));
    setPicked([]);
    setRevealingIndex(null);
    setRevealFlipped(false);
    setFortuneResult(null);
    setIsFullReadingOpen(false);
    setSajuResult(null);
    setSajuQuestion('');
    setIsSajuFullReadingOpen(false);
    setError('');
    setTimeout(() => setStage('select'), 1600);
  }, [question, sajuYear, sajuMonth, sajuDay, bgm, detailAd, sajuDetailAd]);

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

      detailAd.cancelAd();
      sajuDetailAd.cancelAd();
      setLoadingLabel('사주 기질과 카드의 흐름을 읽고 있습니다...');
      setStage('loading');
      setError('');
      setIsFullReadingOpen(false);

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

        setFortuneResult(parseFortunePayload(responseData, question));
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
      detailAd,
      sajuDetailAd,
      buildSajuPayload,
      question,
      reader,
    ]
  );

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
    if (!fortuneResult || detailAd.isAdPlaying || isFullReadingOpen) return;

    detailAd.startAd({
      onRewarded: () => {
        setIsFullReadingOpen(true);
      },
    });
  };

  const handleOpenSajuFullReadingWithAd = () => {
    if (!sajuResult || sajuDetailAd.isAdPlaying || isSajuFullReadingOpen) return;

    sajuDetailAd.startAd({
      onRewarded: () => {
        setIsSajuFullReadingOpen(true);
      },
    });
  };

  const startSajuReading = useCallback(async () => {
    const trimmedQuestion = question.trim();
    if (!trimmedQuestion) {
      setError('오늘의 고민을 입력해 주세요.');
      return;
    }

    const saju = buildSajuPayload();
    if (!saju) {
      setError('사주 풀이를 위해 생년월일(연·월·일)을 입력해 주세요.');
      return;
    }

    try {
      bgm.start();
    } catch {
      // 무시
    }

    detailAd.cancelAd();
    sajuDetailAd.cancelAd();
    autoSubmittedPickRef.current = false;
    setIsMenuOpen(false);
    setError('');
    setDeck([]);
    setPicked([]);
    setRevealingIndex(null);
    setRevealFlipped(false);
    setFortuneResult(null);
    setIsFullReadingOpen(false);

    const sameSajuAndQuestion =
      sajuResult &&
      sajuSignature === currentSajuSignature &&
      sajuQuestion === trimmedQuestion;

    if (sameSajuAndQuestion) {
      setStage('saju-result');
      return;
    }

    const lockedMbtiFromPrev =
      sajuResult && sajuSignature === currentSajuSignature
        ? sajuResult.mbti_estimate
        : undefined;

    const previousStage = stage;
    setLoadingLabel('사주 명식과 근접 성향을 분석하고 있습니다...');
    setStage('loading');

    try {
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
          todayQuestion: trimmedQuestion,
        },
        reader,
        apiKey
      );

      const parsed = parseFortunePayload(responseData, trimmedQuestion);
      const apiFact = sanitizePastYearLead(
        sanitizeCoreAnswerText(parsed.full_reading.today_fortune_fact),
        currentYear
      );

      setSajuResult({
        ...parsed,
        mbti_estimate: lockedMbtiFromPrev || parsed.mbti_estimate,
        full_reading: {
          ...parsed.full_reading,
          today_fortune_fact: apiFact || buildQuestionCoreFallback(trimmedQuestion),
        },
      });
      setSajuQuestion(trimmedQuestion);
      setSajuSignature(currentSajuSignature);
      setIsSajuFullReadingOpen(false);
      setStage('saju-result');
    } catch (err) {
      setError(err instanceof Error ? err.message : '사주 풀이 중 오류가 발생했어요.');
      setStage(previousStage === 'loading' ? 'question' : previousStage);
    }
  }, [
    buildSajuPayload,
    bgm,
    detailAd,
    sajuDetailAd,
    sajuResult,
    sajuSignature,
    currentSajuSignature,
    sajuQuestion,
    stage,
    question,
    reader,
    currentYear,
  ]);

  const copyResult = async () => {
    const isSajuStage = stage === 'saju-result';
    const shareBody = isSajuStage
      ? isSajuFullReadingOpen
        ? sajuFullReadingText
        : [
            sajuResult?.mbti_estimate
              ? `[원국 기질 근접 추정: ${sajuResult.mbti_estimate}]`
              : '',
            sajuResult?.mbti_rationale
              ? `추정 근거: ${sanitizePastYearLead(sajuResult.mbti_rationale, currentYear)}`
              : '',
            sajuResult?.mbti_twist
              ? `반전 포인트: ${sanitizePastYearLead(sajuResult.mbti_twist, currentYear)}`
              : '',
            sajuResult?.hook_text
              ? sanitizePastYearLead(sajuResult.hook_text, currentYear)
              : '',
          ]
            .filter(Boolean)
            .join('\n')
      : isFullReadingOpen
        ? `${sanitizePastYearLead(fortuneResult?.hook_text ?? '', currentYear)}\n\n${fullReadingText}`.trim()
        : sanitizePastYearLead(fortuneResult?.hook_text ?? '', currentYear);

    const payload = isSajuStage
      ? `[${APP_TITLE} 사주 풀이 - ${reader.name} 상담가]\n성함: ${sajuName || '내담자'}\n생년월일: ${sajuYear}-${sajuMonth}-${sajuDay} (${sajuCalendar === 'lunar' ? '음력' : '양력'})\n\n${shareBody}`
      : `[${APP_TITLE} 타로 상담 - ${reader.name} 점술가]\n고민: ${question}\n카드: ${revealedCards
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
  const isQuestionStage = stage === 'question';
  const hasQuestion = Boolean(question.trim());

  const tarotCoreFact = sanitizePastYearLead(
    sanitizeCoreAnswerText(fortuneResult?.full_reading.today_fortune_fact),
    currentYear
  );
  const sajuCoreFact = sanitizePastYearLead(
    sanitizeCoreAnswerText(sajuResult?.full_reading.today_fortune_fact),
    currentYear
  );

  return (
    <div
      className={`starfield-bg text-mystic-300 font-sans relative flex flex-col ${
        isQuestionStage
          ? 'h-dvh overflow-hidden'
          : 'min-h-screen min-h-dvh overflow-x-hidden'
      }`}
    >
      <Starfield />

      <header className="fixed top-0 inset-x-0 z-30 bg-night-950/85 backdrop-blur-md border-b border-gold-500/15">
        <div className="w-full max-w-[430px] mx-auto flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2 cursor-pointer" onClick={goHome}>
            <Moon className="w-5 h-5 text-gold-400 shrink-0" />
            <span className="font-serif font-bold text-gold-200 text-sm sm:text-base">
              {APP_TITLE}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goHome}
              className="p-2 rounded-full border border-gold-500/30 bg-night-900/80 text-gold-400 hover:bg-gold-500/10 transition-colors"
              aria-label="메인화면으로 이동"
            >
              <Home className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                try {
                  bgm.toggle();
                } catch {
                  // 무시
                }
              }}
              className="p-2 rounded-full border border-gold-500/30 bg-night-900/80 text-gold-400 hover:bg-gold-500/10 transition-colors"
              aria-label={bgm.playing ? '배경음악 끄기' : '배경음악 켜기'}
            >
              {bgm.playing ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setIsMenuOpen((prev) => !prev)}
              className="p-2 rounded-full border border-gold-500/35 bg-night-900/85 text-gold-200 hover:bg-gold-500/15 transition-colors"
              aria-label={isMenuOpen ? '메뉴 닫기' : '전체 메뉴 열기'}
            >
              {isMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      {isMenuOpen && (
        <div
          onClick={() => setIsMenuOpen(false)}
          className="fixed inset-0 z-40 bg-night-950/75 backdrop-blur-sm animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px] mx-auto pt-14 px-4 flex justify-end"
          >
            <nav className="w-60 rounded-2xl gold-border bg-night-900/95 shadow-2xl p-2 space-y-1 animate-scale-up">
              <button
                type="button"
                onClick={goHome}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-serif font-bold text-gold-100 hover:bg-gold-500/15 transition-colors"
              >
                <Home className="w-4 h-4 text-gold-400 shrink-0" />
                <span>메인화면으로 이동</span>
              </button>

              {!isStandaloneApp && (
                <button
                  type="button"
                  onClick={() => openInfoModalFromMenu('app-download')}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-serif font-bold text-gold-200 bg-gold-500/10 border border-gold-500/25 hover:bg-gold-500/20 transition-colors"
                >
                  <Smartphone className="w-4 h-4 text-gold-400 shrink-0" />
                  <span>모바일 앱 설치 (APK / 스토어)</span>
                </button>
              )}

              <div className="my-1 border-t border-gold-500/15" />

              <button
                type="button"
                onClick={() => openInfoModalFromMenu('privacy')}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs text-mystic-300 hover:bg-gold-500/10 hover:text-gold-200 transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-gold-400/80 shrink-0" />
                <span>개인정보 처리방침</span>
              </button>

              <button
                type="button"
                onClick={() => openInfoModalFromMenu('terms')}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs text-mystic-300 hover:bg-gold-500/10 hover:text-gold-200 transition-colors"
              >
                <FileText className="w-4 h-4 text-gold-400/80 shrink-0" />
                <span>이용약관 및 면책 고지</span>
              </button>
            </nav>
          </div>
        </div>
      )}

      {activeInfoModal && (
        <div
          onClick={() => setActiveInfoModal(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-night-950/85 backdrop-blur-md p-4 animate-fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl gold-border bg-night-900 p-5 shadow-2xl space-y-3.5 animate-scale-up"
          >
            <div className="flex items-center justify-between border-b border-gold-500/20 pb-2.5">
              <h3 className="font-serif text-sm font-bold text-gold-200">
                {activeInfoModal === 'app-download' && '모바일 앱 다운로드 안내'}
                {activeInfoModal === 'privacy' && '개인정보 처리방침'}
                {activeInfoModal === 'terms' && '이용약관 및 면책 고지'}
              </h3>
              <button
                type="button"
                onClick={() => setActiveInfoModal(null)}
                className="p-1 rounded-lg text-mystic-300 hover:text-gold-200"
                aria-label="닫기"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeInfoModal === 'app-download' && (
              <div className="space-y-3 text-xs text-mystic-300/90 leading-relaxed">
                <p>
                  웹 브라우저에서도 바로 이용할 수 있으며, 앱으로 설치하면 홈 화면에서 더 빠르고
                  쾌적하게 실행할 수 있습니다.
                </p>

                <div className="space-y-2">
                  <a
                    href={APK_DOWNLOAD_URL}
                    download
                    className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg hover:brightness-110 transition-all"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    Android 설치 파일 (APK) 다운로드
                  </a>

                  <a
                    href={PLAY_STORE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-bold border border-gold-500/40 bg-night-800 text-gold-200 hover:bg-gold-500/15 transition-all"
                  >
                    <ExternalLink className="w-4 h-4 shrink-0" />
                    스토어 페이지에서 설치하기
                  </a>
                </div>

                <div className="rounded-xl bg-night-950/70 border border-gold-500/20 p-2.5 text-[11px] text-mystic-300/80 space-y-1">
                  <p className="font-bold text-gold-300">APK 직접 설치 시 안내</p>
                  <p>
                    1. 다운로드 완료 후 상단 알림창 또는 내 파일 앱에서 APK 파일을 실행합니다.
                  </p>
                  <p>
                    2. 보안 안내가 나타나면 설정에서 &lsquo;출처를 알 수 없는 앱 설치 허용&rsquo;을 켠 뒤 설치를 완료해 주세요.
                  </p>
                </div>
              </div>
            )}

            {activeInfoModal === 'privacy' && (
              <div className="max-h-72 overflow-y-auto pr-1 space-y-2.5 text-xs text-mystic-300/90 leading-relaxed">
                <p>
                  <strong className="text-gold-300">1. 수집 및 이용 항목:</strong> 성함(닉네임), 성별, 생년월일, 태어난 시간, 질문 내용 및 선택한 타로 카드 정보는 사주·타로 풀이 결과를 생성하는 목적에만 일회성으로 사용됩니다.
                </p>
                <p>
                  <strong className="text-gold-300">2. 보관 및 파기:</strong> 입력된 개인정보는 운영 서버 데이터베이스에 별도 저장되지 않으며, 브라우저 세션 종료 또는 &lsquo;메인화면 / 새로운 질문하기&rsquo; 실행 시 즉시 삭제됩니다.
                </p>
                <p>
                  <strong className="text-gold-300">3. 외부 API 및 광고 서비스:</strong> 풀이 생성을 위해 비식별화된 상담 텍스트가 AI API로 전송될 수 있으며, 서비스 운영을 위한 광고 노출 과정에서 광고 식별자 또는 쿠키가 활용될 수 있습니다.
                </p>
              </div>
            )}

            {activeInfoModal === 'terms' && (
              <div className="max-h-72 overflow-y-auto pr-1 space-y-2.5 text-xs text-mystic-300/90 leading-relaxed">
                <p>
                  <strong className="text-gold-300">1. 서비스 성격:</strong> 본 서비스가 제공하는 모든 타로 및 사주 풀이 콘텐츠는 AI 분석을 기반으로 한 참고용 조언 및 엔터테인먼트 콘텐츠입니다.
                </p>
                <p>
                  <strong className="text-gold-300">2. 면책 고지:</strong> 풀이 결과는 미래를 단정하거나 보장하지 않으며, 법률·의료·재무·투자 등 중대한 의사결정의 근거로 사용할 수 없습니다. 최종 선택과 판단에 따른 책임은 이용자 본인에게 있습니다.
                </p>
                <p>
                  <strong className="text-gold-300">3. 광고 및 이용 안내:</strong> 기본 서비스는 무료로 제공되며, 상세 풀이 및 사주 상세 풀이 열람 시 전체화면 광고가 노출될 수 있습니다.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setActiveInfoModal(null)}
              className="w-full rounded-xl py-2 text-xs font-bold border border-gold-500/35 bg-night-800 text-gold-200 hover:bg-gold-500/15 transition-colors"
            >
              확인
            </button>
          </div>
        </div>
      )}

      <div className="relative z-10 w-full max-w-[430px] mx-auto flex-1 flex flex-col pt-14 min-h-0">
        <main
          style={{ WebkitOverflowScrolling: 'touch' }}
          className={`w-full px-4 flex-1 min-h-0 ${
            isQuestionStage ? 'pb-2 overflow-hidden' : 'pb-6'
          }`}
        >
          {stage === 'question' && (
            <section className="mt-1 animate-fade-in-up space-y-2">
              <div className="relative w-full aspect-[1024/490] overflow-hidden rounded-2xl border border-gold-500/35 shadow-xl shadow-black/40">
                <img
                  src={reader.image}
                  alt={`${reader.name} 점술가`}
                  className="absolute inset-0 w-full h-full object-cover object-center transition-all duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-b from-night-950/35 via-night-950/15 to-night-950/85" />

                {lunaReader && (
                  <button
                    type="button"
                    onClick={() => setReader(lunaReader)}
                    className={`absolute top-2 left-2 z-10 rounded-full px-3 py-1 text-xs font-serif font-bold transition-all border backdrop-blur-sm ${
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
                    className={`absolute top-2 right-2 z-10 rounded-full px-3 py-1 text-xs font-serif font-bold transition-all border backdrop-blur-sm ${
                      reader.id === kaiReader.id
                        ? 'border-gold-400 bg-gold-500/30 text-white shadow-sm shadow-gold-500/20'
                        : 'border-white/35 bg-night-950/55 text-white/85 hover:border-gold-400/70 hover:text-white'
                    }`}
                  >
                    {kaiReader.name}
                  </button>
                )}

                <div className="absolute bottom-2 inset-x-0 z-10 flex justify-center px-3 text-center pointer-events-none">
                  <p className="text-xs text-white leading-snug max-w-xs mx-auto whitespace-pre-line drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
                    &ldquo;{formatReaderGreeting(reader)}&rdquo;
                  </p>
                </div>
              </div>

              <div className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-2 space-y-2">
                <div className="rounded-xl bg-night-800/80 border border-gold-500/25 p-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11.5px] text-gold-400 font-serif">
                      사주 정보 (타로·사주 풀이의 기본 정보로 사용됩니다)
                    </span>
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

                  <div className="grid grid-cols-2 gap-1.5">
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

                <div>
                  <div className="flex items-center justify-between mb-1">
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
                    placeholder={"예: 요즘 연애운이 궁금해요. 좋은 인연이 있을까요?\n구체적인 내용일수록 자세한 풀이가 가능합니다"}
                    rows={3}
                    maxLength={500}
                    className="w-full resize-none rounded-xl bg-night-800 border border-gold-500/25 px-3 py-1.5 text-xs text-gold-100 placeholder:text-mystic-300/40 leading-snug focus:outline-none focus:border-gold-400 transition-colors"
                  />
                </div>

                <div className="flex items-center justify-between gap-1.5 overflow-x-auto">
                  {['연애운', '직업운', '재물운', '오늘의 운세'].map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setQuestion(`${tag}이 궁금해요. 앞으로 어떻게 될까요?`)}
                      className="flex-1 whitespace-nowrap rounded-full border border-mystic-500/40 bg-mystic-500/10 px-2 py-0.5 text-[11px] text-mystic-300 hover:border-gold-400 hover:text-gold-300 transition-colors"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                {error && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={beginShuffle}
                    disabled={!hasQuestion}
                    className="w-full flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs sm:text-sm font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg shadow-gold-500/20 disabled:opacity-40 disabled:shadow-none hover:brightness-110 transition-all active:scale-[0.98]"
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    타로풀이
                  </button>

                  <button
                    type="button"
                    onClick={() => void startSajuReading()}
                    disabled={!hasQuestion}
                    className="w-full flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs sm:text-sm font-bold border border-gold-400/70 bg-night-800 text-gold-200 shadow-lg disabled:opacity-40 hover:bg-gold-500/15 transition-all active:scale-[0.98]"
                  >
                    <CalendarIcon className="w-4 h-4 text-gold-400 shrink-0" />
                    사주풀이
                  </button>
                </div>
              </div>
            </section>
          )}

          {stage === 'shuffle' && (
            <section className="mt-20 flex flex-col items-center animate-fade-in">
              <div className="flex gap-2 mb-8">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="w-14 aspect-[270/450] rounded-lg border border-gold-500/40 bg-night-900 overflow-hidden animate-shuffle"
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

          {stage === 'select' && (
            <section className="flex flex-col gap-3.5 w-full pt-1 animate-fade-in-up">
              <div>
                {selectHeader(
                  `${reader.name}가 세 장의 카드를 기다립니다`,
                  <p>
                    원하는 카드를 눌러 선택하세요 ({picked.length}/{MAX_PICKS}장 선택됨)
                  </p>
                )}

                <div className="mt-2 grid grid-cols-3 gap-2">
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
                          <div className="w-12 aspect-[270/450] relative">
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
                          <div className="w-12 aspect-[270/450] rounded-lg border border-gold-500/20 bg-night-950/60 flex items-center justify-center">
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

              <div className="rounded-2xl gold-border bg-night-900/65 backdrop-blur-sm p-2.5">
                <div className="flex items-center justify-between mb-2 px-0.5">
                  <span className="text-xs font-serif text-gold-300">
                    카드 덱 ({TOTAL_SHOWN}장 · 한 줄 {CARDS_PER_ROW}장)
                  </span>
                  <span className="text-[11px] text-mystic-300/65">
                    위아래 스크롤로 선택
                  </span>
                </div>

                <div
                  style={{ WebkitOverflowScrolling: 'touch' }}
                  className="max-h-[52vh] overflow-y-auto px-1 py-1 space-y-2"
                >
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
                            className={`relative w-10 aspect-[270/450] shrink-0 rounded-md overflow-hidden border transition-all focus:outline-none ${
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

          {stage === 'loading' && (
            <section className="mt-12 flex flex-col items-center animate-fade-in">
              <div className="relative w-16 h-16 mb-4">
                <div className="absolute inset-0 rounded-full border-2 border-gold-500/20" />
                <div className="absolute inset-0 rounded-full border-t-2 border-gold-400 animate-spin" />
                <Sparkles
                  className="absolute inset-0 m-auto w-7 h-7 text-gold-300 animate-pulse"
                  strokeWidth={1.2}
                />
              </div>
              <p className="font-serif text-gold-300 text-sm animate-pulse">{loadingLabel}</p>
            </section>
          )}

          {stage === 'result' && (
            <section className="mt-4 animate-fade-in-up space-y-3.5">
              <div className="text-center mb-2">
                <h2 className="font-serif text-lg sm:text-xl font-bold gold-text">
                  {reader.name}가 전하는 이야기
                </h2>
                <p className="mt-1 text-xs text-mystic-300/70 leading-relaxed">
                  &ldquo;{question.trim()}&rdquo;
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 w-full">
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

              {fortuneResult?.hook_text && (
                <article className="rounded-2xl gold-border bg-night-900/85 backdrop-blur-sm p-4">
                  <p className="text-[11px] font-serif text-gold-400 mb-1">핵심 통찰</p>
                  <p className="text-sm text-gold-100 font-serif font-bold leading-relaxed">
                    {sanitizePastYearLead(fortuneResult.hook_text, currentYear)}
                  </p>
                </article>
              )}

              {!isFullReadingOpen ? (
                <div className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-4 text-center space-y-3">
                  <p className="text-xs sm:text-sm text-gold-100 font-serif leading-relaxed whitespace-pre-line">
                    {'상세 풀이를 진행하는 동안\n광고가 노출됩니다\n상세 풀이를 확인하시겠습니까?'}
                  </p>
                  {!detailAd.isAdPlaying ? (
                    <button
                      type="button"
                      onClick={handleOpenFullReadingWithAd}
                      className="w-full rounded-xl py-2.5 text-xs sm:text-sm font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg shadow-gold-500/20 hover:brightness-110 transition-all"
                    >
                      {`${reader.name}의 상세 풀이 보기`}
                    </button>
                  ) : (
                    <div className="w-full rounded-xl border border-gold-400/50 bg-night-800 py-2.5 text-xs font-bold text-gold-300">
                      상세풀이 광고 재생 중... ({detailAd.elapsedSec}초 경과)
                    </div>
                  )}
                </div>
              ) : (
                fortuneResult && (
                  <>
                    <article className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-4 sm:p-5 space-y-4">
                      <div>
                        <h3 className="text-xs font-serif font-bold text-gold-300 mb-1">
                          현재 상황과 기질·카드 충돌
                        </h3>
                        <p className="text-xs sm:text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                          {sanitizePastYearLead(fortuneResult.full_reading.inner_conflict, currentYear)}
                        </p>
                      </div>

                      <div>
                        <h3 className="text-xs font-serif font-bold text-gold-300 mb-1">
                          앞으로의 전개와 현실 경고
                        </h3>
                        <p className="text-xs sm:text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                          {sanitizePastYearLead(fortuneResult.full_reading.flow_and_warning, currentYear)}
                        </p>
                      </div>

                      <div>
                        <h3 className="text-xs font-serif font-bold text-gold-300 mb-1">
                          현실적 대응
                        </h3>
                        <p className="text-xs sm:text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                          {sanitizePastYearLead(fortuneResult.full_reading.action_advice, currentYear)}
                        </p>
                      </div>

                      {tarotCoreFact && (
                        <div className="pt-3 border-t border-gold-500/25">
                          <h3 className="text-xs font-serif font-bold text-gold-400 mb-1">
                            질문에 대한 핵심풀이
                          </h3>
                          <p className="text-xs sm:text-sm text-gold-100/95 leading-[1.7] font-serif whitespace-pre-wrap">
                            {tarotCoreFact}
                          </p>
                        </div>
                      )}
                    </article>

                    {error && (
                      <div className="flex items-start gap-2 rounded-xl border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                        <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        onClick={copyResult}
                        className="flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-bold border border-gold-500/40 bg-night-800 text-gold-300 hover:bg-gold-500/10 transition-all"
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
                        onClick={goHome}
                        className="flex items-center justify-center rounded-xl py-2.5 text-xs font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg hover:brightness-110 transition-all"
                      >
                        새로운 질문하기
                      </button>
                    </div>
                  </>
                )
              )}
            </section>
          )}

          {stage === 'saju-result' && sajuResult && (
            <section className="mt-4 animate-fade-in-up space-y-3.5">
              <div className="text-center mb-2">
                <h2 className="font-serif text-lg sm:text-xl font-bold gold-text">
                  {reader.name}가 풀이한 사주 명식
                </h2>
                <p className="mt-1 text-xs text-mystic-300/75">
                  {sajuName || '내담자'} · {sajuYear}년 {sajuMonth}월 {sajuDay}일 (
                  {sajuCalendar === 'lunar' ? '음력' : '양력'})
                </p>
              </div>

              <article className="rounded-2xl gold-border bg-night-900/90 backdrop-blur-sm p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-serif text-gold-400">
                    사주 원국 고정 성향 · I/E 체감 상이 가능
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-serif font-bold bg-gold-500/20 border border-gold-400/60 text-gold-200 tracking-wider">
                    {sajuResult.mbti_estimate || '분석 대기'}
                  </span>
                </div>

                <div className="rounded-xl bg-night-950/60 border border-gold-500/20 p-3">
                  <p className="text-[10.5px] font-serif font-bold text-gold-300 mb-1">
                    추정 근거
                  </p>
                  <p className="text-xs sm:text-sm text-gold-100/95 font-serif leading-relaxed">
                    {sajuResult.mbti_rationale
                      ? sanitizePastYearLead(sajuResult.mbti_rationale, currentYear)
                      : '생년월일시 기질과 사고·판단 결을 기준으로 잡은 근접 추정치입니다.'}
                  </p>
                </div>

                <div className="rounded-xl bg-mystic-500/10 border border-gold-400/30 p-3">
                  <p className="text-[10.5px] font-serif font-bold text-gold-200 mb-1">
                    반전 포인트
                  </p>
                  <p className="text-xs sm:text-sm text-mystic-200 font-serif leading-relaxed">
                    {sajuResult.mbti_twist
                      ? sanitizePastYearLead(sajuResult.mbti_twist, currentYear)
                      : '원국 흐름과 실제 대인 에너지(I/E)는 다를 수 있으며, 압박 구간에서만 계획형(J) 모드가 강하게 작동할 수 있습니다.'}
                  </p>
                </div>
              </article>

              {sajuResult.hook_text && (
                <article className="rounded-2xl gold-border bg-night-900/85 backdrop-blur-sm p-4">
                  <p className="text-[11px] font-serif text-gold-400 mb-1">사주 본원 핵심</p>
                  <p className="text-sm text-gold-100 font-serif font-bold leading-relaxed">
                    {sanitizePastYearLead(sajuResult.hook_text, currentYear)}
                  </p>
                </article>
              )}

              {!isSajuFullReadingOpen ? (
                <div className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-4 text-center space-y-3">
                  <p className="text-xs sm:text-sm text-gold-100 font-serif leading-relaxed whitespace-pre-line">
                    {'상세 풀이를 진행하는 동안\n광고가 노출됩니다\n상세 풀이를 확인하시겠습니까?'}
                  </p>
                  {!sajuDetailAd.isAdPlaying ? (
                    <button
                      type="button"
                      onClick={handleOpenSajuFullReadingWithAd}
                      className="w-full rounded-xl py-2.5 text-xs sm:text-sm font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg shadow-gold-500/20 hover:brightness-110 transition-all"
                    >
                      {`${reader.name}의 상세 풀이 보기`}
                    </button>
                  ) : (
                    <div className="w-full rounded-xl border border-gold-400/50 bg-night-800 py-2.5 text-xs font-bold text-gold-300">
                      상세풀이 광고 재생 중... ({sajuDetailAd.elapsedSec}초 경과)
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <article className="rounded-2xl gold-border bg-night-900/70 backdrop-blur-sm p-4 sm:p-5 space-y-4">
                    <div>
                      <h3 className="text-xs font-serif font-bold text-gold-300 mb-1">
                        현재 명식·상황 진단
                      </h3>
                      <p className="text-xs sm:text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                        {sanitizePastYearLead(sajuResult.full_reading.inner_conflict, currentYear)}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-xs font-serif font-bold text-gold-300 mb-1">
                        앞으로의 흐름과 분기점
                      </h3>
                      <p className="text-xs sm:text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                        {sanitizePastYearLead(sajuResult.full_reading.flow_and_warning, currentYear)}
                      </p>
                    </div>

                    <div>
                      <h3 className="text-xs font-serif font-bold text-gold-300 mb-1">
                        현실적 대응
                      </h3>
                      <p className="text-xs sm:text-sm text-white/95 leading-[1.8] font-serif whitespace-pre-wrap">
                        {sanitizePastYearLead(sajuResult.full_reading.action_advice, currentYear)}
                      </p>
                    </div>

                    {sajuCoreFact && (
                      <div className="pt-3 border-t border-gold-500/25">
                        <h3 className="text-xs font-serif font-bold text-gold-400 mb-1">
                          질문에 대한 핵심풀이
                        </h3>
                        <p className="text-xs sm:text-sm text-gold-100/95 leading-[1.7] font-serif whitespace-pre-wrap">
                          {sajuCoreFact}
                        </p>
                      </div>
                    )}
                  </article>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={copyResult}
                      className="flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-bold border border-gold-500/40 bg-night-800 text-gold-300 hover:bg-gold-500/10 transition-all"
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
                      onClick={goHome}
                      className="flex items-center justify-center rounded-xl py-2.5 text-xs font-bold bg-gradient-to-r from-gold-500 to-gold-400 text-night-950 shadow-lg hover:brightness-110 transition-all"
                    >
                      새로운 질문하기
                    </button>
                  </div>
                </>
              )}
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
