import type { Reader } from '@/data/readers';
import type { SajuInput } from '@/data/sajuTypes';
import type { TarotCard } from '@/data/tarotCards';

export interface DrawnCard {
  card: TarotCard;
  reversed: boolean;
}

export interface MbtiAxisRubric {
  EI: { E: string; I: string };
  SN: { S: string; N: string };
  TF: { T: string; F: string };
  JP: { J: string; P: string };
}

export interface SajuReadingRequest extends SajuInput {
  readingMode?: 'fundamental_saju_with_today_fact';
  todayQuestion?: string;
  mbtiAxisRubric?: MbtiAxisRubric;
}

export interface TarotReadingRequest {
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

export interface FortuneReadingResponse {
  hook_text: string;
  mbti_estimate?: string;
  mbti_rationale?: string;
  mbti_twist?: string;
  full_reading: FortuneFullReading;
}

const MBTI_VALID_CODES = new Set([
  'INTJ', 'INTP', 'ENTJ', 'ENTP',
  'INFJ', 'INFP', 'ENFJ', 'ENFP',
  'ISTJ', 'ISFJ', 'ESTJ', 'ESFJ',
  'ISTP', 'ISFP', 'ESTP', 'ESFP',
]);

const DEFAULT_MBTI_AXIS_RUBRIC: MbtiAxisRubric = {
  EI: {
    E: '대외 확장·표현·관계 개방 성향',
    I: '내면 수렴·선별·자기 기준 유지 성향',
  },
  SN: {
    S: '현실·사실·검증·실무 디테일 중심',
    N: '구조·맥락·장기 흐름·가능성 중심',
  },
  TF: {
    T: '인과관계·기준·효율·원칙 중심',
    F: '조화·온도·합의·관계 맥락 중심',
  },
  JP: {
    J: '틀 고정·계획·마무리·일관성 중심',
    P: '변수 개방·유연한 재배치·적응 중심',
  },
};

const MBTI_4AXIS_RULE = `
[사주 기반 MBTI 4축 판정 규칙]
- 특정 생년월일 예외 처리나 장식적·무작위 유형 할당을 금지한다.
- 사주 원국(역법·생년월일·시주·오행·일간)에서 드러나는 성격·판단·대인 결을 4축으로 먼저 판정한 뒤 그 조합에 맞는 단일 4글자 코드만 mbti_estimate로 출력한다.
  1) E/I: 외향 확장·표현(E) vs 내면 수렴·선별·기준 유지(I)
  2) S/N: 사실·검증·실무 디테일(S) vs 구조·맥락·장기 흐름(N)
  3) T/F: 인과·기준·효율·원칙(T) vs 조화·온도·합의·관계 맥락(F)
  4) J/P: 틀 고정·마무리·일관성(J) vs 변수 개방·유연 대응(P)
- 반드시 JSON 형식으로만 응답하고, mbti_estimate는 4글자 대문자 코드만 넣는다.
`.trim();

function normalizeMbtiCode(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toUpperCase();
  if (MBTI_VALID_CODES.has(cleaned)) return cleaned;
  const match = cleaned.match(/\b(IN|EN|IS|ES)(TJ|TP|FJ|FP)\b/);
  if (!match) return undefined;
  const candidate = match[0];
  return MBTI_VALID_CODES.has(candidate) ? candidate : undefined;
}

function getFortuneEndpoint(): string {
  const envUrl =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_FORTUNE_API_URL as string | undefined)
      : undefined;
  if (envUrl && envUrl.trim()) return envUrl.trim();
  return '/api/fortune';
}

function extractJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('JSON 형식으로 응답을 파싱할 수 없습니다.');
  }
}

function normalizeFortuneResponse(
  raw: unknown,
  fallbackQuestion = ''
): FortuneReadingResponse {
  const obj =
    typeof raw === 'string'
      ? extractJsonObject(raw)
      : raw && typeof raw === 'object'
        ? (raw as Record<string, unknown>)
        : {};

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
    normalizeMbtiCode(fr.mbti_estimate);

  const hookText =
    typeof nested.hook_text === 'string' && nested.hook_text.trim()
      ? nested.hook_text.trim()
      : fallbackQuestion
        ? `"${fallbackQuestion}"에 대한 핵심 흐름과 분기점을 짚어드립니다.`
        : '현재 판세와 앞으로의 분기점을 짚어드립니다.';

  return {
    hook_text: hookText,
    mbti_estimate: mbtiEstimate,
    mbti_rationale:
      typeof nested.mbti_rationale === 'string' && nested.mbti_rationale.trim()
        ? nested.mbti_rationale.trim()
        : undefined,
    mbti_twist:
      typeof nested.mbti_twist === 'string' && nested.mbti_twist.trim()
        ? nested.mbti_twist.trim()
        : undefined,
    full_reading: {
      inner_conflict: String(fr.inner_conflict ?? nested.inner_conflict ?? '').trim(),
      flow_and_warning: String(fr.flow_and_warning ?? nested.flow_and_warning ?? '').trim(),
      action_advice: String(fr.action_advice ?? nested.action_advice ?? '').trim(),
      today_fortune_fact: String(
        fr.today_fortune_fact ?? nested.today_fortune_fact ?? ''
      ).trim(),
    },
  };
}

async function postFortuneApi(body: Record<string, unknown>): Promise<unknown> {
  const endpoint = getFortuneEndpoint();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      typeof (data as { error?: unknown })?.error === 'string'
        ? (data as { error: string }).error
        : `풀이 요청 실패 (HTTP ${res.status})`;
    throw new Error(message);
  }
  return data;
}

async function callGeminiDirect(
  systemPrompt: string,
  userPrompt: string,
  apiKey: string
): Promise<unknown> {
  if (!apiKey || apiKey === 'server-managed') {
    throw new Error('서버 API 호출에 실패했으며 클라이언트 Gemini API 키가 없습니다.');
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.45,
        responseMimeType: 'application/json',
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (data as { error?: { message?: string } })?.error?.message ||
        'Gemini API 호출 중 오류가 발생했습니다.'
    );
  }

  const parts =
    (data as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> })
      ?.candidates?.[0]?.content?.parts ?? [];
  const text = parts.map((p) => p.text ?? '').join('\n').trim();
  if (!text) {
    throw new Error('Gemini API 응답이 비어 있습니다.');
  }
  return extractJsonObject(text);
}

export async function getTarotReading(
  params: TarotReadingRequest,
  apiKey = 'server-managed'
): Promise<FortuneReadingResponse> {
  const question = params.question.trim();

  try {
    const serverData = await postFortuneApi({
      type: 'tarot',
      mode: 'tarot',
      payload: {
        question,
        todayQuestion: question,
        cards: params.cards,
        saju: params.saju,
        reader: params.reader,
      },
    });
    return normalizeFortuneResponse(serverData, question);
  } catch (serverErr) {
    if (apiKey && apiKey !== 'server-managed') {
      const cardSummary = params.cards
        .map(
          (c, i) =>
            `${i + 1}. ${c.card.nameKo} (${c.reversed ? '역방향' : '정방향'})`
        )
        .join(', ');
      const systemPrompt = `당신은 '${params.reader.name}' 상담가입니다. JSON으로만 응답하세요.`;
      const userPrompt = `질문: ${question}\n카드: ${cardSummary}\n사주: ${JSON.stringify(params.saju ?? {})}`;
      const directData = await callGeminiDirect(systemPrompt, userPrompt, apiKey);
      return normalizeFortuneResponse(directData, question);
    }
    throw serverErr;
  }
}

export async function getSajuReading(
  input: SajuReadingRequest,
  reader: Reader,
  apiKey = 'server-managed'
): Promise<FortuneReadingResponse> {
  const question = (input.todayQuestion ?? '').trim();
  const rubric = input.mbtiAxisRubric ?? DEFAULT_MBTI_AXIS_RUBRIC;

  const sajuPayload: SajuInput = {
    name: input.name,
    gender: input.gender,
    calendar: input.calendar,
    birthYear: input.birthYear,
    birthMonth: input.birthMonth,
    birthDay: input.birthDay,
    birthHour: input.birthHour,
  };

  try {
    const serverData = await postFortuneApi({
      type: 'saju',
      mode: 'saju',
      payload: {
        saju: sajuPayload,
        reader,
        todayQuestion: question,
        question,
        readingMode: input.readingMode ?? 'fundamental_saju_with_today_fact',
        mbtiAxisRubric: rubric,
      },
    });
    return normalizeFortuneResponse(serverData, question);
  } catch (serverErr) {
    if (apiKey && apiKey !== 'server-managed') {
      const systemPrompt = [
        `당신은 '${reader.name}'(${reader.nameEn}) 사주 상담가입니다.`,
        reader.personality,
        MBTI_4AXIS_RULE,
        `반드시 {"mbti_estimate":"ISTJ","mbti_rationale":"...","mbti_twist":"...","hook_text":"...","full_reading":{"inner_conflict":"...","flow_and_warning":"...","action_advice":"...","today_fortune_fact":"..."}} 형태로만 응답하세요.`,
      ].join('\n\n');

      const userPrompt = [
        `사주 정보: ${JSON.stringify(sajuPayload)}`,
        `4축 기준표: ${JSON.stringify(rubric)}`,
        `질문: ${question || '전반적인 사주 흐름과 성향'}`,
      ].join('\n');

      const directData = await callGeminiDirect(systemPrompt, userPrompt, apiKey);
      return normalizeFortuneResponse(directData, question);
    }
    throw serverErr;
  }
}
