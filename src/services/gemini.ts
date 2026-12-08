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
  full_reading: FortuneFullReading;
}

export interface SajuReadingInput extends SajuInput {
  readingMode?: 'fundamental_saju_with_today_fact';
  todayQuestion?: string;
}

const READING_STYLE_DIRECTIVE = {
  tone: 'factual_and_core_first',
  hookRule: '대상의 현 상태를 짚으면서 다음 풀이가 궁금해지는 핵심 긴장점 제시(1~2문장)',
  lipServiceRule: '상황에 맞는 짤막한 립서비스는 1문장 이내로만 가볍게 포함',
  sajuScope: '전체 사주 원국·기질·대운·세운과 현실 대처 위주 풀이',
  todayFortuneFactScope: '입력된 질문에 초점을 맞춘 핵심 사주 판단',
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

    return {
      hook_text: obj.hook_text.trim(),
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

  // 1) { hook_text, full_reading } 구조화 응답 우선 처리
  const directStructured = normalizeStructuredFortune(data);
  if (directStructured) {
    return directStructured;
  }

  // 2) 문자열 응답 또는 래핑된 문자열/JSON 응답 처리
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
