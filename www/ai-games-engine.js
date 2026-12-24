(function (window) {
  // Secure server-side AI proxy (keeps GROQ_API_KEY secret on Supabase Edge Function ai-judge)
  const AI_PROXY_URL = 'https://fgpufbrdtweghywootsg.supabase.co/functions/v1/ai-judge';
  const STORAGE_KEY = 'eld5la2_gemini_api_key';
  const MODEL_URL = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent';

  let cachedApiKey = localStorage.getItem(STORAGE_KEY) || '';
  async function loadApiKeyFromFirebase() { return cachedApiKey; }

  let lastAiError = '';
  let lastAiStatus = 0;

  function parseJsonLoose(raw) {
    if (!raw || typeof raw !== 'string') return null;
    try {
      let clean = raw
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .replace(/```json|```/gi, '')
        .trim();
      const first = clean.indexOf('{');
      const last = clean.lastIndexOf('}');
      if (first !== -1 && last > first) clean = clean.slice(first, last + 1);
      clean = clean.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(clean);
    } catch (e) {
      return null;
    }
  }

  function extractProxyText(data) {
    if (!data) return '';
    if (typeof data.text === 'string' && data.text.trim()) return data.text;
    const msg = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof msg === 'string' && msg.trim()) return msg;
    if (typeof data.output === 'string' && data.output.trim()) return data.output;
    if (typeof data.response === 'string' && data.response.trim()) return data.response;
    return '';
  }

  async function callAIOnce(prompt, timeoutMs, temperature) {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    const safeTemp = Math.max(0.05, Math.min(1.2, Number(temperature) || 0.3));
    try {
      const res = await fetch(AI_PROXY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({ prompt, temperature: safeTemp })
      });
      lastAiStatus = res.status;
      if (res.ok) {
        const data = await res.json();
        const text = extractProxyText(data);
        if (text) {
          lastAiError = '';
          return text;
        }
        lastAiError = data && data.error ? String(data.error) : 'empty_ai_response';
      } else {
        const errBody = await res.text().catch(() => '');
        lastAiError = `HTTP_${res.status}${errBody ? ': ' + errBody.slice(0, 220) : ''}`;
      }
    } catch (e) {
      lastAiStatus = 0;
      lastAiError = e && e.name === 'AbortError' ? 'timeout' : String((e && e.message) || e || 'network_error');
    } finally {
      clearTimeout(t);
    }
    return null;
  }

  async function callAI(prompt, timeoutMs = 12000, temperature = 0.6) {
    if (!navigator.onLine) { lastAiError = 'offline'; lastAiStatus = 0; return null; }

    let out = await callAIOnce(prompt, timeoutMs, temperature);
    if (out) return out;

    // One quick retry for transient timeout/502/429
    if (lastAiError === 'timeout' || lastAiStatus === 429 || lastAiStatus >= 500 || lastAiError === 'empty_ai_response') {
      await new Promise(r => setTimeout(r, 400));
      out = await callAIOnce(prompt, Math.max(timeoutMs, 15000), temperature);
      if (out) return out;
    }

    if (!cachedApiKey) return null;
    const c2 = new AbortController();
    const t2 = setTimeout(() => c2.abort(), timeoutMs);
    try {
      const res2 = await fetch(`${MODEL_URL}?key=${encodeURIComponent(cachedApiKey)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: c2.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature }
        })
      });
      if (!res2.ok) return null;
      const d2 = await res2.json();
      return d2?.candidates?.[0]?.content?.parts?.[0]?.text || null;
    } catch (e) {
      return null;
    } finally {
      clearTimeout(t2);
    }
  }

  function pickOffline(type) {
    const enc = window.OFFLINE_ENCYCLOPEDIA;
    if (enc) {
      if (type === 'truth' && enc.truths?.length) return enc.truths[Math.floor(Math.random() * enc.truths.length)];
      if (type === 'dare' && enc.dares?.length) return enc.dares[Math.floor(Math.random() * enc.dares.length)];
      if (type === 'wyr' && enc.wyr?.length) return enc.wyr[Math.floor(Math.random() * enc.wyr.length)];
      if (type === 'trivia' && enc.quizQuestions?.length) {
        const q = enc.quizQuestions[Math.floor(Math.random() * enc.quizQuestions.length)];
        const opts = [q[1], ...q[2]].sort(() => Math.random() - 0.5);
        return { q: q[0], options: opts, answer: q[1] };
      }
    }
    return type === 'trivia'
      ? { q: 'ما هي عاصمة مصر؟', options: ['الإسكندرية', 'القاهرة', 'الجيزة', 'أسوان'], answer: 'القاهرة' }
      : 'إيه أكتر موقف محرج حصلك قدام صحابك؟';
  }

  const AIGamesEngine = {
    setApiKey(key) {
      cachedApiKey = (key || '').trim();
      if (cachedApiKey) localStorage.setItem(STORAGE_KEY, cachedApiKey);
      else localStorage.removeItem(STORAGE_KEY);
    },

    getApiKey: loadApiKeyFromFirebase,

    isOnlineReady() {
      return Boolean(navigator.onLine);
    },
    proxyUrl: AI_PROXY_URL,
    getLastError: () => lastAiError,
    getLastStatus: () => lastAiStatus,
    async checkHealth() {
      const r = await callAI('أرجع JSON فقط: {"ok": true}', 10000, 0.1);
      const p = parseJsonLoose(r);
      return { ok: !!(p && p.ok), status: lastAiStatus, error: lastAiError };
    },

    // 1. AUTOBEES COMPLETE — Strictly grades ALL 6 categories (including جماد / thing!)
    async judgeBusComplete(letter, answers, useAI = true) {
      const catNames = { boy: 'ولد', girl: 'بنت', animal: 'حيوان', plant: 'نبات', thing: 'جماد', country: 'بلاد' };
      const keyAliases = {
        boy: ['boy', 'ولد', 'إنسان', 'انسان'],
        girl: ['girl', 'بنت'],
        animal: ['animal', 'حيوان'],
        plant: ['plant', 'نبات'],
        thing: ['thing', 'جماد', 'object', 'inanimate', 'شيء', 'شئ'],
        country: ['country', 'بلاد', 'بلد', 'دولة']
      };
      const cleanAnswers = {};
      const mapped = {};
      for (const k of Object.keys(catNames)) {
        const val = String((answers && answers[k]) || '').trim();
        cleanAnswers[k] = val;
        mapped[k] = val;
      }

      let offlineFallback = null;
      const getOffline = () => {
        if (!offlineFallback) {
          if (window.OFFLINE_ENCYCLOPEDIA && typeof window.OFFLINE_ENCYCLOPEDIA.judgeAutobeesAll === 'function') {
            offlineFallback = window.OFFLINE_ENCYCLOPEDIA.judgeAutobeesAll(letter, cleanAnswers);
          } else {
            offlineFallback = { results: {}, totalScore: 0 };
          }
        }
        return offlineFallback;
      };

      if (useAI && navigator.onLine) {
        const prompt = `أنت حكم خبير وعادل في لعبة "أوتوبيس كومبليت" المصرية.
الحرف المطلوب: "${letter}"
إجابات اللاعب (بالمفاتيح الإنجليزية الـ6):
${JSON.stringify(mapped)}

القواعد الدقيقة:
1. قيّم كل مفتاح من المفاتيح الـ6 بدون استثناء: boy (ولد)، girl (بنت)، animal (حيوان)، plant (نبات)، thing (جماد)، country (بلاد).
2. كل كلمة لازم تبدأ بالحرف "${letter}" (مع مراعاة أ/إ/آ/ا و الـ التعريف وتاء مربوطة/هاء مثل ثرية/ثريا).
3. اقبل أي إجابة عربية أو مصرية صحيحة ومعروفة حتى لو كانت عامية أو عصرية أو غير مشهورة:
   - "boy" (ولد): أي اسم مذكر عربي/مصري أو عالمي معروف.
   - "girl" (بنت): أي اسم مؤنث عربي/مصري حتى لو بصيغة كتابة بديلة (مثل: ثرية أو ثريا، أميرة، منة، إلخ).
   - "animal" (حيوان): أي حيوان أو طائر أو حشرة أو سمكة أو زاحف.
   - "plant" (نبات): أي نبات، فاكهة، خضار، فاكهة مجففة، توابل، عشب، حبوب أو بقوليات (مثل: زبيب، زعتر، زيتون، زنجبيل، تمر، فول، إلخ).
   - "thing" (جماد): أي شيء غير حي ملموس، أداة، جهاز، إلكترونيات، أو ملابس (مثل: فلاشة، شاحن، راوتر، موبايل، زي/ملابس، فستان، باب، كرسي، مفتاح، قلم، إلخ).
   - "country" (بلاد): أي دولة أو مدينة مشهورة.
4. لو الكلمة فارغة = valid:false, score:0, reason:"فاضي".
5. لا ترفض إجابة صحيحة لمجرد أنها قصيرة (مثل: زي، دب، رز، فول) أو عامية مصرية (مثل: فلاشة).
6. أعط 10 نقاط لكل إجابة صحيحة و 0 لأي إجابة خطأ أو ليست من الفئة أو لا تبدأ بالحرف "${letter}".
أرجع JSON فقط بهذا الشكل بالظبط بدون أي شرح:
{
  "results": {
    "boy": {"valid": true, "score": 10, "reason": "صحيحة"},
    "girl": {"valid": false, "score": 0, "reason": "فاضي"},
    "animal": {"valid": true, "score": 10, "reason": "صحيحة"},
    "plant": {"valid": true, "score": 10, "reason": "صحيحة"},
    "thing": {"valid": true, "score": 10, "reason": "جماد صحيح"},
    "country": {"valid": true, "score": 10, "reason": "صحيحة"}
  },
  "totalScore": 50
}`;
        let rawJudge = await callAI(prompt, 18000, 0.1);
        let parsed = parseJsonLoose(rawJudge);
        if (!parsed || !parsed.results) {
          lastAiError = lastAiError || 'bad_json';
          rawJudge = await callAI(prompt, 18000, 0.1);
          parsed = parseJsonLoose(rawJudge);
        }
        if (parsed && parsed.results && typeof parsed.results === 'object') {
          const finalResults = {};
          let sum = 0;
          for (const k of Object.keys(catNames)) {
            const val = cleanAnswers[k];
            if (!val) {
              finalResults[k] = { valid: false, score: 0, reason: 'فاضي' };
              continue;
            }
            let r = null;
            for (const alias of keyAliases[k]) {
              if (parsed.results[alias] && typeof parsed.results[alias] === 'object') {
                r = parsed.results[alias];
                break;
              }
            }
            // If AI omitted any category (like 'thing'), fill from offline dictionary so nothing is ever skipped!
            if (!r) {
              const off = getOffline();
              r = (off.results && off.results[k]) || { valid: false, score: 0, reason: 'لم يتم التحقق' };
            }
            const isValid = Boolean(r.valid || Number(r.score) > 0);
            const sc = isValid ? 10 : 0;
            finalResults[k] = { valid: isValid, score: sc, reason: String(r.reason || (isValid ? 'صحيحة' : 'خطأ')) };
            sum += sc;
          }
          return { results: finalResults, totalScore: sum, source: 'ai' };
        }
      }

      const off = getOffline();
      off.source = 'offline_encyclopedia';
      if (navigator.onLine && lastAiError) off.error = lastAiError;
      return off;
    },

    // 2. FAMILY FEUD (إجابات الجمهور) — Grade answer + Generate fresh round
    async judgeFeudAnswer(question, userAnswer, optionsList) {
      const clean = String(userAnswer || '').trim();
      if (!clean || !Array.isArray(optionsList) || !optionsList.length) return { matchedIndex: -1, source: 'none' };
      if (!navigator.onLine) return { matchedIndex: -1, source: 'offline' };
      const numbered = optionsList.map((o, i) => `${i}: "${o.text}"${o.revealed ? ' (مكشوفة)' : ''}`).join('\n');
      const prompt = `أنت حكم ذكي في لعبة "إجابة الجمهور" (Family Feud) باللهجة المصرية.
السؤال: "${question}"
إجابة اللاعب: "${clean}"
الإجابات المتاحة (اختر فقط من غير المكشوفة):
${numbered}

إذا كانت إجابة اللاعب تطابق معنى إحدى الإجابات غير المكشوفة (حتى لو بمرادف مصري أو صياغة أخرى)، أرجع رقمها.
أرجع JSON فقط:
{"matchedIndex": -1, "reason": "سبب قصير"}`;
      const raw = await callAI(prompt, 6000, 0.2);
      const parsed = parseJsonLoose(raw);
      if (parsed) {
        const idx = Number(parsed.matchedIndex);
        if (Number.isInteger(idx) && idx >= 0 && idx < optionsList.length && !optionsList[idx].revealed) {
          return { matchedIndex: idx, reason: parsed.reason || 'مطابقة بالذكاء الاصطناعي', source: 'ai' };
        }
        if (parsed.matchedIndex === -1) {
          return { matchedIndex: -1, reason: parsed.reason || 'غير مطابقة', source: 'ai' };
        }
      }
      return { matchedIndex: -1, source: 'offline' };
    },

    async generateFeudRound(excludeList = []) {
      const excluded = Array.isArray(excludeList) ? excludeList.filter(Boolean).slice(-40) : [];
      const exclNorm = new Set(excluded.map(s => String(s).trim().toLowerCase()));
      const topics = [
        'المواصلات والزحمة في مصر', 'الفطار والعشا المصري', 'المصيف والبحر', 'المطبخ وأدواته',
        'أيام المدرسة والامتحانات', 'الشغل والمديرين', 'الجيم والرياضة', 'السينما والمسلسلات',
        'الأفراح والخطوبة', 'رمضان والعيد', 'القعدة على القهوة', 'الموبايل والسوشيال ميديا',
        'كرة القدم والتشجيع', 'السفر والمطار', 'السوق والشوبينج', 'البيت والجيران',
        'الشتاء والجو البارد', 'المواقف المحرجة', 'الطفولة والذكريات', 'الدكتور والصيدلية',
        'المطاعم والدليفري', 'العربية والسواقة', 'الحفلات والخروجات', 'العادات المصرية'
      ];
      const topic = topics[Math.floor(Math.random() * topics.length)];
      const banTxt = excluded.length ? `\nممنوع تماماً تكرار أو تقليد أي من هذه الأسئلة: ${excluded.slice(-25).join(' | ')}` : '';
      const prompt = `أنشئ سؤالاً واحداً مبتكراً ومختلفاً وغير مكرر للعبة "إجابة الجمهور" (Family Feud) باللهجة المصرية حول موضوع: "${topic}" مع أشهر 5 إجابات شائعة (كلمة أو كلمتين لكل إجابة) ومجموع نقاطها حوالي 100.${banTxt}
أرجع JSON فقط بهذا الشكل:
{"q": "السؤال؟", "a": [["إجابة 1", 35], ["إجابة 2", 25], ["إجابة 3", 18], ["إجابة 4", 12], ["إجابة 5", 10]]}`;
      const raw = await callAI(prompt, 7500, 0.98);
      const parsed = parseJsonLoose(raw);
      if (parsed && parsed.q && Array.isArray(parsed.a) && parsed.a.length >= 4) {
        const qText = String(parsed.q).trim();
        if (exclNorm.has(qText.toLowerCase())) return null;
        const cleanA = parsed.a.slice(0, 5).map(x => [String(x[0] || '').trim(), Math.max(5, Number(x[1]) || 10)]).filter(x => x[0]);
        if (cleanA.length >= 4) return { q: qText, a: cleanA, source: 'ai' };
      }
      return null;
    },

    // 3. SPY (الجاسوس) — Generate fresh Egyptian secret word/place
    async generateSpyItem() {
      const cats = ['مكان في مصر', 'أكلة مصرية أو شعبية', 'مهنة مشهورة', 'حيوان أو كائن', 'وسيلة مواصلات أو مكان ترفيه'];
      const cat = cats[Math.floor(Math.random() * cats.length)];
      const prompt = `اعطني كلمة سرية واحدة جديدة وممتعة للعبة "الجاسوس" باللهجة المصرية من فئة: "${cat}".
أرجع JSON فقط:
{"item": "الاسم مع إيموجي واحد", "category": "${cat}"}`;
      const raw = await callAI(prompt, 6000, 0.9);
      const parsed = parseJsonLoose(raw);
      if (parsed && parsed.item) {
        return { text: String(parsed.item).trim(), category: String(parsed.category || cat), source: 'ai' };
      }
      return null;
    },

    // 4. TABOO (كلمة السر) — Generate NON-REPEATING target card + 5 forbidden words
    async generateTabooCard(excludeList = []) {
      const excluded = Array.isArray(excludeList) ? excludeList.filter(Boolean).slice(-60) : [];
      const exclNorm = new Set(excluded.map(s => String(s).trim().toLowerCase()));
      const themes = [
        'أكل ومشروبات مصرية', 'أماكن ومناطق في مصر', 'تكنولوجيا وموبايل وإنترنت', 'أفلام ومسلسلات ومشاهير',
        'رياضة وألعاب وكورة', 'مهن ووظائف وشغل', 'سفر ومواصلات وسيارات', 'حيوانات وطيور وطبيعة',
        'مدرسة وجامعة وامتحانات', 'مناسبات وأعياد وأفراح', 'البيت والأثاث والأجهزة', 'ملابس وموضة وإكسسوارات',
        'أدوات ومستلزمات يومية', 'خروجات وترفيه وملاهي', 'الصيف والبحر والمصيف', 'الشتاء والجو البارد',
        'الشغل والمكتب والاجتماعات', 'مواقف وعادات مصرية'
      ];
      const theme = themes[Math.floor(Math.random() * themes.length)];
      const banTxt = excluded.length ? `\nممنوع تماماً تكرار أي من هذه الكلمات: ${excluded.slice(-45).join('، ')}` : '';
      const prompt = `أنشئ بطاقة واحدة جديدة ومبتكرة وغير مكررة للعبة "كلمة السر" (Taboo) باللهجة المصرية من فئة: "${theme}".${banTxt}
أرجع JSON فقط بهذا الشكل:
{"w": "الكلمة المطلوب شرحها", "f": ["ممنوع1", "ممنوع2", "ممنوع3", "ممنوع4", "ممنوع5"]}`;
      const raw = await callAI(prompt, 7500, 0.98);
      const parsed = parseJsonLoose(raw);
      if (parsed && parsed.w && Array.isArray(parsed.f) && parsed.f.length >= 5) {
        const wText = String(parsed.w).trim();
        if (exclNorm.has(wText.toLowerCase())) return null;
        return { w: wText, f: parsed.f.slice(0, 5).map(x => String(x).trim()), source: 'ai' };
      }
      return null;
    },

    // 5. EMOJI QUIZ (أعلام وأفلام) — Generate NON-REPEATING movie/flag emoji puzzle
    async generateEmojiQuiz(deckType = 'mixed', excludeList = []) {
      const excluded = Array.isArray(excludeList) ? excludeList.filter(Boolean).slice(-40) : [];
      const exclNorm = new Set(excluded.map(s => String(s).trim().toLowerCase()));
      const pickMovies = deckType === 'movies' || (deckType === 'mixed' && Math.random() < 0.6);
      const movieEras = ['كوميدي من التسعينات', 'أكشن مصري حديث', 'كلاسيكي أبيض وأسود', 'كوميدي مع أحمد حلمي أو محمد هنيدي', 'فيلم مع عادل إمام', 'دراما أو رومانسي مصري', 'فيلم مع كريم عبدالعزيز أو أحمد عز', 'فيلم مصري من آخر 10 سنين'];
      const flagRegions = ['أوروبا', 'أمريكا الجنوبية', 'آسيا (بدون اليابان)', 'أفريقيا', 'الدول العربية', 'أمريكا الشمالية أو الكاريبي', 'أوقيانوسيا'];
      const hint = pickMovies
        ? movieEras[Math.floor(Math.random() * movieEras.length)]
        : flagRegions[Math.floor(Math.random() * flagRegions.length)];
      const banTxt = excluded.length ? `\nممنوع تماماً تكرار أي من هذه الإجابات: ${excluded.join('، ')}` : '';
      const prompt = pickMovies
        ? `أنشئ لغز واحد جديد ومختلف لفيلم مصري من نوع (${hint}) ممثَّل بـ 3 إيموجي مع 4 خيارات.${banTxt}
أرجع JSON فقط:
{"q": "3 إيموجي فقط", "a": "اسم الفيلم الصحيح", "o": ["اسم الفيلم الصحيح", "فيلم2", "فيلم3", "فيلم4"]}`
        : `أنشئ سؤال علم دولة واحد جديد ومختلف (تجنب اليابان ومصر وفرنسا وأمريكا إلا لو غير موجودين) من قارة/منطقة (${hint}) مع كود الدولة ISO ثنائي الأحرف lowercase.${banTxt}
أرجع JSON فقط:
{"q": "إيموجي علم واحد", "code": "de", "a": "اسم الدولة الصحيح", "o": ["اسم الدولة الصحيح", "دولة2", "دولة3", "دولة4"]}`;
      const raw = await callAI(prompt, 6500, 1.05);
      const parsed = parseJsonLoose(raw);
      if (parsed && parsed.q && parsed.a && Array.isArray(parsed.o) && parsed.o.length === 4) {
        const ans = String(parsed.a).trim();
        if (exclNorm.has(ans.toLowerCase())) return null; // Reject duplicate!
        const out = { q: String(parsed.q).trim(), a: ans, o: parsed.o.map(x => String(x).trim()), kind: pickMovies ? 'movie' : 'flag', source: 'ai' };
        if (parsed.code && /^[a-zA-Z]{2}$/.test(String(parsed.code).trim())) out.code = String(parsed.code).trim().toLowerCase();
        return out;
      }
      return null;
    },

    // 6. FREE-TEXT AI GRADER (works for Emoji Quiz / Quiz War typed answers too)
    async judgeFreeAnswer(question, expectedAnswer, userAnswer) {
      const clean = String(userAnswer || '').trim();
      if (!clean) return { correct: false, reason: 'فاضي', source: 'local' };
      if (navigator.onLine) {
        const prompt = `أنت حكم ألعاب ذكي.
السؤال: "${question}"
الإجابة النموذجية: "${expectedAnswer}"
إجابة اللاعب: "${clean}"
هل إجابة اللاعب صحيحة (مع السماح باختلافات إملائية بسيطة أو نفس المعنى باللهجة المصرية)؟
أرجع JSON فقط:
{"correct": true, "reason": "سبب قصير"}`;
        const raw = await callAI(prompt, 5500, 0.2);
        const parsed = parseJsonLoose(raw);
        if (parsed && typeof parsed.correct === 'boolean') {
          return { correct: parsed.correct, reason: String(parsed.reason || ''), source: 'ai' };
        }
      }
      const norm = s => String(s || '').toLowerCase().replace(/[\sالـأإآةى]/g, '').trim();
      return { correct: norm(clean) === norm(expectedAnswer), reason: 'تصحيح محلي', source: 'offline' };
    },

    // 7. TRUTH/DARE/WYR & QUIZ WAR (حرب المعرفة + صراحة أو تحدي)
    async generateQuestion(type = 'trivia', topic = 'معلومات عامة متنوعة') {
      if (navigator.onLine) {
        if (type === 'truth' || type === 'dare' || type === 'wyr') {
          const label = type === 'truth' ? 'صراحة' : (type === 'dare' ? 'تحدي' : 'لو خيروك');
          const prompt = `اعطني سؤال "${label}" واحد جديد وممتع ومناسب للشباب باللهجة المصرية، في سطر واحد فقط بدون مقدمات أو ترقيم.`;
          const text = await callAI(prompt, 6000, 0.9);
          if (text && text.trim().length > 5) return { text: text.replace(/^["']|["']$/g, '').trim(), source: 'ai' };
        } else {
          const prompt = `اعطني سؤال معلومات عامة واحد جديد وممتع من مستوى متوسط/صعب عن "${topic}" باللغة العربية.
أرجع JSON فقط بهذا الشكل:
{"q": "السؤال", "options": ["خيار1", "خيار2", "خيار3", "خيار4"], "answer": "الإجابة الصحيحة"}`;
          const raw = await callAI(prompt, 6500, 0.8);
          const parsed = parseJsonLoose(raw);
          if (parsed && parsed.q && Array.isArray(parsed.options) && parsed.options.length >= 4 && parsed.answer) {
            parsed.source = 'ai';
            return parsed;
          }
        }
      }
      const off = pickOffline(type);
      return (type === 'trivia') ? { ...off, source: 'offline' } : { text: off, source: 'offline' };
    }
  };

  window.AIGamesEngine = AIGamesEngine;
  loadApiKeyFromFirebase();
})(window);
