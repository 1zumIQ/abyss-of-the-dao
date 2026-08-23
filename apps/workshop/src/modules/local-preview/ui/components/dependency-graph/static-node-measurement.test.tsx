/** @vitest-environment jsdom */

import { cleanup, render, waitFor } from '@testing-library/react';
import {
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Node,
} from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type StaticGeometryNode = Node<Record<string, never>, 'default'> & Readonly<{
  skipMeasurement?: boolean;
}>;

const nodeHandles = Object.freeze([
  Object.freeze({
    type: 'target' as const,
    position: Position.Left,
    x: 0,
    y: 20,
    width: 0,
    height: 0,
  }),
  Object.freeze({
    type: 'source' as const,
    position: Position.Right,
    x: 100,
    y: 20,
    width: 0,
    height: 0,
  }),
]);

const observedTargets = new Set<Element>();

beforeEach(() => {
  observedTargets.clear();
  vi.stubGlobal('ResizeObserver', class {
    observe(target: Element): void {
      observedTargets.add(target);
    }

    unobserve(target: Element): void {
      observedTargets.delete(target);
    }

    disconnect(): void {
      observedTargets.clear();
    }
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function node(id: string, skipMeasurement: boolean): StaticGeometryNode {
  return {
    id,
    type: 'default',
    position: { x: 0, y: 0 },
    width: 100,
    height: 40,
    measured: { width: 100, height: 40 },
    handles: [...nodeHandles],
    skipMeasurement,
    data: {},
  };
}

function incompleteStaticNode(id: string): StaticGeometryNode {
  return { ...node(id, true), handles: undefined };
}

describe('React Flow static node measurement boundary', () => {
  it('observes incomplete opt-in nodes but not nodes with authoritative geometry', async () => {
    render(
      <div style={{ height: '20rem', width: '30rem' }}>
        <ReactFlowProvider>
          <ReactFlow
            edges={[]}
            nodes={[node('static', true), incompleteStaticNode('incomplete')]}
            onError={() => undefined}
          />
        </ReactFlowProvider>
      </div>,
    );

    await waitFor(() => {
      expect(document.querySelector('[data-id="incomplete"]')).not.toBeNull();
    });

    const observedNodeIds = [...observedTargets]
      .filter((target) => target.classList.contains('react-flow__node'))
      .map((target) => target.getAttribute('data-id'));
    expect(observedNodeIds).toContain('incomplete');
    expect(observedNodeIds).not.toContain('static');
  });
});
