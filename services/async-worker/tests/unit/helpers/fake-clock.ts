import type { Clock } from '../../../src/application/ports/clock';

export class FakeClock implements Clock {
  private current: number;

  public constructor(start = '2026-12-30T15:00:00Z') {
    this.current = Date.parse(start);
  }

  public now(): Date {
    return new Date(this.current);
  }

  public advanceMinutes(minutes: number): void {
    this.current += minutes * 60_000;
  }
}
