/* POP! — 小发现。只记录被发现的瞬间，不计算分数或催促进度。 */
'use strict';

(function attachDiscoveries(global) {
  const VERSION = 1;
  const DEFAULT_PAPERS = ['clear', 'blue', 'lime', 'black', 'heart', 'amber', 'rose', 'pillow', 'mint', 'milk'];
  const DEFINITIONS = Object.freeze([
    Object.freeze({ id: 'first', title: '初次见面', description: '捏破第一颗泡泡。', mark: '✳' }),
    Object.freeze({ id: 'flow', title: '一口气', description: '平铺时一次滑动，连续捏破 10 颗。', mark: '〰' }),
    Object.freeze({ id: 'handful', title: '一手包办', description: '一次揉捏，挤破至少 8 颗泡泡。', mark: '✺' }),
    Object.freeze({ id: 'variety', title: '换个心情', description: '摸过所有基础材质的气泡纸。', mark: '◈' }),
    Object.freeze({ id: 'stubborn', title: '你赢了，它没破', description: '对那颗倔强的泡泡试三次，或按住 1.6 秒。', mark: '∞' }),
    Object.freeze({ id:'silence', title:'无声谢幕', description:'好不容易捏瘪了，什么声音也没有。',mark:'·' }),
    Object.freeze({ id:'sigh', title:'一声叹息', description:'听到泡泡慢慢泄气的声音。',mark:'~' }),
    Object.freeze({ id:'transfer', title:'空气搬家', description:'一颗瘪下去，另一颗鼓了起来。',mark:'↝' }),
    Object.freeze({ id:'patience', title:'终于肯了', description:'坚持按住一颗特别硬的泡泡，终于破了。',mark:'✦' }),
    Object.freeze({ id:'company', title:'原来不止你', description:'在同一张纸上发现至少两颗倔强泡泡。',mark:'∞' }),
    Object.freeze({ id:'echo', title:'一声变两声', description:'一颗泡泡，发出两下短促的破裂声。',mark:'≋' }),
    Object.freeze({ id: 'complete', title: '一个也不剩', description: '捏完一张纸上所有能捏破的泡泡。倔强的泡泡除外。', mark: '◎' }),
  ]);
  const BY_ID = new Map(DEFINITIONS.map(item => [item.id, item]));
  const isId = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(value);
  const safeNumber = value => typeof value === 'number' && Number.isFinite(value) ? value : 0;

  function create(options = {}) {
    const storageKey = typeof options.storageKey === 'string' && options.storageKey
      ? options.storageKey : 'pop.discoveries.v1';
    const suppliedPapers = Array.isArray(options.paperIds) ? options.paperIds.filter(isId) : [];
    const knownPapers = new Set(suppliedPapers.length ? suppliedPapers : DEFAULT_PAPERS);
    const unlocked = new Set();
    const seenPapers = new Set();
    const gestures = new Map();
    let currentPaper = null;
    let storage = null;
    let storageAvailable = true;

    // Some browsers deny localStorage for local files or private contexts.
    // The interaction continues normally and keeps discoveries for this session.
    try {
      storage = global.localStorage;
      if (!storage) throw new Error('Storage unavailable');
      const text = storage.getItem(storageKey);
      if (text) {
        let saved;
        try { saved = JSON.parse(text); } catch (_) { saved = null; }
        if (saved && typeof saved === 'object' && saved.version === VERSION) {
          if (Array.isArray(saved.unlocked)) {
            for (const id of saved.unlocked) if (BY_ID.has(id)) unlocked.add(id);
          }
          if (Array.isArray(saved.seenPapers)) {
            for (const id of saved.seenPapers) if (knownPapers.has(id)) seenPapers.add(id);
          }
        }
      }
    } catch (_) { storageAvailable = false; storage = null; }

    function snapshot() {
      return {
        unlocked: DEFINITIONS.filter(item => unlocked.has(item.id)).map(item => item.id),
        seenPapers: [...knownPapers].filter(id => seenPapers.has(id)),
        total: DEFINITIONS.length,
        storageAvailable,
      };
    }

    function save() {
      if (!storageAvailable || !storage) return;
      try {
        storage.setItem(storageKey, JSON.stringify({
          version: VERSION,
          unlocked: [...unlocked],
          seenPapers: [...seenPapers],
        }));
      } catch (_) { storageAvailable = false; storage = null; }
    }

    // Callback errors must not break pressing, dragging or an animation frame.
    function call(callback, ...args) {
      if (typeof callback !== 'function') return;
      try { callback(...args); } catch (_) { /* UI can recover on its next render. */ }
    }

    function notify(newIds) {
      save();
      const state = snapshot();
      call(options.onChange, state);
      for (const id of newIds) call(options.onUnlock, BY_ID.get(id), state);
    }

    function discover(id, added) {
      if (!unlocked.has(id)) { unlocked.add(id); added.push(id); }
    }

    function sheet(paperId) {
      // Every fresh sheet starts fresh gesture counters, even for the same type.
      gestures.clear();
      currentPaper = knownPapers.has(paperId) ? paperId : null;
      if (!currentPaper) return snapshot();
      const changed = !seenPapers.has(currentPaper);
      seenPapers.add(currentPaper);
      const added = [];
      if (seenPapers.size === knownPapers.size) discover('variety', added);
      if (changed || added.length) notify(added);
      return snapshot();
    }

    function pop(event = {}) {
      // Root calls this exactly once per actual rupture. A missing gesture ID
      // still earns the first pop, but cannot accumulate a continuous gesture.
      const added = [];
      discover('first', added);
      const id = event.gestureId;
      const hasId = (typeof id === 'string' && id.length > 0 && id.length < 120)
        || (typeof id === 'number' && Number.isFinite(id));
      if (hasId) {
        const record = gestures.get(id) || { flat: 0, gather: 0 };
        if (event.mode === 'flat') record.flat += 1;
        if (event.mode === 'gather') record.gather += 1;
        gestures.set(id, record);
        // Only recent gesture counters are relevant; saved progress stays tiny.
        if (gestures.size > 32) gestures.delete(gestures.keys().next().value);
        if (record.flat >= 10) discover('flow', added);
        if (record.gather >= 8) discover('handful', added);
      }
      if (added.length) notify(added);
      return snapshot();
    }

    function stubborn(event = {}) {
      const added = [];
      // Root supplies attempts for the same resistant bubble, not total taps.
      if (safeNumber(event.attempts) >= 3 || safeNumber(event.heldMs) >= 1600) {
        discover('stubborn', added);
      }
      if (added.length) notify(added);
      return snapshot();
    }

    function event(id){
      if(!['silence','sigh','transfer','patience','company','echo'].includes(id))return snapshot();
      const added=[];discover(id,added);if(added.length)notify(added);return snapshot();
    }
    function complete() {
      const added = [];
      discover('complete', added);
      if (added.length) notify(added);
      return snapshot();
    }

    return Object.freeze({ sheet, pop, stubborn, event, complete, snapshot, definitions: DEFINITIONS });
  }

  global.POPDiscoveries = Object.freeze({ create, definitions: DEFINITIONS });
})(window);
