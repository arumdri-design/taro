import type { TarotCard } from '@/data/tarotCards';
import type { Reader } from '@/data/readers';
import type { SajuInput } from '@/data/sajuTypes';

export interface DrawnCard {
  card: TarotCard;
  reversed: boolean;
}

export interface TarotRequest {
  question: string;
  cards: DrawnCard[];
  saju?: SajuInput;
  reader: Reader;
}

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
  today_fortune_fact?: string;
}

export interface StructuredFortuneResponse {
  hook_text: string;
  mbti_estimate?: string;
  mbti_rationale?: string;
  mbti_twist?: string;
  full_reading: FortuneFullReading;
}

export interface SajuReadingInput extends SajuInput {
  readingMode?: 'fundamental_saju_with_today_fact';
  todayQuestion?: string;
}

const READING_STYLE_DIRECTIVE = {
  tone: 'situation_first_realistic',
  hookRule:
    '질문의 현재 판세와 앞으로의 분기점·숨은 변수를 짚어 상세 풀이를 열게 만드는 2~3문장',
  lipServiceRule: '현실적 대응 뒤 립서비스·위로는 1문장 이내(전체 비중 20% 이하)로만 가미',
  sajuScope:
    '사주 원국 기반 근접 추정 성향 + 추정 근거 + 반전 포인트 + 현재·미래 흐름 + 질문에 대한 핵심풀이',
  todayFortuneFactScope: '질문에 대한 직접적 판정·성사 조건·변수 (오늘의 운세 금지)',
} as const;

function getCardMeaningSafe(card: TarotCard | undefined, reversed: boolean): string {
  if (!card) {
    return '조건과 흐름이 교차하는 시점입니다.';
  }

  const anyCard = card as unknown as Record<string, unknown>;
  const dirObj = reversed
    ? (anyCard.reversed as { meaning?: unknown } | undefined)
    : (anyCard.upright as { meaning?: unknown } | undefined);
  const altObj = reversed
    ? (anyCard.upright as { meaning?: unknown } | undefined)
    : (anyCard.reversed as { meaning?: unknown } | undefined);

  if (typeof dirObj?.meaning === 'string' && dirObj.meaning.trim()) {
    return dirObj.meaning.trim();
  }
  if (typeof altObj?.meaning === 'string' && altObj.meaning.trim()) {
    return altObj.meaning.trim();
  }

  const directMeaning = reversed
    ? anyCard.reversedMeaning ?? anyCard.meaningReversed
    : anyCard.uprightMeaning ?? anyCard.meaningUpright ?? anyCard.meaning;

  if (typeof directMeaning === 'string' && directMeaning.trim()) {
    return directMeaning.trim();
  }

  return '조건과 흐름이 교차하는 시점입니다.';
}

function withTimeout<T>(promise: Promise<T>, ms = 30000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error('응답 시간이 초과되었습니다. 다시 시도해 주세요.')),
        ms
      )
    ),
  ]);
}

function normalizeStructuredFortune(raw: unknown): StructuredFortuneResponse | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (
    typeof obj.hook_text === 'string' &&
    obj.hook_text.trim() &&
    obj.full_reading &&
    typeof obj.full_reading === 'object'
  ) {
    const fr = obj.full_reading as Record<string, unknown>;
    const todayFact =
      typeof fr.today_fortune_fact === 'string' ? fr.today_fortune_fact.trim() : '';
    const mbtiEstimate =
      typeof obj.mbti_estimate === 'string' && obj.mbti_estimate.trim()
        ? obj.mbti_estimate.trim().toUpperCase()
        : undefined;
    const mbtiRationale =
      typeof obj.mbti_rationale === 'string' && obj.mbti_rationale.trim()
        ? obj.mbti_rationale.trim()
        : undefined;
    const mbtiTwist =
      typeof obj.mbti_twist === 'string' && obj.mbti_twist.trim()
        ? obj.mbti_twist.trim()
        : undefined;

    return {
      hook_text: obj.hook_text.trim(),
      ...(mbtiEstimate ? { mbti_estimate: mbtiEstimate } : {}),
      ...(mbtiRationale ? { mbti_rationale: mbtiRationale } : {}),
      ...(mbtiTwist ? { mbti_twist: mbtiTwist } : {}),
      full_reading: {
        inner_conflict: String(fr.inner_conflict ?? '').trim(),
        flow_and_warning: String(fr.flow_and_warning ?? '').trim(),
        action_advice: String(fr.action_advice ?? '').trim(),
        ...(todayFact ? { today_fortune_fact: todayFact } : {}),
      },
    };
  }

  return null;
}

async function callFortuneApi(
  body: Record<string, unknown>
): Promise<StructuredFortuneResponse | string> {
  const response = await withTimeout(
    fetch('/api/fortune', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    }),
    30000
  );

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const serverMsg =
      typeof data?.error === 'string'
        ? data.error
        : `서버 응답 오류 (${response.status})`;
    throw new Error(serverMsg);
  }

  const directStructured = normalizeStructuredFortune(data);
  if (directStructured) {
    return directStructured;
  }

  const text =
    data?.result || data?.reading || data?.text || data?.message || data?.content;
  if (typeof text === 'string' && text.trim()) {
    const trimmed = text.trim();
    try {
      const parsedInner = JSON.parse(trimmed);
      const innerStructured = normalizeStructuredFortune(parsedInner);
      if (innerStructured) {
        return innerStructured;
      }
    } catch {
      // 일반 텍스트 응답 그대로 반환
    }
    return trimmed;
  }

  throw new Error('AI 응답 본문이 비어 있습니다.');
}

export async function getTarotReading(
  req: TarotRequest,
  _apiKey?: string
): Promise<StructuredFortuneResponse | string> {
  const { question, cards, saju, reader } = req;

  const formattedCards = cards.map((c) => {
    const meaning = getCardMeaningSafe(c.card, c.reversed);
    const nameKo = c.card?.nameKo ?? '이름 미상 카드';
    const nameEn = c.card?.nameEn ?? c.card?.name ?? '';

    return {
      reversed: c.reversed,
      meaning,
      card: {
        ...(c.card ?? {}),
        nameKo,
        nameEn,
        upright: {
          ...((c.card as any)?.upright ?? {}),
          meaning:
            (c.card as any)?.upright?.meaning ??
            (!c.reversed ? meaning : '정방향의 흐름'),
        },
        reversed: {
          ...((c.card as any)?.reversed ?? {}),
          meaning:
            (c.card as any)?.reversed?.meaning ??
            (c.reversed ? meaning : '역방향의 흐름'),
        },
      },
    };
  });

  const readerPayload = {
    id: reader.id,
    name: reader.name,
    nameEn: reader.nameEn,
    personality: reader.personality,
    greeting: reader.greeting,
  };

  return await callFortuneApi({
    type: 'tarot',
    reader: readerPayload,
    style: READING_STYLE_DIRECTIVE,
    payload: {
      question,
      cards: formattedCards,
      saju,
      input: saju,
      reader: readerPayload,
    },
  });
}

export async function getSajuReading(
  input: SajuReadingInput,
  reader: Reader,
  _apiKey?: string
): Promise<StructuredFortuneResponse | string> {
  const readerPayload = {
    id: reader.id,
    name: reader.name,
    nameEn: reader.nameEn,
    personality: reader.personality,
    greeting: reader.greeting,
  };

  const trimmedQuestion = input.todayQuestion?.trim() || undefined;

  return await callFortuneApi({
    type: 'saju',
    reader: readerPayload,
    style: READING_STYLE_DIRECTIVE,
    payload: {
      ...input,
      saju: input,
      reader: readerPayload,
      readingMode: input.readingMode ?? 'fundamental_saju_with_today_fact',
      todayQuestion: trimmedQuestion,
    },
  });
}
