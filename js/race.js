// 比賽物理與電腦對手。距離單位公尺,速度單位 m/s。

export const KMH_PER_RPM = 0.4; // 60 rpm = 24 km/h

export const LEVELS = {
  easy: { label: '輕鬆', kmh: 15 },
  normal: { label: '普通', kmh: 23 },
  hard: { label: '拚命', kmh: 32 },
};

export class Rider {
  constructor({ id, name, color, kind, level }) {
    Object.assign(this, { id, name, color, kind, level });
    this.d = 0; this.v = 0; this.rpm = 0; this.crank = Math.random() * 6; this.top = 0;
    this.finish = null; this.left = false;
    this.skill = 0.9 + Math.random() * 0.2; this.phase = Math.random() * 10;
  }
  get kmh() { return this.v * 3.6; }

  approach(target, dt) {
    const tau = target > this.v ? 0.9 : 2.2; // 加速快、放腳後慢慢滑行
    this.v += (target - this.v) * (1 - Math.exp(-dt / tau));
    if (target === 0 && this.v < 0.08) this.v = 0;
  }

  /** race = { t, dist, leadHuman };dist 為 Infinity 時是自由騎 */
  step(dt, race, rpm = 0, gain = 1) {
    if (this.kind === 'remote') {
      this.v += (this.netV - this.v || 0) * Math.min(1, dt * 6);
      this.netD = (this.netD ?? 0) + (this.netV || 0) * dt;
      this.d += this.v * dt;
      this.d = Math.max(0, this.d + (this.netD - this.d) * Math.min(1, dt * 3));
      this.crank += (this.rpm / 60) * Math.PI * 2 * dt;
      return;
    }
    let target;
    if (this.kind === 'ai') {
      const base = LEVELS[this.level].kmh * this.skill;
      const wave = 1 + 0.1 * Math.sin(race.t * 0.45 + this.phase) + 0.05 * Math.sin(race.t * 1.3 + this.phase * 2);
      const gap = race.leadHuman - this.d; // 差太遠時稍微等一下/追一下,比賽才好看
      const band = 1 + Math.max(-0.12, Math.min(0.12, gap / 400));
      target = this.finish === null ? (base * wave * band) / 3.6 : 0;
      rpm = target ? (this.v * 3.6) / KMH_PER_RPM : 0;
    } else {
      target = this.finish === null ? (rpm * KMH_PER_RPM * gain) / 3.6 : 0;
    }
    this.rpm += (rpm - this.rpm) * Math.min(1, dt * 6);
    this.approach(target, dt);
    this.d += this.v * dt;
    this.top = Math.max(this.top, this.kmh);
    this.crank += (this.rpm / 60) * Math.PI * 2 * dt;
    if (this.finish === null && this.d >= race.dist) {
      this.finish = race.t - (this.d - race.dist) / Math.max(this.v, 0.1);
    }
  }
}

/** 名次:完賽者比時間,其餘比距離,離線者墊底 */
export function ranking(riders) {
  return [...riders].sort((a, b) => {
    if (a.finish !== null || b.finish !== null) return (a.finish ?? Infinity) - (b.finish ?? Infinity);
    if (a.left !== b.left) return a.left ? 1 : -1;
    return b.d - a.d;
  });
}

export function formatTime(s) {
  const c = Math.floor(s * 100 + 1e-6);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`;
}
