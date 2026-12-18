(() => {
  'use strict';

  const STORAGE_KEY = 'reallife_rpg_save_v1';
  const STAT_KEYS = ['mente', 'corpo', 'lavoro', 'spirito'];

  const BOSS_REWARDS = {
    25: { xp: 50, gold: 20 },
    50: { xp: 100, gold: 40 }
  };

  // ---------------------------------------------------------------
  // DEFAULT STATE
  // ---------------------------------------------------------------
  function uid() {
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function todayStr() {
    return new Date().toISOString().slice(0, 10);
  }

  function defaultState() {
    const now = new Date().toISOString();
    return {
      character: { name: 'Eroe', level: 1, xp: 0, gold: 50 },
      stats: { mente: 0, corpo: 0, lavoro: 0, spirito: 0 },
      quests: [
        { id: uid(), name: 'Allenamento mattutino', xp: 20, gold: 10, stat: 'corpo', done: false },
        { id: uid(), name: 'Leggere 20 pagine', xp: 15, gold: 8, stat: 'mente', done: false },
        { id: uid(), name: 'Completare task prioritario di lavoro', xp: 25, gold: 15, stat: 'lavoro', done: false },
        { id: uid(), name: '10 minuti di meditazione', xp: 10, gold: 5, stat: 'spirito', done: false }
      ],
      rewards: [
        { id: uid(), name: '1 ora di gaming', cost: 50 },
        { id: uid(), name: 'Cena fuori', cost: 150 }
      ],
      redeemed: [],
      weekly: { xp: 0, stats: { mente: 0, corpo: 0, lavoro: 0, spirito: 0 }, startDate: now },
      lastDailyReset: todayStr()
    };
  }

  function sanitizeState(parsed) {
    const base = defaultState();
    if (!parsed || typeof parsed !== 'object') return base;
    const s = base;
    if (parsed.character) Object.assign(s.character, parsed.character);
    if (parsed.stats) Object.assign(s.stats, parsed.stats);
    if (Array.isArray(parsed.quests)) s.quests = parsed.quests;
    if (Array.isArray(parsed.rewards)) s.rewards = parsed.rewards;
    if (Array.isArray(parsed.redeemed)) s.redeemed = parsed.redeemed;
    if (parsed.weekly) {
      s.weekly.xp = parsed.weekly.xp || 0;
      if (parsed.weekly.stats) Object.assign(s.weekly.stats, parsed.weekly.stats);
      if (parsed.weekly.startDate) s.weekly.startDate = parsed.weekly.startDate;
    }
    if (parsed.lastDailyReset) s.lastDailyReset = parsed.lastDailyReset;
    return s;
  }

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      return sanitizeState(JSON.parse(raw));
    } catch (e) {
      console.error('Errore nel caricamento del salvataggio, uso i valori di default.', e);
      return defaultState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      console.error('Errore nel salvataggio.', e);
      showToast('Errore: impossibile salvare i dati');
    }
  }

  // ---------------------------------------------------------------
  // AUDIO (Web Audio API) + VIBRAZIONE
  // ---------------------------------------------------------------
  let audioCtx = null;
  function getAudioCtx() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  }

  function playTone(freq, duration, delay = 0, type = 'sine', volume = 0.2) {
    const ctx = getAudioCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  function sfxComplete() {
    playTone(660, 0.1, 0, 'triangle', 0.18);
    playTone(880, 0.12, 0.08, 'triangle', 0.18);
    if (navigator.vibrate) navigator.vibrate(40);
  }

  function sfxLevelUp() {
    [523, 659, 784, 1046].forEach((f, i) => playTone(f, 0.18, i * 0.09, 'triangle', 0.22));
    if (navigator.vibrate) navigator.vibrate([40, 40, 80]);
  }

  function sfxBossDefeat() {
    [392, 523, 659, 784, 988].forEach((f, i) => playTone(f, 0.22, i * 0.1, 'sawtooth', 0.16));
    if (navigator.vibrate) navigator.vibrate([60, 40, 60, 40, 120]);
  }

  function sfxBuy() {
    playTone(440, 0.08, 0, 'square', 0.12);
    if (navigator.vibrate) navigator.vibrate(25);
  }

  function sfxError() {
    playTone(180, 0.18, 0, 'square', 0.14);
    if (navigator.vibrate) navigator.vibrate([20, 30, 20]);
  }

  // ---------------------------------------------------------------
  // TOAST
  // ---------------------------------------------------------------
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // ---------------------------------------------------------------
  // PROGRESSIONE (XP / LIVELLO / GOLD / STATS)
  // ---------------------------------------------------------------
  function xpNeededFor(level) {
    return level * 100;
  }

  function grantRewards({ xp = 0, gold = 0, stat = null }) {
    state.character.xp += xp;
    state.character.gold += gold;
    state.weekly.xp += xp;
    if (stat && STAT_KEYS.includes(stat)) {
      state.stats[stat] += 1;
      state.weekly.stats[stat] += 1;
    }
    let leveledUp = false;
    while (state.character.xp >= xpNeededFor(state.character.level)) {
      state.character.xp -= xpNeededFor(state.character.level);
      state.character.level += 1;
      leveledUp = true;
    }
    if (leveledUp) {
      sfxLevelUp();
      showToast(`⭐ Livello ${state.character.level} raggiunto!`);
    }
    saveState();
  }

  // ---------------------------------------------------------------
  // RENDER: HERO
  // ---------------------------------------------------------------
  function renderHero() {
    document.getElementById('char-name').value = state.character.name;
    document.getElementById('level-value').textContent = state.character.level;
    document.getElementById('gold-value').textContent = state.character.gold;

    const needed = xpNeededFor(state.character.level);
    document.getElementById('xp-current').textContent = state.character.xp;
    document.getElementById('xp-needed').textContent = needed;
    const pct = Math.min(100, Math.round((state.character.xp / needed) * 100));
    document.getElementById('xp-fill').style.width = pct + '%';

    STAT_KEYS.forEach(key => {
      const val = state.stats[key] || 0;
      document.getElementById('val-' + key).textContent = val;
      document.getElementById('bar-' + key).style.width = statBarPercent(val) + '%';
    });
  }

  // Ogni 20 punti la barra della statistica si "ricarica" visivamente da 0 a 100%
  function statBarPercent(val) {
    const cyclePos = val % 20;
    return cyclePos === 0 && val > 0 ? 100 : (cyclePos / 20) * 100;
  }

  // ---------------------------------------------------------------
  // RENDER: DAILY QUEST
  // ---------------------------------------------------------------
  function renderQuests() {
    const list = document.getElementById('quest-list');
    list.innerHTML = '';
    if (state.quests.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-hint';
      li.textContent = 'Nessuna quest. Aggiungine una qui sotto.';
      list.appendChild(li);
      return;
    }
    state.quests.forEach(q => {
      const li = document.createElement('li');
      li.className = 'item-card' + (q.done ? ' done' : '');

      const completeBtn = document.createElement('button');
      completeBtn.className = 'item-complete-btn' + (q.done ? ' checked' : '');
      completeBtn.innerHTML = q.done
        ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M20 6L9 17l-5-5"/></svg>'
        : '';
      completeBtn.setAttribute('aria-label', 'Completa quest');
      completeBtn.addEventListener('click', () => completeQuest(q.id, completeBtn));

      const main = document.createElement('div');
      main.className = 'item-main';
      main.innerHTML = `
        <span class="item-name">${escapeHtml(q.name)}</span>
        <div class="item-meta">
          <span class="tag tag-xp">+${q.xp} XP</span>
          <span class="tag tag-gold">+${q.gold} Gold</span>
          <span class="tag tag-stat">${q.stat}</span>
        </div>`;
      main.addEventListener('click', () => openQuestModal(q));

      const editBtn = document.createElement('button');
      editBtn.className = 'item-edit-btn';
      editBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
      editBtn.setAttribute('aria-label', 'Modifica quest');
      editBtn.addEventListener('click', (e) => { e.stopPropagation(); openQuestModal(q); });

      li.appendChild(completeBtn);
      li.appendChild(main);
      li.appendChild(editBtn);
      list.appendChild(li);
    });
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function completeQuest(id, btnEl) {
    const q = state.quests.find(x => x.id === id);
    if (!q || q.done) return;
    q.done = true;
    sfxComplete();
    if (btnEl) btnEl.classList.add('pop');
    grantRewards({ xp: q.xp, gold: q.gold, stat: q.stat });
    renderAll();
    showToast(`✓ ${q.name} completata`);
  }

  function newDay() {
    state.quests.forEach(q => { q.done = false; });
    state.lastDailyReset = todayStr();
    saveState();
    renderQuests();
    showToast('🔄 Nuovo giorno! Quest azzerate.');
  }

  // ---------- Quest modal ----------
  let editingQuestId = null;
  function openQuestModal(quest) {
    editingQuestId = quest ? quest.id : null;
    document.getElementById('modal-quest-title').textContent = quest ? 'Modifica Quest' : 'Nuova Quest';
    document.getElementById('input-quest-name').value = quest ? quest.name : '';
    document.getElementById('input-quest-xp').value = quest ? quest.xp : 15;
    document.getElementById('input-quest-gold').value = quest ? quest.gold : 10;
    document.getElementById('input-quest-stat').value = quest ? quest.stat : 'mente';
    document.getElementById('btn-quest-delete').classList.toggle('hidden', !quest);
    document.getElementById('modal-quest').classList.remove('hidden');
  }
  function closeQuestModal() {
    document.getElementById('modal-quest').classList.add('hidden');
    editingQuestId = null;
  }
  function saveQuestFromModal() {
    const name = document.getElementById('input-quest-name').value.trim();
    const xp = Math.max(1, parseInt(document.getElementById('input-quest-xp').value, 10) || 1);
    const gold = Math.max(0, parseInt(document.getElementById('input-quest-gold').value, 10) || 0);
    const stat = document.getElementById('input-quest-stat').value;
    if (!name) { showToast('Inserisci un nome per la quest'); return; }

    if (editingQuestId) {
      const q = state.quests.find(x => x.id === editingQuestId);
      if (q) { q.name = name; q.xp = xp; q.gold = gold; q.stat = stat; }
    } else {
      state.quests.push({ id: uid(), name, xp, gold, stat, done: false });
    }
    saveState();
    renderQuests();
    closeQuestModal();
  }
  function deleteQuestFromModal() {
    if (!editingQuestId) return;
    state.quests = state.quests.filter(x => x.id !== editingQuestId);
    saveState();
    renderQuests();
    closeQuestModal();
  }

  // ---------------------------------------------------------------
  // BOSS FIGHT
  // ---------------------------------------------------------------
  const boss = {
    duration: 25 * 60,
    remaining: 25 * 60,
    running: false,
    intervalId: null
  };

  function formatTime(totalSeconds) {
    const m = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const s = Math.floor(totalSeconds % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  }

  function renderBoss() {
    document.getElementById('boss-timer-display').textContent = formatTime(boss.remaining);
    const pct = Math.max(0, Math.round((boss.remaining / boss.duration) * 100));
    document.getElementById('boss-hp-fill').style.width = pct + '%';
    document.getElementById('boss-hp-pct').textContent = pct + '%';
    document.getElementById('btn-boss-start').disabled = boss.running;
    document.getElementById('btn-boss-pause').disabled = !boss.running;
    const minutesKey = boss.duration / 60;
    const reward = BOSS_REWARDS[minutesKey] || BOSS_REWARDS[25];
    document.getElementById('boss-reward-info').textContent = `Ricompensa: ${reward.xp} XP · ${reward.gold} Gold`;
  }

  function selectBossDuration(minutes) {
    if (boss.running) return;
    boss.duration = minutes * 60;
    boss.remaining = boss.duration;
    document.querySelectorAll('.duration-btn').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.duration, 10) === minutes);
    });
    renderBoss();
  }

  function startBoss() {
    if (boss.running || boss.remaining <= 0) return;
    boss.running = true;
    getAudioCtx();
    boss.intervalId = setInterval(() => {
      boss.remaining -= 1;
      if (boss.remaining % 5 === 0) {
        const sprite = document.getElementById('boss-sprite');
        sprite.classList.add('hit');
        setTimeout(() => sprite.classList.remove('hit'), 300);
      }
      if (boss.remaining <= 0) {
        boss.remaining = 0;
        clearInterval(boss.intervalId);
        boss.running = false;
        bossDefeated();
      }
      renderBoss();
    }, 1000);
    renderBoss();
  }

  function pauseBoss() {
    if (!boss.running) return;
    clearInterval(boss.intervalId);
    boss.running = false;
    renderBoss();
  }

  function resetBoss() {
    clearInterval(boss.intervalId);
    boss.running = false;
    boss.remaining = boss.duration;
    renderBoss();
  }

  function bossDefeated() {
    const minutesKey = boss.duration / 60;
    const reward = BOSS_REWARDS[minutesKey] || BOSS_REWARDS[25];
    sfxBossDefeat();
    grantRewards({ xp: reward.xp, gold: reward.gold });
    renderAll();
    showToast(`⚔ Boss sconfitto! +${reward.xp} XP · +${reward.gold} Gold`);
    setTimeout(() => { boss.remaining = boss.duration; renderBoss(); }, 1500);
  }

  // ---------------------------------------------------------------
  // LOOT SHOP
  // ---------------------------------------------------------------
  function renderRewards() {
    const list = document.getElementById('reward-list');
    list.innerHTML = '';
    if (state.rewards.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-hint';
      li.textContent = 'Nessun premio configurato. Aggiungine uno qui sotto.';
      list.appendChild(li);
    } else {
      state.rewards.forEach(r => {
        const li = document.createElement('li');
        li.className = 'item-card';

        const main = document.createElement('div');
        main.className = 'item-main';
        main.innerHTML = `
          <span class="item-name">${escapeHtml(r.name)}</span>
          <div class="item-meta"><span class="tag tag-gold">${r.cost} Gold</span></div>`;
        main.addEventListener('click', () => openRewardModal(r));

        const buyBtn = document.createElement('button');
        buyBtn.className = 'buy-btn';
        buyBtn.textContent = 'Acquista';
        buyBtn.disabled = state.character.gold < r.cost;
        buyBtn.addEventListener('click', (e) => { e.stopPropagation(); buyReward(r.id); });

        li.appendChild(main);
        li.appendChild(buyBtn);
        list.appendChild(li);
      });
    }

    const redeemedList = document.getElementById('redeemed-list');
    redeemedList.innerHTML = '';
    if (state.redeemed.length === 0) {
      const li = document.createElement('li');
      li.className = 'empty-hint';
      li.textContent = 'Nessuna ricompensa riscattata ancora.';
      redeemedList.appendChild(li);
    } else {
      state.redeemed.slice().reverse().forEach(r => {
        const li = document.createElement('li');
        li.className = 'redeemed-item';
        const date = new Date(r.date);
        const dateStr = isNaN(date) ? '' : date.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' });
        li.innerHTML = `<span class="r-name">${escapeHtml(r.name)}</span><span class="r-date">${r.cost}G · ${dateStr}</span>`;
        redeemedList.appendChild(li);
      });
    }
  }

  function buyReward(id) {
    const r = state.rewards.find(x => x.id === id);
    if (!r) return;
    if (state.character.gold < r.cost) {
      sfxError();
      showToast('Gold insufficiente per questo premio');
      return;
    }
    state.character.gold -= r.cost;
    state.redeemed.push({ id: uid(), name: r.name, cost: r.cost, date: new Date().toISOString() });
    sfxBuy();
    saveState();
    renderAll();
    showToast(`🎁 Riscattato: ${r.name}`);
  }

  // ---------- Reward modal ----------
  let editingRewardId = null;
  function openRewardModal(reward) {
    editingRewardId = reward ? reward.id : null;
    document.getElementById('modal-reward-title').textContent = reward ? 'Modifica Premio' : 'Nuovo Premio';
    document.getElementById('input-reward-name').value = reward ? reward.name : '';
    document.getElementById('input-reward-cost').value = reward ? reward.cost : 50;
    document.getElementById('btn-reward-delete').classList.toggle('hidden', !reward);
    document.getElementById('modal-reward').classList.remove('hidden');
  }
  function closeRewardModal() {
    document.getElementById('modal-reward').classList.add('hidden');
    editingRewardId = null;
  }
  function saveRewardFromModal() {
    const name = document.getElementById('input-reward-name').value.trim();
    const cost = Math.max(1, parseInt(document.getElementById('input-reward-cost').value, 10) || 1);
    if (!name) { showToast('Inserisci un nome per il premio'); return; }

    if (editingRewardId) {
      const r = state.rewards.find(x => x.id === editingRewardId);
      if (r) { r.name = name; r.cost = cost; }
    } else {
      state.rewards.push({ id: uid(), name, cost });
    }
    saveState();
    renderRewards();
    closeRewardModal();
  }
  function deleteRewardFromModal() {
    if (!editingRewardId) return;
    state.rewards = state.rewards.filter(x => x.id !== editingRewardId);
    saveState();
    renderRewards();
    closeRewardModal();
  }

  // ---------------------------------------------------------------
  // SYNC CARTA / REPORT SETTIMANALE / DATI
  // ---------------------------------------------------------------
  function renderSync() {
    const start = new Date(state.weekly.startDate);
    const now = new Date();
    const fmt = d => d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' });
    document.getElementById('report-period').textContent = `Dal ${fmt(start)} a oggi (${fmt(now)})`;
    document.getElementById('report-xp').textContent = state.weekly.xp;
    STAT_KEYS.forEach(key => {
      document.getElementById('report-' + key).textContent = state.weekly.stats[key] || 0;
    });
  }

  function closeWeek() {
    state.weekly = { xp: 0, stats: { mente: 0, corpo: 0, lavoro: 0, spirito: 0 }, startDate: new Date().toISOString() };
    saveState();
    renderSync();
    showToast('📓 Settimana chiusa. Report azzerato.');
  }

  function exportSave() {
    const dataStr = JSON.stringify(state, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = todayStr();
    a.href = url;
    a.download = `real-life-rpg-save-${dateTag}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('⬇ Salvataggio esportato');
  }

  function importSave(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(e.target.result);
        if (!parsed || !parsed.character || !parsed.stats) {
          throw new Error('Formato file non valido');
        }
        state = sanitizeState(parsed);
        saveState();
        renderAll();
        showToast('⬆ Salvataggio importato con successo');
      } catch (err) {
        console.error(err);
        showToast('Errore: file non valido');
      }
    };
    reader.readAsText(file);
  }

  function resetAll() {
    if (!confirm('Sei sicuro di voler azzerare completamente il personaggio? Questa azione non è reversibile.')) return;
    state = defaultState();
    saveState();
    renderAll();
    showToast('🗑 Personaggio azzerato');
  }

  // ---------------------------------------------------------------
  // NAVIGAZIONE TAB
  // ---------------------------------------------------------------
  function switchTab(tabId) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === tabId));
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  }

  // ---------------------------------------------------------------
  // RENDER ALL
  // ---------------------------------------------------------------
  function renderAll() {
    renderHero();
    renderQuests();
    renderBoss();
    renderRewards();
    renderSync();
  }

  // ---------------------------------------------------------------
  // EVENT LISTENERS
  // ---------------------------------------------------------------
  function initEvents() {
    document.getElementById('char-name').addEventListener('change', (e) => {
      const val = e.target.value.trim() || 'Eroe';
      state.character.name = val;
      e.target.value = val;
      saveState();
    });

    document.getElementById('btn-new-day').addEventListener('click', newDay);
    document.getElementById('btn-add-quest').addEventListener('click', () => openQuestModal(null));
    document.getElementById('btn-quest-cancel').addEventListener('click', closeQuestModal);
    document.getElementById('btn-quest-save').addEventListener('click', saveQuestFromModal);
    document.getElementById('btn-quest-delete').addEventListener('click', deleteQuestFromModal);

    document.querySelectorAll('.duration-btn').forEach(btn => {
      btn.addEventListener('click', () => selectBossDuration(parseInt(btn.dataset.duration, 10)));
    });
    document.getElementById('btn-boss-start').addEventListener('click', startBoss);
    document.getElementById('btn-boss-pause').addEventListener('click', pauseBoss);
    document.getElementById('btn-boss-reset').addEventListener('click', resetBoss);

    document.getElementById('btn-add-reward').addEventListener('click', () => openRewardModal(null));
    document.getElementById('btn-reward-cancel').addEventListener('click', closeRewardModal);
    document.getElementById('btn-reward-save').addEventListener('click', saveRewardFromModal);
    document.getElementById('btn-reward-delete').addEventListener('click', deleteRewardFromModal);

    document.getElementById('btn-close-week').addEventListener('click', closeWeek);
    document.getElementById('btn-export').addEventListener('click', exportSave);
    document.getElementById('btn-import').addEventListener('click', () => document.getElementById('import-file-input').click());
    document.getElementById('import-file-input').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) importSave(file);
      e.target.value = '';
    });
    document.getElementById('btn-reset-all').addEventListener('click', resetAll);

    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('.modal-overlay').forEach(overlay => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.add('hidden');
      });
    });
  }

  // ---------------------------------------------------------------
  // INIT
  // ---------------------------------------------------------------
  function init() {
    initEvents();
    renderAll();

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(err => console.error('SW registration failed:', err));
      });
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
