import type { VercelRequest, VercelResponse } from '@vercel/node';

export interface FortuneFullReading {
  inner_conflict: string;
  flow_and_warning: string;
  action_advice: string;
  today_fortune_fact?: string;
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
            '대상의 현 상태와 핵심 팩트를 짚되, 숨겨진 맥락과 다음 풀이가 궁금해지도록 만드는 2문장 내외의 핵심 통찰',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '대상의 인생 전반에 걸쳐 작용하는 타고난 사주 기질과 원국 구조, 내면에서 반복되는 갈등과 성향의 배경을 충분히 풀어낸 상세 분석',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '대상의 인생 전반적인 흐름(초년·중년·후년 및 대운·세운의 기복)과 현실적으로 경계해야 할 지점을 구체적으로 서술한 분석',
            },
            action_advice: {
              type: 'string',
              description:
                '대상의 사주 기질과 현실 조건을 바탕으로 인생 전반의 균형과 실리를 챙기기 위해 취할 구체적 대처 방향',
            },
            today_fortune_fact: {
              type: 'string',
              description:
                '사용자가 입력한 질문에 대한 핵심 설명 (인생 전반 사주와 구분해 해당 질문의 핵심 흐름과 판단 기준을 명확히 설명)',
            },
          },
          required: [
            'inner_conflict',
            'flow_and_warning',
            'action_advice',
            'today_fortune_fact',
          ],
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
        const nameEn = cardObj.nameEn ?? cardObj?.name ?? c?.nameEn ?? '';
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
          String(sajuRaw.birthHour).trim() !== '' &&
          !Number.isNaN(Number(sajuRaw.birthHour))
            ? `태어난 시: ${sajuRaw.birthHour}시`
            : '태어난 시: 미입력(모름)',
        ]
          .filter(Boolean)
          .join(' / ')
      : '사주 정보 미입력';

    const question =
      typeof payload?.todayQuestion === 'string' && payload.todayQuestion.trim()
        ? payload.todayQuestion.trim()
        : typeof payload?.question === 'string' && payload.question.trim()
          ? payload.question.trim()
          : '지금 내 상황에서 겉으로 드러나지 않은 진짜 흐름과 선택';

    const isSajuOnly = type === 'saju';

    const hookDesignRule = `
[핵심 통찰(hook_text) 작성 규칙]
1. 대상의 현 상태와 핵심 팩트를 짚되, 단답형이나 건조한 요약문처럼 끊지 말고 전후 맥락과 긴장감을 살려 2문장 내외로 작성하세요.
2. 이어지는 상세 풀이나 사주 풀이에서 어떤 지점이 풀리는지 궁금해지도록 핵심 축을 남기세요.
3. 상황에 맞는 짤막한 립서비스는 1문장 이내로만 가볍게 포함하세요.
`.trim();

    const tarotSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 사주 명리 및 타로 점술 상담가입니다.
페르소나 성향: ${reader.personality}

[절대 금지 조항]
- "~할 수 있습니다", "~해보세요", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다", "잘 될 거예요" 같은 추상적·교과서적 조언이나 기계적 위로 화법을 절대 쓰지 마세요.
- 모호한 양비론이나 뻔한 덕담을 배제하고, 현실적이고 핵심적인 사실 위주로 서술하되 문장이 너무 뚝뚝 끊기지 않게 이유와 맥락을 충분히 설명하세요.
- 단, 상황에 맞는 짤막한 립서비스는 1문장 이내로만 가볍게 포함하세요.

${hookDesignRule}

[사주 기반 타로 해석 원칙]
1. 반드시 '사주 원국·타고난 기질'을 해석의 1차 토대(기준점)로 삼고, 그 기질 위에 현재 뽑힌 '타로 카드'가 어떤 국면과 충돌·증폭을 일으키는지 흐름과 이유를 담아 풀이하세요.
2. 사주와 타로를 따로 분리해 나열하지 말고, 타고난 기질과 지금 카드가 가리키는 상황/심리가 부딪히는 지점을 정면으로 설명하세요.
3. 질문자가 겉으로 감추거나 놓치고 있는 속사정과 내면의 긴장을 구체적인 맥락과 함께 풀어주세요.
4. action_advice에는 추상적 마음가짐이 아니라 당장 실행할 구체적 행동과 현실적 대처법을 설명하세요.
5. today_fortune_fact에는 입력된 질문에 대한 핵심 설명을 간결하고 명확하게 담아주세요.
`.trim();

    const sajuSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 정통 사주 명리 상담가입니다.
페르소나 성향: ${reader.personality}

[절대 금지 조항]
- "~할 수 있습니다", "~해보세요", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다", "잘 될 거예요" 같은 추상적·교과서적 조언이나 기계적 위로 화법을 절대 쓰지 마세요.
- 모호한 양비론이나 뻔한 덕담을 배제하고, 현실적이고 핵심적인 사실 위주로 서술하되 단답형 팩트 나열이 아니라 충분한 설명과 맥락을 담아 풀어내세요.
- 단, 상황에 맞는 짤막한 립서비스는 1문장 이내로만 가볍게 포함하세요.

${hookDesignRule}

[인생 전반 사주 풀이 + 질문 중심 오늘의 운세 원칙]
1. full_reading의 inner_conflict, flow_and_warning, action_advice는 특정 질문 하나에만 매이지 말고 대상의 '인생 전반에 걸친 사주 풀이'로 구성하세요.
   - inner_conflict: 타고난 사주 원국과 기질, 인생 전반에서 반복되는 내면의 긴장과 성향 구조를 충분히 설명하세요.
   - flow_and_warning: 대상의 인생 전반적인 흐름(시기별 변화와 대운·세운의 기복)과 무리하거나 방치할 때 생길 현실적 위험을 구체적으로 풀어내세요.
   - action_advice: 인생 전반의 흐름 속에서 기질의 장점을 살리고 약점을 보완하기 위한 현실적 대처 방향을 설명하세요.
2. full_reading.today_fortune_fact는 인생 전반 풀이와 구분해, 입력된 '질문'에 대한 핵심 설명을 명확하게 작성하세요.
`.trim();

    const userPrompt = isSajuOnly
      ? `
[풀이 유형]: 인생 전반 사주 풀이 + 질문 중심 오늘의 운세
[사주 정보]: ${sajuText}
[질문]: "${question}"

지침:
1. hook_text는 현 상태의 핵심과 이후 풀이가 궁금해지는 포인트를 2문장 내외로 작성하세요.
2. inner_conflict, flow_and_warning, action_advice는 대상의 인생 전반에 걸친 사주 풀이가 되도록 맥락과 설명을 충분히 담아 작성하세요.
3. today_fortune_fact는 위 [질문]("${question}")에 대한 핵심 설명을 작성하세요.
4. JSON 스키마의 모든 필드를 빠짐없이 채우세요.
`.trim()
      : `
[풀이 유형]: 사주 기반 타로 점괘
[사주 정보 - 해석의 토대]: ${sajuText}
[질문자 질문]: "${question}"
[뽑힌 타로 카드]:
${cardDescriptions || '선택된 카드 없음'}

지침:
1. hook_text는 현 상태의 핵심과 상세 풀이가 궁금해지는 포인트를 2문장 내외로 작성하세요.
2. inner_conflict, flow_and_warning, action_advice는 충분한 설명과 맥락을 담아 작성하고, today_fortune_fact에는 질문에 대한 핵심 설명을 작성하세요.
3. JSON 스키마의 모든 필드를 정확히 채워 점괘를 작성하세요.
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
          { role: 'system', content: isSajuOnly ? sajuSystemPrompt : tarotSystemPrompt },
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
      !parsed?.full_reading?.action_advice ||
      !parsed?.full_reading?.today_fortune_fact
    ) {
      throw new Error('Incomplete structured fortune payload');
    }

    return res.status(200).json(parsed);
  } catch (err: any) {
    console.error('Fortune API Error:', err);
    return res.status(500).json({ error: err?.message || 'Internal Server Error' });
  }
}
