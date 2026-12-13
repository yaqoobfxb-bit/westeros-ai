import { GoogleGenAI } from '@google/genai';

export default async (req) => {
  // السماح بطلبات POST فقط
  if (req.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  try {
    const { query } = await req.json();
    if (!query || !query.trim()) {
      return Response.json({ error: 'الرجاء كتابة سؤال أولاً.' }, { status: 400 });
    }

    // جلب مفتاح API المخفي من إعدادات Netlify
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    // 1. استخدام الذكاء الاصطناعي لتحديد اسم الصفحة الإنجليزية المناسبة في ويكي ويستروس
    const searchPlan = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `المستخدم يسأل بالعربية: "${query}".
      أريد البحث في موقع A Wiki of Ice and Fire (awoiaf.westeros.org).
      استخرج اسم الشخصية أو القلعة أو الحدث الرئيسي باللغة الإنجليزية كما يظهر في عنوان صفحات الويكي الإنجليزية (مثل: Eddard Stark أو Harrenhal أو Petyr Baelish أو Red Wedding).
      أرجع الاسم الإنجليزي فقط بدون أي كلام إضافي أو علامات ترقيم.`,
    });

    const searchTerm = searchPlan.text.trim();

    // 2. البحث في واجهة موقع ويكي ويستروس لجلب الرابط الدقيق للصفحة
    const wikiApiUrl = `https://awoiaf.westeros.org/api.php?action=opensearch&search=${encodeURIComponent(searchTerm)}&limit=1&namespace=0&format=json`;
    const wikiSearchRes = await fetch(wikiApiUrl, {
      headers: { 'User-Agent': 'WesterosArabicBot/1.0' }
    });
    const wikiSearchData = await wikiSearchRes.json();

    const pageTitle = wikiSearchData[1]?.[0];
    const pageUrl = wikiSearchData[3]?.[0];

    if (!pageTitle || !pageUrl) {
      return Response.json({
        answer: 'عذراً، لم أتمكن من العثور على صفحة مطابقة لهذا الموضوع في موسوعة A Wiki of Ice and Fire.'
      });
    }

    // 3. جلب محتوى الصفحة الفعلي من الموقع
    const pageRes = await fetch(pageUrl, {
      headers: { 'User-Agent': 'WesterosArabicBot/1.0' }
    });
    const html = await pageRes.text();

    // تنظيف كود HTML واستخراج النص الصافي فقط لتسهيل القراءة على الذكاء الاصطناعي
    const cleanText = html
      .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 45000); // أخذ أول 45 ألف حرف لضمان شمول قسم History بالكامل

    // 4. إرسال النص المستخرج للذكاء الاصطناعي لتنفيذ المطلوب بدقة صارمة
    const finalResponse = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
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
      { error: 'حدث خطأ أثناء الاتصال بالموسوعة أو الذكاء الاصطناعي. حاول مرة أخرى.' },
      { status: 500 }
    );
  }
};
