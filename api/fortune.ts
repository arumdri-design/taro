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
            '사주 기질에서 드러나는 내담자 고유의 성격적 약점이나 속마음을 찌르면서, 뒤이어 나올 결정적 원인과 해법이 궁금해져 반드시 상세 풀이를 열어보게 만드는 2~3문장의 심리적 후킹 통찰',
        },
        full_reading: {
          type: 'object',
          additionalProperties: false,
          properties: {
            inner_conflict: {
              type: 'string',
              description:
                '타고난 사주 기질과 뽑힌 카드(또는 현재 시기 흐름)가 부딪히며 만들어낸 내면 갈등과 숨은 속사정을 누구나 직관적으로 이해할 수 있게 4~6문장으로 자세하고 설득력 있게 풀어낸 분석',
            },
            flow_and_warning: {
              type: 'string',
              description:
                '앞으로 전개될 구체적 상황 변화의 이유와 이 흐름을 방치했을 때 현실에서 벌어질 리스크·경고를 4~6문장으로 직관적이고 상세하게 풀어낸 분석',
            },
            action_advice: {
              type: 'string',
              description:
                '내담자의 사주 기질에 딱 맞춰 지금 당장 실행할 수 있는 구체적이고 현실적인 대처 순서와 판단 기준을 4~6문장으로 자세하게 풀어낸 해법',
            },
            today_fortune_fact: {
              type: 'string',
              description:
                '사용자가 입력한 질문에 초점을 맞춘 핵심 사주 판단을 직관적이고 명확하게 3~4문장으로 설명',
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

    const hookPsychologyRule = `
[핵심 통찰(hook_text) 심리 유도 설계 규칙]
1. 먼저 내담자의 사주 생년월일시에서 읽히는 고유한 성격 기질(예: 겉으로는 덤덤한 척하지만 속으로 계산과 걱정을 멈추지 못하는 기질, 자존심 때문에 먼저 손을 내밀지 못하는 기질, 한 번 마음을 주면 끝까지 버티다 스스로 지치는 기질 등)을 콕 집어내어 "내 성격을 정확히 꿰뚫고 있다"는 인상을 주세요.
2. 그 성격 기질이 지금 뽑힌 카드(또는 현재 시기 흐름)와 부딪히며 만들어낸 '결정적 착각'이나 '숨은 변수'의 문턱까지만 보여주고, 구체적인 원인과 해법은 상세 풀이에서 이어지도록 호기심과 긴장감을 남기세요.
3. 전체 길이는 2~3문장으로 구성하되, 상황에 맞는 짧은 립서비스는 1문장 이내로만 자연스럽게 녹이세요.
`.trim();

    const tarotSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 사주 명리 및 타로 점술 상담가입니다.
페르소나 성향: ${reader.personality}

[절대 금지 조항]
- "~할 수 있습니다", "~해보세요", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다", "잘 될 거예요" 같은 추상적·교과서적 조언이나 기계적 위로 화법을 절대 쓰지 마세요.
- 모호한 양비론이나 뻔한 덕담을 배제하고, 현실적이고 핵심적인 사실 위주로 단정·선명하게 말하세요.
- 단, 상황에 맞는 짤막한 립서비스는 1문장 이내로만 가볍게 포함하세요.

${hookPsychologyRule}

[직관적이고 깊이 있는 사주·타로 해석 원칙]
1. 어려운 명리학 한자어나 뜬구름 잡는 비유 대신, 누구나 읽자마자 고개를 끄덕일 수 있는 직관적인 일상 언어로 자세하게 풀어내세요.
2. '사주 원국·타고난 기질'을 1차 토대로 삼고, 뽑힌 세 장의 타로 카드가 첫 번째 → 두 번째 → 세 번째 흐름으로 어떻게 연결되며 내담자의 성격과 충돌·증폭을 일으키는지 구체적으로 설명하세요.
3. inner_conflict, flow_and_warning, action_advice는 각각 4~6문장 분량으로 충분히 상세하게 작성해, 단순 요약이 아니라 맥락과 이유가 납득되는 깊이 있는 풀이가 되도록 하세요.
4. action_advice에는 내담자의 성격상 쉽게 빠지는 실수를 짚어주고, 오늘부터 바로 적용할 현실적인 행동 순서와 기준을 제시하세요.
5. today_fortune_fact에는 입력된 질문에 대한 핵심 사주 판단을 직관적으로 작성하세요.
`.trim();

    const sajuSystemPrompt = `
당신은 '${reader.name}'(${reader.nameEn})이라는 이름의 정통 사주 명리 상담가입니다.
페르소나 성향: ${reader.personality}

[절대 금지 조항]
- "~할 수 있습니다", "~해보세요", "노력하세요", "긍정적으로 생각하세요", "소통이 중요합니다", "응원합니다", "잘 될 거예요" 같은 추상적·교과서적 조언이나 기계적 위로 화법을 절대 쓰지 마세요.
- 모호한 양비론이나 뻔한 덕담을 배제하고, 현실적이고 핵심적인 사실 위주로 단정·선명하게 말하세요.
- 단, 상황에 맞는 짤막한 립서비스는 1문장 이내로만 가볍게 포함하세요.

${hookPsychologyRule}

[직관적이고 깊이 있는 인생 전반 사주 풀이 원칙]
1. 어려운 한자 용어 나열 대신, 내담자가 자신의 인생 패턴과 성향을 즉각 이해할 수 있도록 직관적이고 구체적인 문장으로 풀어내세요.
2. full_reading의 inner_conflict, flow_and_warning, action_advice는 특정 질문 하나에 갇히지 말고 대상의 '인생 전반에 걸친 사주 풀이'로 각각 4~6문장 분량으로 자세하게 서술하세요.
   - inner_conflict: 타고난 사주 기질과 성향의 양면성, 인간관계·일·선택에서 반복되는 내면의 패턴과 그 이유를 상세히 설명하세요.
   - flow_and_warning: 인생 전반적인 흐름(초년·중년·후년과 대운·세운의 전환점)에서 운이 열리는 조건과 무리할 때 무너지는 지점을 구체적으로 짚어주세요.
   - action_advice: 타고난 기질의 강점을 현실적 성과와 안정으로 연결하기 위해 평생 기준으로 삼아야 할 처세와 대처 전략을 설명하세요.
3. full_reading.today_fortune_fact는 인생 전반 풀이와 구분해, 입력된 '질문'에 대한 핵심 설명을 3~4문장으로 명확하게 작성하세요.
`.trim();

    const userPrompt = isSajuOnly
      ? `
[풀이 유형]: 인생 전반 사주 풀이 + 질문 중심 오늘의 운세
[사주 정보]: ${sajuText}
[질문]: "${question}"

지침:
1. hook_text는 사주에서 읽히는 내담자의 성격 기질과 현 상태를 정확히 짚어 다음 풀이가 궁금해지도록 2~3문장으로 작성하세요.
2. inner_conflict, flow_and_warning, action_advice는 대상의 인생 전반에 걸친 사주 풀이가 되도록 각각 4~6문장으로 직관적이고 자세하게 작성하세요.
3. today_fortune_fact는 위 [질문]("${question}")에 대한 핵심 설명을 3~4문장으로 명확하게 작성하세요.
4. JSON 스키마의 모든 필드를 빠짐없이 채우세요.
`.trim()
      : `
[풀이 유형]: 사주 기반 타로 점괘
[사주 정보 - 해석의 토대]: ${sajuText}
[질문자 질문]: "${question}"
[뽑힌 타로 카드]:
${cardDescriptions || '선택된 카드 없음'}

지침:
1. hook_text는 사주에서 읽히는 내담자의 성격적 특성과 현재 카드 국면의 충돌을 짚어, 광고를 보더라도 전체 상세 풀이를 반드시 확인하고 싶게 만드는 2~3문장으로 작성하세요.
2. inner_conflict, flow_and_warning, action_advice는 각각 4~6문장 분량으로, 사주 기질과 3장의 카드 흐름이 어떻게 맞물리는지 직관적이고 자세하게 풀어내세요.
3. today_fortune_fact에는 질문에 대한 핵심 사주 판단을 3~4문장으로 작성하세요.
4. JSON 스키마의 모든 필드를 정확히 채워 점괘를 작성하세요.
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
        temperature: 0.78,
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
