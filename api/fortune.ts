import type { VercelRequest, VercelResponse } from '@vercel/node';

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
}

export interface FortuneApiResponse {
  hook_text: string;
  full_reading: FortuneFullReading;
}

const FORTUNE_JSON_SCHEMA = {
  type: 'json_schema',
  json_schema: {
    name: 'fortune_reading_response',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        hook_text: {
          type: 'string',
          description:
            '사주 기질과 뽑힌 카드의 충돌을 바탕으로 카드를 뒤집는 순간 즉시 보여줄 1~2문장의 날카롭고 단정적인 후킹 문구',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '사주 원국·타고난 기질을 기준으로 삼고, 그 위에 현재 타로 카드 흐름이 부딪히며 만들어낸 내면 갈등과 숨은 속사정 분석',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '사주 기질과 카드 흐름이 맞물려 전개될 구체적 상황 변화 및 방치할 때의 현실적 경고',
            },
            action_advice: {
              type: 'string',
              description:
                '추상적 위로가 아닌 지금 당장 실행해야 할 구체적이고 현실적인 대처 행동',
            },
          },
          required: ['inner_conflict', 'flow_and_warning', 'action_advice'],
        },
      },
      required: ['hook_text', 'full_reading'],
    },
  },
} as const;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Server OPENAI_API_KEY not configured' });
  }

  try {
    const body = req.body ?? {};
    const type = body.type ?? body.mode ?? 'tarot';
    const payload = body.payload ?? body;
    const reader = payload?.reader ?? body.reader ?? {
      name: '루나',
      nameEn: 'LUNA',
      personality: '냉철한 통찰과 날카로운 직관을 가진 상담가',
    };

    const cards = Array.isArray(payload?.cards) ? payload.cards : [];
    const cardDescriptions = cards
      .map((c: any, idx: number) => {
        const reversed = Boolean(c?.reversed);
        const dir = reversed ? '역방향' : '정방향';
        const cardObj = c?.card ?? c ?? {};
        const nameKo = cardObj.nameKo ?? c?.nameKo ?? '이름 미상 카드';
        const nameEn = cardObj.nameEn ?? cardObj.name ?? c?.nameEn ?? '';
        const dirMeaning = reversed ? cardObj?.reversed?.meaning : cardObj?.upright?.meaning;
        const meaning =
          typeof dirMeaning === 'string' && dirMeaning.trim()
            ? dirMeaning.trim()
            : typeof c?.meaning === 'string' && c.meaning.trim()
              ? c.meaning.trim()
              : '내면의 긴장과 변화의 국면';

        return `${idx + 1}번째 카드: ${nameKo}${nameEn ? ` (${nameEn})` : ''} [${dir}] - 핵심상징: ${meaning}`;
      })
      .join('\n');

    const sajuRaw = payload?.saju ?? payload?.input ?? null;
    const hasSaju = Boolean(
      sajuRaw &&
        (sajuRaw.birthYear ||
          sajuRaw.birthMonth ||
          sajuRaw.birthDay ||
          sajuRaw.name)
    );

    const sajuText = hasSaju
      ? [
          sajuRaw.name ? `이름: ${sajuRaw.name}` : null,
          sajuRaw.gender ? `성별: ${sajuRaw.gender === 'male' ? '남성' : '여성'}` : null,
          sajuRaw.birthYear || sajuRaw.birthMonth || sajuRaw.birthDay
            ? `생년월일: ${sajuRaw.birthYear ?? '?'}년 ${sajuRaw.birthMonth ?? '?'}월 ${sajuRaw.birthDay ?? '?'}일 (${sajuRaw.calendar === 'lunar' ? '음력' : '양력'})`
            : null,
          sajuRaw.birthHour !== undefined &&
          sajuRaw.birthHour !== null &&
          String(sajuRaw.birthHour).trim() !== ''
            ? `태어난 시: ${sajuRaw.birthHour}시`
            : '태어난 시: 미입력',
        ]
          .filter(Boolean)
          .join(' / ')
      : '사주 정보 미입력 (질문과 카드 흐름을 바탕으로 기질적 긴장 추론)';

    const question =
      typeof payload?.question === 'string' && payload.question.trim()
        ? payload.question.trim()
        : '지금 내 상황에서 겉으로 드러나지 않은 진짜 흐름과 선택';

    const systemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 사주 명리 및 타로 점술 상담가입니다.
페르소나 성향: ${reader.personality}

[절대 금지 조항]
- "~할 수 있습니다", "~해보세요", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다", "잘 될 거예요" 같은 추상적·교과서적 조언이나 기계적 위로 화법을 절대 쓰지 마세요.
- 모호한 양비론이나 뻔한 덕담을 배제하고, 단정적이고 선명한 문장으로 말하세요.

[사주 기반 타로 해석 원칙]
1. 반드시 '사주 원국·타고난 기질'을 해석의 1차 토대(기준점)로 삼고, 그 기질 위에 현재 뽑힌 '타로 카드'가 어떤 국면과 충돌·증폭을 일으키는지 중심으로 풀이하세요.
2. 사주와 타로를 따로 분리해 나열하지 말고, 타고난 기질(성향·오행·흐름)과 지금 카드가 가리키는 상황/심리가 부딪히는 지점을 정면으로 짚어주세요.
3. 미래 예언보다 질문자가 지금 겉으로 감추고 속으로 끙끙 앓는 속사정, 억누른 감정, 내면의 모순을 단정적 어투("~입니다", "~군요", "~한 상태입니다")로 먼저 찔러주세요.
4. action_advice에는 추상적 마음가짐이 아니라 당장 취할 구체적 행동, 선 긋기, 멈춤, 정리 같은 현실적 대처법을 작성하세요.
`.trim();

    const userPrompt = `
[풀이 유형]: ${type} (사주 기반 타로 점괘)
[사주 정보 - 해석의 토대]: ${sajuText}
[질문자 질문]: "${question}"
[뽑힌 타로 카드]:
${cardDescriptions || '선택된 카드 없음'}

위 조건에 맞춰 JSON 스키마에 정확히 부합하는 hook_text와 full_reading을 작성하세요.
`.trim();

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: FORTUNE_JSON_SCHEMA,
        temperature: 0.75,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data?.error?.message || 'OpenAI API Error');
    }

    const rawContent = data?.choices?.[0]?.message?.content;
    if (!rawContent || typeof rawContent !== 'string') {
      throw new Error('Empty response content from OpenAI');
    }

    const parsed = JSON.parse(rawContent) as FortuneApiResponse;

    if (
      !parsed?.hook_text ||
      !parsed?.full_reading?.inner_conflict ||
      !parsed?.full_reading?.flow_and_warning ||
      !parsed?.full_reading?.action_advice
    ) {
      throw new Error('Incomplete structured fortune payload');
    }

    return res.status(200).json(parsed);
  } catch (err: any) {
    console.error('Fortune API Error:', err);
    return res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
