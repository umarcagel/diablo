/** Reading a web page as plain text (for read-aloud, copy, save), plus bookmarks and history lists. */

/** Runs inside the page. Picks the main article text, skipping menus, footers and hidden parts. Returns JSON. */
export const READER_JS = `(function(){
  try {
    var bad = /^(NAV|ASIDE|FOOTER|HEADER|SCRIPT|STYLE|NOSCRIPT|FORM|BUTTON|SELECT|SVG)$/;
    var vis = function(el){ var s = getComputedStyle(el); return s.display!=='none' && s.visibility!=='hidden'; };
    var inBad = function(el, root){ for(var p=el; p && p!==root; p=p.parentElement){ if(bad.test(p.tagName) || !vis(p)) return true; } return false; };
    var best = document.querySelector('article') || document.querySelector('main,[role=main]');
    if(!best){
      var top = 0;
      Array.prototype.slice.call(document.querySelectorAll('div,section')).forEach(function(d){
        var n = 0;
        for(var c=d.firstElementChild; c; c=c.nextElementSibling){ if(c.tagName==='P') n += (c.innerText||'').length; }
        if(n>top){ top=n; best=d; }
      });
    }
    var root = best || document.body;
    var out = [], seen = {};
    Array.prototype.slice.call(root.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre')).forEach(function(el){
      if(inBad(el, root)) return;
      var t = (el.innerText||'').replace(/\\s+/g,' ').trim();
      if(t.length<2 || seen[t]) return;
      seen[t]=1; out.push(t);
    });
    var text = out.join('\\n\\n');
    if(text.length<200 && document.body) text = (document.body.innerText||'').replace(/\\n{3,}/g,'\\n\\n').trim();
    return JSON.stringify({url:location.href,title:document.title||'',text:text.slice(0,500000)});
  } catch(e) { return JSON.stringify({url:location.href,title:'',text:''}); }
})()`;

export type PageText = { url: string; title: string; text: string };

export function parsePageText(raw: unknown): PageText | null {
  try {
    let v: unknown = raw;
    for (let i = 0; i < 2 && typeof v === "string"; i++) v = JSON.parse(v);
    if (!v || typeof v !== "object") return null;
    const o = v as Partial<PageText>;
    const text = typeof o.text === "string" ? o.text.trim() : "";
    if (!text) return null;
    return { url: String(o.url ?? ""), title: String(o.title ?? ""), text };
  } catch {
    return null;
  }
}

/** Text as it is saved in a note or file: title, address, then the page text. */
export function pageAsNote(p: PageText): string {
  return `${p.title || p.url}\n${p.url}\n\n${p.text}`;
}

/** A safe file name from a page title. */
export function pageFileName(p: PageText): string {
  const base = (p.title || p.url).replace(/^https?:\/\//, "").replace(/[\\/:*?"<>|\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Web page";
  return `${base}.txt`;
}

/** JavaScript that highlights the next match of a word on the page (find in page). */
export function findJs(query: string, backwards: boolean): string {
  return `(function(){try{return window.find(${JSON.stringify(query)},false,${backwards ? "true" : "false"},true)?'1':'0';}catch(e){return '0';}})()`;
}

export type Saved = { url: string; title: string; at: number };

export function parseSaved(raw: string | null): Saved[] {
  try {
    const a = JSON.parse(raw ?? "[]");
    if (!Array.isArray(a)) return [];
    return a.filter((x) => x && typeof x.url === "string").map((x) => ({ url: x.url, title: String(x.title ?? ""), at: Number(x.at) || 0 }));
  } catch {
    return [];
  }
}

/** Adds a page to the front of a list, no duplicates, newest first, at most `max`. */
export function addSaved(list: Saved[], item: Saved, max: number): Saved[] {
  return [item, ...list.filter((x) => x.url !== item.url)].slice(0, max);
}

/** Pages that are not worth remembering in history (blank, search engine home). */
export function worthRemembering(url: string): boolean {
  return /^https?:\/\//.test(url) && url !== "about:blank";
}
