import { describe, expect, it } from 'vitest';
import { FailureCircuit } from './failure-circuit';

describe('FailureCircuit', () => {
  it('stays closed until the failure threshold is reached inside the window', () => {
    const now = 0;
    const circuit = new FailureCircuit({
      cooldownMs: 100,
      failureThreshold: 3,
      failureWindowMs: 50,
      monotonicNow: () => now,
    });

    const first = circuit.tryAcquire();
    circuit.fail(first!);
    expect(circuit.tryAcquire()).toEqual(expect.objectContaining({ halfOpen: false }));

    const second = circuit.tryAcquire();
    circuit.fail(second!);
    expect(circuit.tryAcquire()).toEqual(expect.objectContaining({ halfOpen: false }));

    const third = circuit.tryAcquire();
    circuit.fail(third!);
    expect(circuit.tryAcquire()).toBeUndefined();
  });

  it('does not count failures that age out of the rolling window', () => {
    let now = 0;
    const circuit = new FailureCircuit({
      cooldownMs: 100,
      failureThreshold: 3,
      failureWindowMs: 50,
      monotonicNow: () => now,
    });

    circuit.fail(circuit.tryAcquire()!);
    circuit.fail(circuit.tryAcquire()!);
    now = 51;
    circuit.fail(circuit.tryAcquire()!);
    // Only the latest failure remains in the window.
    expect(circuit.tryAcquire()).toEqual(expect.objectContaining({ halfOpen: false }));
    circuit.fail(circuit.tryAcquire()!);
    circuit.fail(circuit.tryAcquire()!);
    expect(circuit.tryAcquire()).toBeUndefined();
  });

  it('clears the closed failure budget after a successful operation', () => {
    const now = 0;
    const circuit = new FailureCircuit({
      cooldownMs: 100,
      failureThreshold: 3,
      failureWindowMs: 1_000,
      monotonicNow: () => now,
    });

    circuit.fail(circuit.tryAcquire()!);
    circuit.fail(circuit.tryAcquire()!);
    circuit.succeed(circuit.tryAcquire()!);
    circuit.fail(circuit.tryAcquire()!);
    circuit.fail(circuit.tryAcquire()!);
    // Two post-success failures are still below threshold.
    expect(circuit.tryAcquire()).toEqual(expect.objectContaining({ halfOpen: false }));
  });

  it('fails fast while open and admits exactly one half-open probe', () => {
    let now = 0;
    const circuit = new FailureCircuit({
      cooldownMs: 100,
      failureThreshold: 1,
      failureWindowMs: 50,
      monotonicNow: () => now,
    });

    const initial = circuit.tryAcquire();
    expect(initial).toBeDefined();
    circuit.fail(initial!);
    expect(circuit.tryAcquire()).toBeUndefined();

    now = 100;
    const probe = circuit.tryAcquire();
    expect(probe).toEqual(expect.objectContaining({ halfOpen: true }));
    expect(circuit.tryAcquire()).toBeUndefined();

    circuit.succeed(probe!);
    expect(circuit.tryAcquire()).toBeDefined();
  });

  it('reopens immediately from a failed half-open probe', () => {
    let now = 0;
    const circuit = new FailureCircuit({
      cooldownMs: 100,
      failureThreshold: 1,
      failureWindowMs: 50,
      monotonicNow: () => now,
    });
    const initial = circuit.tryAcquire();
    circuit.fail(initial!);
    now = 100;
    const probe = circuit.tryAcquire();
    expect(probe).toBeDefined();
    circuit.fail(probe!);
    now = 199;
    expect(circuit.tryAcquire()).toBeUndefined();
    now = 200;
    expect(circuit.tryAcquire()).toBeDefined();
  });

  it('does not let an older in-flight success close a newer open circuit', () => {
    let now = 0;
    const circuit = new FailureCircuit({
      cooldownMs: 100,
      failureThreshold: 1,
      failureWindowMs: 50,
      monotonicNow: () => now,
    });
    const olderSuccess = circuit.tryAcquire();
    const failure = circuit.tryAcquire();

    circuit.fail(failure!);
    circuit.succeed(olderSuccess!);
    now = 99;
    expect(circuit.tryAcquire()).toBeUndefined();
    now = 100;
    expect(circuit.tryAcquire()).toEqual(expect.objectContaining({ halfOpen: true }));
  });
});
