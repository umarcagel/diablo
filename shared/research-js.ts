/**
 * Page script for price research (phase 4). Read-only: it never changes the page.
 * Order of trust: structured data (JSON-LD, meta tags) first, then shop result cards, then one visible price near the main heading.
 * Returns a JSON string; parsed and cleaned by parseExtract in shared/research.ts.
 */
export const EXTRACT_JS = String.raw`(function(){try{
  var clean=function(t){return (t||'').replace(/\s+/g,' ').trim();};
  var visible=function(el){return !!(el&&el.getClientRects&&el.getClientRects().length);};
  var out={url:location.href,title:clean(document.title).slice(0,160),products:[],cards:[],fallback:null};
  var PRICE=/(₦|NGN|US\$|USD|\$|£|€|KSh|GH₵)\s?\d|(^|[^A-Za-z])N\s?\d[\d,]{2,}/;
  var OLD='del,s,strike,[class*="old"],[class*="was"],[class*="strike"],[class*="before"],[class*="prev"],[class*="compare"],[class*="original"],[class*="list-price"]';

  // 1. JSON-LD products and item lists
  var scripts=document.querySelectorAll('script[type="application/ld+json"]');
  var walk=function(node,depth){
    if(!node||depth>7||out.products.length>=30) return;
    if(Array.isArray(node)){node.forEach(function(n){walk(n,depth+1);});return;}
    if(typeof node!=='object') return;
    var t=node['@type'];var types=Array.isArray(t)?t:[t];
    if(types.indexOf('Product')>=0&&node.name){
      var offers=node.offers;var list=Array.isArray(offers)?offers:(offers?[offers]:[]);
      var o=list[0]||{};
      var price=o.price!=null?o.price:(o.lowPrice!=null?o.lowPrice:(o.priceSpecification&&o.priceSpecification.price));
      var seller=(o.seller&&(o.seller.name||o.seller))||(node.brand&&(node.brand.name||node.brand))||'';
      out.products.push({title:clean(node.name).slice(0,160),price:price,currency:o.priceCurrency||'',availability:String(o.availability||'').split('/').pop(),seller:typeof seller==='string'?seller:'',url:node.url||o.url||location.href});
    }
    for(var k in node){ if(k==='offers'||k==='image'||k==='review') continue; walk(node[k],depth+1); }
  };
  for(var i=0;i<scripts.length&&i<20;i++){ try{ walk(JSON.parse(scripts[i].textContent),0); }catch(e){} }

  // 2. Meta tags on a single product page
  if(!out.products.length){
    var meta=function(sel){var m=document.querySelector(sel);return m?(m.getAttribute('content')||m.textContent||''):'';};
    var mp=meta('meta[property="product:price:amount"],meta[property="og:price:amount"],meta[itemprop="price"],[itemprop="price"]');
    if(mp){
      var h1=document.querySelector('h1');
      out.products.push({title:clean(meta('meta[property="og:title"]')||(h1&&h1.innerText)||document.title).slice(0,160),price:clean(mp).replace(/[^\d.,]/g,'').replace(/,/g,''),currency:clean(meta('meta[property="product:price:currency"],meta[property="og:price:currency"],meta[itemprop="priceCurrency"]')),availability:clean(meta('meta[property="product:availability"],[itemprop="availability"]')),seller:'',url:location.href});
    }
  }

  // 3. Shop result cards: a visible price, climbing to the smallest box that holds one price and one titled link
  if(out.products.length<3){
    var prices=[];
    var all=document.querySelectorAll('span,div,p,strong,b,em,td,li,h2,h3,h4');
    for(var a=0;a<all.length&&prices.length<250;a++){
      var el=all[a];
      if(el.children.length>2) continue;
      var tx=clean(el.textContent);
      if(tx.length<3||tx.length>40||!PRICE.test(tx)||!visible(el)) continue;
      if(el.closest(OLD)||el.querySelector(OLD)) continue;
      var inner=false; for(var ci=0;ci<el.children.length;ci++){ if(PRICE.test(clean(el.children[ci].textContent))){inner=true;break;} }
      if(inner) continue;
      prices.push({el:el,text:tx});
    }
    var seen={};
    for(var p=0;p<prices.length&&out.cards.length<30;p++){
      var cur=prices[p].el,best=null;
      for(var up=0;up<6;up++){
        var par=cur.parentElement; if(!par||par===document.body) break;
        var n=0; for(var q=0;q<prices.length;q++){ if(par.contains(prices[q].el)) n++; if(n>1) break; }
        if(n>1) break;
        cur=par;
        var link=par.querySelector('a[href]');
        if(link){
          var lt=clean(link.innerText||link.getAttribute('title')||link.getAttribute('aria-label'));
          var hd=par.querySelector('h1,h2,h3,h4,[class*="title"],[class*="name"]');
          var ht=hd?clean(hd.innerText):'';
          var title=(ht.length>=6?ht:lt);
          if(title.length>=6&&!/^javascript:/i.test(link.href)) best={title:title,href:link.href};
        }
      }
      if(best&&!seen[best.href]){ seen[best.href]=1; out.cards.push({title:best.title.slice(0,160),priceText:prices[p].text,url:best.href}); }
    }
  }

  // 4. One visible price near the main heading
  if(!out.products.length&&!out.cards.length){
    var h=document.querySelector('h1');
    if(h){
      var cands=document.querySelectorAll('[class*="price"],[id*="price"],[itemprop="price"],span,div,p');
      for(var c=0;c<cands.length&&c<600;c++){
        var ce=cands[c]; var ct=clean(ce.textContent);
        if(ct.length>40||!PRICE.test(ct)||!visible(ce)||ce.closest(OLD)||ce.querySelector(OLD)||ce.children.length>2) continue;
        out.fallback={title:clean(h.innerText).slice(0,160),priceText:ct,url:location.href}; break;
      }
    }
  }
  return JSON.stringify(out);
}catch(e){return JSON.stringify({url:location.href,title:'',products:[],cards:[],fallback:null,error:String(e)});}})()`;
