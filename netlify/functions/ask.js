import { GoogleGenAI } from '@google/genai';

export default async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  try {
    const { query } = await req.json();
    if (!query || !query.trim()) {
      return Response.json({ error: 'الرجاء كتابة سؤال أولاً.' }, { status: 400 });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return Response.json({ error: 'مفتاح GEMINI_API_KEY غير موجود في إعدادات Netlify.' }, { status: 500 });
    }

    // إجبار الاتصال بسيرفرات Google الرسمية مباشرة لتجاوز بوابة Netlify AI Gateway
    const ai = new GoogleGenAI({
      apiKey: apiKey,
      httpOptions: {
        baseUrl: 'https://generativelanguage.googleapis.com'
      }
    });

    const MODEL_NAME = 'gemini-2.5-flash';

    // 1. تحديد اسم الصفحة الإنجليزية
    const searchPlan = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: `المستخدم يسأل بالعربية: "${query}".
      أريد البحث في موقع A Wiki of Ice and Fire (awoiaf.westeros.org).
      استخرج اسم الشخصية أو القلعة أو الحدث الرئيسي باللغة الإنجليزية كما يظهر في عنوان صفحات الويكي الإنجليزية (مثل: Eddard Stark أو Harrenhal أو Petyr Baelish أو Jon Snow).
      أرجع الاسم الإنجليزي فقط بدون أي كلام إضافي أو علامات ترقيم.`,
    });

    const searchTerm = searchPlan.text.trim();

    // 2. جلب محتوى الصفحة مباشرة عبر API الويكي الرسمي
    const wikiApiUrl = `https://awoiaf.westeros.org/api.php?action=query&prop=extracts&explaintext=1&titles=${encodeURIComponent(searchTerm)}&redirects=1&format=json`;
    
    const wikiRes = await fetch(wikiApiUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'application/json'
      }
    });

    if (!wikiRes.ok) {
      return Response.json({ error: `موقع الموسوعة رفض الاتصال (كود: ${wikiRes.status})` }, { status: 502 });
    }

    const wikiData = await wikiRes.json();
    const pages = wikiData?.query?.pages || {};
    const pageId = Object.keys(pages)[0];
    const page = pages[pageId];

    if (!page || pageId === '-1' || !page.extract) {
      return Response.json({
        answer: `عذراً، لم أتمكن من العثور على صفحة مطابقة لـ (${searchTerm}) في موسوعة A Wiki of Ice and Fire.`
      });
    }

    const pageTitle = page.title;
    const pageUrl = `https://awoiaf.westeros.org/index.php/${encodeURIComponent(pageTitle.replace(/ /g, '_'))}`;
    const cleanText = page.extract.slice(0, 45000);

    // 3. الترجمة أو الإجابة بناءً على النص المستخرج فقط
    const finalResponse = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: `أنت باحث ومترجم متخصص حصرياً في موسوعة A Wiki of Ice and Fire.
      اعتمد **فقط وحصرياً** على النص المستخرج أدناه من الصفحة.
      
      القواعد الصارمة:
      1. التزم بالحقائق والأسماء والأرقام والتواريخ الموجودة في النص فقط. يُمنع منعاً باتاً إضافة أي معلومة من خارج النص أو من المسلسل التلفزيوني.
      2. إذا لم تجد الإجابة في النص المرفق، قل بوضوح وصراحة: "هذه المعلومة غير متوفرة في هذه الصفحة من الموسوعة."
      3. إذا كان السؤال يطلب "قصة شخصية" (أو سيرة شخصية): ابحث عن قسم "History" في النص المرفق، وقم بترجمته إلى اللغة العربية بأسلوب سردي قصصي فصيح وممتع **كما هو بالكامل**، دون أي تلخيص أو حذف أو اختصار أو تغيير في الأحداث.
      4. إذا كان السؤال استفساراً عن حدث أو معلومة في الرواية: أجب بالعربية إجابة دقيقة ومباشرة مبنية على النص فقط.
      5. في نهاية إجابتك دائماً، اكتب سطراً جديداً واذكر المصدر بهذا الشكل:
      المصدر: ${pageTitle}
      الرابط: ${pageUrl}

      سؤال المستخدم: "${query}"

      النص المستخرج من الموسوعة:
      ${cleanText}`
    });

    return Response.json({ answer: finalResponse.text });

  } catch (error) {
    console.error(error);
    return Response.json(
      { error: `تفاصيل الخطأ: ${error.message}` },
      { status: 500 }
    );
  }
};
