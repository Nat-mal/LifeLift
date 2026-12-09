(function(){
  var $ = function(id){ return document.getElementById(id); };

  // ---------- state ----------
  var state = {
    calendar: null,    // { name, events } once the person adds their own calendar file
    setupBusy: false,
    messages: [],
    files: [],
    prompt: '',
    result: null,      // what the AI (or the examples) returned
    followUps: [],
    qi: 0,
    busy: false,
    aiAvailable: null  // null = unknown, true/false after /api/status
  };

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
  var EXAMPLE_SETUPS = [
    { title:'Your 4:30 evening plan', intro:'Each weekday afternoon you’ll get a short plan for the evening: pickups, dinner, and one thing you can let go of.', minutes:10,
      tools:['ChatGPT (free)','Your phone’s reminders'],
      steps:[
        { title:'Open ChatGPT', detail:'Go to chatgpt.com on your phone or computer and sign up with your email. The free plan is enough.', copy_label:'', copy_text:'', link_label:'Open ChatGPT', link_url:'https://chatgpt.com' },
        { title:'Tell it about your evenings', detail:'Paste this message and send it. Change anything that isn’t right for your family.', copy_label:'Message to paste into ChatGPT',
          copy_text:'I work 9 to 5 and have two kids. Evenings feel rushed. Every afternoon I’ll paste tomorrow’s schedule here. Reply with a short evening plan: who does pickup, a 20-minute dinner idea, and one thing I can skip. Keep it under 6 lines.', link_label:'', link_url:'' },
        { title:'Set a 4:30 reminder', detail:'Open your phone’s Reminders or Clock app and make a daily weekday reminder at 4:30 pm called “Plan tonight”.', copy_label:'', copy_text:'', link_label:'', link_url:'' },
        { title:'Paste tomorrow’s schedule', detail:'When the reminder pops up, open the same ChatGPT chat and paste what’s on tomorrow. Read the plan and keep what helps.', copy_label:'', copy_text:'', link_label:'', link_url:'' }
      ],
      check_in:'After a week, ask ChatGPT “What should we change about these plans?” and adjust the time of the reminder if 4:30 is too early or late.' },
    { title:'Dinners from your fridge', intro:'Take one photo and get three quick dinners plus a shopping list sorted the way the store is laid out.', minutes:8,
      tools:['ChatGPT (free)','Your phone camera'],
      steps:[
        { title:'Open ChatGPT on your phone', detail:'Use the ChatGPT app or chatgpt.com. You can add photos with the + or paperclip button next to the message box.', copy_label:'', copy_text:'', link_label:'Open ChatGPT', link_url:'https://chatgpt.com' },
        { title:'Take a photo of your fridge', detail:'Open the fridge, step back so most shelves show, and tap + then Camera in ChatGPT.', copy_label:'', copy_text:'', link_label:'', link_url:'' },
        { title:'Ask for three dinners', detail:'Send the photo with this message.', copy_label:'Message to send with the photo',
          copy_text:'Here’s what’s in my fridge. Suggest three dinners I can make in 20 minutes for two adults and two kids, using mostly what you see. Then give me a short shopping list for anything missing, grouped by produce, dairy, meat and pantry.', link_label:'', link_url:'' },
        { title:'Pick tonight’s dinner', detail:'Choose one and ask “Give me the steps for dinner 1” to get a simple recipe.', copy_label:'', copy_text:'', link_label:'', link_url:'' }
      ],
      check_in:'If the ideas don’t suit your family, tell ChatGPT what everyone likes and dislikes once, and it will use that in the same chat.' },
    { title:'A calm hour after pickup', intro:'Find the meetings that crowd 5–6 pm and send polite notes to move them, so the hour after pickup stays free.', minutes:15,
      tools:['Google Calendar','ChatGPT (free)'],
      steps:[
        { title:'Open your calendar', detail:'Open Google Calendar and switch to Week view. Look for anything between 5 and 6 pm.', copy_label:'', copy_text:'', link_label:'Open Google Calendar', link_url:'https://calendar.google.com' },
        { title:'Block 5 to 6 pm', detail:'Create an event called “Family time” from 5 to 6 pm, set it to repeat every weekday, and mark it Busy.', copy_label:'', copy_text:'', link_label:'', link_url:'' },
        { title:'Draft the reschedule notes', detail:'Open ChatGPT and paste this, adding the names of the meetings you found.', copy_label:'Message to paste into ChatGPT',
          copy_text:'Write short, friendly messages asking to move these meetings to earlier in the day because I now leave at 5 for school pickup: ', link_label:'Open ChatGPT', link_url:'https://chatgpt.com' },
        { title:'Send them', detail:'Copy each draft into an email or chat to the organizer, edit anything that doesn’t sound like you, and send.', copy_label:'', copy_text:'', link_label:'', link_url:'' }
      ],
      check_in:'Next week, check whether 5–6 pm stayed clear. If something new lands there, decline it with a note that you’re off after 5.' }
  ];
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

  // ---------- calendar: the person's own .ics file (Google, Apple, Outlook all export one) ----------
  var DAY_MS = 86400000, WD = ['SU','MO','TU','WE','TH','FR','SA'];
  function startOfToday(){ var d=new Date(); d.setHours(0,0,0,0); return d; }
  function icsDate(v){
    var m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v.trim());
    if (!m) return null;
    if (!m[4]) return { date:new Date(+m[1], m[2]-1, +m[3]), allDay:true };
    if (m[7]) return { date:new Date(Date.UTC(+m[1], m[2]-1, +m[3], +m[4], +m[5], +(m[6]||0))), allDay:false };
    return { date:new Date(+m[1], m[2]-1, +m[3], +m[4], +m[5], +(m[6]||0)), allDay:false }; // TZID times read as local time
  }
  function icsDuration(v){
    var m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec((v||'').trim());
    return m ? ((+m[1]||0)*7*DAY_MS + (+m[2]||0)*DAY_MS + (+m[3]||0)*3600000 + (+m[4]||0)*60000 + (+m[5]||0)*1000) : 0;
  }
  function unescapeIcs(t){ return t.replace(/\\n/gi,' ').replace(/\\([,;\\])/g,'$1').trim(); }

  // Events from the file that fall in the next 7 days, with simple daily/weekly repeats expanded.
  function parseIcs(text){
    var lines = text.replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'').split('\n');
    var from = startOfToday(), to = new Date(from.getTime() + 7*DAY_MS), out = [], ev = null;
    lines.forEach(function(line){
      if (line === 'BEGIN:VEVENT') { ev = {}; return; }
      if (line === 'END:VEVENT') { if (ev) addEvent(ev); ev = null; return; }
      if (!ev) return;
      var i = line.indexOf(':'); if (i < 0) return;
      var key = line.slice(0, i).split(';')[0].toUpperCase(), val = line.slice(i + 1);
      if (key === 'DTSTART' || key === 'DTEND' || key === 'SUMMARY' || key === 'RRULE' || key === 'DURATION' || key === 'STATUS') ev[key] = val;
    });
    function addEvent(e){
      if ((e.STATUS||'').toUpperCase() === 'CANCELLED') return;
      var st = e.DTSTART && icsDate(e.DTSTART); if (!st) return;
      var en = e.DTEND && icsDate(e.DTEND);
      var len = en ? en.date - st.date : (icsDuration(e.DURATION) || (st.allDay ? DAY_MS : 3600000));
      var title = unescapeIcs(e.SUMMARY || 'Busy');
      var push = function(d){ var end = new Date(d.getTime() + len); if (end > from && d < to) out.push({ start:d, end:end, allDay:st.allDay, title:title }); };
      if (!e.RRULE) { push(st.date); return; }
      var r = {}; e.RRULE.split(';').forEach(function(kv){ var p = kv.split('='); r[p[0].toUpperCase()] = p[1]; });
      var freq = r.FREQ, step = Math.max(1, +r.INTERVAL || 1), until = r.UNTIL ? icsDate(r.UNTIL) : null, count = +r.COUNT || Infinity;
      if (freq !== 'DAILY' && freq !== 'WEEKLY') { push(st.date); return; }   // other repeats: first one only
      var byday = (r.BYDAY || '').split(',').filter(Boolean).map(function(x){ return WD.indexOf(x.slice(-2)); });
      var weekStart = new Date(st.date); weekStart.setDate(weekStart.getDate() - weekStart.getDay());
      var n = 0;
      for (var d = new Date(st.date); d < to && n < count; d.setDate(d.getDate() + 1)) {
        if (until && d > until.date) break;
        var days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(st.date.getFullYear(), st.date.getMonth(), st.date.getDate())) / DAY_MS);
        var hit;
        if (freq === 'DAILY') hit = days % step === 0;
        else {
          var week = Math.floor(Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - weekStart) / DAY_MS) / 7);
          hit = week % step === 0 && (byday.length ? byday.indexOf(d.getDay()) > -1 : d.getDay() === st.date.getDay());
        }
        if (hit) { n++; push(new Date(d)); }
      }
    }
    return out.sort(function(a, b){ return a.start - b.start; }).slice(0, 80);
  }

  function fmtTime(d){ return d.toLocaleTimeString([], { hour:'numeric', minute:'2-digit' }); }
  function fmtDay(d){ return d.toLocaleDateString([], { weekday:'short', month:'short', day:'numeric' }); }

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
      } else if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') {
        readPdf(f).then(function(t){ entry.text = t; entry.sub = 'Added just now · text read'; })
          .catch(function(){ entry.sub = 'Added just now · couldn’t read the text'; })
          .then(function(){ resolve(entry); });
      } else if (/\.docx$/i.test(f.name)) {
        readDocx(f).then(function(t){ entry.text = t; entry.sub = 'Added just now · text read'; })
          .catch(function(){ entry.sub = 'Added just now · couldn’t read the text'; })
          .then(function(){ resolve(entry); });
      } else {
        entry.sub = 'Added just now · name only'; // other formats (.doc, .pages…): the AI sees the file name
        resolve(entry);
      }
    });
  }

  // PDF and Word readers load from cdnjs the first time someone adds one of those files.
  var libs = {};
  function loadScript(url){
    if (!libs[url]) libs[url] = new Promise(function(res, rej){
      var sc=document.createElement('script'); sc.src=url; sc.onload=res; sc.onerror=function(){ delete libs[url]; rej(new Error('load')); };
      document.head.appendChild(sc);
    });
    return libs[url];
  }
  function asBuffer(f){ return new Promise(function(res, rej){ var r=new FileReader(); r.onload=function(){ res(r.result); }; r.onerror=rej; r.readAsArrayBuffer(f); }); }
  var PDFJS='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  function readPdf(f){
    return loadScript(PDFJS+'pdf.min.js').then(function(){
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS+'pdf.worker.min.js';
      return asBuffer(f);
    }).then(function(buf){ return window.pdfjsLib.getDocument({ data:buf }).promise; })
    .then(function(pdf){
      var pages=[], n=Math.min(pdf.numPages, 15);
      for (var i=1; i<=n; i++) pages.push(pdf.getPage(i).then(function(pg){ return pg.getTextContent(); })
        .then(function(tc){ return tc.items.map(function(it){ return it.str; }).join(' '); }));
      return Promise.all(pages);
    }).then(function(texts){
      var t=texts.join('\n').replace(/[ \t]+/g,' ').trim();
      if (!t) throw new Error('empty');   // scanned PDFs have no text layer
      return t.slice(0, 8000);
    });
  }
  function readDocx(f){
    return Promise.all([loadScript('https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js'), asBuffer(f)])
      .then(function(r){ return window.mammoth.extractRawText({ arrayBuffer:r[1] }); })
      .then(function(out){ var t=(out.value||'').trim(); if(!t) throw new Error('empty'); return t.slice(0, 8000); });
  }

  // ---------- home ----------
  var h=new Date().getHours();
  $('greeting').textContent = h<12 ? 'Good morning' : h<18 ? 'Good afternoon' : 'Good evening';

  function removeBtn(label, onClick){
    var b=el('button','x'); b.type='button'; b.setAttribute('aria-label', label);
    b.appendChild(icon('i-plus',16)); b.addEventListener('click', onClick); return b;
  }
  function renderUploads(){
    var box=$('uploads'); box.textContent='';
    if (state.calendar) {
      var cal=el('div','upload on');
      var ic=el('span','ic green'); ic.appendChild(icon('i-cal')); cal.appendChild(ic);
      var m=el('span','meta'); m.appendChild(el('span','name', state.calendar.name));
      var n=state.calendar.events.length;
      m.appendChild(el('span','sub ok', (n ? n+' event'+(n===1?'':'s')+' this week' : 'No events in the next 7 days') + (state.calendar.source==='google' ? ' · linked' : '')));
      cal.appendChild(m);
      cal.appendChild(removeBtn(state.calendar.source==='google' ? 'Unlink Google Calendar' : 'Remove your calendar', function(){
        if (state.calendar.source==='google') { unlinkGoogle(); return; }
        state.calendar=null; renderUploads(); toast('Calendar removed');
      }));
      box.appendChild(cal);
    }
    state.files.forEach(function(f, idx){
      var row=el('div','upload');
      var i=el('span','ic orange'); i.appendChild(icon('i-'+f.kind)); row.appendChild(i);
      var mm=el('span','meta'); mm.appendChild(el('span','name',f.name)); mm.appendChild(el('span','sub',f.sub)); row.appendChild(mm);
      row.appendChild(removeBtn('Remove '+f.name, function(){ state.files.splice(idx,1); renderUploads(); toast('Removed '+f.name); }));
      box.appendChild(row);
    });
    if (!state.calendar && !state.files.length) {
      var empty=el('p','empty','Nothing added yet. Add notes, docs, photos or your calendar, or drag files here.');
      box.appendChild(empty);
    }
    var g = state.calendar && state.calendar.source==='google';
    $('linkCalT').textContent = state.calendar && !g ? 'Replace calendar file' : 'Add a calendar file';
    $('linkGoogleT').textContent = g ? 'Refresh Google Calendar' : 'Link Google Calendar';
    $('linkGoogleS').textContent = g ? 'Read your latest events again' : 'Sign in to read your next 7 days';
  }

  var plusBtn=$('plusBtn'), menu=$('plusMenu');
  function setMenu(open){ menu.hidden=!open; plusBtn.setAttribute('aria-expanded', open); }
  plusBtn.addEventListener('click', function(e){ e.stopPropagation(); setMenu(menu.hidden); });
  document.addEventListener('click', function(e){ if(!menu.hidden && !menu.contains(e.target)) setMenu(false); });
  document.addEventListener('keydown', function(e){ if(e.key==='Escape' && !menu.hidden){ setMenu(false); plusBtn.focus(); } });
  $('linkCal').addEventListener('click', function(){ setMenu(false); $('calInput').click(); });

  // ---------- Google Calendar: read-only, in the visitor's browser, with Google's own sign-in ----------
  // The access token lives only in this page's memory; events go to the AI only when the person presses "Lift me".
  var GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
  var gToken = null, gClient = null, gLoading = null;
  function googleId(){ var c = window.LIFELIFT_CONFIG || {}; return String(c.googleClientId || '').trim(); }

  function prepGoogle(){
    if (!googleId()) return Promise.reject(new Error('no_client'));
    if (gClient) return Promise.resolve(gClient);
    if (!gLoading) gLoading = loadScript('https://accounts.google.com/gsi/client').then(function(){
      if (!(window.google && google.accounts && google.accounts.oauth2)) throw new Error('gis');
      gClient = google.accounts.oauth2.initTokenClient({
        client_id: googleId(), scope: GCAL_SCOPE,
        callback: function(resp){
          if (resp.error) { toast(resp.error === 'access_denied' ? 'Google Calendar wasn’t linked: access wasn’t allowed.' : 'Google Calendar wasn’t linked. Please try again.'); return; }
          if (google.accounts.oauth2.hasGrantedAllScopes && !google.accounts.oauth2.hasGrantedAllScopes(resp, GCAL_SCOPE)) {
            toast('To link your calendar, tick “See your calendars” on the Google screen.'); return;
          }
          gToken = resp.access_token; readGoogle();
        },
        error_callback: function(err){
          if (err && err.type === 'popup_closed') return;
          toast(err && err.type === 'popup_failed_to_open' ? 'Your browser blocked the Google window. Allow pop-ups for this site and try again.' : 'Couldn’t open Google sign-in. Please try again.');
        }
      });
      return gClient;
    }).catch(function(e){ gLoading = null; throw e; });
    return gLoading;
  }

  function linkGoogle(){
    setMenu(false);
    if (!googleId()) { toast('Google Calendar linking isn’t switched on for this site yet. You can add a calendar file instead.'); return; }
    // The Google window must open straight from the click, so the sign-in library is loaded when the page opens.
    if (gClient) { gClient.requestAccessToken({ prompt: gToken ? '' : 'consent' }); return; }
    toast('Connecting to Google…');
    prepGoogle().then(function(){ toast('Ready. Choose “Link Google Calendar” again to sign in.'); })
      .catch(function(){ toast('Couldn’t reach Google. Check your connection or ad blocker, then try again.'); });
  }

  function gGet(path, params){
    return fetch('https://www.googleapis.com/calendar/v3/' + path + '?' + new URLSearchParams(params), { headers:{ Authorization:'Bearer ' + gToken } })
      .then(function(r){
        if (r.status === 401) { gToken = null; throw new Error('expired'); }
        if (!r.ok) throw new Error('http ' + r.status);
        return r.json();
      });
  }
  function localDay(s){ var p = s.split('-'); return new Date(+p[0], p[1]-1, +p[2]); }
  function fromGoogle(e){
    if (!e || e.status === 'cancelled' || !e.start) return null;
    var me = (e.attendees || []).filter(function(a){ return a.self; })[0];
    if (me && me.responseStatus === 'declined') return null;
    var allDay = !!e.start.date;
    var start = allDay ? localDay(e.start.date) : new Date(e.start.dateTime);
    var end = allDay ? localDay((e.end && e.end.date) || e.start.date) : new Date((e.end && e.end.dateTime) || e.start.dateTime);
    if (isNaN(start) || isNaN(end)) return null;
    return { start:start, end:end, allDay:allDay, title:String(e.summary || 'Busy').slice(0, 200), key:(e.iCalUID || e.id) + '|' + start.getTime() };
  }

  function readGoogle(){
    var from = startOfToday(), to = new Date(from.getTime() + 7*DAY_MS);
    toast('Reading your Google Calendar…');
    gGet('users/me/calendarList', { minAccessRole:'reader', maxResults:'50' }).then(function(list){
      // The calendars they show in Google Calendar (their own plus any they've ticked), up to 10.
      var cals = (list.items || []).filter(function(c){ return c.primary || c.selected; }).slice(0, 10);
      return Promise.all(cals.map(function(c){
        return gGet('calendars/' + encodeURIComponent(c.id) + '/events', {
          timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents:'true', orderBy:'startTime', maxResults:'100'
        }).then(function(r){ return r.items || []; }).catch(function(){ return []; });
      })).then(function(all){ return { count:cals.length, items:[].concat.apply([], all) }; });
    }).then(function(res){
      var seen = {}, events = res.items.map(fromGoogle).filter(function(e){
        if (!e || seen[e.key]) return false; seen[e.key] = true; return true;
      }).sort(function(a, b){ return a.start - b.start; }).slice(0, 80);
      state.calendar = { name:'Google Calendar', events:events, source:'google' };
      renderUploads();
      toast(events.length ? 'Linked: ' + events.length + ' event' + (events.length === 1 ? '' : 's') + ' in the next 7 days' : 'Linked. No events in the next 7 days.');
    }).catch(function(e){
      toast(e.message === 'expired' ? 'Your Google sign-in ran out. Link Google Calendar again.' : 'Couldn’t read your Google Calendar. Please try again.');
    });
  }

  function unlinkGoogle(){
    if (gToken && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(gToken, function(){});
    gToken = null; state.calendar = null; renderUploads(); toast('Google Calendar unlinked');
  }

  $('linkGoogle').addEventListener('click', linkGoogle);
  if (googleId()) prepGoogle().catch(function(){});
  function addCalendar(f){
    return new Promise(function(done){
      var r=new FileReader();
      r.onload=function(){
        var text=String(r.result);
        if (text.indexOf('BEGIN:VCALENDAR') < 0) { toast('That file isn’t a calendar. Choose an .ics file.'); return done(); }
        var events=parseIcs(text);
        state.calendar={ name:f.name.replace(/\.ics$/i,'') || 'Your calendar', events:events };
        renderUploads();
        toast(events.length ? 'Added '+events.length+' event'+(events.length===1?'':'s')+' from the next 7 days' : 'Calendar added, but it has no events in the next 7 days');
        done();
      };
      r.onerror=function(){ toast('Couldn’t read that file. Try exporting it again.'); done(); };
      r.readAsText(f);
    });
  }

  var MAX_FILES = 8, MAX_MB = 15;
  function addFiles(list){
    var all=Array.prototype.slice.call(list||[]);
    var cals=all.filter(function(f){ return /\.ics$/i.test(f.name) || f.type==='text/calendar'; });
    var rest=all.filter(function(f){ return cals.indexOf(f) < 0; });
    var tooBig=rest.filter(function(f){ return f.size > MAX_MB*1048576; });
    rest=rest.filter(function(f){ return f.size <= MAX_MB*1048576; }).slice(0, Math.max(0, MAX_FILES - state.files.length));
    if (tooBig.length) toast(tooBig[0].name+' is over '+MAX_MB+' MB. Try a smaller file.');
    else if (all.length && !cals.length && !rest.length) toast('You can add up to '+MAX_FILES+' files. Remove one first.');
    if (cals.length) addCalendar(cals[0]);
    if (!rest.length) return;
    $('uploads').setAttribute('aria-busy','true'); toast('Reading '+(rest.length===1 ? rest[0].name : rest.length+' files')+'…');
    Promise.all(rest.map(readFile)).then(function(entries){
      entries.reverse().forEach(function(e){ state.files.unshift(e); });
      $('uploads').removeAttribute('aria-busy');
      renderUploads(); toast(entries.length===1 ? 'Added '+entries[0].name : 'Added '+entries.length+' files');
    });
  }

  $('calInput').addEventListener('change', function(){ var f=this.files[0]; this.value=''; if (f) addCalendar(f); });
  $('uploadBtn').addEventListener('click', function(){ setMenu(false); $('fileInput').click(); });
  $('addFiles').addEventListener('click', function(){ $('fileInput').click(); });
  $('fileInput').addEventListener('change', function(){ var fl=Array.prototype.slice.call(this.files); this.value=''; addFiles(fl); });

  // Drag files anywhere onto the page.
  var dragDepth=0, shell=$('shell');
  function hasFiles(e){ return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types||[], 'Files') > -1; }
  document.addEventListener('dragenter', function(e){ if(!hasFiles(e)) return; e.preventDefault(); dragDepth++; shell.classList.add('dragging'); });
  document.addEventListener('dragover', function(e){ if(hasFiles(e)) e.preventDefault(); });
  document.addEventListener('dragleave', function(e){ if(!hasFiles(e)) return; dragDepth=Math.max(0,dragDepth-1); if(!dragDepth) shell.classList.remove('dragging'); });
  document.addEventListener('drop', function(e){ if(!hasFiles(e)) return; e.preventDefault(); dragDepth=0; shell.classList.remove('dragging'); addFiles(e.dataTransfer.files); });

  document.querySelectorAll('[data-fill]').forEach(function(b){
    b.addEventListener('click', function(){ var t=$('ask'); t.value=b.getAttribute('data-fill'); t.focus(); });
  });
  // Past lifts: the person's own, saved in this browser only.
  var PAST_STORE='lifelift.pastLifts';
  function loadPast(){ try { var v=JSON.parse(localStorage.getItem(PAST_STORE)||'[]'); return Array.isArray(v)?v.filter(function(x){ return x && typeof x.prompt==='string'; }):[]; } catch(e){ return []; } }
  function savePast(list){ try { localStorage.setItem(PAST_STORE, JSON.stringify(list.slice(0,6))); } catch(e){} }
  function rememberLift(prompt){
    var list=loadPast().filter(function(x){ return x.prompt!==prompt; });
    list.unshift({ prompt:prompt }); savePast(list); renderPast(prompt);
  }
  function renderPast(current){
    var box=$('pastList'); box.textContent='';
    var list=loadPast();
    if(!list.length){ box.appendChild(el('p','empty','Your lifts will show up here.')); return; }
    list.forEach(function(x){
      var a=el('a','past', x.prompt.length>42 ? x.prompt.slice(0,40).trim()+'…' : x.prompt); a.href='#lifts'; a.title=x.prompt;
      if (current && x.prompt===current) a.setAttribute('aria-current','page');
      a.addEventListener('click', function(e){ e.preventDefault(); startLift(x.prompt); });
      box.appendChild(a);
    });
  }
  $('newLift').addEventListener('click', function(){
    $('ask').value=''; state.result=null; state.followUps=[]; state.messages=[]; markPast(null);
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
  function payload(extra){
    var body = {
      prompt: state.prompt,
      calendar: state.calendar ? state.calendar.events.map(function(e){
        return { day: fmtDay(e.start), start: e.allDay ? 'all day' : fmtTime(e.start), end: e.allDay ? '' : fmtTime(e.end), title: e.title };
      }) : [],
      files: state.files.map(function(f){ return { name:f.name, text:f.text, image:f.image }; }),
      followUps: state.followUps,
      previous: state.followUps.length && state.result ? { options: state.result.options.map(function(o){ return { title:o.title }; }) } : null
    };
    if (extra) Object.keys(extra).forEach(function(k){ body[k]=extra[k]; });
    return body;
  }

  // ---------- your own OpenAI key (used when there is no Life Lift server, e.g. on GitHub Pages) ----------
  var KEY_STORE = 'lifelift.openaiKey', MODEL_STORE = 'lifelift.openaiModel';
  function store(k, v){ try { if (v === undefined) return localStorage.getItem(k) || ''; if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch(e) { return ''; } }
  var hasServer = null; // null = not checked yet

  function callServer(body){
    return fetch('api/lift', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify(body) })
      .then(function(res){
        var isJSON = (res.headers.get('content-type')||'').indexOf('application/json') > -1;
        if (!isJSON) return { ok:false, offline:true };              // no server (e.g. GitHub Pages)
        return res.json().then(function(data){ return { ok:res.ok, status:res.status, data:data }; });
      })
      .catch(function(){ return { ok:false, offline:true }; });
  }
  function callDirect(key, body){
    return window.LifeLiftAI.ask(body, { apiKey:key, model:store(MODEL_STORE), keyHint:'the key you added (+ menu, “Your OpenAI key”)' })
      .then(function(data){ return { ok:true, data:data, direct:true }; })
      .catch(function(err){ return { ok:false, direct:true, data:{ error:err.code || 'openai', message:err.message } }; });
  }
  function callAI(extra){
    var key = store(KEY_STORE), body = payload(extra);
    if (hasServer === false && key) return callDirect(key, body);
    return callServer(body).then(function(r){
      if (!r.offline) { hasServer = true; return r; }
      hasServer = false;
      return key ? callDirect(key, body) : r;
    });
  }

  function isValid(r){ return r && r.noticed && Array.isArray(r.options) && r.options.length; }
  function isGuide(g){ return g && typeof g.title === 'string' && Array.isArray(g.steps) && g.steps.length; }

  function markPast(){ renderPast(null); }

  // ---------- conversation ----------
  // state.messages holds the chat: { role:'user', text, att } | { role:'ai', result, picked, note, noteKey, week }
  // | { role:'say', text, keyButton } | { role:'error', text }
  function userMsg(text){
    var att=[];
    if (state.calendar) att.push(state.calendar.name);
    state.files.forEach(function(f){ att.push(f.name); });
    return { role:'user', text:text, att:att };
  }

  function startLift(prompt){
    rememberLift(prompt);
    state.prompt = prompt; state.followUps = []; state.result = null;
    state.messages = [userMsg(prompt)];
    if (location.hash !== '#lifts') location.hash = 'lifts'; else route();
    runLift();
  }

  function startSetup(m, i){
    if (state.busy) return;
    var o = m.result.options[i];
    state.messages.push({ role:'user', text:'Help me set up “'+o.title+'”', att:[] });
    state.messages = state.messages.filter(function(x){ return x.role !== 'error'; });
    if (m.result === EXAMPLE_RESULT && state.aiAvailable === false) {
      state.messages.push({ role:'setup', guide:EXAMPLE_SETUPS[i], done:[], example:true });
      renderThread(true); return;
    }
    state.setupBusy = true; setBusy(true);
    callAI({ mode:'setup', option:o }).then(function(r){
      state.setupBusy = false;
      if (r.ok && isGuide(r.data)) {
        state.aiAvailable = true;
        state.messages.push({ role:'setup', guide:r.data, done:[] });
      } else if ((r.offline || (r.data && r.data.error === 'no_key')) && m.result === EXAMPLE_RESULT) {
        state.aiAvailable = false;
        state.messages.push({ role:'setup', guide:EXAMPLE_SETUPS[i], done:[], example:true });
      } else if (r.offline || (r.data && r.data.error === 'no_key')) {
        state.aiAvailable = false;
        state.messages.push({ role:'say', text:'Add your OpenAI key and I’ll write a setup guide made for you.', keyButton:true });
      } else {
        state.messages.push({ role:'error', text:(r.data && r.data.message) || 'Something went wrong. Please try again.', retry:function(){ state.messages.pop(); state.messages.pop(); startSetup(m, i); } });
      }
      setBusy(false);
    });
  }

  function runLift(){
    if (state.busy) return;
    state.messages = state.messages.filter(function(m){ return m.role !== 'error'; });
    setBusy(true);
    callAI().then(function(r){
      var first = !state.messages.some(function(m){ return m.role === 'ai'; });
      if (r.ok && isValid(r.data)) {
        state.aiAvailable = true; state.result = r.data;
        state.messages.push({ role:'ai', result:r.data, picked:null, week:first,
          note:'Written by AI for you. Double-check anything important.' });
      } else if (r.offline || (r.data && r.data.error === 'no_key')) {
        state.aiAvailable = false; state.result = EXAMPLE_RESULT;
        state.messages.push({ role:'ai', result:EXAMPLE_RESULT, picked:1, week:first,
          note: r.offline ? 'These are example ideas. Add your own OpenAI key to get personal ones.' : 'These are example ideas. Add your OpenAI API key to .env to get personal ones.',
          noteKey: !!r.offline });
      } else {
        if (state.followUps.length && !first) state.followUps.pop();
        state.messages.push({ role:'error', text:(r.data && r.data.message) || 'Something went wrong. Please try again.' });
      }
      setBusy(false);
    });
  }

  function setBusy(on){
    state.busy = on;
    $('followForm').querySelector('button').disabled = on;
    renderThread(true);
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
    if (location.hash === '#lifts' && state.prompt) { state.followUps=[]; state.messages=[userMsg(state.prompt)]; runLift(); }
  });

  // Next 7 days from the person's calendar: daytime hours (6 am–5 pm) and evening hours (5–10 pm) booked.
  function overlapMin(e, day, fromH, toH){
    if (e.allDay) return 0;
    var a = new Date(day); a.setHours(fromH,0,0,0); var b = new Date(day); b.setHours(toH,0,0,0);
    return Math.max(0, (Math.min(e.end, b) - Math.max(e.start, a)) / 60000);
  }
  function weekCard(){
    if (!(state.calendar && state.calendar.events.length)) return null;
    var card=el('div','week-card'), w=el('div','week'); w.setAttribute('role','img'); card.appendChild(w);
    var label=[], today=startOfToday();
    for (var k=0; k<7; k++) {
      var day=new Date(today.getTime()+k*DAY_MS), name=day.toLocaleDateString([], { weekday:'short' });
      var dayMin=0, eveMin=0;
      state.calendar.events.forEach(function(e){ dayMin+=overlapMin(e,day,6,17); eveMin+=overlapMin(e,day,17,22); });
      dayMin=Math.min(dayMin,660); eveMin=Math.min(eveMin,300);
      var col=el('div','col'), d=el('div','day');
      var wk=el('i','work'); wk.style.height=Math.round(dayMin/660*64)+'px';
      var ev=el('i','eve'); ev.style.height=Math.round(eveMin/300*34)+'px';
      col.appendChild(wk); col.appendChild(ev); d.appendChild(col); d.appendChild(el('span',null,name)); w.appendChild(d);
      label.push(name+': '+Math.round(dayMin/60*10)/10+' h daytime, '+Math.round(eveMin/60*10)/10+' h evening');
    }
    var lg=el('div','legend'); lg.setAttribute('aria-hidden','true');
    [['var(--mint-2)','Daytime'],['var(--apricot)','Evenings']].forEach(function(x){ var s=el('span'); var i=el('i'); i.style.background=x[0]; s.appendChild(i); s.appendChild(document.createTextNode(x[1])); lg.appendChild(s); });
    w.appendChild(lg);
    w.setAttribute('aria-label','Your next 7 days: '+label.join('; '));
    return card;
  }

  // ---------- rendering the chat ----------
  function aiShell(short){
    var row=el('div','msg ai');
    var av=el('span','mark avatar'); av.appendChild(icon('i-lift',22)); row.appendChild(av);
    var body=el('div','msg-body'+(short?' short':'')); body.appendChild(el('p','who','Life Lift')); row.appendChild(body);
    return { row:row, body:body };
  }

  function optionList(m, mi){
    var r=m.result, ol=el('ol','opts');
    r.options.forEach(function(o,i){
      var tone=TONES[i%TONES.length], sel=m.picked===i, sid='steps-'+mi+'-'+i;
      var li=el('li','opt'+(sel?' sel':''));
      var row=el('div','opt-row');
      row.appendChild(el('span','num t-'+tone, String(i+1)));
      var tx=el('div','opt-txt'); tx.appendChild(el('h3',null,o.title)); tx.appendChild(el('p',null,o.body));
      if(o.tools){ var tl=el('p','tools'); tl.appendChild(el('b',null,'Works with: ')); tl.appendChild(document.createTextNode(o.tools)); tx.appendChild(tl); }
      row.appendChild(tx);
      var btn=el('button','btn-try', sel?'Set it up':'Try this'); btn.type='button';
      btn.setAttribute('aria-expanded', sel); btn.setAttribute('aria-controls',sid);
      btn.addEventListener('click', function(){
        if(sel){ startSetup(m, i); return; }
        m.picked=i; renderThread(false);
        var nb=document.querySelector('[aria-controls="'+sid+'"]'); if(nb) nb.focus();
      });
      row.appendChild(btn); li.appendChild(row);
      var st=el('div','steps'); st.id=sid; st.hidden=!sel;
      (o.steps||[]).forEach(function(s,k){ var d=el('div','step t-'+tone); d.appendChild(el('b',null,String(k+1))); d.appendChild(el('span',null,s)); st.appendChild(d); });
      li.appendChild(st); ol.appendChild(li);
    });
    return ol;
  }

  function copyText(text, btn){
    function done(){ var t=btn.textContent; btn.textContent='Copied'; setTimeout(function(){ btn.textContent=t; }, 1600); }
    function fallback(){ var pre=btn.parentNode.querySelector('.copy-text'); var r=document.createRange(); r.selectNodeContents(pre); var sel=getSelection(); sel.removeAllRanges(); sel.addRange(r); toast('Text selected. Press Ctrl+C or ⌘C to copy.'); }
    try { navigator.clipboard.writeText(text).then(done, fallback); } catch(e) { fallback(); }
  }
  function safeLink(u){ return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"<>]*)?$/i.test(u||'') ? u : ''; }

  function setupMessage(m, mi){
    var g=m.guide, sh=aiShell(false), body=sh.body;
    body.classList.add('setup');
    body.appendChild(el('h2',null,g.title));
    body.appendChild(el('p','sub',g.intro));
    var meta=el('div','setup-meta');
    if (g.minutes) meta.appendChild(el('span','chip-s t-butter','About '+g.minutes+' min'));
    (g.tools||[]).forEach(function(t){ meta.appendChild(el('span','chip-s t-mint',t)); });
    body.appendChild(meta);
    var total=g.steps.length, count=m.done.filter(Boolean).length;
    var prog=el('div','progress'); prog.setAttribute('role','progressbar'); prog.setAttribute('aria-valuemin','0'); prog.setAttribute('aria-valuemax',String(total)); prog.setAttribute('aria-valuenow',String(count));
    prog.setAttribute('aria-label','Setup progress');
    var bar=el('i'); bar.style.width=Math.round(count/total*100)+'%'; prog.appendChild(bar);
    var pl=el('p','progress-l', count===total ? 'All '+total+' steps done' : count+' of '+total+' steps done');
    body.appendChild(pl); body.appendChild(prog);
    var ol=el('ol','setup-steps');
    g.steps.forEach(function(st, k){
      var li=el('li','sstep'+(m.done[k]?' done':''));
      var id='s-'+mi+'-'+k, cb=el('input'); cb.type='checkbox'; cb.id=id; cb.checked=!!m.done[k];
      cb.addEventListener('change', function(){
        m.done[k]=cb.checked; renderThread(false);
        var again=document.getElementById(id); if (again) again.focus();
      });
      var head=el('div','sstep-head'); head.appendChild(cb);
      var lab=el('label'); lab.htmlFor=id; lab.appendChild(el('span','sstep-n',String(k+1))); lab.appendChild(el('span','sstep-t',st.title)); head.appendChild(lab);
      li.appendChild(head);
      var inner=el('div','sstep-body');
      inner.appendChild(el('p',null,st.detail));
      if (st.copy_text) {
        var box=el('div','copy-box');
        box.appendChild(el('p','copy-l',st.copy_label || 'Text to copy'));
        box.appendChild(el('p','copy-text',st.copy_text));
        var cbtn=el('button','copy-btn','Copy'); cbtn.type='button';
        cbtn.addEventListener('click', function(){ copyText(st.copy_text, cbtn); });
        box.appendChild(cbtn); inner.appendChild(box);
      }
      var url=safeLink(st.link_url);
      if (url) { var a=el('a','step-link',(st.link_label||'Open')+' ↗'); a.href=url; a.target='_blank'; a.rel='noopener noreferrer'; inner.appendChild(a); }
      li.appendChild(inner); ol.appendChild(li);
    });
    body.appendChild(ol);
    if (count===total) {
      var fin=el('div','setup-done'); fin.appendChild(el('p','setup-done-t','You’re set up.')); fin.appendChild(el('p',null,g.check_in)); body.appendChild(fin);
    } else if (g.check_in) {
      var ci=el('p','sub'); ci.appendChild(el('b',null,'How you’ll know it’s working: ')); ci.appendChild(document.createTextNode(g.check_in)); body.appendChild(ci);
    }
    if (m.example) { var n=el('p','note','This is an example guide. '); n.appendChild(keyButton()); n.appendChild(document.createTextNode(' to get one made for you.')); body.appendChild(n); }
    return sh.row;
  }

  function keyButton(){
    var b=el('button','link-btn','Add my key'); b.type='button'; b.addEventListener('click', openKeyDialog); return b;
  }

  function renderThread(scroll){
    var chat=$('chat'); chat.textContent='';
    state.messages.forEach(function(m, mi){
      if (m.role === 'user') {
        var row=el('div','msg user'), b=el('div','bubble', m.text);
        if (m.att && m.att.length) { var att=el('div','att'); m.att.forEach(function(n){ att.appendChild(el('span',null,n)); }); b.appendChild(att); }
        row.appendChild(b); chat.appendChild(row); return;
      }
      if (m.role === 'say') {
        var sh=aiShell(true); sh.body.appendChild(el('p','sub', m.text));
        if (m.keyButton) sh.body.appendChild(keyButton());
        chat.appendChild(sh.row); return;
      }
      if (m.role === 'error') {
        var er=aiShell(false), a=el('div','alert'); a.setAttribute('role','alert');
        a.appendChild(el('span',null,m.text));
        var tb=el('button',null,'Try again'); tb.type='button'; tb.addEventListener('click', m.retry || runLift); a.appendChild(tb);
        er.body.appendChild(a); chat.appendChild(er.row); return;
      }
      if (m.role === 'setup') { chat.appendChild(setupMessage(m, mi)); return; }
      var r=m.result, x=aiShell(false);
      var lead=el('div','lead'), lt=el('div','lead-txt');
      lt.appendChild(el('h2',null,r.noticed.title)); lt.appendChild(el('p',null,r.noticed.body)); lead.appendChild(lt);
      if (m.week) { var wc=weekCard(); if (wc) lead.appendChild(wc); }
      x.body.appendChild(lead);
      x.body.appendChild(el('h3','opts-t', r.heading || 'Three ideas to try'));
      x.body.appendChild(el('p','sub', r.subheading || 'Pick one. We’ll set it up with you step by step.'));
      x.body.appendChild(optionList(m, mi));
      if (m.note) { var n=el('p','note', m.note); if (m.noteKey) { n.appendChild(document.createTextNode(' ')); n.appendChild(keyButton()); } x.body.appendChild(n); }
      chat.appendChild(x.row);
    });
    if (state.busy) {
      var t=aiShell(true), th=el('div','thinking'); th.setAttribute('role','status');
      var d=el('span','dots'); d.setAttribute('aria-hidden','true'); d.appendChild(el('i')); d.appendChild(el('i')); d.appendChild(el('i'));
      th.appendChild(d); th.appendChild(document.createTextNode(state.setupBusy ? 'Writing your setup steps…' : state.followUps.length ? 'Updating your ideas…' : 'Looking for easy wins…'));
      t.body.appendChild(th); chat.appendChild(t.row);
    }
    if (scroll && chat.lastElementChild && state.messages.length > 1) {
      chat.lastElementChild.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block:'start' });
    }
  }

  $('followForm').addEventListener('submit', function(e){
    e.preventDefault();
    var t=$('ask2'), v=t.value.trim(); if(!v || state.busy) return;
    t.value='';
    state.messages.push(userMsg(v));
    if (state.aiAvailable === false) {
      state.messages.push({ role:'say', text:'Add your OpenAI key and I’ll update these ideas for you.', keyButton:true });
      renderThread(true); return;
    }
    state.followUps.push(v);
    runLift();
  });
  $('ask2').addEventListener('keydown', function(e){ if(e.key==='Enter' && !e.shiftKey){ e.preventDefault(); $('followForm').requestSubmit(); } });

  // ---------- routing ----------
  function route(){
    var v = location.hash==='#lifts' ? 'lifts' : 'home';
    $('view-home').hidden = v!=='home';
    $('view-lifts').hidden = v!=='lifts';
    if(v==='lifts'){
      if(!state.messages.length && !state.busy){ state.prompt = state.prompt || $('ask').placeholder; state.messages=[userMsg(state.prompt)]; runLift(); }
      else renderThread(false);
    }
    window.scrollTo(0,0);
  }
  window.addEventListener('hashchange', route);

  renderUploads(); renderPast(null); renderQuote(); route();
})();
