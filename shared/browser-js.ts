/**
 * JavaScript that runs inside a web page to describe it. It returns a JSON string.
 * It only reads: it never clicks, types or sends anything. Password values are never read.
 * Interactive elements get a number (data-dbl-id) that phase 3 uses to act on them.
 */
export const SNAPSHOT_JS = `(function(){
  try {
    var visible = function(el){
      if(!el || !el.getBoundingClientRect) return false;
      var st = window.getComputedStyle(el);
      if(st.display==='none' || st.visibility==='hidden' || st.opacity==='0') return false;
      var r = el.getBoundingClientRect();
      return r.width>0 && r.height>0;
    };
    var clean = function(t){ return (t||'').replace(/\\s+/g,' ').trim(); };
    var id = 0;
    var number = function(el){ id += 1; el.setAttribute('data-dbl-id', String(id)); return id; };
    var out = { url: location.href, title: document.title || '' };
    out.headings = Array.prototype.slice.call(document.querySelectorAll('h1,h2,h3')).filter(visible).map(function(h){return clean(h.textContent);}).filter(Boolean).slice(0,15);
    var root = document.querySelector('main,[role=main],article') || document.body;
    var text = clean(root ? root.innerText : '');
    out.text = text.slice(0, 4000);
    var links = [];
    Array.prototype.slice.call(document.querySelectorAll('a[href]')).forEach(function(a){
      if(links.length>=40 || !visible(a)) return;
      var t = clean(a.innerText || a.getAttribute('aria-label') || a.title);
      if(!t || /^javascript:/i.test(a.href)) return;
      links.push({id:number(a), text:t.slice(0,80), href:a.href});
    });
    out.links = links;
    var buttons = [];
    Array.prototype.slice.call(document.querySelectorAll('button,[role=button],input[type=submit],input[type=button]')).forEach(function(b){
      if(buttons.length>=30 || !visible(b)) return;
      var t = clean(b.innerText || b.value || b.getAttribute('aria-label') || b.title);
      if(!t) return;
      buttons.push({id:number(b), text:t.slice(0,60)});
    });
    out.buttons = buttons;
    var inputs = [];
    Array.prototype.slice.call(document.querySelectorAll('input,textarea,select')).forEach(function(f){
      var type = (f.type||f.tagName).toLowerCase();
      if(inputs.length>=30 || !visible(f) || type==='hidden' || type==='submit' || type==='button') return;
      var label = '';
      if(f.id){ var l = document.querySelector('label[for="'+f.id.replace(/"/g,'')+'"]'); if(l) label = clean(l.textContent); }
      if(!label) label = clean(f.getAttribute('aria-label') || f.placeholder || f.name || '');
      inputs.push({id:number(f), type:type, label:label.slice(0,60), name:(f.name||'').slice(0,40)});
    });
    out.inputs = inputs;
    var tables = [];
    Array.prototype.slice.call(document.querySelectorAll('table')).forEach(function(t){
      if(tables.length>=3 || !visible(t)) return;
      var rows = Array.prototype.slice.call(t.querySelectorAll('tr')).slice(0,20).map(function(tr){
        return Array.prototype.slice.call(tr.children).slice(0,8).map(function(c){return clean(c.innerText).slice(0,60);});
      }).filter(function(r){return r.length;});
      if(rows.length) tables.push(rows);
    });
    out.tables = tables;
    if(document.querySelector('input[type=password]')) out.note = 'This page has a sign-in form. Ask the user to sign in themselves; never ask for or type their password.';
    if(/captcha|verify you are human|are you a robot/i.test(document.body ? document.body.innerText.slice(0,3000) : '')) out.note = (out.note ? out.note + ' ' : '') + 'This page asks for a human check (CAPTCHA). The user must complete it.';
    return JSON.stringify(out);
  } catch(e) { return JSON.stringify({url:location.href,title:document.title||'',note:'The page could not be read: '+String(e)}); }
})()`;
