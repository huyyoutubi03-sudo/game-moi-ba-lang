/* server/combat.js — Toán combat + trang bị thuần (Đợt B).
 *
 * Module NÀY KHÔNG chạm WS/io/tick: mọi hàm đều thuần (đầu vào -> đầu ra),
 * để unit test được. Server (server.js) giữ trạng thái thực thể và gọi vào đây.
 * Nguồn số: dot-b/HE-THONG-CON.md (QĐ-8) + dot-0/SO-LIEU-P1-P5.md §2.1/§3.1
 * + đặc tả trang bị HE-THONG-TRANG-BI.md. Mọi số là mặc định drill.
 */
'use strict';
var fs = require('fs');
var path = require('path');

function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
function loadJson(p) { return JSON.parse(fs.readFileSync(p, 'utf8')); }

function loadData(dir) {
  dir = dir || path.join(__dirname, '..', 'public');
  var data = {
    sects: loadJson(path.join(dir, 'sects.json')),
    skills: loadJson(path.join(dir, 'skills.json')),
    items: loadJson(path.join(dir, 'items.json')),
    balance: loadJson(path.join(dir, 'balance.json')),
    mobData: loadJson(path.join(dir, 'mob-data.json')),
  };
  data.sectById = {};
  data.sects.sects.forEach(function (s) { data.sectById[s.id] = s; });
  data.skillById = {};
  data.skills.skills.forEach(function (s) { data.skillById[s.id] = s; });
  data.ringElements = data.skills._meta.ringElements || {};
  return data;
}

// --- Cấp / bậc / tham chiếu (SO-LIEU) ---
function dpsRef(lvl) { return 30 + 1.1 * (lvl - 1); }            // §3.1
function mobHp(lvl) { return 180 + 6.6 * (lvl - 1); }            // §2.1
function mobDps(lvl) { return 3 + 0.02 * lvl; }                  // §2.1
function expNeed(lvl) { return Math.round(100 * Math.pow(lvl, 1.35)); } // khớp client vlExpNeed
function nlMaxFor(lvl) { return 100 + 2 * lvl; }                 // HE-THONG-CON §2
function tierOf(lvl) {                                          // bậc kỳ vọng theo cấp
  if (lvl < 251) return 'T1';
  if (lvl < 501) return 'T2';
  if (lvl < 751) return 'T3';
  return 'T4';
}
function tierMult(tier, items) {
  if (tier === 'T1') return 1;
  return (items.gearSet.tierMult && items.gearSet.tierMult[tier]) || 1;
}

// --- Ngũ hành ---
var BEATS = { Kim: 'Moc', Moc: 'Tho', Tho: 'Thuy', Thuy: 'Hoa', Hoa: 'Kim' }; // khắc
var GENERATES = { Kim: 'Thuy', Thuy: 'Moc', Moc: 'Hoa', Hoa: 'Tho', Tho: 'Kim' }; // sinh
function elemMult(atkElem, defElem, balance) {
  if (!atkElem || !defElem) return 1;
  var b = balance || {};
  if (BEATS[atkElem] === defElem) return b.elemCounterMult || 1.25;
  if (BEATS[defElem] === atkElem) return b.elemCounteredMult || 0.90;
  return 1;
}
function elemGenerates(atkElem, defElem) { return GENERATES[atkElem] === defElem; }
function elemOfRing(ring, data) { return data.ringElements[String(ring)] || null; }
function elemOfSect(sectId, data) {
  var s = sectId && data.sectById[sectId];
  return s ? s.element : null;
}

// --- Trang bị: chỉ số từ gear + set bonus ---
function gearStats(gear, items) {
  var gs = items.gearSet;
  var tier = gear.tier || 'T1';
  var tm = tierMult(tier, items);
  var branch = (gear.branchByTier && gear.branchByTier[tier]) || null;
  var b = (branch && gs.branches[branch]) || { atk: 1, def: 1, hp: 1, critPct: 0 };
  var plus = gear.plus || {};
  var atk = 0, def = 0, hp = 0, plusSum = 0, plusN = 0;
  Object.keys(gs.slots).forEach(function (slot) {
    var s = gs.slots[slot];
    var p = plus[slot] || 0;
    var pm = 1 + 0.05 * p;
    atk += s.atk * tm * b.atk * pm;
    def += s.def * tm * b.def * pm;
    hp += s.hp * tm * b.hp * pm;
    plusSum += p; plusN++;
  });
  var setComplete = !!branch; // đủ 8 món cùng bậc + cùng nhánh (bậc/nhánh là thuộc tính cả bộ)
  var setBonus = null;
  if (setComplete && branch === 'hunter') setBonus = { dmgVsMobPct: 10 };
  if (setComplete && branch === 'defense') setBonus = { dmgTakenPct: -10, maxHpPct: 5 };
  return {
    atk: atk, def: def, hp: hp,
    tier: tier, branch: branch, tierMult: tm,
    plusAvg: plusN ? plusSum / plusN : 0,
    critPct: b.critPct || 0,
    setComplete: setComplete, setBonus: setBonus,
  };
}
function maxHpFor(lvl, gear, items) {
  var gs = gearStats(gear, items);
  var hp = 300 + 12 * (lvl - 1) + gs.hp; // SO-LIEU §3.1
  if (gs.setBonus && gs.setBonus.maxHpPct) hp *= 1 + gs.setBonus.maxHpPct / 100;
  return Math.round(hp);
}

// --- Buff: đọc trạng thái buff thành hệ số (buff hết hạn thì bỏ qua) ---
// e.combat.buffs: {type: {pct, until, stacks?, maxStacks?}} — pct là % (VD 30 = +30%).
function readBuffs(combat, now) {
  var out = { dmgPct: 0, atkPct: 0, defPct: 0, critPct: 0, dodgePct: 0, resistPct: 0, maxHpPct: 0 };
  if (!combat || !combat.buffs || !combat.buffCount) return out;
  Object.keys(combat.buffs).forEach(function (type) {
    var b = combat.buffs[type];
    if (!b || b.until <= now) return;
    var pct = b.pct * (b.stacks || 1);
    if (type === 'buffDmg') out.dmgPct += pct;
    else if (type === 'buffAtk' || type === 'buffAtkStack') out.atkPct += pct;
    else if (type === 'buffDef') out.defPct += pct;
    else if (type === 'buffCrit') out.critPct += pct;
    else if (type === 'buffDodge') out.dodgePct += pct;
    else if (type === 'buffResist') out.resistPct += pct;
    else if (type === 'buffMaxHp') out.maxHpPct += pct;
  });
  return out;
}
function applyBuff(combat, type, pct, durMs, now, opts) {
  combat.buffs = combat.buffs || {};
  opts = opts || {};
  var cur = combat.buffs[type];
  if (opts.maxStacks && cur && cur.until > now) {
    cur.stacks = Math.min(opts.maxStacks, (cur.stacks || 1) + 1);
    cur.until = now + durMs;
    return;
  }
  if (!cur) combat.buffCount = (combat.buffCount || 0) + 1;
  combat.buffs[type] = { pct: pct, until: now + durMs, stacks: 1 };
}
function isStunned(combat, now) {
  return !!(combat && combat.status && combat.status.stunUntil > now);
}
function speedMult(combat, now) {
  if (!combat || !combat.status) return 1;
  return combat.status.slowUntil > now ? 0.5 : 1;
}
function applyStatus(combat, kind, durMs, now) {
  combat.status = combat.status || { slowUntil: 0, stunUntil: 0 };
  if (kind === 'slow') combat.status.slowUntil = Math.max(combat.status.slowUntil, now + durMs);
  if (kind === 'stun') combat.status.stunUntil = Math.max(combat.status.stunUntil, now + durMs);
}

// --- Công thức dame (HE-THONG-CON §1.2) ---
// att/def là "fighter view": {kind:'player'|'bot'|'mob', lvl, elem, gear?, buffs?, isBoss?}
// skill: null = đòn cơ bản (S=1); skill dame có effect.s.
// rng: hàm () -> [0,1) (mặc định Math.random; test truyền rng gieo hạt).
function calcDamage(att, def, skill, data, rng, now) {
  rng = rng || Math.random;
  now = now || Date.now();
  var bal = (data.balance && data.balance.combat) || {};
  var base;
  if (att.kind === 'bot') base = (bal.botDps || 20);           // BOT_DPS v0
  else if (att.kind === 'mob') base = mobDps(att.lvl);     // dame quái /giây
  else base = dpsRef(att.lvl);
  var S = skill && skill.effect && skill.effect.s ? skill.effect.s : 1;
  var gearFactor = 1, branchAtk = 1, plusMult = 1, setDmg = 1, critCh = 0.05;
  var attBuffs = readBuffs(att.combat, now);
  var defBuffs = readBuffs(def.combat, now);
  if (att.kind === 'player' && att.gear) {
    var gs = gearStats(att.gear, data.items);
    gearFactor = gs.tierMult / tierMult(tierOf(att.lvl), data.items);
    if (gs.branch === 'hunter') branchAtk = 1.3;
    else if (gs.branch === 'defense') branchAtk = 0.9;
    plusMult = 1 + 0.05 * gs.plusAvg;
    critCh += (gs.critPct || 0) / 100;
    if (gs.setBonus && gs.setBonus.dmgVsMobPct && def.kind !== 'player') {
      setDmg = 1 + gs.setBonus.dmgVsMobPct / 100;
    }
  }
  critCh += (attBuffs.critPct || 0) / 100;
  critCh = clamp(critCh, 0, (bal.critCapPct || 50) / 100);
  var lvlDiff = clamp(1 + 0.05 * (att.lvl - def.lvl), bal.lvlDiffMin || 0.5, bal.lvlDiffMax || 2.0);
  var elem = elemMult(att.elem, def.elem, bal);
  var crit = rng() < critCh;
  var critMult = crit ? (bal.critMult || 1.5) : 1;
  var dmgMult = 1 + (attBuffs.dmgPct || 0) / 100 + (attBuffs.atkPct || 0) / 100;
  // Né: chỉ khi def có buff né (cơ bản 0%).
  var dodgeCh = clamp((defBuffs.dodgePct || 0) / 100, 0, (bal.dodgeCapPct || 30) / 100);
  if (rng() < dodgeCh) return { dmg: 0, crit: false, dodge: true, elem: elem };
  var dmg = base * S * gearFactor * branchAtk * plusMult * lvlDiff * elem * critMult * dmgMult * setDmg;
  // Giảm dame nhận: quái không có Thủ; người chơi theo công thức Thủ/(Thủ+300).
  if (def.kind === 'player' && def.gear) {
    var dgs = gearStats(def.gear, data.items);
    var defTotal = dgs.def * (1 + (defBuffs.defPct || 0) / 100);
    dmg *= 1 - defTotal / (defTotal + 300);
    if (dgs.setBonus && dgs.setBonus.dmgTakenPct) dmg *= 1 + dgs.setBonus.dmgTakenPct / 100;
  }
  // Kháng hệ của người bị đánh (áp sau hệ số khắc).
  var resist = clamp((defBuffs.resistPct || 0) / 100, 0, (bal.resistCapPct || 50) / 100);
  dmg *= 1 - resist;
  dmg = Math.max(1, Math.round(dmg));
  return { dmg: dmg, crit: crit, dodge: false, elem: elem };
}

// --- Dame quái liên tục (quái đánh người chơi theo /giây, không phải theo đòn) ---
// Áp hệ số khắc + giảm dame theo Thủ + kháng hệ của người bị đánh.
function mobDpsTaken(mobLvl, mobElem, defView, data, now) {
  now = now || Date.now();
  var bal = (data.balance && data.balance.combat) || {};
  var defBuffs = readBuffs(defView.combat, now);
  var dps = mobDps(mobLvl) * elemMult(mobElem, defView.elem, bal);
  if (defView.gear) {
    var dgs = gearStats(defView.gear, data.items);
    var defTotal = dgs.def * (1 + (defBuffs.defPct || 0) / 100);
    dps *= 1 - defTotal / (defTotal + 300);
    if (dgs.setBonus && dgs.setBonus.dmgTakenPct) dps *= 1 + dgs.setBonus.dmgTakenPct / 100;
  }
  dps *= 1 - clamp((defBuffs.resistPct || 0) / 100, 0, (bal.resistCapPct || 50) / 100);
  return dps;
}

// --- Loot ---
function lootGoldForRing(ring, rng) {
  rng = rng || Math.random;
  var lo = 50 + (ring - 1) * 50, hi = 100 + (ring - 1) * 50;
  return lo + Math.floor(rng() * (hi - lo + 1));
}
function rollMobLoot(mob, data, rng) {
  rng = rng || Math.random;
  var bal = (data.balance && data.balance.combat) || {};
  var chance = (bal.mobLootChancePct || 30) / 100;
  var out = [];
  var mats = data.items.materials;
  var mat = mats && mats[mob.ring - 1];
  if (mat && rng() < chance) out.push({ id: mat.id, qty: 1 });
  return out;
}
function rollBossLoot(boss, data, rng) {
  rng = rng || Math.random;
  var mats = data.items.materials;
  var tier = boss.bossTier || 'low';
  var n = tier === 'low' ? 3 : (tier === 'mid' ? 5 : 8);
  var out = [];
  var mat = mats && mats[boss.ring - 1];
  if (mat) out.push({ id: mat.id, qty: n });
  if (tier === 'mid') out.push({ id: 'da-cuong-hoa', qty: 1 });
  if (tier === 'high') out.push({ id: 'da-cuong-hoa', qty: 2 });
  if (boss.isTuHung) out.push({ id: 'tu-hung-lenh', qty: 1 });
  if ((tier === 'mid' || tier === 'high') && rng() < 0.10) {
    out.push({ id: 'da-duc-lai', qty: 1 }); // Đá Đúc Lại rớt hiếm 10%
  }
  return out;
}

// --- Trang bị: nâng bậc / cộng / đổi nhánh (thuần trên profile) ---
function invCount(inv, id) {
  var n = 0;
  (inv || []).forEach(function (it) { if (it.id === id) n += it.qty; });
  return n;
}
function invTake(inv, id, qty) {
  var left = qty;
  for (var i = 0; i < inv.length && left > 0; i++) {
    if (inv[i].id !== id) continue;
    var take = Math.min(inv[i].qty, left);
    inv[i].qty -= take; left -= take;
  }
  for (var j = inv.length - 1; j >= 0; j--) if (inv[j].qty <= 0) inv.splice(j, 1);
  return left === 0;
}
function invGive(inv, id, qty) {
  for (var i = 0; i < inv.length; i++) {
    if (inv[i].id === id) { inv[i].qty += qty; return; }
  }
  inv.push({ id: id, qty: qty });
}
function gearUpgradeCost(toTier, items) {
  var up = items.gearSet.upgrade;
  return up && up.costs[toTier] ? up.costs[toTier] : null;
}
function applyGearUpgrade(profile, branch, data) {
  var gear = profile.gear;
  var order = ['T1', 'T2', 'T3', 'T4'];
  var idx = order.indexOf(gear.tier);
  if (idx < 0 || idx >= 3) return { ok: false, msg: 'Đã đạt bậc cao nhất.' };
  var toTier = order[idx + 1];
  var up = data.items.gearSet.upgrade;
  var needLvl = up.levels[toTier];
  if ((profile.lvl || 1) < needLvl) return { ok: false, msg: 'Cần cấp ' + needLvl + ' mới nâng lên ' + toTier + '.' };
  if (toTier !== 'T1' && !branch) return { ok: false, msg: 'Chọn nhánh Thợ Săn hoặc Thủ Thành.' };
  if (branch && branch !== 'hunter' && branch !== 'defense') return { ok: false, msg: 'Nhánh không hợp lệ.' };
  var cost = gearUpgradeCost(toTier, data.items);
  if (!cost) return { ok: false, msg: 'Chưa có chi phí nâng bậc ' + toTier + '.' };
  if ((profile.gold || 0) < cost.gold) return { ok: false, msg: 'Không đủ vàng (cần ' + cost.gold + ').' };
  var missing = [];
  Object.keys(cost.mats).forEach(function (id) {
    if (invCount(profile.inventory, id) < cost.mats[id]) missing.push(id);
  });
  if (missing.length) return { ok: false, msg: 'Thiếu nguyên liệu: ' + missing.join(', ') + '.' };
  profile.gold -= cost.gold;
  Object.keys(cost.mats).forEach(function (id) { invTake(profile.inventory, id, cost.mats[id]); });
  gear.tier = toTier;
  if (branch) gear.branchByTier[toTier] = branch;
  return { ok: true, msg: 'Nâng cấp lên ' + toTier + (branch ? ' — nhánh ' + (branch === 'hunter' ? 'Thợ Săn' : 'Thủ Thành') : '') + ' thành công.' };
}
function gearEnhanceCost(profile, slot, data) {
  var gear = profile.gear;
  var plus = (gear.plus && gear.plus[slot]) || 0;
  if (plus >= 10) return null;
  var en = data.items.gearSet.enhance;
  var tierMultGold = (en.goldTierMult && en.goldTierMult[gear.tier]) || 1;
  return {
    plus: plus, rate: en.rate[plus], stones: en.stones[plus],
    gold: en.goldT1[plus] * tierMultGold,
  };
}
function applyGearEnhance(profile, slot, data, rng) {
  rng = rng || Math.random;
  var gear = profile.gear;
  if (!data.items.gearSet.slots[slot]) return { ok: false, msg: 'Ô đồ không hợp lệ.' };
  var cost = gearEnhanceCost(profile, slot, data);
  if (!cost) return { ok: false, msg: 'Đã cộng tối đa +10.' };
  if (invCount(profile.inventory, 'da-cuong-hoa') < cost.stones) {
    return { ok: false, msg: 'Thiếu Đá Cường Hóa (cần ' + cost.stones + ').' };
  }
  if ((profile.gold || 0) < cost.gold) return { ok: false, msg: 'Không đủ vàng (cần ' + cost.gold + ').' };
  invTake(profile.inventory, 'da-cuong-hoa', cost.stones);
  profile.gold -= cost.gold;
  var ok = rng() * 100 < cost.rate;
  if (ok) gear.plus[slot] = cost.plus + 1;
  return { ok: true, success: ok, msg: ok
    ? 'Cộng +' + (cost.plus + 1) + ' thành công.'
    : 'Cộng thất bại — giữ nguyên +' + cost.plus + ' (không rớt).' };
}
function applyGearRebranch(profile, tier, branch, data) {
  var gear = profile.gear;
  if (tier !== 'T2' && tier !== 'T3' && tier !== 'T4') return { ok: false, msg: 'Bậc không hợp lệ.' };
  var order = ['T1', 'T2', 'T3', 'T4'];
  if (order.indexOf(gear.tier) < order.indexOf(tier)) return { ok: false, msg: 'Chưa đạt bậc ' + tier + '.' };
  if (branch !== 'hunter' && branch !== 'defense') return { ok: false, msg: 'Nhánh không hợp lệ.' };
  if (gear.branchByTier[tier] === branch) return { ok: false, msg: 'Đã là nhánh này rồi.' };
  if (invCount(profile.inventory, 'da-duc-lai') < 1) return { ok: false, msg: 'Cần 1 Đá Đúc Lại.' };
  invTake(profile.inventory, 'da-duc-lai', 1);
  gear.branchByTier[tier] = branch;
  return { ok: true, msg: 'Đổi nhánh ' + tier + ' sang ' + (branch === 'hunter' ? 'Thợ Săn' : 'Thủ Thành') + ' — giữ nguyên cấp + và bậc.' };
}

module.exports = {
  clamp: clamp, loadData: loadData,
  dpsRef: dpsRef, mobHp: mobHp, mobDps: mobDps, expNeed: expNeed, nlMaxFor: nlMaxFor,
  tierOf: tierOf, tierMult: tierMult,
  elemMult: elemMult, elemGenerates: elemGenerates, elemOfRing: elemOfRing, elemOfSect: elemOfSect,
  BEATS: BEATS, GENERATES: GENERATES,
  gearStats: gearStats, maxHpFor: maxHpFor,
  readBuffs: readBuffs, applyBuff: applyBuff, isStunned: isStunned, speedMult: speedMult, applyStatus: applyStatus,
  calcDamage: calcDamage, mobDpsTaken: mobDpsTaken,
  lootGoldForRing: lootGoldForRing, rollMobLoot: rollMobLoot, rollBossLoot: rollBossLoot,
  invCount: invCount, invTake: invTake, invGive: invGive,
  gearUpgradeCost: gearUpgradeCost, applyGearUpgrade: applyGearUpgrade,
  gearEnhanceCost: gearEnhanceCost, applyGearEnhance: applyGearEnhance,
  applyGearRebranch: applyGearRebranch,
};
