export const animationNames = {
  idle: ["Idle", "stand"],
  walk: ["Running_A", "Walking_A", "walk", "run"],
  attack: ["1H_Melee_Attack_Chop", "attack"],
  cast: ["Spellcast_Shoot", "Spellcast_Raise", "spell"],
  death: ["Death_A", "death"],
};

export function modelClip(clips, action, custom) {
  for (const name of [custom?.[action], ...animationNames[action]]) {
    if (!name) continue;
    const clip = clips.find((clip) => clip.name.toLowerCase() === name.toLowerCase());
    if (clip) return clip;
  }
  return null;
}
