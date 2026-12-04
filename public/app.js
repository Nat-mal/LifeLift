(function(){
  var $ = function(id){ return document.getElementById(id); };

  // ---------- state ----------
  var state = {
    calLinked: true,
    files: [
      { name: 'Work schedule.pdf', sub: 'Added Tuesday', kind: 'doc', example: true },
      { name: 'Fridge whiteboard.jpg', sub: 'Added last week', kind: 'img', example: true },
      { name: 'About me', sub: 'Notes you wrote', kind: 'pen', example: true }
    ],
    prompt: '',
    result: null,      // what the AI (or the examples) returned
    followUps: [],
    picked: null,
    qi: 0,
    busy: false,
    aiAvailable: null  // null = unknown, true/false after /api/status
  };

  // Stand-in calendar until Google sign-in is built: same events drive the chart and the AI.
  var SAMPLE_CALENDAR = [
    { day:'Mon', start:'9:00', end:'17:00', title:'Work' }, { day:'Mon', start:'17:15', end:'17:45', title:'School pickup' }, { day:'Mon', start:'18:00', end:'19:00', title:'Soccer practice' },
    { day:'Tue', start:'8:30', end:'17:30', title:'Work (client meetings)' }, { day:'Tue', start:'17:45', end:'18:15', title:'School pickup' },
    { day:'Wed', start:'9:00', end:'16:30', title:'Work' }, { day:'Wed', start:'17:00', end:'17:30', title:'School pickup' }, { day:'Wed', start:'18:00', end:'19:00', title:'Piano lesson' },
    { day:'Thu', start:'8:30', end:'17:30', title:'Work (team review)' }, { day:'Thu', start:'17:45', end:'18:15', title:'School pickup' },
    { day:'Fri', start:'9:00', end:'16:00', title:'Work' }, { day:'Fri', start:'16:30', end:'17:00', title:'School pickup' }
  ];
  var DAYS = ['Mon','Tue','Wed','Thu','Fri'];

  var EXAMPLE_RESULT = {
    noticed: { title: 'Your 5–7 pm is packed every weekday.', body: 'Meetings run right up to pickup, so dinner and homework all land in the same two hours.' },
    heading: 'Three ways to lighten those evenings',
    subheading: 'Pick one. We’ll set it up with you step by step.',
    options: [
      { title:'A 5-minute evening plan, sent at 4:30', body:'AI reads tomorrow’s calendar and texts you a short plan: who picks up, what’s for dinner, and one thing you can skip.', tools:'Google Calendar, text messages', steps:['Choose a time for your daily text','Tell us who shares pickups','Get your first plan tomorrow'] },
      { title:'Dinner ideas from what’s in your fridge', body:'Snap a photo of the fridge or your whiteboard list. Get three 20-minute dinners and a shopping list sorted by aisle.', tools:'Photo upload, any grocery app', steps:['Take a photo of your fridge','Mark any foods to avoid','Pick a dinner for tonight'] },
      { title:'Protect a calm hour after pickup', body:'AI suggests moving meetings out of 5–6 pm and drafts polite reschedule notes you can send with one tap.', tools:'Google Calendar, email', steps:['Review meetings that overlap','Edit the draft notes','Send, or save for later'] }
    ]
  };
  var TONES = ['mint','peach','butter'];

  var QUOTES = [
    'Small changes, done every day, add up to a lighter life.',
    'Let the helper handle the list. You handle the living.',
    'Progress beats perfect. Try one new thing this week.',
    'Your time is worth protecting. Start with ten minutes.'
  ];

  // ---------- helpers ----------
  function el(tag, cls, text){ var e=document.createElement(tag); if(cls) e.className=cls; if(text!=null) e.textContent=text; return e; }
  function icon(id, size){ var s=document.createElementNS('http://www.w3.org/2000/svg','svg'); s.setAttribute('width',size||20); s.setAttribute('height',size||20); s.setAttribute('aria-hidden','true'); var u=document.createElementNS('http://www.w3.org/2000/svg','use'); u.setAttribute('href','#'+id); s.appendChild(u); return s; }
  var toastTimer;
  function toast(msg){ var t=$('toast'); t.textContent=msg; t.hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(function(){ t.hidden=true; },2800); }
  function toMin(t){ var p=t.split(':'); return (+p[0])*60+(+p[1]||0); }

  // ---------- file reading (kept in the browser until "Lift me") ----------
  var TEXT_TYPES = /^(text\/|application\/json)/;
  function readFile(f){
    return new Promise(function(resolve){
      var entry = { name:f.name, sub:'Added just now', kind:/^image\//.test(f.type)?'img':'doc', fresh:true };
      if (/^image\//.test(f.type)) {
        var img = new Image(), url = URL.createObjectURL(f);
        img.onload = function(){
          var max=1024, w=img.width, h=img.height, k=Math.min(1, max/Math.max(w,h));
          var c=document.createElement('canvas'); c.width=Math.round(w*k); c.height=Math.round(h*k);
          c.getContext('2d').drawImage(img,0,0,c.width,c.height);
          try { entry.image = c.toDataURL('image/jpeg', 0.82); } catch(e) {}
          URL.revokeObjectURL(url); resolve(entry);
        };
        img.onerror = function(){ URL.revokeObjectURL(url); resolve(entry); };
        img.src = url;
      } else if (TEXT_TYPES.test(f.type) || /\.(txt|md|csv)$/i.test(f.name)) {
        var r = new FileReader();
        r.onload = function(){ entry.text = String(r.result).slice(0, 8000); resolve(entry); };
        r.onerror = function(){ resolve(entry); };
        r.readAsText(f);
      } else {
        entry.sub = 'Added just now · name only'; // PDFs and Word files: the AI sees the file name
        resolve(entry);
      }
    });
  }

  // ---------- home ----------
  var h=new Date().getHours();
  $('greeting').textContent = h<12 ? 'Good morning' : h<18 ? 'Good afternoon' : 'Good evening';

  function renderUploads(){
    var box=$('uploads'); box.textContent='';
    var cal=el('div','upload'+(state.calLinked?' on':''));
    var ic=el('span','ic green'); ic.appendChild(icon('i-cal')); cal.appendChild(ic);
    var m=el('span','meta'); m.appendChild(el('span','name','Google Calendar'));
    m.appendChild(el('span','sub'+(state.calLinked?' ok':''), state.calLinked?'Linked (sample week)':'Not linked'));
    cal.appendChild(m); box.appendChild(cal);
    state.files.forEach(function(f){
      var row=el('div','upload');
      var i=el('span','ic '+(f.kind==='pen'?'green':'orange')); i.appendChild(icon('i-'+f.kind)); row.appendChild(i);
      var mm=el('span','meta'); mm.appendChild(el('span','name',f.name)); mm.appendChild(el('span','sub',f.sub)); row.appendChild(mm);
      box.appendChild(row);
    });
    $('linkCalT').textContent = state.calLinked ? 'Unlink Google Calendar' : 'Link Google Calendar';
    var p=$('calPill'); p.textContent=''; p.className='pill '+(state.calLinked?'ok':'off');
    p.appendChild(icon('i-cal',16)); p.appendChild(document.createTextNode(state.calLinked?'Calendar linked':'Calendar not linked'));
  }

  var plusBtn=$('plusBtn'), menu=$('plusMenu');
  function setMenu(open){ menu.hidden=!open; plusBtn.setAttribute('aria-expanded', open); }
  plusBtn.addEventListener('click', function(e){ e.stopPropagation(); setMenu(menu.hidden); });
  document.addEventListener('click', function(e){ if(!menu.hidden && !menu.contains(e.target)) setMenu(false); });
  document.addEventListener('keydown', function(e){ if(e.key==='Escape' && !menu.hidden){ setMenu(false); plusBtn.focus(); } });
  $('linkCal').addEventListener('click', function(){
    state.calLinked=!state.calLinked; renderUploads(); setMenu(false);
    toast(state.calLinked?'Google Calendar linked (sample week)':'Google Calendar unlinked');
  });
  $('uploadBtn').addEventListener('click', function(){ setMenu(false); $('fileInput').click(); });
  $('fileInput').addEventListener('change', function(){
    var input=this, picked=Array.prototype.slice.call(input.files, 0, 6);
    Promise.all(picked.map(readFile)).then(function(entries){
      entries.reverse().forEach(function(e){ state.files.unshift(e); });
      if(entries.length){ renderUploads(); toast(entries.length===1 ? 'Added '+entries[0].name : 'Added '+entries.length+' files'); }
      input.value='';
    });
  });

  document.querySelectorAll('[data-fill]').forEach(function(b){
    b.addEventListener('click', function(){ var t=$('ask'); t.value=b.getAttribute('data-fill'); t.focus(); });
  });
  document.querySelectorAll('[data-prompt]').forEach(function(a){
    a.addEventListener('click', function(e){ e.preventDefault(); startLift(a.getAttribute('data-prompt'), a); });
  });
  $('newLift').addEventListener('click', function(){
    $('ask').value=''; state.result=null; state.followUps=[]; $('thread').textContent=''; markPast(null);
    location.hash='home'; $('ask').focus();
  });

  $('askForm').addEventListener('submit', function(e){
    e.preventDefault();
    startLift($('ask').value.trim() || $('ask').placeholder);
  });
  $('ask').addEventListener('keydown', function(e){ if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); $('askForm').requestSubmit(); } });

  function renderQuote(){ $('quoteText').textContent='“'+QUOTES[state.qi]+'”'; }
  $('nextQuote').addEventListener('click', function(){
    var q=$('quoteText'); q.style.opacity=0;
    setTimeout(function(){ state.qi=(state.qi+1)%QUOTES.length; renderQuote(); q.style.opacity=1; },180);
  });

  // ---------- AI ----------
  function payload(){
    return {
      prompt: state.prompt,
      calendar: state.calLinked ? SAMPLE_CALENDAR : [],
      files: state.files.filter(function(f){ return !f.example; }).map(function(f){ return { name:f.name, text:f.text, image:f.image }; }),
      followUps: state.followUps,
      previous: state.followUps.length && state.result ? { options: state.result.options.map(function(o){ return { title:o.title }; }) } : null
    };
  }

  // ---------- your own OpenAI key (used when there is no Life Lift server, e.g. on GitHub Pages) ----------
  var KEY_STORE = 'lifelift.openaiKey', MODEL_STORE = 'lifelift.openaiModel';
  function store(k, v){ try { if (v === undefined) return localStorage.getItem(k) || ''; if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch(e) { return ''; } }
  var hasServer = null; // null = not checked yet

  function callServer(){
    return fetch('api/lift', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(payload()) })
      .then(function(res){
        var isJSON = (res.headers.get('content-type')||'').indexOf('application/json') > -1;
        if (!isJSON) return { ok:false, offline:true };              // no server (e.g. GitHub Pages)
        return res.json().then(function(data){ return { ok:res.ok, status:res.status, data:data }; });
      })
      .catch(function(){ return { ok:false, offline:true }; });
  }
  function callDirect(key){
    return window.LifeLiftAI.ask(payload(), { apiKey:key, model:store(MODEL_STORE), keyHint:'the key you added (+ menu, “Your OpenAI key”)' })
      .then(function(data){ return { ok:true, data:data, direct:true }; })
      .catch(function(err){ return { ok:false, direct:true, data:{ error:err.code || 'openai', message:err.message } }; });
  }
  function callAI(){
    var key = store(KEY_STORE);
    if (hasServer === false && key) return callDirect(key);
    return callServer().then(function(r){
      if (!r.offline) { hasServer = true; return r; }
      hasServer = false;
      return key ? callDirect(key) : r;
    });
  }

  function isValid(r){ return r && r.noticed && Array.isArray(r.options) && r.options.length; }

  function markPast(link){
    document.querySelectorAll('.past').forEach(function(x){ x.removeAttribute('aria-current'); });
    if (link) link.setAttribute('aria-current','page');
  }

  function startLift(prompt, pastLink){
    markPast(pastLink);
    state.prompt = prompt; state.followUps = []; state.result = null; state.picked = null;
    $('thread').textContent='';
    if (location.hash !== '#lifts') location.hash = 'lifts'; else route();
    runLift();
  }

  function runLift(){
    if (state.busy) return;
    setBusy(true);
    callAI().then(function(r){
      setBusy(false);
      if (r.ok && isValid(r.data)) {
        state.aiAvailable = true;
        state.result = r.data; state.picked = null;
        setNote('Suggestions written by AI for you. Double-check anything important.');
      } else if (r.offline || (r.data && r.data.error === 'no_key')) {
        state.aiAvailable = false;
        state.result = EXAMPLE_RESULT; state.picked = 1;
        if (r.offline) setNote('Example suggestions. Add your own OpenAI key to get personal ones.', true);
        else setNote('Example suggestions: add your OpenAI API key to .env to get personal ones.');
      } else {
        showAlert((r.data && r.data.message) || 'Something went wrong. Please try again.');
        if (!state.result) { state.result = EXAMPLE_RESULT; state.picked = 1; }
      }
      renderResults();
    });
  }

  function setBusy(on){
    state.busy = on;
    var col = document.querySelector('.res-col'); col.classList.toggle('loading', on);
    col.setAttribute('aria-busy', on);
    var old = $('thinking'); if (old) old.remove();
    $('followForm').querySelector('button').disabled = on;
    if (on) {
      var t = el('div','thinking'); t.id='thinking'; t.setAttribute('role','status');
      var d = el('span','dots'); d.setAttribute('aria-hidden','true'); d.appendChild(el('i')); d.appendChild(el('i')); d.appendChild(el('i'));
      t.appendChild(d); t.appendChild(document.createTextNode(state.followUps.length ? 'Updating your options…' : 'Looking for easy wins…'));
      var bubble = $('userBubble'); bubble.parentNode.insertBefore(t, bubble.nextSibling);
    }
  }
  function setNote(msg, withKeyButton){
    var n = $('aiNote'); n.textContent = msg;
    if (withKeyButton) {
      var b = el('button','link-btn','Add my key'); b.type='button';
      b.addEventListener('click', openKeyDialog);
      n.appendChild(document.createTextNode(' ')); n.appendChild(b);
    }
  }

  var keyDlg = $('keyDialog');
  function openKeyDialog(){
    setMenu(false);
    $('keyInput').value = store(KEY_STORE); $('modelInput').value = store(MODEL_STORE);
    $('modelInput').placeholder = window.LifeLiftAI.DEFAULT_MODEL;
    $('keyForget').hidden = !store(KEY_STORE);
    keyDlg.showModal(); $('keyInput').focus();
  }
  $('keyBtn').addEventListener('click', openKeyDialog);
  $('keyCancel').addEventListener('click', function(){ keyDlg.close(); });
  $('keyForget').addEventListener('click', function(){
    store(KEY_STORE, ''); keyDlg.close(); state.aiAvailable = null; toast('Your key was removed from this browser');
  });
  $('keyForm').addEventListener('submit', function(e){
    e.preventDefault();
    var k = $('keyInput').value.trim();
    if (!k) { $('keyInput').focus(); return; }
    store(KEY_STORE, k); store(MODEL_STORE, $('modelInput').value.trim());
    keyDlg.close(); state.aiAvailable = null; toast('Key saved in this browser');
    if (location.hash === '#lifts' && state.prompt) { $('thread').textContent=''; state.followUps=[]; runLift(); }
  });
  function showAlert(msg){
    var old = $('aiAlert'); if (old) old.remove();
    var a = el('div','alert'); a.id='aiAlert'; a.setAttribute('role','alert');
    a.appendChild(el('span',null,msg));
    var b = el('button',null,'Try again'); b.type='button';
    b.addEventListener('click', function(){ a.remove(); runLift(); });
    a.appendChild(b);
    var bubble = $('userBubble'); bubble.parentNode.insertBefore(a, bubble.nextSibling);
  }

  // ---------- results ----------
  function renderBubble(){
    var b=$('userBubble'); b.textContent=state.prompt || $('ask').placeholder;
    var att=el('div','att');
    if(state.calLinked) att.appendChild(el('span',null,'Google Calendar'));
    state.files.filter(function(f){ return f.fresh; }).forEach(function(f){ att.appendChild(el('span',null,f.name)); });
    if(att.childNodes.length) b.appendChild(att);
  }

  function renderWeek(){
    var w=$('week'); w.textContent='';
    if(!state.calLinked) return;
    var label=[];
    DAYS.forEach(function(d){
      var evs=SAMPLE_CALENDAR.filter(function(e){ return e.day===d; });
      var work=evs.filter(function(e){ return /work/i.test(e.title); }).reduce(function(s,e){ return s+toMin(e.end)-toMin(e.start); },0);
      var eve=evs.filter(function(e){ return toMin(e.start)>=17*60-30 && !/work/i.test(e.title); }).reduce(function(s,e){ return s+toMin(e.end)-toMin(e.start); },0);
      var day=el('div','day'), col=el('div','col');
      var wk=el('i','work'); wk.style.height=Math.round(work/540*64)+'px';
      var ev=el('i','eve'); ev.style.height=Math.max(6,Math.round(eve/120*34))+'px';
      col.appendChild(wk); col.appendChild(ev); day.appendChild(col); day.appendChild(el('span',null,d)); w.appendChild(day);
      label.push(d+': '+Math.round(work/60)+' h work, '+eve+' min of evening plans');
    });
    var lg=el('div','legend'); lg.setAttribute('aria-hidden','true');
    [['var(--mint-2)','Work'],['var(--apricot)','After-work plans']].forEach(function(x){ var s=el('span'); var i=el('i'); i.style.background=x[0]; s.appendChild(i); s.appendChild(document.createTextNode(x[1])); lg.appendChild(s); });
    w.appendChild(lg);
    w.setAttribute('aria-label','Your week: '+label.join('; '));
  }

  function renderResults(){
    var r = state.result; if(!r) return;
    $('noticed-h').textContent = r.noticed.title;
    $('noticedBody').textContent = r.noticed.body;
    $('optsH').textContent = r.heading || 'Three ideas to try';
    $('optsSub').textContent = r.subheading || 'Pick one. We’ll set it up with you step by step.';
    renderWeek();
    var ol=$('opts'); ol.textContent='';
    r.options.forEach(function(o,i){
      var tone=TONES[i%TONES.length], sel=state.picked===i;
      var li=el('li','opt'+(sel?' sel':''));
      var row=el('div','opt-row');
      row.appendChild(el('span','num t-'+tone, String(i+1)));
      var tx=el('div','opt-txt'); tx.appendChild(el('h3',null,o.title)); tx.appendChild(el('p',null,o.body));
      if(o.tools){ var tl=el('p','tools'); tl.appendChild(el('b',null,'Works with: ')); tl.appendChild(document.createTextNode(o.tools)); tx.appendChild(tl); }
      row.appendChild(tx);
      var btn=el('button','btn-try', sel?'Start setup':'Try this'); btn.type='button';
      btn.setAttribute('aria-expanded', sel); btn.setAttribute('aria-controls','steps-'+i);
      btn.addEventListener('click', function(){
        if(sel){ toast('Guided setup for “'+o.title+'” is coming soon'); return; }
        state.picked=i; renderResults();
        var nb=document.querySelector('#opts .opt.sel .btn-try'); if(nb) nb.focus();
      });
      row.appendChild(btn); li.appendChild(row);
      var st=el('div','steps'); st.id='steps-'+i; st.hidden=!sel;
      (o.steps||[]).forEach(function(s,k){ var d=el('div','step t-'+tone); d.appendChild(el('b',null,String(k+1))); d.appendChild(el('span',null,s)); st.appendChild(d); });
      li.appendChild(st); ol.appendChild(li);
    });
  }

  $('followForm').addEventListener('submit', function(e){
    e.preventDefault();
    var t=$('ask2'), v=t.value.trim(); if(!v || state.busy) return;
    $('thread').appendChild(el('div','bubble',v));
    t.value='';
    if (state.aiAvailable === false) {
      $('thread').appendChild(el('div','reply','Add your OpenAI key (+ menu, “Your OpenAI key”) and your updated options will show up right here.'));
      return;
    }
    state.followUps.push(v);
    setBusy(true);
    callAI().then(function(r){
      setBusy(false);
      if (r.ok && isValid(r.data)) {
        state.result=r.data; state.picked=null; renderResults();
        $('thread').appendChild(el('div','reply','Done. I updated your three options above.'));
        $('opts').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'start' });
      } else {
        state.followUps.pop();
        $('thread').appendChild(el('div','reply',(r.data && r.data.message) || 'I couldn’t reach the AI just now. Please try again.'));
      }
    });
  });
  $('ask2').addEventListener('keydown', function(e){ if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); $('followForm').requestSubmit(); } });

  // ---------- routing ----------
  function route(){
    var v = location.hash==='#lifts' ? 'lifts' : 'home';
    $('view-home').hidden = v!=='home';
    $('view-lifts').hidden = v!=='lifts';
    document.body.classList.toggle('warm', v==='lifts');
    if(v==='lifts'){
      if(!state.result && !state.busy){ state.prompt = state.prompt || $('ask').placeholder; renderBubble(); runLift(); }
      else { renderBubble(); renderResults(); }
    }
    window.scrollTo(0,0);
  }
  window.addEventListener('hashchange', route);

  renderUploads(); renderQuote(); route();
})();
