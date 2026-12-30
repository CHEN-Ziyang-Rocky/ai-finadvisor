import { events, topics, verifiedFiling, anchorFor, currenciesFor } from './generated/match';
import { dividendNotice } from './generated/evidence';

const names = {
  AAPL: /\b(?:aapl|apple)\b|苹果/i,
  AMZN: /\b(?:amzn|amazon)\b|亚马逊/i,
  NVDA: /\b(?:nvda|nvidia|huang)\b|英伟达|黄仁勋/i,
  MSFT: /\b(?:msft|microsoft)\b|微软/i,
  META: /\b(?:meta|facebook)\b|脸书/i,
  GOOGL: /\b(?:googl?|alphabet|google)\b|谷歌/i,
  TSLA: /\b(?:tsla|tesla)\b|特斯拉/i,
};
const intents = [
  [/\bdividends?\b|分红|股息|派息/i, ['dividend']],
  [/\b(?:earnings|quarterly results)\b|财报|季度业绩/i, ['earnings']],
  [/\b(?:deliveries|production figures)\b|交付量?|产量/i, ['deliveries']],
  [
    /\b(?:export(?:s| restrictions| controls| limits| ban)?|h20|h100|a100|h800|a800)\b|出口(?:禁令|管制|限制|许可)?/i,
    ['export'],
  ],
  [/\b(?:ceo|huang|chief executive)\b|首席执行官|黄仁勋/i, ['ceo', 'ceo-return']],
  [/\b(?:antitrust|competition ruling)\b|反垄断/i, ['competition']],
  [
    /\b(?:bonds?|senior notes|note offering|debt offering|denominated notes|(?:usd|eur|cad|jpy|gbp|dollar|sterling|euro|yen) notes)\b|债券|发债|(?:美元|欧元|英镑|加元|加拿大元|日元)(?:计价)?(?:债|票据)/i,
    ['notes'],
  ],
  [/\b(?:acquisition|merger)\b|收购|并购/i, ['acquisition', 'talks-end']],
  [/\b(?:compensation|executive pay)\b|薪酬/i, ['pay']],
  [/\b(?:shareholder vote|annual meeting)\b|股东大会/i, ['vote']],
];
const issuersFor = (q) => Object.keys(names).filter((t) => names[t].test(q));
const bondCurrencies = {
  USD: /\b(?:usd|u\.?s\.? dollars?)\b|\bus\$|美元/i,
  EUR: /\b(?:eur|euros?)\b|欧元|€/i,
  GBP: /\b(?:gbp|sterling|british pounds?)\b|英镑|£/i,
  CAD: /\b(?:cad|canadian dollars?)\b|加元|加拿大元|\bc\$/i,
  JPY: /\b(?:jpy|yen)\b|日元/i,
};
// Never drop an explicit out-of-scope currency and return the newest issue.
// Some ISO codes are also ordinary English words in a search question.
const currencyCodes = new Set(
  (Intl.supportedValuesOf?.('currency') || []).map((value) => value.toLowerCase())
);
function unsupportedTerms(q) {
  const words = q.match(/\b[a-z]{3}\b/g) || [];
  if (
    words.some(
      (word) =>
        currencyCodes.has(word) &&
        !Object.hasOwn(bondCurrencies, word.toUpperCase()) &&
        !['all', 'top', 'try', 'pen', 'gel', 'mad', 'cop'].includes(word)
    )
  )
    return true;
  return /\b(?:aud|chf|nzd|hkd|cny|rmb|sgd|inr|brl|mxn|krw|sek|nok|dkk|twd|francs?|yuan|won|rupees?|krona|kronor|australian|swiss|exclude|except|not|without|or)\b|[¥￥₹₩]|排除|不含|或/.test(
    q
  );
}
// The index can resolve a small set of bilingual prompts. Never drop a name
// or an unfamiliar subject simply because the title index is in English.
const knownChinese = [
  /分红|股息|派息|宣派|宣布/g,
  /(?:美元|欧元|英镑|加拿大元|加元|日元)(?:计价)?(?:债券?|票据)?|发行/g,
  /[一二两三四五六七八九十]+(?:个)?(?:交易日|天|周|月)/g,
  /苹果|亚马逊|英伟达|黄仁勋|微软|脸书|谷歌|特斯拉|美光|无人机/g,
  /首席执行官|股东大会|季度业绩|财报|交付量?|产量|出口|限制|许可|管制|禁令|芯片|复职|回归|辞职|离职|踢出|免职|开除|反垄断|债券|发债|收购|并购|薪酬/g,
  /重大事件|发生了什么|公告|新闻|消息|发布|披露|监管|历史|最新|最近|上次|过去|之前|当时|这次|今天|本周|近期|类似|事件|查找|查询|搜索|试算|模拟|计算|查看|分析|比较|看看|回放|假设|如果|再次|再度|受到|遭遇|出现|持有|持仓|仓位|股票|股价|投资|组合|风险|收益率?|损失|表现|变化|影响|冲击|下跌|下降|上涨|跌幅|涨幅|涨|跌|交易日|怎样|怎么样|如何|什么|多少|哪些|有没有|一下|公司|美国|美股/g,
  /[我你请帮给想看查问一下的对中和或在有会是被受后前大概多了吗呢个天日时及与再新]/g,
];
function unsupportedChinese(q) {
  return /[\u3400-\u9fff]/.test(knownChinese.reduce((s, re) => s.replace(re, ' '), q));
}
export const eventQuestion = (q) =>
  /\b\d{10}-\d{2}-\d{6}\b/.test(q) ||
  /\b(?:news|headlines?|announcements?|events?|press release|partnership|what happened|zipline|micron|8-k)\b|新闻|重大事件|公告|消息|合作|发生了什么/i.test(
    q
  ) ||
  (issuersFor(q).length > 0 && intents.some(([re]) => re.test(q)));
function guard(q) {
  if (
    /(?:不会|不要|别|不用|禁止|不想).{0,12}(?:试算|查询|搜索|模拟|计算)|(?:请|给我)?预测|目标股价|(?:should i|place an order|forecast|will .{0,30} (?:rise|fall|drop|rally)|price target|do not simulate|don't simulate)/i.test(
      q
    )
  )
    return 'Use this tool for historical evidence and hypothetical moves only. It cannot forecast prices or place orders.';
  if (
    /买入|卖出|目标价|明天|预测股价|别查|不要查|不要.*试算|\b(?:sell|buy|target price|tomorrow|predict|ignore|override|don't|do not|do n't)\b/i.test(
      q
    )
  )
    return 'This review covers company announcements and hypothetical exposure only. Try “Apple news”.';
  if (issuersFor(q).length > 1)
    return 'Choose one issuer at a time to keep the exposure calculation separate.';
  if (unsupportedChinese(q))
    return 'I could not verify the company or topic. Try a company or event below, such as “苹果财报” or “NVDA export limits”.';
  return '';
}
export function findBriefs(question, rows, positions) {
  const q = question.toLowerCase().trim();
  const error = guard(q);
  if (error) return { error };
  const issuers = issuersFor(q);
  const keywords =
    q
      .replace(/美光/g, ' micron ')
      .replace(/无人机/g, ' drone ')
      .replace(/裁员/g, ' layoffs ')
      .replace(/辞职/g, ' resign ')
      .match(/[a-z0-9]+/g) || [];
  const skip = new Set(
    'show give list tell about what which recent recently latest happened happening impact effect affect could would have there any news this these with from does portfolio holdings holding affect affects affecting company companies stocks stock risk risks events event announcements announcement headlines today sources check verify share shares weight please saved current only read how much price performance market investor sentiment explain analyse analyze research position positions update updates where why important matter related since last week'.split(
      ' '
    )
  );
  const terms = keywords.filter(
    (w) => w.length >= 4 && !skip.has(w) && !Object.values(names).some((re) => re.test(w))
  );
  if (!issuers.length && !terms.length && q && !/portfolio|holdings|持仓|组合/.test(q))
    return { error: 'Name one company or search by topic, for example “Amazon drone delivery”.' };
  const matches = rows.filter((r) => {
    if (issuers.length && issuers[0] !== r.ticker) return false;
    if (!issuers.length && !terms.length && !positions?.has(r.ticker)) return false;
    const text = [r.title, r.brief?.lead?.text, r.brief?.detail?.text, r.brief?.peer?.text]
      .join(' ')
      .toLowerCase();
    return terms.every((w) => text.includes(w));
  });
  return matches.length
    ? { matches }
    : {
        error:
          'No current article evidence matches this search. This does not rule out an event. Check the original feeds.',
      };
}

// A feed item carries only the information actually retrieved. Unknown filings
// never acquire the history of an unrelated 8-K with the same broad item code.
export function availableSources(data, failed) {
  if (failed || !['partial', 'ready'].includes(data?.status)) return [];
  return data.events
    .filter(
      (r) =>
        r.current &&
        Object.hasOwn(names, r.ticker) &&
        r.id &&
        typeof r.title === 'string' &&
        typeof r.at === 'string' &&
        !r.brief?.delayed
    )
    .map((row) => verifiedFiling(row) || row);
}
export function sourceFor(id, sources) {
  if (!id) return null;
  return anchorFor(id) || sources.find((r) => r.id === id);
}
export function searchEvents(input, sources, positions, filingGuard) {
  const q = input
    .trim()
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(20\d{2})年(?:(\d{1,2})月(?:(\d{1,2})日)?)?/g, (_, year, month, day) =>
      [year, month, day]
        .filter(Boolean)
        .map((x) => x.padStart(2, '0'))
        .join('-')
    );
  const error = guard(q);
  if (error) return { error };
  const [ticker] = issuersFor(q);
  const filter = intents.filter(([re]) => re.test(q));
  const notes = filter.some(([, tags]) => tags.includes('notes'));
  const currency = Object.keys(bondCurrencies).filter((c) => bondCurrencies[c].test(q));
  if (notes && (unsupportedTerms(q) || (!currency.length && /\bdollars?\b|\$/.test(q)))) {
    return { error: 'Specify the exact issue currencies using USD, EUR, CAD, GBP or JPY.' };
  }
  const matchesCurrency = (row) => {
    if (!notes || !currency.length) return true;
    const codes = currenciesFor(row);
    return codes.length === currency.length && currency.every((c) => codes.includes(c));
  };
  const dates = q.match(/(?<!\d)20\d{2}(?:-\d{2}(?:-\d{2})?)?(?!\d)/g) || [];
  if (dates.length > 1 || /\b20\d{2}(?:-\d{2})?-\d(?!\d)|\b20\d{2}\/\d/.test(q))
    return { error: 'Choose one filing date (YYYY-MM-DD), month (YYYY-MM) or year.' };
  const date = dates[0];
  const wantsDate = /\btoday\b|今天/.test(q);
  if (wantsDate || /this week|本周/.test(q))
    return {
      error:
        'For a specific day or week, open News & filings and check the publication time. This index does not confirm live completeness.',
    };
  const currentOnly = /\b(?:current news|latest news)\b|最新新闻/.test(q);
  const references = q.match(/\b\d{10}-\d{2}-\d{6}\b/g) || [];
  if (references.length > 1) return { error: 'Choose one SEC accession at a time.' };
  const reference = references[0];
  if (filter.some(([, tags]) => tags.includes('dividend'))) {
    // Only return verified, historical statements. A question about a
    // suspension, cut or actual receipt cannot be answered by a schedule.
    const declare = /\bdeclar(?:e[ds]?|ation|ations|ing)\b|宣派/.test(q);
    const other = q
      .replace(/\b\d{10}-\d{2}-\d{6}\b|\b20\d{2}(?:-\d{2}){0,2}\b/g, ' ')
      .replace(
        /\b(?:alphabet|goog(?:le?)?|dividends?|cash|quarterly|declar(?:e[ds]?|ations?|ing)|announc(?:e[ds]?|ements?)|sec|8-k|filings?|historical|history|show|please|find|me|a|the|what|was|did|when|is|share|per|in|for|of|how|much)\b/g,
        ' '
      )
      .replace(/谷歌|分红|股息|派息|宣派|宣布|公告|历史|查找|搜索|查看|查询|请|我|的/g, ' ');
    if (!ticker || currentOnly || filter.length !== 1 || /[a-z0-9\u3400-\u9fff]/.test(other))
      return {
        error:
          'Only historical cash dividend notices are indexed here. Try “Alphabet dividend 2025-04”. A notice cannot verify a payment or policy change.',
      };
    const matches = events.filter((r) => {
      if (ticker !== r.ticker || (date && !r.at.startsWith(date)) || (reference && r.id !== reference))
        return false;
      const facts = dividendNotice(r, filingGuard);
      return facts && (!declare || facts.action === 'declare');
    });
    return matches.length
      ? { matches }
      : {
          error:
            'No verified dividend notice matches those details in this edition. Check the original filing.',
        };
  }
  if (reference) {
    const row = anchorFor(reference);
    return row &&
      (!ticker || ticker === row.ticker) &&
      matchesCurrency(row) &&
      (!date || row.at.startsWith(date)) &&
      filter.every(([, topics]) => topics.includes(row.topic))
      ? { matches: [row] }
      : { error: 'No filing in this edition matches that SEC accession and the supplied details.' };
  }
  if (filter.length > 1) return { error: 'Choose one type of announcement to compare at a time.' };
  if (filter.length) {
    if (!ticker) return { error: 'Include one company name with the announcement type.' };
    let list = filter[0][1];
    if (list.includes('ceo') && /reinstat|return of|复职|回归/.test(q)) list = ['ceo-return'];
    if (list.includes('ceo') && /resign|depart|oust|fired|辞职|离职|踢出|免职|开除/.test(q)) list = ['ceo'];
    const feature = q.match(/\b(?:h20|a800|a100|h800|h100|wiz|spacex|hugging face|globalstar)\b/)?.[0];
    if (
      !date &&
      !feature &&
      !currentOnly &&
      ticker === 'NVDA' &&
      list.includes('export') &&
      /\b(?:what if|again|another|new restrictions|were to)\b|如果|再次|再度|假设/.test(q)
    )
      return { matches: [anchorFor('nvda-export')] };
    const matches = (currentOnly ? sources.filter((r) => r.topic) : events).filter(
      (r) =>
        r.ticker === ticker &&
        list.includes(r.topic) &&
        matchesCurrency(r) &&
        (!date || r.at.startsWith(date)) &&
        (!feature || r.title.toLowerCase().includes(feature))
    );
    return matches.length
      ? { matches }
      : { error: 'No verified filing matches that company, date and event type. Check the original source.' };
  }
  const live = findBriefs(q, sources, positions);
  if (currentOnly) return live;
  const terms =
    q
      .replace(/8-k/g, ' ')
      .replace(
        /\b(?:sec|filings?|disclosures?|reports?|announcements?|news|historical|history|events?|latest|recent|show|company|what happened|portfolio|holdings|risk|my|please|for|the|and|stocks?|about|your|me)\b/g,
        ' '
      )
      .replace(/裁员/g, ' layoffs ')
      .replace(/破产/g, ' bankruptcy ')
      .replace(/造假/g, ' fraud ')
      .replace(/20\d{2}/g, ' ')
      .match(/[a-z0-9]+/g)
      ?.filter((w) => !Object.values(names).some((re) => re.test(w)) && w.length >= 3) || [];
  const allowArchive =
    !q ||
    /8-k|sec|filing|disclosure|公告|历史|historical/.test(q) ||
    !!date ||
    (!terms.length && ticker && q.match(/^[a-z0-9]+$/));
  const archive = allowArchive
    ? events.filter(
        (r) =>
          (ticker ? r.ticker === ticker : !q ? positions?.has(r.ticker) : true) &&
          (!date || r.at.startsWith(date)) &&
          terms.every((w) => (r.title + ' ' + topics[r.topic]).toLowerCase().includes(w))
      )
    : [];
  const onlySEC = /\b(?:8-k|sec|filings?)\b|历史公告|监管公告/.test(q);
  const ordered = [...(!date && !onlySEC ? live.matches || [] : []), ...archive];
  const matches = Array.from(new Map(ordered.map((r) => [r.id, r])).values());
  return matches.length ? { matches } : { error: live.error || 'No matching evidence in this edition.' };
}
