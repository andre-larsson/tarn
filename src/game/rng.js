// The same small generator the C library shipped with: a linear congruential
// one, returning 15 bits. Two streams, so that effects never disturb the fish.
export class Rng {
  constructor(seed) { this.s = seed | 0; }
  next() { this.s = (Math.imul(this.s, 1103515245) + 12345) | 0; return (this.s >>> 16) & 0x7fff; }
  f() { return this.next() / 32768; }
  range(a, b) { return a + (b - a) * this.f(); }
  int(n) { return (this.next() * n) >> 15; }
  pick(a) { return a[this.int(a.length)]; }
}
