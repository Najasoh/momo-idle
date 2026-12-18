window.Idle = window.Idle || {};
Idle.systems = Idle.systems || {};

Idle.systems.combat = {
  createSkills() {
    const skill = () => ({ level: 1, xp: 0, xpToNext: Idle.config.baseXpToLevel });
    return {
      attack: skill(),
      strength: skill(),
      defence: skill(),
      ranged: skill(),
      magic: skill(),
      prayer: skill(),
      slayer: skill(),
      hitpoints: { level: 10, xp: 0, xpToNext: Idle.config.baseXpToLevel },
    };
  },

  level(skills) {
    const base = 0.25 * (skills.defence.level + skills.hitpoints.level + Math.floor(skills.prayer.level / 2));
    const melee = 0.325 * (skills.attack.level + skills.strength.level);
    const range = 0.325 * Math.floor(skills.ranged.level * 1.5);
    const magic = 0.325 * Math.floor(skills.magic.level * 1.5);
    return Math.round((base + Math.max(melee, range, magic)) * 10) / 10;
  },

  weapon() {
    const id = Idle.state.equipment.weapon;
    return id ? Idle.data.weaponStats[id] || null : null;
  },

  swingSeconds() {
    if (Idle.state.spell && Idle.data.spells[Idle.state.spell]) {
      const spell = Idle.data.spells[Idle.state.spell];
      const style = Idle.state.castStyle || "standard";
      return style === "flicker" ? Math.max(0.6, spell.speed - 0.2) : spell.speed;
    }
    const weapon = this.weapon();
    return weapon ? weapon.speed : 2.4;
  },

  attackName() {
    const weapon = this.weapon();
    return weapon && weapon.attack ? weapon.attack : "crush";
  },

  styles() {
    const weapon = this.weapon();
    return weapon ? weapon.styles : ["accurate", "aggressive", "defensive"];
  },

  locked() {
    return Idle.state.lockUntil && Date.now() < Idle.state.lockUntil;
  },

  lockLeft() {
    return Math.max(0, Math.ceil((Idle.state.lockUntil - Date.now()) / 1000));
  },

  styleBonus(kind) {
    const style = Idle.data.meleeStyles[Idle.state.style] || Idle.data.meleeStyles.accurate;
    return (style.bonus && style.bonus[kind]) || 0;
  },

  totals() {
    const total = {
      stab: 0, slash: 0, crush: 0, matk: 0, ratk: 0,
      stabdef: 0, slashdef: 0, crushdef: 0, mdef: 0, rdef: 0,
      strength: 0, rangedStrength: 0, magicDamage: 0, prayer: 0,
      undead: 0, slayer: 0,
    };
    Object.values(Idle.state.equipment).forEach((id) => {
      const stats = id && Idle.data.weaponStats[id];
      const bonus = stats && stats.bonuses;
      if (!bonus) return;
      total.stab += bonus.stab || 0;
      total.slash += bonus.slash || 0;
      total.crush += bonus.crush || 0;
      total.matk += bonus.matk || bonus.magic || 0;
      total.ratk += bonus.ratk || bonus.range || 0;
      total.stabdef += bonus.stabdef || bonus.dstab || 0;
      total.slashdef += bonus.slashdef || bonus.dslash || 0;
      total.crushdef += bonus.crushdef || bonus.dcrush || 0;
      total.mdef += bonus.mdef || bonus.magicDefence || 0;
      total.rdef += bonus.rdef || bonus.drange || 0;
      total.strength += bonus.strength || 0;
      total.rangedStrength += bonus.rangedStrength || 0;
      total.magicDamage += bonus.magicDamage || 0;
      total.prayer += bonus.prayer || 0;
      total.undead += bonus.undead || 0;
      total.slayer += bonus.slayer || 0;
    });
    return total;
  },

  gearBonus(key) {
    const total = this.totals();
    if (key === "magicDefence" || key === "mdef") return total.mdef;
    if (key === "dstab" || key === "stabdef") return total.stabdef;
    if (key === "dslash" || key === "slashdef") return total.slashdef;
    if (key === "dcrush" || key === "crushdef") return total.crushdef;
    if (key === "drange" || key === "rdef") return total.rdef;
    if (key === "magic" || key === "matk") return total.matk;
    if (key === "range" || key === "ratk") return total.ratk;
    return total[key] || 0;
  },

  maxHit(level, bonus, styleKind) {
    const effective = level + this.styleBonus(styleKind) + 8;
    return Math.floor(0.5 + (effective * (bonus + 64)) / 640);
  },

  slayerAccuracy() {
    const fight = Idle.state.fight;
    if (!fight || !Idle.state.slayerTask || Idle.state.slayerTask.id !== fight.mob) return 1;
    const weaponId = Idle.state.equipment.weapon;
    const stats = weaponId && Idle.data.weaponStats[weaponId];
    return stats && stats.slayerAccuracy ? 1 + stats.slayerAccuracy : 1;
  },

  hitChance(attackRoll, defenceRoll) {
    if (attackRoll > defenceRoll) return 1 - (defenceRoll + 2) / (2 * (attackRoll + 1));
    return attackRoll / (2 * (defenceRoll + 1));
  },

  roll(max, chance) {
    if (Math.random() > chance) return 0;
    return Math.floor(Math.random() * (max + 1));
  },

  playerHit(mob) {
    if (Idle.state.spell && Idle.data.spells[Idle.state.spell]) {
      const spell = Idle.data.spells[Idle.state.spell];
      const cost = spell.cost || {};
      for (const [rune, qty] of Object.entries(cost)) {
        if (Idle.systems.inventory.count(Idle.state.slots, rune) < qty) {
          Idle.state.pushLog({ kind: "full", text: `Need ${qty} ${rune.replaceAll("_", " ")}.` });
          return { damage: 0, max: 0 };
        }
      }
      for (const [rune, qty] of Object.entries(cost)) {
        Idle.systems.inventory.removeQty(Idle.state.slots, rune, qty);
      }
      const skills = Idle.state.combatSkills;
      const style = Idle.state.castStyle || "standard";
      const magicBonus = style === "accurate" ? 3 : style === "flicker" ? 1 : 0;
      const lvl = skills.magic.level + magicBonus;
      const max = spell.max(lvl);
      const damage = this.roll(max, 0.8);
      const xp = spell.xp || 0;
      Idle.systems.xp.grant(skills.magic, xp);
      if (style === "standard") {
        Idle.systems.xp.grant(skills.magic, damage * 2);
        Idle.systems.xp.grant(skills.hitpoints, damage * 1.33);
      } else if (style === "defensive") {
        Idle.systems.xp.grant(skills.magic, damage * 1.33);
        Idle.systems.xp.grant(skills.defence, damage * 1);
        Idle.systems.xp.grant(skills.hitpoints, damage * 1.33);
      } else {
        Idle.systems.xp.grant(skills.magic, damage * 2);
        Idle.systems.xp.grant(skills.hitpoints, damage * 1.33);
      }
      if (spell.element === "air") Idle.systems.sound.play("spellairelement", false);
      return { damage, max };
    }
    const skills = Idle.state.combatSkills;
    const attackType = this.attackName();
    if (attackType === "magic") {
      const effectiveMagic = skills.magic.level + this.styleBonus("magic") + 8;
      const attackRoll = effectiveMagic * (this.gearBonus("matk") + 64);
      const defenceRoll = (mob.defence + 8) * ((mob.mdef || 0) + 64);
      const base = this.maxHit(skills.magic.level, this.gearBonus("matk"), "magic");
      const max = Math.floor(base * (1 + this.gearBonus("magicDamage") / 100));
      return { damage: this.roll(max, this.hitChance(attackRoll, defenceRoll)), max };
    }
    if (attackType === "ranged" || attackType === "range") {
      const effectiveRanged = skills.ranged.level * (1 + Idle.ui.prayerBonus("ranged")) + this.styleBonus("ranged") + 8;
      const attackRoll = effectiveRanged * (this.gearBonus("ratk") + 64);
      const defenceRoll = (mob.defence + 8) * ((mob.rdef || 0) + 64);
      const max = this.maxHit(skills.ranged.level * (1 + Idle.ui.prayerBonus("rangedStrength")), this.gearBonus("rangedStrength"), "ranged");
      return { damage: this.roll(max, this.hitChance(attackRoll, defenceRoll)), max };
    }
    const effectiveAttack = skills.attack.level * (1 + Idle.ui.prayerBonus("attack")) + this.styleBonus("attack") + 8;
    const attackRoll = effectiveAttack * (this.gearBonus(attackType) + 64) * this.slayerAccuracy();
    const effectiveDefence = mob.defence + 8;
    const defenceRoll = effectiveDefence * ((mob.meleeDefence[attackType] || 0) + 64);
    const max = this.maxHit(skills.strength.level * (1 + Idle.ui.prayerBonus("strength")), this.gearBonus("strength"), "strength");
    return { damage: this.roll(max, this.hitChance(attackRoll, defenceRoll)), max };
  },

  monsterHit(mob) {
    const skills = Idle.state.combatSkills;
    const effectiveAttack = mob.attack + 8;
    const attackRoll = effectiveAttack * ((mob.aggressive[mob.style] || 0) + 64);
    const effectiveDefence = skills.defence.level * (1 + Idle.ui.prayerBonus("defence")) + this.styleBonus("defence") + 8;
    const defenceRoll = effectiveDefence * (this.gearBonus(mob.style) + 64);
    const max = Math.floor(0.5 + ((mob.strength + 8) * (((mob.aggressive.strength || 0) + 64)) ) / 640);
    return { damage: this.roll(max, this.hitChance(attackRoll, defenceRoll)), max };
  },

  grantDamageXp(damage) {
    const style = Idle.data.meleeStyles[Idle.state.style] || Idle.data.meleeStyles.accurate;
    if (damage <= 0) return `${Idle.state.style}: no xp`;
    const bonus = Idle.state.fight && Idle.state.fight.mob === "brutus" ? 2 : 1;
    const parts = [];
    Object.entries(style.xp).forEach(([skill, amount]) => {
      const gained = Math.round(amount * damage * bonus * 100) / 100;
      Idle.systems.xp.grant(Idle.state.combatSkills[skill], gained);
      parts.push(`+${gained} ${skill}`);
    });
    return `${Idle.state.style}: ${parts.join(", ")}`;
  },

  vaultMobs() {
    return Idle.data.mobs.filter((mob) => mob.area === "vault");
  },

  catacombMobs() {
    return Idle.data.mobs.filter((mob) => mob.area === "catacomb");
  },

  pestilenceMobs() {
    return Idle.data.mobs.filter((mob) => mob.area === "pestilence");
  },

  sepulchreMobs() {
    return Idle.data.mobs.filter((mob) => mob.area === "sepulchre");
  },

  weightedPick(mobs) {
    const total = mobs.reduce((sum, mob) => sum + (mob.spawns || 1), 0);
    let roll = Math.random() * total;
    return mobs.find((mob) => { roll -= mob.spawns || 1; return roll <= 0; }) || mobs[0];
  },

  rollQty(drop) {
    if (drop.min !== undefined) return drop.min + Math.floor(Math.random() * (drop.max - drop.min + 1));
    return drop.qty || 1;
  },

  rollLoot(mob) {
    const names = [];
    const give = (id, qty, unique) => {
      if (id === "coins") {
        Idle.systems.inventory.add(Idle.state.slots, "coins", qty);
        names.push(`${qty} coins`);
        return;
      }
      if (Idle.systems.inventory.add(Idle.state.slots, id, qty)) {
        names.push(`${qty} ${id.replaceAll("_", " ")}`);
        if (unique || /pet|champion_scroll|key$/i.test(id)) Idle.systems.sound.play("unique_drop.ogg", false);
      }
    };
    (mob.drops || []).forEach((drop) => give(drop.id, this.rollQty(drop)));
    (mob.table || []).forEach((drop) => {
      if (drop.chance && Math.random() >= drop.chance) return;
      give(drop.id, this.rollQty(drop), drop.chance && drop.chance <= 1 / 1000);
    });
    if (mob.id === "gardener" && Idle.state.questProgress && Idle.state.questProgress.pirates_treasure && !Idle.state.quests.pirates_treasure) {
      if (Math.random() < 0.1) {
        give("one_eyed_hectors_treasure", 1);
        Idle.state.quests.pirates_treasure = true;
        Idle.state.questPoints = (Idle.state.questPoints || 0) + 2;
        Idle.state.questComplete = { name: "Pirate's Treasure", lines: ["2 Quest Points", "One-eyed Hector's treasure"] };
      }
    }
    if (mob.id === "rat" && Idle.state.questProgress && Idle.state.questProgress.witchs_potion && !Idle.state.quests.witchs_potion) {
      if (Math.random() < 0.5) give("rats_tail", 1);
    }
    if (Math.random() < (mob.gemChance || 0)) {
      const table = Idle.data.gemTable || [];
      const total = table.reduce((sum, gem) => sum + gem.weight, 0);
      let roll = Math.random() * total;
      const gem = table.find((entry) => { roll -= entry.weight; return roll <= 0; });
      if (gem && gem.id !== "nothing") give(gem.id, 1);
    }
    if (mob.runeTable) {
      const table = Idle.data.runeTable || [];
      const total = table.reduce((sum, r) => sum + r.weight, 0);
      let roll = Math.random() * total;
      const rune = table.find((entry) => { roll -= entry.weight; return roll <= 0; });
      if (rune) give(rune.id, Math.floor(Math.random() * 8) + 1);
    }
    if (mob.coinTable) {
      const table = Idle.data.coinTable || [];
      const total = table.reduce((sum, c) => sum + c.weight, 0);
      let roll = Math.random() * total;
      const coins = table.find((entry) => { roll -= entry.weight; return roll <= 0; });
      if (coins) give("coins", coins.qty);
    }
    if (mob.slayerXp) {
      const levels = Idle.systems.xp.grant(Idle.state.skills.slayer, mob.slayerXp);
      Idle.systems.xp.grant(Idle.state.combatSkills.slayer, mob.slayerXp);
      names.push(`+${mob.slayerXp} slayer${levels ? `, Slayer ${Idle.state.skills.slayer.level}` : ""}`);
    }
    return names;
  },

  mobById(id) {
    return Idle.data.mobs.find((mob) => mob.id === id) || null;
  },
};
