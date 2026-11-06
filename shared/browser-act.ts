/**
 * Browser actions (phase 3): page scripts for click / type / select / scroll, plus the safety gate.
 * The gate runs in code on what the page element really is, so the AI cannot talk its way past it.
 */

export const BROWSER_READ_TOOLS = ["browser_open", "browser_search", "browser_read", "browser_tabs", "browser_close", "browser_clear_data"] as const;
export const BROWSER_ACT_TOOLS = ["browser_click", "browser_type", "browser_select", "browser_scroll", "browser_back"] as const;
export const BROWSER_TOOLS: readonly string[] = [...BROWSER_READ_TOOLS, ...BROWSER_ACT_TOOLS];

export const DEFAULT_STEP_CAP = 40;
export const MIN_STEP_CAP = 10;
export const MAX_STEP_CAP = 100;
/** Every this many actions the AI is reminded to report progress. */
export const CHECKPOINT_EVERY = 10;

export function clampCap(n: unknown): number {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return DEFAULT_STEP_CAP;
  return Math.min(MAX_STEP_CAP, Math.max(MIN_STEP_CAP, v));
}

export type Described = {
  found: boolean;
  tag?: string;
  type?: string;
  text?: string;
  label?: string;
  name?: string;
  autocomplete?: string;
  disabled?: boolean;
  /** the form this element sits in has a password field */
  formHasPassword?: boolean;
  /** the form this element sits in has card-number style fields */
  formHasCard?: boolean;
  /** text of the form's submit button */
  formSubmitText?: string;
  url?: string;
};

const q = (s: string) => JSON.stringify(s);
const find = (id: number) => `document.querySelector('[data-dbl-id="${Math.floor(Number(id))}"]')`;

/** Read-only description of one numbered element. */
export function describeJs(id: number): string {
  return `(function(){try{
    var el=${find(id)};
    if(!el) return JSON.stringify({found:false});
    var clean=function(t){return (t||'').replace(/\\s+/g,' ').trim().slice(0,120);};
    var f=el.form||el.closest('form');
    var hasCard=false,hasPw=false,sub='';
    if(f){
      hasPw=!!f.querySelector('input[type=password]');
      hasCard=!!f.querySelector('input[autocomplete^="cc-"],input[name*="card" i],input[name*="cvv" i],input[name*="cvc" i]');
      var s=f.querySelector('button[type=submit],input[type=submit],button:not([type])');
      if(s) sub=clean(s.innerText||s.value||s.getAttribute('aria-label'));
    }
    var label='';
    if(el.id){var l=document.querySelector('label[for="'+el.id.replace(/"/g,'')+'"]'); if(l) label=clean(l.textContent);}
    if(!label) label=clean(el.getAttribute('aria-label')||el.placeholder||el.title||'');
    return JSON.stringify({found:true,tag:el.tagName.toLowerCase(),type:(el.type||'').toLowerCase(),text:clean(el.innerText||el.value||''),label:label,name:(el.name||'').slice(0,60),autocomplete:(el.getAttribute('autocomplete')||'').toLowerCase(),disabled:!!el.disabled,formHasPassword:hasPw,formHasCard:hasCard,formSubmitText:sub,url:location.href});
  }catch(e){return JSON.stringify({found:false,error:String(e)});}})()`;
}

export function parseDescribed(raw: unknown): Described | null {
  if (typeof raw !== "string") return null;
  try {
    const v = JSON.parse(raw) as Described;
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

export function clickJs(id: number): string {
  return `(function(){try{var el=${find(id)};if(!el) return JSON.stringify({ok:false,error:'That element is no longer on the page.'});
    if(el.disabled) return JSON.stringify({ok:false,error:'That control is disabled.'});
    try{el.scrollIntoView({block:'center'});}catch(e){}
    el.click();return JSON.stringify({ok:true});}catch(e){return JSON.stringify({ok:false,error:String(e)});}})()`;
}

export function typeJs(id: number, text: string, submit: boolean): string {
  return `(function(){try{var el=${find(id)};if(!el) return JSON.stringify({ok:false,error:'That field is no longer on the page.'});
    var t=(el.type||'').toLowerCase();
    if(t==='password') return JSON.stringify({ok:false,error:'Passwords are never typed by Diablo.'});
    try{el.scrollIntoView({block:'center'});}catch(e){}
    el.focus();
    if(el.isContentEditable){el.textContent=${q(text)};}
    else{
      var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
      var d=Object.getOwnPropertyDescriptor(proto,'value');
      if(d&&d.set) d.set.call(el,${q(text)}); else el.value=${q(text)};
    }
    el.dispatchEvent(new Event('input',{bubbles:true}));
    el.dispatchEvent(new Event('change',{bubbles:true}));
    ${submit ? `var f=el.form;if(f&&f.requestSubmit){f.requestSubmit();}else if(f){f.submit();}else{['keydown','keypress','keyup'].forEach(function(n){el.dispatchEvent(new KeyboardEvent(n,{key:'Enter',code:'Enter',keyCode:13,which:13,bubbles:true}));});}` : ""}
    return JSON.stringify({ok:true});}catch(e){return JSON.stringify({ok:false,error:String(e)});}})()`;
}

export function selectJs(id: number, value: string): string {
  return `(function(){try{var el=${find(id)};if(!el||el.tagName!=='SELECT') return JSON.stringify({ok:false,error:'That is not a drop-down list.'});
    var want=${q(value.toLowerCase())};var hit=null;
    for(var i=0;i<el.options.length;i++){var o=el.options[i];if(o.value.toLowerCase()===want||o.text.trim().toLowerCase()===want){hit=o;break;}}
    if(!hit){for(var j=0;j<el.options.length;j++){var p=el.options[j];if(p.text.toLowerCase().indexOf(want)>=0){hit=p;break;}}}
    if(!hit) return JSON.stringify({ok:false,error:'No option matches that.',options:Array.prototype.slice.call(el.options).slice(0,15).map(function(x){return x.text.trim();})});
    el.value=hit.value;el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));
    return JSON.stringify({ok:true,chose:hit.text.trim()});}catch(e){return JSON.stringify({ok:false,error:String(e)});}})()`;
}

export type ScrollDirection = "up" | "down" | "top" | "bottom";
export function scrollJs(dir: ScrollDirection): string {
  const body =
    dir === "top" ? "window.scrollTo(0,0)" : dir === "bottom" ? "window.scrollTo(0,document.documentElement.scrollHeight)" : `window.scrollBy(0,${dir === "up" ? "-" : ""}Math.round(window.innerHeight*0.8))`;
  return `(function(){try{${body};return JSON.stringify({ok:true,y:Math.round(window.scrollY),max:Math.round(document.documentElement.scrollHeight-window.innerHeight)});}catch(e){return JSON.stringify({ok:false,error:String(e)});}})()`;
}

/** Looks for a sign-in form or a human check, so Diablo can stop and hand over. */
export const PAUSE_CHECK_JS = `(function(){try{
  var t=document.body?document.body.innerText.slice(0,3000):'';
  var human=/captcha|verify you are human|are you a robot|i'm not a robot|unusual traffic/i.test(t)||!!document.querySelector('iframe[src*="captcha" i],iframe[src*="recaptcha" i],iframe[src*="hcaptcha" i],.g-recaptcha,.h-captcha');
  var login=!!document.querySelector('input[type=password]');
  return JSON.stringify({human:human,login:login});}catch(e){return JSON.stringify({human:false,login:false});}})()`;

export function parsePause(raw: unknown): { human: boolean; login: boolean } {
  try {
    const v = JSON.parse(String(raw)) as { human?: boolean; login?: boolean };
    return { human: v.human === true, login: v.login === true };
  } catch {
    return { human: false, login: false };
  }
}

export type Gate = { level: "none" } | { level: "ask"; message: string } | { level: "block"; message: string };

const MONEY = /\b(pay(ment)?( now)?|place (your |the )?order|buy( now)?|purchase|checkout|check out|complete (the )?(order|purchase)|confirm (the )?(order|purchase|payment)|subscribe|donate|send money|transfer|withdraw|top.?up|bid)\b/i;
const SENDING = /\b(send|post|publish|tweet|reply|comment|share|submit (a |the |my )?(review|application|form|request)|apply now|book( now)?|reserve)\b/i;
const DELETING = /\b(delete|erase|remove (account|payment|card)|cancel (my |the )?(order|subscription|account|booking)|unsubscribe|close (my )?account|deactivate)\b/i;
const SECURITY = /\b((change|reset|update|set) (my |your |the )?(password|email|phone|pin)|two.?factor|2fa|security (key|settings)|sign.?out|log.?out|revoke|disconnect)\b/i;
const SIGN_IN = /\b(sign.?in|log.?in|continue with|verify)\b/i;
const CARD_FIELD = /card.?number|cvv|cvc|security code|expir|iban|account number|routing/i;
const CODE_FIELD = /one.?time|verification code|otp|2fa|authenticator|passcode|pin\b/i;

const short = (s: string) => (s.length > 60 ? `${s.slice(0, 57)}...` : s);

/** Decides whether an action runs, needs the user's approval, or is not allowed at all. Pure, so it is tested. */
export function gateAction(kind: "click" | "type" | "select", d: Described, opts: { submit?: boolean; pageUrl?: string } = {}): Gate {
  const what = short([d.text, d.label, d.name].filter(Boolean)[0] ?? "this control");
  const url = (opts.pageUrl ?? d.url ?? "").toLowerCase();
  if (kind === "type" || kind === "select") {
    if (d.type === "password") return { level: "block", message: "This is a password field. Please type it yourself in the browser; Diablo never types or sees passwords." };
    const fieldText = `${d.label ?? ""} ${d.name ?? ""} ${d.autocomplete ?? ""}`;
    if ((d.autocomplete ?? "").startsWith("cc-") || CARD_FIELD.test(fieldText)) return { level: "block", message: "This asks for payment details. Please enter them yourself in the browser." };
    if (CODE_FIELD.test(fieldText)) return { level: "block", message: "This asks for a security code. Please enter it yourself in the browser." };
    if (kind === "type" && opts.submit) {
      const g = gateText(d.formSubmitText ?? "", d, url);
      if (g) return g;
    }
    return { level: "none" };
  }
  const text = `${d.text ?? ""} ${d.label ?? ""}`;
  if (d.formHasPassword && (d.type === "submit" || SIGN_IN.test(text))) return { level: "block", message: "This is a sign-in. Please sign in yourself in the browser, then ask Diablo to continue." };
  const g = gateText(text, d, url);
  return g ?? { level: "none" };

  function gateText(t: string, dd: Described, u: string): Gate | null {
    const label = short(t.trim() || what);
    if (DELETING.test(t)) return { level: "ask", message: `Diablo wants to press “${label}”. This may delete or cancel something. Allow it?` };
    if (MONEY.test(t) || (dd.formHasCard && /submit|continue|next|confirm/i.test(t))) return { level: "ask", message: `Diablo wants to press “${label}”. This may spend money or commit you to something. Allow it?` };
    if (SECURITY.test(t)) return { level: "ask", message: `Diablo wants to press “${label}”. This changes your security or signs you out. Allow it?` };
    if (SENDING.test(t)) return { level: "ask", message: `Diablo wants to press “${label}”. This may send or publish something. Allow it?` };
    if (/checkout|payment|billing|\/pay\b/.test(u) && /submit|continue|confirm|place|complete|next/i.test(t)) return { level: "ask", message: `Diablo wants to press “${label}” on a payment page. Allow it?` };
    return null;
  }
}

/** Counts actions in one task. Pure state so it can be tested. */
export type Budget = { cap: number; used: number; stopped: boolean };
export function newBudget(cap: number): Budget {
  return { cap: clampCap(cap), used: 0, stopped: false };
}
export function spend(b: Budget): { ok: true; checkpoint: boolean } | { ok: false; error: string } {
  if (b.stopped) return { ok: false, error: "The user stopped this task. Do not continue; say you stopped." };
  if (b.used >= b.cap) return { ok: false, error: `The step limit for this task (${b.cap}) is reached. Stop, tell the user what is done and what is left, and ask if they want to continue.` };
  b.used += 1;
  return { ok: true, checkpoint: b.used % CHECKPOINT_EVERY === 0 };
}
