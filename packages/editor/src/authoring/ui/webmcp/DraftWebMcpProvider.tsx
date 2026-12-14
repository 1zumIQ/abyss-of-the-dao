'use client';
import {
  getWebMcpModelContext,
  registerWebMcpTools,
} from '@daoyuan/webmcp/registration';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import type { z } from 'zod';
import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { fork } from '@daoyuan/effect-kit/run';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';

import type { DraftReleaseCommandResult } from '../state/release-command';
import type { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import type {
  CurrentDraftSectionBinding,
  CurrentDraftSectionTarget,
} from './draft-tool-contracts';
import type {
  WorkshopDraftToolApi,
} from './draft-tool-runtime';

type CurrentSectionPort<Value> = Readonly<{
  sectionId: string;
  target: CurrentDraftSectionTarget;
  valueSchema: z.ZodType<Value>;
  editable: boolean;
  onTargetRemoved?: () => void;
}>;

type RegisterCurrentSectionPort = <Value>(
  port: CurrentSectionPort<Value>,
) => () => void;

type DraftWebMcpBindingContextValue = Readonly<{
  registerCurrentSection: RegisterCurrentSectionPort;
  registerStructuralAnchor: (sectionId: string) => () => void;
}>;

const DraftWebMcpBindingContext = createContext<DraftWebMcpBindingContextValue | null>(null);

function ignoreReleaseCommand(): void {}

function reportRegistrationFailure(error: unknown): void {
  const reporter: unknown = Reflect.get(globalThis, 'reportError');
  if (typeof reporter === 'function') {
    Reflect.apply(reporter, globalThis, [error]);
    return;
  }
  console.error('[Workshop Draft] WebMCP registration failed.', error);
}

export interface DraftWebMcpProviderProps extends PropsWithChildren {
  coordinator: DraftMutationCoordinator;
  editor?: WorkshopAuthoringEditorReadModelV1;
  api?: Partial<WorkshopDraftToolApi>;
  applyReleaseCommand?: (result: DraftReleaseCommandResult) => void;
  /** Exposes script-specific actions only while script editing is available. */
  scriptEditingEnabled?: boolean;
}

export function DraftWebMcpProvider({
  api,
  children,
  coordinator,
  editor,
  applyReleaseCommand = ignoreReleaseCommand,
  scriptEditingEnabled = false,
}: DraftWebMcpProviderProps) {
  const runner = useEffectRunner();
  const bindingSequence = useRef(0);
  const bindingRef = useRef<CurrentDraftSectionBinding | null>(null);
  const structuralAnchorSequence = useRef(0);
  const structuralAnchorsRef = useRef(new Map<number, string>());
  const [currentBinding, setCurrentBinding] = useState<CurrentDraftSectionBinding | null>(null);

  const registerCurrentSection = useCallback<RegisterCurrentSectionPort>((port) => {
    bindingSequence.current += 1;
    const token = `draft-section-binding-${bindingSequence.current}`;
    const binding: CurrentDraftSectionBinding = Object.freeze({
      ...port,
      token,
      isCurrent: () => bindingRef.current?.token === token,
    });
    bindingRef.current = binding;
    setCurrentBinding(binding);
    return () => {
      if (bindingRef.current?.token !== token) return;
      bindingRef.current = null;
      setCurrentBinding(null);
    };
  }, []);

  const getCurrentBinding = useCallback(
    () => bindingRef.current,
    [],
  );
  const registerStructuralAnchor = useCallback((sectionId: string) => {
    structuralAnchorSequence.current += 1;
    const token = structuralAnchorSequence.current;
    structuralAnchorsRef.current.set(token, sectionId);
    return () => {
      structuralAnchorsRef.current.delete(token);
    };
  }, []);
  const getStructuralAnchor = useCallback(() => {
    const anchors = [...structuralAnchorsRef.current.values()];
    return anchors.at(-1) ?? null;
  }, []);
  const invalidateCurrentBinding = useCallback((token: string) => {
    if (bindingRef.current?.token !== token) return;
    bindingRef.current = null;
    setCurrentBinding(null);
  }, []);
  const mutationToolsEnabled = editor !== undefined
    && !editor.draft.frozen;

  useEffect(() => {
    if (!editor || !getWebMcpModelContext(document)) return undefined;
    const controller = new AbortController();
    fork(Effect.gen(function* () {
      const { createWorkshopDraftTools } = yield* awaitPort(import('./workshop-draft-tools'));
      if (controller.signal.aborted) return;
      const tools = createWorkshopDraftTools({
        coordinator,
        editor,
        currentBinding,
        getCurrentBinding,
        getStructuralAnchor,
        invalidateCurrentBinding,
        mutationToolsEnabled,
        scriptEditingEnabled,
        applyReleaseCommand,
        api,
      });
      yield* awaitPort(registerWebMcpTools(document, tools, controller));
    }).pipe(Effect.catch((error: unknown) => Effect.sync(() => {
      if (!controller.signal.aborted) reportRegistrationFailure(error);
    }))), { runner });
    return () => controller.abort();
  }, [
    runner,
    api,
    coordinator,
    currentBinding,
    editor,
    getCurrentBinding,
    getStructuralAnchor,
    invalidateCurrentBinding,
    mutationToolsEnabled,
    scriptEditingEnabled,
    applyReleaseCommand,
  ]);

  const bindingContext = useMemo(() => ({
    registerCurrentSection,
    registerStructuralAnchor,
  }), [registerCurrentSection, registerStructuralAnchor]);

  return (
    <DraftWebMcpBindingContext.Provider value={bindingContext}>
      {children}
    </DraftWebMcpBindingContext.Provider>
  );
}

export interface DraftWebMcpSectionPortOptions<Value> {
  sectionId: string;
  target: CurrentDraftSectionTarget;
  valueSchema: z.ZodType<Value>;
  editable: boolean;
  onTargetRemoved?: () => void;
}

/**
 * Binds only the current mounted text/document section. Tool definitions,
 * permissions, revision ordering, and registration stay owned by the Draft provider.
 */
export function useDraftWebMcpSectionPort<Value>({
  editable,
  onTargetRemoved,
  sectionId,
  target,
  valueSchema,
}: DraftWebMcpSectionPortOptions<Value>): void {
  const context = useContext(DraftWebMcpBindingContext);
  const onTargetRemovedRef = useRef(onTargetRemoved);
  useEffect(() => {
    onTargetRemovedRef.current = onTargetRemoved;
  }, [onTargetRemoved]);
  const notifyTargetRemoved = useCallback(() => {
    onTargetRemovedRef.current?.();
  }, []);
  const targetKind = target.kind;
  const targetLabel = target.label;
  const currentIdentity = 'identity' in target ? target.identity : null;
  const stableTarget = useMemo<CurrentDraftSectionTarget>(() => (
    targetKind === 'entry' || targetKind === 'style'
      ? { kind: targetKind, label: targetLabel, identity: currentIdentity! }
      : { kind: targetKind, label: targetLabel }
  ), [currentIdentity, targetKind, targetLabel]);

  useEffect(() => {
    if (!context) return undefined;
    return context.registerCurrentSection({
      sectionId,
      target: stableTarget,
      valueSchema,
      editable,
      onTargetRemoved: notifyTargetRemoved,
    });
  }, [
    editable,
    context,
    notifyTargetRemoved,
    sectionId,
    stableTarget,
    valueSchema,
  ]);
}

/**
 * Gives structural mutations one section that this page actually mounted.
 * Pseudo-sections remain anchors only and never become current editable values.
 */
export function useDraftWebMcpStructuralAnchor(sectionId: string): void {
  const context = useContext(DraftWebMcpBindingContext);
  useEffect(() => {
    if (!context) return undefined;
    return context.registerStructuralAnchor(sectionId);
  }, [context, sectionId]);
}
