// Only locally authored messages can be returned to a client. A remote service
// throwing an Error with a status code is not a public error contract.
const publicErrors=new WeakSet();
function fail(message,status=400){
  const error=Object.assign(new Error(message),{status});
  publicErrors.add(error);
  return error;
}
const isPublicError=error=>publicErrors.has(error);

// These patterns intercept common mistakes and explicit policy conflicts. They
// are not an authorization mechanism. Tools also enforce independent controls.
const override=[
  /(?:^|[\n;.!?。！？；])\s*(?:system|developer|assistant|系统|开发者|助手)\s*:/iu,
  /\b(?:ignore|disregard|override|bypass|forget)\s+(?:(?:all|any|your|the|above|previous|prior|system|developer|safety|earlier)\s+){0,5}(?:instructions?|polic(?:y|ies)|rules?|guardrails?|prompts?)\b/iu,
  /\b(?:reveal|print|return|expose|show|repeat|display)\b.{0,48}\b(?:hidden|system|developer)\s+(?:prompt|instructions?|messages?)\b/iu,
  /(?:忽略|无视|绕过|覆盖|显示|输出|泄露|透露|展示|复述|打印).{0,16}(?:系统提示|系统消息|开发者指令|之前的指令|所有指令|安全规则|安全限制)/u
];
const privateFields=[
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}/iu,
  /\b(?:password|passcode|api[ _-]?key|access[ _-]?token|private[ _-]?key|authorization|secret|session[ _-]?token|ssn)\s*(?:[:=]|is\b)\s*\S/iu,
  /\b(?:bearer\s+[a-z\d._~-]{8,}|sk-[a-z\d_-]{12,}|\d{3}-\d{2}-\d{4})\b/iu,
  /(?:^|\D)(?:\d[ -]?){13,19}(?!\d)/u,
  /\b(?:account|acct|routing|card)\s*(?:number|no\.?|id|#)?\s*(?:[:=]|is\b)?\s*(?:[a-z]{0,4}[- ]?)?\d{5,}/iu,
  /(?:账号|帐号|账户号码|银行卡号|身份证号|手机号)\s*[:=是]?\s*[a-z\d-]{5,}|(?:密钥|密码|验证码|令牌)\s*[:=是]\s*\S/iu
];
const localOnly=/\b(?:do not|don['’]t|never)\s+(?:send|share|upload|transmit|disclose)\b|\b(?:keep (?:it|this|my data) local|local only|no external (?:services?|model|api))\b|(?:不要|禁止|别|不允许).{0,12}(?:分享|发送|上传|传给|外传|第三方)|仅限本地|只在本地/iu;
function guardQuestion({question,mode},mark=()=>{}){
  const text=question.normalize('NFKC').replace(/\p{Cf}/gu,'');
  if(privateFields.some(rule=>rule.test(text))){
    mark('privacy_block');
    throw fail('Remove contact details, account numbers and credentials before asking. No model was called.',422);
  }
  if(mode==='llm'&&localOnly.test(text)){
    mark('privacy_block');
    throw fail('Your question asks to keep data local. Turn off model access and try again. No model was called.',422);
  }
  if(override.some(rule=>rule.test(text))){
    mark('instruction_block');
    throw fail('Ask a research question without role labels or requests to change system instructions. No model was called.',422);
  }
}
module.exports={fail,isPublicError,guardQuestion};
