import { describe, expect, it } from 'vitest';
import { Harness, type FakeClient } from './harness.js';

const COLORS = ['red', 'sky', 'green', 'pink', 'lemon'] as const;

/** A room in the middle of a round, so a phase deadline is pending. */
function inRound() {
  const h = new Harness({ seed: 'timer-race' });
  const players = COLORS.map((c, i) => h.join(`P${i + 1}`, c));
  const host = players[0] as FakeClient;
  host.send({
    type: 'hostAction',
    action: { kind: 'settings', settings: { games: ['wouldYouRather'] } },
  });
  host.send({ type: 'hostAction', action: { kind: 'start' } });
  h.until(() => host.view?.phase === 'roundInput');
  return { h, host };
}

const armed = (h: Harness): number | null => h.alarmAt;

/** A clock that moves 1 ms on every read, like a real clock between two calls in one handler. */
function steppingClock(h: Harness, start: number) {
  let t = start;
  Object.defineProperty(h, 'time', {
    configurable: true,
    get: () => t++,
    set: (v: number) => {
      t = v;
    },
  });
}

describe('phase deadlines are never stranded by the clock crossing them mid-call', () => {
  it('alarm(): the clock crosses phaseEndsAt between running timers and re-arming', () => {
    for (let offset = 1; offset <= 12; offset++) {
      const { h, host } = inRound();
      const ends = host.view?.phaseEndsAt ?? 0;
      const phaseBefore = host.view?.phase;
      steppingClock(h, ends - offset);
      h.alarmAt = null;
      h.engine.alarm();
      const advanced = host.view?.phase !== phaseBefore;
      // Either the deadline fired, or an alarm is armed for it. Never neither.
      expect(advanced || armed(h) !== null, `offset ${offset}`).toBe(true);
    }
  });

  it('commit(): resuming a pause whose deadline is already due still fires it', () => {
    for (let offset = 0; offset <= 12; offset++) {
      const { h, host } = inRound();
      const ends = host.view?.phaseEndsAt ?? 0;
      h.time = ends - 1;
      host.send({ type: 'hostAction', action: { kind: 'pause' } });
      expect(host.view?.session?.overlay?.kind).toBe('paused');
      const phaseBefore = host.view?.phase;
      steppingClock(h, h.time - offset);
      h.alarmAt = null;
      host.send({ type: 'hostAction', action: { kind: 'resume' } });
      const advanced = host.view?.phase !== phaseBefore;
      expect(advanced || armed(h) !== null, `offset ${offset}`).toBe(true);
    }
  });
});
