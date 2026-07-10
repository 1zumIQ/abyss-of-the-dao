import { FailureCircuit } from './failure-circuit';

describe('FailureCircuit', () => {
  it('fails fast while open and admits exactly one half-open probe', () => {
    let now = 0;
    const circuit = new FailureCircuit({ cooldownMs: 100, monotonicNow: () => now });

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

  it('reopens from a failed half-open probe', () => {
    let now = 0;
    const circuit = new FailureCircuit({ cooldownMs: 100, monotonicNow: () => now });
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
    const circuit = new FailureCircuit({ cooldownMs: 100, monotonicNow: () => now });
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
